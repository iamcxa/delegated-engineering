"""Score eval runs from ledgers and local provider records."""
import collections
import datetime as dt
import glob
import json
import os
from pathlib import Path

FIELDS = ('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens')


def lines(path):
    with open(path, encoding='utf-8') as stream:
        for number, line in enumerate(stream, 1):
            try:
                yield json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f'{path}:{number}: invalid JSON') from exc


def one(pattern, what):
    found = sorted(glob.glob(pattern, recursive=True))
    if len(found) != 1:
        raise ValueError(f'{what}: expected one record, found {len(found)}')
    return Path(found[0])


def price(usage, rates):
    return sum(usage.get(k, 0) * rates[k] for k in FIELDS) / 1_000_000


def rate(model, usage, prices):
    matches = [v for k, v in prices['models'].items() if k in model.lower()]
    if len(matches) != 1:
        raise ValueError(f'no unique price for model {model}')
    entry = matches[0]
    if 'threshold' in entry:
        n = sum(usage.get(k, 0) for k in FIELDS[:3])
        return entry['above'] if n > entry['threshold'] else entry['at_or_below']
    return entry


def timestamp(value):
    return dt.datetime.fromisoformat(value.replace('Z', '+00:00'))


def merge_intervals(intervals):
    merged = []
    for start, end in sorted(intervals):
        if end <= start:
            continue
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def session_events(files):
    for path in files:
        yield from lines(path)


def waiting_event(entry):
    """Use ledger evidence of an unresolved human or permission wait."""
    kind = entry.get('event')
    effective = entry.get('effective')
    if kind == 'permission':
        # A recorded approval or denial is a resolution, not evidence that the
        # entire surrounding command was blocked on that permission.
        if isinstance(effective, str) and effective.lower().strip().startswith(('allow', 'approv', 'deny', 'denied')):
            return False
        return True
    if kind in ('human_wait', 'permission_wait'):
        return True
    if kind == 'intervention':
        text = (str(effective or '') + ' ' + str(entry.get('note') or '')).lower()
        return ('pending' in text or 'waiting' in text or 'needs human' in text or 'blocked' in text) and any(word in text for word in ('human', 'person', 'permission', 'approval'))
    return False


def session_time(events, provider, waiting_times=()):
    times, pending, calls = [], {}, []
    for e in events:
        if not e.get('timestamp'):
            continue
        t = timestamp(e['timestamp']); times.append(t)
        m = e.get('message') or {}; p = e.get('payload') or {}
        content = m.get('content') if isinstance(m, dict) else None
        if provider == 'claude' and isinstance(content, list):
            for c in content:
                if c.get('type') == 'tool_use': pending[c['id']] = (t, c.get('name', ''))
                if c.get('type') == 'tool_result' and c.get('tool_use_id') in pending:
                    calls.append((*pending.pop(c['tool_use_id']), t))
        if provider == 'codex' and e.get('type') == 'response_item':
            if p.get('type') in ('function_call', 'custom_tool_call'): pending[p['call_id']] = (t, p.get('name', ''))
            if p.get('type') in ('function_call_output', 'custom_tool_call_output') and p.get('call_id') in pending:
                calls.append((*pending.pop(p['call_id']), t))
    # A permission event is point evidence: the complete surrounding call is
    # an estimate of the wait, not a measured approval interval.
    waits = [(a, b) for a, name, b in calls if b > a and (
        name in ('request_user_input', 'request_user_input_async') or
        any(a <= event <= b for event in waiting_times))]
    return times, waits


def claude(files, prices):
    messages = {}
    for e in session_events(files):
        m = e.get('message') or {}; u = m.get('usage') if isinstance(m, dict) else None
        if u and m.get('model') != '<synthetic>':
            key = m.get('id') or e.get('uuid')
            if not key: raise ValueError('Claude usage has no message id')
            messages[key] = (m.get('model'), u)
    if not messages: raise ValueError('Claude transcript has no usage')
    models = {}; base = advisor = 0.0
    for model, u in messages.values():
        if not model: raise ValueError('Claude usage has no model')
        counter = models.setdefault(model, collections.Counter())
        for k in FIELDS: counter[k] += u.get(k, 0)
        base += price(u, rate(model, u, prices))
        for iteration in u.get('iterations') or []:
            if iteration.get('type') == 'advisor_message':
                advisor += price(iteration, prices['advisor'])
    return models, base, advisor


def codex(files):
    models = collections.defaultdict(collections.Counter)
    for path in files:
        model = None; last = None
        for e in lines(path):
            p = e.get('payload') or {}
            if e.get('type') == 'turn_context' and p.get('model'): model = p['model']
            usage = (p.get('info') or {}).get('total_token_usage')
            if usage: last = usage
        if last:
            for key, value in last.items():
                if isinstance(value, (int, float)): models[model or 'unknown'][key] += value
    if not models: raise ValueError('Codex rollouts have no token usage')
    return models


def blocked_wall(sessions):
    # A wall interval is blocked only while every session active then is waiting.
    boundaries = sorted({t for start, end, waits in sessions for t in (start, end, *(v for pair in waits for v in pair))})
    result = []
    for a, b in zip(boundaries, boundaries[1:]):
        active = [(start, end, waits) for start, end, waits in sessions if start <= a and b <= end]
        if active and all(any(x <= a and b <= y for x, y in waits) for _, _, waits in active):
            result.append((a, b))
    return merge_intervals(result)


def score_arm(ledger, extra, roots, prices, case):
    entries = list(lines(ledger)); agents = {}
    listed = [(e['agentId'], e.get('seat') or 'unknown') for e in entries
              if e.get('agentId') and (e.get('event') == 'dispatch' or
                 (e.get('event') == 'done' and e.get('seat') in ('fo', 'first-officer')))]
    listed.extend((item['agentId'], item['seat']) for item in extra)
    for agent, seat in listed:
        record_path = one(str(roots['paseo'] / '*' / (agent + '*.json')), 'agent')
        identity = record_path.resolve()
        if identity in agents and agents[identity][1] != seat:
            raise ValueError('agent has conflicting seats')
        agents.setdefault(identity, (record_path, seat))
    if not agents: raise ValueError(f'{ledger}: no agents')
    seats = {}; total = advisor = 0.0; all_times = []; sessions = []; missing = []
    for record_path, seat in agents.values():
        # Resolve all spellings to the record before counting or matching waits.
        agent = record_path.stem
        record = json.loads(record_path.read_text())
        provider = record['provider']; sid = record['persistence']['sessionId']
        if provider == 'claude':
            files = sorted(glob.glob(str(roots['claude'] / 'projects' / '*' / (sid + '.jsonl'))))
            if not files: raise ValueError('Claude transcript missing')
            models, base, adv = claude(files, prices); total += base; advisor += adv
        elif provider == 'codex':
            folders = ('sessions', 'archived_sessions')
            files = [path for folder in folders for path in sorted(glob.glob(str(roots['codex'] / folder / '**' / ('*' + sid + '*.jsonl')), recursive=True))]
            if not files: missing.append(f'{seat}: Codex primary rollout missing')
            # Guardian rollouts explicitly name the parent session in session_meta.
            for path in (path for folder in folders for path in glob.glob(str(roots['codex'] / folder / '**' / '*.jsonl'), recursive=True)):
                if path in files: continue
                with open(path, encoding='utf-8') as stream:
                    try: meta = json.loads(next(stream))
                    except (StopIteration, json.JSONDecodeError): continue
                p = meta.get('payload') or {}
                if meta.get('type') == 'session_meta' and p.get('parent_thread_id') == sid and p.get('thread_source') == 'guardian_review': files.append(path)
            # A rollout may be copied between live and archive; count its ID once.
            unique = {}
            for path in files:
                with open(path, encoding='utf-8') as stream:
                    try: meta = json.loads(next(stream))
                    except (StopIteration, json.JSONDecodeError): meta = {}
                key = (meta.get('payload') or {}).get('id') or Path(path).name
                unique.setdefault(key, path)
            files = list(unique.values())
            models = codex(files) if files else {}
        else:
            missing.append(f'{seat}: unsupported provider {provider}')
            continue
        target = seats.setdefault(seat, {})
        for model, counts in models.items():
            counter = target.setdefault(model, collections.Counter()); counter.update(counts)
        # Guardian work is accounted for in tokens, not the parent wall-time span.
        primary = [p for p in files if sid in Path(p).name]
        events_for_agent = [timestamp(e['t']) for e in entries if e.get('t') and e.get('agentId') and
                            (e['agentId'].startswith(agent) or agent.startswith(e['agentId'])) and waiting_event(e)]
        times, waits = session_time(session_events(primary), provider, events_for_agent)
        all_times.extend(times)
        if times: sessions.append((min(times), max(times), merge_intervals(waits)))
    if not all_times: raise ValueError('no session timestamps')
    start, end = min(all_times), max(all_times)
    # A session with no observed human or permission wait may be idle;
    # its whole first-to-last span is not evidence that it was working.
    waits = blocked_wall([session for session in sessions if session[2]])
    wall = (end-start).total_seconds(); wait = sum((b-a).total_seconds() for a, b in waits)
    returns = {seat: [e.get('note', '') for e in entries if e.get('event') == 'verdict' and e.get('seat') == seat] for seat in ('verify', 'review')}
    return {'tokens': seats, 'claude_usd_without_advisor': total, 'claude_usd_with_advisor': total+advisor,
            'wall_minutes': wall/60, 'blocked_minutes': wait/60, 'net_minutes': (wall-wait)/60,
            'check': case, 'returns': returns, 'review_findings': returns['review'], 'missing': missing,
            'time_method': 'ledger-wait-evidence-v1'}


def coverage_warnings(arm):
    warnings = list(arm.get('missing', []))
    if not any(seat in arm.get('tokens', {}) for seat in ('fo', 'first-officer')):
        warning = 'first-officer seat missing; Claude total may be partial'
        if warning not in warnings: warnings.append(warning)
    if arm.get('participants_complete') is not True:
        warning = 'participant list not confirmed complete; totals may be partial'
        if warning not in warnings: warnings.append(warning)
    return warnings


def score_eval(plugin_root, args):
    if len(args) != 1: raise ValueError('usage: de eval score <run-dir>')
    run = Path(args[0]); config = json.loads((run / 'run.json').read_text())
    home = Path.home(); roots = {'paseo': home / '.paseo' / 'agents', 'claude': home / '.claude', 'codex': home / '.codex'}
    for key, value in config.get('roots', {}).items():
        if key not in roots: raise ValueError(f'unknown root {key}')
        roots[key] = Path(value).expanduser()
    prices = json.loads((plugin_root / 'evals' / 'prices.yaml').read_text())
    result = {'price_date': prices['date'], 'case': config.get('case'), 'arms': {}}
    for name, arm in config['arms'].items():
        check = arm.get('check')
        if arm.get('project'):
            import contextlib, io
            from de_eval import check_eval
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                code = check_eval(plugin_root, [str(run / config['case']), str(run / arm['project'])])
            check = json.loads(output.getvalue())
            check['exit_code'] = code
        scored = score_arm(run / arm['ledger'], arm.get('agents', []), roots, prices, check)
        scored['participants_complete'] = arm.get('participants_complete') is True
        scored['missing'] = coverage_warnings(scored)
        result['arms'][name] = scored
    (run / 'score.json').write_text(json.dumps(result, indent=2) + '\n')
    return show_eval(plugin_root, [str(run)])


def show_eval(plugin_root, args):
    if len(args) not in (1, 2) or (len(args) == 2 and args[1] != '--learn'): raise ValueError('usage: de eval show <run-dir> [--learn]')
    data = json.loads((Path(args[0]) / 'score.json').read_text())
    print(f"Case: {data['case']} | prices: {data['price_date']}")
    for name, arm in data['arms'].items():
        print(f"\n{name}:")
        warnings = coverage_warnings(arm)
        if warnings: print('  INCOMPLETE: ' + '; '.join(warnings))
        print(f"  Claude without advisor ${arm['claude_usd_without_advisor']:.2f}; with advisor ${arm['claude_usd_with_advisor']:.2f}")
        print(f"  minutes: net estimate {arm['net_minutes']:.1f}, wall {arm['wall_minutes']:.1f}, blocked estimate {arm['blocked_minutes']:.1f}")
        if arm.get('time_method') == 'ledger-wait-evidence-v1':
            print('  Time estimate uses ledger wait evidence and full paired calls; other sessions without observed waits may be working during deducted time.')
        else:
            print('  Time estimate uses earlier assumptions; rerun score to apply the current wait classification. Other sessions may be working during deducted time.')
        print('  tokens by seat and model: ' + json.dumps(arm['tokens'], sort_keys=True))
        print('  check: ' + json.dumps(arm['check']))
        print('  returns: ' + json.dumps(arm['returns']))
        print('  review findings: ' + json.dumps(arm['review_findings']))
    if len(args) == 2:
        print('\nLearning entry draft:')
        print(f"- Case {data['case']}: compare cost, time and outcomes above; record the finding and its limits.")
    return 0

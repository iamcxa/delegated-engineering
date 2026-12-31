"""Score eval runs from ledgers and local provider records."""
from __future__ import annotations

import collections
import datetime as dt
import glob
import json
import os
import sqlite3
from contextlib import closing
from pathlib import Path
from typing import Iterable, Iterator, Literal, Optional, Sequence, TypedDict, Union, cast

TokenKey = Literal['input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens']
FIELDS: tuple[TokenKey, ...] = ('input_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens', 'output_tokens')
Rates = TypedDict("Rates", {"input_tokens": float, "cache_read_input_tokens": float,
                           "cache_creation_input_tokens": float, "output_tokens": float})
ThresholdRate = TypedDict("ThresholdRate", {"threshold": int, "above": Rates, "at_or_below": Rates})
Prices = TypedDict("Prices", {"date": str, "unit": str, "models": dict[str, Union[Rates, ThresholdRate]], "advisor": Rates})
ClaudeUsage = TypedDict("ClaudeUsage", {"input_tokens": int, "cache_read_input_tokens": int, "output_tokens": int,
                                      "cache_creation_input_tokens": int, "type": str,
                                      "iterations": "Optional[list[ClaudeUsage]]"}, total=False)
Content = TypedDict("Content", {"type": str, "id": str, "name": str, "tool_use_id": str}, total=False)
ClaudeMessage = TypedDict("ClaudeMessage", {"id": str, "model": str, "usage": Optional[ClaudeUsage],
                                           "content": Union[str, list[Content]]}, total=False)
CodexInfo = TypedDict("CodexInfo", {"total_token_usage": Optional[dict[str, object]]}, total=False)
CodexPayload = TypedDict("CodexPayload", {"type": str, "model": str, "call_id": str, "name": str, "id": str,
                                         "info": Optional[CodexInfo], "parent_thread_id": str,
                                         "thread_source": str}, total=False)
TranscriptLine = TypedDict("TranscriptLine", {"timestamp": Optional[str], "uuid": str, "type": str,
                                              "message": ClaudeMessage, "payload": CodexPayload}, total=False)
LedgerEntry = TypedDict("LedgerEntry", {"event": str, "agentId": Optional[str], "seat": Optional[str],
                                       "t": Optional[str], "note": object, "effective": object}, total=False)
Participant = TypedDict("Participant", {"agentId": str, "seat": str})
AgentPersistence = TypedDict("AgentPersistence", {"sessionId": str})
AgentRecord = TypedDict("AgentRecord", {"provider": str, "persistence": Optional[AgentPersistence]})
AgentSource = Union[Path, tuple[str, str]]
Check = TypedDict("Check", {"case": str, "detail": str, "pass": bool, "exit_code": int}, total=False)
ManifestArm = TypedDict("ManifestArm", {"ledger": str, "project": str, "arm": str, "agents": list[Participant],
                                       "check": Optional[Check], "participants_complete": bool}, total=False)
Manifest = TypedDict("Manifest", {"case": Optional[str], "roots": dict[str, str], "arms": dict[str, ManifestArm]}, total=False)
ModelCounts = dict[str, dict[str, float]]
ScoreArm = TypedDict("ScoreArm", {"tokens": dict[str, ModelCounts], "claude_usd_without_advisor": float,
                                 "claude_usd_with_advisor": float, "wall_minutes": float, "blocked_minutes": float,
                                 "net_minutes": float, "check": Optional[Check], "returns": dict[str, list[object]],
                                 "review_findings": list[object], "missing": list[str], "time_method": str,
                                 "participants_complete": bool}, total=False)
Score = TypedDict("Score", {"price_date": str, "case": Optional[str], "arms": dict[str, ScoreArm]})
Interval = tuple[dt.datetime, dt.datetime]
LEDGER_KEYS: tuple[Literal["event"], Literal["effective"], Literal["note"], Literal["seat"], Literal["agentId"], Literal["t"]] = (
    "event", "effective", "note", "seat", "agentId", "t")
EVENT, EFFECTIVE, NOTE, SEAT, AGENT_ID, LEDGER_TIME = LEDGER_KEYS
TRANSCRIPT_KEYS: tuple[Literal["timestamp"], Literal["message"], Literal["payload"], Literal["content"], Literal["type"],
                       Literal["name"], Literal["tool_use_id"], Literal["call_id"], Literal["usage"], Literal["model"],
                       Literal["id"], Literal["uuid"], Literal["iterations"], Literal["info"], Literal["total_token_usage"],
                       Literal["parent_thread_id"], Literal["thread_source"]] = (
    "timestamp", "message", "payload", "content", "type", "name", "tool_use_id", "call_id", "usage", "model", "id", "uuid",
    "iterations", "info", "total_token_usage", "parent_thread_id", "thread_source")
(TIMESTAMP, MESSAGE, PAYLOAD, CONTENT, TYPE, NAME, TOOL_USE_ID, CALL_ID, USAGE, MODEL, ID, UUID,
 ITERATIONS, INFO, TOTAL_TOKEN_USAGE, PARENT_THREAD_ID, THREAD_SOURCE) = TRANSCRIPT_KEYS
EVAL_KEYS: tuple[Literal["missing"], Literal["tokens"], Literal["participants_complete"], Literal["roots"], Literal["case"],
                 Literal["check"], Literal["project"], Literal["agents"], Literal["time_method"]] = (
    "missing", "tokens", "participants_complete", "roots", "case", "check", "project", "agents", "time_method")
MISSING, TOKENS, PARTICIPANTS_COMPLETE, ROOTS, CASE, CHECK, PROJECT, AGENTS, TIME_METHOD = EVAL_KEYS


def lines(path: str | Path) -> Iterator[object]:
    with open(path, encoding='utf-8') as stream:
        for number, line in enumerate(stream, 1):
            try:
                yield json.loads(line)
            except json.JSONDecodeError as exc:
                raise ValueError(f'{path}:{number}: invalid JSON') from exc


def one(pattern: str, what: str) -> Path:
    found = sorted(glob.glob(pattern, recursive=True))
    if len(found) != 1:
        raise ValueError(f'{what}: expected one record, found {len(found)}')
    return Path(found[0])


def price(usage: ClaudeUsage, rates: Rates) -> float:
    return sum(usage.get(k, 0) * rates[k] for k in FIELDS) / 1_000_000


def rate(model: str, usage: ClaudeUsage, prices: Prices) -> Rates:
    matches = [v for k, v in prices['models'].items() if k in model.lower()]
    if len(matches) != 1:
        raise ValueError(f'no unique price for model {model}')
    entry = matches[0]
    if 'threshold' in entry:
        n = sum(usage.get(k, 0) for k in FIELDS[:3])
        tier = cast(ThresholdRate, entry)
        return tier['above'] if n > tier['threshold'] else tier['at_or_below']
    return entry


def timestamp(value: str) -> dt.datetime:
    return dt.datetime.fromisoformat(value.replace('Z', '+00:00'))


def merge_intervals(intervals: Iterable[Interval]) -> list[Interval]:
    merged: list[Interval] = []
    for start, end in sorted(intervals):
        if end <= start:
            continue
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(end, merged[-1][1]))
        else:
            merged.append((start, end))
    return merged


def session_events(files: Iterable[str | Path]) -> Iterator[TranscriptLine]:
    for path in files:
        yield from cast(Iterator[TranscriptLine], lines(path))


def waiting_event(entry: LedgerEntry) -> bool:
    """Use ledger evidence of an unresolved human or permission wait."""
    kind = entry.get(EVENT)
    effective = entry.get(EFFECTIVE)
    if kind == 'permission':
        # A recorded approval or denial is a resolution, not evidence that the
        # entire surrounding command was blocked on that permission.
        if isinstance(effective, str) and effective.lower().strip().startswith(('allow', 'approv', 'deny', 'denied')):
            return False
        return True
    if kind in ('human_wait', 'permission_wait'):
        return True
    if kind == 'intervention':
        text = (str(effective or '') + ' ' + str(entry.get(NOTE) or '')).lower()
        return ('pending' in text or 'waiting' in text or 'needs human' in text or 'blocked' in text) and any(word in text for word in ('human', 'person', 'permission', 'approval'))
    return False


def session_time(events: Iterable[TranscriptLine], provider: str,
                 waiting_times: Iterable[dt.datetime] = ()) -> tuple[list[dt.datetime], list[Interval]]:
    pending: dict[str, tuple[dt.datetime, str]] = {}
    times, calls = [], []
    for e in events:
        if not (stamp := e.get(TIMESTAMP)):
            continue
        t = timestamp(stamp); times.append(t)
        m: ClaudeMessage = e.get(MESSAGE) or {}; p: CodexPayload = e.get(PAYLOAD) or {}
        content = m.get(CONTENT) if isinstance(m, dict) else None
        if provider == 'claude' and isinstance(content, list):
            for c in content:
                if c.get(TYPE) == 'tool_use': pending[c['id']] = (t, c.get(NAME, ''))
                if c.get(TYPE) == 'tool_result' and c.get(TOOL_USE_ID) in pending:
                    calls.append((*pending.pop(c['tool_use_id']), t))
        if provider == 'codex' and e.get(TYPE) == 'response_item':
            if p.get(TYPE) in ('function_call', 'custom_tool_call'): pending[p['call_id']] = (t, p.get(NAME, ''))
            if p.get(TYPE) in ('function_call_output', 'custom_tool_call_output') and p.get(CALL_ID) in pending:
                calls.append((*pending.pop(p['call_id']), t))
    # A permission event is point evidence: the complete surrounding call is
    # an estimate of the wait, not a measured approval interval.
    waits = [(a, b) for a, name, b in calls if b > a and (
        name in ('request_user_input', 'request_user_input_async') or
        any(a <= event <= b for event in waiting_times))]
    return times, waits


def claude(files: Iterable[str | Path], prices: Prices) -> tuple[ModelCounts, float, float]:
    messages = {}
    for e in session_events(files):
        m: ClaudeMessage = e.get(MESSAGE) or {}; u = m.get(USAGE) if isinstance(m, dict) else None
        if u and m.get(MODEL) != '<synthetic>':
            key = m.get(ID) or e.get(UUID)
            if not key: raise ValueError('Claude usage has no message id')
            messages[key] = (m.get(MODEL), u)
    if not messages: raise ValueError('Claude transcript has no usage')
    models: ModelCounts = {}; base = advisor = 0.0
    for model, u in messages.values():
        if not model: raise ValueError('Claude usage has no model')
        counter = models.setdefault(model, cast(dict[str, float], collections.Counter()))
        for k in FIELDS: counter[k] += u.get(k, 0)
        base += price(u, rate(model, u, prices))
        for iteration in u.get(ITERATIONS) or []:
            if iteration.get(TYPE) == 'advisor_message':
                advisor += price(iteration, prices['advisor'])
    return models, base, advisor


def codex(files: Iterable[str | Path]) -> ModelCounts:
    models = cast(ModelCounts, collections.defaultdict(collections.Counter))
    for path in files:
        model = None; last = None
        for e in cast(Iterator[TranscriptLine], lines(path)):
            p: CodexPayload = e.get(PAYLOAD) or {}
            if e.get(TYPE) == 'turn_context' and p.get(MODEL): model = p['model']
            usage = (p.get(INFO) or {}).get(TOTAL_TOKEN_USAGE)
            if usage: last = usage
        if last:
            for key, value in last.items():
                if isinstance(value, (int, float)): models[model or 'unknown'][key] += value
    if not models: raise ValueError('Codex rollouts have no token usage')
    return models


def blocked_wall(sessions: Sequence[tuple[dt.datetime, dt.datetime, list[Interval]]]) -> list[Interval]:
    # A wall interval is blocked only while every session active then is waiting.
    boundaries = sorted({t for start, end, waits in sessions for t in (start, end, *(v for pair in waits for v in pair))})
    result = []
    for a, b in zip(boundaries, boundaries[1:]):
        active = [(start, end, waits) for start, end, waits in sessions if start <= a and b <= end]
        if active and all(any(x <= a and b <= y for x, y in waits) for _, _, waits in active):
            result.append((a, b))
    return merge_intervals(result)


def database_agent(root: Path, agent: str) -> tuple[str, str]:
    root = root.resolve()
    uri = root.as_uri() + '?mode=ro'
    # A closed WAL database can be read without creating SQLite sidecars.
    if not root.with_name(root.name + '-wal').exists():
        uri += '&immutable=1'
    try:
        with closing(sqlite3.connect(uri, uri=True, timeout=0)) as db:
            matches: list[tuple[str, str]] = db.execute(
                'SELECT id, record_json FROM agents WHERE id GLOB ?', (glob.escape(agent) + '*',)
            ).fetchall()
    except sqlite3.Error as error:
        raise ValueError(f'Paseo database: {error}') from error
    if len(matches) != 1:
        raise ValueError(f'agent: expected one record, found {len(matches)}')
    return matches[0]


def agent_source(root: Path, agent: str) -> tuple[Path | str, AgentSource]:
    if root.is_file():
        row = database_agent(root, agent)
        return row[0], row
    path = one(str(root / '*' / (agent + '*.json')), 'agent')
    return path.resolve(), path


def read_agent(source: AgentSource) -> tuple[str, AgentRecord]:
    name, text = (source.stem, source.read_text()) if isinstance(source, Path) else source
    return name, cast(AgentRecord, json.loads(text))


def agent_session_id(persistence: AgentPersistence | None) -> str:
    if persistence is None: raise ValueError('agent has no session')
    return persistence['sessionId']

def score_arm(ledger: Path, extra: Iterable[Participant], roots: dict[str, Path], prices: Prices,
              case: Check | None) -> ScoreArm:
    entries = list(cast(Iterator[LedgerEntry], lines(ledger)))
    agents: dict[Path | str, tuple[AgentSource, str]] = {}
    listed = [(agent, e.get(SEAT) or 'unknown') for e in entries
              if (agent := e.get(AGENT_ID)) and (e.get(EVENT) == 'dispatch' or
                 (e.get(EVENT) == 'done' and e.get(SEAT) in ('fo', 'first-officer')))]
    listed.extend((item['agentId'], item['seat']) for item in extra)
    for agent, seat in listed:
        identity, source = agent_source(roots['paseo'], agent)
        if identity in agents and agents[identity][1] != seat:
            raise ValueError('agent has conflicting seats')
        agents.setdefault(identity, (source, seat))
    if not agents: raise ValueError(f'{ledger}: no agents')
    seats: dict[str, ModelCounts] = {}; total = advisor = 0.0; all_times = []; sessions = []; missing = []
    for source, seat in agents.values():
        # Resolve all spellings to the record before counting or matching waits.
        agent, record = read_agent(source)
        provider = record['provider']; sid = agent_session_id(record['persistence'])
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
                    try: meta: TranscriptLine = json.loads(next(stream))
                    except (StopIteration, json.JSONDecodeError): continue
                p: CodexPayload = meta.get(PAYLOAD) or {}
                if meta.get(TYPE) == 'session_meta' and p.get(PARENT_THREAD_ID) == sid and p.get(THREAD_SOURCE) == 'guardian_review': files.append(path)
            # A rollout may be copied between live and archive; count its ID once.
            unique: dict[str, str] = {}
            for path in files:
                with open(path, encoding='utf-8') as stream:
                    try: meta = json.loads(next(stream))
                    except (StopIteration, json.JSONDecodeError): meta = {}
                key = (meta.get(PAYLOAD) or {}).get(ID) or Path(path).name
                unique.setdefault(key, path)
            files = list(unique.values())
            models = codex(files) if files else {}
        else:
            missing.append(f'{seat}: unsupported provider {provider}')
            continue
        target = seats.setdefault(seat, {})
        for model, counts in models.items():
            counter = target.setdefault(model, cast(dict[str, float], collections.Counter())); counter.update(counts)
        # Guardian work is accounted for in tokens, not the parent wall-time span.
        primary = [p for p in files if sid in Path(p).name]
        events_for_agent = [timestamp(t) for e in entries if (t := e.get(LEDGER_TIME)) and (agent_id := e.get(AGENT_ID)) and
                            (agent_id.startswith(agent) or agent.startswith(agent_id)) and waiting_event(e)]
        times, waits = session_time(session_events(primary), provider, events_for_agent)
        all_times.extend(times)
        if times: sessions.append((min(times), max(times), merge_intervals(waits)))
    if not all_times: raise ValueError('no session timestamps')
    start, end = min(all_times), max(all_times)
    # A session with no observed human or permission wait may be idle;
    # its whole first-to-last span is not evidence that it was working.
    waits = blocked_wall([session for session in sessions if session[2]])
    wall = (end-start).total_seconds(); wait = sum((b-a).total_seconds() for a, b in waits)
    returns = {seat: [e.get(NOTE, '') for e in entries if e.get(EVENT) == 'verdict' and e.get(SEAT) == seat] for seat in ('verify', 'review')}
    return {'tokens': seats, 'claude_usd_without_advisor': total, 'claude_usd_with_advisor': total+advisor,
            'wall_minutes': wall/60, 'blocked_minutes': wait/60, 'net_minutes': (wall-wait)/60,
            'check': case, 'returns': returns, 'review_findings': returns['review'], 'missing': missing,
            'time_method': 'ledger-wait-evidence-v1'}


def coverage_warnings(arm: ScoreArm) -> list[str]:
    warnings = list(arm.get(MISSING, []))
    if not any(seat in arm.get(TOKENS, {}) for seat in ('fo', 'first-officer')):
        warning = 'first-officer seat missing; Claude total may be partial'
        if warning not in warnings: warnings.append(warning)
    if arm.get(PARTICIPANTS_COMPLETE) is not True:
        warning = 'participant list not confirmed complete; totals may be partial'
        if warning not in warnings: warnings.append(warning)
    return warnings


def score_eval(plugin_root: Path, args: Sequence[str]) -> int:
    if len(args) != 1: raise ValueError('usage: de eval score <run-dir>')
    run = Path(args[0]); config: Manifest = json.loads((run / 'run.json').read_text())
    home = Path.home()
    database = home / '.paseo' / 'paseo.db'
    roots = {'paseo': database if database.exists() else database.with_name('agents'),
             'claude': home / '.claude', 'codex': home / '.codex'}
    for key, value in config.get(ROOTS, {}).items():
        if key not in roots: raise ValueError(f'unknown root {key}')
        roots[key] = Path(value).expanduser()
    prices: Prices = json.loads((plugin_root / 'evals' / 'prices.yaml').read_text())
    result: Score = {'price_date': prices['date'], 'case': config.get(CASE), 'arms': {}}
    for name, arm in config['arms'].items():
        check = arm.get(CHECK)
        if project := arm.get(PROJECT):
            if (case_path := config['case']) is None: raise ValueError('run.json names no case')
            import contextlib, io
            from de_eval import check_eval
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                code: int = check_eval(plugin_root, [str(run / case_path), str(run / project)])
            check = cast(Check, json.loads(output.getvalue()))
            check['exit_code'] = code
        scored = score_arm(run / arm['ledger'], arm.get(AGENTS, []), roots, prices, check)
        scored['participants_complete'] = arm.get(PARTICIPANTS_COMPLETE) is True
        scored['missing'] = coverage_warnings(scored)
        result['arms'][name] = scored
    (run / 'score.json').write_text(json.dumps(result, indent=2) + '\n')
    return show_eval(plugin_root, [str(run)])


def show_eval(plugin_root: Path, args: Sequence[str]) -> int:
    if len(args) not in (1, 2) or (len(args) == 2 and args[1] != '--learn'): raise ValueError('usage: de eval show <run-dir> [--learn]')
    data: Score = json.loads((Path(args[0]) / 'score.json').read_text())
    print(f"Case: {data['case']} | prices: {data['price_date']}")
    for name, arm in data['arms'].items():
        print(f"\n{name}:")
        warnings = coverage_warnings(arm)
        if warnings: print('  INCOMPLETE: ' + '; '.join(warnings))
        print(f"  Claude without advisor ${arm['claude_usd_without_advisor']:.2f}; with advisor ${arm['claude_usd_with_advisor']:.2f}")
        print(f"  minutes: net estimate {arm['net_minutes']:.1f}, wall {arm['wall_minutes']:.1f}, blocked estimate {arm['blocked_minutes']:.1f}")
        if arm.get(TIME_METHOD) == 'ledger-wait-evidence-v1':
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

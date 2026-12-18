"""Read a private DE project brief and record explicit commitment revisions."""

import argparse
from collections import defaultdict
from datetime import datetime, timezone
import fcntl
import hashlib
import json
import os
from pathlib import Path
import stat
import sys
import tempfile


class Refusal(ValueError):
    """A diagnostic safe to emit without private record contents."""


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise Refusal('duplicate JSON field')
        result[key] = value
    return result


def decode(data):
    return json.loads(data, object_pairs_hook=unique_object)


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')


def fields(value, required, optional=()):
    return (isinstance(value, dict) and set(required) <= value.keys()
            and value.keys() <= set(required) | set(optional))


def strings(*values):
    return all(isinstance(value, str) and bool(value.strip()) for value in values)


def string_list(values, *, empty=False):
    return (isinstance(values, list) and (bool(values) or empty)
            and strings(*values) and len(set(values)) == len(values))


def revision(value):
    return type(value) is int and value > 0


def private(path, *, directory=False):
    info = path.lstat()
    kind = stat.S_ISDIR if directory else stat.S_ISREG
    if not kind(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise Refusal('expected a private owner-only file or directory')
    if path.resolve(strict=True) != path:
        raise Refusal('expected a path without symbolic links')
    return path


def load_binding(path, pin=None):
    path = path.absolute()
    # Resolve the system temp-directory alias, but refuse a redirected file.
    path = path.parent.resolve(strict=True) / path.name
    private(path.parent, directory=True)
    wire = private(path).read_bytes()
    if pin is not None and sha(wire) != pin:
        raise Refusal('binding digest mismatch')
    binding = decode(wire)
    if not fields(binding, ('schema', 'project_id', 'project_root', 'agent_id', 'role')) or (
            type(binding['schema']) is not int or binding['schema'] != 1 or
            binding['role'] != 'main-fo' or
            not strings(binding['project_id'], binding['project_root'], binding['agent_id'])):
        raise Refusal('invalid main-FO binding')
    root = Path(binding['project_root'])
    if not root.is_absolute() or root.resolve(strict=True) != root or not root.is_dir():
        raise Refusal('invalid bound project root')
    if path.parent.is_relative_to(root):
        raise Refusal('binding and records must live outside the project')
    return path, binding, sha(wire)


def authorize(args):
    path, binding, _ = load_binding(args.binding, args.binding_sha256)
    if (args.role != binding['role'] or args.agent_id != binding['agent_id'] or
            not args.project_root.is_absolute() or
            args.project_root.resolve(strict=True) != Path(binding['project_root'])):
        raise Refusal('project or main-FO assignment does not match')
    return path.parent, binding


def snapshot(directory, project):
    data = private(directory / 'records.json').read_bytes()
    record = decode(data)
    collections = ('outcomes', 'decisions', 'events', 'evidence')
    if not fields(record, ('schema', 'project_id', *collections)) or (
            type(record['schema']) is not int or record['schema'] != 1 or
            record['project_id'] != project or
            not all(isinstance(record[name], list) for name in collections)):
        raise Refusal('invalid or mismatched project record')
    return record, sha(data)


def source_ref(item):
    source = item.get('source')
    if not fields(source, ('path', 'sha256')) or not strings(*source.values()):
        return None
    relative = Path(source['path'])
    digest = source['sha256']
    if (relative.is_absolute() or '..' in relative.parts or not relative.parts
            or len(digest) != 64 or any(c not in '0123456789abcdef' for c in digest)):
        return None
    return source


def sourced(directory, item):
    source = source_ref(item)
    if source is None:
        return False
    try:
        return sha(private(directory / source['path']).read_bytes()) == source['sha256']
    except (OSError, ValueError, RuntimeError):
        return False


def event_schema(event):
    common = ('kind', 'project_id', 'id', 'revision', 'source')
    details = ('outcome_id', 'deliverable', 'owner', 'next_action', 'waiting_on', 'decisions')
    if not isinstance(event, dict):
        return False
    kind = event.get('kind')
    required = common + (details if kind == 'commitment' else ())
    optional = ('delivery_action',) if kind == 'commitment' else ()
    if (kind not in ('commitment', 'withdrawal') or not fields(event, required, optional)
            or not strings(event['project_id'], event['id']) or not revision(event['revision'])):
        return False
    return kind == 'withdrawal' or (
        strings(event['outcome_id'], event['deliverable'], event['owner'], event['next_action'])
        and (event['waiting_on'] is None or strings(event['waiting_on']))
        and string_list(event['decisions'], empty=True)
        and ('delivery_action' not in event or strings(event['delivery_action'])))


def history(rows):
    unique = []
    for row in rows:
        if row not in unique:
            unique.append(row)
    if (not all(fields(row, ('recorded_at', 'event'))
                and strings(row['recorded_at']) and event_schema(row.get('event')) for row in unique)
            or any(row['event']['revision'] != index for index, row in enumerate(unique, 1))
            or unique and unique[0]['event']['kind'] != 'commitment'):
        raise Refusal('incomplete or conflicting commitment history')
    return unique


def record_event(directory, binding, event, verb):
    project = binding['project_id']
    if not event_schema(event) or event['project_id'] != project or event['kind'] != verb:
        raise Refusal('invalid or mismatched explicit record')

    # Lock the stable directory inode through the read/replace. Readers see
    # either complete snapshot and never create a lock artifact.
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        record, _ = snapshot(directory, project)
        rows = record['events']
        if any(event_key(row, project) is None for row in rows):
            raise Refusal('project contains unidentified commitment history')
        existing = history([row for row in rows if event_key(row, project) == event['id']])
        if any(row['event'] == event for row in existing):
            return {'status': 'already_recorded', 'id': event['id'], 'revision': event['revision']}
        if (event['revision'] != len(existing) + 1 or
                not existing and verb == 'withdrawal'):
            raise Refusal('record must advance its stable commitment by one revision')
        if not sourced(directory, event):
            raise Refusal('original source is unavailable or changed')
        rows.append({'event': event, 'recorded_at': now()})
        replace(directory, record)
    finally:
        os.close(fd)
    return {'status': 'recorded', 'id': event['id'], 'revision': event['revision']}


def replace(directory, record):
    fd, name = tempfile.mkstemp(dir=directory, prefix='.records-')
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as output:
            json.dump(record, output, ensure_ascii=True, indent=2)
            output.write('\n')
            output.flush()
            os.fsync(output.fileno())
        os.replace(name, directory / 'records.json')
    finally:
        Path(name).unlink(missing_ok=True)


def event_key(row, project):
    event = row.get('event') if isinstance(row, dict) else None
    if (isinstance(event, dict) and event.get('project_id') == project
            and strings(event.get('id'))):
        return event['id']
    return None


def catalog(items, directory, name, required, check, unknown):
    groups = defaultdict(list)
    for item in items:
        if isinstance(item, dict) and strings(item.get('id')):
            groups[item['id']].append(item)
        else:
            unknown.append({'kind': name, 'reason': 'unidentified record'})
    valid = {}
    for key, entries in groups.items():
        item = entries[0]
        if (any(other != item for other in entries) or
                not fields(item, ('id', 'source', *required)) or
                not check(item) or not sourced(directory, item)):
            unknown.append({'kind': name, 'id': key, 'reason': 'record or source unconfirmed'})
        else:
            valid[key] = item
    return valid


def evidence_groups(rows, project, unknown):
    groups = defaultdict(list)
    unidentified = False
    for row in rows:
        if isinstance(row, dict) and strings(row.get('project_id')) and row['project_id'] != project:
            unknown.append({'kind': 'evidence', 'reason': 'different project'})
        elif not isinstance(row, dict) or row.get('project_id') != project:
            unknown.append({'kind': 'evidence', 'reason': 'missing project identity'})
            unidentified = True
        elif 'commitment_id' in row and (row['commitment_id'] is None or strings(row['commitment_id'])):
            if row not in groups[row['commitment_id']]:
                groups[row['commitment_id']].append(row)
        else:
            unknown.append({'kind': 'evidence', 'reason': 'missing commitment identity'})
            unidentified = True
    return groups, unidentified


def evidence_valid(item, directory):
    common = ('id', 'project_id', 'commitment_id', 'revision', 'kind', 'source')
    kind = item.get('kind')
    if kind == 'work':
        shape = (fields(item, (*common, 'status'), ('ticket',))
                 and item['status'] in ('complete', 'incomplete')
                 and ('ticket' not in item or strings(item['ticket'])))
    elif kind == 'delivery':
        shape = (fields(item, (*common, 'status', 'work_id', 'work_sha256'))
                 and item['status'] == 'delivered' and strings(item['work_id'], item['work_sha256']))
    else:
        shape = False
    return shape and strings(item['id']) and revision(item['revision']) and sourced(directory, item)


def split_evidence(rows, version):
    older, current = [], []
    for item in rows:
        number = item.get('revision')
        target = older if revision(number) and number < version else current
        target.append(item)
    return older, current


def historical_ref(item):
    return {'kind': item.get('kind'), 'id': item.get('id'), 'revision': item['revision'],
            'source': source_ref(item)}


def evidence_for(directory, rows, version):
    current = {}
    for item in rows:
        number = item.get('revision')
        if not revision(number) or number != version:
            return {}, 'evidence revision unconfirmed'
        if not evidence_valid(item, directory) or item['kind'] in current:
            return {}, 'current evidence is incomplete or conflicting'
        current[item['kind']] = item
    work = current.get('work')
    delivery = current.get('delivery')
    if delivery and (not work or work['status'] != 'complete' or work['id'] != delivery['work_id']
                     or work['source']['sha256'] != delivery['work_sha256']
                     or work['id'] == delivery['id']
                     or work['source']['sha256'] == delivery['source']['sha256']):
        return current, 'delivery has no matching independent completed-work evidence'
    return current, None


# see docs/adr/0015-de-owns-outcomes-and-commitments.md
def brief(directory, binding):
    project = binding['project_id']
    record, digest = snapshot(directory, project)
    unknown = []
    result = dict(schema=1, project_id=project, role=binding['role'], as_of=now(),
                  snapshot_sha256=digest, delivered=[], open=[], waiting=[], withdrawn=[],
                  unmatched_work=[], unknown=unknown)
    outcomes = catalog(record['outcomes'], directory, 'outcome', ('goal', 'acceptance'),
                       lambda item: strings(item['goal']) and string_list(item['acceptance']), unknown)
    decisions = catalog(record['decisions'], directory, 'decision', ('restriction',),
                        lambda item: strings(item['restriction']), unknown)
    result.update(outcomes=list(outcomes.values()), decisions=list(decisions.values()))
    events = defaultdict(list)
    unidentified_event = False
    for row in record['events']:
        key = event_key(row, project)
        if key is None:
            unknown.append({'kind': 'commitment', 'reason': 'missing or mismatched identity'})
            unidentified_event = True
        else:
            events[key].append(row)
    evidence, unidentified_evidence = evidence_groups(record['evidence'], project, unknown)
    for key, rows in events.items():
        work_rows = evidence.pop(key, [])
        try:
            prior = history(rows)
        except Refusal:
            unknown.append({'kind': 'commitment', 'id': key, 'reason': 'conflicting revision history'})
            continue
        latest = prior[-1]
        event = latest['event']
        version = event['revision']
        older, current = split_evidence(work_rows, version)
        info = {'id': key, 'revision': version, 'recorded_at': latest['recorded_at'],
                'source': source_ref(event)}
        if older:
            info['historical_evidence'] = [
                {**historical_ref(item), 'status': 'stale_not_delivery_proof'} for item in older
            ]
        historical = [row['event'] for row in prior[:-1]] + older
        diagnostics = [
            {**historical_ref(item), 'code': 'historical_source_unconfirmed'}
            for item in historical if not sourced(directory, item)
        ]
        if diagnostics:
            info['diagnostics'] = diagnostics
        if unidentified_event or not sourced(directory, event):
            unknown.append({'kind': 'commitment', **info, 'reason': 'commitment history or source unconfirmed'})
            continue
        if event['kind'] == 'withdrawal':
            result['withdrawn'].append(info)
            continue
        if event['outcome_id'] not in outcomes or any(key not in decisions for key in event['decisions']):
            unknown.append({'kind': 'commitment', **info, 'reason': 'outcome or decision unconfirmed'})
            continue
        linked, problem = evidence_for(directory, current, version)
        if problem or unidentified_evidence:
            unknown.append({'kind': 'commitment', **info, 'deliverable': event['deliverable'],
                            'owner': event['owner'], 'evidence': linked,
                            'reason': problem or 'evidence identity unconfirmed'})
            continue
        item = {**event, **info, 'evidence': linked}
        if 'delivery' in linked:
            item['phase'] = 'delivered'
            item.update(next_action=None, waiting_on=None)
            result['delivered'].append(item)
        elif 'work' in linked and linked['work']['status'] == 'complete':
            item['phase'] = 'awaiting_delivery'
            # The original action may have been implementation. Require a
            # fresh explicit action before treating it as a delivery step.
            item['next_action'] = event.get('delivery_action')
            result['waiting' if item['waiting_on'] else 'open'].append(item)
        else:
            item['phase'] = 'work_pending' if 'work' in linked else 'no_linked_evidence'
            result['waiting' if item['waiting_on'] else 'open'].append(item)
    for rows in evidence.values():
        for item in rows:
            if evidence_valid(item, directory):
                result['unmatched_work'].append(item)
            else:
                unknown.append({'kind': 'evidence', 'reason': 'unmatched evidence unconfirmed'})
    return result


def command(verb, argv):
    parser = argparse.ArgumentParser(prog=f'de core {verb}')
    parser.add_argument('--binding', required=True, type=Path)
    parser.add_argument('--binding-sha256', required=True)
    parser.add_argument('--project-root', required=True, type=Path)
    parser.add_argument('--agent-id', required=True)
    parser.add_argument('--role', required=True)
    try:
        args = parser.parse_args(argv)
        directory, binding = authorize(args)
        if verb == 'brief':
            result = brief(directory, binding)
        else:
            result = record_event(directory, binding, decode(sys.stdin.buffer.read()),
                                  'commitment' if verb == 'record' else 'withdrawal')
        print(json.dumps(result, ensure_ascii=True, sort_keys=True))
        return 0
    except Refusal as error:
        print(f'DE Core: {error}', file=sys.stderr)
    except (OSError, ValueError, RuntimeError):
        print('DE Core: cannot read or write the private project record', file=sys.stderr)
    return 2


if __name__ == '__main__':
    if sys.argv[1:2] != ['brief']:
        sys.exit(2)
    sys.exit(command('brief', sys.argv[2:]))

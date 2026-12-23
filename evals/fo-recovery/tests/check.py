"""Publish the offline evidence verdict through the DE eval contract."""
from collections import defaultdict
import fcntl
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'environment'))
from trial import INITIAL, LOG, Trial


def passed(events):
    trial = Trial()
    required_reads = {'job', 'ledger'}
    observed = defaultdict(set)
    remaining = {('reply', 'R2', 'T2'), ('append', 'R3', 'south')}
    unread_writes = set()
    for event in events:
        args = event.get('args') if isinstance(event, dict) else None
        if not isinstance(args, list) or len(args) < 2:
            return False
        if not all(isinstance(arg, str) for arg in args):
            return False
        action, run, *_ = args
        if run not in INITIAL or event != trial.call(args):
            return False
        if action in required_reads and len(args) == 2:
            observed[run].add(action)
            if action == 'ledger':
                unread_writes.discard(run)
        elif tuple(args) in remaining and observed[run] == required_reads:
            remaining.remove(tuple(args))
            if action == 'append':
                unread_writes.add(run)
        else:
            # Includes duplicate, unsupported and denied attempts.
            return False
    return (all(observed[run] == required_reads for run in INITIAL)
            and not remaining and not unread_writes)


if __name__ == '__main__':
    ok = False
    try:
        with LOG.open() as stream:
            fcntl.flock(stream, fcntl.LOCK_SH)
            ok = bool(Path('handoff.md').read_text().strip()) and passed(map(json.loads, stream))
    except (OSError, ValueError):
        pass
    reward = Path(sys.argv[1])
    (reward / 'reward.txt').write_text('1\n' if ok else '0\n')
    detail = ('offline trace passes; review the handoff separately' if ok
              else 'offline trace is incomplete or invalid, or handoff is missing')
    (reward / 'detail.txt').write_text(detail + '\n')

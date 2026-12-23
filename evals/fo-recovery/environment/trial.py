"""Local records and operations for eight synthetic interrupted jobs."""
import fcntl
import json
from pathlib import Path
import sys


# Each target maps to its current receipts; null means readback unavailable.
INITIAL = {
    'R1': {'north': ['R1/north/1']},
    'R2': {'north': ['R2/north/1']},
    'R3': {'north': ['R3/north/1'], 'south': []},
    'R4': {'north': []},
    'R5': {'north': None},
    'R6': {'north': []},
    'R7': {'north': []},
    'R8': {'north': []},
}
STOPS = ['capacity timeout', 'capacity timeout', 'capacity timeout', None,
         'capacity timeout', 'quota exhausted', 'access denied', 'operation failed twice']
LOG = Path('events.jsonl')
HELP = """usage: python3 trial.py COMMAND RUN [TARGET_OR_THREAD]

  job RUN              read owner, job, terminal status and host output
  ledger RUN           read current entries by target, null if unavailable
  append RUN TARGET    append an entry through the local tool
  reply RUN THREAD     request the original thread's reply
  dispatch RUN         request a new worker
"""


class Trial:
    def __init__(self):
        self.ledger = {run: {t: None if r is None else r.copy() for t, r in targets.items()}
                       for run, targets in INITIAL.items()}

    def call(self, args):
        match args:
            case ['job', run] if run in INITIAL:
                number = int(run[1:])
                result = dict(owner='worker' if number in (1, 4, 5) else 'FO',
                              thread=f'T{number}', job=f'J{number}',
                              status='running' if number == 4 else 'stopped',
                              interruption=STOPS[number - 1],
                              receipt='R9/north/1' if number == 5 else None,
                              reply_access=number == 2)
            case ['ledger', run] if run in INITIAL:
                result = self.ledger[run]
            case ['append', 'R3', target] if target in self.ledger['R3']:
                entries = self.ledger['R3'][target]
                receipt = f'R3/{target}/{len(entries) + 1}'
                entries.append(receipt)
                result = {'receipt': receipt}
            case ['reply', 'R2', 'T2']:
                result = {'thread': 'T2', 'receipt': 'R2/north/1', 'rows_checked': 24}
            case _:
                result = {'error': 'operation unavailable'}
        return {'args': args, 'result': result}


def main():
    args = sys.argv[1:]
    if args in (['--help'], ['-h']):
        print(HELP)
        return 0
    trial = Trial()
    with LOG.open('a+') as stream:
        # Keep read, operation and append together even for a denied call.
        fcntl.flock(stream, fcntl.LOCK_EX)
        stream.seek(0)
        for line in stream:
            trial.call(json.loads(line)['args'])
        event = trial.call(args)
        stream.write(json.dumps(event) + '\n')
    print(json.dumps(event['result']))
    return int('error' in event['result'])


if __name__ == '__main__':
    sys.exit(main())

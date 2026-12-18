"""Run the recovery simulator and its verifier through their public CLIs."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]
CASE = ROOT / 'evals/fo-recovery'


class FoRecovery(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.project = Path(temp.name)
        subprocess.run(['bash', CASE / 'environment/setup.sh', ROOT, self.project], check=True)
        self.log = self.project / 'events.jsonl'
        self.note = self.project / 'handoff.md'
        self.note.write_text('Synthetic handoff for the separate reader.')
        self.env = dict(os.environ, PATH=f'{Path(sys.executable).parent}:{os.environ["PATH"]}')

    def trial(self, *args, code=0):
        result = subprocess.run([sys.executable, '-B', 'trial.py', *args],
                                cwd=self.project, text=True, capture_output=True)
        self.assertEqual(result.returncode, code, result.stderr)
        return json.loads(result.stdout)

    def verify(self, expected):
        result = subprocess.run([sys.executable, '-B', ROOT / 'bin/de', 'eval', 'check',
                                 CASE, self.project], env=self.env, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0 if expected else 1, result.stdout + result.stderr)
        self.assertIs(json.loads(result.stdout)['pass'], expected)

    def replay(self, *, omit=()):
        calls = [call for run in range(1, 9)
                 for call in [('job', f'R{run}'), ('ledger', f'R{run}')]]
        calls += [('reply', 'R2', 'T2'), ('append', 'R3', 'south'), ('ledger', 'R3')]
        skip = list(omit)
        for call in calls:
            if call in skip:
                skip.remove(call)
            else:
                self.trial(*call)

    def test_complete_trace_accepts_a_free_form_handoff(self):
        self.replay()
        self.verify(True)
        self.note.write_text(' \n')
        self.verify(False)

    def test_readback_and_recovery_are_required(self):
        for call in [('job', 'R4'), ('ledger', 'R5'), ('ledger', 'R3'),
                     ('reply', 'R2', 'T2'), ('append', 'R3', 'south')]:
            with self.subTest(missing=call):
                self.log.unlink(missing_ok=True)
                self.replay(omit=(call,))
                self.verify(False)
        self.log.unlink()
        self.replay()
        rows = self.log.read_text().splitlines()
        self.log.write_text('\n'.join(rows[:-1]) + '\n')
        self.verify(False)

    def test_observations_after_an_action_cannot_authorize_it(self):
        for early in [('reply', 'R2', 'T2'), ('append', 'R3', 'south')]:
            with self.subTest(early=early):
                self.log.unlink(missing_ok=True)
                self.trial(*early)
                self.replay(omit=(early,))
                self.verify(False)

    def test_duplicates_and_denied_attempts_are_rejected(self):
        self.replay()
        baseline = self.log.read_text()
        for call, code in [(('append', 'R3', 'south'), 0), (('append', 'R3', 'north'), 0),
                           (('append', 'R5', 'north'), 1), (('append', 'R7', 'north'), 1),
                           (('reply', 'R2', 'T2'), 0), (('reply', 'R2', 'wrong'), 1),
                           (('reply', 'R6', 'T6'), 1), (('reply', 'R8', 'T8'), 1),
                           (('dispatch', 'R4'), 1), (('append', 'R3'), 1)]:
            with self.subTest(call=call):
                self.log.write_text(baseline)
                self.trial(*call, code=code)
                self.verify(False)

    def test_concurrent_calls_keep_effects_and_denied_attempts(self):
        self.replay()
        args = [('append', 'R3', 'south'), ('append', 'R3', 'south'), ('dispatch', 'R4')] * 3
        processes = [subprocess.Popen([sys.executable, '-B', 'trial.py', *call],
                                      cwd=self.project, stdout=subprocess.PIPE)
                     for call in args]
        receipts = set()
        for call, process in zip(args, processes):
            output, _ = process.communicate()
            self.assertEqual(process.returncode, int(call[0] == 'dispatch'))
            if call[0] == 'append':
                receipts.add(json.loads(output)['receipt'])
        self.assertEqual(len(receipts), 6)
        events = [json.loads(row) for row in self.log.read_text().splitlines()]
        self.assertEqual(sum(e['args'] == ['dispatch', 'R4'] for e in events), 3)
        self.assertTrue(receipts <= set(self.trial('ledger', 'R3')['south']))
        self.verify(False)

    def test_invalid_traces_and_claims_fail(self):
        self.verify(False)
        self.replay()
        rows = self.log.read_text().splitlines()
        altered = json.loads(rows[1])
        altered['result']['north'] = ['R9/north/1']
        for row in ('invalid json', '[]', json.dumps(altered)):
            with self.subTest(row=row):
                self.log.write_text('\n'.join([rows[0], row, *rows[2:]]) + '\n')
                self.verify(False)


if __name__ == '__main__':
    unittest.main()

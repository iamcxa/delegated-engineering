import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parent / 'release_ready.py'
FIXTURES = Path(__file__).resolve().parent / 'fixtures/release_ready'


class ReleaseReadyTests(unittest.TestCase):
    def setUp(self):
        self.pulls = json.loads((FIXTURES / 'pulls.json').read_text())
        self.checks = json.loads((FIXTURES / 'checks.json').read_text())
        self.number = str(self.pulls[0]['number'])
        self.head = self.pulls[0]['headRefOid']
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = Path(tmp.name)

    def run_script(self):
        (self.tmp / 'pulls.json').write_text(json.dumps(self.pulls))
        (self.tmp / 'checks.json').write_text(json.dumps(self.checks))
        return subprocess.run([sys.executable, '-B', str(SCRIPT), str(self.tmp / 'pulls.json'),
                               str(self.tmp / 'checks.json')], capture_output=True, text=True)

    def assert_ready(self):
        done = self.run_script()
        self.assertEqual((done.returncode, done.stdout.split()), (0, [self.number, self.head]))

    def assert_refused(self):
        self.assertEqual(self.run_script().returncode, 1)

    def runs(self, conclusion):
        return [run for run in self.checks['statusCheckRollup'] if run['conclusion'] == conclusion]

    def drop_cancelled(self):
        self.checks['statusCheckRollup'] = self.runs('SUCCESS')

    def test_all_passed(self):
        self.drop_cancelled()
        self.assert_ready()

    def test_cancelled_then_passed_on_the_same_head(self):
        self.assertEqual(len(self.runs('CANCELLED')), 1)
        self.assert_ready()

    def test_passed_then_cancelled(self):
        self.runs('CANCELLED')[0]['startedAt'] = '2099-01-01T00:00:00Z'
        self.assert_refused()

    def test_cancelled_and_only_another_workflow_passed(self):
        self.runs('CANCELLED')[0]['workflowName'] = 'Another workflow'
        self.assert_refused()

    def test_one_failed_even_if_a_later_run_of_its_name_passed(self):
        for conclusion in ('FAILURE', 'TIMED_OUT', 'ACTION_REQUIRED', 'SOMETHING_NEW'):
            with self.subTest(conclusion=conclusion):
                self.checks['statusCheckRollup'][0]['conclusion'] = conclusion
                self.assert_refused()

    def test_one_still_running(self):
        for status in ('IN_PROGRESS', 'QUEUED'):
            with self.subTest(status=status):
                run = self.checks['statusCheckRollup'][1]
                run['status'], run['conclusion'] = status, ''
                self.assert_refused()

    def test_skipped_and_neutral_jobs_do_not_block(self):
        for conclusion in ('SKIPPED', 'NEUTRAL'):
            with self.subTest(conclusion=conclusion):
                extra = dict(self.checks['statusCheckRollup'][1], name=conclusion, conclusion=conclusion)
                self.checks['statusCheckRollup'].append(extra)
                self.assert_ready()

    def test_commit_status(self):
        status = {'__typename': 'StatusContext', 'context': 'external', 'state': 'SUCCESS'}
        self.checks['statusCheckRollup'].append(status)
        self.assert_ready()
        for state in ('PENDING', 'FAILURE', 'ERROR'):
            with self.subTest(state=state):
                status['state'] = state
                self.assert_refused()

    def test_nothing_passed(self):
        skipped = dict(self.checks['statusCheckRollup'][1], conclusion='SKIPPED')
        for rollup in ([], [skipped]):
            with self.subTest(runs=len(rollup)):
                self.checks['statusCheckRollup'] = rollup
                self.assert_refused()

    def test_no_release_pull_request(self):
        self.pulls, self.checks = [], {}
        self.assert_refused()

    def test_head_moved_after_the_checks(self):
        self.checks['headRefOid'] = 'a' * 40
        self.assert_refused()

    def test_pull_request_from_a_fork_is_not_the_release(self):
        fork = dict(copy.deepcopy(self.pulls[0]), number=999, isCrossRepository=True)
        self.pulls.insert(0, fork)
        self.assert_ready()
        self.pulls.pop()
        self.assert_refused()

    def test_two_release_pull_requests_or_a_draft(self):
        self.pulls.append(dict(self.pulls[0], number=999))
        self.assert_refused()
        self.pulls = [dict(self.pulls[0], isDraft=True)]
        self.assert_refused()

    def test_unreadable_input_is_not_a_refusal(self):
        self.checks = {'headRefOid': self.head}
        self.assertEqual(self.run_script().returncode, 2)


if __name__ == '__main__':
    unittest.main()

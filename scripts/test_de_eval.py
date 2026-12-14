import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CASE = ROOT / 'evals' / 'empty-plan-card'
DE = ROOT / 'bin' / 'de'


@unittest.skipUnless(shutil.which('spacedock') and shutil.which('git'), 'needs spacedock and git')
class EvalCheck(unittest.TestCase):
    def test_real_case(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp) / 'project'
            subprocess.run(['bash', str(CASE / 'environment' / 'setup.sh'), str(ROOT), str(project)], check=True, capture_output=True)

            def check(case):
                result = subprocess.run([str(DE), 'eval', 'check', str(case), str(project)], text=True, capture_output=True)
                return result.returncode, json.loads(result.stdout)

            code, output = check(CASE)
            self.assertEqual((code, output['pass']), (1, False))
            subprocess.run(['bash', str(CASE / 'solution' / 'solve.sh')], cwd=project, check=True, capture_output=True)
            code, output = check(CASE)
            self.assertEqual((code, output['pass']), (0, True))
            code, output = check(Path(tmp) / 'missing')
            self.assertEqual((code, output['pass']), (2, False))

    def test_verifier_failure_is_not_a_failed_case(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            fake = project / 'spacedock'
            fake.write_text('#!/bin/sh\nexit 1\n')
            fake.chmod(0o755)
            env = dict(os.environ, PATH=str(project) + os.pathsep + os.environ['PATH'])
            result = subprocess.run([str(DE), 'eval', 'check', str(CASE), str(project)], text=True, capture_output=True, env=env)
            self.assertEqual(result.returncode, 2)
            self.assertFalse(json.loads(result.stdout)['pass'])


class Unreadable(unittest.TestCase):
    def assert_unreadable(self, case, project, setup=None):
        r = subprocess.run([sys.executable, str(DE), 'eval', 'check', case, project],
                           text=True, capture_output=True, preexec_fn=setup)
        self.assertEqual(r.returncode, 2, r.stderr)
        self.assertFalse(json.loads(r.stdout)['pass'])

    def test_relative_case_from_removed_cwd(self):
        with tempfile.TemporaryDirectory() as tmp:
            gone = Path(tmp) / 'gone'
            gone.mkdir()

            def setup():
                os.chdir(gone)
                os.rmdir(gone)
            self.assert_unreadable('evals/empty-plan-card', tmp, setup)

    def test_symlink_loop_case_or_project(self):
        with tempfile.TemporaryDirectory() as tmp:
            loop = Path(tmp) / 'loop'
            loop.symlink_to(loop)
            self.assert_unreadable(str(loop), tmp)
            self.assert_unreadable(str(CASE), str(loop))


if __name__ == '__main__':
    unittest.main()

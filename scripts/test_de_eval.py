import json
import os
import shutil
import subprocess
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


if __name__ == '__main__':
    unittest.main()

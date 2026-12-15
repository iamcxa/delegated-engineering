import itertools
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class AutoSeatsTest(unittest.TestCase):
    def test_all_dispatch_and_council_seats_use_auto(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            (project / 'docs/dev').mkdir(parents=True)
            fake = project / 'spacedock'
            fake.write_text("#!/bin/sh\nprintf '%s\\n' '{\"entities\":[{\"status\":\"build\"}]}'\n")
            fake.chmod(0o755)
            env = {**os.environ, 'PATH': str(project) + os.pathsep + os.environ.get('PATH', '')}
            for cost in ('standard', 'low'):
                (project / '.delegated-engineering.yaml').write_text(f'cost: {cost}\n')
                for role, level, family in itertools.product(
                    ('build', 'test', 'verify', 'review', 'council', 'fo'),
                    ('simple', 'medium', 'complex'), ('claude', 'codex', 'gemini')
                ):
                    if role == 'council' and level == 'simple':
                        continue
                    with self.subTest(cost=cost, role=role, level=level, family=family):
                        task = ['--task', 'example'] if role in ('build', 'test', 'verify', 'review') else []
                        family_arg = '--after' if role in ('verify', 'review') else '--family'
                        run = subprocess.run([ROOT / 'bin/de', 'dispatch', 'model', '--role', role,
                                              '--level', level, family_arg, family, *task], cwd=project, env=env,
                                             text=True, capture_output=True, check=True)
                        self.assertEqual(json.loads(run.stdout)['settings']['modeId'], 'auto')
                run = subprocess.run([ROOT / 'bin/de', 'dispatch', 'model', '--role', 'nightly'],
                                     cwd=project, text=True, capture_output=True, check=True)
                self.assertEqual(json.loads(run.stdout)['settings']['modeId'], 'auto')
                for options in (2, 3):
                    question = project / 'question.md'
                    question.write_text(f'---\nrisk: no\nplaces: 1\nundo: easy\noptions: {options}\n---\n')
                    run = subprocess.run([sys.executable, ROOT / 'scripts/council.py', 'classify', question],
                                         cwd=project, text=True, capture_output=True, check=True)
                    lines = run.stdout.splitlines()
                    self.assertEqual(lines[0], 'simple' if options == 2 else 'complex')
                    self.assertEqual(len(lines[1:]), 3)
                    for line in lines[1:]:
                        self.assertEqual(len(line.split()), 4)
                        self.assertEqual(line.split()[3], 'auto')

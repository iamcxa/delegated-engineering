import contextlib
import importlib.util
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('de_rulings', Path(__file__).resolve().parents[1] / 'bin/de_rulings.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


class RulingsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        os.system(f'git -C {self.root} init -q')
        self.state = self.root / 'docs/plan/.spacedock-state'
        self.state.mkdir(parents=True)
        (self.root / 'docs/plan/README.md').write_text('state: .spacedock-state\n')
        self.ledger = self.state / 'rulings.md'
        self.ledger.write_text('Baseline: Q72\n')
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        self.progress = self.bin / 'paseo-progress'
        self.progress.write_text('#!/bin/sh\nprintf "Open\\n  Q74: unanswered\\nAnswered\\n  Q73 (Example): A\\n"\n')
        self.progress.chmod(0o755)
        self.old = os.getcwd()
        os.chdir(self.root)
        self.addCleanup(os.chdir, self.old)

    def run_check(self, path):
        with patch.dict(os.environ, {'PATH': path}), contextlib.redirect_stdout(io.StringIO()) as out, contextlib.redirect_stderr(io.StringIO()) as err:
            status = mod.check_rulings(self.root, [])
        return status, out.getvalue(), err.getvalue()

    def test_unmarked_and_marked(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        status, out, _ = self.run_check(path)
        self.assertEqual(status, 1)
        self.assertIn('Q73', out)
        self.assertNotIn('Q74', out)
        self.ledger.write_text('Baseline: Q72\nRuling: Q73 | ADR: none — no decision record needed\n')
        self.assertEqual(self.run_check(path)[0], 0)

    def test_missing_and_failing_progress(self):
        path = os.environ['PATH']
        self.assertEqual(self.run_check(path)[0], 2)
        self.progress.write_text('#!/bin/sh\necho unavailable >&2\nexit 1\n')
        status, _, error = self.run_check(str(self.bin) + os.pathsep + path)
        self.assertEqual(status, 2)
        self.assertIn('unavailable', error)

    def test_gate_mark_on_asking_card(self):
        card = self.state / 'task.md'
        card.write_text('---\ngates:\n  resolution:\n    id: resolution:task:1\n    by: person:captain\n    reason: Q73\n  application:\n---\n')
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.assertEqual(self.run_check(path)[0], 1)
        card.write_text(card.read_text() + '\nRuling: Q73 | ADR: docs/adr.md\n')
        self.assertEqual(self.run_check(path)[0], 0)


if __name__ == '__main__':
    unittest.main()

import contextlib
import importlib.util
import io
from pathlib import Path
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('de_title', ROOT / 'bin/de_title.py')
title = importlib.util.module_from_spec(spec)
spec.loader.exec_module(title)


class TitleTests(unittest.TestCase):
    def test_titles(self):
        cases = [('feat(): x', False), ('Revert "feat: x"', False), ('feat x', False),
                 ('Add a thing', False), ('feat:x', True), ('FEAT: x', True),
                 ('feat: ', True), ('  feat: x', True), ('feat(two words): x', True),
                 ('feat(a)!: x', True), ('fix(a,b): x', True), ('chore(deps): bump x', True),
                 ('docs(dev): state the rule', True)]
        for value, passed in cases:
            with self.subTest(title=value):
                out = io.StringIO()
                with contextlib.redirect_stdout(out):
                    code = title.check_title(ROOT, [value])
                self.assertEqual((code, out.getvalue()), (0, 'ok\n') if passed else (1, 'not a title release-please can parse\n'))

    def test_argument_counts(self):
        for args in ([], ['a', 'b']):
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(title.check_title(ROOT, args), 2)

    def test_entry(self):
        result = subprocess.run([str(ROOT / 'bin/de'), 'check', 'title', 'feat: x'], capture_output=True, text=True)
        self.assertEqual((result.returncode, result.stdout), (0, 'ok\n'))

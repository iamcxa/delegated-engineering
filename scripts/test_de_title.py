import contextlib
import importlib.util
import io
from pathlib import Path
import subprocess
import unittest
from unittest.mock import patch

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
        for args in (['a', 'b'],):
            with contextlib.redirect_stderr(io.StringIO()):
                self.assertEqual(title.check_title(ROOT, args), 2)

    def test_stdin_title_is_read_unchanged(self):
        for value in ('fix: $(example)', 'fix: `example`', "fix: 'single' and \"double\""):
            with self.subTest(value=value), patch('sys.stdin', io.StringIO(value + '\n')), \
                    patch.object(title, 'valid_title', return_value=True) as validate, \
                    contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(title.check_title(ROOT, []), 0)
                validate.assert_called_once_with(value)

    def test_stdin_single_line_and_multiline(self):
        for value, expected in (('fix: one\n', 0), ('fix: one', 0), ('fix: one\nsecond\n', 1),
                                ('fix: one\n\n', 1), ('', 1)):
            with self.subTest(value=value):
                result = subprocess.run([str(ROOT / 'bin/de'), 'check', 'title'], input=value,
                                        capture_output=True, text=True)
                self.assertEqual(result.returncode, expected)

    def test_entry(self):
        result = subprocess.run([str(ROOT / 'bin/de'), 'check', 'title', 'feat: x'], capture_output=True, text=True)
        self.assertEqual((result.returncode, result.stdout), (0, 'ok\n'))

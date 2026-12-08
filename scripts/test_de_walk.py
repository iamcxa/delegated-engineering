import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
import subprocess
import unittest

spec = importlib.util.spec_from_file_location('de_walk', Path(__file__).resolve().parents[1] / 'bin/de_walk.py')
walk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(walk)


class WalkTests(unittest.TestCase):
    def run_card(self, scope, report='', older='', heading='verify'):
        with tempfile.TemporaryDirectory() as tmp:
            card = Path(tmp) / 'card.md'
            card.write_text('## Scope\n' + scope + '\n' + older + '\n## Stage Report: ' + heading + '\n' + report, encoding='utf-8')
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                code = walk.check_walk(Path('.'), [str(card)])
            return code, out.getvalue()

    def test_cases(self):
        scope = 'Walk: user | see it'
        cases = [
            (scope, 'Walk run: user | v1 | proof | see it', (0, 'ok\n')),
            (scope, '', (1, 'see it\n')),
            ('Proof: command', '', (0, 'ok\n')),
            (scope, 'Walk run: none | unavailable | see it', (0, 'ok\n')),
            (scope, 'Walk run: none | see it', (1, 'see it\n')),
            (scope, 'Walk run: agent | v1 | proof | see it', (1, 'see it\n')),
            (scope, '- DONE: Walk run: user | v1 | proof | see it', (0, 'ok\n')),
            (scope + '\nWalk: agent | read it', 'Walk run: user | v1 | proof | see it', (1, 'read it\n')),
        ]
        for s, report, expected in cases:
            with self.subTest(report=report, scope=s):
                self.assertEqual(self.run_card(s, report), expected)
        self.assertEqual(self.run_card(scope, '', '## Stage Report: verify\nWalk run: user | v1 | proof | see it'), (1, 'see it\n'))

    def test_errors(self):
        for args in ([], ['/no/such/card']):
            err = io.StringIO()
            with contextlib.redirect_stderr(err):
                self.assertEqual(walk.check_walk(Path('.'), args), 2)
            self.assertEqual(len(err.getvalue().splitlines()), 1)

    def test_pipe_criterion_is_held(self):
        self.assertEqual(self.run_card('Walk: user | a | b', 'Walk run: none | reason | a | b'), (1, 'a | b\n'))

    def test_list_scope_items(self):
        for marker in ('-', '*'):
            with self.subTest(marker=marker):
                self.assertEqual(self.run_card(f'{marker} Walk: user | see it'), (1, 'see it\n'))
                self.assertEqual(self.run_card(f'{marker} Walk: user | see it', 'Walk run: user | v1 | proof | see it'), (0, 'ok\n'))

    def test_entry_process(self):
        entry = Path(__file__).resolve().parents[1] / 'bin/de'
        with tempfile.TemporaryDirectory() as tmp:
            card = Path(tmp) / 'card.md'
            card.write_text('## Scope\nWalk: user | see it\n## Stage Report: verify\n', encoding='utf-8')
            held = subprocess.run([str(entry), 'check', 'walk', str(card)], capture_output=True, text=True)
            self.assertEqual((held.returncode, held.stdout), (1, 'see it\n'))
            card.write_text(card.read_text() + 'Walk run: user | v1 | proof | see it\n', encoding='utf-8')
            passed = subprocess.run([str(entry), 'check', 'walk', str(card)], capture_output=True, text=True)
            self.assertEqual((passed.returncode, passed.stdout), (0, 'ok\n'))
            missing = subprocess.run([str(entry), 'check', 'walk', str(card.parent / 'missing')], capture_output=True, text=True)
            self.assertEqual(missing.returncode, 2)
            self.assertEqual(len(missing.stderr.splitlines()), 1)

    def test_newest_suffixed_report_with_walk(self):
        self.assertEqual(self.run_card('Walk: user | see it', 'Walk run: user | v1 | proof | see it', heading='verify (cycle 2)'), (0, 'ok\n'))

    def test_newest_suffixed_report_without_walk(self):
        older = '## Stage Report: verify\nWalk run: user | v1 | proof | see it'
        self.assertEqual(self.run_card('Walk: user | see it', older=older, heading='verify (cycle 2)'), (1, 'see it\n'))

    def test_none_reason_contains_separator(self):
        self.assertEqual(self.run_card('Walk: user | see it', 'Walk run: none | a | b | see it'), (0, 'ok\n'))
        self.assertEqual(self.run_card('Walk: user | see it', 'Walk run: none |  |  | see it'), (1, 'see it\n'))

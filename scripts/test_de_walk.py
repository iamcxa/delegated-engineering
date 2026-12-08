import contextlib
import importlib.util
import io
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('de_walk', Path(__file__).resolve().parents[1] / 'bin/de_walk.py')
walk = importlib.util.module_from_spec(spec)
spec.loader.exec_module(walk)


class WalkTests(unittest.TestCase):
    def run_card(self, scope, report='', older=''):
        with tempfile.TemporaryDirectory() as tmp:
            card = Path(tmp) / 'card.md'
            card.write_text('## Scope\n' + scope + '\n' + older + '\n## Stage Report: verify\n' + report, encoding='utf-8')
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

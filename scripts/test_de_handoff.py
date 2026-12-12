import contextlib
import importlib.util
import io
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('de_handoff', Path(__file__).resolve().parents[1] / 'bin/de_handoff.py')
handoff = importlib.util.module_from_spec(spec)
spec.loader.exec_module(handoff)

OWED = 'Outcome: x\nHandoff: outcome -> last-task\n'


class HandoffTests(unittest.TestCase):
    def run_card(self, scope, tail=''):
        with tempfile.TemporaryDirectory() as tmp:
            card = Path(tmp) / 'card.md'
            card.write_text('## Scope\n' + scope + '\n' + tail, encoding='utf-8')
            return self.run_path(card)

    def run_path(self, path):
        out = io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            code = handoff.check_handoff(Path('.'), [str(path)])
        return code, out.getvalue()

    def test_no_handoff_owed(self):
        self.assertEqual(self.run_card('Outcome: x\n'), (0, 'ok\n'))

    def test_owed_and_missing(self):
        self.assertEqual(self.run_card(OWED), (1, 'Handoff: outcome -> last-task\n'))

    def test_owed_and_answered(self):
        tail = '## Notes\nHanded: outcome | T9 | task/walk/1.md\n'
        self.assertEqual(self.run_card(OWED, tail), (0, 'ok\n'))

    def test_handed_line_needs_ticket_and_path(self):
        self.assertEqual(self.run_card(OWED, '## Notes\nHanded: outcome | T9\n')[0], 1)

    def test_handed_line_in_scope_does_not_answer(self):
        self.assertEqual(self.run_card(OWED + 'Handed: outcome | T9 | p\n')[0], 1)

    def test_bullet_and_numbered_handoff_lines_are_owed(self):
        for line in ('- Handoff: outcome -> t', '1. Handoff: outcome -> t'):
            with self.subTest(line=line):
                self.assertEqual(self.run_card(line + '\n'), (1, 'Handoff: outcome -> t\n'))

    def test_one_handed_line_does_not_answer_two_handoffs(self):
        scope = 'Handoff: direction -> a\nHandoff: outcome -> b\n'
        code, out = self.run_card(scope, '## Notes\nHanded: outcome | T9 | p\n')
        self.assertEqual((code, out), (1, 'Handoff: direction -> a\n'))
        self.assertEqual(self.run_card(scope, '## Notes\nHanded: outcome | T9 | p\nHanded: direction | T8 | q\n'), (0, 'ok\n'))

    def test_unreadable_card(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(self.run_path(Path(tmp) / 'missing.md')[0], 2)
        self.assertEqual(handoff.check_handoff(Path('.'), []), 2)


if __name__ == '__main__':
    unittest.main()

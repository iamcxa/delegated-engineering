import contextlib
import importlib.util
import io
import subprocess
import sys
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
            card.write_text('---\nbuilder: build-agent-1\n---\n## Scope\n' + scope + '\n' + tail, encoding='utf-8')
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
        tail = '## Notes\nRan: outcome | stand-in-2 | task/walk/1.md\n'
        self.assertEqual(self.run_card(OWED, tail), (0, 'ok\n'))

    def test_ran_line_needs_who_and_path(self):
        self.assertEqual(self.run_card(OWED, '## Notes\nRan: outcome | stand-in-2\n')[0], 1)

    def test_ran_line_in_scope_does_not_answer(self):
        self.assertEqual(self.run_card(OWED + 'Ran: outcome | stand-in-2 | p\n')[0], 1)

    def test_bullet_and_numbered_handoff_lines_are_owed(self):
        for line in ('- Handoff: outcome -> t', '1. Handoff: outcome -> t'):
            with self.subTest(line=line):
                self.assertEqual(self.run_card(line + '\n'), (1, 'Handoff: outcome -> t\n'))

    def test_one_ran_line_does_not_answer_two_handoffs(self):
        scope = 'Handoff: direction -> a\nHandoff: outcome -> b\n'
        code, out = self.run_card(scope, '## Notes\nRan: outcome | stand-in-2 | p\n')
        self.assertEqual((code, out), (1, 'Handoff: direction -> a\n'))
        self.assertEqual(self.run_card(scope, '## Notes\nRan: outcome | stand-in-2 | p\nRan: direction | stand-in-3 | q\n'), (0, 'ok\n'))

    def test_ran_line_naming_the_builder_is_refused(self):
        self.assertEqual(self.run_card(OWED, '## Notes\nRan: outcome | Build-Agent-1 | p\n'), (1, 'Handoff: outcome -> last-task\n'))

    def test_builder_spelled_with_spaces_or_quotes_is_refused(self):
        for who in ('build-agent-1  ', '"build-agent-1"', " 'Build-Agent-1' "):
            with self.subTest(who=who):
                self.assertEqual(self.run_card(OWED, '## Notes\nRan: outcome | %s | p\n' % who), (1, 'Handoff: outcome -> last-task\n'))

    def test_blank_who_does_not_answer(self):
        for who in ('""', "''", '" "'):
            with self.subTest(who=who):
                self.assertEqual(self.run_card(OWED, '## Notes\nRan: outcome | %s | p\n' % who)[0], 1)

    def test_card_without_a_builder_cannot_be_checked(self):
        with tempfile.TemporaryDirectory() as tmp:
            card = Path(tmp) / 'card.md'
            card.write_text('## Scope\n' + OWED + '## Notes\nRan: outcome | stand-in-2 | p\n', encoding='utf-8')
            self.assertEqual(self.run_path(card), (1, 'Handoff: outcome -> last-task\n'))

    def test_the_public_command_holds_an_owed_handoff_until_it_ran(self):
        with tempfile.TemporaryDirectory() as tmp:
            card = Path(tmp) / 'card.md'
            owed = '---\nbuilder: build-agent-1\n---\n## Scope\n' + OWED
            for tail, expected in (('', (1, 'Handoff: outcome -> last-task\n')),
                                   ('## Notes\nRan: outcome | stand-in-2 | task/walk/1.md\n', (0, 'ok\n'))):
                card.write_text(owed + tail, encoding='utf-8')
                run = subprocess.run([sys.executable, '-B', str(Path(__file__).resolve().parents[1] / 'bin/de'),
                                      'check', 'handoff', str(card)], capture_output=True, text=True)
                self.assertEqual((run.returncode, run.stdout), expected)

    def test_unreadable_card(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(self.run_path(Path(tmp) / 'missing.md')[0], 2)
        self.assertEqual(handoff.check_handoff(Path('.'), []), 2)


if __name__ == '__main__':
    unittest.main()

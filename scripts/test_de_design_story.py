import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIELDS = ('Who:', 'Goal:', 'Problem:', 'Ends when:', 'Step ', 'Already there:', 'Asked before:')
COMPLETE = [
    'Who: Ana, a warehouse clerk',
    'Goal: move one delivery to another day | so no driver comes on the wrong day | docs/dev/card.md',
    'Problem: a driver came on the wrong day on 2026-01-05 (log/deliveries)',
    'Ends when: the delivery shows its new day',
    'Step 1: the list of deliveries -> press the delivery -> it opens',
    'Step 2: the open delivery -> press the day -> a calendar shows',
    'Step 3: the calendar -> press Friday -> the list shows Friday',
    'Already there: cancel a delivery -> step 2',
    'Asked before: show the old day too | docs/dev/card.md -> step 3',
]


def changed(number, line):
    lines = list(COMPLETE)
    lines[number - 1:number] = [] if line is None else [line]
    return lines


class DesignStoryTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def run_de(self, *args):
        return subprocess.run([sys.executable, str(ROOT / 'bin/de'), 'design', 'story', *args],
                              capture_output=True, text=True, encoding='utf-8')

    def check(self, lines):
        story = self.root / 'story.md'
        story.write_text('\n'.join(lines) + '\n', encoding='utf-8')
        result = self.run_de(str(story))
        return result.returncode, result.stdout.splitlines()

    def assert_passes(self, lines):
        self.assertEqual(self.check(lines), (0, ['ok']))

    def assert_one_gap(self, lines, at=None):
        status, output = self.check(lines)
        self.assertEqual((status, len(output)), (1, 1), output)
        if at:
            self.assertEqual(int(output[0].split()[1].rstrip(':')), at, output)

    def test_a_complete_story_passes(self):
        self.assert_passes(COMPLETE)
        self.assert_passes([COMPLETE[0], '', *COMPLETE[1:]])

    def test_new_screen_unknown_problem_and_no_wish_pass(self):
        lines = changed(9, 'Asked before: none | docs/dev cards and docs/adr')
        lines[7] = 'Already there: none'
        lines[2] = 'Problem: unknown; I would ask what happened the last time'
        self.assert_passes(lines)

    def test_four_and_five_steps_pass(self):
        more = ['Step 4: a -> b -> c', 'Step 5: d -> e -> f']
        for count in (1, 2):
            with self.subTest(steps=3 + count):
                self.assert_passes(COMPLETE[:7] + more[:count] + COMPLETE[7:])

    def test_a_placeholder_from_a_gap_line_pasted_back_is_one_gap(self):
        suggested = set()
        for number, line in (
            (2, 'Goal: move a delivery'),
            (5, 'Step 1: a'),
            (8, 'Already there: cancel a delivery'),
            (9, 'Asked before: show the old day'),
            (9, 'Asked before: none'),
        ):
            for gap in self.check(changed(number, line))[1]:
                suggested.update(re.findall(r'<[^<>]*>', gap))
        self.assertGreater(len(suggested), 5)
        for placeholder in sorted(suggested):
            with self.subTest(placeholder=placeholder):
                self.assert_one_gap(changed(6, f'Step 2: a -> {placeholder} -> c'), at=6)

    def test_a_date_written_against_chinese_text_counts(self):
        self.assert_passes(changed(3, 'Problem: 司機在2026-01-05來錯天'))

    def test_a_goal_without_its_reason_and_where_it_is_recorded_is_one_gap(self):
        for line in ('Goal: move a delivery',
                     'Goal: move a delivery | so no driver waits',
                     'Goal: move a delivery |  | docs/dev/card.md',
                     'Goal: move a delivery | so no driver waits |',
                     'Goal: move a delivery | so no driver waits | docs/dev/card.md |',
                     'Goal: move a delivery | <his words on why he wants this screen> | <where they are recorded>'):
            with self.subTest(line=line):
                self.assert_one_gap(changed(2, line), at=2)

    def test_a_reason_never_given_passes_with_what_was_searched(self):
        self.assert_passes(changed(2, 'Goal: move a delivery | unknown | docs/dev cards and docs/adr'))

    def test_each_missing_line_is_one_gap(self):
        for number in (1, 2, 3, 4, 8, 9):
            with self.subTest(missing=COMPLETE[number - 1]):
                self.assert_one_gap(changed(number, None))

    def test_a_field_written_twice_is_one_gap_on_the_second(self):
        for number in (1, 2, 3, 4):
            with self.subTest(twice=COMPLETE[number - 1]):
                self.assert_one_gap(COMPLETE + [COMPLETE[number - 1]], at=10)

    def test_a_placeholder_or_empty_value_is_one_gap(self):
        for number, line in (
            (1, 'Who: <one person and their role>'),
            (1, 'Who:'),
            (2, 'Goal: <goal>'),
            (3, 'Problem: <what really happened, with its date and where it is recorded>'),
            (4, 'Ends when: <what can be seen on the screen when it is done>'),
            (5, 'Step 1: <what they see> -> <the one thing they press or type> -> <what changes>'),
            (8, 'Already there: <one thing the screen does today> -> <step n | the place that opens it>'),
            (9, 'Asked before: none | <what you searched>'),
        ):
            with self.subTest(line=line):
                self.assert_one_gap(changed(number, line), at=number)

    def test_the_guides_own_template_does_not_pass(self):
        guide = self.run_de()
        self.assertEqual(guide.returncode, 0)
        status, output = self.check([x for x in guide.stdout.splitlines() if x.startswith(FIELDS)])
        self.assertEqual(status, 1, output)

    def test_two_or_six_steps_are_one_gap(self):
        self.assert_one_gap(changed(7, None))
        self.assert_one_gap(COMPLETE[:7] + [f'Step {n}: a -> b -> c' for n in (4, 5, 6)] + COMPLETE[7:])

    def test_steps_out_of_order_are_one_gap(self):
        lines = list(COMPLETE)
        lines[5], lines[6] = lines[6], lines[5]
        self.assert_one_gap(lines, at=6)

    def test_a_step_without_its_three_parts_is_one_gap(self):
        for line in ('Step 2: the open delivery -> press the day', 'Step 2: a ->  -> c', 'Step 2: a -> b -> c -> d'):
            with self.subTest(line=line):
                self.assert_one_gap(changed(6, line), at=6)

    def test_a_problem_without_a_date_is_one_gap(self):
        self.assert_one_gap(changed(3, 'Problem: a driver came on the wrong day'), at=3)

    def test_a_wish_without_source_or_place_is_one_gap_each(self):
        for line in ('Asked before: show the old day too -> step 3',
                     'Asked before: show the old day too | docs/dev/card.md',
                     'Asked before: show the old day too | -> step 3',
                     'Asked before: none'):
            with self.subTest(line=line):
                self.assert_one_gap(changed(9, line), at=9)
        status, output = self.check(changed(9, 'Asked before: show the old day too'))
        self.assertEqual((status, len(output)), (1, 2), output)

    def test_a_thing_already_there_without_a_place_is_one_gap(self):
        for line in ('Already there: cancel a delivery', 'Already there: cancel a delivery ->'):
            with self.subTest(line=line):
                self.assert_one_gap(changed(8, line), at=8)

    def test_any_line_that_is_not_a_field_is_a_gap(self):
        for line in ('# Story', '- note', 'Note: later', '  and more', 'Step two: a -> b -> c'):
            with self.subTest(line=line):
                self.assert_one_gap(COMPLETE + [line], at=10)

    def test_no_file_prints_the_guide(self):
        result = self.run_de()
        self.assertEqual(result.returncode, 0)
        self.assertGreater(len(result.stdout.splitlines()), 20)

    def test_a_file_that_cannot_be_read_exits_two_with_the_reason(self):
        binary = self.root / 'binary.md'
        binary.write_bytes(b'\xff\xfe\x00')
        for args in ((str(self.root / 'absent.md'),), (str(self.root),), (str(binary),), ('a.md', 'b.md')):
            with self.subTest(args=args):
                result = self.run_de(*args)
                self.assertEqual((result.returncode, result.stdout), (2, ''))
                self.assertTrue(result.stderr)


if __name__ == '__main__':
    unittest.main()

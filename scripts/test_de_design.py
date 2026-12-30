import contextlib
import io
import os
import re
import shutil
import signal
import struct
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
FIELDS = ('Who:', 'Goal:', 'Problem:', 'Ends when:', 'Step ', 'Must know:', 'Already there:', 'Asked before:')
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
    'Must know: Ana | step 3: which day does the delivery come? | Friday',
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
            (10, 'Must know: Ana'),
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
        for number in (1, 2, 3, 4, 8, 9, 10):
            with self.subTest(missing=COMPLETE[number - 1]):
                self.assert_one_gap(changed(number, None))

    def test_a_field_written_twice_is_one_gap_on_the_second(self):
        for number in (1, 2, 3, 4):
            with self.subTest(twice=COMPLETE[number - 1]):
                self.assert_one_gap(COMPLETE + [COMPLETE[number - 1]], at=11)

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
            (10, 'Must know: <person> | <step n: question it answers unpressed> | <the right answer>'),
        ):
            with self.subTest(line=line):
                self.assert_one_gap(changed(number, line), at=number)

    def test_a_slot_left_in_one_part_of_a_line_is_one_gap(self):
        for number, line in (
            (1, 'Who: <person | role>'),
            (2, 'Goal: move a delivery | so no driver waits | <file>'),
            (5, 'Step 1: the list -> <press> -> it opens'),
            (8, 'Already there: cancel a delivery -> <place>'),
            (8, 'Already there: cancel a delivery -> <screen | place>'),
            (9, 'Asked before: show the old day too | <file> -> step 3'),
            (9, 'Asked before: none | <searched>'),
            (10, 'Must know: Ana | step 3: which day does the delivery come? | <answer>'),
        ):
            with self.subTest(line=line):
                self.assert_one_gap(changed(number, line), at=number)

    def test_angle_brackets_within_an_answer_are_not_a_slot(self):
        for number, line in (
            (5, 'Step 1: the list -> press <Enter> on the delivery -> it opens'),
            (5, 'Step 1: the list -> select A | <b> | C -> it opens'),
            (10, 'Must know: Ana | which route? | A -> <Depot>'),
        ):
            with self.subTest(line=line):
                self.assert_passes(changed(number, line))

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

    def test_a_must_know_without_its_three_parts_is_one_gap(self):
        for line in ('Must know: Ana', 'Must know: Ana | which day?', 'Must know: Ana | which day? |',
                     'Must know: | which day? | Friday', 'Must know: Ana | which day? | Friday | Monday'):
            with self.subTest(line=line):
                self.assert_one_gap(changed(10, line), at=10)

    def test_a_must_know_for_each_kind_of_person_passes(self):
        self.assert_passes(COMPLETE + ['Must know: a driver | is my trip still on? | no, it moved to Friday'])

    def test_any_line_that_is_not_a_field_is_a_gap(self):
        for line in ('# Story', '- note', 'Note: later', '  and more', 'Step two: a -> b -> c'):
            with self.subTest(line=line):
                self.assert_one_gap(COMPLETE + [line], at=11)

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

STAND_IN = """
import os, sys, time, zlib
from pathlib import Path
options = dict(a[2:].split('=', 1) for a in sys.argv[1:] if a.startswith('--') and '=' in a)
wrapper = Path(sys.argv[-1][len('file://'):]).read_text()
opened = wrapper.split('src="')[1].split('"')[0]
log = Path(os.environ['STAND_LOG'])
with open(log, 'a') as out:
    out.write(options['window-size'] + ' ' + opened.rpartition('index.html')[2] + chr(10))
with open(str(log) + '.pids', 'a') as out:
    out.write(str(os.getpid()) + chr(10))
mode = os.environ.get('STAND_MODE', 'ok')
if mode == 'hang':
    time.sleep(30)
if mode == 'alone':
    time.sleep(1)
    for pid in Path(str(log) + '.pids').read_text().split():
        try:
            if int(pid) != os.getpid() and not os.kill(int(pid), 0):
                sys.exit(3)
        except ProcessLookupError:
            pass
for _ in range(200):
    if len(log.read_text().splitlines()) >= int(os.environ.get('STAND_PEERS', '1')):
        break
    time.sleep(0.05)
else:
    sys.exit(3)
if mode == 'error':
    print('[1:2:INFO:CONSOLE(3)] "Uncaught TypeError: boom", source: file:///x (3)', file=sys.stderr)
if mode != 'none':
    seen = opened.replace('?plain', '') if mode == 'no-plain' else opened
    if mode == 'one-plain' and '?plain' in opened:
        seen = 'plain'
    drawn = 'same' if mode == 'same' else seen + options['window-size']
    end = '' if mode in ('half', 'half-slow') else '49454e44ae426082'
    Path(options['screenshot']).write_bytes(drawn.encode() + bytes.fromhex(end))
if mode == 'linger' or mode == 'half-slow' and len(log.read_text().splitlines()) <= 7:
    time.sleep(30)
"""


def steps_story(count):
    return ''.join(f'Step {n}: a -> b -> c\n' for n in range(1, count + 1))


class Folder(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        self.page = self.root / 'index.html'
        self.page.write_text('<p>page</p>', encoding='utf-8')
        (self.root / 'story.md').write_text(steps_story(3), encoding='utf-8')

    def design(self, *args, env=None):
        return subprocess.run([sys.executable, str(ROOT / 'bin/de'), 'design', *args],
                              capture_output=True, text=True, encoding='utf-8', env=env)


class DesignDrawTests(Folder):
    def test_draw_prints_its_text(self):
        result = self.design('draw')
        self.assertEqual((result.returncode, result.stderr), (0, ''))
        self.assertGreater(len(result.stdout.splitlines()), 20)

    def test_draw_takes_no_argument(self):
        result = self.design('draw', 'index.html')
        self.assertEqual((result.returncode, result.stdout), (2, ''))


class DesignLookTests(Folder):
    def setUp(self):
        super().setUp()
        tools = self.root / 'tools'
        tools.mkdir()
        chrome = tools / 'google-chrome'
        chrome.write_text(f'#!{sys.executable}\n{STAND_IN}', encoding='utf-8')
        chrome.chmod(0o755)
        self.temporary = self.root / 'temporary'
        self.temporary.mkdir()
        self.log = self.root / 'runs.log'
        self.env = {**os.environ, 'PATH': f'{tools}{os.pathsep}{os.environ["PATH"]}',
                    'STAND_LOG': str(self.log), 'TMPDIR': str(self.temporary)}

    def look(self, *args, mode='ok', peers=1):
        self.log.write_text('')
        env = {**self.env, 'STAND_MODE': mode, 'STAND_PEERS': str(peers)}
        result = self.design('look', *(args or (str(self.page),)), env=env)
        return result.returncode, result.stdout.splitlines()

    def runs(self):
        return sorted(self.log.read_text().splitlines())

    def assert_reader_handoff(self, output):
        instructions = (ROOT / 'skills/design-draw/look.md').read_text(encoding='utf-8').splitlines()
        self.assertTrue(instructions)
        self.assertEqual(output[-len(instructions):], instructions)
        return output[:-len(instructions)]

    def test_two_pictures_a_step_and_one_phone_picture_all_at_once(self):
        status, output = self.look(peers=7)
        self.assertEqual(status, 0, output)
        self.assertEqual(self.runs(), ['1440,1000 #1', '1440,1000 #2', '1440,1000 #3',
                                       '1440,1000 ?plain#1', '1440,1000 ?plain#2', '1440,1000 ?plain#3', '390,844 #1'])
        pictures = [str(self.root / 'look' / name)
                    for name in ('step-1.png', 'step-2.png', 'step-3.png',
                                 'plain-1.png', 'plain-2.png', 'plain-3.png', 'phone.png')]
        self.assertEqual(self.assert_reader_handoff(output), ['ok', *pictures])
        self.assertTrue(all(Path(p).is_file() for p in pictures))
        self.assertEqual(list(self.temporary.iterdir()), [])

    def test_a_chrome_that_stays_open_after_its_picture_is_not_waited_for(self):
        started = time.monotonic()
        self.assertEqual(self.look(mode='linger')[0], 0)
        self.assertLess(time.monotonic() - started, 20)

    def test_a_width_given_is_the_width_of_the_steps(self):
        self.assertEqual(self.look(str(self.page), '1280')[0], 0)
        self.assertEqual(sum(run.startswith('1280,1000') for run in self.runs()), 6)

    def test_a_script_error_is_one_broken_line_with_its_text(self):
        status, output = self.look(mode='error')
        self.assertEqual((status, len(output)), (1, 1), output)
        self.assertTrue(output[0].startswith('broken:'))
        self.assertIn('boom', output[0])

    def test_identical_step_pictures_are_broken(self):
        status, output = self.look(mode='same')
        self.assertEqual((status, len(output)), (1, 3), output)
        self.assertTrue(all(line.startswith('broken:') for line in output))

    def test_a_page_that_does_not_answer_plain_is_one_broken_line_naming_each_step(self):
        status, output = self.look(mode='no-plain')
        self.assertEqual((status, len(output)), (1, 1), output)
        for step in (1, 2, 3):
            self.assertIn(f'?plain#{step}', output[0])

    def test_pictures_that_do_not_come_together_are_taken_one_after_the_other(self):
        status, output = self.look(mode='alone')
        self.assertEqual((status, output[0]), (0, 'ok'), output)
        self.assertGreater(len(self.runs()), 7)
        self.assertEqual(len(list((self.root / 'look').glob('*.png'))), 7)

    def test_a_second_way_that_fails_stops_at_its_first_picture(self):
        self.assertEqual(self.look(mode='none'), (2, []))
        self.assertEqual(len(self.runs()), 8)

    def test_a_half_written_picture_is_a_missing_one_in_both_ways(self):
        for mode in ('half', 'half-slow'):
            with self.subTest(mode=mode):
                self.assertEqual(self.in_process(mode, TIMEOUT=3), (2, []))
                self.assertEqual(len(self.runs()), 8)
                self.assertEqual(list((self.root / 'look').glob('*.png')), [])

    def test_a_page_that_opens_one_step_only_under_plain_is_one_broken_line(self):
        status, output = self.look(mode='one-plain')
        self.assertEqual((status, len(output)), (1, 1), output)
        self.assertIn('?plain#3', output[0])

    def test_no_story_or_no_steps_is_broken(self):
        story = self.root / 'story.md'
        for text in (None, 'Who: Ana\n'):
            with self.subTest(text=text):
                story.unlink(missing_ok=True) if text is None else story.write_text(text)
                status, output = self.look()
                self.assertEqual((status, len(output)), (1, 1), output)
                self.assertTrue(output[0].startswith('broken:'))
                self.assertEqual(self.runs(), [])

    def test_a_page_that_cannot_be_read_or_wrong_arguments_exit_two(self):
        page = str(self.page)
        for args in ((str(self.root / 'absent.html'),), (str(self.root),), (page, 'wide'),
                     (page, '0'), (page, '1440', 'more')):
            with self.subTest(args=args):
                self.assertEqual(self.look(*args), (2, []))
        self.assertEqual(self.design('look').returncode, 2)

    def test_an_old_picture_is_not_taken_for_a_new_one(self):
        self.assertEqual(self.look()[0], 0)
        self.assertEqual(self.look(mode='none'), (2, []))

    def test_other_files_in_look_stay_and_old_step_pictures_go(self):
        look = self.root / 'look'
        look.mkdir()
        kept = ('step-2-before.png', 'step-by-step.png', 'step-.png', 'phone-old.png', 'plain-b.png', 'notes.txt')
        for name in (*kept, 'step-4.png', 'plain-4.png', 'step-1.png'):
            (look / name).write_text('mine')
        self.assertEqual(self.look()[0], 0)
        left = {path.name for path in look.iterdir()}
        self.assertEqual(sorted(set(kept) - left), [], 'removed')
        self.assertEqual({'step-4.png', 'plain-4.png'} & left, set())
        self.assertNotEqual((look / 'step-1.png').read_bytes(), b'mine')

    def test_sigterm_stops_every_chrome_and_removes_the_temporary_folder(self):
        self.log.write_text('')
        pids = Path(f'{self.log}.pids')
        process = subprocess.Popen(
            [sys.executable, str(ROOT / 'bin/de'), 'design', 'look', str(self.page)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env={**self.env, 'STAND_MODE': 'hang'})
        self.addCleanup(process.kill)
        deadline = time.monotonic() + 20
        while not pids.exists() or len(pids.read_text().splitlines()) < 7:
            self.assertLess(time.monotonic(), deadline)
            time.sleep(0.05)
        chromes = [int(line) for line in pids.read_text().splitlines()]
        process.send_signal(signal.SIGTERM)
        self.assertEqual(process.wait(10), -signal.SIGTERM)
        self.assertEqual(list(self.temporary.iterdir()), [])
        for chrome in chromes:
            with self.assertRaises(ProcessLookupError):
                os.kill(chrome, 0)

    def test_sigkill_of_look_stops_a_browser_waiting_for_its_picture(self):
        sys.path.insert(0, str(ROOT / 'bin'))
        self.addCleanup(sys.path.remove, str(ROOT / 'bin'))
        from de_browser import Processes

        reader = Processes()
        (self.root / 'story.md').write_text(steps_story(1))
        self.log.write_text('')
        pids = Path(f'{self.log}.pids')
        owner = subprocess.Popen(
            [sys.executable, str(ROOT / 'bin/de'), 'design', 'look', str(self.page)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env={**self.env, 'STAND_MODE': 'hang'})
        owner_start = reader.start(owner.pid)
        chromes = {}
        deadline = time.monotonic() + 10
        try:
            while not pids.exists() or len(pids.read_text().splitlines()) < 3:
                self.assertLess(time.monotonic(), deadline)
                time.sleep(.025)
            chromes = {pid: reader.start(pid) for pid in map(int, pids.read_text().splitlines())}
            self.assertTrue(all(chromes.values()))
            self.assertEqual(reader.start(owner.pid), owner_start)
            owner.kill()
            self.assertEqual(owner.wait(5), -signal.SIGKILL)
            while any(reader.start(pid) == start for pid, start in chromes.items()):
                self.assertLess(time.monotonic(), deadline)
                time.sleep(.025)
        finally:
            if reader.start(owner.pid) == owner_start:
                owner.kill()
                owner.wait(5)
            for pid, start in chromes.items():
                if start is not None and reader.start(pid) == start:
                    os.kill(pid, signal.SIGKILL)

    def test_the_signal_handling_from_before_is_put_back(self):
        def mine(number, frame):
            pass
        self.addCleanup(signal.signal, signal.SIGTERM, signal.signal(signal.SIGTERM, mine))
        self.assertEqual(self.in_process('ok', TIMEOUT=30)[0], 0)
        self.assertIs(signal.getsignal(signal.SIGTERM), mine)

    def test_sigterm_that_the_handler_from_before_survives_does_not_say_ok(self):
        sys.path.insert(0, str(ROOT / 'bin'))
        self.addCleanup(sys.path.remove, str(ROOT / 'bin'))
        import de_design
        take, seen = de_design.take, []

        def stopped_after_the_pictures(*args):
            logs = take(*args)
            signal.raise_signal(signal.SIGTERM)
            return logs
        self.addCleanup(signal.signal, signal.SIGTERM,
                        signal.signal(signal.SIGTERM, lambda number, frame: seen.append(number)))
        self.assertEqual(self.in_process('ok', take=stopped_after_the_pictures), (2, []))
        self.assertEqual(seen, [signal.SIGTERM])

    def in_process(self, mode, **patches):
        sys.path.insert(0, str(ROOT / 'bin'))
        self.addCleanup(sys.path.remove, str(ROOT / 'bin'))
        import de_design
        env = {**self.env, 'STAND_MODE': mode}
        if 'PLACES' in patches:
            env['PATH'] = env['PLAYWRIGHT_BROWSERS_PATH'] = str(self.temporary)
        out = io.StringIO()
        self.log.write_text('')
        with mock.patch.dict(os.environ, env), mock.patch.multiple(de_design, **patches), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
            status = de_design.look(ROOT, [str(self.page)])
        return status, out.getvalue().splitlines()

    def test_a_picture_that_does_not_come_in_time_exits_two(self):
        self.assertEqual(self.in_process('hang', TIMEOUT=1), (2, []))

    def test_no_chrome_exits_two_and_still_says_how_to_look(self):
        status, output = self.in_process('ok', PLACES=())
        self.assertEqual(status, 2)
        self.assertEqual(self.runs(), [])
        fallback = self.assert_reader_handoff(output)
        self.assertTrue(any(line.strip() for line in fallback))


class FindChromeTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name).resolve()
        sys.path.insert(0, str(ROOT / 'bin'))
        self.addCleanup(sys.path.remove, str(ROOT / 'bin'))
        import de_design
        self.de_design = de_design

    # An empty file: these tests show which path is chosen and never start a browser.
    def program(self, place, mode=0o755):
        path = self.root / place
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('')
        path.chmod(mode)
        return str(path)

    def find(self, **env):
        with mock.patch.dict(os.environ, {'PATH': str(self.root / 'path'), 'HOME': str(self.root / 'home'), **env}), \
                mock.patch.object(self.de_design, 'PLACES', (str(self.root / 'app/Google Chrome'),)):
            for name in {'PLAYWRIGHT_BROWSERS_PATH', 'XDG_CACHE_HOME'} - env.keys():
                os.environ.pop(name, None)
            return self.de_design.find_chrome()

    def test_a_chrome_on_path_then_the_headless_shell_then_an_installed_one(self):
        self.assertIsNone(self.find())
        installed = self.program('app/Google Chrome')
        self.assertEqual(self.find(), installed)
        shell = self.program('home/.cache/ms-playwright/chromium_headless_shell-1200/chrome-linux/headless_shell')
        self.assertEqual(self.find(), shell)
        on_path = self.program('path/chromium')
        self.assertEqual(self.find(), on_path)

    def test_which_folder_and_version_of_playwrights_headless_shell_is_chosen(self):
        for folder, env in (('home/Library/Caches/ms-playwright', {}), ('home/.cache/ms-playwright', {}),
                            ('xdg/ms-playwright', {'XDG_CACHE_HOME': str(self.root / 'xdg')}),
                            ('own', {'PLAYWRIGHT_BROWSERS_PATH': str(self.root / 'own')})):
            with self.subTest(folder=folder):
                self.program(f'{folder}/chromium_headless_shell-999/chrome-headless-shell-linux64/chrome-headless-shell')
                newest = self.program(f'{folder}/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell')
                self.program(f'{folder}/chromium_headless_shell-1300/chrome-headless-shell-linux64/chrome-headless-shell', 0o644)
                self.program(f'{folder}/chromium-1400/chrome-linux/chrome')
                self.assertEqual(self.find(**env), newest)
                shutil.rmtree(self.root / folder)


class RealChromeTests(Folder):
    def setUp(self):
        super().setUp()
        sys.path.insert(0, str(ROOT / 'bin'))
        self.addCleanup(sys.path.remove, str(ROOT / 'bin'))
        import de_design
        if not de_design.find_chrome():
            self.skipTest('no Chrome or Chromium on this machine')

    def write(self, script):
        self.page.write_text(f'<!doctype html><meta name="viewport" content="width=device-width">'
                             f'<body><h1></h1><script>{script}</script>', encoding='utf-8')

    def test_real_chrome_takes_each_step_at_its_size(self):
        self.write('document.querySelector("h1").textContent = location.search + location.hash')
        result = self.design('look', str(self.page))
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        for name, size in (('step-3.png', (1440, 1000)), ('phone.png', (390, 844))):
            header = (self.root / 'look' / name).read_bytes()[16:24]
            self.assertEqual(struct.unpack('>II', header), size)

    def test_real_chrome_gives_the_phone_width_and_reports_the_error(self):
        self.write('if (innerWidth < 500) throw new Error("width" + innerWidth)')
        result = self.design('look', str(self.page))
        self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
        self.assertIn('width390', result.stdout)


if __name__ == '__main__':
    unittest.main()

import contextlib
import importlib.util
import io
import os
import subprocess
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('de_rulings', Path(__file__).resolve().parents[1] / 'bin/de_rulings.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


BASE = 'Baseline: Q72\nBaseline-at: 2026-12-07T15:32:15Z\n'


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
        self.ledger.write_text(BASE)
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        self.progress = self.bin / 'paseo-progress'
        self.counter = self.root / 'calls'
        self.progress.write_text(f'#!/bin/sh\necho x >> {self.counter}\nprintf "Open\\n  Q74: unanswered\\nAnswered\\n  Q73 (Example): A\\n"\n')
        self.progress.chmod(0o755)
        self.old = os.getcwd()
        os.chdir(self.root)
        self.addCleanup(os.chdir, self.old)

    def count(self):
        return len(self.counter.read_text().split()) if self.counter.exists() else 0

    def bare_path(self):
        only = self.root / 'only-git'
        only.mkdir(exist_ok=True)
        if not (only / 'git').exists():
            (only / 'git').symlink_to(__import__('shutil').which('git'))
        return str(only)

    def stub(self, body, count=True):
        head = f'echo x >> {self.counter}\n' if count else ''
        self.progress.write_text('#!/bin/sh\n' + head + body)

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
        self.assertEqual(self.count(), 1)
        self.ledger.write_text(BASE + 'Ruling: Q73 | ADR: none — no decision record needed\n')
        self.assertEqual(self.run_check(path)[0], 0)
        self.assertEqual(self.count(), 2)

    def test_missing_and_failing_progress(self):
        path = self.bare_path()
        self.assertEqual(self.run_check(path)[0], 2)
        self.stub('echo unavailable >&2\nexit 1\n')
        status, _, error = self.run_check(str(self.bin) + os.pathsep + path)
        self.assertEqual(status, 2)
        self.assertIn('unavailable', error)
        self.assertEqual(self.count(), 1)

    def test_gate_mark_on_asking_card(self):
        card = self.state / 'task.md'
        self.gate_card('task', '2026-12-09T01:00:00Z', reason='Q73 A')
        card = self.state / 'task.md'
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.assertEqual(self.run_check(path)[0], 1)
        card.write_text(card.read_text() + '\nRuling: Q73 | ADR: docs/adr.md\n')
        status, out, _ = self.run_check(path)
        self.assertEqual((status, [l.split(' | ')[0] for l in out.splitlines()]), (1, ['gate:task:scope']))
        card.write_text(card.read_text() + 'Ruling: gate:task:scope | ADR: docs/adr.md\n')
        self.assertEqual(self.run_check(path)[0], 0)

    def gate_card(self, name, at, by='person:captain', folder='', reason=''):
        target = self.state / folder
        target.mkdir(exist_ok=True)
        (target / f'{name}.md').write_text(
            f'---\ngates:\n    records:\n        - id: gate:{name}:scope\n          attempts:\n            - resolution:\n                id: resolution:{name}:1\n                by: {by}\n                at: "{at}"\n                reason: {reason}\n---\n')

    def test_gate_records_join_by_time(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.progress.write_text('#!/bin/sh\nprintf "Answered\\n"\n')
        self.gate_card('old', '2026-12-07T15:32:15Z')
        self.gate_card('other', '2026-12-09T01:00:00Z', by='agent:fo')
        self.assertEqual(self.run_check(path)[0], 0)
        self.gate_card('fresh', '2026-12-08T01:00:00.5Z', folder='_archive')
        status, out, _ = self.run_check(path)
        self.assertEqual((status, 'gate:fresh:scope' in out, 'gate:old' in out), (1, True, False))
        (self.state / '_archive/fresh.md').write_text((self.state / '_archive/fresh.md').read_text() + 'Ruling: gate:fresh:scope | ADR: none — no rule\n')
        self.assertEqual(self.run_check(path)[0], 0)

    def test_council_card_counts_only_when_ruled_and_later(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.progress.write_text('#!/bin/sh\nprintf "Answered\\n"\n')
        council = self.root / 'docs/council/.spacedock-state'
        council.mkdir(parents=True)
        (self.root / 'docs/council/README.md').write_text('state: .spacedock-state\n')
        for name, verdict, decided in (('a', 'ruled', '2026-12-08'), ('b', 'his', '2026-12-08'), ('c', 'ruled', '2026-12-07T10:00:00Z')):
            (council / f'{name}.md').write_text(f'---\nverdict: {verdict}\ndecided: {decided}\n---\n')
        status, out, _ = self.run_check(path)
        self.assertEqual((status, out.split(' | ')[0]), (1, 'council:a'))
        self.ledger.write_text(BASE + 'Ruling: council:a | ADR: none — a\n')
        self.assertEqual(self.run_check(path)[0], 0)

    def test_session_start_prints_unmarked_and_survives_unreadable_progress(self):
        env = {**os.environ, 'PATH': str(self.bin) + os.pathsep + os.environ['PATH']}
        learn = Path(__file__).resolve().parent / 'learn.py'
        def session():
            return subprocess.run([sys.executable, '-B', str(learn), 'check', '--hook'], cwd=self.root, env=env, capture_output=True, text=True)
        done = session()
        self.assertEqual(done.returncode, 0)
        self.assertEqual(done.stdout.count('Q73'), 1)
        self.assertEqual(done.stdout.count('- Q'), 1)
        self.assertEqual(self.count(), 1)
        self.progress.write_text('#!/bin/sh\nexit 1\n')
        done = session()
        self.assertEqual(done.returncode, 0)
        self.assertIn('could not read Progress', done.stdout)
        self.progress.write_text('#!/bin/sh\nprintf "Answered\\n"\n')
        self.assertEqual(session().stdout, '')

    def test_mark_on_unrelated_card_does_not_clear(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        (self.state / 'other.md').write_text('Ruling: Q73 | ADR: docs/adr.md\n')
        self.assertEqual(self.run_check(path)[0], 1)

    def test_none_mark_needs_a_reason(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        for line in ('Ruling: Q73 | ADR: none —', 'Ruling: Q73 | ADR: none — ', 'Ruling: Q73 | ADR: none'):
            self.ledger.write_text(BASE + line + '\n')
            self.assertEqual(self.run_check(path)[0], 1, line)

    def test_council_cards_in_every_layout(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.progress.write_text('#!/bin/sh\nprintf "Answered\\n"\n')
        council = self.root / 'docs/council/.spacedock-state'
        text = '---\nverdict: ruled\ndecided: 2026-12-08\n---\n'
        for folder in ('', '_archive/', 'dir/', '_archive/adir/'):
            (council / folder).mkdir(parents=True, exist_ok=True)
        (self.root / 'docs/council/README.md').write_text('state: .spacedock-state\n')
        (council / 'flat.md').write_text(text)
        (council / '_archive/arch.md').write_text(text)
        (council / 'dir/index.md').write_text(text)
        (council / '_archive/adir/index.md').write_text(text)
        status, out, _ = self.run_check(path)
        self.assertEqual(status, 1)
        self.assertEqual(sorted(l.split(' | ')[0] for l in out.splitlines()), ['council:adir', 'council:arch', 'council:dir', 'council:flat'])

    def test_session_start_line_carries_the_reason(self):
        env = {**os.environ, 'PATH': str(self.bin) + os.pathsep + os.environ['PATH']}
        self.progress.write_text('#!/bin/sh\necho progress is down >&2\nexit 1\n')
        learn = Path(__file__).resolve().parent / 'learn.py'
        done = subprocess.run([sys.executable, '-B', str(learn), 'check', '--hook'], cwd=self.root, env=env, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0)
        self.assertIn('progress is down', done.stdout)

    def answered(self, body):
        self.stub("cat <<'EOF'\nAnswered\n" + body + "EOF\n")

    def test_r1_wrapped_title_and_last_row_without_newline(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.stub('printf "Answered\\n  Q73 (a long\\n    title): A\\n  Q75 (last): B"\n')
        status, out, _ = self.run_check(path)
        self.assertEqual((status, sorted(l.split(' | ')[0] for l in out.splitlines())), (1, ['Q73', 'Q75']))
        self.answered('  Q73 garbage\n')
        self.assertEqual(self.run_check(path)[0], 2)

    def reasoned(self, name, reason, extra=''):
        (self.state / f'{name}.md').write_text(
            f'---\ntitle: {name}\ngates:\n    records:\n        - id: gate:{name}:scope\n          attempts:\n            - resolution:\n                id: resolution:{name}:1\n                by: person:captain\n                at: "2026-12-09T01:00:00Z"\n                reason: {reason}\n---\n{extra}')

    def test_a_mark_clears_only_the_ref_it_names(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.answered('  Q75 (a): A\n  Q218 (b): A\n')
        self.reasoned('t', 'Q75 A, see also Q218', 'Ruling: Q75 | ADR: none — x\n')
        status, out, _ = self.run_check(path)
        self.assertEqual((status, sorted(l.split(' | ')[0] for l in out.splitlines())), (1, ['Q218', 'gate:t:scope']))

    def test_a_parenthesised_see_still_clears_what_is_marked(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.answered('  Q75 (a): A\n')
        self.reasoned('t', "'His answer A (see Q75)'", 'Ruling: gate:t:scope | ADR: none — x\n')
        self.ledger.write_text(BASE + 'Ruling: Q75 | ADR: none — x\n')
        self.assertEqual(self.run_check(path)[0], 0)

    def test_real_reason_forms_are_listed_until_each_ref_is_marked(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.answered('  Q95 (a): A\n  Q75 (b): A\n')
        self.reasoned('one', "'His reply to Progress question Q95, 2026-12-08: this scope.'")
        self.reasoned('two', "'His answer A to Progress question Q75, 2026-12-08: this scope.'")
        refs = lambda: sorted(l.split(' | ')[0] for l in self.run_check(path)[1].splitlines())
        self.assertEqual(refs(), ['Q75', 'Q95', 'gate:one:scope', 'gate:two:scope'])
        self.ledger.write_text(BASE + 'Ruling: Q95 | ADR: none — x\nRuling: Q75 | ADR: none — x\n')
        self.assertEqual(refs(), ['gate:one:scope', 'gate:two:scope'])
        for name in ('one', 'two'):
            card = self.state / f'{name}.md'
            card.write_text(card.read_text() + f'Ruling: gate:{name}:scope | ADR: none — x\n')
        self.assertEqual(refs(), ['ok'])

    def test_r3_each_resolution_is_judged_alone(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.answered('')
        (self.state / 't.md').write_text('---\ngates:\n    records:\n        - id: gate:t:scope\n          attempts:\n            - resolution:\n                id: resolution:t:1\n                by: person:captain\n                at: "2026-12-01T00:00:00Z"\n            - resolution:\n                id: resolution:t:2\n                by: person:captain\n                at: "2026-12-09T00:00:00Z"\n---\nRuling: gate:t:scope | ADR: none — x\nRuling: resolution:t:1 | ADR: none — x\n')
        status, out, _ = self.run_check(path)
        self.assertEqual((status, out.strip().split(' | ')[0]), (1, 'resolution:t:2'))

    def test_r4_ledger_does_not_override_the_asking_card(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.reasoned('t', 'Q73 A')
        self.ledger.write_text(BASE + 'Ruling: Q73 | ADR: none — x\n')
        self.assertEqual(self.run_check(path)[0], 1)

    def test_r5_a_mark_is_one_physical_line(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        for text in ('Ruling: Q73 | ADR: none —\nbecause\n', 'Ruling: Q73 | ADR: |\n', 'Ruling: Q73 | ADR:\nx\n'):
            self.ledger.write_text(BASE + text)
            self.assertEqual(self.run_check(path)[0], 1, text)

    def test_r6_progress_is_bounded(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.stub('exec sleep 30\n')
        with patch.object(mod, 'PROGRESS_TIMEOUT', 1):
            status, _, error = self.run_check(path)
        self.assertEqual(status, 2)
        self.assertIn('did not finish', error)

    def test_r6_hook_wait_is_bounded(self):
        self.stub('exec sleep 30\n')
        learn = self.learn_module()
        with patch.object(learn, 'RULINGS_TIMEOUT', 1), patch.dict(os.environ, {'PATH': str(self.bin) + os.pathsep + os.environ['PATH']}), \
                contextlib.redirect_stdout(io.StringIO()) as out:
            learn.main(['learn.py', 'check', '--hook'])
        self.assertIn('did not finish', out.getvalue())

    def learn_module(self):
        found = importlib.util.spec_from_file_location('learn_mod', Path(__file__).resolve().parent / 'learn.py')
        module = importlib.util.module_from_spec(found)
        found.loader.exec_module(module)
        return module

    def test_r7_dashes_in_a_title_do_not_hide_gates(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.answered('')
        self.reasoned('t', 'Q99 A')
        card = self.state / 't.md'
        card.write_text(card.read_text().replace('title: t', 'title: a --- b'))
        status, out, _ = self.run_check(path)
        self.assertEqual((status, out.split(' | ')[0]), (1, 'gate:t:scope'))

    def test_r8_quoted_state_spellings(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.answered('')
        for n, line in enumerate(('state: ".spacedock-state"', '"state": .spacedock-state  # kept', "state: '.spacedock-state'")):
            folder = self.root / f'docs/w{n}'
            (folder / '.spacedock-state').mkdir(parents=True)
            (folder / 'README.md').write_text(line + '\n')
            (folder / '.spacedock-state/c.md').write_text(
                f'---\ngates:\n    records:\n        - id: gate:w{n}:scope\n          attempts:\n            - resolution:\n                id: resolution:w{n}:1\n                by: person:captain\n                at: "2026-12-09T00:00:00Z"\n---\n')
        status, out, _ = self.run_check(path)
        self.assertEqual((status, sorted(l.split(' | ')[0] for l in out.splitlines())), (1, ['gate:w0:scope', 'gate:w1:scope', 'gate:w2:scope']))

    def test_r9_missing_ledger_is_told(self):
        learn = self.learn_module()
        def session():
            with patch.dict(os.environ, {'PATH': str(self.bin) + os.pathsep + os.environ['PATH']}), contextlib.redirect_stdout(io.StringIO()) as out:
                learn.main(['learn.py', 'check', '--hook'])
            return out.getvalue()
        self.ledger.unlink()
        self.assertIn('baseline ledger', session())
        self.assertEqual(self.count(), 0)
        os.system(f'rm -rf {self.state}')
        self.assertIn('state checkout', session())
        (self.root / 'docs/plan/README.md').unlink()
        self.assertEqual(session(), '')

    def test_r12_a_mention_does_not_decide_where_a_mark_counts(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.answered('  Q75 (a): A\n')
        self.reasoned('asker', 'Q75 A')
        self.reasoned('mention', 'A, compared with Q75', 'Ruling: Q75 | ADR: none — x\n')
        status, out, _ = self.run_check(path)
        self.assertIn('Q75', out)
        card = self.state / 'asker.md'
        card.write_text(card.read_text() + 'Ruling: Q75 | ADR: none — x\n')
        self.assertNotIn('Q75', self.run_check(path)[1])

    def test_r12_a_mentioned_only_question_falls_back_to_the_ledger(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.answered('  Q75 (a): A\n')
        self.reasoned('mention', 'compared with Q75', 'Ruling: Q75 | ADR: none — x\n')
        self.assertIn('Q75', self.run_check(path)[1])
        self.ledger.write_text(BASE + 'Ruling: Q75 | ADR: none — x\n')
        self.assertNotIn('Q75', self.run_check(path)[1])

    def test_r12_a_relay_card_does_not_own_the_mark(self):
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.answered('  Q75 (a): A\n')
        self.reasoned('asker', 'Q75 A')
        (self.state / 'relay.md').write_text(
            '---\ngates:\n    records:\n        - id: gate:relay:scope\n          attempts:\n            - resolution:\n                id: resolution:relay:1\n                by: agent:first-officer\n                at: "2026-12-09T01:00:00Z"\n                reason: Q75 A relayed\n---\nRuling: Q75 | ADR: none — x\n')
        self.assertIn('Q75', self.run_check(path)[1])
        card = self.state / 'asker.md'
        card.write_text(card.read_text() + 'Ruling: Q75 | ADR: none — x\n')
        self.assertNotIn('Q75 |', self.run_check(path)[1])

    def test_r13_plan_readme_state_value_is_read_and_guarded(self):
        learn = self.learn_module()
        def session():
            with patch.dict(os.environ, {'PATH': str(self.bin) + os.pathsep + os.environ['PATH']}), contextlib.redirect_stdout(io.StringIO()) as out:
                learn.main(['learn.py', 'check', '--hook'])
            return out.getvalue()
        os.system(f'rm -rf {self.state}')
        readme = self.root / 'docs/plan/README.md'
        readme.write_text('state: $inline # no .spacedock-state\n')
        self.assertEqual(session(), '')
        readme.write_text('state: ".spacedock-state" # kept\n')
        self.assertIn('state checkout', session())
        readme.write_bytes(b'\xff\xfe\x00bad')
        self.assertIn('cannot read docs/plan/README.md', session())


if __name__ == '__main__':
    unittest.main()

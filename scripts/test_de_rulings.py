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
        self.ledger.write_text(BASE + 'Ruling: Q73 | ADR: none — no decision record needed\n')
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
        self.gate_card('task', '2026-12-09T01:00:00Z', reason='Q73 A')
        card = self.state / 'task.md'
        path = str(self.bin) + os.pathsep + os.environ['PATH']
        self.assertEqual(self.run_check(path)[0], 1)
        card.write_text(card.read_text() + '\nRuling: Q73 | ADR: docs/adr.md\n')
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
        self.assertIn('Q73', done.stdout)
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


if __name__ == '__main__':
    unittest.main()

"""Exercise closing against isolated Git records and the real Spacedock guard."""
import contextlib
import fcntl
import io
import json
import os
from pathlib import Path
import shutil
import shlex
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'bin'))
import de_close


@unittest.skipUnless(shutil.which('spacedock'), 'needs Spacedock')
class CloseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve() / 'project'
        self.root.mkdir()
        self.init(self.root, 'main')
        (self.root / '.gitignore').write_text('.spacedock-state/\n')
        self.dev = self.workflow('dev')
        self.save(self.root)
        self.practice = self.root / '.git/de-practice'

    def git(self, where, *args):
        return subprocess.check_output(['git', '-C', str(where), *args], text=True).strip()

    def init(self, where, branch):
        self.git(where, 'init', '-q', '-b', branch)
        for key, value in [('user.name', 'Test'), ('user.email', 'test@example.invalid'), ('commit.gpgsign', 'false')]:
            self.git(where, 'config', key, value)

    def save(self, where):
        self.git(where, 'add', '.')
        self.git(where, 'commit', '-qm', 'Fixture')

    def workflow(self, name):
        page = self.root / 'docs' / name / 'README.md'
        page.parent.mkdir(parents=True)
        page.write_text((ROOT / 'workflows' / name / 'workflow/README.md').read_text())
        state = page.parent / '.spacedock-state'
        state.mkdir()
        self.init(state, f'spacedock-state/{name}')
        return state

    def task(self, slug, fields, *, merged=True, mapped=False, archived=False, commit=True):
        folder = self.dev / '_archive' if archived else self.dev
        anchor = folder / slug / 'learning.md'
        anchor.parent.mkdir(parents=True)
        (folder / f'{slug}.md').write_text(
            f'---\ntitle: Demo\nstatus: {"done" if archived else "learn"}\n'
            f'pr: {"pr-merge:1" if merged else "pr:1"}\n'
            + ('map: [slice-a]\n' if mapped else '')
            + '---\n## Scope\nWalk: none (internal)\n## Stage Report: verify\nVerdict: PASSED\n')
        anchor.write_text(f'## docs/dev/{slug} 2026-01-01T00:00:00Z minutes=unknown returns=unknown '
                          'gate_attempts=unknown findings=unknown fixed=unknown declined=unknown pr=none merge=unknown\n'
                          '## Friction\nnothing\n## What solved what\nnothing\n## Learned\nnothing\n'
                          '## Mistakes\nnothing\n## Next time\n' + fields + '\n')
        if commit:
            self.save(self.dev)
        return anchor

    def close(self, slug, cwd=None):
        return subprocess.run([str(ROOT / 'bin/de'), 'close', slug], cwd=cwd or self.root,
                              capture_output=True, text=True)

    def archived(self, slug):
        return (self.dev / '_archive' / f'{slug}.md').exists()

    def snapshot(self, directory):
        return {p.name: p.read_bytes() for p in directory.glob('*') if p.is_file()}

    def test_refusals_precede_effects(self):
        self.task('earlier', 'Practice: Record the outcome.', archived=True)
        invalid = {
            'missing-learn': 'Practice: Take notes.\nAgain: Record the outcome.\nChange: docs/dev/README.md | Add a line.',
            'missing': 'nothing',
            'malformed': 'Practice: Two sentences. Another sentence.',
            'duplicate': 'Practice: First sentence.\nPractice: Second sentence.',
            'backticks': 'Practice: Run `the check` first.',
            'quotes': 'Practice: Say "yes" first.',
            'unicode': 'Practice: Check the owner’s reply.',
            'abbreviation': 'Practice: Read examples, e.g. the report.',
            'number': 'Practice: 2 steps are required.',
            'long': 'Practice: ' + 'a' * 301 + '.',
            'missing-change': 'Practice: Take notes.\nAgain: Record the outcome.',
            'unknown-earlier': 'Practice: Take notes.\nAgain: Unknown sentence.\nChange: docs/dev/README.md | Add a line.',
        }
        for slug, fields in invalid.items():
            if slug == 'missing':
                self.workflow('learn')
            with self.subTest(slug=slug):
                self.task(slug, fields)
                before = self.git(self.dev, 'rev-parse', 'HEAD')
                result = self.close(slug)
                self.assertNotEqual(result.returncode, 0)
                self.assertFalse(self.practice.exists())
                self.assertFalse(self.archived(slug))
                self.assertEqual(self.git(self.dev, 'rev-parse', 'HEAD'), before)
        anchor = self.task('dirty', 'Practice: Record the outcome.')
        anchor.write_text(anchor.read_text().replace('Record the outcome.', 'Take notes.'))
        self.assertNotEqual(self.close('dirty').returncode, 0)
        self.assertFalse(self.practice.exists())
        self.assertFalse(self.archived('dirty'))
        self.task('uncommitted', 'Practice: Take notes.', commit=False)
        self.assertNotEqual(self.close('uncommitted').returncode, 0)
        self.assertFalse(self.practice.exists())

    def test_close_from_subfolder_and_linked_worktree_without_optional_workflows(self):
        self.task('first', 'Practice: Record the outcome.')
        self.task('second', 'Practice: Record the outcome.')
        linked = self.root.parent / 'linked'
        self.git(self.root, 'worktree', 'add', '-qb', 'linked', str(linked))
        for slug, cwd in [('first', linked / 'docs/dev'), ('second', self.root / 'docs/dev')]:
            result = self.close(slug, cwd)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertTrue(self.archived(slug))
        self.assertEqual((self.practice / 'lines.md').read_text().splitlines(), ['Record the outcome.'])
        self.assertEqual(len(json.loads((self.practice / 'pending.json').read_text())), 1)
        from practice import notice, undo
        with contextlib.redirect_stdout(io.StringIO()) as output:
            notice(self.practice, 'next')
            notice(self.practice, 'next')
        self.assertEqual(output.getvalue().count('Record the outcome.'), 1)  # reader: the next assistant message
        undo(self.practice)
        self.assertEqual((self.practice / 'lines.md').read_bytes(), b'')
        self.assertEqual(json.loads((self.practice / 'pending.json').read_text()), [])

    def test_same_pain_joins_one_proposal_and_conflict_refuses(self):
        learn = self.workflow('learn')
        earlier = 'Record the outcome.'
        self.task('first', f'Practice: {earlier}', archived=True)
        fields = f'Practice: none | No new practice.\nAgain: {earlier}\nChange: PROTOCOL.md | Add a line.'
        for slug in ['second', 'third']:
            self.task(slug, fields)
            result = self.close(slug)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            self.assertTrue(self.archived(slug))
        proposals = list(learn.glob('practice-*.md'))
        self.assertEqual(len(proposals), 1)
        import yaml
        text = proposals[0].read_text()
        data = yaml.safe_load(text.split('---', 2)[1])
        self.assertEqual(data['status'], 'proposed')
        self.assertEqual(data['rests_on'], ['dev/first', 'dev/second', 'dev/third'])
        records = dict(row.split(': ', 1) for row in text.split('---', 2)[2].splitlines()
                      if row.startswith(('Path: ', 'Edit: ', 'Earlier practice: ')))
        self.assertEqual(records, {'Path': 'PROTOCOL.md', 'Edit': 'Add a line.', 'Earlier practice': earlier})
        before = self.snapshot(learn)
        conflict = self.task('conflict', fields.replace('none | No new practice.', 'Take notes.').replace('Add a line.', 'Remove a line.'))
        self.assertNotEqual(self.close('conflict').returncode, 0)
        self.assertEqual(self.snapshot(learn), before)
        self.assertFalse(self.practice.exists())
        self.assertFalse(self.archived('conflict'))
        conflict.write_text(conflict.read_text().replace('Remove a line.', fields.split(' | ')[-1]))
        self.save(self.dev)
        self.assertEqual(self.close('conflict').returncode, 0)
        self.assertTrue(self.archived('conflict'))

    def test_repeat_for_advanced_or_archived_proposal_can_be_recorded_as_friction(self):
        learn = self.workflow('learn')
        self.task('first', 'Practice: Record the outcome.', archived=True)
        fields = 'Practice: none | No new practice.\nAgain: Record the outcome.\nChange: docs/dev/README.md | Add a line.'
        self.task('second', fields)
        self.assertEqual(self.close('second').returncode, 0)
        proposal = next(learn.glob('practice-*.md'))
        proposal.write_text(proposal.read_text().replace('status: proposed', 'status: trial'))
        self.save(learn)
        for slug in ['advanced', 'archived']:
            if slug == 'archived':
                archive = learn / '_archive'
                archive.mkdir()
                proposal.rename(archive / proposal.name)
                self.save(learn)
            anchor = self.task(slug, fields)
            before = self.git(learn, 'rev-parse', 'HEAD')
            self.assertNotEqual(self.close(slug).returncode, 0)
            self.assertFalse(self.archived(slug))
            anchor.write_text(anchor.read_text().replace('## Friction\nnothing', '## Friction\nThe same pain returned.').replace('\nAgain: Record the outcome.\nChange: docs/dev/README.md | Add a line.', ''))
            self.save(self.dev)
            self.assertEqual(self.close(slug).returncode, 0)
            self.assertTrue(self.archived(slug))
            self.assertEqual(self.git(learn, 'rev-parse', 'HEAD'), before)

    def test_two_closes_from_linked_worktrees_keep_both_proposal_refs(self):
        learn = self.workflow('learn')
        self.task('first', 'Practice: Record the outcome.', archived=True)
        fields = 'Practice: Take notes.\nAgain: Record the outcome.\nChange: docs/dev/README.md | Add a line.'
        self.task('zero', fields)
        self.assertEqual(self.close('zero').returncode, 0)
        self.task('bee', fields)
        self.task('cee', fields)
        linked = self.root.parent / 'linked'
        self.git(self.root, 'worktree', 'add', '-qb', 'linked', str(linked))
        # Stop both at the practice write while the project-level lock serializes the reads.
        with (self.practice / 'lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            procs = [subprocess.Popen([str(ROOT / 'bin/de'), 'close', slug], cwd=cwd,
                                      stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                     for slug, cwd in [('bee', self.root), ('cee', linked / 'docs/dev')]]
            time.sleep(3)
        for proc in procs:
            out, err = proc.communicate(timeout=45)
            self.assertEqual(proc.returncode, 0, out + err)
        import yaml
        proposals = list(learn.glob('practice-*.md'))
        self.assertEqual(len(proposals), 1)
        data = yaml.safe_load(proposals[0].read_text().split('---', 2)[1])
        self.assertEqual(data['rests_on'], ['dev/bee', 'dev/cee', 'dev/first', 'dev/zero'])
        self.assertTrue(self.archived('bee') and self.archived('cee'))

    def test_undo_before_retry_leaves_the_practice_removed_and_new_correction_can_add_it(self):
        self.task('blocked', 'Practice: Record the outcome.', merged=False)
        self.assertNotEqual(self.close('blocked').returncode, 0)
        from practice import notice, append_line
        with contextlib.redirect_stdout(io.StringIO()) as output:
            notice(self.practice, 'next')
        words = shlex.split(output.getvalue().splitlines()[-1])  # reader: the printed undo command
        subprocess.run(words[words.index(sys.executable):], cwd=self.root, check=True, capture_output=True)
        card = self.dev / 'blocked.md'
        card.write_text(card.read_text().replace('pr: pr:1', 'pr: pr-merge:1'))
        self.save(self.dev)
        result = self.close('blocked')
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual((self.practice / 'lines.md').read_text(), '')
        self.assertEqual(json.loads((self.practice / 'pending.json').read_text()), [])
        self.assertTrue(self.archived('blocked'))
        correction = 'Record the outcome.'
        self.assertTrue(append_line(self.practice, 'a-person', correction))
        self.assertEqual((self.practice / 'lines.md').read_text().splitlines(), [correction])

    def test_uncommitted_anchor_is_checked_after_sentence_validation(self):
        anchor = self.task('pending-anchor', 'Practice: Two sentences. Another sentence.', commit=False)
        self.assertNotEqual(self.close('pending-anchor').returncode, 0)
        self.assertFalse(self.practice.exists())
        anchor.write_text(anchor.read_text().replace('Two sentences. Another sentence.', 'Take notes.'))
        self.assertNotEqual(self.close('pending-anchor').returncode, 0)
        self.save(self.dev)
        self.assertEqual(self.close('pending-anchor').returncode, 0)
        self.assertTrue(self.archived('pending-anchor'))
        missing = self.task('missing-disk', 'Practice: Take notes.')
        missing.unlink()
        self.assertNotEqual(self.close('missing-disk').returncode, 0)
        self.assertFalse(self.archived('missing-disk'))

    def test_missing_and_uncommitted_anchor_recovery(self):
        slug = 'anchor-recovery'
        anchor = self.task(slug, 'Practice: Take notes.', commit=False)
        original = anchor.read_bytes()
        anchor.unlink()
        self.save(self.dev)
        never_written = self.close(slug)
        self.assertEqual(never_written.returncode, 1)
        self.assertFalse(self.practice.exists())
        anchor.write_bytes(original)
        uncommitted = self.close(slug)
        self.assertEqual(uncommitted.returncode, 1)
        self.assertFalse(self.practice.exists())
        self.assertNotEqual(never_written.stderr, uncommitted.stderr)
        self.save(self.dev)
        anchor.unlink()
        deleted = self.close(slug)
        self.assertEqual(deleted.returncode, 1)
        self.assertFalse(self.practice.exists())
        commands = [shlex.split(row) for row in deleted.stderr.splitlines() if row.startswith('git ')]
        self.assertEqual(len(commands), 1)
        restored = subprocess.run(commands[0], cwd=self.root, capture_output=True, text=True)
        self.assertEqual(restored.returncode, 0, restored.stderr)
        self.assertEqual(anchor.read_bytes(), original)
        self.assertEqual(self.close(slug).returncode, 0)
        self.assertTrue(self.archived(slug))

    def test_inline_plan_commit_does_not_push_the_code_branch(self):
        plan = self.root / 'docs/plan'
        plan.mkdir()
        page = (ROOT / 'workflows/plan/workflow/README.md').read_text()
        (plan / 'README.md').write_text(page.replace('state: .spacedock-state', 'state: $inline'))
        map_path = plan / 'blueprint/map.json'
        map_path.parent.mkdir()
        map_path.write_text('{}')
        self.save(self.root)
        bare = self.root.parent / 'code.git'
        subprocess.run(['git', 'init', '-q', '--bare', str(bare)], check=True)
        self.git(self.root, 'remote', 'add', 'origin', str(bare))
        self.git(self.root, 'push', '-q', 'origin', 'main')
        original = self.git(bare, 'rev-parse', 'refs/heads/main')
        (self.root / 'unpublished.txt').write_text('Unpublished work')
        self.save(self.root)
        self.task('mapped', 'Practice: none | No new practice.', mapped=True)
        cwd = Path.cwd()
        os.chdir(self.root)
        self.addCleanup(os.chdir, cwd)
        def write_map(*_):
            map_path.write_text('{"state": "evidence-observed"}')
            return 0
        with patch.object(de_close, 'map_sync', side_effect=write_map):
            self.assertEqual(de_close.close(ROOT, ['mapped']), 0)
        self.assertTrue(self.archived('mapped'))
        self.assertEqual(self.git(bare, 'rev-parse', 'refs/heads/main'), original)
        self.assertEqual(self.git(self.root, 'show', '--format=', '--name-only', 'HEAD'), 'docs/plan/blueprint/map.json')

    def test_map_failure_and_commit_failure_retry_without_repeating_effects(self):
        learn = self.workflow('learn')
        plan = self.workflow('plan')
        map_path = plan / 'blueprint/map.json'
        map_path.parent.mkdir()
        map_path.write_text('{}')
        self.save(plan)
        unrelated = plan / 'unrelated.md'
        unrelated.write_text('Other writer')
        self.git(plan, 'add', 'unrelated.md')
        self.task('first', 'Practice: Record the outcome.', archived=True)
        line = 'Take notes.'
        self.task('retry', f'Practice: {line}\nAgain: Record the outcome.\nChange: docs/dev/README.md | Add a line.', mapped=True)
        # Exercise close's orchestration independently of Node (which is tested in de_map.test.mjs).
        def write_map(*_):
            map_path.write_text('{"state": "evidence-observed"}')
            return 0
        original = Path.cwd()
        os.chdir(self.root)
        self.addCleanup(os.chdir, original)
        with patch.object(de_close, 'map_sync', return_value=1):
            self.assertEqual(de_close.close(ROOT, ['retry']), 1)
        before = self.snapshot(self.practice), self.snapshot(learn), self.git(learn, 'rev-parse', 'HEAD')
        self.assertFalse(self.archived('retry'))
        hook = plan / '.git/hooks/pre-commit'
        hook.write_text('#!/bin/sh\nexit 1\n')
        hook.chmod(0o755)
        with patch.object(de_close, 'map_sync', side_effect=write_map):
            with self.assertRaises(subprocess.CalledProcessError):
                de_close.close(ROOT, ['retry'])
            hook.unlink()
            with contextlib.redirect_stdout(io.StringIO()) as output:
                self.assertEqual(de_close.close(ROOT, ['retry']), 0)
            # reader: de close's printed undo command is executed by the shell
            command = next(line[6:] for line in output.getvalue().splitlines() if line.startswith('Undo: '))
            head = self.git(plan, 'rev-parse', 'HEAD')
            self.assertEqual(de_close.close(ROOT, ['retry']), 0)
        self.assertEqual((self.snapshot(self.practice), self.snapshot(learn), self.git(learn, 'rev-parse', 'HEAD')), before)
        self.assertTrue(self.archived('retry'))
        self.assertEqual(self.git(plan, 'show', '--format=', '--name-only', 'HEAD'), 'blueprint/map.json')
        self.assertEqual(self.git(plan, 'diff', 'HEAD', '--', 'blueprint/map.json'), '')
        self.assertEqual(self.git(plan, 'diff', '--cached', '--name-only'), 'unrelated.md')
        self.assertEqual(self.git(plan, 'rev-parse', 'HEAD'), head)
        from practice import append_line
        append_line(self.practice, 'other', 'Another line.')
        subprocess.run(shlex.split(command), check=True)
        self.assertEqual((self.practice / 'lines.md').read_text().splitlines(), ['Another line.'])
        self.assertIn(line, (self.practice / 'undone.md').read_text().splitlines())

    def test_map_push_is_retried_even_when_commit_already_exists(self):
        plan = self.workflow('plan')
        map_path = plan / 'blueprint/map.json'
        map_path.parent.mkdir()
        map_path.write_text('{}')
        self.save(plan)
        map_path.write_text('{"state": "done"}')
        real_run = subprocess.run
        pushes = []

        def remote_run(args, **kwargs):
            # Simulate the transport, leaving the scratch repository without a remote.
            if args[3:] == ['remote']:
                return subprocess.CompletedProcess(args, 0, stdout='origin\n')
            if args[3] == 'push':
                pushes.append(args[3:])
                if len(pushes) == 1:
                    raise subprocess.CalledProcessError(1, args)
                return subprocess.CompletedProcess(args, 0)
            return real_run(args, **kwargs)

        with patch.object(de_close.subprocess, 'run', side_effect=remote_run):
            with self.assertRaises(subprocess.CalledProcessError):
                de_close.commit_map(plan, map_path)
            head = self.git(plan, 'rev-parse', 'HEAD')
            de_close.commit_map(plan, map_path)
        self.assertEqual(pushes, [['push', 'origin', 'spacedock-state/plan']] * 2)
        self.assertEqual(self.git(plan, 'rev-parse', 'HEAD'), head)
        self.assertEqual(self.git(plan, 'status', '--porcelain'), '')

    def test_blocked_guard_leaves_card_open_and_retries_without_repeating_practice(self):
        self.task('blocked', 'Practice: Record the outcome.', merged=False)
        first = self.close('blocked')
        self.assertNotEqual(first.returncode, 0)
        self.assertFalse(self.archived('blocked'))
        before = self.snapshot(self.practice)
        card = self.dev / 'blocked.md'
        card.write_text(card.read_text().replace('pr: pr:1', 'pr: pr-merge:1'))
        self.save(self.dev)
        self.assertEqual(self.close('blocked').returncode, 0)
        self.assertTrue(self.archived('blocked'))
        self.assertEqual(self.snapshot(self.practice), before)


if __name__ == '__main__':
    unittest.main()

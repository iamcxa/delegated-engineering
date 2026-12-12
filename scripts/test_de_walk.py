import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tempfile
import subprocess
import unittest
from unittest import mock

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

    def listing(self, scope, report):
        with tempfile.TemporaryDirectory() as tmp:
            card = Path(tmp) / 'card.md'
            card.write_text('## Scope\n' + scope + '\n## Stage Report: verify\n' + report, encoding='utf-8')
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                code = walk.check_walk(Path('.'), ['--json', str(card)])
            return code, json.loads(out.getvalue()) if out.getvalue() else None

    def test_listing_marks_each_owed_criterion(self):
        scope = 'Walk: agent | one\nWalk: user | two\nWalk: agent | three\nWalk: agent | four'
        report = '\n'.join([
            'Walk run: agent | v1 | proof | one',
            'Walk run: agent | v1 | proof | two',
            'Walk run: none | unavailable | three',
            'Walk run: none | | four',
        ])
        code, rows = self.listing(scope, report)
        self.assertEqual(code, 0)
        self.assertEqual([(r['reader'], r['criterion'], r['status']) for r in rows], [
            ('agent', 'one', 'walked'), ('user', 'two', 'outstanding'),
            ('agent', 'three', 'declined'), ('agent', 'four', 'outstanding')])
        self.assertEqual(self.listing('Proof: command', ''), (0, []))

    def test_listing_agrees_with_the_verdict(self):
        scope = 'Walk: agent | a\nWalk: user | b\nWalk: agent | c | d'
        for report in ('', 'Walk run: agent | v | e | a', 'Walk run: agent | v | e | a\nWalk run: user | v | e | b',
                       'Walk run: none | why | a\nWalk run: none | why | b'):
            with self.subTest(report=report):
                _, rows = self.listing(scope, report)
                code, printed = self.run_card(scope, report)
                self.assertEqual(code == 0, all(r['status'] != 'outstanding' for r in rows))
                if code:
                    self.assertEqual(len(printed.splitlines()), sum(r['status'] == 'outstanding' for r in rows))

    def test_listing_needs_one_card(self):
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            self.assertEqual(walk.check_walk(Path('.'), ['--json']), 2)
            self.assertEqual(walk.check_walk(Path('.'), ['--json', '/no/such/card']), 2)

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


PAGES = ['SKILL.md', 'skills/deep/AGENTS.md', 'CLAUDE.md', 'a/PROTOCOL.md', 'workflows/w/workflow/README.md', 'docs/d/README.md']
NOT_PAGES = ['bin/tool.py', 'scripts/test_tool.py', 'docs/d/notes.md', 'docs/d/e/README.md', 'docs/README.md', 'workflows/w/README.md',
             'workflows/w/workflow/other/README.md', 'skills/deep/reference.md', 'SKILL.md.bak']
OWES_NONE = 'Walk: none (nothing an agent reads changed)'
OWES_AGENT = 'Walk: agent | read it'


class WalkRangeTests(unittest.TestCase):
    def setUp(self):
        patched = mock.patch.dict(os.environ, {'GIT_CONFIG_GLOBAL': os.devnull, 'GIT_CONFIG_SYSTEM': os.devnull, 'GIT_CONFIG_COUNT': '1',
                                               'GIT_CONFIG_KEY_0': 'core.hooksPath', 'GIT_CONFIG_VALUE_0': os.devnull})
        patched.start()
        self.addCleanup(patched.stop)

    def git(self, repo, *args):
        subprocess.run(['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', *args],
                       cwd=repo, check=True, capture_output=True)

    def write(self, repo, name, text='x\n'):
        path = Path(repo) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')

    def repo_with(self, tmp, before, change):
        repo = Path(tmp) / 'repo'
        repo.mkdir()
        self.git(repo, 'init', '-q')
        self.write(repo, 'keep.txt')
        for name in before:
            self.write(repo, name)
        self.git(repo, 'add', '-A')
        self.git(repo, 'commit', '-q', '-m', 'base')
        change(repo)
        self.git(repo, 'add', '-A')
        self.git(repo, 'commit', '-q', '-m', 'head')
        return repo

    def touch(self, *names):
        return lambda repo: [self.write(repo, name, 'changed\n') for name in names]

    def judge(self, repo, scope, report='', revision_range='HEAD~1..HEAD', extra=(), subdirectory=''):
        card = Path(repo).parent / 'card.md'
        card.write_text('## Scope\n' + scope + '\n## Stage Report: verify\n' + report, encoding='utf-8')
        args = [str(card)] + ([revision_range] if revision_range is not None else []) + list(extra)
        out, err = io.StringIO(), io.StringIO()
        here = os.getcwd()
        os.chdir(Path(repo) / subdirectory)
        try:
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = walk.check_walk(Path('.'), args)
        finally:
            os.chdir(here)
        return code, len(out.getvalue().splitlines()), len(err.getvalue().splitlines())

    def test_each_kind_of_page_is_held_unless_the_scope_answers(self):
        for page in PAGES:
            with self.subTest(page=page), tempfile.TemporaryDirectory() as tmp:
                repo = self.repo_with(tmp, [page], self.touch(page))
                self.assertEqual(self.judge(repo, 'Proof: command'), (1, 1, 0))
                self.assertEqual(self.judge(repo, OWES_NONE), (0, 1, 0))
                self.assertEqual(self.judge(repo, '- ' + OWES_NONE), (0, 1, 0))
                self.assertEqual(self.judge(repo, OWES_AGENT, 'Walk run: agent | v1 | proof | read it'), (0, 1, 0))
                self.assertEqual(self.judge(repo, OWES_AGENT), (1, 1, 0))

    def test_one_line_per_changed_page(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, PAGES + NOT_PAGES, self.touch(*PAGES, *NOT_PAGES))
            self.assertEqual(self.judge(repo, 'Proof: command'), (1, len(PAGES), 0))
            self.assertEqual(self.judge(repo, OWES_NONE), (0, 1, 0))

    def test_pages_outside_the_list_are_not_held(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, NOT_PAGES, self.touch(*NOT_PAGES))
            self.assertEqual(self.judge(repo, 'Proof: command'), (0, 1, 0))
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, NOT_PAGES, self.touch(*NOT_PAGES, 'SKILL.md'))
            self.assertEqual(self.judge(repo, 'Proof: command'), (1, 1, 0))

    def test_none_needs_a_reason(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, ['SKILL.md'], self.touch('SKILL.md'))
            for scope in ('Walk: none', 'Walk: none ()', 'Walk: none (  )', 'Walk: none reason'):
                with self.subTest(scope=scope):
                    self.assertEqual(self.judge(repo, scope)[0], 1)
            self.assertEqual(self.judge(repo, 'Walk: none (a reason)')[0], 0)

    def test_deleted_and_renamed_pages_are_held(self):
        changes = {
            'deleted': ('SKILL.md', lambda repo: (repo / 'SKILL.md').unlink()),
            'renamed away': ('SKILL.md', lambda repo: (repo / 'SKILL.md').rename(repo / 'other.md')),
            'renamed to': ('other.md', lambda repo: (repo / 'other.md').rename(repo / 'SKILL.md')),
        }
        for name, (before, change) in changes.items():
            with self.subTest(change=name), tempfile.TemporaryDirectory() as tmp:
                repo = self.repo_with(tmp, [before], change)
                self.assertEqual(self.judge(repo, 'Proof: command')[0], 1)
                self.assertEqual(self.judge(repo, OWES_NONE)[0], 0)

    def test_a_card_that_owes_a_walk_is_judged_by_its_walk_run_lines(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, ['SKILL.md', 'a.py'], self.touch('a.py'))
            self.assertEqual(self.judge(repo, 'Walk: user | see it'), (1, 1, 0))
            self.assertEqual(self.judge(repo, 'Walk: user | see it', 'Walk run: user | v1 | proof | see it'), (0, 1, 0))
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, ['SKILL.md'], self.touch('SKILL.md'))
            self.assertEqual(self.judge(repo, 'Walk: user | see it', 'Walk run: user | v1 | proof | see it'), (0, 1, 0))
            self.assertEqual(self.judge(repo, 'Walk: user | see it\n' + OWES_NONE), (1, 1, 0))
            self.assertEqual(self.judge(repo, 'Proof: command'), (1, 1, 0))

    def test_a_range_git_cannot_read_exits_two(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, ['SKILL.md'], self.touch('SKILL.md'))
            self.assertEqual(self.judge(repo, 'Proof: command')[0], 1)
            self.assertEqual(self.judge(repo, 'Proof: command', revision_range='nosuch..HEAD'), (2, 0, 1))
            self.assertEqual(self.judge(repo, 'Proof: command', revision_range='--stat'), (2, 0, 1))
        with tempfile.TemporaryDirectory() as tmp:
            plain = Path(tmp) / 'plain'
            plain.mkdir()
            self.assertEqual(self.judge(plain, 'Proof: command'), (2, 0, 1))

    def test_a_range_that_changes_no_file_exits_two(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, ['SKILL.md'], self.touch('SKILL.md'))
            self.assertEqual(self.judge(repo, 'Proof: command')[0], 1)
            self.assertEqual(self.judge(repo, 'Proof: command', revision_range='HEAD..HEAD'), (2, 0, 1))

    def test_a_bare_revision_is_not_a_range(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, ['SKILL.md'], self.touch('SKILL.md'))
            self.assertEqual(self.judge(repo, 'Proof: command', revision_range='HEAD~1..HEAD')[0], 1)
            self.assertEqual(self.judge(repo, 'Proof: command', revision_range='HEAD~1'), (2, 0, 1))

    def test_a_relative_diff_setting_does_not_hide_a_page(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, ['SKILL.md', 'sub/keep.txt'], self.touch('SKILL.md', 'sub/keep.txt'))
            self.git(repo, 'config', 'diff.relative', 'true')
            self.assertEqual(self.judge(repo, 'Proof: command', subdirectory='sub')[0], 1)
            self.assertEqual(self.judge(repo, OWES_NONE, subdirectory='sub')[0], 0)

    def test_more_than_two_arguments_exit_two(self):
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, ['SKILL.md'], self.touch('SKILL.md'))
            self.assertEqual(self.judge(repo, 'Proof: command')[0], 1)
            self.assertEqual(self.judge(repo, 'Proof: command', extra=['more']), (2, 0, 1))

    def test_entry_process_with_a_range(self):
        entry = Path(__file__).resolve().parents[1] / 'bin/de'
        with tempfile.TemporaryDirectory() as tmp:
            repo = self.repo_with(tmp, ['SKILL.md'], self.touch('SKILL.md'))
            card = Path(tmp) / 'card.md'
            card.write_text('## Scope\nProof: command\n', encoding='utf-8')
            held = subprocess.run([str(entry), 'check', 'walk', str(card), 'HEAD~1..HEAD'], cwd=repo, capture_output=True, text=True)
            self.assertEqual(held.returncode, 1)
            card.write_text('## Scope\n' + OWES_NONE + '\n', encoding='utf-8')
            passed = subprocess.run([str(entry), 'check', 'walk', str(card), 'HEAD~1..HEAD'], cwd=repo, capture_output=True, text=True)
            self.assertEqual(passed.returncode, 0)

import contextlib
import importlib.util
import io
import itertools
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('de_dispatch', ROOT / 'bin/de_dispatch.py')
module = importlib.util.module_from_spec(spec)
sys.path.insert(0, str(ROOT / 'bin'))
try:
    spec.loader.exec_module(module)
finally:
    sys.path.pop(0)


class DispatchTest(unittest.TestCase):
    def setUp(self):
        project = tempfile.TemporaryDirectory()
        self.addCleanup(project.cleanup)
        self.project = Path(project.name)
        (self.project / 'docs/dev').mkdir(parents=True)
        fake = self.project / 'spacedock'
        fake.write_text("#!/bin/sh\nprintf '%s\\n' '{\"entities\":[{\"status\":\"verify\"}]}'\n")
        fake.chmod(0o755)
        self.old_path = os.environ.get('PATH', '')
        os.environ['PATH'] = str(self.project) + os.pathsep + self.old_path
        self.addCleanup(lambda: os.environ.__setitem__('PATH', self.old_path))

    def test_required_and_unknown_task(self):
        base = [ROOT / 'bin/de', 'dispatch', 'model', '--project', str(self.project), '--role', 'verify', '--level', 'medium', '--family', 'codex']
        self.assertNotEqual(subprocess.run(base, capture_output=True).returncode, 0)
        fake = self.project / 'spacedock'
        fake.write_text("#!/bin/sh\nprintf '%s\\n' '{\"entities\":[]}'\n")
        self.assertNotEqual(subprocess.run(base + ['--task', 'missing'], capture_output=True).returncode, 0)

    def test_spacedock_bin_without_spacedock_on_path(self):
        fake = self.project / 'chosen-status'
        fake.write_text("#!/bin/sh\nprintf '%s\\n' '{\"entities\":[{\"status\":\"build\"}]}'\n")
        fake.chmod(0o755)
        with patch.dict(os.environ, {'PATH': '/usr/bin:/bin', 'SPACEDOCK_BIN': str(fake)}), \
                contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(module.command(ROOT, ['--project', str(self.project), '--role', 'build',
                                                  '--level', 'medium', '--family', 'codex',
                                                  '--task', 'example']), 0)
        self.assertEqual(json.loads(output.getvalue())['labels'], {'task': 'example', 'stage': 'build'})

    def test_linked_worktree_uses_main_workflow_state(self):
        main = self.project / 'main'
        main.mkdir()
        subprocess.run(['git', 'init', '-q', str(main)], check=True)
        subprocess.run(['git', '-C', str(main), '-c', 'user.name=Test', '-c', 'user.email=test@example.com',
                        'commit', '--allow-empty', '-qm', 'initial'], check=True)
        linked = self.project / 'linked'
        subprocess.run(['git', '-C', str(main), 'worktree', 'add', '-qb', 'worker', str(linked)], check=True)
        (main / 'docs/dev/.spacedock-state').mkdir(parents=True)
        (linked / 'docs/dev').mkdir(parents=True)
        fake = self.project / 'spacedock'
        fake.write_text("#!/usr/bin/python3\n"
                        "import json, pathlib, sys\n"
                        "folder = pathlib.Path(sys.argv[sys.argv.index('--workflow-dir') + 1])\n"
                        "assert (folder / '.spacedock-state').is_dir(), folder\n"
                        "print(json.dumps({'entities': [{'status': 'verify'}]}))\n")
        fake.chmod(0o755)
        run = subprocess.run([ROOT / 'bin/de', 'dispatch', 'model', '--role', 'verify', '--level', 'medium',
                              '--family', 'codex', '--task', 'example'], cwd=linked,
                             capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(run.stdout)['labels'], {'task': 'example', 'stage': 'verify'})

    def test_seats(self):
        for level, role, family, model, reasoning, mode in [
            ('medium', 'build', 'codex', 'codex/gpt-6.1-terra', 'medium', 'auto'),
            ('medium', 'verify', 'codex', 'codex/gpt-6.2-sol', 'high', 'auto'),
            ('complex', 'build', 'claude', 'claude/claude-fable-5-2', 'medium', 'auto'),
        ]:
            with self.subTest(role=role, family=family), contextlib.redirect_stdout(io.StringIO()) as output:
                self.assertEqual(module.command(ROOT, ['--project', str(self.project), '--level', level, '--role', role, '--family', family, '--task', 'example']), 0)
                self.assertEqual(json.loads(output.getvalue()), {'provider': model, 'settings': {'thinkingOptionId': reasoning, 'modeId': mode}, 'labels': {'task': 'example', 'stage': 'verify'}})

    def test_missing_reasoning_refuses(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path / 'MODELS.md').write_text((ROOT / 'MODELS.md').read_text().replace('gpt-6.2-sol at high', 'gpt-6.2-sol'))
            with self.assertRaises(ValueError):
                module.command(path, ['--project', str(path), '--level', 'medium', '--role', 'verify', '--family', 'codex', '--task', 'example'])

    def test_recorded_exceptions(self):
        for role, family, flags, provider, effort in [
            ('test', 'codex', [], 'codex/gpt-6.1-terra', 'medium'),
            ('build', 'codex', ['--loose'], 'codex/gpt-6.2-sol', 'high'),
            ('fo', 'codex', [], 'codex/gpt-6.3-astra', 'xhigh'),
            ('fo', 'gemini', [], 'antigravity/gemini-pro-orchestrator-argon', 'high'),
            ('fo', 'claude', [], 'claude/claude-opus-5-5', 'medium'),
            ('fo', 'claude', ['--model', 'claude-fable-5-2'], 'claude/claude-fable-5-2', 'medium'),
        ]:
            with self.subTest(role=role, family=family, flags=flags):
                self.assertEqual(self.dispatch(ROOT, role, family, *flags), (provider, effort))

    def dispatch(self, root, role, family, *args, code=0):
        if role in ('build', 'test', 'verify', 'review'):
            args = (*args, '--task', 'example')
        result = subprocess.run([root / 'bin/de', 'dispatch', 'model', '--level', 'medium',
                                 '--role', role, '--family', family, *args], cwd=self.project, text=True, capture_output=True)
        self.assertEqual(result.returncode, code, result.stderr)
        if code:
            self.assertFalse(result.stdout)
            return
        data = json.loads(result.stdout)
        self.assertEqual(data['settings']['modeId'], 'auto')
        return data['provider'], data['settings']['thinkingOptionId']

    def test_selection_checks_current_model_effort_and_role(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(ROOT / 'bin', root / 'bin')
            table = (ROOT / 'MODELS.md').read_text()
            (root / 'MODELS.md').write_text(table.replace('gpt-6.2-sol at high', 'new-sol at medium')
                                            .replace('gpt-6.1-terra at medium', 'fixed at high')
                                            .replace('claude-opus-5-5 at medium', 'officer at high'))
            for model, effort, code in [('new-sol', 'medium', 0), ('unknown', 'medium', 2),
                                        ('new-sol', 'high', 2), ('gpt-6.2-sol', 'high', 2), ('fixed', 'high', 2)]:
                with self.subTest(model=model, effort=effort):
                    seat = self.dispatch(root, 'review', 'codex', '--model', model, '--reasoning', effort, code=code)
                    if not code:
                        self.assertEqual(seat, ('codex/new-sol', 'medium'))
            self.assertEqual(self.dispatch(root, 'build', 'codex'), ('codex/fixed', 'high'))
            self.assertEqual(self.dispatch(root, 'fo', 'claude'), ('claude/officer', 'high'))

    def test_project_cost_matrix(self):
        table = module.Models(ROOT / 'MODELS.md')
        settings = self.project / '.delegated-engineering.yaml'
        roles = ('build', 'test', 'verify', 'review', 'council', 'fo', 'nightly')
        for cost in (None, '', 'standard', 'low', 'high'):
            if cost is not None:
                settings.write_text('state: $inline\n' + (f'cost: {cost}\n' if cost else ''))
            for role, level, family, fix in itertools.product(roles, module.LEVELS, module.PROVIDERS, (False, True)):
                if role == 'council' and level == 'simple':
                    continue  # a simple question requests medium
                args = ['--project', str(self.project), '--role', role]
                if role == 'nightly':
                    provider, model, _ = table.cell(level, family)
                    args += ['--override', f'{provider}/{model}']
                    if table.cell('medium', family)[1] == model:
                        level = 'medium'  # the nightly override carries no effort
                else:
                    args += ['--level', level, '--family', family]
                if role in ('build', 'test', 'verify', 'review'):
                    args += ['--task', 'example']
                if fix:
                    args.append('--small-fix')
                with self.subTest(cost=cost, args=args), contextlib.redirect_stdout(io.StringIO()) as output:
                    if cost == 'high':
                        with self.assertRaises(ValueError):
                            module.command(ROOT, args)
                        self.assertFalse(output.getvalue())
                        continue
                    build = role in ('build', 'test')
                    row = level
                    if build and (fix or cost == 'low'):
                        row = 'simple' if level == 'simple' else 'medium'
                    elif cost == 'low' and role != 'verify':
                        row = 'medium' if level == 'complex' else 'simple'
                    if build and family == 'codex' and row == 'medium':
                        expected = ('codex', 'gpt-6.1-terra', 'medium')
                    elif role == 'fo':
                        officers = table.note("- The first officer's seat", 4)
                        expected = (module.PROVIDERS[family], *officers[list(module.PROVIDERS).index(family)])
                    else:
                        expected = table.cell(row, family)
                    self.assertEqual(module.command(ROOT, args), 0)
                    actual = json.loads(output.getvalue())
                    if role in ('build', 'test', 'verify', 'review'):
                        self.assertEqual(actual.pop('labels'), {'task': 'example', 'stage': 'verify'})
                    self.assertEqual(actual, {'provider': '/'.join(expected[:2]),
                        'settings': {'thinkingOptionId': expected[2], 'modeId': 'auto'}})

    def test_nightly_schedule_uses_the_requested_project(self):
        scheduled = self.project / 'scheduled'
        scheduled.mkdir()
        (scheduled / '.delegated-engineering.yaml').write_text('cost: low\n')
        run = subprocess.run([ROOT / 'bin/de', 'dispatch', 'model', '--role', 'nightly'],
                             cwd=self.project, env={**os.environ, 'DE_NIGHTLY_PROJECT': str(scheduled)},
                             capture_output=True, text=True, check=True)
        seat = json.loads(run.stdout)
        self.assertEqual(seat['provider'], 'claude/claude-haiku-5-5')
        self.assertEqual(seat['settings']['thinkingOptionId'], 'medium')

    def test_default_project_and_selection_check(self):
        settings = self.project / '.delegated-engineering.yaml'
        settings.write_text('state: $inline\ncost: low\n')
        self.assertEqual(self.dispatch(ROOT, 'review', 'codex'), ('codex/gpt-6-luna', 'medium'))
        self.dispatch(ROOT, 'review', 'codex', '--model', 'gpt-6.2-sol', code=2)
        settings.write_text('state: $inline\ncost: invalid\n')
        self.dispatch(ROOT, 'verify', 'codex', code=2)

    def test_low_first_officer_seat(self):
        (self.project / '.delegated-engineering.yaml').write_text('cost: low\n')
        expected = {'claude': ('claude/claude-opus-5-5', 'medium'), 'codex': ('codex/gpt-6.3-astra', 'xhigh'), 'gemini': ('antigravity/gemini-pro-orchestrator-argon', 'high')}
        for family, level in itertools.product(module.PROVIDERS, module.LEVELS):
            with self.subTest(family=family, level=level):
                self.assertEqual(self.dispatch(ROOT, 'fo', family, '--level', level), expected[family])

    def test_default_project_from_git_subfolder(self):
        subprocess.run(['git', 'init', '-q', str(self.project)], check=True)
        (self.project / '.delegated-engineering.yaml').write_text('cost: low\n')
        sub = self.project / 'sub'
        sub.mkdir()
        result = subprocess.run([ROOT / 'bin/de', 'dispatch', 'model', '--role', 'review', '--level', 'medium', '--family', 'codex', '--task', 'example'], cwd=sub, capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(result.stdout)['provider'], 'codex/gpt-6-luna')

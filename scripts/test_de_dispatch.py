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
        base = [ROOT / 'bin/de', 'dispatch', 'model', '--project', str(self.project), '--role', 'verify', '--level', 'medium', '--after', 'claude']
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
                              '--after', 'claude', '--task', 'example'], cwd=linked,
                             capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(run.stdout)['labels'], {'task': 'example', 'stage': 'verify'})











    def call(self, *args):
        return subprocess.run([ROOT / 'bin/de', 'dispatch', 'model', '--project', str(self.project), *args],
                              capture_output=True, text=True)

    def test_all_table_cells(self):
        cells = {
            'simple': [('gpt-6.1-terra', 'medium'), ('claude-sonnet-5-6', 'medium'), ('gemini-4-hydrogen', 'medium')],
            'medium': [('gpt-6.2-sol', 'high'), ('claude-sonnet-5-6', 'medium'), ('gemini-4-neon', 'medium')],
            'complex': [('gpt-6.3-astra', 'high'), ('claude-opus-5-6', 'high'), ('gemini-4-neon', 'high')],
            'special simple': [('gpt-6.2-sol', 'high'), ('claude-sonnet-5-6', 'medium'), ('gemini-4-neon', 'medium')],
            'special medium': [('gpt-6.3-astra', 'high'), ('claude-opus-5-6', 'high'), ('gemini-4-neon', 'high')],
            'special complex': [('gpt-6.3-astra', 'xhigh'), ('claude-opus-5-6', 'max'), ('gemini-4-neon', 'xhigh')],
        }
        for row, expected in cells.items():
            special = row.startswith('special ')
            level = row.split()[-1]
            for family, route, pair in zip(('codex','claude','gemini'), ('codex','claude','antigravity'), expected):
                args = ['--role','build','--task','example','--level',level,'--family',family]
                if special: args += ['--special']
                with self.subTest(row=row, family=family):
                    result = self.call(*args)
                    self.assertEqual(result.returncode, 0, result.stderr)
                    data = json.loads(result.stdout)
                    self.assertEqual(data['provider'], route + '/' + pair[0])
                    self.assertEqual(data['settings'], {'thinkingOptionId':pair[1], 'modeId':'auto'})

    def test_order_compatibility_and_refusals(self):
        for role in ('build','test','verify','review'):
            for after, provider in [('codex','claude/'), ('claude','codex/'), ('gemini','codex/')]:
                result = self.call('--role',role,'--task','example','--level','medium','--after',after)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertTrue(json.loads(result.stdout)['provider'].startswith(provider))
            if role in ('build', 'test'):
                legacy = self.call('--role',role,'--task','example','--level','medium','--family','gemini')
                self.assertTrue(json.loads(legacy.stdout)['provider'].startswith('antigravity/'))
        for role in ('verify','review'):
            self.assertEqual(self.call('--role',role,'--task','example','--level','medium').returncode, 2)
        self.assertEqual(self.call('--role','build','--task','example','--level','medium','--reasoning','xhigh').returncode, 2)

    def test_officer_council_and_nightly(self):
        for family, provider, effort in [('codex','codex/gpt-6.3-astra','medium'),
                                         ('claude','claude/claude-sonnet-5-6','high'),
                                         ('gemini','antigravity/gemini-pro-orchestrator-argon',None)]:
            result = self.call('--role','fo','--level','simple','--family',family)
            data = json.loads(result.stdout)
            self.assertEqual(data['provider'], provider)
            self.assertEqual(data['settings'].get('thinkingOptionId'), effort)
        for flags, provider, effort in [((), 'claude/claude-sonnet-5-6', 'high'),
                                        (('--special',), 'claude/claude-opus-5-6', 'medium'),
                                        (('--after', 'claude'), 'codex/gpt-6.3-astra', 'medium'),
                                        (('--after', 'codex'), 'claude/claude-sonnet-5-6', 'high')]:
            data = json.loads(self.call('--role', 'fo', '--level', 'complex', *flags).stdout)
            self.assertEqual((data['provider'], data['settings']['thinkingOptionId']), (provider, effort))
        alt = self.call('--role','fo','--level','medium','--family','claude','--model','claude-fable-5-2')
        self.assertEqual(alt.returncode, 2)
        result = self.call('--role','council','--level','complex','--family','codex')
        self.assertEqual(json.loads(result.stdout)['settings']['thinkingOptionId'], 'xhigh')
        self.assertEqual(json.loads(self.call('--role','nightly').stdout)['provider'], 'claude/claude-sonnet-5-6')

    def test_low_cost_and_small_fix(self):
        (self.project / '.delegated-engineering.yaml').write_text('cost: low\n')
        for role, expected in [('build','gpt-6.2-sol'), ('test','gpt-6.2-sol'),
                               ('verify','gpt-6.3-astra'), ('review','gpt-6.2-sol')]:
            family_args = ('--after', 'claude') if role in ('verify', 'review') else ('--family', 'codex')
            result = self.call('--role',role,'--task','example','--level','complex',*family_args,'--small-fix')
            self.assertTrue(json.loads(result.stdout)['provider'].endswith(expected))
        result = self.call('--role','nightly')
        self.assertEqual(json.loads(result.stdout)['settings']['thinkingOptionId'], 'medium')

    def test_resolver_reads_changed_cells_and_rejects_unlisted_values(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(ROOT / 'bin', root / 'bin')
            (root / 'MODELS.md').write_text((ROOT / 'MODELS.md').read_text().replace(
                'gpt-6.2-sol at high', 'fixture-model at medium'))
            def run(*flags):
                return subprocess.run([root / 'bin/de', 'dispatch', 'model', '--project', str(self.project),
                    '--role', 'review', '--task', 'example', '--level', 'medium', '--after', 'claude', *flags],
                    capture_output=True, text=True)
            self.assertEqual(json.loads(run().stdout)['provider'], 'codex/fixture-model')
            self.assertEqual(run('--model', 'gpt-6.2-sol').returncode, 2)
            self.assertEqual(run('--reasoning', 'high').returncode, 2)
            self.assertEqual(run('--model', 'fixture-model', '--reasoning', 'medium').returncode, 0)

    def test_invalid_cost_and_nightly_project(self):
        scheduled = self.project / 'scheduled'
        scheduled.mkdir()
        (scheduled / '.delegated-engineering.yaml').write_text('cost: low\n')
        run = subprocess.run([ROOT / 'bin/de', 'dispatch', 'model', '--role', 'nightly'], cwd=self.project,
            env={**os.environ, 'DE_NIGHTLY_PROJECT': str(scheduled)}, capture_output=True, text=True)
        self.assertEqual(json.loads(run.stdout)['provider'], 'claude/claude-sonnet-5-6')
        self.assertEqual(json.loads(run.stdout)['settings']['thinkingOptionId'], 'medium')
        (self.project / '.delegated-engineering.yaml').write_text('cost: invalid\n')
        self.assertEqual(self.call('--role', 'nightly').returncode, 2)

    def test_nightly_override_selects_table_cell_and_rejects_unknown(self):
        result = self.call('--role', 'nightly', '--override', 'codex/gpt-6.2-sol')
        self.assertEqual(json.loads(result.stdout)['settings']['thinkingOptionId'], 'high')
        self.assertEqual(self.call('--role', 'nightly', '--override', 'codex/not-a-model').returncode, 2)

    def test_special_and_officer_can_select_another_listed_reasoning(self):
        special = self.call('--role', 'council', '--level', 'medium', '--family', 'codex', '--reasoning', 'xhigh')
        self.assertEqual(json.loads(special.stdout)['settings']['thinkingOptionId'], 'xhigh')
        officer = self.call('--role', 'fo', '--level', 'medium', '--family', 'codex', '--reasoning', 'high')
        self.assertEqual(json.loads(officer.stdout)['settings']['thinkingOptionId'], 'high')
        self.assertEqual(self.call('--role', 'council', '--level', 'simple', '--family', 'codex', '--reasoning', 'xhigh').returncode, 2)
        self.assertEqual(self.call('--role', 'fo', '--level', 'medium', '--family', 'gemini', '--reasoning', 'high').returncode, 2)

    def test_checking_role_without_after_refuses(self):
        for role in ('verify', 'review'):
            for extra in ([], ['--family', 'codex'], ['--family', 'claude'], ['--family', 'gemini']):
                with self.subTest(role=role, extra=extra):
                    result = self.call('--role', role, '--task', 'example', '--level', 'medium', *extra)
                    self.assertEqual(result.returncode, 2, result.stdout)
                    self.assertEqual(result.stdout, '')

    def test_checking_family_override_requires_a_different_previous_family(self):
        routes = {'codex': 'codex/', 'claude': 'claude/', 'gemini': 'antigravity/'}
        for role in ('verify', 'review'):
            for after in routes:
                for family, route in routes.items():
                    with self.subTest(role=role, after=after, family=family):
                        result = self.call('--role', role, '--task', 'example', '--level', 'medium',
                                           '--after', after, '--family', family)
                        if family == after:
                            self.assertEqual(result.returncode, 2)
                            self.assertEqual(result.stdout, '')
                        else:
                            self.assertEqual(result.returncode, 0, result.stderr)
                            self.assertTrue(json.loads(result.stdout)['provider'].startswith(route))

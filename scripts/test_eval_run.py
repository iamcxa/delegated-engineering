import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'bin'))
from de_eval_run import run_eval, override_seat


class Run(unittest.TestCase):
    def test_projects_launch_and_manifest_can_be_scored(self):
        with tempfile.TemporaryDirectory() as tmp:
            temp = Path(tmp)
            case = temp / 'source'
            for name in ('environment/setup.sh', 'instruction.md', 'tests/test.sh'):
                path = case / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text('case instruction' if name == 'instruction.md' else ('echo 1 > "$REWARD_DIR/reward.txt"' if name == 'tests/test.sh' else ''))
            calls = []
            def fake_run(cmd, **kwargs):
                calls.append(cmd)
                if cmd[0] == 'bash':
                    project = Path(cmd[-1]); project.mkdir()
                    (project / '.delegated-engineering.yaml').write_text('version: 1\n')
                    return subprocess.CompletedProcess(cmd, 0)
                return subprocess.CompletedProcess(cmd, 0, stdout=f'agent-{len([c for c in calls if c[0] == "paseo"])}\n')
            def fake_seat(root, project):
                self.assertIn('cost: ' + ('standard' if 'arm-1' in str(project) else 'low'), (project / '.delegated-engineering.yaml').read_text())
                return {'provider': 'claude/example', 'settings': {'thinkingOptionId': 'medium', 'modeId': 'auto'}}
            old = Path.cwd()
            try:
                os.chdir(temp)
                with patch('de_eval_run.subprocess.run', side_effect=fake_run), patch('de_eval_run.seat', side_effect=fake_seat), contextlib.redirect_stdout(io.StringIO()):
                    self.assertEqual(run_eval(ROOT, [str(case), '--arm', 'normal', '--arm', 'low']), 0)
            finally:
                os.chdir(old)
            run, = temp.glob('de-eval-*')
            manifest = json.loads((run / 'run.json').read_text())
            for i, arm in enumerate(manifest['arms'].values(), 1):
                cmd = [c for c in calls if c[0] == 'paseo'][i-1]
                self.assertEqual(cmd[cmd.index('--new-workspace') + 1], 'local')
                self.assertEqual(Path(cmd[cmd.index('--cwd') + 1]), (run / arm['project']).resolve())
                self.assertEqual(cmd[cmd.index('--mode') + 1], 'auto')
                self.assertEqual(json.loads((run / arm['ledger']).read_text())['agentId'], f'agent-{i}')
                self.assertTrue((run / 'case/tests/test.sh').exists())
                self.assertTrue((run / f'arm-{i}/brief.md').exists())
                brief = (run / f'arm-{i}/brief.md').read_text()
                for field in ('agentId', 'dispatch', 'verdict', 'permission_wait', 'ISO 8601', 'Deny any permission request'):
                    self.assertIn(field, brief)
            agents = temp / 'agents' / 'workspace'
            transcripts = temp / 'claude' / 'projects' / 'project'
            agents.mkdir(parents=True); transcripts.mkdir(parents=True)
            for i in (1, 2):
                (agents / f'agent-{i}.json').write_text(json.dumps({'provider': 'claude', 'persistence': {'sessionId': f's{i}'}}))
                (transcripts / f's{i}.jsonl').write_text(json.dumps({'timestamp': '2026-01-01T00:00:00Z', 'message': {'id': f'm{i}', 'model': 'opus', 'usage': {'input_tokens': 10}}}) + '\n')
            manifest['roots'] = {'paseo': str(agents.parent), 'claude': str(temp / 'claude')}
            (run / 'run.json').write_text(json.dumps(manifest))
            result = subprocess.run([str(ROOT / 'bin/de'), 'eval', 'score', str(run)], capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            score = json.loads((run / 'score.json').read_text())
            self.assertTrue(all(arm['check']['pass'] for arm in score['arms'].values()))

    def test_bad_and_duplicate_arms_fail_before_creating_run(self):
        with tempfile.TemporaryDirectory() as tmp:
            old = Path.cwd()
            try:
                os.chdir(tmp)
                for args in (['--arm', 'bad'], ['--arm', 'low', '--arm', 'low']):
                    with self.assertRaises(ValueError):
                        run_eval(ROOT, [tmp, *args])
                self.assertEqual(list(Path(tmp).glob('de-eval-*')), [])
            finally:
                os.chdir(old)

    def test_override_uses_listed_models_and_reasoning(self):
        rows = [{'id': 'claude-haiku-5-5', 'thinkingOptionIds': ['medium']},
                {'id': 'claude-sonnet-5', 'thinkingOptionIds': ['high']},
                {'id': 'claude-sonnet-5-5', 'thinkingOptionIds': ['high']},
                {'id': 'claude-opus-5-5', 'thinkingOptionIds': ['high']}]
        def models(cmd, **kwargs):
            return subprocess.CompletedProcess(cmd, 0, stdout=json.dumps(rows if cmd[3] == 'claude' else []))
        with patch('de_eval_run.subprocess.run', side_effect=models):
            self.assertEqual(override_seat('claude-haiku-5-5', 'medium')['provider'], 'claude/claude-haiku-5-5')
            self.assertEqual(override_seat('sonnet', 'high')['provider'], 'claude/claude-sonnet-5-5')
            self.assertEqual(override_seat('opus', 'high')['provider'], 'claude/claude-opus-5-5')
            self.assertEqual(override_seat('haiku', 'medium')['provider'], 'claude/claude-haiku-5-5')
            with self.assertRaises(ValueError): override_seat('bogus', 'low')
            with self.assertRaises(ValueError): override_seat('sonnet', 'low')

    def test_unlisted_override_exits_two_before_any_launch(self):
        with tempfile.TemporaryDirectory() as tmp:
            case = Path(tmp) / 'case'
            for name in ('environment/setup.sh', 'instruction.md', 'tests/test.sh'):
                path = case / name; path.parent.mkdir(parents=True, exist_ok=True); path.touch()
            fake = Path(tmp) / 'paseo'
            fake.write_text('#!/bin/sh\nprintf "[]\\n"\n')
            fake.chmod(0o755)
            env = dict(os.environ, PATH=tmp + os.pathsep + os.environ['PATH'])
            result = subprocess.run([str(ROOT / 'bin/de'), 'eval', 'run', str(case), '--arm', 'normal', '--arm', 'low,fo=bogus-low'], cwd=tmp, env=env, capture_output=True)
            self.assertEqual(result.returncode, 2)
            self.assertEqual(list(Path(tmp).glob('de-eval-*')), [])


if __name__ == '__main__':
    unittest.main()

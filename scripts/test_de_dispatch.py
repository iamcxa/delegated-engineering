import contextlib
import importlib.util
import io
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('de_dispatch', ROOT / 'bin/de_dispatch.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class DispatchTest(unittest.TestCase):
    def test_seats(self):
        for level, role, family, model, reasoning, mode in [
            ('medium', 'build', 'codex', 'codex/gpt-6.1-terra', 'medium', 'auto'),
            ('medium', 'verify', 'codex', 'codex/gpt-6.2-sol', 'high', 'auto'),
            ('complex', 'build', 'claude', 'claude/claude-fable-5-2', 'medium', 'auto'),
        ]:
            with self.subTest(role=role, family=family), contextlib.redirect_stdout(io.StringIO()) as output:
                self.assertEqual(module.command(ROOT, ['--level', level, '--role', role, '--family', family]), 0)
                self.assertEqual(json.loads(output.getvalue()), {'provider': model, 'settings': {'thinkingOptionId': reasoning, 'modeId': mode}})

    def test_missing_reasoning_refuses(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            (path / 'MODELS.md').write_text((ROOT / 'MODELS.md').read_text().replace('gpt-6.2-sol at high', 'gpt-6.2-sol'))
            with self.assertRaises(ValueError):
                module.command(path, ['--level', 'medium', '--role', 'verify', '--family', 'codex'])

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
        result = subprocess.run([root / 'bin/de', 'dispatch', 'model', '--level', 'medium',
                                 '--role', role, '--family', family, *args], text=True, capture_output=True)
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

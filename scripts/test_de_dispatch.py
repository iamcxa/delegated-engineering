import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('de_dispatch', ROOT / 'bin/de_dispatch.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class DispatchTest(unittest.TestCase):
    def test_seats(self):
        for level, role, family, model, reasoning, mode in [
            ('medium', 'build', 'codex', 'codex/gpt-6.1-terra', 'medium', 'auto-review'),
            ('medium', 'verify', 'codex', 'codex/gpt-6.2-sol', 'high', 'auto-review'),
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

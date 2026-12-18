"""Exercise the packaged terminal entry from an empty project and home."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
ROLE = {'fo': 'skills/fo/SKILL.md', 'main-fo': 'skills/main-fo/SKILL.md',
        'verify': 'workflows/dev/skills/verify/SKILL.md'}


class Entry(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.cwd = self.base / 'project'
        self.cwd.mkdir()
        self.env = {'HOME': str(self.base), 'PATH': os.defpath}
        self.core = self.base / 'dist/core'
        self.pin = self.pack('dist')

    def pack(self, name):
        result = subprocess.run([sys.executable, '-I', '-B', ROOT / 'scripts/package_entry.py',
                                 self.base / name], cwd=self.cwd, env=self.env,
                                text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def read(self, role, pin=None, code=0):
        result = subprocess.run([sys.executable, '-I', '-B', '-S', self.core / 'resolve.py',
                                 self.core, pin or self.pin['sha256'], role],
                                cwd=self.cwd, env=self.env, capture_output=True)
        self.assertEqual(result.returncode, code, result.stderr)
        if code:
            self.assertFalse(result.stdout)
            self.assertTrue(result.stderr)
            return
        return json.loads(result.stdout)

    def test_one_agreement_and_only_assigned_bodies(self):
        self.assertEqual(self.pin, self.pack('again'))
        protocol = (ROOT / 'PROTOCOL.md').read_bytes()
        for role, names in [('main-fo', ['fo', 'main-fo']), ('fo', ['fo']), ('verify', ['verify'])]:
            with self.subTest(role=role):
                data = self.read(role)
                self.assertEqual(data['role'], role)
                self.assertEqual(data['version'], self.pin['version'])
                self.assertEqual(data['package'], self.pin['sha256'])
                prompt = data['prompt'].encode()
                self.assertEqual(hashlib.sha256(prompt).hexdigest(), data['sha256'])
                self.assertEqual(prompt.count(protocol), 1)
                for name, path in ROLE.items():
                    body = (ROOT / path).read_bytes().split(b'\n---\n', 1)[1].split(b'\n# ', 1)[1].strip()
                    self.assertEqual(prompt.count(body), int(name in names))
        self.assertEqual(list(self.cwd.iterdir()), [])

    def test_mixed_version_wrong_pin_and_corrupt_manifest(self):
        self.pack('alternate')
        mixed = subprocess.run([sys.executable, '-I', '-B', self.base / 'alternate/core/resolve.py',
                                self.core, self.pin['sha256'], 'fo'], cwd=self.cwd, env=self.env,
                               capture_output=True)
        self.assertEqual(mixed.returncode, 2)
        self.assertFalse(mixed.stdout)
        self.read('fo', pin='0' * 64, code=2)
        path = self.core / 'manifest.json'
        manifest = json.loads(path.read_bytes())
        manifest['version'] = '0.0.0'
        path.write_text(json.dumps(manifest))
        self.read('main-fo', code=2)

    def test_missing_tampered_and_redirected_inputs_are_local_failures(self):
        path = self.core / ROLE['fo']
        path.unlink()
        self.read('main-fo', code=2)
        self.read('fo', code=2)
        self.read('verify')
        shutil.copyfile(self.core / ROLE['main-fo'], path)
        self.read('fo', code=2)
        path.unlink()
        path.symlink_to(ROOT / ROLE['fo'])
        self.read('fo', code=2)
        self.read('verify')
        (self.core / 'PROTOCOL.md').write_bytes(b'')
        self.read('verify', code=2)

    def test_unknown_and_conflicting_roles(self):
        for role in ('', 'worker', '../fo', 'verify,main-fo'):
            self.read(role, code=2)

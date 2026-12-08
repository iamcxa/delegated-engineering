"""Exercise the executable in a scratch Claude plugin cache."""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

BIN = Path(__file__).resolve().parents[1] / "bin"


class DeVersion(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.project = Path(scratch.name) / "project"
        self.project.mkdir()
        self.plugins = Path(scratch.name) / "plugins"
        self.root = self.plugins / "cache" / "de-next" / "delegated-engineering" / "0.1.4"
        shutil.copytree(BIN, self.root / "bin")
        manifest = self.root / ".claude-plugin"
        manifest.mkdir()
        (manifest / "plugin.json").write_text('{"name": "delegated-engineering", "version": "0.1.4"}')

    def record(self, *entries):
        (self.plugins / "installed_plugins.json").write_text(json.dumps({"version": 2, "plugins": {
            "delegated-engineering@another-market": [{"scope": "user", "version": "9.9.9"}],
            "delegated-engineering@de-next": entries,
        }}))

    def run_de(self, *args, project=None):
        env = os.environ.copy()
        env.pop("CLAUDE_PROJECT_DIR", None)
        if project is not None:
            env["CLAUDE_PROJECT_DIR"] = str(project)
        return subprocess.run([self.root / "bin" / "de", *args], cwd=self.project,
                              env=env, capture_output=True, text=True, check=False)

    def assert_result(self, result, code, output):
        self.assertEqual((result.returncode, result.stdout, result.stderr), (code, output + "\n", ""))

    def test_project_install_takes_precedence_over_user_install(self):
        other = self.project.parent / "other project"
        self.record({"scope": "user", "version": "0.1.4"},
                    {"scope": "project", "projectPath": str(other), "version": "0.1.5"})
        self.assert_result(self.run_de("check", "version", project=other), 2,
                           "running 0.1.4, installed 0.1.5, reload the session")

    def test_matching_version_uses_current_directory_by_default(self):
        self.record({"scope": "project", "projectPath": str(self.project), "version": "0.1.4"})
        self.assert_result(self.run_de("check", "version"), 0, "running 0.1.4, installed 0.1.4")

    def test_falls_back_to_user_install(self):
        self.record({"scope": "project", "projectPath": "/elsewhere", "version": "0.1.4"},
                    {"scope": "user", "version": "0.1.5"})
        self.assert_result(self.run_de("check", "version"), 2,
                           "running 0.1.4, installed 0.1.5, reload the session")

    def test_no_matching_install_ignores_other_projects_and_marketplaces(self):
        self.record({"scope": "project", "projectPath": "/elsewhere", "version": "0.1.5"})
        self.assert_result(self.run_de("check", "version"), 0, "running 0.1.4, no install record")

    def test_missing_registry_is_no_install_record(self):
        self.assert_result(self.run_de("check", "version"), 0, "running 0.1.4, no install record")

    def test_help_lists_check_version(self):
        for args in ((), ("--help",)):
            with self.subTest(args=args):
                result = self.run_de(*args)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("check version", result.stdout)

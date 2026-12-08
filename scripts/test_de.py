"""Exercise the executable in a scratch Claude plugin cache."""
import json
import os
import runpy
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

BIN = Path(__file__).resolve().parents[1] / "bin"


class DeCli(unittest.TestCase):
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

    def dispatch(self, commands, *args):
        with patch.object(sys, "path", [str(BIN), *sys.path]):
            cli = runpy.run_path(str(BIN / "de"))
        with patch.dict(cli["SUBCOMMANDS"], commands):
            return cli["main"](list(args), self.root)

    def test_subcommand_receives_trailing_arguments(self):
        command = Mock(return_value=0)
        self.assertEqual(self.dispatch({("sample",): command}, "sample", "--flag", "two words"), 0)
        command.assert_called_once_with(self.root, ["--flag", "two words"])

    def test_longest_matching_prefix_wins(self):
        short, long = Mock(return_value=0), Mock(return_value=0)
        commands = {("sample",): short, ("sample", "detail"): long}
        self.assertEqual(self.dispatch(commands, "sample", "detail", "tail"), 0)
        long.assert_called_once_with(self.root, ["tail"])
        short.assert_not_called()

    def test_project_install_takes_precedence_over_user_install(self):
        other = self.project.parent / "other project"
        self.record({"scope": "user", "version": "0.1.4"},
                    {"scope": "project", "projectPath": str(other), "version": "0.1.5"})
        self.assert_result(self.run_de("check", "version", project=other), 1,
                           "running 0.1.4, installed 0.1.5, reload the session")

    def test_matching_version_uses_current_directory_by_default(self):
        self.record({"scope": "project", "projectPath": str(self.project), "version": "0.1.4"})
        self.assert_result(self.run_de("check", "version"), 0, "running 0.1.4, installed 0.1.4")

    def test_falls_back_to_user_install(self):
        self.record({"scope": "project", "projectPath": "/elsewhere", "version": "0.1.4"},
                    {"scope": "user", "version": "0.1.5"})
        self.assert_result(self.run_de("check", "version"), 1,
                           "running 0.1.4, installed 0.1.5, reload the session")

    def test_no_matching_install_ignores_other_projects_and_marketplaces(self):
        self.record({"scope": "project", "projectPath": "/elsewhere", "version": "0.1.5"})
        self.assert_result(self.run_de("check", "version"), 0, "running 0.1.4, no install record")

    def test_missing_registry_is_no_install_record(self):
        self.assert_result(self.run_de("check", "version"), 0, "running 0.1.4, no install record")

    def test_unreadable_registry_is_no_install_record(self):
        (self.plugins / "installed_plugins.json").mkdir()
        self.assert_result(self.run_de("check", "version"), 0, "running 0.1.4, no install record")

    def test_malformed_registry_cannot_be_read(self):
        (self.plugins / "installed_plugins.json").write_text("{")
        result = self.run_de("check", "version")
        self.assertEqual(result.returncode, 2, result.stderr)
        self.assertIn("de:", result.stderr)

    def test_codex_install_lookup_uses_enabled_matching_plugin(self):
        with patch.object(sys, "path", [str(BIN), *sys.path]):
            import de_version
        home = self.project.parent / "codex"
        root = home / "plugins/cache/de-next/delegated-engineering/0.1.4"
        payload = {"installed": [
            {"pluginId": "delegated-engineering@other", "version": "9", "enabled": True},
            {"pluginId": "delegated-engineering@de-next", "version": "0.1.5", "enabled": True},
        ]}
        result = subprocess.CompletedProcess([], 0, json.dumps(payload), "")
        with patch.dict(os.environ, {"CODEX_HOME": str(home)}), patch.object(de_version.subprocess, "run", return_value=result):
            self.assertEqual(de_version.installed_version(root, "delegated-engineering", self.project), "0.1.5")
            payload["installed"][1]["enabled"] = False
            result.stdout = json.dumps(payload)
            self.assertIsNone(de_version.installed_version(root, "delegated-engineering", self.project))
            result.returncode = 1
            with self.assertRaises(ValueError):
                de_version.installed_version(root, "delegated-engineering", self.project)

    def test_codex_list_failures_exit_two(self):
        home = self.project.parent / "codex-home"
        root = home / "plugins/cache/de-next/delegated-engineering/0.1.4"
        shutil.copytree(self.root, root)
        path = self.project.parent / "path"
        path.mkdir()
        executable = path / "codex"
        env = {**os.environ, "CODEX_HOME": str(home), "PATH": str(path)}
        for script, message in (("#!/bin/sh\nexec /bin/sleep 30\n", "timed out"),
                                (None, "not found"),
                                ("#!/bin/sh\nprintf invalid\n", "invalid JSON")):
            with self.subTest(message=message):
                if script is None:
                    executable.unlink()
                else:
                    executable.write_text(script)
                    executable.chmod(0o755)
                result = subprocess.run([sys.executable, "-B", str(root / "bin/de"), "check", "version"],
                                        cwd=self.project, env=env, capture_output=True, text=True, timeout=15)
                self.assertEqual(result.returncode, 2, result.stderr)
                self.assertEqual(result.stdout, "")
                self.assertEqual(len(result.stderr.splitlines()), 1)
                self.assertIn(message, result.stderr)

    def test_unknown_subcommand_lists_help_and_exits_one(self):
        result = self.run_de("check", "unknown")
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn("Unknown subcommand", result.stderr)
        self.assertIn("check version", result.stderr)

    def test_help_lists_check_version(self):
        for args in ((), ("-h",), ("--help",)):
            with self.subTest(args=args):
                result = self.run_de(*args)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertIn("check version", result.stdout)

    def test_help_lists_check_exit_convention(self):
        result = self.run_de("--help")
        for meaning in ("0 pass", "1 the check refuses", "2 cannot read or cannot run"):
            self.assertIn(meaning, result.stdout)

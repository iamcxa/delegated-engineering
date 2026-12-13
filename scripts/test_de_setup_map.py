"""The map commands' packages preflight and `de setup map`, on a copied plugin root with a fake `node` and `npm`."""
import os
import shutil
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COMMANDS = (["check", "map"], ["progress"], ["map", "sync"])
LINE = "run `de setup map`"


class MapDeps(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        base = Path(scratch.name).resolve()
        self.plugin, self.fake = base / "plugin", base / "fake"
        shutil.copytree(ROOT / "bin", self.plugin / "bin", ignore=shutil.ignore_patterns("__pycache__"))
        (self.plugin / "product-map").mkdir(parents=True)
        (self.plugin / "scripts").mkdir()
        (self.plugin / "scripts" / "de_map.mjs").write_text("")
        self.fake.mkdir()
        self.log = base / "calls"
        self.script("node", f'echo "node $@" >> "{self.log}"\nexit ${{FAKE_EXIT:-0}}\n')
        self.script("npm", f'echo "npm $PWD $@" >> "{self.log}"\nexit ${{FAKE_EXIT:-0}}\n')

    def script(self, name, body):
        path = self.fake / name
        path.write_text("#!/bin/sh\n" + body)
        path.chmod(path.stat().st_mode | stat.S_IEXEC)

    def de(self, *args, **env):
        merged = {**os.environ, "PATH": f"{self.fake}:{os.environ['PATH']}", **env}
        return subprocess.run([self.plugin / "bin" / "de", *args], capture_output=True, text=True, env=merged)

    def calls(self):
        return self.log.read_text().splitlines() if self.log.exists() else []

    def install(self, *packages):
        for package in packages:
            folder = self.plugin / "product-map" / "node_modules" / package
            folder.mkdir(parents=True)
            (folder / "package.json").write_text("{}")

    def test_missing_packages_stop_each_command_before_node(self):
        for command in COMMANDS:
            with self.subTest(command=command):
                ran = self.de(*command)
                self.assertEqual(ran.returncode, 2)
                self.assertIn(LINE, ran.stderr)
                self.assertEqual(len(ran.stderr.strip().splitlines()), 1)
                self.assertEqual(self.calls(), [])

    def test_one_missing_package_is_enough_to_stop(self):
        self.install("yaml")
        ran = self.de("progress")
        self.assertEqual((ran.returncode, self.calls()), (2, []))

    def test_present_packages_run_node_as_before(self):
        self.install("yaml", "@tldraw/tlschema")
        for command, verb in zip(COMMANDS, ("check", "progress", "sync")):
            with self.subTest(command=command):
                self.log.unlink(missing_ok=True)
                ran = self.de(*command, "--x", FAKE_EXIT="3")
                self.assertEqual(ran.returncode, 3)
                self.assertEqual(ran.stderr, "")
                self.assertEqual(self.calls(), [f"node {self.plugin / 'scripts' / 'de_map.mjs'} {verb} --x"])

    def test_setup_map_runs_npm_ci_in_product_map_and_returns_its_code(self):
        for code in ("0", "4"):
            with self.subTest(code=code):
                self.log.unlink(missing_ok=True)
                ran = self.de("setup", "map", FAKE_EXIT=code)
                self.assertEqual(ran.returncode, int(code))
                self.assertEqual(self.calls(), [f"npm {self.plugin / 'product-map'} ci --omit=dev --no-audit --no-fund"])

    def test_setup_map_refuses_arguments(self):
        ran = self.de("setup", "map", "--force")
        self.assertEqual((ran.returncode, self.calls()), (2, []))


if __name__ == "__main__":
    unittest.main()

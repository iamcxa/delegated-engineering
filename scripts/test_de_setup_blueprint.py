"""The map commands' packages preflight and `de setup blueprint`, on a copied plugin root with a fake `node` and `npm`."""
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
COMMANDS = (["check", "map"], ["progress"], ["map", "sync"])
LINE = "run `de setup blueprint`"


class MapDeps(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        base = Path(scratch.name).resolve()
        self.plugin, self.fake, self.home = base / "plugin", base / "fake", base / "home"
        shutil.copytree(ROOT / "bin", self.plugin / "bin", ignore=shutil.ignore_patterns("__pycache__"))
        (self.plugin / "product-map").mkdir(parents=True)
        (self.plugin / "scripts").mkdir()
        (self.plugin / "scripts" / "de_map.mjs").write_text("")
        shutil.copy(ROOT / "scripts" / "map_deps.mjs", self.plugin / "scripts")
        self.fake.mkdir()
        self.home.mkdir()
        self.log = base / "calls"
        # The preflight's map_deps.mjs probe runs for real; only the subcommand's Node is faked.
        real_node = shutil.which("node")
        self.assertIsNotNone(real_node, "the preflight probe needs Node on PATH")
        self.script("node", f'case "$1" in *map_deps.mjs) exec "{real_node}" "$@" ;; esac\n'
                            f'echo "node $@" >> "{self.log}"\nexit ${{FAKE_EXIT:-0}}\n')
        self.script("npm", f'echo "npm $PWD $@" >> "{self.log}"\nexit ${{FAKE_EXIT:-0}}\n')

    def script(self, name, body):
        path = self.fake / name
        path.write_text("#!/bin/sh\n" + body)
        path.chmod(path.stat().st_mode | stat.S_IEXEC)

    def de(self, *args, **env):
        merged = {k: v for k, v in os.environ.items() if k != "NODE_PATH"}
        merged.update(PATH=f"{self.fake}:{os.environ['PATH']}", HOME=str(self.home), **env)
        return subprocess.run([self.plugin / "bin" / "de", *args], capture_output=True, text=True, env=merged)

    def calls(self):
        return self.log.read_text().splitlines() if self.log.exists() else []

    def install(self, *packages, entry=True):
        for package in packages:
            folder = self.plugin / "product-map" / "node_modules" / package
            folder.mkdir(parents=True)
            (folder / "package.json").write_text('{"main": "index.js"}')
            if entry:
                (folder / "index.js").write_text("module.exports = {};\n")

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

    def test_manifest_without_entry_point_stops_each_command_before_node(self):
        self.install("yaml", entry=False)
        self.install("@tldraw/tlschema")
        for command in COMMANDS:
            with self.subTest(command=command):
                self.log.unlink(missing_ok=True)
                ran = self.de(*command)
                self.assertEqual(ran.returncode, 2)
                self.assertIn(LINE, ran.stderr)
                self.assertEqual(self.calls(), [])

    def test_no_node_on_path_and_no_packages_stops_each_command_with_the_setup_line(self):
        bare = self.plugin.parent / "bare"
        bare.mkdir()
        (bare / "python3").symlink_to(os.path.realpath(sys.executable))
        for command in COMMANDS:
            with self.subTest(command=command):
                ran = subprocess.run([self.plugin / "bin" / "de", *command], capture_output=True, text=True,
                                     env={"PATH": str(bare), "HOME": str(self.home)})
                self.assertEqual(ran.returncode, 2)
                self.assertIn(LINE, ran.stderr)
                self.assertEqual(len(ran.stderr.strip().splitlines()), 1)

    def test_symlinked_product_map_resolves_from_the_plugin_root_like_de_map_mjs(self):
        target = self.plugin.parent / "target"
        target.mkdir()
        shutil.rmtree(self.plugin / "product-map")
        (self.plugin / "product-map").symlink_to(target, target_is_directory=True)
        self.install("@tldraw/tlschema")
        for package in ("yaml",):
            folder = self.plugin / "node_modules" / package
            folder.mkdir(parents=True)
            (folder / "package.json").write_text('{"main": "index.js"}')
            (folder / "index.js").write_text("module.exports = {};\n")
        for command, verb in zip(COMMANDS, ("check", "progress", "sync")):
            with self.subTest(command=command):
                self.log.unlink(missing_ok=True)
                ran = self.de(*command, "--x")
                self.assertEqual((ran.returncode, ran.stderr), (0, ""))
                self.assertEqual(self.calls(), [f"node {self.plugin / 'scripts' / 'de_map.mjs'} {verb} --x"])

    def test_symlinked_scripts_and_product_map_resolve_from_the_real_script_like_node(self):
        external = self.plugin.parent / "external"
        (external / "scripts").mkdir(parents=True)
        (external / "scripts" / "de_map.mjs").write_text("")
        shutil.copy(ROOT / "scripts" / "map_deps.mjs", external / "scripts")
        (external / "product-map").mkdir()
        (external / "product-map" / "package.json").write_text("{}")
        for folder in (external / "node_modules" / "yaml", external / "product-map" / "node_modules" / "@tldraw" / "tlschema"):
            folder.mkdir(parents=True)
            (folder / "package.json").write_text('{"main": "index.js"}')
            (folder / "index.js").write_text("module.exports = {};\n")
        shutil.rmtree(self.plugin / "scripts")
        shutil.rmtree(self.plugin / "product-map")
        (self.plugin / "scripts").symlink_to(external / "scripts", target_is_directory=True)
        (self.plugin / "product-map").symlink_to(external / "product-map", target_is_directory=True)
        for command, verb in zip(COMMANDS, ("check", "progress", "sync")):
            with self.subTest(command=command):
                self.log.unlink(missing_ok=True)
                ran = self.de(*command, "--x")
                self.assertEqual((ran.returncode, ran.stderr), (0, ""))
                self.assertEqual(self.calls(), [f"node {self.plugin / 'scripts' / 'de_map.mjs'} {verb} --x"])

    def test_symlinked_scripts_and_product_map_run_under_preserve_symlinks_main(self):
        external = self.plugin.parent / "external"
        (external / "scripts").mkdir(parents=True)
        (external / "scripts" / "de_map.mjs").write_text("")
        shutil.copy(ROOT / "scripts" / "map_deps.mjs", external / "scripts")
        (external / "product-map").mkdir()
        (external / "product-map" / "package.json").write_text("{}")
        for package in ("yaml", "@tldraw/tlschema"):
            folder = external / "product-map" / "node_modules" / package
            folder.mkdir(parents=True)
            (folder / "package.json").write_text('{"main": "index.js"}')
            (folder / "index.js").write_text("module.exports = {};\n")
        shutil.rmtree(self.plugin / "scripts")
        shutil.rmtree(self.plugin / "product-map")
        (self.plugin / "scripts").symlink_to(external / "scripts", target_is_directory=True)
        (self.plugin / "product-map").symlink_to(external / "product-map", target_is_directory=True)
        for command, verb in zip(COMMANDS, ("check", "progress", "sync")):
            with self.subTest(command=command):
                self.log.unlink(missing_ok=True)
                ran = self.de(*command, "--x", NODE_OPTIONS="--preserve-symlinks-main")
                self.assertEqual((ran.returncode, ran.stderr), (0, ""))
                self.assertEqual(self.calls(), [f"node {self.plugin / 'scripts' / 'de_map.mjs'} {verb} --x"])

    def test_package_resolved_only_through_node_path_runs_node(self):
        extra = self.plugin.parent / "extra"
        for package in ("yaml",):
            folder = extra / package
            folder.mkdir(parents=True)
            (folder / "package.json").write_text('{"main": "index.js"}')
            (folder / "index.js").write_text("module.exports = {};\n")
        self.install("@tldraw/tlschema")
        for command, verb in zip(COMMANDS, ("check", "progress", "sync")):
            with self.subTest(command=command):
                self.log.unlink(missing_ok=True)
                ran = self.de(*command, "--x", NODE_PATH=str(extra))
                self.assertEqual((ran.returncode, ran.stderr), (0, ""))
                self.assertEqual(self.calls(), [f"node {self.plugin / 'scripts' / 'de_map.mjs'} {verb} --x"])

    def test_present_packages_run_node_as_before(self):
        self.install("yaml", "@tldraw/tlschema")
        for command, verb in zip(COMMANDS, ("check", "progress", "sync")):
            with self.subTest(command=command):
                self.log.unlink(missing_ok=True)
                ran = self.de(*command, "--x", FAKE_EXIT="3")
                self.assertEqual(ran.returncode, 3)
                self.assertEqual(ran.stderr, "")
                self.assertEqual(self.calls(), [f"node {self.plugin / 'scripts' / 'de_map.mjs'} {verb} --x"])

    def test_setup_blueprint_runs_npm_ci_in_product_map_and_returns_its_code(self):
        for code in ("0", "4"):
            with self.subTest(code=code):
                self.log.unlink(missing_ok=True)
                ran = self.de("setup", "blueprint", FAKE_EXIT=code)
                self.assertEqual(ran.returncode, int(code))
                self.assertEqual(self.calls(), [f"npm {self.plugin / 'product-map'} ci --omit=dev --no-audit --no-fund"])

    def test_setup_blueprint_refuses_arguments(self):
        ran = self.de("setup", "blueprint", "--force")
        self.assertEqual((ran.returncode, self.calls()), (2, []))

    def test_the_old_name_is_not_a_subcommand(self):
        ran = self.de("setup", "map")
        self.assertEqual((ran.returncode, self.calls()), (1, []))


if __name__ == "__main__":
    unittest.main()

"""`de check behind` on temporary projects, a fake `git` and a temporary state folder."""
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKFLOWS = ("plan", "dev", "review", "council", "learn")
sys.path.insert(0, str(ROOT / "bin"))
from de_pages import generate, read_settings  # noqa: E402


class Behind(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        base = Path(scratch.name).resolve()
        self.plugin, self.project, self.state, self.fake = (base / n for n in ("plugin", "project", "state", "fake"))
        shutil.copytree(ROOT / "bin", self.plugin / "bin")
        for workflow in WORKFLOWS:
            source = Path("workflows") / workflow / "workflow" / "README.md"
            (self.plugin / source).parent.mkdir(parents=True)
            shutil.copy(ROOT / source, self.plugin / source)
        self.release("1.0.0")
        self.fake.mkdir()
        self.git_says("v1.0.0")

    def release(self, version):
        manifest = self.plugin / ".claude-plugin" / "plugin.json"
        manifest.parent.mkdir(parents=True, exist_ok=True)
        manifest.write_text(json.dumps({"name": "delegated-engineering", "version": version}))

    def git_says(self, *tags, body=None):
        calls = self.fake / "calls"
        lines = "".join(f"abc\\trefs/tags/{t}\\n" for t in tags)
        script = f"#!/bin/sh\necho x >> {calls}\n" + (body or f"printf '{lines}'\n")
        git = self.fake / "git"
        git.write_text(script)
        git.chmod(git.stat().st_mode | stat.S_IEXEC)
        calls.write_text("")

    def git_calls(self):
        return len((self.fake / "calls").read_text().split())

    def pages(self, state="$inline"):
        for workflow in WORKFLOWS:
            text = (ROOT / "workflows" / workflow / "workflow" / "README.md").read_text(encoding="utf-8")
            page = self.project / "docs" / workflow / "README.md"
            page.parent.mkdir(parents=True, exist_ok=True)
            page.write_text(text.replace("state: .spacedock-state", f"state: {state}"), encoding="utf-8")

    def run_check(self, timeout=30):
        env = {**os.environ, "PATH": f"{self.fake}{os.pathsep}{os.environ['PATH']}", "XDG_STATE_HOME": str(self.state)}
        return subprocess.run([sys.executable, "-B", str(self.plugin / "bin" / "de"), "check", "behind", str(self.project)],
                              capture_output=True, text=True, env=env, timeout=timeout)

    def settings(self):
        return self.project / ".delegated-engineering.yaml"

    def current_pages(self):
        self.pages()
        self.assertEqual(self.run_check().returncode, 0)

    def test_old_settings_version_rewrites_pages_and_says_so(self):
        self.current_pages()
        self.release("1.1.0")
        self.git_says("v1.1.0")
        text = self.settings().read_text().replace("version: 1.0.0", "version: 0.9.0")
        self.settings().write_text(text)
        run = self.run_check()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(len(run.stdout.splitlines()), 1)
        self.assertEqual(read_settings(self.settings())["version"], "1.1.0")
        for workflow in WORKFLOWS:
            template = (self.plugin / "workflows" / workflow / "workflow" / "README.md").read_text(encoding="utf-8")
            page = (self.project / "docs" / workflow / "README.md").read_text(encoding="utf-8")
            self.assertEqual(page, generate(template, "$inline", None, "1.1.0"))

    def test_no_settings_with_five_pages_generates_them_and_names_the_backup(self):
        self.pages()
        edited = self.project / "docs" / "dev" / "README.md"
        edited.write_text(edited.read_text() + "\nmy edit\n")
        hand_edited = edited.read_bytes()
        run = self.run_check()
        self.assertEqual(len(run.stdout.splitlines()), 1)
        (backup_dir,) = [p for p in (self.project / ".delegated-engineering-backup").iterdir() if p.is_dir()]
        # reader: bin/de_behind.py
        self.assertTrue(run.stdout.rstrip().endswith(f"{backup_dir.relative_to(self.project)}; commit them on their own, before other work"))
        self.assertEqual([p.name for p in backup_dir.iterdir()], ["dev.README.md"])
        self.assertEqual((backup_dir / "dev.README.md").read_bytes(), hand_edited)
        self.assertNotEqual(edited.read_bytes(), hand_edited)
        self.assertTrue(self.settings().is_file())

    def test_the_backup_is_not_read_as_a_second_workflow_at_session_start(self):
        self.pages(".spacedock-state")
        edited = self.project / "docs" / "dev" / "README.md"
        edited.write_text(edited.read_text() + "\nmy edit\n")
        real_git = shutil.which("git")
        self.git_says(body=f'case "$*" in *ls-remote*) ;; *) exec {real_git} "$@" ;; esac\n')
        for step in (["init", "-q", "-b", "main"], ["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "pages"]):
            subprocess.run([real_git, "-C", str(self.project), *step], check=True, capture_output=True)
        self.assertEqual(self.run_check().returncode, 0)
        subprocess.run([real_git, "-C", str(self.project), "add", "-A"], check=True, capture_output=True)
        hook = subprocess.run([sys.executable, "-B", str(ROOT / "scripts" / "learn.py"), "check", "--hook", str(self.project)],
                              capture_output=True, text=True, timeout=60,
                              env={**os.environ, "PATH": f"{self.fake}{os.pathsep}{os.environ['PATH']}", "XDG_STATE_HOME": str(self.state)})
        self.assertNotIn(".delegated-engineering-backup", hook.stdout + hook.stderr)

    def test_settings_without_version_rewrite_the_pages(self):
        self.current_pages()
        text = self.settings().read_text().replace("version: 1.0.0\n", "")
        self.settings().write_text(text)
        self.release("1.1.0")
        run = self.run_check()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(read_settings(self.settings())["version"], "1.1.0")
        template = (self.plugin / "workflows/dev/workflow/README.md").read_text()
        self.assertEqual((self.project / "docs/dev/README.md").read_text(),
                         generate(template, "$inline", None, "1.1.0"))

    def test_fresh_cache_with_invalid_tag_skips_the_notice(self):
        cache = self.state / "delegated-engineering" / "latest-release"
        cache.parent.mkdir(parents=True)
        cache.write_text(f"{time.time()}\ninvalid-tag\n")
        before = cache.read_bytes()
        run = self.run_check()
        self.assertEqual((run.returncode, run.stdout, run.stderr), (0, "", ""))
        self.assertEqual(self.git_calls(), 0)
        self.assertEqual(cache.read_bytes(), before)

    def test_current_settings_write_nothing_and_print_nothing(self):
        self.current_pages()
        before = {p: p.read_bytes() for p in self.project.rglob("*") if p.is_file()}
        run = self.run_check()
        self.assertEqual((run.returncode, run.stdout), (0, ""))
        self.assertEqual(before, {p: p.read_bytes() for p in self.project.rglob("*") if p.is_file()})

    def snapshot(self):
        return {p: p.read_bytes() for p in self.project.rglob("*") if p.is_file()}

    def test_newer_pages_are_left_untouched_and_one_line_is_printed(self):
        self.current_pages()
        self.settings().write_text(self.settings().read_text().replace("version: 1.0.0", "version: 1.1.0"))
        before = self.snapshot()
        run = self.run_check()
        self.assertEqual(run.returncode, 0, run.stderr)
        self.assertEqual(len(run.stdout.splitlines()), 1)
        self.assertEqual(before, self.snapshot())

    def test_a_two_digit_minor_compares_as_a_number(self):
        self.current_pages()
        self.release("0.9.0")
        self.git_says("v0.9.0")
        shutil.rmtree(self.state, True)
        self.settings().write_text(self.settings().read_text().replace("version: 1.0.0", "version: 0.10.0"))
        before = self.snapshot()
        run = self.run_check()
        self.assertEqual(len(run.stdout.splitlines()), 1)
        self.assertEqual(before, self.snapshot())
        self.release("0.10.0")
        self.settings().write_text(self.settings().read_text().replace("version: 0.10.0", "version: 0.9.0"))
        self.run_check()
        self.assertEqual(read_settings(self.settings())["version"], "0.10.0")

    def test_edge_pages_advance_in_order_to_the_release(self):
        self.current_pages()
        self.release("1.0.1-edge.2")
        self.run_check()
        self.assertEqual(read_settings(self.settings())["version"], "1.0.1-edge.2")
        self.release("1.0.1-edge.10")
        self.run_check()
        self.assertEqual(read_settings(self.settings())["version"], "1.0.1-edge.10")
        self.release("1.0.1-edge.9")
        self.run_check()
        self.assertEqual(read_settings(self.settings())["version"], "1.0.1-edge.10")
        self.release("1.0.1")
        self.run_check()
        self.assertEqual(read_settings(self.settings())["version"], "1.0.1")
        self.release("1.0.1-edge.11")
        self.run_check()
        self.assertEqual(read_settings(self.settings())["version"], "1.0.1")

    def test_previous_release_picker_uses_only_lower_stable_tags(self):
        run = subprocess.run(
            [sys.executable, "-B", str(ROOT / "bin/de_versions.py"), "0.7.1-edge.10"],
            input="v0.6.9\nv0.7.0\nv0.7.1-edge.9\nv0.7.1\nv0.8.0\nvjunk\n",
            text=True, capture_output=True, check=True,
        )
        # reader: .github/workflows/release-install.yml
        self.assertEqual(run.stdout.split(), ["v0.7.0"])

    def test_no_pages_writes_nothing(self):
        self.project.mkdir()
        run = self.run_check()
        self.assertEqual((run.returncode, run.stdout), (0, ""))
        self.assertEqual(list(self.project.iterdir()), [])

    def test_plugin_behind_prints_the_notice(self):
        self.git_says("v1.0.0", "v1.2.0", "v1.10.0", "v1.2.0^{}", "junk")
        self.project.mkdir()
        run = self.run_check()
        self.assertIn("Tell the Captain once: delegated-engineering 1.0.0 is behind v1.10.0; to update run curl -fsSL "
                      "https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh | "
                      f"DE_PROJECT={self.project} bash, then start a new session", run.stdout)

    def test_current_plugin_prints_nothing(self):
        self.project.mkdir()
        self.assertEqual(self.run_check().stdout, "")

    def test_git_failing_prints_nothing_and_exits_zero(self):
        self.git_says(body="exit 128\n")
        self.project.mkdir()
        run = self.run_check()
        self.assertEqual((run.returncode, run.stdout), (0, ""))

    def test_git_timing_out_prints_nothing_and_exits_zero(self):
        self.git_says(body="sleep 30\n")
        self.project.mkdir()
        started = time.time()
        run = self.run_check()
        self.assertEqual((run.returncode, run.stdout), (0, ""))
        self.assertLess(time.time() - started, 15)

    def test_second_call_within_a_day_does_not_run_git(self):
        self.git_says("v1.5.0")
        self.project.mkdir()
        first = self.run_check()
        second = self.run_check()
        self.assertEqual(self.git_calls(), 1)
        self.assertEqual(first.stdout, second.stdout)
        self.assertEqual(len(second.stdout.splitlines()), 1)

    def test_a_cache_older_than_a_day_runs_git_again(self):
        self.project.mkdir()
        self.run_check()
        cache = self.state / "delegated-engineering" / "latest-release"
        cache.write_text(f"{time.time() - 90000}\nv1.0.0\n")
        self.run_check()
        self.assertEqual(self.git_calls(), 2)

    def test_pages_write_failure_prints_one_line_and_exits_zero(self):
        self.pages()
        (self.project / "docs" / "dev" / "README.md").write_text("no front matter\n")
        run = self.run_check()
        self.assertEqual(run.returncode, 0)
        self.assertEqual(len(run.stdout.splitlines()), 1)
        self.assertTrue(run.stdout.startswith("workflow pages not rewritten: "))


if __name__ == "__main__":
    unittest.main()

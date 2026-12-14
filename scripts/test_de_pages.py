"""`de pages write` on a temporary project and plugin root."""
import json
import os
import re
import runpy
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKFLOWS = ("plan", "dev", "review", "council", "learn")
EXTENSIONS = {"plan": "[progress, product-map]", "dev": "[progress]"}
SETTINGS = ".delegated-engineering.yaml"
pages = runpy.run_path(str(ROOT / "bin" / "de_pages.py"))


class PagesWrite(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.plugin = Path(scratch.name).resolve() / "plugin"
        self.project = Path(scratch.name).resolve() / "project"
        shutil.copytree(ROOT / "bin", self.plugin / "bin")
        self.release("1.0.0")
        for workflow in WORKFLOWS:
            source = Path("workflows") / workflow / "workflow" / "README.md"
            (self.plugin / source).parent.mkdir(parents=True)
            shutil.copy(ROOT / source, self.plugin / source)
            text = (ROOT / source).read_text(encoding="utf-8")
            if workflow in EXTENSIONS:
                text = text.replace("state: ", f"extensions: {EXTENSIONS[workflow]}\nstate: ", 1)
            self.page(workflow).parent.mkdir(parents=True)
            self.page(workflow).write_text(text, encoding="utf-8")

    def release(self, version):
        manifest = self.plugin / ".claude-plugin" / "plugin.json"
        manifest.parent.mkdir(parents=True, exist_ok=True)
        manifest.write_text(json.dumps({"name": "delegated-engineering", "version": version}))

    def page(self, workflow):
        return self.project / "docs" / workflow / "README.md"

    def front(self, workflow):
        lines = self.page(workflow).read_text(encoding="utf-8").split("\n---\n")[0].split("\n")
        return dict(line.split(": ", 1) for line in lines if ": " in line and not line.startswith(" "))

    def settings(self):
        return pages["read_settings"](self.project / SETTINGS)

    def write(self, *flags):
        return subprocess.run([self.plugin / "bin" / "de", "pages", "write", self.project, *flags],
                              capture_output=True, text=True, check=False)

    def snapshot(self):
        return {str(p.relative_to(self.project)): p.read_bytes() for p in self.project.rglob("*") if p.is_file()}

    def assert_ok(self, run):
        self.assertEqual(run.returncode, 0, run.stderr)

    def test_the_settings_file_is_written_from_the_pages(self):
        self.assert_ok(self.write())
        settings = self.settings()
        self.assertEqual((settings["version"], settings["state"], settings["extensions"]),
                         ("1.0.0", ".spacedock-state", EXTENSIONS))
        dev = self.front("dev")
        self.assertEqual((dev["extensions"], dev["state"], dev["generated-from"]),
                         (EXTENSIONS["dev"], ".spacedock-state", "delegated-engineering@1.0.0"))
        self.assertNotIn("extensions", self.front("review"))

    def test_pages_rewrite_keeps_explicit_cost(self):
        settings = self.project / SETTINGS
        for cost in ("standard", "low"):
            with self.subTest(cost=cost):
                settings.write_text(f"state: .spacedock-state\ncost: {cost}\n")
                self.assert_ok(self.write())
                self.assertEqual(self.settings()["cost"], cost)
                self.assertEqual(self.settings()["version"], "1.0.0")

    def test_invalid_cost_writes_nothing(self):
        for cost in ("high", "0.5", "", "low\ncost: standard"):
            with self.subTest(cost=cost):
                (self.project / SETTINGS).write_text(f"state: $inline\ncost: {cost}\n")
                before = self.snapshot()
                self.assertEqual(self.write().returncode, 2)
                self.assertEqual(self.snapshot(), before)

    def test_a_second_run_changes_nothing(self):
        self.assert_ok(self.write())
        before = self.snapshot()
        self.assert_ok(self.write())
        self.assertEqual(self.snapshot(), before)

    def backups(self):
        return sorted((self.project / ".delegated-engineering-backup").glob("*/*.README.md"))

    def test_a_hand_edited_page_is_overwritten_and_backed_up(self):
        self.assert_ok(self.write())
        written = self.snapshot()
        edited = (self.page("review").read_text() + "\nOurs.\n").encode()
        self.page("review").write_bytes(edited)
        run = self.write()
        self.assert_ok(run)
        self.assertEqual(self.page("review").read_bytes(), written["docs/review/README.md"])
        (saved,) = self.backups()
        self.assertEqual(saved.read_bytes(), edited)
        self.assertRegex(saved.parent.name, r"^\d{8}T\d{6}Z$")
        self.assertIn(str(saved.relative_to(self.project)), run.stdout)
        self.assertIn("docs/review/README.md", run.stdout)
        reported = re.search(r"line (\d+)", run.stdout)
        self.assertIsNotNone(reported)
        self.assertIn("`Ours.`", run.stdout)
        self.assertEqual(self.write("--force").returncode, 0)

    def git(self, *args):
        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com",
               "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"}
        return subprocess.run(["git", *args], cwd=self.project, env=env, capture_output=True, text=True, check=True).stdout

    def test_a_backup_stays_out_of_git_and_the_pages_show_as_modified(self):
        self.assert_ok(self.write())
        for command in (("init", "-q", "-b", "main"), ("add", "-A"), ("commit", "-qm", "pages")):
            self.git(*command)
        self.page("review").write_text(self.page("review").read_text() + "\nOurs.\n")
        self.git("add", "-A")
        self.git("commit", "-qm", "edit")
        self.release("1.1.0")
        run = self.write()
        self.assert_ok(run)
        self.assertEqual(len(self.backups()), 1)
        self.assertEqual((self.project / ".delegated-engineering-backup" / ".gitignore").read_text(), "*\n")
        status = self.git("status", "--porcelain").splitlines()
        self.assertEqual([line for line in status if ".delegated-engineering-backup" in line], [])
        self.assertIn(f" M {self.page('review').relative_to(self.project)}", status)
        self.git("add", "-A")
        self.assertEqual(self.git("ls-files", ".delegated-engineering-backup"), "")

    def test_a_run_that_wrote_pages_ends_with_the_commit_line_and_a_current_run_does_not(self):
        line = "commit the workflow pages and .delegated-engineering.yaml on their own, before other work"
        # reader: bin/de_pages.py
        self.assertEqual(self.write().stdout.splitlines()[-1], line)
        self.assertNotIn(line, self.write().stdout)

    def test_a_backup_folder_linked_out_of_the_project_is_not_followed(self):
        self.assert_ok(self.write())
        outside = self.project.parent / "outside"
        outside.mkdir()
        (self.project / ".delegated-engineering-backup").symlink_to(outside)
        self.page("review").write_text(self.page("review").read_text() + "\nOurs.\n")
        before = self.snapshot()
        run = self.write()
        self.assertEqual(run.returncode, 2, run.stdout)
        self.assertEqual(list(outside.iterdir()), [])
        self.assertEqual(self.snapshot(), before)

    def test_a_gitignore_linked_out_of_the_project_is_not_followed(self):
        self.assert_ok(self.write())
        outside = self.project.parent / "outside.txt"
        outside.write_text("keep")
        (self.project / ".delegated-engineering-backup").mkdir()
        (self.project / ".delegated-engineering-backup" / ".gitignore").symlink_to(outside)
        self.page("review").write_text(self.page("review").read_text() + "\nOurs.\n")
        before = self.snapshot()
        run = self.write()
        self.assertEqual(run.returncode, 2, run.stdout)
        self.assertEqual(outside.read_text(), "keep")
        self.assertEqual(self.snapshot(), before)

    def test_a_gitignore_linked_to_the_projects_own_gitignore_is_not_followed(self):
        self.assert_ok(self.write())
        (self.project / ".gitignore").write_text("node_modules\n")
        (self.project / ".delegated-engineering-backup").mkdir()
        (self.project / ".delegated-engineering-backup" / ".gitignore").symlink_to("../.gitignore")
        self.page("review").write_text(self.page("review").read_text() + "\nOurs.\n")
        before = self.snapshot()
        run = self.write()
        self.assertEqual(run.returncode, 2, run.stdout)
        self.assertEqual((self.project / ".gitignore").read_text(), "node_modules\n")
        self.assertEqual(self.snapshot(), before)

    def test_a_backup_folder_linked_to_the_project_root_is_not_followed(self):
        self.assert_ok(self.write())
        (self.project / ".gitignore").write_text("node_modules\n")
        (self.project / ".delegated-engineering-backup").symlink_to(".")
        self.page("review").write_text(self.page("review").read_text() + "\nOurs.\n")
        before = self.snapshot()
        run = self.write()
        self.assertEqual(run.returncode, 2, run.stdout)
        self.assertEqual((self.project / ".gitignore").read_text(), "node_modules\n")
        self.assertEqual(self.snapshot(), before)

    def test_an_older_releases_page_is_overwritten_and_backed_up(self):
        old = self.page("dev").read_bytes().replace(b"migrations-path: none", b"migrations-path: db/migrations")
        self.page("dev").write_bytes(old)
        run = self.write()
        self.assert_ok(run)
        self.assertEqual(self.front("dev")["migrations-path"], "none")
        (saved,) = self.backups()
        self.assertEqual(saved.read_bytes(), old)
        self.assertIn("migrations-path:", run.stdout)
        self.assertIn("db/migrations", run.stdout)

    def test_an_unchanged_page_makes_no_backup_and_a_second_run_changes_nothing(self):
        self.assert_ok(self.write())
        before = self.snapshot()
        run = self.write()
        self.assert_ok(run)
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(self.backups(), [])

    def test_a_new_release_replaces_the_page_whole_and_keeps_the_settings(self):
        self.assert_ok(self.write())
        template = self.plugin / "workflows" / "plan" / "workflow" / "README.md"
        front = template.read_text().split("\n---\n")[0]
        template.write_text(front + "\n---\n\nA new page.\n")
        self.release("1.1.0")
        self.assert_ok(self.write())
        expected = pages["generate"](template.read_text(), ".spacedock-state", EXTENSIONS["plan"], "1.1.0")
        self.assertEqual(self.page("plan").read_text(), expected)
        self.assertEqual(self.settings()["version"], "1.1.0")

    def test_an_edited_setting_is_filled_into_the_pages(self):
        self.assert_ok(self.write())
        settings = self.project / SETTINGS
        settings.write_text(settings.read_text().replace(".spacedock-state", "$inline")
                            .replace("dev: [progress]", "dev: [roborev]"))
        self.assert_ok(self.write())
        dev = self.front("dev")
        self.assertEqual((dev["extensions"], dev["state"]), ("[roborev]", "$inline"))

    def test_what_cannot_be_read_exits_two_and_writes_nothing(self):
        cases = {
            "pages disagree on state": lambda: self.page("learn").write_text(
                self.page("learn").read_text().replace("state: .spacedock-state", "state: $inline")),
            "a page is missing": lambda: self.page("council").unlink(),
            "a block list": lambda: self.page("dev").write_text(
                self.page("dev").read_text().replace("extensions: [progress]", "extensions:\n  - progress")),
            "an unknown setting": lambda: (self.project / SETTINGS).write_text("state: $inline\nlessons: x\n"),
        }
        original = self.snapshot()
        for name, spoil in cases.items():
            with self.subTest(name):
                for path, data in original.items():
                    (self.project / path).write_bytes(data)
                (self.project / SETTINGS).unlink(missing_ok=True)
                spoil()
                before = self.snapshot()
                run = self.write("--force")
                self.assertEqual(run.returncode, 2, run.stdout)
                self.assertEqual(self.snapshot(), before)

    def test_a_link_out_of_the_project_is_not_followed(self):
        self.assert_ok(self.write())
        outside = self.project.parent / "outside"
        for path in (self.page("council"), self.project / SETTINGS):
            with self.subTest(path.name):
                kept = path.read_bytes()
                path.unlink()
                path.symlink_to(outside)
                run = self.write("--force")
                self.assertEqual(run.returncode, 2, run.stdout)
                self.assertFalse(outside.exists())
                path.unlink()
                path.write_bytes(kept)

    @unittest.skipUnless(shutil.which("spacedock"), "spacedock is not installed")
    def test_spacedock_reads_each_generated_page(self):
        self.assert_ok(self.write())
        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.com",
               "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.com"}

        def run(*command):
            return subprocess.run(command, cwd=self.project, env=env, capture_output=True, text=True, check=False)

        for command in (("git", "init", "-q", "-b", "main"), ("git", "add", "-A"), ("git", "commit", "-qm", "pages")):
            self.assertEqual(run(*command).returncode, 0)
        for workflow in WORKFLOWS:
            with self.subTest(workflow):
                made = run("spacedock", "state", "new", "--workflow-dir", f"docs/{workflow}")
                self.assertEqual(made.returncode, 0, made.stderr + made.stdout)
                read = run("spacedock", "status", "--workflow-dir", f"docs/{workflow}")
                self.assertEqual(read.returncode, 0, read.stderr + read.stdout)


if __name__ == "__main__":
    unittest.main()

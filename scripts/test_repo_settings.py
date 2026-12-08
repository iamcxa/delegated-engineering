"""repo_settings.py against a fake gh on PATH."""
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

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "repo_settings.py"
FAKE = """#!/bin/sh
echo "$@" >> "$FAKE_GH_LOG"
if [ -n "$FAKE_GH_GATE" ]; then
    : > "$FAKE_GH_GATE.ready"
    until [ -e "$FAKE_GH_GATE.release" ]; do sleep 0.01; done
fi
[ -n "$FAKE_GH_FAIL" ] && exit 1
printf '%s' "$FAKE_GH_BODY"
"""


class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.repo = self.tmp / "repo"
        self.repo.mkdir()
        subprocess.run(["git", "init", "-q"], cwd=self.repo, check=True)
        subprocess.run(["git", "remote", "add", "origin", "https://github.com/o/r.git"], cwd=self.repo, check=True)
        self.bin = self.tmp / "bin"
        self.bin.mkdir()
        gh = self.bin / "gh"
        gh.write_text(FAKE)
        gh.chmod(gh.stat().st_mode | stat.S_IXUSR)
        self.log = self.tmp / "gh.log"
        self.record = self.repo / "docs" / "dev" / "_settings" / "github.md"

    def run_script(self, *args, value=True, path=None, fail=False, full_name="o/r", gate=None):
        env = dict(os.environ, PATH=path or f"{self.bin}:{os.environ['PATH']}", FAKE_GH_LOG=str(self.log),
                   FAKE_GH_BODY=json.dumps({"full_name": full_name, "delete_branch_on_merge": value}), FAKE_GH_FAIL="1" if fail else "", FAKE_GH_GATE=gate or "")
        done = subprocess.run([sys.executable, str(SCRIPT), *args], cwd=self.repo, env=env, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        return done.stdout

    def test_ok_writes_once_then_nothing(self):
        self.assertEqual(self.run_script().strip(), "delete_branch_on_merge ok")
        first = self.record.read_text()
        os.utime(self.record, ns=(1, 1))
        self.assertEqual(self.run_script().strip(), "delete_branch_on_merge ok")
        self.assertEqual(self.record.stat().st_mtime_ns, 1)
        self.assertEqual(self.record.read_text(), first)

    def test_off_reported_and_decline_not_reported_again(self):
        self.assertIn("delete_branch_on_merge off", self.run_script(value=False))
        self.assertIn("delete_branch_on_merge off", self.run_script(value=False))
        self.run_script("decline", "delete_branch_on_merge", value=False)
        out = self.run_script(value=False)
        self.assertEqual(out.strip(), "delete_branch_on_merge declined")
        self.assertIn("- delete_branch_on_merge", self.record.read_text().split("## Declined")[1])

    def test_changed_told_once_then_recorded(self):
        self.run_script(value=True)
        out = self.run_script(value=False)
        self.assertIn("delete_branch_on_merge changed true -> false", out)
        self.assertNotIn("changed", self.run_script(value=False))
        self.assertIn("delete_branch_on_merge: false", self.record.read_text())

    def test_no_gh_not_checked_and_nothing_written(self):
        tools = self.tmp / "tools"
        tools.mkdir()
        (tools / "git").symlink_to(shutil.which("git"))
        out = self.run_script(path=str(tools))
        self.assertEqual(out.strip(), "delete_branch_on_merge not checked")
        self.assertFalse(self.record.exists())

    def test_failed_call_not_checked_and_keeps_record(self):
        self.run_script(value=True)
        text = self.record.read_text()
        out = self.run_script(fail=True)
        self.assertEqual(out.strip(), "delete_branch_on_merge not checked")
        self.assertEqual(self.record.read_text(), text)

    def test_no_github_remote_not_checked(self):
        subprocess.run(["git", "remote", "set-url", "origin", "/tmp/elsewhere"], cwd=self.repo, check=True)
        self.assertEqual(self.run_script().strip(), "delete_branch_on_merge not checked")
        self.assertFalse(self.log.exists())

    def paused_check(self, value, name):
        gate = str(self.tmp / name)
        env = dict(os.environ, PATH=f"{self.bin}:{os.environ['PATH']}", FAKE_GH_LOG=str(self.log), FAKE_GH_GATE=gate,
                   FAKE_GH_BODY=json.dumps({"full_name": "o/r", "delete_branch_on_merge": value}), FAKE_GH_FAIL="")
        proc = subprocess.Popen([sys.executable, str(SCRIPT)], cwd=self.repo, env=env, text=True,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        for _ in range(500):
            if os.path.exists(gate + ".ready"):
                return proc, Path(gate + ".release")
            time.sleep(0.01)
        proc.kill()
        self.fail("check did not reach gh")

    def test_decline_during_a_running_check_is_kept(self):
        self.run_script(value=False)
        proc, release = self.paused_check(True, "a")
        self.run_script("decline", "delete_branch_on_merge", value=False)
        release.touch()
        proc.communicate(timeout=10)
        self.assertIn("- delete_branch_on_merge\n", self.record.read_text().split("## Declined")[1])
        self.assertEqual(self.run_script(value=False).splitlines()[-1], "delete_branch_on_merge declined")

    def test_two_overlapping_checks_write_and_tell_once(self):
        self.run_script(value=True)
        first, release_a = self.paused_check(False, "a")
        second, release_b = self.paused_check(False, "b")
        release_a.touch()
        out_a, _ = first.communicate(timeout=10)
        self.assertIn("changed true -> false", out_a)
        os.utime(self.record, ns=(1, 1))
        release_b.touch()
        out_b, _ = second.communicate(timeout=10)
        self.assertNotIn("changed", out_b)
        self.assertEqual(self.record.stat().st_mtime_ns, 1)

    def test_lost_output_does_not_record_the_change(self):
        self.run_script(value=True)
        reader, writer = os.pipe()
        os.close(reader)
        env = dict(os.environ, PATH=f"{self.bin}:{os.environ['PATH']}", FAKE_GH_LOG=str(self.log),
                   FAKE_GH_BODY=json.dumps({"full_name": "o/r", "delete_branch_on_merge": False}), FAKE_GH_FAIL="")
        try:
            done = subprocess.run([sys.executable, str(SCRIPT)], cwd=self.repo, env=env, stdout=writer,
                                  stderr=subprocess.PIPE, text=True)
        finally:
            os.close(writer)
        self.assertNotEqual(done.returncode, 0)
        self.assertIn("delete_branch_on_merge: true", self.record.read_text())
        self.assertIn("changed true -> false", self.run_script(value=False))

    def test_number_is_not_ok(self):
        for value in (1, 1.0, "true", None):
            self.assertEqual(self.run_script(value=value).strip(), "delete_branch_on_merge not checked")
        self.assertFalse(self.record.exists())

    def test_answer_for_another_repository_is_not_ok(self):
        self.assertEqual(self.run_script(full_name="x/y").strip(), "delete_branch_on_merge not checked")
        self.assertEqual(self.run_script(full_name="O/R").strip(), "delete_branch_on_merge ok")

    def test_only_exact_github_host_is_looked_up(self):
        for url in ("https://git.enterprise-github.com/o/r.git", "https://github.enterprise.example/o/r.git",
                    "git@github.com.evil.example:o/r.git"):
            subprocess.run(["git", "remote", "set-url", "origin", url], cwd=self.repo, check=True)
            self.assertEqual(self.run_script().strip(), "delete_branch_on_merge not checked", url)
        self.assertFalse(self.log.exists())
        for url in ("git@github.com:o/r.git", "ssh://git@github.com/o/r.git", "https://github.com/o/r"):
            subprocess.run(["git", "remote", "set-url", "origin", url], cwd=self.repo, check=True)
            self.assertEqual(self.run_script().strip(), "delete_branch_on_merge ok", url)

    def test_only_one_read_call_no_writing_command(self):
        self.run_script(value=False)
        self.run_script("decline", "delete_branch_on_merge", value=False)
        self.run_script(value=True)
        for call in self.log.read_text().splitlines():
            self.assertEqual(call, "api repos/o/r")


if __name__ == "__main__":
    unittest.main()

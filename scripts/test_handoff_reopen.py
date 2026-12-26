"""The after-Bash step that reopens a task closed with its handoff still owed, run through its own entry point
against cards that the real `spacedock merge guard` closed."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
SCRIPT = HERE / "handoff_reopen.py"
CARD = "---\ntitle: t\nstatus: learn\nbuilder: build-agent-1\nverdict:\ncompleted:\npr: pr-merge:1\n---\n## Scope\n\nOutcome: x\n"
HANDOFF = "Handoff: outcome -> last-task\n"
CLOSED_LONG_AGO = CARD.replace("status: learn", "status: done").replace("completed:", "completed: 2000-01-01T00:00:00Z")
RAN = "\n## Notes\n\nRan: outcome | stand-in-2 | task/walk/1.md\n"


@unittest.skipUnless(shutil.which("spacedock"), "needs the spacedock command on PATH")
class Fixture(unittest.TestCase):
    SPLIT = False

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.root = self.tmp / "project"
        self.wd = self.root / "docs/dev"
        self.wd.mkdir(parents=True)
        self.page = (ROOT / "workflows/dev/workflow/README.md").read_text()
        self.init(self.root, "main")
        if self.SPLIT:
            (self.wd / "README.md").write_text(self.page)
            (self.root / ".gitignore").write_text(".spacedock-state/\n")
            self.cards = self.wd / ".spacedock-state"
            self.cards.mkdir()
            self.init(self.cards, "spacedock-state/dev")
            self.repo = self.cards
        else:
            (self.wd / "README.md").write_text(self.page.replace("state: .spacedock-state", "state: $inline"))
            self.cards = self.wd
            self.repo = self.root
        self.save(self.root, "seed")

    def git(self, where, *args):
        return subprocess.run(["git", "-C", str(where), *args], check=True, capture_output=True, text=True).stdout

    def init(self, where, branch):
        self.git(where, "init", "-q", "-b", branch)
        for key, value in (("user.name", "t"), ("user.email", "t@t"), ("commit.gpgsign", "false")):
            self.git(where, "config", key, value)

    def save(self, where, subject="save"):
        self.git(where, "add", "-A")
        self.git(where, "commit", "-q", "--allow-empty", "-m", subject)

    def card(self, text, slug="task-a", folder=False):
        path = self.cards / (f"{slug}/index.md" if folder else f"{slug}.md")
        path.parent.mkdir(exist_ok=True)
        path.write_text(text)
        self.save(self.repo)

    def close(self, slug="task-a", verdict="passed"):
        subprocess.run(["spacedock", "merge", "guard", slug, "--verdict", verdict, "--workflow-dir", "docs/dev"],
                       cwd=self.root, check=True, capture_output=True, text=True)

    def hook(self, command="true", script=SCRIPT, cwd=None):
        call = {"tool_name": "Bash", "cwd": str(cwd or self.root), "tool_input": {"command": command}}
        done = subprocess.run([sys.executable, "-B", str(script), ], input=json.dumps(call), capture_output=True, text=True)
        return done.returncode, done.stderr

    def start(self):
        call = {"hook_event_name": "SessionStart", "cwd": str(self.root)}
        done = subprocess.run([sys.executable, "-B", str(SCRIPT), "start"], input=json.dumps(call),
                              capture_output=True, text=True)
        self.assertEqual((done.returncode, done.stdout, done.stderr), (0, "", ""))

    def head(self):
        return self.git(self.repo, "rev-parse", "HEAD").strip()

    def front(self, path):
        block = path.read_text().split("---", 2)[1]
        return dict(line.split(":", 1) for line in block.splitlines() if line and not line[0].isspace() and ":" in line)

    def assert_reopened(self, name="task-a.md"):
        self.assertFalse((self.cards / "_archive" / name).exists())
        front = self.front(self.cards / name)
        self.assertEqual(front["status"].strip(), "learn")
        self.assertEqual((front["verdict"].strip(), front["completed"].strip()), ("", ""))
        self.assertNotIn("archived", front)
        self.assertEqual(self.git(self.repo, "status", "--porcelain", "--", name).strip(), "")


class Reopening(Fixture):
    def test_owed_close_is_reopened_and_closes_once_ran_is_recorded(self):
        self.card(CARD + HANDOFF)
        self.assertEqual(self.hook(), (0, ""))
        self.close()
        checked = subprocess.run([sys.executable, "-B", str(ROOT / "bin/de"), "check", "handoff",
                                  str(self.cards / "_archive/task-a.md")], capture_output=True, text=True).stdout.strip()
        code, err = self.hook()
        self.assertEqual(code, 2)
        self.assertIn(checked, err)
        self.assert_reopened()
        self.assertEqual(self.hook(), (0, ""))
        (self.cards / "task-a.md").write_text((self.cards / "task-a.md").read_text() + RAN)
        self.save(self.repo)
        self.close()
        self.assertEqual(self.hook(), (0, ""))
        self.assertTrue((self.cards / "_archive/task-a.md").is_file())

    def test_a_call_that_closed_nothing_does_not_reread_the_history(self):
        self.hook()
        self.card(CARD + HANDOFF)
        self.hook()
        real, shim, log = shutil.which("git"), self.tmp / "bin", self.tmp / "git.log"
        shim.mkdir()
        (shim / "git").write_text(f'#!/bin/sh\necho "$@" >> {log}\nexec {real} "$@"\n')
        (shim / "git").chmod(0o755)
        with mock.patch.dict(os.environ, {"PATH": f"{shim}:{os.environ['PATH']}"}):
            self.assertEqual(self.hook(), (0, ""))
        self.assertIn("rev-parse", log.read_text())
        self.assertNotIn("rev-list", log.read_text())

    def test_a_second_owed_close_with_no_call_between_is_reopened_again(self):
        self.card(CARD + HANDOFF)
        self.hook()
        self.close()
        self.hook()
        self.close()
        self.assertEqual(self.hook()[0], 2)
        self.assert_reopened()

    def test_closes_that_owe_nothing_are_left_alone(self):
        self.card(CARD, "plain")
        self.card(CARD + HANDOFF + RAN, "answered")
        self.card(CARD + HANDOFF, "rejected")
        self.hook()
        self.close("plain")
        self.close("answered")
        self.close("rejected", "rejected")
        head = self.head()
        self.assertEqual(self.hook(), (0, ""))
        self.assertEqual(self.head(), head)

    def test_the_command_text_is_not_read(self):
        self.card(CARD + HANDOFF)
        self.hook()
        head = self.head()
        quoted = "echo 'spacedock merge guard task-a --verdict passed'"
        self.assertEqual(self.hook(quoted), (0, ""))
        self.assertEqual(self.head(), head)

    def test_a_close_made_by_the_very_first_call_is_reopened(self):
        self.card(CARD + HANDOFF)
        self.start()
        self.close()
        self.assertEqual(self.hook()[0], 2)
        self.assert_reopened()

    def test_cards_closed_before_the_step_was_installed_are_not_reopened(self):
        (self.cards / "_archive").mkdir()
        self.card(CLOSED_LONG_AGO + HANDOFF, "_archive/task-a")
        head = self.head()
        self.assertEqual(self.hook(), (0, ""))
        self.assertEqual(self.head(), head)

    def test_a_card_closed_again_between_two_calls_is_checked_again(self):
        self.card(CARD)
        self.close()
        self.assertEqual(self.hook(), (0, ""))
        self.git(self.repo, "mv", str(self.cards / "_archive/task-a.md"), str(self.cards / "task-a.md"))
        self.card(CARD + HANDOFF)
        self.close()
        self.assertEqual(self.hook()[0], 2)
        self.assert_reopened()

    def test_a_close_committed_by_a_merge_is_checked(self):
        self.card(CARD)
        self.close()
        self.assertEqual(self.hook(), (0, ""))
        archived = self.cards / "_archive/task-a.md"
        closed = archived.read_text()
        self.git(self.repo, "mv", str(archived), str(self.cards / "task-a.md"))
        self.card(CARD + HANDOFF)
        self.git(self.repo, "switch", "-q", "-c", "other")
        (self.repo / "other").write_text("other\n")
        self.save(self.repo)
        self.git(self.repo, "switch", "-q", "main")
        self.git(self.repo, "merge", "-q", "--no-ff", "--no-commit", "other")
        self.git(self.repo, "mv", str(self.cards / "task-a.md"), str(archived))
        archived.write_text(closed + HANDOFF)
        self.save(self.repo)
        self.assertEqual(self.hook()[0], 2)
        self.assert_reopened()

    def test_a_close_from_before_the_session_start_stays_archived_when_its_commit_is_packed(self):
        self.card(CARD + HANDOFF)
        self.close()
        self.git(self.repo, "repack", "-adq")
        self.start()
        head = self.head()
        self.assertEqual(self.hook(), (0, ""))
        self.assertEqual(self.head(), head)
        self.assertTrue((self.cards / "_archive/task-a.md").is_file())

    def test_a_later_session_start_keeps_the_first_baseline(self):
        self.card(CARD + HANDOFF)
        self.start()
        self.close()
        self.start()
        self.assertEqual(self.hook()[0], 2)
        self.assert_reopened()

    def test_switching_back_to_the_packed_baseline_reopens_nothing(self):
        self.card(CARD + HANDOFF)
        self.git(self.repo, "branch", "before-close")
        self.close()
        self.git(self.repo, "repack", "-adq")
        self.start()
        head = self.head()
        self.assertEqual(self.hook(), (0, ""))
        self.git(self.repo, "switch", "-q", "before-close")
        self.assertEqual(self.hook(), (0, ""))
        self.git(self.repo, "switch", "-q", "main")
        self.assertEqual(self.head(), head)
        self.assertEqual(self.hook(), (0, ""))
        self.assertEqual(self.head(), head)
        self.assertTrue((self.cards / "_archive/task-a.md").is_file())

    def test_a_close_in_the_baseline_history_is_not_reopened_on_a_diverged_branch(self):
        self.card(CARD + HANDOFF)
        self.close()
        close = self.head()
        self.git(self.repo, "switch", "-q", "-c", "docs-only")
        (self.repo / "note.txt").write_text("docs update\n")
        self.save(self.repo)
        docs = self.head()
        self.git(self.repo, "switch", "-q", "main")
        archived = self.cards / "_archive/task-a.md"
        self.git(self.repo, "mv", str(archived), str(self.cards / "task-a.md"))
        self.card(CARD + HANDOFF)
        self.git(self.repo, "merge-base", "--is-ancestor", close, self.head())
        self.start()
        self.assertEqual(self.hook(), (0, ""))
        self.git(self.repo, "switch", "-q", "docs-only")
        self.assertEqual(self.head(), docs)
        self.assertEqual(self.hook(), (0, ""))
        self.assertEqual(self.head(), docs)
        self.assertTrue(archived.is_file())

    def test_a_card_closed_before_the_first_run_and_pulled_later_is_not_reopened(self):
        self.hook()
        (self.cards / "_archive").mkdir()
        self.card(CLOSED_LONG_AGO + HANDOFF, "_archive/task-a")
        head = self.head()
        self.assertEqual(self.hook(), (0, ""))
        self.assertEqual(self.head(), head)

    def test_an_unreadable_baseline_is_replaced_without_reopening_old_cards(self):
        (self.cards / "_archive").mkdir()
        self.card(CLOSED_LONG_AGO + HANDOFF, "_archive/task-a")
        self.hook()
        marker, = (self.root / ".git").glob("de-handoff-[0-9a-f]*.json")
        marker.write_text("{")
        head = self.head()
        self.assertEqual(self.hook()[0], 2)
        self.assertEqual(self.head(), head)
        self.assertEqual(self.hook(), (0, ""))

    def test_folder_card_and_sidecar_come_back_without_sweeping_other_staged_work(self):
        self.card(CARD + HANDOFF, folder=True)
        self.card(CARD + HANDOFF, "task-b")
        (self.cards / "task-b").mkdir()
        (self.cards / "task-b/note.md").write_text("n\n")
        self.save(self.repo)
        self.hook()
        self.close("task-a")
        self.close("task-b")
        (self.root / "other.txt").write_text("x\n")
        self.git(self.root, "add", "other.txt")
        self.assertEqual(self.hook()[0], 2)
        self.assert_reopened("task-a/index.md")
        self.assert_reopened("task-b.md")
        self.assertTrue((self.cards / "task-b/note.md").is_file())
        self.assertEqual(self.git(self.root, "diff", "--cached", "--name-only").split(), ["other.txt"])

    def test_a_card_that_cannot_be_read_is_reported_on_every_call_and_not_moved(self):
        self.card(CARD)
        self.hook()
        self.close()
        archived = self.cards / "_archive/task-a.md"
        archived.write_bytes(archived.read_bytes() + b"\xff\n")
        self.save(self.repo)
        head = self.head()
        for _ in range(2):
            code, err = self.hook()
            self.assertEqual(code, 2)
            self.assertIn("docs/dev/task-a", err)
        self.assertEqual(self.head(), head)
        self.assertTrue(archived.is_file())

    def test_an_uncommitted_edit_does_not_stand_for_the_committed_card(self):
        self.card(CARD + HANDOFF)
        self.hook()
        self.close()
        archived = self.cards / "_archive/task-a.md"
        original = archived.read_bytes()
        archived.write_bytes(original + RAN.encode())
        head = self.head()
        for _ in range(2):
            self.assertEqual(self.hook()[0], 2)
        self.assertEqual(self.head(), head)
        self.assertEqual(archived.read_bytes(), original + RAN.encode())
        archived.write_bytes(original)
        self.assertEqual(self.hook()[0], 2)
        self.assert_reopened()

    def test_malformed_frontmatter_is_reported_and_never_passes(self):
        self.card(CARD)
        self.hook()
        self.close()
        archived = self.cards / "_archive/task-a.md"
        archived.write_text(archived.read_text().replace("title: t", "title: [unclosed"))
        self.save(self.repo)
        head = self.head()
        for _ in range(2):
            code, err = self.hook()
            self.assertEqual(code, 2)
            self.assertIn("docs/dev/task-a", err)
        self.assertEqual(self.head(), head)

    def test_closing_fields_in_another_form_are_reported_and_nothing_changes(self):
        forms = {"spaced-status": ("status: done", "status : done"), "quoted-status": ("status: done", 'status: "done"'),
                 "second-status": ("status: done", "status: done\nstatus : done"),
                 "spaced-verdict": ("verdict: PASSED", "verdict : PASSED")}
        for slug in forms:
            self.card(CARD + HANDOFF, slug)
        self.hook()
        for slug, (written, other) in forms.items():
            self.close(slug)
            archived = self.cards / f"_archive/{slug}.md"
            self.assertIn(written, archived.read_text())
            archived.write_text(archived.read_text().replace(written, other))
        self.save(self.repo)
        head = self.head()
        for _ in range(2):
            code, err = self.hook()
            self.assertEqual(code, 2)
            for slug in forms:
                self.assertIn(f"docs/dev/{slug}", err)
        self.assertEqual(self.head(), head)
        self.assertEqual(self.git(self.repo, "status", "--porcelain").strip(), "")
        for slug in forms:
            self.assertFalse((self.cards / f"{slug}.md").exists())

    def test_a_repeated_status_key_is_reported_and_nothing_moves(self):
        self.card(CARD)
        self.hook()
        self.close()
        archived = self.cards / "_archive/task-a.md"
        archived.write_text(archived.read_text().replace("status: done", "status : done\nstatus: done"))
        self.save(self.repo)
        head = self.head()
        code, err = self.hook()
        self.assertEqual(code, 2)
        self.assertIn("docs/dev/task-a", err)
        self.assertTrue(archived.exists())
        self.assertEqual(self.head(), head)

    def test_a_repeated_key_below_the_top_level_is_reported_and_nothing_moves(self):
        self.card(CARD)
        self.hook()
        self.close()
        archived = self.cards / "_archive/task-a.md"
        archived.write_text(archived.read_text().replace("status: done", "status: done\ngates:\n  version: 1\n  version: 2"))
        self.save(self.repo)
        head = self.head()
        code, err = self.hook()
        self.assertEqual(code, 2)
        self.assertIn("docs/dev/task-a", err)
        self.assertIn("gates.version", err)
        self.assertTrue(archived.exists())
        self.assertEqual(self.head(), head)

    def plugin_copy(self):
        plugin = self.tmp / "plugin"
        (plugin / "scripts").mkdir(parents=True)
        (plugin / "bin").mkdir()
        for name in ("handoff_reopen.py", "learn.py", "state_root.py"):
            shutil.copy(HERE / name, plugin / "scripts" / name)
        shutil.copy(ROOT / "bin/de_spacedock.py", plugin / "bin")
        return plugin

    def test_a_host_without_a_yaml_parser_reports_and_never_passes(self):
        plugin = self.plugin_copy()
        (plugin / "scripts/yaml.py").write_text("raise ImportError('absent')\n")
        script = plugin / "scripts/handoff_reopen.py"
        self.card(CARD + HANDOFF)
        self.assertEqual(self.hook(script=script), (0, ""))
        self.close()
        head = self.head()
        self.assertEqual(self.hook(script=script)[0], 2)
        self.assertEqual(self.head(), head)

    def test_a_check_that_fails_is_reported_and_the_card_is_not_moved(self):
        plugin = self.plugin_copy()
        script = plugin / "scripts/handoff_reopen.py"
        self.card(CARD + HANDOFF)
        self.assertEqual(self.hook(script=script), (0, ""))
        self.close()
        head = self.head()
        for fake in ("raise SystemExit(2)", "print('ok'); raise SystemExit(1)", "print('unexpected')",
                     "raise RuntimeError('crash')"):
            with self.subTest(fake=fake):
                (plugin / "bin/de").write_text(fake + "\n")
                self.assertEqual(self.hook(script=script)[0], 2)
                self.assertEqual(self.head(), head)
        (plugin / "bin/de").write_text("print('ok')\n")
        self.assertEqual(self.hook(script=script), (0, ""))

    def test_a_commit_that_fails_leaves_the_card_closed_and_is_retried(self):
        self.card(CARD + HANDOFF)
        self.hook()
        self.close()
        refuse = self.repo / ".git/hooks/pre-commit"
        refuse.write_text("#!/bin/sh\nexit 1\n")
        refuse.chmod(0o755)
        before = (self.cards / "_archive/task-a.md").read_text()
        self.assertEqual(self.hook()[0], 2)
        self.assertEqual((self.cards / "_archive/task-a.md").read_text(), before)
        self.assertEqual(self.git(self.repo, "status", "--porcelain").strip(), "")
        refuse.unlink()
        self.assertEqual(self.hook()[0], 2)
        self.assert_reopened()

    def test_a_workflow_without_a_learn_stage_is_not_touched(self):
        page = (self.wd / "README.md").read_text().replace("- name: learn", "- name: reflect")
        (self.wd / "README.md").write_text(page)
        self.card(CARD + HANDOFF)
        self.hook()
        self.close()
        head = self.head()
        self.assertEqual(self.hook(), (0, ""))
        self.assertEqual(self.head(), head)

    def test_hook_entry_runs_the_step_after_bash(self):
        hooks = json.loads((ROOT / "hooks/hooks.json").read_text())["hooks"]
        commands = [hook["command"] for entry in hooks["PostToolUse"] if entry["matcher"] == "Bash"
                    for hook in entry["hooks"]]
        starts = [hook["command"] for entry in hooks["SessionStart"] if "matcher" not in entry
                  for hook in entry["hooks"]]
        self.card(CARD + HANDOFF)
        call = json.dumps({"tool_name": "Bash", "cwd": str(self.root), "tool_input": {"command": "true"}})

        def run(candidates=commands):
            command, = [c for c in candidates if "handoff_reopen.py" in c]
            return subprocess.run(["bash", "-c", command], input=call, capture_output=True, text=True,
                                  env={**os.environ, "CLAUDE_PLUGIN_ROOT": str(ROOT)}).returncode

        self.assertEqual(run(starts), 0)
        self.close()
        self.assertEqual(run(), 2)
        self.assert_reopened()


class SplitState(Fixture):
    SPLIT = True

    def test_a_push_that_fails_is_tried_again_on_each_call_until_it_lands(self):
        remote = self.tmp / "remote.git"
        subprocess.run(["git", "init", "-q", "--bare", str(remote)], check=True)
        self.git(self.cards, "remote", "add", "origin", str(remote))
        self.card(CARD + HANDOFF)
        self.git(self.cards, "push", "-q", "-u", "origin", "HEAD")
        self.hook()
        self.close()
        away = self.tmp / "away.git"
        remote.rename(away)
        for _ in range(2):
            self.assertEqual(self.hook()[0], 2)
        self.assert_reopened()
        away.rename(remote)
        self.assertEqual(self.hook(), (0, ""))
        self.assertEqual(self.git(remote, "rev-parse", "spacedock-state/dev").strip(), self.head())

    def test_the_reopen_is_committed_in_the_state_checkout_and_pushed_from_a_worktree_call(self):
        remote = self.tmp / "remote.git"
        subprocess.run(["git", "init", "-q", "--bare", str(remote)], check=True)
        self.git(self.cards, "remote", "add", "origin", str(remote))
        self.card(CARD + HANDOFF)
        self.git(self.cards, "push", "-q", "-u", "origin", "HEAD")
        worker = self.tmp / "worker"
        self.git(self.root, "worktree", "add", "-q", str(worker))
        self.assertEqual(self.hook(cwd=worker), (0, ""))
        self.close()
        self.assertEqual(self.hook(cwd=worker)[0], 2)
        self.assert_reopened()
        self.assertEqual(self.git(remote, "rev-parse", "spacedock-state/dev").strip(), self.head())

    def test_a_pending_push_is_kept_while_origin_is_absent_and_lands_when_it_returns(self):
        remote = self.tmp / "remote.git"
        subprocess.run(["git", "init", "-q", "--bare", str(remote)], check=True)
        self.git(self.cards, "remote", "add", "origin", str(remote))
        self.card(CARD + HANDOFF)
        self.git(self.cards, "push", "-q", "-u", "origin", "HEAD")
        self.hook()
        self.close()
        self.git(self.cards, "remote", "remove", "origin")
        self.assertEqual(self.hook()[0], 2)
        self.assertEqual(self.hook()[0], 2)
        self.assert_reopened()
        self.git(self.cards, "remote", "add", "origin", str(remote))
        self.assertEqual(self.hook(), (0, ""))
        self.assertEqual(self.git(remote, "rev-parse", "spacedock-state/dev").strip(), self.head())


if __name__ == "__main__":
    unittest.main()

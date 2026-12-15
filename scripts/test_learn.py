"""The learning measure, run against a throwaway repository: what closes a task, what the numbers read, what is reported."""
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LEARN = ROOT / "scripts" / "learn.py"
CARD = "---\ntitle: Add item\nstatus: review\nestimate: 40\npr:\ngates:\n    records:\n        - id: gate:add-item:scope\n          attempts:\n            - id: gate-attempt:add-item-scope-1\n---\n\n## Scope\n"
REVIEW = "---\ntitle: r\nstatus: closed\ntask: add-item\n---\n\n## Findings\n\nF1 | reviewer | bug | a.py:3 | x = 1 | fix\nF2 | bot | unclear | none | hm | declined: preference\n"
ROW = "## docs/dev/{slug} 2026-12-06T10:00+08:00 minutes={m} returns=0 gate_attempts=1 findings=0 fixed=0 declined=0 pr=none merge=unknown\n\nHurt: nothing\nSkipped: nothing\n\n"


class Fixture(unittest.TestCase):
    NEEDS_SPACEDOCK = True

    def setUp(self):
        if self.NEEDS_SPACEDOCK and not shutil.which("spacedock"):
            self.skipTest("needs the spacedock command on PATH")
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.root = Path(self.tmp).resolve()
        (self.root.parent / (self.root.name + "-state") / "delegated-engineering").mkdir(parents=True)
        (self.root.parent / (self.root.name + "-state") / "delegated-engineering" / "latest-release").write_text(f"{time.time()}\n\n")
        patched = mock.patch.dict(os.environ, {"XDG_STATE_HOME": str(self.root.parent / (self.root.name + "-state"))})
        patched.start()
        self.addCleanup(patched.stop)
        self.addCleanup(shutil.rmtree, self.root.parent / (self.root.name + "-state"), True)
        for name in ("dev", "review", "plan"):
            page = (ROOT / "workflows" / name / "workflow" / "README.md").read_text()
            (self.root / "docs" / name).mkdir(parents=True)
            (self.root / "docs" / name / "README.md").write_text(page.replace("state: .spacedock-state", "state: $inline"))
        shutil.copy(ROOT / "workflows" / "learn" / "LEARNING.template.md", self.root / "LEARNING.md")
        (self.root / "docs/dev/add-item.md").write_text(CARD)
        (self.root / "docs/review/pr-1.md").write_text(REVIEW)
        self.git("init", "-q", "-b", "main", ".")
        self.git("add", "-A")
        self.commit("seed", "2026-12-06T09:00:00+08:00")

    def git(self, *args, env=None):
        base = ["git", "-C", str(self.root), "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]
        return subprocess.run([*base, *args], capture_output=True, text=True, env={**os.environ, **(env or {})}, check=True)

    def commit(self, subject, when=None, card=None, where=None):
        where = Path(where or self.root)
        if card:
            with (where / card).open("a") as handle:
                handle.write(f"<!-- {subject} -->\n")
            subprocess.run(["git", "-C", str(where), "add", card], check=True)
        dates = {"GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when} if when else {}
        self.git("-C", str(where), "commit", "-q", "--allow-empty", "-m", subject, env=dates)

    def step(self, subject, when, card="docs/dev/add-item.md"):
        self.commit(subject, when, card)

    def learn(self, *args, stdin=None, cwd=None, env=None):
        done = subprocess.run([sys.executable, "-B", str(LEARN), *args], cwd=cwd or self.root, input=stdin,
                              capture_output=True, text=True, env={**os.environ, **(env or {})})
        return done.returncode, done.stdout + done.stderr

    def guard(self, command=None, **call):
        call = call or {"tool_name": "Bash", "tool_input": {"command": command}}
        return self.learn("guard", stdin=json.dumps({**call, "cwd": str(self.root)}))[0]

    def after(self, command="true", cwd=None, env=None):
        return self.learn("guard", "--after", stdin=json.dumps(
            {"cwd": str(cwd or self.root), "tool_name": "Bash", "tool_input": {"command": command}}), env=env)

    def built(self):
        self.step("dispatch: add-item entering build", "2026-12-06T10:00:00+08:00")
        self.step("dispatch: add-item-two entering build", "2026-12-06T10:05:00+08:00")
        self.step("advance: add-item entering build", "2026-12-06T10:40:00+08:00")

    def learned(self):
        self.step("dispatch: add-item entering learn", "2026-12-06T11:15:00+08:00")

    def book(self, text, save=True):
        with (self.root / "LEARNING.md").open("a") as handle:
            handle.write(text)
        if save:
            self.save()

    def save(self):
        self.commit("learn: entry", card="LEARNING.md")


class Closing(Fixture):
    def close(self, slug="add-item", commit=True):
        path = f"docs/dev/{slug}.md"
        (self.root / path).write_text(CARD.replace("status: review", "status: done"))
        if commit:
            self.commit("close", card=path)

    def test_close_is_reported_after_state_change_until_reopened_or_learned(self):
        self.assertEqual(self.after()[0], 0)
        self.assertEqual(self.after("echo 'spacedock merge guard add-item'")[0], 0)
        card = self.root / "docs/dev/add-item.md"
        card.write_text(CARD.replace("status: review", "status: done"))
        self.commit("close", card="docs/dev/add-item.md")
        for _ in range(2):
            code, out = self.after()
            self.assertEqual(code, 2, out)
            self.assertIn("reopen it", out)
        card.write_text(CARD)
        self.commit("reopen", card="docs/dev/add-item.md")
        self.assertEqual(self.after()[0], 0)
        card.write_text(CARD.replace("status: review", "status: done"))
        self.commit("close again", card="docs/dev/add-item.md")
        self.assertEqual(self.after()[0], 2)
        self.book(ROW.format(slug="add-item", m=10))
        self.assertEqual(self.after()[0], 0)

    def test_shell_variable_and_heredoc_close_are_reported(self):
        self.assertEqual(self.after()[0], 0)
        for style in ("variable", "heredoc"):
            slug = "sample-" + style
            card = self.root / "docs/dev" / (slug + ".md")
            card.write_text(CARD)
            self.git("add", str(card))
            self.git("commit", "-q", "-m", "open")
            self.assertEqual(self.after()[0], 0)
            change = "sed 's/status: review/status: done/' \"$card\" > \"$card.tmp\"; mv \"$card.tmp\" \"$card\"; git add \"$card\"; git -c user.name=t -c user.email=t@t commit -q -m close"
            command = f"card=docs/dev/{slug}.md; " + (change if style == "variable" else "bash <<'END'\nexport card\n" + change + "\nEND")
            if style == "heredoc":
                command = "export " + command
            done = subprocess.run(["bash", "-c", command], cwd=self.root, capture_output=True, text=True)
            self.assertEqual(done.returncode, 0, done.stderr)
            code, out = self.after(command)
            self.assertEqual(code, 2, out)
            self.assertIn(slug, out)
            self.book(ROW.format(slug=slug, m=10))
            self.assertEqual(self.after()[0], 0)

    def test_pre_guard_does_not_read_bash(self):
        self.assertEqual(self.guard("spacedock merge guard add-item --verdict passed"), 0)

    def test_fetched_remote_is_proof_and_failed_fetch_does_not_judge(self):
        remote = Path(self.tmp).parent / (Path(self.tmp).name + "-remote.git")
        self.addCleanup(shutil.rmtree, remote, True)
        subprocess.run(["git", "clone", "-q", "--bare", str(self.root), str(remote)], check=True)
        self.git("remote", "add", "origin", str(remote))
        self.git("switch", "-q", "-c", "publish-entry")
        self.book(ROW.format(slug="add-item", m=10))
        self.git("push", "-q", "origin", "HEAD:main")
        self.git("switch", "-q", "main")
        self.git("update-ref", "refs/remotes/origin/main", "HEAD")
        self.git("config", "--unset-all", "remote.origin.fetch")
        self.assertEqual(self.after(), (0, ""))
        self.close()
        self.assertEqual(self.after(), (0, ""))
        self.assertEqual(self.learn("check", "."), (0, ""))
        self.git("remote", "set-url", "origin", str(remote) + "-absent")
        self.close("another-item")
        for code, out in (self.learn("check", "."), self.after()):
            self.assertNotEqual(code, 0)
            self.assertIn("fetch failed; trunk proof unavailable", out)
            self.assertNotIn("no readable entry", out)
        self.git("remote", "set-url", "origin", str(remote))
        code, out = self.after()
        self.assertEqual(code, 2)
        self.assertIn("docs/dev/another-item: no readable entry", out)
        self.assertNotIn("docs/dev/add-item:", out)

    def test_a_card_closed_during_fetch_waits_for_fresh_proof(self):
        remote = self.root / "remote.git"
        self.git("clone", "-q", "--bare", str(self.root), str(remote))
        self.git("remote", "add", "origin", str(remote))
        self.git("switch", "-q", "-c", "publish-entry")
        self.book(ROW.format(slug="another-item", m=10))
        self.git("switch", "-q", "main")
        self.assertEqual(self.after(), (0, ""))
        self.close()
        fake_bin = self.root / "bin"
        fake_bin.mkdir()
        fake_git = fake_bin / "git"
        another = self.root / "docs/dev/another-item.md"
        fake_git.write_text(f"""#!{sys.executable}
import os
from pathlib import Path
import subprocess
import sys
git = {shutil.which("git")!r}
if "fetch" not in sys.argv:
    os.execv(git, sys.argv)
subprocess.run([git, *sys.argv[1:]], check=True)
subprocess.run([git, "push", "-q", {str(remote)!r}, "publish-entry:main"], check=True)
Path({str(another)!r}).write_text({CARD.replace("status: review", "status: done")!r})
subprocess.run([git, "add", {str(another)!r}], check=True)
subprocess.run([git, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false",
                "commit", "-qm", "close another"], check=True)
""")
        fake_git.chmod(0o755)
        code, out = self.after(env={"PATH": f"{fake_bin}:{os.environ['PATH']}"})
        self.assertEqual(code, 2, out)
        self.assertIn("docs/dev/add-item: no readable entry", out)
        self.assertNotIn("docs/dev/another-item:", out)
        marker, = (self.root / ".git").glob("de-learn-after-*.json")
        self.assertEqual(json.loads(marker.read_text())["pending"], ["add-item", "another-item"])
        code, out = self.after()
        self.assertEqual(code, 2, out)
        self.assertIn("docs/dev/add-item: no readable entry", out)
        self.assertNotIn("docs/dev/another-item:", out)
        self.assertEqual(json.loads(marker.read_text())["pending"], ["add-item"])

    def test_fetch_reads_proof_without_updating_a_locked_tracking_ref(self):
        remote = self.root / "remote.git"
        self.git("clone", "-q", "--bare", str(self.root), str(remote))
        self.git("remote", "add", "origin", str(remote))
        self.assertEqual(self.after(), (0, ""))
        self.close()
        self.git("switch", "-q", "-c", "publish-entry")
        self.book(ROW.format(slug="add-item", m=10))
        self.git("push", "-q", str(remote), "HEAD:main")
        self.git("switch", "-q", "main")
        old = self.git("rev-parse", "HEAD").stdout.strip()
        self.git("update-ref", "refs/remotes/origin/main", old)
        lock = self.root / ".git/refs/remotes/origin/main.lock"
        lock.touch()
        self.assertEqual(self.after(), (0, ""))
        self.assertEqual(self.git("rev-parse", "refs/remotes/origin/main").stdout.strip(), old)
        self.assertTrue(lock.exists())

    def test_ssh_fetch_disables_askpass_and_terminates_transport_on_timeout(self):
        self.assertEqual(self.after(), (0, ""))
        self.close()
        self.git("remote", "add", "origin", "ssh://fixture.invalid/repo")
        transport = self.root / "transport"
        receipt = self.root / "prompt-settings"
        survived = self.root / "transport-survived"
        transport.write_text(f"""#!{sys.executable}
import json
import os
from pathlib import Path
import time
names = ["GIT_ASKPASS", "SSH_ASKPASS", "SSH_ASKPASS_REQUIRE", "GIT_TERMINAL_PROMPT"]
Path({str(receipt)!r}).write_text(json.dumps([os.getenv(name) for name in names]))
time.sleep(4.5)
Path({str(survived)!r}).touch()
""")
        transport.chmod(0o755)
        code, out = self.after(env={"GIT_SSH_COMMAND": str(transport), "GIT_SSH_VARIANT": "ssh",
                                    "GIT_ASKPASS": "inherited-git-askpass", "SSH_ASKPASS": "inherited-ssh-askpass",
                                    "SSH_ASKPASS_REQUIRE": "force", "GIT_TERMINAL_PROMPT": "1"})
        self.assertEqual(code, 2, out)
        self.assertIn("timed out after 3s", out)
        time.sleep(2)
        self.assertFalse(survived.exists(), "the transport outlived the timed-out Git process")
        self.assertEqual(json.loads(receipt.read_text()), ["", "", "never", "0"])

    def test_wrong_shape_marker_recovers_and_reports_committed_close(self):
        self.assertEqual(self.after(), (0, ""))
        marker, = (self.root / ".git").glob("de-learn-after-*.json")
        saved = json.loads(marker.read_text())
        self.close()
        current = self.git("rev-parse", "HEAD").stdout.strip()
        marker.write_text(json.dumps({**saved, "head": current, "pending": 5}))
        for _ in range(2):
            code, out = self.after()
            self.assertEqual(code, 2, out)
            self.assertIn("docs/dev/add-item: no readable entry", out)
        self.assertEqual(json.loads(marker.read_text())["pending"], ["add-item"])

    def test_after_error_with_git_missing_is_logged_for_session_start(self):
        empty = self.root / "empty-bin"
        empty.mkdir()
        worker = self.root / "worker"
        self.git("worktree", "add", "-q", "--detach", str(worker))
        code, out = self.after(cwd=worker, env={"PATH": str(empty)})
        self.assertEqual(code, 0, out)
        self.assertIn("FileNotFoundError", (self.root / ".git/de-learn-errors.log").read_text())
        code, out = self.learn("check", "--hook")
        self.assertEqual(code, 0, out)
        self.assertIn("the closing guard failed 1 time(s)", out)
        self.assertIn("guard --after: FileNotFoundError", out)

    def test_a_stalled_fetch_times_out_without_holding_the_state_lock(self):
        self.assertEqual(self.after(), (0, ""))
        lock, = (self.root / ".git").glob("de-learn-after-*.lock")
        self.close()
        self.git("remote", "add", "origin", "./not-used")
        fake_bin = self.root / "bin"
        fake_bin.mkdir()
        receipt = fake_bin / "fetch-receipt"
        fake_git = fake_bin / "git"
        fake_git.write_text(f"""#!{sys.executable}
import fcntl
import os
from pathlib import Path
import sys
import time
if "fetch" not in sys.argv:
    os.execv({shutil.which("git")!r}, sys.argv)
with open({str(lock)!r}, "a") as handle:
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        state = "unlocked"
        fcntl.flock(handle, fcntl.LOCK_UN)
    except BlockingIOError:
        state = "locked"
Path({str(receipt)!r}).write_text(state + " " + os.getenv("GIT_TERMINAL_PROMPT", "unset"))
time.sleep(8)
""")
        fake_git.chmod(0o755)
        start = time.monotonic()
        code, out = self.after(env={"PATH": f"{fake_bin}:{os.environ['PATH']}", "GIT_TERMINAL_PROMPT": "1"})
        elapsed = time.monotonic() - start
        self.assertEqual(receipt.read_text(), "unlocked 0")
        self.assertLess(elapsed, 7, f"stalled fetch took {elapsed:.2f}s")
        self.assertEqual(code, 2, out)
        self.assertIn("fetch failed; trunk proof unavailable", out)
        self.assertNotIn("no readable entry", out)
        marker, = (self.root / ".git").glob("de-learn-after-*.json")
        self.assertEqual(json.loads(marker.read_text())["pending"], ["add-item"])

    def test_an_edit_that_sets_the_last_stage_is_refused(self):
        card = str(self.root / "docs/dev/add-item.md")
        self.assertEqual(self.guard(tool_name="Edit", tool_input={"file_path": card, "new_string": "status: done"}), 2)
        self.assertEqual(self.guard(tool_name="Edit", tool_input={"file_path": card, "new_string": "status: learn"}), 0)
        self.assertEqual(self.guard(tool_name="Write", tool_input={"file_path": str(self.root / "notes.md"), "content": "status: done"}), 0)

    def test_bad_wrong_workflow_and_uncommitted_entries_do_not_count(self):
        self.assertEqual(self.after(), (0, ""))
        self.close()
        self.book("## docs/dev/add-item x\n")
        self.assertEqual(self.after()[0], 2)
        row = ROW.format(slug="add-item", m=10)
        self.book(row.replace("Hurt: nothing", "Hurt:"))
        self.assertEqual(self.after()[0], 2)
        book = self.root / "LEARNING.md"
        book.write_text(book.read_text().replace("## docs/dev/add-item ", "## docs/dev2/add-item "))
        self.save()
        self.assertEqual(self.after()[0], 2)
        with book.open("ab") as handle:
            handle.write(b"\xff\xfe stray\n")
        self.save()
        self.assertEqual(self.after()[0], 2)
        self.book(row, save=False)
        self.assertEqual(self.after()[0], 2)
        self.save()
        self.assertEqual(self.after()[0], 0)

    def test_a_bad_entry_of_a_longer_slug_does_not_refuse_a_shorter_one(self):
        self.assertEqual(self.after(), (0, ""))
        self.book(ROW.format(slug="add", m=5))
        self.book(ROW.format(slug="add-item", m=5).replace("Hurt: nothing", "Hurt:"))
        self.close("add")
        self.assertEqual(self.after()[0], 0)

    def test_a_subject_or_report_is_not_close_proof(self):
        self.assertEqual(self.after(), (0, ""))
        self.learned()
        self.close()
        self.assertEqual(self.after()[0], 2)
        self.book(ROW.format(slug="add-item", m=5))
        self.assertEqual(self.after()[0], 0)
        for slug, subject in (("reused", "advance: reused entering learn"),
                              ("body", "notes\n\ndispatch: body entering learn"),
                              ("no-report", "unrelated commit")):
            self.git("commit", "-q", "--allow-empty", "-m", subject)
            self.book(ROW.format(slug=slug, m=5))
            self.close(slug)
            self.assertEqual(self.after()[0], 0)

    def test_no_close_on_nonterminal_or_nontask_changes(self):
        self.assertEqual(self.after(), (0, ""))
        (self.root / "docs/dev/add-item.md").write_text(CARD.replace("status: review", "status: build"))
        self.commit("send back to build", card="docs/dev/add-item.md")
        self.commit("edit review", card="docs/review/pr-1.md")
        (self.root / "notes").mkdir()
        (self.root / "notes/add-item.md").write_text(CARD.replace("status: review", "status: done"))
        self.commit("move a note", card="notes/add-item.md")
        self.assertEqual(self.after(), (0, ""))

    def test_malformed_call_and_first_use_do_not_stop_work(self):
        self.assertEqual(self.learn("guard", stdin="not json")[0], 0)
        self.assertEqual(self.learn("guard", "--after", stdin="not json")[0], 0)
        self.close()
        self.assertEqual(self.after(), (0, ""))
        self.assertEqual(self.after(), (0, ""))
        code, out = self.learn("check")
        self.assertEqual(code, 1)
        self.assertIn("no remote; using local main", out)
        self.assertIn("docs/dev/add-item: no readable entry", out)

    def test_the_close_the_pages_give_names_the_workflow(self):
        pages = [ROOT / "workflows/dev/workflow/README.md", ROOT / "workflows/dev/skills/dev/SKILL.md"]
        shapes = {m for page in pages for m in re.findall(r"`(spacedock merge guard <slug>[^`]*)`", page.read_text())}
        self.assertTrue(shapes)
        for shape in shapes:
            self.assertIn("--workflow-dir docs/dev", shape)


class Checkouts(Fixture):
    """The cards on a state branch checked out beside the trunk, and a worker's linked checkout elsewhere."""

    def worker(self):
        path = Path(tempfile.mkdtemp()).resolve() / "worker"
        self.addCleanup(shutil.rmtree, path.parent, True)
        self.git("worktree", "add", "-q", "-b", "add-item", str(path), "main")
        return path

    def test_the_key_is_the_same_from_a_worker_checkout(self):
        out = self.learn("entry", "docs/dev", "add-item", cwd=self.worker())[1]
        self.assertTrue(out.startswith("## docs/dev/add-item "), out)

    def split(self, card=CARD):
        """docs/dev declares split root; its card sits only in the state checkout (a stale copy stays inline when the caller writes one)."""
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: $inline", "state: .spacedock-state"))
        empty = subprocess.run(["git", "-C", str(self.root), "mktree"], input="", capture_output=True, text=True,
                               check=True).stdout.strip()
        seed = self.git("commit-tree", empty, "-m", "seed state").stdout.strip()
        self.git("branch", "spacedock-state/dev", seed)
        state = self.root / "docs/dev/.spacedock-state"
        self.git("worktree", "add", "-q", str(state), "spacedock-state/dev")
        (self.root / ".gitignore").write_text("docs/dev/.spacedock-state/\n")
        (state / "add-item.md").write_text(card)
        self.git("rm", "-q", "docs/dev/add-item.md")
        self.commit("the card moves to the state branch", card=".gitignore")
        return state

    def test_close_in_a_worker_and_state_checkout_survives_cache_loss_and_packed_refs(self):
        state = self.split()
        self.commit("open", card="add-item.md", where=state)
        worker = self.worker()
        self.assertEqual(self.after(cwd=worker), (0, ""))
        self.git("pack-refs", "--all")
        (state / "add-item.md").write_text(CARD.replace("status: review", "status: done"))
        self.assertEqual(self.after(cwd=worker), (0, ""))
        self.commit("close", card="add-item.md", where=state)
        (self.root / ".git/de-learn-workflows.json").write_text("{interrupted")
        for cwd in (state, worker, self.root):
            code, out = self.after(cwd=cwd)
            self.assertEqual(code, 2, out)
            self.assertIn("docs/dev/add-item: no readable entry", out)
        (state / "add-item.md").write_text(CARD)
        self.assertEqual(self.after(cwd=worker)[0], 2, "an uncommitted reopen is not durable")
        self.commit("reopen", card="add-item.md", where=state)
        self.assertEqual(self.after(cwd=worker), (0, ""))

    def test_a_newly_adopted_nested_workflow_and_page_change_are_discovered(self):
        self.assertEqual(self.after(), (0, ""))
        area = self.root / "teams/mobile/ops"
        area.mkdir(parents=True)
        (area / "README.md").write_text((self.root / "docs/dev/README.md").read_text())
        (area / "add-item.md").write_text(CARD)
        self.commit("open", card="teams/mobile/ops/add-item.md")
        self.assertEqual(self.after(), (0, ""))
        (area / "add-item.md").write_text(CARD.replace("status: review", "status: done"))
        self.commit("close", card="teams/mobile/ops/add-item.md")
        code, out = self.after()
        self.assertEqual(code, 2, out)
        self.assertIn("teams/mobile/ops/add-item: no readable entry", out)
        self.assertNotIn("docs/dev/add-item:", out)
        (area / "README.md").write_text((area / "README.md").read_text().replace("state: $inline", "state: .spacedock-state"))
        code, out = self.after()
        self.assertEqual(code, 2, out)
        self.assertIn("clone its branch there", out)
        self.assertNotIn("no readable entry", out)

    def test_a_worker_checkout_finds_a_card_on_the_state_branch(self):
        state = self.split()
        self.commit("dispatch: add-item entering build", "2026-12-06T10:00:00+08:00", "add-item.md", state)
        self.commit("advance: add-item entering build", "2026-12-06T10:40:00+08:00", "add-item.md", state)
        self.commit("dispatch: add-item entering learn", "2026-12-06T11:15:00+08:00", "add-item.md", state)
        code, out = self.learn("entry", "docs/dev", "add-item", cwd=self.worker())
        self.assertEqual(code, 0, out)
        self.assertTrue(out.startswith("## docs/dev/add-item "), out)
        self.assertIn("minutes=75 returns=1", out)

    def test_under_split_root_a_stale_inline_card_of_the_same_name_is_not_read(self):
        two = CARD.replace("add-item-scope-1\n", "add-item-scope-1\n            - id: gate-attempt:add-item-scope-2\n")
        self.split(two)
        (self.root / "docs/dev/add-item.md").write_text(CARD)
        code, out = self.learn("evidence", "docs/dev", "add-item")
        self.assertEqual(code, 0, out)
        self.assertIn("gate_attempts=2", out)

    def test_under_split_root_the_pull_request_is_asked_of_the_code_repository(self):
        state = self.split(CARD.replace("pr:\n", "pr: 17\n"))
        self.commit("dispatch: add-item entering build", "2026-12-06T10:00:00+08:00", "add-item.md", state)
        self.commit("dispatch: add-item entering learn", "2026-12-06T11:15:00+08:00", "add-item.md", state)
        bin_dir = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, bin_dir, True)
        (bin_dir / "git").write_text(f"#!/bin/sh\nexec {shutil.which('git')} \"$@\"\n")
        (bin_dir / "spacedock").write_text(f"#!/bin/sh\nPATH={os.environ['PATH']} exec {shutil.which('spacedock')} \"$@\"\n")
        (bin_dir / "gh").write_text(f"#!/bin/sh\npwd -P > {bin_dir}/where\n"
                                    "echo '{\"mergedAt\": \"2026-12-06T11:00:00+08:00\", \"mergeCommit\": {\"oid\": \"abc1234\"}}'\n")
        for tool in bin_dir.iterdir():
            tool.chmod(0o755)
        code, out = self.learn("evidence", "docs/dev", "add-item", env={"PATH": str(bin_dir)})
        self.assertEqual(code, 0, out)
        self.assertIn("merge=abc1234", out)
        asked_from = (bin_dir / "where").read_text().strip()
        self.assertEqual(asked_from, str((self.root / "docs/dev").resolve()))
        self.assertNotIn(".spacedock-state", asked_from)

    def test_missing_state_checkout_is_reported_once_and_retry_finds_restored_cards(self):
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: $inline", "state: .spacedock-state"))
        code, out = self.after()
        self.assertEqual(code, 2, out)
        self.assertIn("clone its branch there", out)
        self.assertEqual(self.after(), (0, ""))
        code, out = self.learn("check", "--hook")
        self.assertEqual(code, 0, out)
        self.assertIn("clone its branch there", out)
        state = self.split()
        self.commit("open", card="add-item.md", where=state)
        self.assertEqual(self.after(), (0, ""))
        (state / "add-item.md").write_text(CARD.replace("status: review", "status: done"))
        self.commit("close", card="add-item.md", where=state)
        code, out = self.after()
        self.assertEqual(code, 2, out)
        self.assertIn("docs/dev/add-item: no readable entry", out)

    def test_missing_checkout_keeps_reporting_previously_pending_cards(self):
        state = self.split()
        self.commit("open", card="add-item.md", where=state)
        self.assertEqual(self.after(), (0, ""))
        (state / "add-item.md").write_text(CARD.replace("status: review", "status: done"))
        self.commit("close", card="add-item.md", where=state)
        self.assertIn("docs/dev/add-item: no readable entry", self.after()[1])
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text() + "\n")
        for _ in range(2):
            code, out = self.after(env={"SPACEDOCK_BIN": str(self.root / "missing-spacedock")})
            self.assertEqual(code, 2, out)
            self.assertIn("docs/dev/add-item", out)
            self.assertIn("cannot be read", out)
            self.assertIn("not found", out)
        self.git("worktree", "remove", "--force", str(state))
        for _ in range(2):
            code, out = self.after()
            self.assertEqual(code, 2, out)
            self.assertIn("docs/dev/add-item", out)
            self.assertIn("clone its branch there", out)

    def test_restored_checkout_recovers_pending_cards_when_its_marker_was_removed(self):
        state = self.split()
        self.commit("open", card="add-item.md", where=state)
        self.assertEqual(self.after(), (0, ""))
        (state / "add-item.md").write_text(CARD.replace("status: review", "status: done"))
        self.commit("close", card="add-item.md", where=state)
        self.assertIn("docs/dev/add-item: no readable entry", self.after()[1])
        self.git("worktree", "remove", "--force", str(state))
        self.assertIn("docs/dev/add-item", self.after()[1])
        self.git("worktree", "add", "-q", str(state), "spacedock-state/dev")
        code, out = self.after()
        self.assertEqual(code, 2, out)
        self.assertIn("docs/dev/add-item: no readable entry", out)
        (state / "add-item.md").write_text(CARD)
        self.commit("reopen", card="add-item.md", where=state)
        self.assertEqual(self.after(), (0, ""))

    def test_a_missing_state_checkout_is_never_a_clean_result(self):
        self.split()
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        for args in (("check", "."), ("evidence", "docs/dev", "add-item")):
            code, out = self.learn(*args)
            self.assertNotEqual(code, 0, out)
            self.assertIn("git clone -b spacedock-state/dev", out)
        code, out = self.learn("check", ".", "--hook")
        self.assertIn("cannot be read", out)

    def test_a_state_declaration_spelled_with_a_space_is_still_split_root(self):
        self.split()
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: .spacedock-state", "state : .spacedock-state"))
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        code, out = self.learn("check", ".")
        self.assertNotEqual(code, 0, out)
        self.assertIn("git clone -b spacedock-state/dev", out)


class WithoutSpacedock(Fixture):
    """Every script asks Spacedock where cards live; without it each stops with exit 2 naming `spacedock`, an inline workflow included."""
    NEEDS_SPACEDOCK = False

    def bare(self):
        empty = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, empty, True)
        (empty / "git").symlink_to(shutil.which("git"))
        return {"PATH": str(empty), "SPACEDOCK_BIN": ""}

    def test_an_inline_close_stops_naming_spacedock(self):
        self.built()
        self.learned()
        self.book(ROW.format(slug="add-item", m=10))
        card = str(self.root / "docs/dev/add-item.md")
        call = {"tool_name": "Edit", "cwd": str(self.root), "tool_input": {"file_path": card, "new_string": "status: done"}}
        code, out = self.learn("guard", stdin=json.dumps(call), env=self.bare())
        self.assertEqual(code, 2, out)
        self.assertIn("`spacedock` command", out)
        code, out = self.learn("entry", "docs/dev", "add-item", env=self.bare())
        self.assertEqual(code, 2, out)
        self.assertIn("`spacedock` command", out)

    def test_every_page_spelling_stops_naming_spacedock(self):
        page = self.root / "docs/dev/README.md"
        for line in ("state: $inline # keep", "state: '$inline'", "state: .spacedock-state", '"state": .spacedock-state'):
            page.write_text(re.sub(r"^\"?state\"?:.*$", line, page.read_text(), count=1, flags=re.M))
            code, out = self.learn("check", ".", env=self.bare())
            self.assertNotEqual(code, 0, (line, out))
            self.assertIn("`spacedock` command", out, line)


PAGES = (("state: $inline", "single-root"), ("state: $inline # keep", "single-root"), ("state: '$inline'", "single-root"),
         (None, "single-root"), ("state: .spacedock-state", "state-checkout-missing"),
         ('"state": .spacedock-state', "state-checkout-missing"),
         ("state: .spacedock-state\nnote: \"a --- b\"", "state-checkout-missing"))


class ResolverAgrees(Fixture):
    """On pages that read differently to a hand-written parser, the resolver says what real Spacedock says."""

    def test_the_resolver_and_spacedock_agree_on_each_page(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        import state_root
        page = self.root / "docs/dev/README.md"
        base = page.read_text()
        for line, want in PAGES:
            state_root.resolve.cache_clear()
            page.write_text(base.replace("state: $inline\n", "" if line is None else line + "\n", 1))
            done = subprocess.run(["spacedock", "status", "--boot", "--json", "--workflow-dir", "docs/dev"], cwd=self.root,
                                  capture_output=True, text=True)
            data = json.loads(done.stdout)
            self.assertEqual(data.get("error") or data.get("state_backend"), want, (line, done.stdout))
            if want == "state-checkout-missing":
                with self.assertRaises(SystemExit) as raised:
                    state_root.resolve(self.root, "docs/dev", "test")
                self.assertEqual(raised.exception.code, 3, line)
            else:
                entity, backend = state_root.resolve(self.root, "docs/dev", "test")
                self.assertEqual((str(entity), backend), (data["entity_dir"], want), line)

    def test_a_state_key_a_hand_parser_misses_is_not_inline(self):
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: $inline", '"state": .spacedock-state'))
        code, out = self.learn("check", ".")
        self.assertNotEqual(code, 0, out)
        self.assertIn("git clone -b spacedock-state/dev", out)

    def test_a_valid_close_passes_under_a_state_spelled_with_a_comment_or_quotes(self):
        for line in ("state: $inline # keep", "state: '$inline'"):
            page = self.root / "docs/dev/README.md"
            page.write_text(re.sub(r"^state:.*$", line, page.read_text(), count=1, flags=re.M))
            self.built()
            self.learned()
            self.book(ROW.format(slug="add-item", m=10))
            card = str(self.root / "docs/dev/add-item.md")
            call = {"tool_name": "Edit", "cwd": str(self.root), "tool_input": {"file_path": card, "new_string": "status: done"}}
            code, out = self.learn("guard", stdin=json.dumps(call))
            self.assertEqual(code, 0, (line, out))


class Trial(unittest.TestCase):
    def test_a_trial_waits_for_enough_tasks_to_be_read(self):
        spec = importlib.util.spec_from_file_location("learn", LEARN)
        learn = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(learn)
        page = (ROOT / "workflows/learn/workflow/README.md").read_text()
        after = re.findall(r"^after:[ \t]*(\d+)[ \t]*$", page, re.M)
        self.assertEqual(len(after), 1, after)
        self.assertGreaterEqual(int(after[0]), learn.MIN_N)


class Numbers(Fixture):
    def test_evidence_reads_commits_gates_and_the_review_card(self):
        self.built()
        self.learned()
        out = self.learn("evidence", "docs/dev", "add-item")[1]
        for want in ("minutes=75", "returns=1", "gate_attempts=1", "findings=2", "fixed=1", "declined=1"):
            self.assertIn(want, out)

    def test_a_task_of_another_workflow_with_the_same_slug_is_not_counted(self):
        (self.root / "docs/dev2").mkdir()
        shutil.copy(self.root / "docs/dev/README.md", self.root / "docs/dev2/README.md")
        (self.root / "docs/dev2/add-item.md").write_text(CARD)
        self.step("dispatch: add-item entering build", "2026-12-06T08:00:00+08:00", "docs/dev2/add-item.md")
        self.built()
        self.step("dispatch: add-item entering build", "2026-12-06T10:50:00+08:00", "docs/dev2/add-item.md")
        self.learned()
        out = self.learn("evidence", "docs/dev", "add-item")[1]
        self.assertIn("minutes=75", out)
        self.assertIn("returns=1", out)

    def fake_gh(self, card_pr, gh=True):
        (self.root / "docs/dev/add-item.md").write_text(CARD.replace("pr:\n", f"pr: {card_pr}\n"))
        self.built()
        self.learned()
        bin_dir = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, bin_dir, True)
        (bin_dir / "git").write_text(f"#!/bin/sh\nexec {shutil.which('git')} \"$@\"\n")
        if shutil.which("spacedock"):
            (bin_dir / "spacedock").write_text(f"#!/bin/sh\nPATH={os.environ['PATH']} exec {shutil.which('spacedock')} \"$@\"\n")
        if gh:
            (bin_dir / "gh").write_text(f"#!/bin/sh\necho \"$@\" >> {bin_dir}/calls\n"
                                        "echo '{\"mergedAt\": \"2026-12-06T11:00:00+08:00\", \"mergeCommit\": {\"oid\": \"abc1234\"}}'\n")
        for tool in bin_dir.iterdir():
            tool.chmod(0o755)
        code, out = self.learn("evidence", "docs/dev", "add-item", env={"PATH": str(bin_dir)})
        calls = (bin_dir / "calls").read_text() if (bin_dir / "calls").is_file() else ""
        return code, out, calls

    def test_a_pull_request_of_another_repository_is_asked_of_it(self):
        code, out, calls = self.fake_gh("example/service-v2#17")
        self.assertEqual(code, 0, out)
        self.assertEqual(calls.split(), ["pr", "view", "17", "--json", "mergedAt,mergeCommit", "--repo", "example/service-v2"])
        self.assertIn("minutes=60", out)
        self.assertIn("pr=example/service-v2#17 merge=abc1234", out)

    def test_an_inferred_repository_links_review_cards_and_never_changes_the_pull_request_lookup(self):
        self.git("remote", "add", "origin", "https://github.com/fixture/fork.git")
        code, out, calls = self.fake_gh("17")
        self.assertEqual(code, 0, out)
        self.assertEqual(calls.split(), ["pr", "view", "17", "--json", "mergedAt,mergeCommit"])
        self.assertIn("minutes=60", out)
        self.assertEqual(re.search(r"\bpr=(\S+) merge=(\S+)", out).groups(), ("17", "abc1234"))
        code, out, calls = self.fake_gh("")
        self.assertEqual((code, calls), (0, ""), out)
        self.assertIn("pr=none", out)

    def test_a_local_merge_names_no_pull_request(self):
        code, out, calls = self.fake_gh("local-merge:abc1234")
        self.assertEqual((code, calls), (0, ""), out)
        self.assertIn("pr=none", out)

    def test_without_gh_the_minutes_come_from_the_learn_dispatch(self):
        code, out, _ = self.fake_gh("17", gh=False)
        self.assertEqual(code, 0, out)
        self.assertIn("minutes=75", out)
        self.assertIn("pr=17 merge=unknown", out)

    def test_a_learn_line_in_a_commit_body_is_not_a_dispatch(self):
        self.built()
        self.step("notes\n\ndispatch: add-item entering learn", "2026-12-06T11:00:00+08:00")
        self.assertIn("minutes=unknown", self.learn("evidence", "docs/dev", "add-item")[1])
        self.learned()
        self.assertIn("minutes=75", self.learn("evidence", "docs/dev", "add-item")[1])

    def test_a_review_that_found_nothing_counts_zero(self):
        (self.root / "docs/review/pr-1.md").write_text(REVIEW.split("## Findings")[0].replace("status: closed", "status: closed\nverdict: PASSED\nfindings: 0"))
        out = self.learn("evidence", "docs/dev", "add-item")[1]
        for want in ("findings=0", "fixed=0", "declined=0"):
            self.assertIn(want, out)

    def test_a_review_that_cannot_vouch_for_its_count_is_unknown(self):
        head = REVIEW.split("## Findings")[0]
        for card, why in ((head.replace("status: closed", "status: intake"), "is not closed"),
                          (head.replace("status: closed", "status: closed\nverdict: PASSED\nfindings: 2"), "declares findings: 2"),
                          (head, "does not declare")):
            (self.root / "docs/review/pr-1.md").write_text(card)
            out = self.learn("evidence", "docs/dev", "add-item")[1]
            for want in ("findings=unknown", "fixed=unknown", "declined=unknown", why):
                self.assertIn(want, out, card)

    def card_with(self, body, pr=""):
        (self.root / "docs/dev/add-item.md").write_text(CARD.replace("pr:\n", f"pr: {pr}\n") + body)

    def returns(self):
        out = self.learn("evidence", "docs/dev", "add-item")[1]
        return re.search(r"returns=(\S+)", out).group(1), out

    def test_each_rejected_verify_stage_report_is_a_return(self):
        self.card_with("\n## Stage Report: verify\n\nVerdict: REJECTED\n\n## Stage Report: verify (round 2)\n\nVerdict: PASSED\n"
                       "\n## Stage Report: verify (round 3)\n\nVerdict: REJECTED\n")
        got, out = self.returns()
        self.assertEqual(got, "2", out)

    def test_a_rejected_verify_report_file_beside_the_card_is_a_return(self):
        self.card_with("\n## Stage Report: verify\n\nverify-2.md decides.\n")
        folder = self.root / "docs/dev/add-item"
        folder.mkdir()
        (folder / "verify-1.md").write_text("---\ntitle: v\n---\n\nVerdict: REJECTED\n")
        (folder / "verify-2.md").write_text("---\ntitle: v\n---\n\nVerdict: PASSED\n")
        (folder / "verify-notes.md").write_text("Verdict: REJECTED\n")
        self.assertEqual(self.returns()[0], "1")

    def test_a_round_written_as_a_stage_report_and_as_a_file_counts_once(self):
        self.card_with("\n## Stage Report: verify\n\nVerdict: REJECTED\n")
        folder = self.root / "docs/dev/add-item"
        folder.mkdir()
        (folder / "verify-1.md").write_text("Verdict: REJECTED\n")
        self.assertEqual(self.returns()[0], "1")

    def test_a_verifier_line_in_a_verify_section_is_a_return_and_other_lines_are_not(self):
        self.card_with("\n## Verify round 1 (first officer's record)\n\n- Verifier (codex, did not build) REJECTED at abc1234: F1.\n"
                       "\n## Verify round 2\n\n- Verifier PASSED at def5678.\n- Tester REJECTED its half.\n"
                       "\n## Council on the walk\n\n- Verifier REJECTED at 1111111 in a section that is not a verify round.\n")
        self.assertEqual(self.returns()[0], "1")

    def test_each_rejected_round_of_a_review_card_is_a_return_in_each_form_in_use(self):
        forms = {
            "heading": "## Round 1 (2026-12-13, a fresh worker, head `abc1234`): REJECTED\n\nF1 | blocks | x\n\n## Round 2 (same reviewer): PASSED\n",
            "dated line": "Round 1, 2026-12-12, a fresh reviewer at head abc1234: REJECTED, one blocking.\n\nRound 2, 2026-12-13, the same reviewer: PASSED.\n",
            "round section": "## Review round 1\n\nREJECTED (head abc1234). F1 blocks.\n\n## Review round 2\n\nPASSES (head def5678).\n",
            "verdict line": "## Review round 1\n\nVerdict: REJECTED\nHead: abc1234\n\n## Review round 2\n\nVerdict: PASSES\n",
        }
        for name, body in forms.items():
            (self.root / "docs/review/pr-1.md").write_text(REVIEW.split("## Findings")[0] + body)
            got, out = self.returns()
            self.assertEqual(got, "1", (name, out))

    def test_a_review_card_found_by_its_pull_request_number_counts_when_it_names_no_task(self):
        (self.root / "docs/review/pr-1.md").unlink()
        (self.root / "docs/review/public-pr-17.md").write_text("---\ntitle: r\nstatus: closed\n---\n\n## Review round 1\n\nREJECTED (head abc1234).\n")
        (self.root / "docs/review/public-pr-18.md").write_text("---\ntitle: r\nstatus: closed\n---\n\n## Review round 1\n\nREJECTED (head abc1234).\n")
        self.card_with("", pr="pr-merge:17")
        self.assertEqual(self.returns()[0], "1")

    def test_quoted_or_narrated_rejections_are_not_verdicts(self):
        (self.root / "docs/review/pr-1.md").write_text(
            REVIEW.split("## Findings")[0] + "## Findings\n\nF1 | reviewer | bug | a.py:3 | \"REJECTED\" | fix\n"
            "The first verify REJECTED this head, then Verdict: REJECTED was written in a quote.\n> REJECTED\n- REJECTED in a list\nrejected earlier\n")
        self.card_with("\n## Stage Report: verify\n\nThe earlier round was marked `Verdict: REJECTED` and verify-1.md rejected it.\n"
                       "Verdict: REJECTED by the reader was the old wording.\n")
        self.step("dispatch: add-item entering build", "2026-12-06T10:00:00+08:00")
        got, out = self.returns()
        self.assertEqual(got, "0", out)  # one entry into build is the fallback, 0; any narrated line read as a verdict adds one

    def test_where_the_records_show_no_rejection_the_entries_into_build_still_count(self):
        self.card_with("\n## Stage Report: verify\n\nVerdict: PASSED\n")
        self.built()
        got, out = self.returns()
        self.assertEqual(got, "1", out)

    def test_what_cannot_be_read_is_unknown(self):
        out = self.learn("evidence", "docs/dev", "add-item")[1]
        self.assertIn("minutes=unknown", out)
        self.assertIn("returns=unknown", out)

    def test_a_trial_reads_only_what_came_after_its_baseline(self):
        for n in range(5):
            self.book(ROW.format(slug=f"base-{n}", m=100))
        for n, m in enumerate((40, 40, 500)):
            self.book(ROW.format(slug=f"trial-{n}", m=m))
        code, out = self.learn("numbers", "LEARNING.md", "--since", "docs/dev/base-4")
        self.assertEqual(code, 0, out)
        self.assertIn("entries read: 3", out)
        self.assertIn("minutes: median 40 over 3; inconclusive", out)

    def test_a_bad_entry_before_the_baseline_does_not_fail_the_trial(self):
        self.book(ROW.format(slug="old", m="about an hour"))
        self.book(ROW.format(slug="base", m=100))
        self.book(ROW.format(slug="trial", m=40))
        code, out = self.learn("numbers", "LEARNING.md", "--since", "docs/dev/base")
        self.assertEqual(code, 0, out)
        self.assertIn("entries read: 1", out)
        self.book(ROW.format(slug="late", m="soon"))
        self.assertEqual(self.learn("numbers", "LEARNING.md", "--since", "docs/dev/base")[0], 1)
        self.assertEqual(self.learn("numbers", "LEARNING.md", "--since", "docs/dev/none")[0], 1)

    def test_an_older_format_baseline_is_found_by_its_header(self):
        self.book("## old-task 2026-12-05T09:00:00Z minutes=999 estimate=240 asked=4 returns=0 findings=5\n\nHurt: x\nSkipped: x\n\n")
        self.book(ROW.format(slug="before", m=999))
        self.book("## add-todo 2026-12-06T09:07:51Z minutes=67 estimate=240 asked=4 returns=0 findings=5\n\nHurt: x\nSkipped: x\n\n")
        self.book(ROW.format(slug="after", m=20))
        code, out = self.learn("numbers", "LEARNING.md", "--since", "add-todo")
        self.assertEqual(code, 0, out)
        self.assertIn("entries read: 1 (after add-todo)", out)
        self.assertIn("minutes: median 20 over 1", out)

    def test_an_absent_baseline_reads_nothing(self):
        self.book(ROW.format(slug="before", m=999))
        code, out = self.learn("numbers", "LEARNING.md", "--since", "add-todo")
        self.assertEqual(code, 1, out)
        self.assertNotIn("median", out)
        self.assertIn("PROBLEM --since add-todo", out)

    def test_a_row_that_cannot_be_read_is_reported(self):
        self.book(ROW.format(slug="ok", m=10))
        self.book(ROW.format(slug="bad", m="about an hour"))
        self.book(ROW.format(slug="ok", m=10))
        self.book("```\n" + ROW.format(slug="example", m=1) + "```\n")
        code, out = self.learn("numbers", "LEARNING.md")
        self.assertEqual(code, 1)
        self.assertIn("PROBLEM cannot read entry: ## docs/dev/bad", out)
        self.assertIn("PROBLEM entered twice: docs/dev/ok", out)
        self.assertIn("entries read: 1", out)

    def test_a_reverted_merge_came_back(self):
        self.git("commit", "-q", "--allow-empty", "-m", "the merge")
        sha = self.git("rev-parse", "HEAD").stdout.strip()
        self.book(ROW.format(slug="shipped", m=10).replace("merge=unknown", f"merge={sha}"))
        self.assertIn("came back: 0 of 1", self.learn("numbers", "LEARNING.md")[1])
        self.git("commit", "-q", "--allow-empty", "-m", f'Revert "the merge"\n\nThis reverts commit {sha}.')
        self.assertIn("came back: 1 of 1 with a known merge commit: docs/dev/shipped", self.learn("numbers", "LEARNING.md")[1])

    def test_a_revert_on_an_unmerged_branch_does_not_come_back(self):
        self.git("commit", "-q", "--allow-empty", "-m", "the merge")
        sha = self.git("rev-parse", "HEAD").stdout.strip()
        self.book(ROW.format(slug="shipped", m=10).replace("merge=unknown", f"merge={sha}"))
        self.git("checkout", "-q", "-b", "try-revert")
        self.git("commit", "-q", "--allow-empty", "-m", f'Revert "the merge"\n\nThis reverts commit {sha}.')
        self.git("checkout", "-q", "main")
        self.assertIn("came back: 0 of 1", self.learn("numbers", "LEARNING.md")[1])


class LookupCount(Fixture):
    NEEDS_SPACEDOCK = False

    def test_check_looks_up_each_workflow_once(self):
        shutil.rmtree(self.root / "docs/plan")
        shutil.rmtree(self.root / "docs/review")
        shutil.copytree(self.root / "docs/dev", self.root / "docs/dev2")
        for folder in ("dev", "dev2"):
            for card in (self.root / "docs" / folder).glob("*.md"):
                if card.name != "README.md":
                    card.unlink()
            page = self.root / "docs" / folder / "README.md"
            last = re.findall(r"^\s+- name: ([a-z0-9-]+)", page.read_text(), re.M)[-1]
            for n in range(15):
                (page.parent / f"card-{n}.md").write_text(f"---\nstatus: {last}\n---\n")
        bin_dir = self.root / "bin"
        bin_dir.mkdir()
        stub = bin_dir / "spacedock"
        stub.write_text(f"#!{sys.executable}\n" +
                        "import json, os, sys\n"
                        "assert sys.argv[1:4] == ['status', '--boot', '--json']\n"
                        "folder = sys.argv[sys.argv.index('--workflow-dir') + 1]\n"
                        "open(os.environ['CALLS'], 'a').write(folder + '\\n')\n"
                        "print(json.dumps({'entity_dir': os.path.abspath(folder), 'state_backend': 'single-root'}))\n")
        stub.chmod(0o755)
        calls = self.root / "calls"
        code, out = self.learn("check", "--hook", ".", env={"PATH": str(bin_dir) + os.pathsep + os.environ["PATH"],
                                                            "SPACEDOCK_BIN": "", "CALLS": str(calls)})
        self.assertEqual(code, 0, out)
        counts = calls.read_text().splitlines()
        self.assertCountEqual(counts, ["docs/dev", "docs/dev2"], f"{len(counts)} calls: {counts}")


class WaitingChanges(Fixture):
    NEEDS_SPACEDOCK = False

    def setUp(self):
        super().setUp()
        for name in ("learn", "council"):
            page = (ROOT / "workflows" / name / "workflow" / "README.md").read_text()
            (self.root / "docs" / name).mkdir(parents=True)
            (self.root / "docs" / name / "README.md").write_text(page.replace("state: .spacedock-state", "state: $inline"))
        bin_dir = self.root / "bin"
        bin_dir.mkdir()
        stub = bin_dir / "spacedock"
        stub.write_text(f"#!{sys.executable}\n"
                        "import json, os, sys\n"
                        "folder = sys.argv[sys.argv.index('--workflow-dir') + 1]\n"
                        "open(os.environ['CALLS'], 'a').write(folder + '\\n')\n"
                        "print(json.dumps({'entity_dir': os.path.abspath(folder), 'state_backend': 'single-root'}))\n")
        stub.chmod(0o755)
        self.calls = self.root / "calls"
        self.env = {"PATH": str(bin_dir) + os.pathsep + os.environ["PATH"], "SPACEDOCK_BIN": "", "CALLS": str(self.calls)}

    def change(self, slug, status="proposed", where="docs/learn"):
        (self.root / where / f"{slug}.md").write_text(f"---\ntitle: {slug}\nstatus: {status}\n---\n\n## Change\n")

    def council(self, slug, asked_by, where="docs/council"):
        (self.root / where).mkdir(parents=True, exist_ok=True)
        (self.root / where / f"{slug}.md").write_text(f"---\ntitle: {slug}\nstatus: frame\nasked_by: {asked_by}\n---\n")

    def hook(self):
        code, out = self.learn("check", "--hook", ".", env=self.env)
        return code, re.sub(r"workflow pages rewritten [^\n]*\n", "", out.replace("no remote; using local main\n", ""))

    def test_a_proposed_change_no_council_card_names_is_told(self):
        self.change("a")
        self.change("b")
        self.change("c", status="trial")
        self.council("ask-b", "learn/b")
        self.council("ask-other", "plan/a")
        code, out = self.hook()
        self.assertEqual((code, out), (0, "First officer: put learn/a to the council.\n"))

    def test_a_trailing_comment_on_asked_by_still_names_the_change(self):
        self.change("a")
        self.council("ask-a", "learn/a # raised by the first officer")
        self.assertEqual(self.hook(), (0, ""))

    def test_a_quoted_asked_by_with_a_trailing_comment_still_names_the_change(self):
        for text in ('"learn/a" # note', "'learn/a' # note"):
            with self.subTest(text=text):
                self.change("a")
                self.council("ask-a", text)
                self.assertEqual(self.hook(), (0, ""))

    def test_a_commented_or_quoted_status_still_counts_as_proposed(self):
        for text in ("proposed # awaits council", '"proposed"', "'proposed' # awaits council"):
            with self.subTest(text=text):
                self.change("a", status=text)
                self.assertEqual(self.hook(), (0, "First officer: put learn/a to the council.\n"))

    def test_an_archived_council_card_still_names_the_change(self):
        self.change("a")
        self.council("ask-a", "learn/a", where="docs/council/_archive")
        self.assertEqual(self.hook(), (0, ""))

    def test_an_archived_change_is_not_told(self):
        (self.root / "docs/learn/_archive").mkdir()
        self.change("a", where="docs/learn/_archive")
        self.assertEqual(self.hook(), (0, ""))

    def test_without_the_learning_workflow_it_prints_nothing(self):
        shutil.rmtree(self.root / "docs/learn")
        self.assertEqual(self.hook(), (0, ""))

    def test_the_manual_check_does_not_print_it_or_change_its_exit_code(self):
        self.change("a")
        self.assertEqual(self.learn("check", ".", env=self.env)[0], 0)
        self.assertNotIn("council", self.learn("check", ".", env=self.env)[1])

    def test_each_workflow_is_looked_up_once_however_many_changes(self):
        for n in range(12):
            self.change(f"c{n}")
            self.council(f"k{n}", f"learn/c{n}")
        self.change("open")
        code, out = self.hook()
        self.assertEqual(out, "First officer: put learn/open to the council.\n")
        looked = self.calls.read_text().splitlines()
        self.assertCountEqual(looked, ["docs/dev", "docs/learn", "docs/council"], looked)


class Check(Fixture):
    def test_a_task_closed_any_way_without_learning_is_listed(self):
        (self.root / "docs/dev/by-hand.md").write_text("---\ntitle: z\nstatus: done\n---\n")
        (self.root / "docs/dev/_archive").mkdir()
        (self.root / "docs/dev/_archive/moved.md").write_text("---\ntitle: z\nstatus: review\n---\n")
        code, out = self.learn("check", ".")
        self.assertEqual(code, 1)
        self.assertIn("by-hand", out)
        self.assertIn("moved", out)
        self.assertNotIn("add-item", out)
        self.assertEqual(self.learn("check", "--hook", ".")[0], 0)

    def test_a_learned_task_is_not_listed(self):
        (self.root / "docs/dev/add-item.md").write_text(CARD.replace("status: review", "status: done"))
        self.built()
        self.learned()
        self.book(ROW.format(slug="add-item", m=75))
        self.assertEqual(self.learn("check", ".")[0], 0)


class SessionInWorktree(unittest.TestCase):
    def test_a_worktree_session_rewrites_its_own_pages_not_the_main_checkouts(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base = Path(tmp.name).resolve()
        main, wt, state = base / "main", base / "wt", base / "state"
        main.mkdir()
        run = lambda where, *args: subprocess.run(["git", "-C", str(where), *args], check=True, capture_output=True, text=True)
        run(main, "init", "-q", "-b", "work")
        run(main, "config", "user.email", "t@example.com")
        run(main, "config", "user.name", "t")
        for name in ("plan", "dev", "review", "council", "learn"):
            page = (ROOT / "workflows" / name / "workflow" / "README.md").read_text()
            (main / "docs" / name).mkdir(parents=True)
            (main / "docs" / name / "README.md").write_text(page.replace("state: .spacedock-state", "state: $inline"))
        run(main, "add", ".")
        run(main, "commit", "-q", "-m", "pages")
        run(main, "worktree", "add", "-q", "-b", "wtb", str(wt))
        (state / "delegated-engineering").mkdir(parents=True)
        (state / "delegated-engineering" / "latest-release").write_text(f"{time.time()}\nv0.0.1\n")
        done = subprocess.run([sys.executable, "-B", str(LEARN), "check", "--hook", str(wt)], cwd=base, capture_output=True,
                              text=True, env={**os.environ, "XDG_STATE_HOME": str(state)})
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(run(main, "status", "--porcelain").stdout, "")
        self.assertTrue(run(wt, "status", "--porcelain").stdout.strip())


class ReturnRounds(Fixture):
    """Rejected rounds counted from verdict lines of the records: each form, quoted text, the link to a review card."""

    def dev(self, body="", pr=""):
        (self.root / "docs/dev/add-item.md").write_text(
            CARD.replace("pr:\n", f"pr: {pr}\n") + body
        )

    def review(self, body, name="pr-1", task="add-item", repository="", pr=""):
        front = {"title": "Review", "status": "closed", "task": task,
                 "repository": repository, "pr": pr}
        fields = "".join(f"{key}: {value}\n" for key, value in front.items() if value)
        (self.root / f"docs/review/{name}.md").write_text(f"---\n{fields}---\n\n{body}")

    def report(self, number, text):
        path = self.root / "docs/dev/add-item" / f"verify-{number}.md"
        path.parent.mkdir(exist_ok=True)
        path.write_text(text)
        return path

    def result(self):
        code, out = self.learn("entry", "docs/dev", "add-item")
        self.assertEqual(code, 0, out)
        return re.search(r"\breturns=(\w+)", out)[1]

    def one_build(self):
        self.step("dispatch: add-item entering build", "2026-12-06T10:00:00+08:00")

    def test_literal_markdown_quote_is_ignored(self):
        self.one_build()
        self.dev("\n## Stage Report: verify\n\nVerdict: PASSED\n")
        self.review('## Review round 1\n\nVerdict: PASSED\n\n## Findings\n\n> REJECTED\nF1 | checked | "REJECTED"\n')
        self.assertEqual(self.result(), "0")

    def test_fenced_quote_in_verify_finding_is_ignored(self):
        self.one_build()
        self.dev("\n## Stage Report: verify\n\nVerdict: PASSED\n\n### Finding transcript\n\n"
                 "```text\nVerdict: REJECTED\n```\n")
        self.assertEqual(self.result(), "0")

    def test_fenced_quote_in_review_finding_is_ignored(self):
        self.one_build()
        self.review("## Review round 1\n\nVerdict: PASSED\n\n## Findings\n\n"
                    "Transcript:\n\n~~~text\nVerdict: REJECTED\n~~~\n")
        self.assertEqual(self.result(), "0")

    def test_build_verdict_is_ignored(self):
        self.one_build()
        self.dev("\n## Stage Report: build\n\nVerdict: REJECTED\n"
                 "\n## Stage Report: verify\n\nVerdict: PASSED\n")
        self.assertEqual(self.result(), "0")

    def test_bare_verify_verdict_is_counted(self):
        self.one_build()
        self.dev("\n## Verify round 1\n\nREJECTED\n")
        self.assertEqual(self.result(), "1")

    def test_verify_verdict_with_head_suffix_is_counted(self):
        self.one_build()
        self.dev("\n## Stage Report: verify\n\nVerdict: REJECTED — head abc1234. Scope failure.\n")
        self.assertEqual(self.result(), "1")

    def test_numbered_report_with_verdict_heading_is_counted(self):
        self.one_build()
        self.report(1, "# Verify 1: REJECTED at abc1234\n")
        self.assertEqual(self.result(), "1")

    def test_closing_read_sent_for_repair_is_counted(self):
        self.one_build()
        self.review("## Round 1 (head abc1234): REJECTED\n\n"
                    "## Closing read (head def5678): REJECTED\n\nOne last round sent to build.\n")
        self.assertEqual(self.result(), "2")

    def test_archived_review_bullet_records_a_rejection(self):
        self.one_build()
        self.review("## Findings\n\n- Round 1 on abc1234, REJECTED (review-r1.md): F1 blocks.\n"
                    "## Verdict\n\nPASSED after repair on def5678.\n")
        self.assertEqual(self.result(), "1")

    def test_review_round_prose_about_verify_is_not_a_review_verdict(self):
        self.one_build()
        self.review("## Findings\n\nRound 2, head abc1234: F1 closed. The verifier, same head: REJECTED again.\n"
                    "## Verdict\n\nPASSED at abc1234.\n")
        self.assertEqual(self.result(), "0")

    def test_a_review_round_with_two_verdict_markers_counts_once(self):
        self.one_build()
        self.review("## Review round 1 (head abc1234): REJECTED\n\nVerdict: REJECTED\n")
        self.assertEqual(self.result(), "1")

    def test_distinct_verify_rounds_across_files_and_card_both_count(self):
        self.one_build()
        self.dev("\n## Stage Report: verify (round 1)\n\nVerdict: REJECTED\nHead: abc1234\n")
        self.report(2, "Verdict: REJECTED\nHead: def5678\n")
        self.assertEqual(self.result(), "2")

    def test_duplicate_verify_round_across_files_and_card_counts_once(self):
        self.one_build()
        self.dev("\n## Stage Report: verify (round 1)\n\nVerdict: REJECTED\nHead: abc1234\n")
        self.report(1, "Verdict: REJECTED\nHead: abc1234\n")
        self.assertEqual(self.result(), "1")

    def test_conflicting_explicit_task_overrides_matching_pr_number(self):
        self.one_build()
        self.dev(pr="fixture/add-item#17")
        self.review("## Review round 1\n\nREJECTED\n", name="pr-17", task="another-task",
                    repository="fixture/add-item", pr="17")
        self.assertEqual(self.result(), "0")

    def test_same_pr_number_in_another_repository_is_ignored(self):
        self.one_build()
        self.dev(pr="fixture/add-item#17")
        self.review("## Review round 1\n\nREJECTED\n", name="pr-17", task="",
                    repository="fixture/another-repo", pr="17")
        self.assertEqual(self.result(), "0")

    def test_later_pass_preserves_earlier_return(self):
        self.one_build()
        self.review("## Review round 1\n\nREJECTED (head abc1234). Repair sent.\n\n"
                    "## Review round 2\n\nPASSED (head def5678) after repair.\n")
        self.assertEqual(self.result(), "1")

    def test_same_round_overruled_before_repair_counts_as_written_verdict(self):
        self.one_build()
        self.review("## Review round 1\n\nREJECTED (head abc1234).\n\n"
                    "The first officer overruled this verdict before dispatching repair. Same head passed.\n")
        self.assertEqual(self.result(), "1")

    def test_missing_review_falls_back_and_entry_does_not_write(self):
        self.one_build()
        (self.root / "docs/review/pr-1.md").unlink()
        docs = self.root / "docs"
        before = {p.relative_to(docs): p.read_bytes() for p in docs.rglob("*.md")}
        with self.subTest("fallback"):
            self.assertEqual(self.result(), "0")
        self.assertEqual({p.relative_to(docs): p.read_bytes() for p in docs.rglob("*.md")}, before)

    def test_unreadable_verify_report_leaves_returns_unknown(self):
        self.one_build()
        path = self.report(1, "Verdict: REJECTED\n")
        os.chmod(path, 0)
        self.addCleanup(os.chmod, path, 0o600)
        self.assertEqual(self.result(), "unknown")

    def test_a_verdict_on_a_head_counts_and_a_round_written_twice_counts_once(self):
        self.one_build()
        self.review("## Review round 1\n\nVerdict: REJECTED on head abc1234.\n")
        self.assertEqual(self.result(), "1")
        self.review("## Findings\n\nVerdict: REJECTED on head `abc1234`, round 1, 2026-12-09. One finding: F1.\n\n"
                    "## Review round 1\n\nVerdict: REJECTED on head abc1234.\n")
        self.assertEqual(self.result(), "1")
        self.review("## Findings\n\nVerdict: REJECTED on head `abc1234`, round 1.\n\nVerdict: REJECTED on head `def5678`, round 2.\n")
        self.assertEqual(self.result(), "2")

    def test_the_first_unnumbered_review_report_is_round_one(self):
        self.one_build()
        self.review("## Findings\n\nVerdict: REJECTED at `abc1234` (round 1).\n\n## Stage Report: review\n\nREJECTED. A fault remains.\n")
        self.assertEqual(self.result(), "1")

    def test_a_review_card_is_linked_by_its_pr_and_repository_fields_whatever_its_name(self):
        self.one_build()
        self.dev(pr="fixture/add-item#17")
        self.review("## Review round 1\n\nVerdict: REJECTED\n", name="review-add-item", task="",
                    repository="fixture/add-item", pr="17")
        self.assertEqual(self.result(), "1")
        self.review("## Review round 1\n\nVerdict: REJECTED\n", name="review-add-item", task="",
                    repository="fixture/another-repo", pr="17")
        self.assertEqual(self.result(), "0")
        self.review("## Review round 1\n\nVerdict: REJECTED\n", name="review-add-item", task="",
                    repository="fixture/add-item", pr="18")
        self.assertEqual(self.result(), "0")

    def make_unreadable(self, path):
        path.chmod(0)
        self.addCleanup(os.chmod, path, 0o600)

    def test_f1_short_inner_fence_does_not_close_outer_fence(self):
        self.one_build()
        tick = chr(96)
        self.dev("\n## Stage Report: verify\n\nVerdict: PASSED\n\n"
                 f"{tick * 4}markdown\n{tick * 3}\nVerdict: REJECTED\n{tick * 4}\n")
        self.assertEqual(self.result(), "0")

    def test_f2_verify_heading_with_verdict_on_card(self):
        self.one_build()
        self.dev("\n## Verify round 1 (head abc1234): REJECTED\n\nF1 blocks.\n")
        self.assertEqual(self.result(), "1")

    def test_f3_one_round_when_only_one_record_names_the_head(self):
        self.one_build()
        self.dev("\n## Stage Report: verify (round 1)\n\nVerdict: REJECTED\nHead: abc1234\n")
        self.report(1, "Verdict: REJECTED\n")
        self.assertEqual(self.result(), "1")

    def test_f3_separately_numbered_rounds_on_same_head(self):
        self.one_build()
        self.dev("\n## Stage Report: verify (round 1)\n\nVerdict: REJECTED\nHead: abc1234\n"
                 "\n## Stage Report: verify (round 2)\n\nVerdict: REJECTED\nHead: abc1234\n")
        self.assertEqual(self.result(), "2")

    def test_f4_cross_repository_card_with_local_pr_number(self):
        self.one_build()
        self.git("remote", "add", "origin", "https://github.com/fixture/add-item.git")
        self.dev(pr="pr-merge:17")
        self.review("## Review round 1\n\nREJECTED\n", name="pr-17", task="",
                    repository="fixture/another-repo", pr="17")
        self.assertEqual(self.result(), "0")

    def test_f4_archive_repository_label_with_public_suffix(self):
        self.one_build()
        self.dev(pr="fixture/add-item#17")
        self.review("## Review round 1\n\nREJECTED\n", name="public-pr-17", task="",
                    repository="fixture/add-item (public)", pr="17")
        self.assertEqual(self.result(), "1")

    def test_f5_unreadable_review_returns_unknown(self):
        self.one_build()
        self.review("## Review round 1\n\nREJECTED\n")
        self.make_unreadable(self.root / "docs/review/pr-1.md")
        self.assertEqual(self.result(), "unknown")

    def test_f5_unreadable_nonreport_does_not_hide_known_rejection(self):
        self.one_build()
        self.report(1, "Verdict: REJECTED\n")
        notes = self.root / "docs/dev/add-item/verify-notes.md"
        notes.write_text("Notes for the first officer.\n")
        self.make_unreadable(notes)
        self.assertEqual(self.result(), "1")


SECTIONS = ("Friction", "What solved what", "Learned", "Mistakes", "Next time")
NOTES = "".join(f"## {title}\n- nothing\n\n" for title in SECTIONS)
LINE = "## docs/dev/{slug} {when} minutes={m} returns=0 gate_attempts=1 findings=0 fixed=0 declined=0 pr=none merge=unknown\n\n"


class Anchored(Fixture):
    """A scratch project whose pages `de pages write` made, with the `anchor` extension switched in its settings file."""

    def switch(self, when="2026-12-06T09:30:00+08:00", **on):
        listed = "".join(f"  {workflow}: [progress, {'anchor' if on[workflow] else 'roborev'}]\n" for workflow in on)
        (self.root / ".delegated-engineering.yaml").write_text("version: 0.0.0\nstate: $inline\nextensions:\n" + listed)
        done = subprocess.run([sys.executable, "-B", str(ROOT / "bin" / "de"), "pages", "write", str(self.root)],
                              capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.git("add", "-A")
        self.commit("pages", when)

    def anchor(self, slug, text, workflow="dev", commit=True, archived=False):
        path = self.root / "docs" / workflow / ("_archive" if archived else "") / slug / "learning.md"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        if commit:
            self.git("add", str(path))
            self.commit(f"anchor: {slug}")
        return path

    def closes(self, workflow="dev", slug="add-item", last="done"):
        card = str(self.root / "docs" / workflow / f"{slug}.md")
        return self.guard(tool_name="Edit", tool_input={"file_path": card, "new_string": f"status: {last}"})

    def card(self, workflow, slug, status, completed=""):
        path = f"docs/{workflow}/{slug}.md"
        (self.root / path).write_text(f"---\ntitle: z\nstatus: {status}\n" + (f"completed: {completed}\n" if completed else "") + "---\n")
        self.commit(f"card {slug}", card=path)

    def listed(self):
        code, out = self.learn("check", ".")
        return code, set(re.findall(r"^- (docs/\S+?):", out, re.M))


class AnchorCloses(Anchored):
    def test_a_dev_close_is_refused_without_its_anchor_and_goes_through_with_it(self):
        self.switch(dev=True, plan=True)
        self.assertEqual(self.after()[0], 0)
        self.assertEqual(self.closes(), 2)
        self.card("dev", "add-item", "done", "2026-12-07T00:00:00Z")
        self.assertEqual(self.after()[0], 2)
        self.assertEqual(self.listed(), (1, {"docs/dev/add-item"}))
        self.anchor("add-item", LINE.format(slug="add-item", when="2026-12-07T08:00+08:00", m=10) + NOTES)
        self.assertEqual(self.closes(), 0)
        self.assertEqual(self.after()[0], 0)
        self.assertEqual(self.listed(), (0, set()))

    def test_an_anchor_that_is_not_whole_is_refused(self):
        self.switch(dev=True)
        line = LINE.format(slug="add-item", when="2026-12-07T08:00+08:00", m=10)
        for name, text in (("one section gone", line + NOTES.replace("## Mistakes\n- nothing\n\n", "")),
                           ("a heading with nothing under it", line + NOTES.replace("## Learned\n- nothing\n", "## Learned\n")),
                           ("no numbers line", NOTES),
                           ("another task's numbers line", LINE.format(slug="other", when="2026-12-07T08:00+08:00", m=10) + NOTES),
                           ("a number that is no count", line.replace("minutes=10", "minutes=soon") + NOTES),
                           ("a section only inside a fence", line + NOTES.replace("## Friction\n- nothing\n", "```\n## Friction\n- nothing\n```\n"))):
            with self.subTest(name):
                self.anchor("add-item", text)
                self.assertEqual(self.closes(), 2)
        self.anchor("add-item", line + NOTES)
        self.assertEqual(self.closes(), 0)

    def test_an_anchor_that_is_not_committed_does_not_count(self):
        self.switch(dev=True)
        self.anchor("add-item", LINE.format(slug="add-item", when="2026-12-07T08:00+08:00", m=10) + NOTES, commit=False)
        self.assertEqual(self.closes(), 2)

    def test_a_real_close_archives_the_anchor_with_its_card_and_passes(self):
        self.switch(dev=True)
        for key, value in (("user.email", "t@t"), ("user.name", "t"), ("commit.gpgsign", "false")):
            self.git("config", key, value)
        for slug, anchored in (("with-anchor", True), ("without-anchor", False)):
            self.card("dev", slug, "learn")
            if anchored:
                self.anchor(slug, LINE.format(slug=slug, when="2026-12-07T08:00+08:00", m=10) + NOTES)
            self.assertEqual(self.after()[0], 0)
            done = subprocess.run(["spacedock", "merge", "guard", slug, "--verdict", "passed", "--workflow-dir", "docs/dev"],
                                  cwd=self.root, capture_output=True, text=True)
            self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
            self.assertEqual((self.root / "docs/dev/_archive" / slug / "learning.md").is_file(), anchored)
            self.assertEqual(self.after()[0], 0 if anchored else 2)
        self.assertEqual(self.listed(), (1, {"docs/dev/without-anchor"}))

    def test_a_plan_is_refused_without_its_anchor_and_filed_with_it(self):
        self.switch(dev=True, plan=True)
        self.assertEqual(self.after()[0], 0)
        self.assertEqual(self.closes("plan", "a-plan", "filed"), 2)
        self.card("plan", "a-plan", "filed", "2026-12-07T00:00:00Z")
        self.assertEqual(self.after()[0], 2)
        self.assertEqual(self.listed()[1], {"docs/plan/a-plan"})
        self.anchor("a-plan", NOTES.replace("## Next time\n- nothing\n\n", ""), workflow="plan")
        self.assertEqual(self.closes("plan", "a-plan", "filed"), 2)
        self.anchor("a-plan", NOTES, workflow="plan")
        self.assertEqual(self.closes("plan", "a-plan", "filed"), 0)
        self.assertEqual(self.after()[0], 0)
        self.assertEqual(self.listed()[1], set())

    def test_with_anchor_off_a_workflow_keeps_the_proof_it_had(self):
        self.switch(dev=False, plan=True)
        self.anchor("add-item", LINE.format(slug="add-item", when="2026-12-07T08:00+08:00", m=10) + NOTES)
        self.assertEqual(self.after()[0], 0)
        self.assertEqual(self.closes(), 2)
        self.card("dev", "add-item", "done", "2026-12-07T00:00:00Z")
        self.assertEqual(self.after()[0], 2)
        self.assertEqual(self.listed(), (1, {"docs/dev/add-item"}))
        self.book(ROW.format(slug="add-item", m=10))
        self.assertEqual(self.closes(), 0)
        self.assertEqual(self.after()[0], 0)
        self.assertEqual(self.listed(), (0, set()))

    def test_without_the_switch_a_plan_is_not_judged(self):
        self.assertEqual(self.after()[0], 0)
        self.assertEqual(self.closes("plan", "a-plan", "filed"), 0)
        self.card("plan", "a-plan", "filed", "2026-12-07T00:00:00Z")
        self.assertEqual(self.after()[0], 0)
        self.assertEqual(self.listed(), (0, set()))
        self.switch(dev=True, plan=False)
        self.assertEqual(self.closes("plan", "a-plan", "filed"), 0)
        self.assertEqual(self.listed(), (0, set()))

    def test_a_settings_file_that_cannot_be_read_turns_nothing_on(self):
        self.switch(dev=True)
        self.anchor("add-item", LINE.format(slug="add-item", when="2026-12-07T08:00+08:00", m=10) + NOTES)
        self.assertEqual(self.closes(), 0)
        (self.root / ".delegated-engineering.yaml").write_text("extensions: [anchor\n")
        self.assertEqual(self.closes(), 2)

    def test_check_holds_to_the_anchor_only_cards_completed_after_the_switch(self):
        self.card("dev", "old-learned", "done", "2026-12-05T00:00:00Z")
        self.card("dev", "old-unlearned", "done", "2026-12-05T00:00:00Z")
        self.card("plan", "old-plan", "filed", "2026-12-05T00:00:00Z")
        self.book(ROW.format(slug="old-learned", m=10))
        self.switch(dev=True, plan=True)
        self.card("dev", "new-task", "done", "2026-12-07T00:00:00Z")
        self.card("dev", "new-learned-the-old-way", "done", "2026-12-07T00:00:00Z")
        self.card("plan", "new-plan", "filed", "2026-12-07T00:00:00Z")
        self.book(ROW.format(slug="new-learned-the-old-way", m=10))
        self.assertEqual(self.listed(), (1, {"docs/dev/old-unlearned", "docs/dev/new-task",
                                             "docs/dev/new-learned-the-old-way", "docs/plan/new-plan"}))

    def test_the_anchor_is_read_from_a_state_checkout_and_from_a_worker(self):
        self.switch(dev=True)
        state = Checkouts.split(self)
        self.commit("open", card="add-item.md", where=state)
        worker = Checkouts.worker(self)
        self.assertEqual(self.after(cwd=worker)[0], 0)
        (state / "add-item.md").write_text(CARD.replace("status: review", "status: done"))
        self.commit("close", card="add-item.md", where=state)
        self.assertEqual(self.after(cwd=worker)[0], 2)
        edit = {"tool_name": "Edit", "tool_input": {"file_path": str(state / "add-item.md"), "new_string": "status: done"}}
        self.assertEqual(self.guard(**edit), 2)
        (state / "add-item").mkdir()
        (state / "add-item/learning.md").write_text(LINE.format(slug="add-item", when="2026-12-07T08:00+08:00", m=10) + NOTES)
        self.assertEqual(self.guard(**edit), 2, "an anchor on disk only")
        self.commit("anchor", card="add-item/learning.md", where=state)
        self.assertEqual(self.guard(**edit), 0)
        self.assertEqual(self.after(cwd=worker)[0], 0)


class AnchorCutover(Anchored):
    def on(self, when):
        return {"GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when}

    def test_f1_a_merge_counts_at_its_own_time_and_a_comment_lists_nothing(self):
        self.git("checkout", "-q", "-b", "enable")
        self.switch("2026-12-10T10:00:00Z", dev=True, plan=True)
        self.git("checkout", "-q", "main")
        self.card("dev", "mid-task", "done", "2026-12-10T12:00:00Z")
        self.card("plan", "mid-plan", "filed", "2026-12-10T12:00:00Z")
        self.book(ROW.format(slug="mid-task", m=10))
        self.git("merge", "-q", "--no-ff", "enable", "-m", "merge enable", env=self.on("2026-12-10T15:00:00Z"))
        self.assertEqual(self.listed(), (0, set()))
        (self.root / ".delegated-engineering.yaml").write_text(
            "version: 0.0.0\nstate: $inline\nextensions:\n  dev: [progress] # anchor later\n  plan: [progress]\n")
        self.git("add", "-A")
        self.commit("a comment about anchor", "2026-12-11T10:00:00Z")
        self.card("dev", "dec11-task", "done", "2026-12-11T12:00:00Z")
        self.book(ROW.format(slug="dec11-task", m=10))
        self.assertEqual(self.listed(), (0, set()))

    def test_f2_an_old_card_passes_before_the_switch_reaches_the_trunk(self):
        self.card("dev", "old-task", "done", "2026-12-02T12:00:00Z")
        self.card("plan", "old-plan", "filed", "2026-12-02T12:00:00Z")
        self.book(ROW.format(slug="old-task", m=10))
        self.git("checkout", "-q", "-b", "enable")
        self.switch("2026-12-10T10:00:00Z", dev=True, plan=True)
        self.assertEqual(self.listed(), (0, set()))
        self.card("dev", "neither", "done", "2026-12-02T12:00:00Z")
        self.assertEqual(self.listed(), (1, {"docs/dev/neither"}))

    def test_f3_a_date_alone_is_judged_the_same_in_every_time_zone(self):
        self.switch("2026-12-15T09:00:00+08:00", dev=True, plan=True)
        self.card("dev", "same-day", "done", "2026-12-15")
        self.anchor("same-day", LINE.format(slug="same-day", when="2026-12-15T14:00+08:00", m=10) + NOTES)
        self.card("plan", "same-day-plan", "filed", "2026-12-15")
        seen = {zone: self.learn("check", ".", env={"TZ": zone}) for zone in ("Asia/Taipei", "America/New_York")}
        self.assertEqual(seen["Asia/Taipei"], seen["America/New_York"])
        self.assertEqual(seen["Asia/Taipei"][0], 0, seen)

    def test_f4_writing_the_anchor_itself_is_not_a_close(self):
        self.switch(dev=True)
        text = LINE.format(slug="my-task", when="2026-12-07T08:00+08:00", m=10) + \
            "## Friction\nEdit wrote:\n```yaml\nstatus: done\n```\n\n" + "".join(f"## {t}\n- nothing\n\n" for t in SECTIONS[1:])
        path = str(self.root / "docs/dev/my-task/learning.md")
        self.assertEqual(self.guard(tool_name="Write", tool_input={"file_path": path, "content": text}), 0)

    def test_f5_an_anchor_numbers_cannot_read_is_not_a_close_proof(self):
        self.switch(dev=True)
        self.card("dev", "q-task", "done", "2026-12-07T10:00:00Z")
        self.anchor("q-task", "> Private note\n" + LINE.format(slug="q-task", when="2026-12-07T10:00+08:00", m=10) + NOTES)
        self.assertEqual(self.listed(), (1, {"docs/dev/q-task"}))
        self.assertEqual(self.learn("numbers", "LEARNING.md")[0], 1)

    def test_f6_after_lets_a_task_closed_before_the_switch_prove_itself_by_its_entry(self):
        self.assertEqual(self.after()[0], 0)
        self.card("dev", "pre-task", "done", "2026-12-05T12:00:00Z")
        self.assertEqual(self.after()[0], 2)
        self.switch("2026-12-10T10:00:00Z", dev=True)
        self.book(ROW.format(slug="pre-task", m=10))
        self.assertEqual(self.listed(), (0, set()))
        self.assertEqual(self.after()[0], 0)


class AnchorNumbers(Anchored):
    def read(self, *since):
        code, out = self.learn("numbers", "LEARNING.md", *since)
        return code, re.findall(r"^  (\S+) ", out, re.M), out

    def test_two_anchors_read_as_the_same_two_entries_in_the_book(self):
        self.switch(dev=True)
        rows = [("first", "2026-12-07T08:00+08:00", 30), ("second", "2026-12-08T08:00+08:00", 90)]
        for slug, when, m in reversed(rows):
            self.anchor(slug, LINE.format(slug=slug, when=when, m=m) + NOTES, archived=slug == "first")
        code, keys, from_anchors = self.read()
        self.assertEqual((code, keys), (0, ["docs/dev/first", "docs/dev/second"]), from_anchors)
        self.git("rm", "-rq", "docs/dev/second", "docs/dev/_archive/first")
        for slug, when, m in rows:
            self.book(LINE.format(slug=slug, when=when, m=m) + "Hurt: nothing\nSkipped: nothing\n\n")
        self.assertEqual(self.read()[2], from_anchors)

    def test_a_baseline_in_the_book_still_reads_the_anchors_after_it(self):
        self.switch(dev=True)
        for n in range(2):
            self.book(ROW.format(slug=f"base-{n}", m=100))
        self.anchor("later", LINE.format(slug="later", when="2026-12-09T08:00+08:00", m=5) + NOTES)
        self.anchor("sooner", LINE.format(slug="sooner", when="2026-12-08T08:00+08:00", m=7) + NOTES)
        self.anchor("base-1", LINE.format(slug="base-1", when="2026-12-08T09:00+08:00", m=1) + NOTES)
        self.assertEqual(self.read("--since", "docs/dev/base-1")[:2], (0, ["docs/dev/sooner", "docs/dev/later"]))
        self.assertEqual(self.read("--since", "docs/dev/sooner")[:2], (0, ["docs/dev/later"]))
        self.assertEqual(self.read()[1], ["docs/dev/base-0", "docs/dev/base-1", "docs/dev/sooner", "docs/dev/later"])

    def test_an_anchor_whose_numbers_line_cannot_be_read_fails_the_readout(self):
        self.switch(dev=True)
        self.anchor("good", LINE.format(slug="good", when="2026-12-08T08:00+08:00", m=7) + NOTES)
        self.assertEqual(self.read()[0], 0)
        self.anchor("bad", NOTES)
        self.assertEqual(self.read()[:2], (1, ["docs/dev/good"]))

    def test_with_anchor_off_the_anchors_are_not_read(self):
        self.switch(dev=False)
        self.anchor("stray", LINE.format(slug="stray", when="2026-12-08T08:00+08:00", m=7) + NOTES)
        self.assertEqual(self.read()[:2], (0, []))


class NumbersLine(Anchored):
    """The numbers line read from review cards shaped like the two the old line got wrong."""

    def numbers(self, review, reply):
        (self.root / "docs/review/pr-1.md").write_text(review)
        bin_dir = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, bin_dir, True)
        (bin_dir / "git").write_text(f"#!/bin/sh\nexec {shutil.which('git')} \"$@\"\n")
        (bin_dir / "spacedock").write_text(f"#!/bin/sh\nPATH={os.environ['PATH']} exec {shutil.which('spacedock')} \"$@\"\n")
        (bin_dir / "gh").write_text(f"#!/bin/sh\necho \"$@\" >> {bin_dir}/calls\necho '{reply}'\n")
        for tool in bin_dir.iterdir():
            tool.chmod(0o755)
        code, out = self.learn("entry", "docs/dev", "add-item", env={"PATH": str(bin_dir)})
        self.assertEqual(code, 0, out)
        asked = (bin_dir / "calls").read_text().split()[:3]
        return asked, {name: value for name, value in re.findall(r"\b(pr|merge|findings|fixed|declined)=(\S+)", out.splitlines()[0])}

    def test_repair_rows_are_not_findings_and_the_pull_request_comes_from_the_review_card(self):
        review = ("---\ntitle: r\npr: 41\ntask: add-item\nstatus: closed\nverdict: PASSED\n---\n\n## Findings\n\n"
                  "F1 | high | blocks | a.py:3 | loses a name | read it whole | disposition: fix\n"
                  "F2 | medium | blocks | a.py:9 | drops a line | keep the count | disposition: fix\n"
                  "F3 | medium | blocks | pr-body:4 | names a scratch file | drop it | disposition: fix\n\n"
                  "F4 | reviewer | note | a.py:7 | a rare name is not matched | round 2 case | disposition: decline (known limit)\n\n"
                  "## Repair (round 1)\n\nF1 | fixed in abc1234 | reads whole names\nF2 | fixed in abc1234 | keeps the count\n"
                  "F3 | fixed in the body | the line is gone\n")
        asked, read = self.numbers(review, '{"mergedAt": "2026-12-06T11:00:00+08:00", "mergeCommit": {"oid": "fedcba9"}}')
        self.assertEqual(asked, ["pr", "view", "41"])
        self.assertEqual(read, {"pr": "41", "merge": "fedcba9", "findings": "4", "fixed": "3", "declined": "1"})

    def test_a_disposition_inside_the_last_cell_is_read_and_an_unmerged_pull_request_has_no_merge(self):
        review = ("---\ntitle: r\npr: 57\ntask: add-item\nverdict: PASSED\nstatus: closed\n---\n\n## Findings\n\n### Round 1\n\n"
                  "F1 | Note | `docs/a.md:9` still says the old sentence. Cases: none | The gap is between two pages. "
                  "disposition: decline (outside the pull request's purpose)\n")
        asked, read = self.numbers(review, '{"mergedAt": null, "mergeCommit": null}')
        self.assertEqual(asked, ["pr", "view", "57"])
        self.assertEqual(read, {"pr": "57", "merge": "unknown", "findings": "1", "fixed": "0", "declined": "1"})

    def test_a_finding_restated_in_a_later_round_counts_once_with_its_last_disposition(self):
        review = ("---\ntitle: r\npr: 9\ntask: add-item\nstatus: closed\nfindings: 2\n---\n\n## Findings\n\n"
                  "F1 | reviewer | bug | a.py:3 | x | disposition?\nF2 | reviewer | bug | a.py:4 | y | fix\n\n### Round 2\n\n"
                  "F1 | reviewer | bug | a.py:3 | x, still there | declined: preference\n")
        read = self.numbers(review, "{}")[1]
        self.assertEqual(read, {"pr": "9", "merge": "unknown", "findings": "2", "fixed": "1", "declined": "1"})

    def test_the_task_cards_own_pull_request_comes_first(self):
        (self.root / "docs/dev/add-item.md").write_text(CARD.replace("pr:\n", "pr: 12\n"))
        asked, read = self.numbers(REVIEW.replace("task: add-item", "task: add-item\npr: 41"), "{}")
        self.assertEqual((asked, read["pr"]), (["pr", "view", "12"], "12"))


if __name__ == "__main__":
    unittest.main()

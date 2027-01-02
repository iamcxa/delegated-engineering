"""The close cleanup, run against a throwaway repository, its bare remote and a throwaway temporary directory."""
import importlib.util
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "close_cleanup.py"


PAGE = "---\nentity-type: task\nid-style: slug\nstate: {state}\nstages:\n  states:\n    - name: scope\n    - name: done\n---\npage\n"


def card(status, extra=""):
    return f"---\ntitle: t\nstatus: {status}\n{extra}---\n\n## Scope\n"


@unittest.skipUnless(shutil.which("spacedock"), "needs the spacedock command on PATH")
class Fixture(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.origin = self.tmp / "origin.git"
        self.repo = self.tmp / "repo"
        self.scratch = self.tmp / "scratch"
        self.scratch.mkdir()
        self.g(self.tmp, "init", "-q", "--bare", "-b", "main", str(self.origin))
        self.g(self.tmp, "clone", "-q", str(self.origin), str(self.repo))
        (self.repo / "docs/dev").mkdir(parents=True)
        (self.repo / "docs/dev/README.md").write_text(PAGE.format(state="$inline"))
        (self.repo / "docs/dev/alpha.md").write_text(card("done"))
        self.commit(self.repo, "seed")
        self.g(self.repo, "push", "-q", "origin", "main")
        self.g(self.repo, "remote", "set-head", "origin", "main")

    def g(self, where, *args):
        base = ["git", "-C", str(where), "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]
        return subprocess.run([*base, *args], capture_output=True, text=True, check=True).stdout

    def commit(self, where, message, name="f.txt"):
        (Path(where) / name).write_text(message + "\n")
        self.g(where, "add", "-A")
        self.g(where, "commit", "-q", "-m", message)

    def worktree(self, branch, pushed=True):
        path = self.tmp / f"wt-{branch}"
        self.g(self.repo, "worktree", "add", "-q", "-b", branch, str(path))
        self.commit(path, f"work on {branch}", name=f"{branch}.txt")
        if pushed:
            self.g(path, "push", "-q", "origin", branch)
        return path

    def clone(self, name, pushed=True, dirty=False):
        path = self.scratch / name
        self.g(self.tmp, "clone", "-q", str(self.origin), str(path))
        if not pushed:
            self.commit(path, "local only", name="local.txt")
        if dirty:
            (path / "wip.txt").write_text("wip\n")
        return path

    def run_cmd(self, slug, *args, cwd=None):
        done = subprocess.run(
            [sys.executable, str(SCRIPT), slug, "--repo", str(self.repo), "--tmp", str(self.scratch), *args],
            capture_output=True, text=True, cwd=cwd or self.tmp)
        return done


class Worktrees(Fixture):
    def test_a_clean_pushed_worktree_and_branch_are_removed_only_when_asked(self):
        path = self.worktree("beta")
        listed = self.run_cmd("beta")
        self.assertEqual(listed.returncode, 0, listed.stderr)
        self.assertTrue(path.is_dir())
        self.assertIn("would remove worktree", listed.stdout)
        done = self.run_cmd("beta", "--remove")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse(path.exists())
        self.assertNotIn("beta", self.g(self.repo, "branch", "--list", "beta"))
        self.assertIn("removed  branch beta", done.stdout)

    def test_a_worktree_with_an_unpushed_commit_is_kept_and_named(self):
        path = self.worktree("beta", pushed=False)
        done = self.run_cmd("beta", "--remove")
        self.assertTrue(path.is_dir())
        self.assertIn("kept     worktree wt-beta: commits not pushed", done.stdout.replace(str(self.tmp) + "/", ""))
        self.assertIn("kept     branch beta: a worktree still has it checked out", done.stdout)
        self.assertIn("beta", self.g(self.repo, "branch", "--list", "beta"))

    def test_a_worktree_with_uncommitted_or_untracked_files_is_kept_and_named(self):
        path = self.worktree("beta")
        (path / "wip.txt").write_text("wip\n")
        done = self.run_cmd("beta", "--remove")
        self.assertTrue((path / "wip.txt").exists())
        self.assertIn("uncommitted or untracked files", done.stdout)
        tracked = self.worktree("gamma")
        (tracked / "gamma.txt").write_text("changed\n")
        self.assertIn("uncommitted or untracked files", self.run_cmd("gamma", "--remove").stdout)
        self.assertEqual((tracked / "gamma.txt").read_text(), "changed\n")

    def test_a_branch_another_open_task_names_is_kept_and_named(self):
        path = self.worktree("beta")
        (self.repo / "docs/dev/delta.md").write_text(card("build", "worktree: .worktrees/beta\n"))
        done = self.run_cmd("beta", "--remove")
        self.assertTrue(path.is_dir())
        self.assertIn("open task delta names it", done.stdout)
        self.assertIn("beta", self.g(self.repo, "branch", "--list", "beta"))

    def test_a_closed_task_that_names_the_branch_does_not_hold_it(self):
        self.worktree("beta")
        (self.repo / "docs/dev/delta.md").write_text(card("done", "worktree: .worktrees/beta\n"))
        self.run_cmd("beta", "--remove")
        self.assertEqual(self.g(self.repo, "branch", "--list", "beta"), "")

    def test_a_task_still_before_learn_keeps_everything(self):
        path = self.worktree("beta")
        (self.repo / "docs/dev/beta.md").write_text(card("build"))
        done = self.run_cmd("beta", "--remove")
        self.assertTrue(path.is_dir())
        self.assertIn("its card is at build, before learn", done.stdout)

    def test_the_command_does_not_remove_the_folder_it_runs_in(self):
        path = self.worktree("beta")
        done = self.run_cmd("beta", "--remove", cwd=path)
        self.assertTrue(path.is_dir())
        self.assertIn("this command runs inside it", done.stdout)

    def test_the_trunk_is_never_removed(self):
        done = self.run_cmd("main", "--remove")
        self.assertIn("main", self.g(self.repo, "branch", "--list", "main"))
        self.assertIn("kept     branch main", done.stdout)


class SquashCleanup(Fixture):
    def squash(self):
        path = self.worktree("beta")
        branch_head = self.g(path, "rev-parse", "HEAD").strip()
        self.g(self.origin, "update-ref", "refs/pull/7/head", branch_head)
        self.g(self.repo, "merge", "--squash", "beta")
        self.g(self.repo, "commit", "-q", "-m", "squash")
        self.g(self.repo, "push", "-q", "origin", "main", ":beta")
        return path

    def check_result(self, path, done, removed):
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertEqual(path.exists(), not removed, done.stdout)
        self.assertEqual(bool(self.g(self.repo, "branch", "--list", "beta").strip()), not removed, done.stdout)
        if removed:
            self.assertIn("removed  worktree", done.stdout)
            self.assertIn("removed  branch beta", done.stdout)
        else:
            self.assertIn("commits not pushed", done.stdout)

    def test_squash_with_pr_removes_worktree_and_branch(self):
        path = self.squash()
        self.check_result(path, self.run_cmd("beta", "--remove", "--pr", "7"), True)

    def test_squash_without_pr_keeps_worktree_and_branch(self):
        path = self.squash()
        self.check_result(path, self.run_cmd("beta", "--remove"), False)

    def test_unpushed_branch_is_kept_with_pr(self):
        self.g(self.origin, "update-ref", "refs/pull/7/head", self.g(self.repo, "rev-parse", "main").strip())
        path = self.worktree("beta", pushed=False)
        self.check_result(path, self.run_cmd("beta", "--remove", "--pr", "7"), False)

    def test_squash_clone_folder_requires_pr(self):
        self.squash()
        folder = self.scratch / "de-beta"
        self.g(self.tmp, "clone", "-q", "-b", "beta", str(self.repo), str(folder))
        self.g(folder, "remote", "set-url", "origin", str(self.origin))
        without = self.run_cmd("beta", "--remove")
        self.assertEqual(without.returncode, 0, without.stdout + without.stderr)
        self.assertTrue(folder.is_dir(), without.stdout)
        self.assertIn("has commits not pushed", without.stdout)
        with_pr = self.run_cmd("beta", "--remove", "--pr", "7")
        self.assertEqual(with_pr.returncode, 0, with_pr.stdout + with_pr.stderr)
        self.assertFalse(folder.exists(), with_pr.stdout)
        self.assertIn("removed  folder", with_pr.stdout)

    def test_commit_after_pull_request_head_is_kept(self):
        path = self.squash()
        self.commit(path, "later", name="later.txt")
        self.check_result(path, self.run_cmd("beta", "--remove", "--pr", "7"), False)

    def test_merge_commit_still_removes_worktree_and_branch(self):
        path = self.worktree("beta")
        self.g(self.repo, "merge", "-q", "--no-ff", "-m", "merge", "beta")
        self.g(self.repo, "push", "-q", "origin", "main", ":beta")
        self.check_result(path, self.run_cmd("beta", "--remove", "--pr", "7"), True)


class Remote(Fixture):
    def refs(self, where):
        return self.g(where, "for-each-ref", "--format=%(refname) %(objectname)")

    def test_the_remote_is_never_written_in_either_mode(self):
        self.worktree("beta")
        self.g(self.repo, "merge", "-q", "--no-ff", "-m", "merge", "beta")
        self.g(self.repo, "push", "-q", "origin", "main")
        self.worktree("gamma")
        self.g(self.repo, "tag", "t1")
        self.g(self.repo, "push", "-q", "origin", "t1")
        before = self.refs(self.origin)
        for flags in ((), ("--remove",)):
            self.run_cmd("beta", *flags)
            self.run_cmd("gamma", *flags)
            self.assertEqual(self.refs(self.origin), before)

    def test_a_remote_branch_still_there_is_listed_as_kept_and_absent_prints_nothing(self):
        self.worktree("beta")
        out = self.run_cmd("beta", "--remove").stdout
        self.assertRegex(out, r"kept     remote branch origin/beta: GitHub deletes a branch merged")
        self.assertNotIn("origin/gamma", self.run_cmd("gamma", "--remove").stdout)

    def test_list_only_leaves_local_refs_fetch_head_and_submodules_unchanged(self):
        self.worktree("beta")
        sub = self.tmp / "sub.git"
        self.g(self.tmp, "init", "-q", "--bare", "-b", "main", str(sub))
        seed = self.tmp / "subseed"
        self.g(self.tmp, "clone", "-q", str(sub), str(seed))
        self.commit(seed, "s")
        self.g(seed, "push", "-q", "origin", "main")
        subprocess.run(["git", "-C", str(self.repo), "-c", "protocol.file.allow=always", "submodule", "add", "-q", str(sub), "sm"],
                       check=True, capture_output=True)
        self.g(self.repo, "commit", "-q", "-m", "sm")
        self.g(self.repo, "config", "fetch.recurseSubmodules", "true")
        self.g(self.repo, "config", "fetch.prune", "true")
        self.g(self.repo, "update-ref", "refs/remotes/origin/stale", "HEAD")
        watched = (self.repo, self.repo / "sm")
        before = [self.refs(w) for w in watched]
        fetch_head = [(w / ".git").is_file() or (w / ".git/FETCH_HEAD").exists() for w in watched]
        self.run_cmd("beta")
        self.assertEqual([self.refs(w) for w in watched], before)
        self.assertFalse((self.repo / ".git/FETCH_HEAD").exists())
        self.assertFalse(list((self.repo / ".git/modules").rglob("FETCH_HEAD")))
        self.assertEqual(fetch_head, [(w / ".git").is_file() or (w / ".git/FETCH_HEAD").exists() for w in watched])

    def test_a_commit_only_on_a_remote_tip_not_present_locally_is_kept(self):
        path = self.worktree("beta", pushed=False)
        other = self.clone("other")
        self.g(other, "fetch", "-q", str(path), "beta")
        self.g(other, "checkout", "-q", "-b", "beta", "FETCH_HEAD")
        self.commit(other, "on top", name="top.txt")
        self.g(other, "push", "-q", "origin", "beta")
        tip = self.g(self.origin, "rev-parse", "beta").strip()
        self.assertNotEqual(subprocess.run(["git", "-C", str(self.repo), "cat-file", "-e", tip]).returncode, 0)
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue(path.is_dir(), out)
        self.assertIn("commits not pushed", out)
        self.assertIn("beta", self.g(self.repo, "branch", "--list", "beta"))

    def test_a_partial_clone_never_fetches_a_missing_tip_and_keeps_the_item(self):
        self.g(self.origin, "config", "uploadpack.allowFilter", "true")
        self.g(self.origin, "config", "uploadpack.allowAnySHA1InWant", "true")
        shutil.rmtree(self.repo)
        self.g(self.tmp, "clone", "-q", "--filter=blob:none", self.origin.as_uri(), str(self.repo))
        path = self.worktree("beta", pushed=False)
        other = self.clone("other")
        self.g(other, "fetch", "-q", str(path), "beta")
        self.g(other, "checkout", "-q", "-b", "beta", "FETCH_HEAD")
        self.commit(other, "on top", name="top.txt")
        self.g(other, "push", "-q", "origin", "beta")
        tip = self.g(self.origin, "rev-parse", "beta").strip()
        offline = dict(os.environ, GIT_NO_LAZY_FETCH="1")
        missing = ["git", "-C", str(self.repo), "cat-file", "-e", tip]
        self.assertNotEqual(subprocess.run(missing, env=offline).returncode, 0)
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue(path.is_dir(), out)
        self.assertNotEqual(subprocess.run(missing, env=offline).returncode, 0)

    def test_a_local_replace_graft_does_not_make_an_unpushed_commit_look_pushed(self):
        path = self.worktree("beta", pushed=False)
        beta = self.g(path, "rev-parse", "HEAD").strip()
        main = self.g(self.repo, "rev-parse", "main").strip()
        self.g(self.repo, "replace", "--graft", main, beta)
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue(path.is_dir(), out)
        self.assertIn("beta", self.g(self.repo, "branch", "--list", "beta"))

    def race(self, in_worktree):
        path = self.worktree("beta")
        if not in_worktree:
            self.g(self.repo, "worktree", "remove", str(path))
        seen, release = self.tmp / "seen", self.tmp / "release"
        helper = self.tmp / "uploadpack.sh"
        helper.write_text(f"#!/bin/sh\n: > {seen}\nwhile test ! -e {release}; do sleep 0.02; done\nexec git upload-pack \"$@\"\n")
        helper.chmod(0o700)
        self.g(self.repo, "config", "remote.origin.uploadpack", str(helper))
        proc = subprocess.Popen([sys.executable, str(SCRIPT), "beta", "--repo", str(self.repo), "--tmp", str(self.scratch), "--remove"],
                                cwd=self.tmp, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        try:
            for _ in range(400):
                if seen.exists():
                    break
                time.sleep(0.02)
            self.assertTrue(seen.exists())
            if in_worktree:
                self.commit(path, "local only", name="late.txt")
                late = self.g(path, "rev-parse", "HEAD").strip()
            else:
                late = self.g(self.repo, "commit-tree", "-p", "beta", "-m", "late", "beta^{tree}").strip()
                self.g(self.repo, "update-ref", "refs/heads/beta", late)
        finally:
            release.touch()
        out, _ = proc.communicate(timeout=30)
        self.assertEqual(self.g(self.repo, "rev-parse", "beta").strip(), late, out)
        return path, out

    def test_a_commit_made_on_the_branch_while_the_remote_is_read_keeps_the_branch(self):
        self.race(in_worktree=False)

    def test_a_commit_made_in_the_worktree_while_the_remote_is_read_keeps_it_and_the_branch(self):
        path, out = self.race(in_worktree=True)
        self.assertTrue(path.is_dir(), out)

    def test_a_remote_that_cannot_be_reached_removes_nothing(self):
        path = self.worktree("beta")
        self.g(self.repo, "remote", "set-url", "origin", str(self.tmp / "gone.git"))
        done = self.run_cmd("beta", "--remove")
        self.assertTrue(path.is_dir())
        self.assertIn("commits not pushed", done.stdout)
        self.assertIn("cannot reach the remote to check it", done.stdout)
        self.assertIn("beta", self.g(self.repo, "branch", "--list", "beta"))


class Folders(Fixture):
    def test_scratch_folders_of_the_slug_are_removed_and_others_left(self):
        (self.scratch / "de-beta").mkdir()
        (self.scratch / "de-beta/note.txt").write_text("x")
        (self.scratch / "de-beta-verify.AbC123").mkdir()
        (self.scratch / "de-beta.log").write_text("log")
        (self.scratch / "de-other").mkdir()
        (self.scratch / "de-betamax").mkdir()
        done = self.run_cmd("beta", "--remove")
        self.assertEqual(done.returncode, 0, done.stdout)
        self.assertEqual(sorted(p.name for p in self.scratch.iterdir()), ["de-betamax", "de-other"])

    def test_a_clone_with_an_unpushed_commit_or_uncommitted_work_keeps_its_folder(self):
        for name, kwargs in (("unpushed", {"pushed": False}), ("dirty", {"dirty": True})):
            folder = self.scratch / f"de-beta-{name}"
            folder.mkdir()
            shutil.move(str(self.clone(name, **kwargs)), str(folder / "clone"))
        done = self.run_cmd("beta", "--remove")
        self.assertTrue((self.scratch / "de-beta-unpushed/clone/local.txt").exists())
        self.assertTrue((self.scratch / "de-beta-dirty/clone/wip.txt").exists())
        self.assertIn("has commits not pushed, or no remote", done.stdout)
        self.assertIn("has uncommitted, untracked or ignored files", done.stdout)

    def test_a_clean_pushed_clone_is_removed_with_its_folder(self):
        folder = self.scratch / "de-beta-verify"
        folder.mkdir()
        shutil.move(str(self.clone("c")), str(folder / "clone"))
        self.run_cmd("beta", "--remove")
        self.assertFalse(folder.exists())

    def test_a_folder_of_a_longer_named_task_is_not_taken(self):
        (self.repo / "docs/dev/beta-two.md").write_text(card("build"))
        (self.scratch / "de-beta-two").mkdir()
        (self.scratch / "de-beta-two.XyZ").mkdir()
        (self.scratch / "de-beta-scratch").mkdir()
        done = self.run_cmd("beta", "--remove")
        self.assertEqual(sorted(p.name for p in self.scratch.iterdir()), ["de-beta-two", "de-beta-two.XyZ"])
        self.assertIn("belongs to task beta-two", done.stdout)

    def test_a_symbolic_link_is_not_followed_or_removed(self):
        outside = self.tmp / "outside"
        outside.mkdir()
        (outside / "keep.txt").write_text("keep")
        (self.scratch / "de-beta-link").symlink_to(outside)
        done = self.run_cmd("beta", "--remove")
        self.assertTrue((outside / "keep.txt").exists())
        self.assertIn("it is a symbolic link", done.stdout)

    def test_every_item_is_removed_or_named(self):
        self.worktree("beta", pushed=False)
        (self.scratch / "de-beta").mkdir()
        done = self.run_cmd("beta", "--remove")
        lines = [l for l in done.stdout.splitlines() if l.split(" ")[0] in ("removed", "kept", "FAILED")]
        self.assertEqual(len(lines), 3, done.stdout)
        self.assertNotIn("nothing left", done.stdout)

    def test_a_task_that_left_nothing_says_so(self):
        self.assertIn("nothing left on the machine", self.run_cmd("beta", "--remove").stdout)

    def test_the_output_carries_no_home_folder(self):
        self.worktree("beta", pushed=False)
        out = self.run_cmd("beta", "--remove").stdout
        self.assertNotIn(str(Path.home()), out)


class Reproductions(Fixture):
    """One test per way the review and the verify broke the command."""

    def in_folder(self, folder, name, **kwargs):
        d = self.scratch / folder
        d.mkdir()
        shutil.move(str(self.clone(name, **kwargs)), str(d / "clone"))
        return d

    def test_f1_f5_a_clone_on_pushed_main_with_an_unpushed_branch_is_kept(self):
        d = self.in_folder("de-beta-verify", "c")
        self.g(d / "clone", "checkout", "-q", "-b", "wip")
        self.commit(d / "clone", "only here", name="wip.txt")
        self.g(d / "clone", "checkout", "-q", "main")
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue((d / "clone/.git").exists(), out)
        self.assertIn("not pushed", out)

    def test_f2_an_ignored_uncommitted_file_keeps_its_clone(self):
        d = self.in_folder("de-beta-verify", "c")
        (d / "clone/.git/info/exclude").write_text("draft.txt\n")
        (d / "clone/draft.txt").write_text("my draft\n")
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue((d / "clone/draft.txt").exists(), out)
        self.assertIn("uncommitted", out)

    def test_f2_files_rebuilt_from_a_lockfile_do_not_hold_a_clone(self):
        d = self.in_folder("de-beta-verify", "c")
        (d / "clone/.git/info/exclude").write_text("node_modules/\n__pycache__/\n")
        for sub in ("node_modules", "__pycache__"):
            (d / "clone" / sub).mkdir()
            (d / "clone" / sub / "x.pyc").write_text("x")
        self.run_cmd("beta", "--remove")
        self.assertFalse(d.exists())

    def test_f9_an_ignored_plain_file_named_like_a_rebuilt_folder_keeps_its_clone(self):
        d = self.in_folder("de-beta-verify", "c")
        (d / "clone/.git/info/exclude").write_text("venv\n")
        (d / "clone/venv").write_text("my notes\n")
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue((d / "clone/venv").exists(), out)
        self.assertIn("uncommitted", out)

    def test_f2_a_stash_keeps_its_clone(self):
        d = self.in_folder("de-beta-verify", "c")
        (d / "clone/f.txt").write_text("changed\n")
        self.g(d / "clone", "stash", "push", "-q", "-m", "mine")
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue((d / "clone/.git").exists(), out)

    def test_f3_f6_an_open_task_naming_the_folder_by_full_path_keeps_it(self):
        d = self.scratch / "de-beta-shared"
        d.mkdir()
        for named in (str(d), str(d.resolve())):
            (self.repo / "docs/dev/gamma.md").write_text(card("build", f"worktree: {named}\n"))
            out = self.run_cmd("beta", "--remove").stdout
            self.assertTrue(d.is_dir(), out)
            self.assertIn("open task gamma names it", out)

    def test_f6_a_running_or_shared_agent_is_not_proposed_for_archive(self):
        listing = self.tmp / "agents.json"
        listing.write_text(json.dumps([
            {"id": "run1", "status": "running", "labels": {"task": "beta"}},
            {"id": "shared1", "status": "idle", "labels": {"task": "gamma", "pr": "42"}},
            {"id": "gone1", "status": "idle", "labels": {"task": "beta"}},
        ]))
        out = self.run_cmd("beta", "--agents", str(listing), "--pr", "42").stdout
        self.assertNotIn("archive  agent run1", out)
        self.assertNotIn("archive  agent shared1", out)
        self.assertIn("kept     agent run1", out)
        self.assertIn("kept     agent shared1", out)
        self.assertIn("archive  agent gone1", out)

    def test_f4_f7_a_worktree_the_closed_card_names_is_found_on_any_branch(self):
        path = self.worktree("other")
        (self.repo / "docs/dev/beta.md").write_text(card("done", f"worktree: {path}\n"))
        out = self.run_cmd("beta", "--remove").stdout
        self.assertNotIn("nothing left", out)
        self.assertFalse(path.exists(), out)

    def test_f7_a_detached_worktree_with_an_unpushed_commit_is_kept_and_named(self):
        path = self.tmp / "wt-detached"
        self.g(self.repo, "worktree", "add", "-q", "--detach", str(path))
        self.commit(path, "detached work", name="d.txt")
        (self.repo / "docs/dev/beta.md").write_text(card("done", f"worktree: {path}\n"))
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue(path.is_dir())
        self.assertNotIn("nothing left", out)
        self.assertIn("not on a branch", out)

    def test_a_detached_worktree_whose_commit_is_pushed_is_kept(self):
        path = self.tmp / "wt-detached"
        self.g(self.repo, "worktree", "add", "-q", "--detach", str(path), "main")
        (self.repo / "docs/dev/beta.md").write_text(card("done", f"worktree: {path}\n"))
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue(path.is_dir(), out)
        self.assertIn("not on a branch; a commit made in it could be lost", out)

    def test_a_commit_made_just_before_the_worktree_is_removed_stays_on_the_branch(self):
        path = self.worktree("beta")
        bindir, seen, release = self.tmp / "bin", self.tmp / "remove-called", self.tmp / "release-remove"
        bindir.mkdir()
        real = shutil.which("git")
        shim = bindir / "git"
        shim.write_text(f'#!/bin/sh\nif [ "$1" = -C ] && [ "$3" = worktree ] && [ "$4" = remove ]; then\n: > {seen}\n'
                        f'while test ! -e {release}; do sleep 0.02; done\nfi\nexec {real} "$@"\n')
        shim.chmod(0o700)
        proc = subprocess.Popen([sys.executable, str(SCRIPT), "beta", "--repo", str(self.repo), "--tmp", str(self.scratch), "--remove"],
                                cwd=self.tmp, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                                env=dict(os.environ, PATH=f"{bindir}{os.pathsep}{os.environ['PATH']}"))
        try:
            for _ in range(400):
                if seen.exists():
                    break
                time.sleep(0.02)
            self.assertTrue(seen.exists())
            self.commit(path, "late", name="late.txt")
            late = self.g(path, "rev-parse", "HEAD").strip()
        finally:
            release.touch()
        out, _ = proc.communicate(timeout=30)
        self.assertEqual(self.g(self.repo, "rev-parse", "refs/heads/beta").strip(), late, out)
        self.assertIn("kept     branch beta", out)

    def test_a_graft_file_does_not_make_an_unpushed_commit_look_pushed(self):
        path = self.worktree("beta", pushed=False)
        beta = self.g(path, "rev-parse", "HEAD").strip()
        main = self.g(self.repo, "rev-parse", "main").strip()
        (self.repo / ".git/info/grafts").write_text(f"{main} {beta}\n")
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue(path.is_dir(), out)
        self.assertIn("beta", self.g(self.repo, "branch", "--list", "beta"))

    @unittest.skipIf(os.getuid() == 0, "an unreadable file needs a non-root user")
    def test_a_clone_with_an_unreadable_branch_is_kept(self):
        d = self.in_folder("de-beta-verify", "c")
        clone = d / "clone"
        self.g(clone, "checkout", "-q", "-b", "wip")
        self.commit(clone, "only here", name="wip.txt")
        self.g(clone, "checkout", "-q", "main")
        ref = clone / ".git/refs/heads/wip"
        ref.chmod(0)
        self.addCleanup(ref.chmod, 0o644)
        out = self.run_cmd("beta", "--remove").stdout
        self.assertTrue((clone / ".git").exists(), out)
        self.assertIn("cannot be read", out)

    def test_f8_listing_writes_nothing_into_the_repository(self):
        self.worktree("beta")
        self.run_cmd("beta")
        self.assertFalse((self.repo / ".git/FETCH_HEAD").exists())


class Agents(Fixture):
    def test_agents_of_the_task_are_named_and_never_archived(self):
        listing = self.tmp / "agents.json"
        listing.write_text(json.dumps([
            {"id": "a1", "title": "build", "status": "idle", "labels": {"task": "beta"}},
            {"id": "a2", "title": "other", "status": "idle", "labels": {"task": "gamma"}},
            {"id": "a3", "title": "review", "status": "running", "labels": {"pr": "42"}},
            {"id": "a4", "title": "none", "status": "idle"},
        ]))
        out = self.run_cmd("beta", "--agents", str(listing), "--pr", "42").stdout
        self.assertIn("archive  agent a1", out)
        self.assertIn("kept     agent a3", out)
        self.assertNotIn("a2", out)
        self.assertNotIn("a4", out)

    def test_a_listing_with_no_agent_of_the_task_says_so(self):
        listing = self.tmp / "agents.json"
        listing.write_text(json.dumps({"agents": [{"id": "a2", "labels": {"task": "gamma"}}]}))
        self.assertIn("agents   none labelled", self.run_cmd("beta", "--agents", str(listing)).stdout)

    def test_without_a_listing_the_agents_are_said_unchecked(self):
        self.assertIn("agents   not checked", self.run_cmd("beta").stdout)


class SplitRoot(Fixture):
    """A workflow whose cards live in docs/dev/.spacedock-state, a worktree of its own branch."""

    def split(self, slug, status, extra=""):
        page = self.repo / "docs/dev/README.md"
        page.write_text(PAGE.format(state=".spacedock-state"))
        (self.repo / ".gitignore").write_text("docs/dev/.spacedock-state/\n")
        self.g(self.repo, "rm", "-q", "docs/dev/alpha.md")
        self.g(self.repo, "add", "-A")
        self.g(self.repo, "commit", "-q", "-m", "split")
        self.state = self.repo / "docs/dev/.spacedock-state"
        empty = self.g(self.repo, "hash-object", "-t", "tree", "/dev/null").strip()
        seed = self.g(self.repo, "commit-tree", empty, "-m", "seed").strip()
        self.g(self.repo, "worktree", "add", "-q", "-b", "spacedock-state/dev", str(self.state), seed)
        (self.state / f"{slug}.md").write_text(card(status, extra))
        self.g(self.state, "add", "-A")
        self.g(self.state, "commit", "-q", "-m", "card")

    def test_a_card_in_the_state_checkout_keeps_its_open_task_worktree_and_the_checkout_stays(self):
        path = self.worktree("beta")
        self.split("beta", "build")
        done = self.run_cmd("beta", "--remove")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("its card is at build, before learn", done.stdout)
        self.assertTrue(path.is_dir())
        self.assertTrue(self.state.is_dir())

    def test_an_open_folder_card_keeps_its_open_task_worktree(self):
        path = self.worktree("beta")
        self.split("beta", "build")
        (self.state / "beta").mkdir()
        self.g(self.state, "mv", "beta.md", "beta/index.md")
        self.g(self.state, "commit", "-q", "-m", "folder card")
        done = self.run_cmd("beta", "--remove")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("its card is at build, before learn", done.stdout)
        self.assertTrue(path.is_dir())

    def test_a_nested_index_that_is_not_a_card_does_not_overwrite_the_open_card(self):
        self.split("alpha", "build")
        nested = self.state / "zeta/evidence/alpha"
        nested.mkdir(parents=True)
        (nested / "index.md").write_text("evidence\n")
        spec = importlib.util.spec_from_file_location("close_cleanup", SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.assertEqual(module.read_cards(self.repo)["alpha"][0], "build")

    def test_a_closed_card_in_the_state_checkout_lets_its_worktree_go_and_the_checkout_stays(self):
        path = self.worktree("beta")
        self.split("beta", "done")
        done = self.run_cmd("beta", "--remove")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse(path.exists())
        self.assertTrue((self.state / "beta.md").is_file())
        self.assertIn(".spacedock-state", self.g(self.repo, "worktree", "list"))

    def test_a_card_that_names_the_state_checkout_never_gets_it_removed(self):
        self.worktree("beta")
        self.split("beta", "done", "worktree: docs/dev/.spacedock-state\n")
        done = self.run_cmd("beta", "--remove")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertTrue(self.state.is_dir())
        self.assertNotIn("spacedock-state", done.stdout)

    def test_a_missing_state_checkout_exits_three(self):
        self.split("beta", "done")
        self.g(self.repo, "worktree", "remove", "--force", str(self.state))
        done = self.run_cmd("beta")
        self.assertEqual(done.returncode, 3)

    def test_a_quoted_declaration_with_no_checkout_exits_three(self):
        self.split("beta", "done")
        page = self.repo / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: .spacedock-state", "state: '.spacedock-state'"))
        self.g(self.repo, "worktree", "remove", "--force", str(self.state))
        done = self.run_cmd("beta")
        self.assertEqual(done.returncode, 3, done.stdout)

    def test_a_stale_inline_card_of_the_same_name_does_not_keep_a_closed_task(self):
        path = self.worktree("beta")
        self.split("beta", "done")
        (self.repo / "docs/dev/beta.md").write_text(card("build"))
        done = self.run_cmd("beta", "--remove")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse(path.exists())

    def test_under_inline_state_a_stray_state_folder_is_not_read(self):
        path = self.worktree("beta")
        (self.repo / "docs/dev/beta.md").write_text(card("done"))
        stray = self.repo / "docs/dev/.spacedock-state"
        stray.mkdir()
        (stray / "beta.md").write_text(card("build"))
        done = self.run_cmd("beta", "--remove")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertFalse(path.exists())


class Pages(Fixture):
    def test_the_printed_learn_and_review_page_commands_clean_their_task(self):
        (self.repo / "scripts").symlink_to(SCRIPT.parent)
        page = (ROOT / "workflows/dev/workflow/README.md").read_text()
        (self.repo / "docs/dev/README.md").write_text(page.replace("state: .spacedock-state", "state: $inline"))
        learn_text = subprocess.check_output(
            [sys.executable, "-B", str(ROOT / "bin/de"), "flow", "route", "dev", "learn"],
            cwd=self.repo, text=True,
        )
        review_text = (ROOT / "docs/review/README.md").read_text()
        for text, slug, number in ((learn_text, "beta", "41"), (review_text, "pr-42", "42")):
            with self.subTest(slug=slug):
                worktree = self.worktree(slug)
                listing = self.tmp / f"{slug} agents.json"
                listing.write_text(json.dumps([
                    {"id": "task-agent", "status": "idle", "labels": {"task": slug}},
                    {"id": "review-agent", "status": "idle", "labels": {"pr": number}},
                    {"id": "other-agent", "status": "idle", "labels": {"task": "other"}},
                ]))
                snippets = re.findall(r"`([^`\n]+)`", text)
                (recipe,) = [snippet for snippet in snippets if snippet.startswith("python3 ")
                             and Path(shlex.split(snippet)[1]).name == SCRIPT.name]
                if "<n>" not in recipe:
                    (extra,) = [snippet for snippet in snippets if snippet.startswith("--") and snippet.endswith(" <n>")]
                    recipe += " " + extra
                command = recipe.replace("<slug>", slug).replace("<n>", number)
                command = command.replace("<the Paseo agent listing>", shlex.quote(str(listing)))
                result = subprocess.run(
                    [*shlex.split(command), "--tmp", str(self.scratch)],
                    cwd=self.repo, capture_output=True, text=True, timeout=30,
                )
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                self.assertFalse(worktree.exists())
                self.assertEqual(self.g(self.repo, "branch", "--list", slug), "")
                reported = set(result.stdout.split())
                self.assertTrue({"task-agent", "review-agent"} <= reported, result.stdout)
                self.assertNotIn("other-agent", reported)


if __name__ == "__main__":
    unittest.main()

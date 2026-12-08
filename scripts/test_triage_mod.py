"""The triage mod's check, run as printed in the mod against a scratch workflow: what it finds new, and when it fails."""
import os
import re
import shutil
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MOD = ROOT / "workflows" / "dev" / "_mods" / "triage.md"
COPY = ROOT / "docs" / "dev" / "_mods" / "triage.md"
BLOCKS = re.findall(r"```bash\n(.*?)```", MOD.read_text(), re.S)
CHECK, SKILL_PATH = BLOCKS
CARD = "---\ntitle: {t}\nstatus: {s}\n---\n\n## Scope\n"
HAVE = shutil.which("spacedock") and shutil.which("jq")


class Scratch(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.root = Path(self.tmp).resolve()
        for name in ("dev", "plan"):
            page = (ROOT / "workflows" / name / "workflow" / "README.md").read_text()
            (self.root / "docs" / name).mkdir(parents=True)
            (self.root / "docs" / name / "README.md").write_text(page.replace("state: .spacedock-state", "state: $inline"))

    def card(self, workflow, slug, status):
        (self.root / "docs" / workflow / f"{slug}.md").write_text(CARD.format(t=slug, s=status))

    def report(self, seen):
        folder = self.root / "docs" / "dev" / "_triage"
        folder.mkdir(exist_ok=True)
        (folder / "latest.md").write_text(f"# Triage\n\nSeen: {seen}\n\n## Ready now\n")

    def check(self, path=None, **extra):
        env = dict(os.environ, PATH=path or os.environ["PATH"], **extra)
        done = subprocess.run(["bash", "-c", CHECK], cwd=self.root, env=env, capture_output=True, text=True)
        return done.returncode, done.stdout.split(), done.stderr


@unittest.skipUnless(HAVE, "needs the spacedock command and jq on PATH")
class Check(Scratch):
    def test_cards_with_no_report_are_all_new(self):
        self.card("dev", "one", "scope")
        self.card("plan", "p", "intent")
        self.assertEqual(self.check(), (0, ["dev/one", "plan/p"], ""))

    def test_nothing_new_when_the_report_names_every_open_card(self):
        self.card("dev", "one", "scope")
        self.card("plan", "p", "intent")
        self.report("dev/one plan/p")
        self.assertEqual(self.check(), (0, [], ""))

    def test_a_card_filed_after_the_report_is_new(self):
        self.card("dev", "one", "scope")
        self.report("dev/one")
        self.card("dev", "two", "scope")
        self.assertEqual(self.check(), (0, ["dev/two"], ""))

    def test_a_slug_that_only_starts_like_a_seen_one_is_new(self):
        self.card("dev", "star", "scope")
        self.card("dev", "star-map", "scope")
        self.report("dev/star-map")
        self.assertEqual(self.check()[1], ["dev/star"])

    def test_the_same_slug_in_the_other_workflow_is_new(self):
        self.card("plan", "one", "intent")
        self.report("dev/one")
        self.assertEqual(self.check()[1], ["plan/one"])

    def test_a_closed_card_that_the_report_names_is_not_new(self):
        self.report("dev/gone")
        self.assertEqual(self.check(), (0, [], ""))

    def test_a_repository_with_no_plan_workflow_is_read(self):
        shutil.rmtree(self.root / "docs" / "plan")
        self.card("dev", "one", "scope")
        self.assertEqual(self.check()[:2], (0, ["dev/one"]))


    def test_a_slug_with_a_space_is_one_card_not_two_words(self):
        self.card("dev", "old old", "scope")
        self.report("dev/old")
        out = subprocess.run(["bash", "-c", CHECK], cwd=self.root, capture_output=True, text=True).stdout
        self.assertEqual(out, "dev/old old\n")

    def test_a_terminal_card_not_yet_archived_is_not_open(self):
        self.card("dev", "done-but-not-moved", "done")
        self.card("plan", "filed-but-not-moved", "filed")
        self.card("dev", "open", "scope")
        self.report("dev/open")
        self.assertEqual(self.check(), (0, [], ""))

    def test_a_report_with_crlf_line_endings_is_read(self):
        self.card("dev", "old", "scope")
        self.report("dev/old")
        path = self.root / "docs/dev/_triage/latest.md"
        path.write_bytes(path.read_bytes().replace(b"\n", b"\r\n"))
        self.assertEqual(self.check(), (0, [], ""))

    def test_spacedock_bin_is_used_when_spacedock_is_not_on_path(self):
        self.card("dev", "one", "scope")
        bare = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, bare, True)
        for tool in ("bash", "sed", "tr", "awk", "jq", "cat"):
            os.symlink(shutil.which(tool), Path(bare) / tool)
        code, out, err = self.check(bare, SPACEDOCK_BIN=shutil.which("spacedock"))
        self.assertEqual((code, out), (0, ["dev/one"]), err)


@unittest.skipUnless(HAVE, "needs the spacedock command and jq on PATH")
class SplitRoot(Scratch):
    """docs/dev keeps its cards and its report in a state checkout: the check gives what it gives inline."""

    def git(self, *args):
        base = ["git", "-C", str(self.root), "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]
        return subprocess.run([*base, *args], capture_output=True, text=True, check=True).stdout

    def split(self):
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: $inline", "state: .spacedock-state"))
        (self.root / ".gitignore").write_text("docs/dev/.spacedock-state/\n")
        self.git("init", "-q", "-b", "main", ".")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "page")
        seed = self.git("commit-tree", self.git("hash-object", "-t", "tree", "/dev/null").strip(), "-m", "seed").strip()
        self.git("worktree", "add", "-q", "-b", "spacedock-state/dev", "docs/dev/.spacedock-state", seed)

    def test_cards_and_report_in_the_state_checkout_read_as_they_do_inline(self):
        self.split()
        state = self.root / "docs/dev/.spacedock-state"
        (state / "one.md").write_text(CARD.format(t="one", s="scope"))
        (state / "two.md").write_text(CARD.format(t="two", s="scope"))
        (state / "_triage").mkdir()
        (state / "_triage/latest.md").write_text("# Triage\n\nSeen: dev/one\n")
        self.assertEqual(self.check(), (0, ["dev/two"], ""))
        (state / "_triage/latest.md").write_text("# Triage\n\nSeen: dev/one dev/two\n")
        self.assertEqual(self.check(), (0, [], ""))

    def test_a_missing_state_checkout_is_a_failure_naming_state_init(self):
        self.split()
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        code, out, err = self.check()
        self.assertEqual((code, out), (2, []))
        self.assertIn("git clone -b spacedock-state/dev", err)

    def test_a_quoted_declaration_with_no_checkout_names_state_init(self):
        self.split()
        page = self.root / "docs/dev/README.md"
        page.write_text(page.read_text().replace("state: .spacedock-state", "state: '.spacedock-state'"))
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        code, out, err = self.check()
        self.assertEqual((code, out), (2, []))
        self.assertIn("git clone -b spacedock-state/dev", err)

    def test_under_split_root_a_stale_inline_report_and_card_are_ignored(self):
        self.split()
        state = self.root / "docs/dev/.spacedock-state"
        (state / "one.md").write_text(CARD.format(t="one", s="scope"))
        self.card("dev", "ghost", "scope")
        self.report("dev/one dev/ghost")
        self.assertEqual(self.check(), (0, ["dev/one"], ""))


@unittest.skipUnless(HAVE, "needs the spacedock command and jq on PATH")
class Inline(Scratch):
    def test_a_leftover_report_in_a_stray_state_folder_is_not_read(self):
        self.card("dev", "one", "scope")
        self.report("dev/one")
        stray = self.root / "docs/dev/.spacedock-state/_triage"
        stray.mkdir(parents=True)
        (stray / "latest.md").write_text("# Triage\n\nSeen: dev/one dev/two dev/three\n")
        self.card("dev", "two", "scope")
        self.assertEqual(self.check(), (0, ["dev/two"], ""))


@unittest.skipUnless(shutil.which("jq"), "needs jq on PATH")
class Failure(Scratch):
    def test_an_unreadable_workflow_is_a_failure_not_nothing_new(self):
        stub = self.root / "bin"
        stub.mkdir()
        (stub / "spacedock").write_text("#!/bin/sh\necho boom >&2\nexit 1\n")
        (stub / "spacedock").chmod(stub.stat().st_mode | stat.S_IXUSR)
        code, out, err = self.check(f"{stub}:{os.environ['PATH']}")
        self.assertEqual((code, out), (2, []))
        self.assertIn("triage check failed: docs/dev", err)


@unittest.skipUnless(shutil.which("jq"), "needs jq on PATH")
class BootAnswer(Scratch):
    def stub(self, body):
        stub = self.root / "bin"
        stub.mkdir()
        (stub / "spacedock").write_text("#!/bin/sh\n" + body)
        (stub / "spacedock").chmod(stub.stat().st_mode | stat.S_IXUSR)
        return f"{stub}:{os.environ['PATH']}"

    def test_a_boot_command_that_fails_is_a_failure_even_when_it_printed_a_folder(self):
        self.card("dev", "one", "scope")
        listing = "case \"$2\" in --boot) printf '%s' '{\"entity_dir\":\"docs/dev\",\"state_backend\":\"single-root\"}'; exit 1;; esac\n"
        code, out, err = self.check(self.stub(listing + "printf '%s' '{\"entities\":[{\"slug\":\"one\",\"status\":\"scope\"}]}'\n"))
        self.assertEqual((code, out), (2, []))
        self.assertIn("triage check failed: docs/dev", err)

    def test_an_entity_dir_that_is_not_a_string_is_a_failure(self):
        self.report("dev/one")
        folder = self.root / "1" / "_triage"
        folder.mkdir(parents=True)
        (folder / "latest.md").write_text("Seen: dev/one\n")
        listing = "case \"$2\" in --boot) printf '%s' '{\"entity_dir\":1,\"state_backend\":\"single-root\"}'; exit 0;; esac\n"
        code, out, err = self.check(self.stub(listing + "printf '%s' '{\"entities\":[{\"slug\":\"one\",\"status\":\"scope\"}]}'\n"))
        self.assertEqual((code, out), (2, []))
        self.assertIn("triage check failed: docs/dev", err)

    def test_no_known_backend_is_a_failure(self):
        self.report("dev/one")
        listing = "case \"$2\" in --boot) printf '%s' '{\"entity_dir\":\"docs/dev\"}'; exit 0;; esac\n"
        code, out, err = self.check(self.stub(listing + "printf '%s' '{\"entities\":[{\"slug\":\"one\",\"status\":\"scope\"}]}'\n"))
        self.assertEqual((code, out), (2, []))


class SkillPath(Scratch):
    def run_path(self):
        home = self.root / "home"
        home.mkdir(exist_ok=True)
        done = subprocess.run(["bash", "-c", SKILL_PATH], cwd=self.root, env=dict(os.environ, HOME=str(home)), capture_output=True, text=True)
        return done.returncode, done.stdout.strip()

    def repo_skill(self):
        f = self.root / "workflows/dev/skills/triage/SKILL.md"
        f.parent.mkdir(parents=True)
        f.write_text("x")
        return f

    def test_the_repository_copy_is_used_when_no_plugin_has_the_skill(self):
        self.repo_skill()
        self.assertEqual(self.run_path(), (0, "workflows/dev/skills/triage/SKILL.md"))

    def test_the_plugin_copy_wins_when_it_exists(self):
        self.repo_skill()
        f = self.root / "home/.claude/plugins/cache/m/delegated-engineering/0.2.0/workflows/dev/skills/triage/SKILL.md"
        f.parent.mkdir(parents=True)
        f.write_text("x")
        self.assertEqual(self.run_path(), (0, str(f)))

    def test_no_skill_file_anywhere_is_a_failure(self):
        self.assertEqual(self.run_path(), (1, ""))


class Skill(unittest.TestCase):
    def test_the_plans_and_learn_cards_are_read_at_their_resolved_folders(self):
        text = (ROOT / "workflows/dev/skills/triage/SKILL.md").read_text()
        self.assertNotIn("`docs/plan/_archive`", text)
        self.assertNotIn("under `docs/learn`", text)
        self.assertIn("--workflow-dir docs/plan` reports", text)


class Mod(unittest.TestCase):
    def test_the_copy_in_this_repository_is_the_same_file(self):
        self.assertEqual(MOD.read_text(), COPY.read_text())

    def test_the_mod_has_exactly_the_two_hooks_spacedock_runs_at_boot_and_idle(self):
        self.assertEqual(re.findall(r"^## Hook: (\S+)$", MOD.read_text(), re.M), ["startup", "idle"])


if __name__ == "__main__":
    unittest.main()

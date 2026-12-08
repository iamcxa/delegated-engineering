from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = str(ROOT / "scripts/number_guards.py")
MIGRATIONS = "db/migrations"
SLOTS = "-- example table\n-- example filler\n-- see ADR\nCREATE TABLE slots (id int);\n"


class Fixture:
    def __init__(self, tmp):
        self.repo = tmp
        self.git("init", "-q", "--initial-branch=main")
        self.git("config", "user.email", "t@example.com")
        self.git("config", "user.name", "t")
        self.git("config", "commit.gpgsign", "false")

    def git(self, *args):
        return subprocess.run(["git", "-C", self.repo, *args], check=True, capture_output=True, text=True).stdout.strip()

    def commit(self, message, **files):
        for name, text in files.items():
            path = Path(self.repo, name.replace("__", "/"))
            path.parent.mkdir(parents=True, exist_ok=True)
            if text is None:
                path.unlink()
            else:
                path.write_text(text)
        self.git("add", "-A")
        self.git("commit", "-qm", message)
        return self.git("rev-parse", "HEAD")

    def run(self, *args):
        done = subprocess.run(["python3", "-B", SCRIPT, *args], capture_output=True, text=True)
        return done.returncode, done.stdout + done.stderr


def base_repo(tmp, top=5):
    fx = Fixture(tmp)
    files = {f"{MIGRATIONS}__{n:04d}_m{n}.sql": "SELECT 1;\n" for n in range(1, top + 1)}
    files[f"{MIGRATIONS}__0005_m5.sql"] = SLOTS
    files[f"{MIGRATIONS}__meta___journal.json"] = '{"entries":[1]}\n'
    fx.commit("base", **files)
    fx.git("checkout", "-qb", "feature")
    return fx


class ReserveTests(unittest.TestCase):

    def test_a_task_that_loses_a_collision_reserves_again_above_the_one_that_keeps_its_number(self):
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as state:
            fx = base_repo(tmp, top=12)
            fx.git("checkout", "-q", "main")
            keeps, loses = Path(state, "keeps.md"), Path(state, "loses.md")
            keeps.write_text("## Number guards\nMigration: 0013\nApplied at: uat " + "a" * 40 + "\n")
            loses.write_text("## Number guards\nMigration: 0013\n")

            def reserve(task):
                return fx.run("reserve", "--kind", "migration", "--repo", tmp, "--migrations-path", MIGRATIONS,
                              "--base", "main", "--state-dir", state, "--task", str(task))

            self.assertIn("Migration: 0013\n", reserve(loses)[1])
            loses.write_text("## Number guards\n")
            self.assertIn("Migration: 0014\n", reserve(loses)[1])
            self.assertIn("Migration: 0013\n", reserve(keeps)[1])


class CrossWorkflowTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        root = Path(self.tmp.name)
        origin = root / "origin"
        origin.mkdir()
        self.origin = Fixture(str(origin))
        self.origin.commit("base", **{"README.md": "records"})
        self.origin.git("checkout", "-q", "--orphan", "spacedock-state/delegated-engineering")
        self.origin.git("rm", "-rf", ".")
        self.origin.commit("holders", **{
            "gate-presentation.md": "## Number guards\nADR: 0060\n",
            "rel__index.md": "## Number guards\nADR: 0057\nMigration: 0070\n",
            "_archive__old.md": "## Number guards\nADR: 0099\n",
            "rel__review__notes.md": "## Number guards\nADR: 0098\n",
        })
        self.origin.git("checkout", "-q", "main")
        code = root / "code"
        code.mkdir()
        self.code = Fixture(str(code))
        self.code.commit("base", **{"docs__adr__0058-old.md": "x", "docs__adr__0059-old.md": "x"})
        self.code.git("checkout", "-qb", "spacedock-state/decoy")
        self.code.commit("decoy", **{"wrong.md": "## Number guards\nADR: 0099\n"})
        self.code.git("checkout", "-q", "main")
        self.repo = str(root / "second")
        subprocess.run(["git", "clone", "-q", "--single-branch", "-b", "main", str(code), self.repo],
                       check=True, capture_output=True)
        self.fx = Fixture(self.repo)
        self.workflow = root / "docs" / "dev"
        self.state = self.workflow / ".spacedock-state"
        self.state.mkdir(parents=True)
        self.state_fx = Fixture(str(self.state))
        self.state_fx.git("remote", "add", "origin", self.origin.repo)
        (self.workflow / "README.md").write_text("---\nstate: .spacedock-state\ntrunk: main\n---\n")
        self.task = self.state / "slice3.md"
        self.task.write_text("## Number guards\n")

    def run_guard(self, command, *extra):
        return subprocess.run(
            ["python3", "-B", SCRIPT, command, "--repo", self.repo,
             "--workflow-dir", str(self.workflow), "--task", str(self.task), *extra],
            capture_output=True, text=True)

    def reserve(self, *extra):
        return self.run_guard("reserve", "--kind", "adr", *extra)

    def candidate(self, number=60):
        self.task.write_text(f"## Number guards\nADR: {number:04d}\n")
        self.fx.git("checkout", "-qb", "feature")
        self.fx.commit("candidate", **{f"docs__adr__{number:04d}-distinct.md": "x"})

    def test_check_without_workflow_dir_reports_r8_skipped(self):
        self.candidate()
        code, output = self.fx.run("check", "--base", "main", "--repo", self.repo, "--task", str(self.task))
        self.assertEqual(code, 0, output)
        self.assertIn("R8 skipped: no --workflow-dir", output)

    def test_single_branch_clone_fetches_foreign_holder_at_reserve(self):
        self.assertNotIn("origin/spacedock-state/", self.state_fx.git("branch", "-r"))
        done = self.reserve()
        self.assertNotIn("spacedock-state", self.fx.git("branch", "-r"))
        self.assertEqual((done.returncode, done.stdout), (0, "ADR: 0061\n"), done.stderr)
        self.assertIn("origin/spacedock-state/delegated-engineering", self.state_fx.git("branch", "-r"))

    def test_local_workflow_cards_reserve_both_kinds_and_exclude_archives(self):
        other = self.workflow.parent / "plan" / ".spacedock-state"
        card = other / "plan" / "index.md"
        card.parent.mkdir(parents=True)
        card.write_text("## Number guards\nADR: 0071\nMigration: 0071\n")
        archived = other / "_archive" / "index.md"
        archived.parent.mkdir()
        archived.write_text("## Number guards\nADR: 0099\nMigration: 0099\n")
        self.fx.commit("migrations", **{"db__0001_init.sql": "SELECT 1;"})
        for kind, label in (("adr", "ADR"), ("migration", "Migration")):
            done = self.run_guard("reserve", "--kind", kind, "--migrations-path", "db", "--base", "HEAD")
            self.assertEqual((done.returncode, done.stdout), (0, f"{label}: 0072\n"), done.stderr)
        self.candidate(71)
        done = self.run_guard("check")
        self.assertEqual(done.returncode, 1, done.stderr)
        self.assertIn(f"0071 is held by {card.resolve()}", done.stdout)

    def test_deleted_origin_state_branch_releases_its_adr_number(self):
        done = self.reserve()
        self.assertEqual((done.returncode, done.stdout), (0, "ADR: 0061\n"), done.stderr)
        self.assertIn("origin/spacedock-state/delegated-engineering", self.state_fx.git("branch", "-r"))
        self.origin.git("branch", "-D", "spacedock-state/delegated-engineering")
        done = self.reserve()
        self.assertEqual((done.returncode, done.stdout), (0, "ADR: 0060\n"), done.stderr)
        self.assertNotIn("origin/spacedock-state/delegated-engineering", self.state_fx.git("branch", "-r"))
        self.assertIn("origin/main", self.fx.git("branch", "-r"))
        self.candidate()
        done = self.run_guard("check")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("PASS: no findings", done.stdout)

    def test_merge_ask_refuses_held_number_and_accepts_free_number(self):
        self.candidate()
        done = self.run_guard("check")
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn("FAIL R8: docs/adr/0060-distinct.md: 0060 is held by "
                      "origin/spacedock-state/delegated-engineering:gate-presentation.md; "
                      "delete this task's ADR: line, run reserve again and renumber", done.stdout)
        self.fx.git("checkout", "-qb", "free", "main")
        self.fx.commit("free", **{"docs__adr__0061-free.md": "x"})
        self.task.write_text("## Number guards\nADR: 0061\n")
        done = self.run_guard("check")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.assertIn("PASS: no findings", done.stdout)


    def test_own_task_pushed_copy_is_excluded_but_sibling_on_own_branch_counts(self):
        self.origin.git("branch", "-m", "spacedock-state/delegated-engineering", "spacedock-state/dev")
        self.task.rename(self.state / "gate-presentation.md")
        self.task = self.state / "gate-presentation.md"
        self.candidate()
        done = self.run_guard("check")
        self.assertEqual(done.returncode, 0, done.stdout + done.stderr)
        self.origin.git("checkout", "-q", "spacedock-state/dev")
        (self.state / "other.md").write_text("## Number guards\n")
        self.origin.commit("sibling", **{"other.md": "## Number guards\nADR: 0060\n"})
        self.origin.git("checkout", "-q", "main")
        done = self.run_guard("check")
        self.assertEqual(done.returncode, 1, done.stdout + done.stderr)
        self.assertIn("origin/spacedock-state/dev:other.md", done.stdout)


if __name__ == "__main__":
    unittest.main()

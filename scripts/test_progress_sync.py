"""The progress mirror, run against a stub `paseo-progress` that records its arguments and a real `spacedock`."""
import fcntl
import json
import os
import shlex
import statistics
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SYNC = ROOT / "extensions" / "progress" / "sync.py"
PAGE = ("---\nentity-type: task\nid-style: slug\nextensions: [progress]\nstate: {state}\nstages:\n  states:\n"
        "    - name: scope\n      initial: true\n      gate: true\n    - name: build\n    - name: review\n      gate: true\n    - name: done\n      terminal: true\n---\n")
CARD = "---\ntitle: {title}\nestimate: {estimate}\nstatus: scope\n---\n"
STUB = """#!/bin/sh
echo "$@" >> "$STUB_LOG"
[ -z "$FINISHED" ] || { echo "The run \\"Old\\" is finished. Start new work with: paseo-progress start"; exit 1; }
case "$1 $2" in
  "show ") echo "Run going";;
  "ticket add") echo "Added T$(grep -c '^ticket add ' "$STUB_LOG")";;
  "ticket update") [ "${FAIL_UPDATE:-0}" = 0 ] || exit 1
    [ -z "$ON_BOARD" ] || case " $ON_BOARD " in *" $3 "*) ;; *) echo "No ticket $3 in this run. Tickets: $ON_BOARD."; exit 1;; esac;;
esac
"""



@unittest.skipUnless(shutil.which("spacedock"), "needs the spacedock command on PATH")
class Sync(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp()).resolve()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.repo, self.bin = self.tmp / "repo", self.tmp / "bin"
        (self.repo / "docs/dev").mkdir(parents=True)
        self.bin.mkdir()
        (self.bin / "paseo-progress").write_text(STUB)
        (self.bin / "paseo-progress").chmod(0o755)
        self.log = self.tmp / "log"

    def git(self, *args):
        base = ["git", "-C", str(self.repo), "-c", "user.email=t@t", "-c", "user.name=t", "-c", "commit.gpgsign=false"]
        return subprocess.run([*base, *args], capture_output=True, text=True, check=True).stdout.strip()

    def layout(self, state, split, title="A real title", estimate=45):
        """The page declaring `state`; its card in the state checkout when `split`, else beside the page."""
        (self.repo / "docs/dev/README.md").write_text(PAGE.format(state=state))
        (self.repo / ".gitignore").write_text("docs/dev/.spacedock-state/\n")
        self.git("init", "-q", "-b", "main", ".")
        for key, value in (("user.email", "t@t"), ("user.name", "t"), ("commit.gpgsign", "false"), ("core.hooksPath", str(self.bin))):
            self.git("config", key, value)
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "page")
        where = self.repo / "docs/dev"
        if split:
            seed = self.git("commit-tree", self.git("hash-object", "-t", "tree", "/dev/null"), "-m", "seed")
            self.git("worktree", "add", "-q", "-b", "spacedock-state/dev", "docs/dev/.spacedock-state", seed)
            where = where / ".spacedock-state"
        (where / "t.md").write_text(CARD.format(title=title, estimate=estimate))

    def spacedock(self, *args, body=None):
        done = subprocess.run([os.environ.get("SPACEDOCK_BIN", "spacedock"), *args, "--workflow-dir", "docs/dev"],
                              input=body, cwd=self.repo, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, f"{args}: {done.stdout}{done.stderr}")
        return done

    def calls(self):
        return self.log.read_text().splitlines() if self.log.is_file() else []

    def stub_env(self):
        return {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "STUB_LOG": str(self.log)}

    def mirror(self, resolver_says=None, command="true", seeded=None, cwd=None, fail_update=False):
        env = self.stub_env()
        if resolver_says is not None:
            resolver = self.bin / "resolver"
            resolver.write_text(f"#!/bin/sh\nprintf '%s\\n' {shlex.quote(resolver_says)}\n")
            resolver.chmod(0o755)
            env["SPACEDOCK_BIN"] = str(resolver)
        if seeded:
            (self.repo / ".git" / "de-progress.json").write_text(json.dumps(seeded))
        if fail_update:
            env["FAIL_UPDATE"] = "1"
        call = {"tool_name": "Bash", "tool_input": {"command": command}, "cwd": str(cwd or self.repo)}
        done = subprocess.run([sys.executable, "-B", str(SYNC)], input=json.dumps(call), text=True, env=env,
                              capture_output=True)
        lines = self.calls()
        return done, next((line for line in lines if line.startswith("ticket add")), None), \
            next((line for line in lines if line.startswith("ticket update")), None)

    def test_a_card_in_the_state_checkout_gives_the_same_ticket_as_an_inline_card(self):
        self.layout("$inline", False)
        inline = self.mirror()[1]
        self.assertIn("Task t: A real title", inline)
        self.assertIn("--estimate 45", inline)
        self.fresh_repo()
        self.layout(".spacedock-state", True)
        self.assertEqual(self.mirror()[1].replace(".spacedock-state/", ""), inline)

    def fresh_repo(self):
        shutil.rmtree(self.repo)
        self.log.unlink()
        (self.repo / "docs/dev").mkdir(parents=True)

    def test_a_quoted_declaration_is_read_as_the_page_means_it(self):
        self.layout("'.spacedock-state'", True)
        self.assertIn("Task t: A real title", self.mirror()[1])

    def resolver_status(self):
        return subprocess.run([sys.executable, "-B", str(ROOT / "scripts" / "state_root.py"), "docs/dev", str(self.repo)],
                              cwd=self.repo, env=self.stub_env(), capture_output=True, text=True).returncode

    def test_a_missing_state_checkout_adds_no_ticket_and_exits_two(self):
        self.layout(".spacedock-state", True)
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        self.assertEqual(self.resolver_status(), 3)
        done, ticket, _ = self.mirror()
        self.assertEqual(done.returncode, 2)
        self.assertIsNone(ticket)

    def test_a_missing_quoted_state_checkout_is_the_same_failure(self):
        self.layout("'.spacedock-state'", True)
        self.git("worktree", "remove", "--force", "docs/dev/.spacedock-state")
        self.assertEqual(self.resolver_status(), 3)
        done, ticket, _ = self.mirror()
        self.assertEqual(done.returncode, 2)
        self.assertIsNone(ticket)

    def test_under_split_root_a_stale_inline_card_of_the_same_name_is_ignored(self):
        self.layout(".spacedock-state", True)
        (self.repo / "docs/dev/t.md").write_text(CARD.format(title="Stale Inline", estimate=4))
        ticket = self.mirror()[1]
        self.assertIn("Task t: A real title", ticket)
        self.assertIn("--estimate 45", ticket)
        self.assertIn("docs/dev/.spacedock-state/t.md", ticket)

    def test_under_inline_state_a_stray_state_folder_is_ignored(self):
        self.layout("$inline", False)
        stray = self.repo / "docs/dev/.spacedock-state"
        stray.mkdir()
        (stray / "t.md").write_text(CARD.format(title="Stray", estimate=4))
        ticket = self.mirror()[1]
        self.assertIn("Task t: A real title", ticket)
        self.assertNotIn(".spacedock-state", ticket)

    def test_a_ticket_made_before_the_card_moved_gets_its_new_source(self):
        self.layout(".spacedock-state", True)
        update = self.mirror(command="spacedock status --set t status=scope --workflow-dir docs/dev",
                             seeded={"docs/dev/t": "T1"})[2]
        self.assertIn("--source docs/dev/.spacedock-state/t.md", update)

    def test_a_resolver_answer_of_the_wrong_shape_exits_2_and_adds_no_ticket(self):
        self.layout(".spacedock-state", False)
        for answer in ("null", "[]", '"text"', "{}", '{"entity_dir":1}', '{"entity_dir":["x"]}', '{"entity_dir":""}'):
            with self.subTest(answer=answer):
                done, ticket, _ = self.mirror(answer)
                self.assertEqual(done.returncode, 2)
                self.assertIn("progress/sync.py:", done.stderr)
                self.assertIsNone(ticket)

    def test_real_spacedock_lifecycle_uses_the_card_not_the_command(self):
        self.layout("$inline", False)
        workflow = self.repo / "docs/dev"
        (workflow / "t.md").unlink()
        card = workflow / "t/index.md"
        artifact = self.repo / "review.md"
        artifact.write_text("# Synthetic approval\n")
        self.spacedock("new", "--folder", "t", body=CARD.format(title="Synthetic card", estimate=30) + "\n## Scope\n")
        self.mirror()
        self.git("add", "review.md", "docs/dev/t")
        self.git("commit", "-m", "create synthetic card and gate artifact")
        self.spacedock("gate", "prepare", "t", "--question", "Proceed?", "--artifact", str(artifact), "--summary", "Synthetic approval")
        self.mirror()
        self.spacedock("gate", "withdraw", "t", "--reason", "Synthetic withdrawal")
        self.mirror()
        self.spacedock("gate", "prepare", "t", "--question", "Proceed now?", "--artifact", str(artifact), "--summary", "Synthetic approval")
        self.mirror()
        self.spacedock("gate", "record", "t", "--decision", "approve", "--actor", "person:captain", "--consume")
        self.mirror()
        self.assertIn("status: build", card.read_text())
        self.spacedock("status", "--set", "t", "worktree=.worktrees/t")
        self.mirror()
        card.write_text(card.read_text().replace("status: build", "status: review"))
        self.git("add", "docs/dev/t")
        self.git("commit", "-m", "edit card status")
        self.mirror(command="git commit -m 'edit card status'")
        self.spacedock("gate", "prepare", "t", "--question", "Finish?", "--artifact", str(artifact), "--summary", "Synthetic approval")
        self.mirror()
        self.spacedock("gate", "record", "t", "--decision", "approve", "--actor", "person:captain", "--consume")
        self.spacedock("merge", "guard", "t", "--verdict", "passed")
        self.assertTrue((workflow / "_archive/t/index.md").is_file())
        self.mirror()
        before = self.calls()
        self.assertEqual(sum(line.startswith("ticket add ") for line in before), 1)
        changes = [line.split(" --estimate")[0].split(" --source")[0]
                   for line in before if line.startswith("ticket update ")]
        self.assertEqual(changes, [
            "ticket update T1 --status not_started --stage scope",
            "ticket update T1 --status blocked --stage scope",
            "ticket update T1 --status not_started --stage scope",
            "ticket update T1 --status blocked --stage scope",
            "ticket update T1 --status not_started --stage build",
            "ticket update T1 --status working --stage build",
            "ticket update T1 --status working --stage review",
            "ticket update T1 --status blocked --stage review",
            "ticket update T1 --status done --stage done",
        ])
        scratch = self.tmp / "scratch"
        shutil.copytree(workflow, scratch)
        (scratch / "stray.md").write_text(CARD.format(title="Scratch only", estimate=5))
        self.mirror(command="spacedock status --set $s status=build --workflow-dir docs/dev")
        self.mirror(command=f"spacedock new stray --workflow-dir {scratch}")
        self.mirror(cwd=scratch, command="true")
        self.assertEqual(self.calls(), before)

    def test_one_workflow_cache_survives_another_workflow_missing_state(self):
        self.layout("$inline", False)
        for name, extensions, state in (("disabled", "[not-progress]", "$inline"),
                                        ("second", "[progress]", "$inline"),
                                        ("stale", "[progress]", ".spacedock-state")):
            directory = self.repo / "docs" / name
            directory.mkdir()
            (directory / "README.md").write_text(PAGE.format(state=state).replace("[progress]", extensions))
            (directory / "t.md").write_text(CARD.format(title=name, estimate=10))
        (self.repo / ".git/de-progress.json").write_text(json.dumps({
            "entity_dirs": {"docs/dev": str(self.tmp / "missing")}, "cards": {},
        }))
        self.mirror()
        before = self.calls()
        self.assertEqual(len([line for line in before if line.startswith("ticket add ")]), 2)
        data = json.loads((self.repo / ".git/de-progress.json").read_text())
        self.assertEqual(data["entity_dirs"]["docs/dev"], str(self.repo / "docs/dev"))
        self.assertNotIn("docs/disabled", data["entity_dirs"])
        self.assertEqual(data["cards"]["docs/dev/t"], {"ticket": "T1", "status": "not_started", "stage": "scope", "owner": ""})
        (self.repo / "docs/stale/README.md").unlink()
        done, _, _ = self.mirror(resolver_says="null")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(self.calls(), before)

    def test_archive_with_unchanged_status_marks_done_and_does_not_add_again(self):
        self.layout("$inline", False)
        self.mirror()
        workflow = self.repo / "docs/dev"
        archive = workflow / "_archive"
        archive.mkdir()
        card = workflow / "t.md"
        target = archive / "t.md"
        target.write_text(card.read_text().replace("status: scope", "status: scope\narchived: 2026-01-01"))
        card.unlink()
        self.mirror()
        self.assertEqual(sum(line.startswith("ticket add ") for line in self.calls()), 1)
        self.assertIn("ticket update T1 --status done --stage scope", self.calls()[-1])

    def test_hand_ticket_is_updated_and_keeps_its_title(self):
        self.layout("$inline", False)
        self.spacedock("status", "--set", "t", "owner=blueprint", "ticket=T5")
        self.mirror(fail_update=True)
        self.mirror()
        before = self.calls()
        self.assertEqual(len(before), 2)
        self.assertEqual(before[0], before[1])
        self.assertTrue(before[1].startswith("ticket update T5 --status not_started --stage scope"))
        self.assertTrue(before[1].endswith("--note Owner: blueprint"))
        self.assertNotIn("--title", before[1])
        self.mirror()
        self.assertEqual(self.calls(), before)

    def test_owner_on_add_and_hand_ticket_takes_precedence_over_cached_ticket(self):
        self.layout("$inline", False)
        self.spacedock("status", "--set", "t", "owner=blueprint")
        _, added, updated = self.mirror()
        self.assertIn("(Owner: blueprint)", added)
        self.assertIn("--note Owner: blueprint", updated)
        self.spacedock("status", "--set", "t", "ticket=T5", "owner=helm")
        count = len(self.calls())
        self.mirror()
        self.assertEqual(len(self.calls()), count + 1)
        self.assertTrue(self.calls()[-1].startswith("ticket update T5 "))
        self.assertTrue(self.calls()[-1].endswith("--note Owner: helm"))

    def test_failed_update_is_retried_without_adding_again(self):
        self.layout("$inline", False)
        self.mirror(fail_update=True)
        self.mirror()
        before = self.calls()
        self.assertEqual(sum(line.startswith("ticket add ") for line in before), 1)
        self.assertEqual(sum(line.startswith("ticket update ") for line in before), 2)
        self.mirror()
        self.assertEqual(self.calls(), before)

    def test_a_ticket_the_board_does_not_have_is_asked_for_once_per_workspace(self):
        self.layout("$inline", False)
        for name, ticket in (("t", "T5"), ("u", "T6"), ("v", "T1")):
            (self.repo / f"docs/dev/{name}.md").write_text(
                CARD.format(title=name, estimate=5).replace("status:", f"ticket: {ticket}\nstatus:"))
        with mock.patch.dict(os.environ, {"ON_BOARD": "T1", "PASEO_WORKSPACE_ID": "one"}):
            self.mirror()
            asked = [line.split()[2] for line in self.calls()]
            self.assertEqual(asked, ["T5", "T1"])
            self.mirror()
            self.assertEqual(len(self.calls()), 2)
            card = self.repo / "docs/dev/u.md"
            card.write_text(card.read_text().replace("status: scope", "status: build"))
            self.mirror()
            self.mirror()
            self.assertEqual([line.split()[2] for line in self.calls()[2:]], ["T6"])
        with mock.patch.dict(os.environ, {"ON_BOARD": "T5 T6", "PASEO_WORKSPACE_ID": "two"}):
            self.mirror()
            self.mirror()
        self.assertEqual([line.split()[2] for line in self.calls()[3:]], ["T5", "T6"])

    def test_a_finished_run_costs_one_call_and_the_cards_reach_the_next_run(self):
        self.layout("$inline", False)
        for name in ("u", "v"):
            (self.repo / f"docs/dev/{name}.md").write_text(
                CARD.format(title=name, estimate=5).replace("status:", "ticket: T9\nstatus:"))
        with mock.patch.dict(os.environ, {"FINISHED": "1"}):
            self.mirror(seeded={"docs/dev/t": "T1"})
        self.assertEqual(len(self.calls()), 1)
        self.mirror()
        self.assertEqual([line.split()[2] for line in self.calls()[1:]], ["T1", "T9", "T9"])

    def test_a_state_refused_before_is_asked_for_again_after_another_board_took_a_change(self):
        self.layout("$inline", False)
        card = self.repo / "docs/dev/t.md"
        first = CARD.format(title="t", estimate=5).replace("status:", "ticket: T5\nstatus:")
        for board, text in (("", first), ("T5", first.replace("scope", "build")), ("T5", first)):
            card.write_text(text)
            with mock.patch.dict(os.environ, {"ON_BOARD": board or "T1", "PASEO_WORKSPACE_ID": "two" if "build" in text else "one"}):
                self.mirror()
        self.assertEqual(len(self.calls()), 3)

    def test_a_call_does_not_wait_for_another_that_is_mirroring(self):
        self.layout("$inline", False)
        with (self.repo / ".git/de-progress.lock").open("a") as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            done, _, _ = self.mirror()
            self.assertEqual((done.returncode, self.calls()), (0, []))
        self.assertIsNotNone(self.mirror()[1])

    def test_linked_code_checkout_uses_the_project_card_and_same_ticket(self):
        self.layout("$inline", False)
        self.mirror()
        linked = self.tmp / "linked"
        self.git("worktree", "add", "--detach", str(linked), "HEAD")
        (linked / "docs/dev/t.md").write_text(CARD.format(title="Non-project copy", estimate=30))
        before = self.calls()
        self.mirror(cwd=linked)
        self.assertEqual(self.calls(), before)
        card = self.repo / "docs/dev/t.md"
        card.write_text(card.read_text().replace("status: scope", "status: done"))
        self.mirror(cwd=linked)
        self.assertEqual(len(self.calls()), len(before) + 1)
        self.assertIn("ticket update T1 --status done --stage done", self.calls()[-1])

    def benchmark(self):
        self.layout("$inline", False)
        for index in range(99):
            (self.repo / f"docs/dev/card-{index}.md").write_text(CARD.format(title="Synthetic", estimate=30))
        self.mirror()
        before = self.calls()
        assert sum(line.startswith("ticket add ") for line in before) == 100
        times = []
        payload = json.dumps({"tool_name": "Bash", "tool_input": {"command": "true"}, "cwd": str(self.repo)})
        env = {**self.stub_env(), "SPACEDOCK_BIN": "/unneeded-on-a-cache-hit"}
        for _ in range(20):
            start = time.perf_counter()
            done = subprocess.run([sys.executable, "-B", str(SYNC)], input=payload, text=True, env=env,
                                  capture_output=True)
            times.append((time.perf_counter() - start) * 1000)
            assert done.returncode == 0, done.stderr
        assert self.calls() == before
        print(f"100 unchanged cards, 20 passes: median_ms={statistics.median(times):.2f} max_ms={max(times):.2f}")
        assert max(times) < 150, times


if __name__ == "__main__":
    if sys.argv[1:] == ["--benchmark"]:
        case = Sync()
        case.setUp()
        try:
            case.benchmark()
        finally:
            case.doCleanups()
    else:
        unittest.main()

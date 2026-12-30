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
board="$STUB_LOG.${PASEO_WORKSPACE_ID:-default}.board"
case "$1 $2" in
  "show ")
    [ -z "$NO_ANSWER" ] || exit 1
    if [ -n "$FINISHED" ]; then
        printf '%s\\n' 'Old' 'Finished 10:00 (1 hour ago): Done' 'This run is closed. Start new work with: paseo-progress start "<title>"'
    fi
    printf '\\nTickets\\n'
    [ -z "$BOARD" ] || printf '%s\\n' "$BOARD"
    [ ! -f "$board" ] || cat "$board"
    ;;
  "ticket add")
    tick="T$(grep -c '^ticket add ' "$STUB_LOG")"
    title="$3"
    shift 3
    while [ "$1" != "--source" ]; do shift; done
    printf '  %s  Not started  %s\\n      Source: %s\\n' "$tick" "$title" "$2" >> "$board"
    echo "Added $tick"
    ;;
  "ticket update")
    [ "${FAIL_UPDATE:-0}" = 0 ] || exit 1
    ;;
esac
"""


def board_row(ticket, title, source="", status="Not started"):
    row = f"  {ticket}  {status}  {title}"
    return f"{row}\n      Source: {source}" if source else row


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
        return {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "STUB_LOG": str(self.log),
                "PASEO_WORKSPACE_ID": os.environ.get("PASEO_WORKSPACE_ID", "test")}

    def mirror(self, resolver_says=None, command="true", seeded=None, cwd=None, fail_update=False, board=""):
        env = {**self.stub_env(), "BOARD": board}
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
        for board in self.tmp.glob("log.*.board"):
            board.unlink()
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
                             seeded={"docs/dev/t": "T1"}, board=board_row("T1", "Old ticket", "docs/dev/t.md"))[2]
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
        board = board_row("T5", "Manual ticket", "docs/dev/t.md")
        self.mirror(fail_update=True, board=board)
        self.mirror(board=board)
        before = self.calls()
        self.assertEqual(len(before), 4)
        self.assertEqual(before[1], before[3])
        self.assertTrue(before[3].startswith("ticket update T5 --status not_started --stage scope"))
        self.assertTrue(before[3].endswith("--note Owner: blueprint"))
        self.assertNotIn("--title", before[3])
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
        self.mirror(board=board_row("T5", "Manual ticket", "docs/dev/t.md"))
        self.assertEqual(len(self.calls()), count + 2)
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
        one = board_row("T1", "Existing ticket", "docs/dev/v.md")
        with mock.patch.dict(os.environ, {"PASEO_WORKSPACE_ID": "one"}):
            self.mirror(board=one)
            self.assertEqual(self.ticket_updates(), ["T1"])
            before = self.calls()
            self.mirror(board=one)
            self.assertEqual(self.calls(), before)
            self.set_stage("u", "build")
            self.mirror(board=one)
            self.mirror(board=one)
            self.assertEqual(self.calls()[len(before):], ["show"])
        two = "\n".join((board_row("T5", "First ticket", "docs/dev/t.md"),
                         board_row("T6", "Second ticket", "docs/dev/u.md")))
        with mock.patch.dict(os.environ, {"PASEO_WORKSPACE_ID": "two"}):
            self.mirror(board=two)
            self.mirror(board=two)
        self.assertEqual(self.ticket_updates(), ["T1", "T5", "T6"])

    def test_a_finished_run_costs_one_call_and_the_cards_reach_the_next_run(self):
        self.layout("$inline", False)
        self.write_hand_card("u", "T9", "first")
        board = "\n".join((board_row("T1", "Automatic ticket", "docs/dev/t.md"),
                           board_row("T9", "Manual ticket", "docs/dev/u.md")))
        with mock.patch.dict(os.environ, {"FINISHED": "1"}):
            self.mirror(seeded={"docs/dev/t": "T1"}, board=board)
        self.assertEqual(self.calls(), ["show"])
        self.mirror(board=board)
        self.assertEqual(self.ticket_updates(), ["T1", "T9"])

    def test_a_state_refused_before_is_asked_for_again_after_another_board_took_a_change(self):
        self.layout("$inline", False)
        self.write_hand_card("t", "T5", "first")
        board = board_row("T5", "Manual ticket", "docs/dev/t.md")
        self.mirror()
        with mock.patch.dict(os.environ, {"PASEO_WORKSPACE_ID": "two"}):
            self.set_stage("t", "build")
            self.mirror(board=board)
        self.set_stage("t", "scope")
        self.mirror(board=board)
        self.assertEqual(self.ticket_updates(), ["T5", "T5"])
        self.assertEqual(self.calls().count("show"), 3)

    def write_hand_card(self, slug, ticket, owner, stage="scope"):
        card = self.repo / f"docs/dev/{slug}.md"
        card.write_text(f"---\ntitle: Synthetic\nstatus: {stage}\nticket: {ticket}\nowner: {owner}\n---\n")
        return card

    def set_stage(self, slug, stage):
        card = self.repo / f"docs/dev/{slug}.md"
        card.write_text("".join(f"status: {stage}\n" if line.startswith("status: ") else line
                                for line in card.read_text().splitlines(keepends=True)))

    def ticket_updates(self):
        return [line.split()[2] for line in self.calls() if line.startswith("ticket update ")]

    def test_a_hand_ticket_on_another_owners_closed_ticket_is_left_alone(self):
        self.layout("$inline", False)
        self.write_hand_card("t", "T06", "second", "build")
        sibling = self.repo / "docs/dev/previous.md"
        sibling.write_text("---\nowner: first\n---\n")
        board = board_row("T06", "Closed work", "docs/dev/previous.md", "Done")
        done, added, update = self.mirror(board=board)
        self.assertEqual((done.returncode, done.stdout, done.stderr, added, update), (0, "", "", None, None))

    def test_b_cached_ticket_number_from_another_board_cannot_update_this_board(self):
        self.layout("$inline", False)
        with mock.patch.dict(os.environ, {"PASEO_WORKSPACE_ID": "one"}):
            self.mirror()
        self.log.write_text("")
        self.set_stage("t", "build")
        with mock.patch.dict(os.environ, {"PASEO_WORKSPACE_ID": "two"}):
            _, added, update = self.mirror(board=board_row("T1", "Other work", "docs/dev/other.md", "Done"))
        self.assertIsNone(added)
        self.assertIsNone(update)
        with mock.patch.dict(os.environ, {"PASEO_WORKSPACE_ID": "one"}):
            self.mirror()
        self.assertEqual(self.ticket_updates(), ["T1"])

    def test_c_hand_ticket_follows_card_through_stages_and_archive(self):
        self.layout(".spacedock-state", True)
        directory = self.repo / "docs/dev/.spacedock-state"
        flat_card = directory / "t.md"
        card = directory / "t/index.md"
        card.parent.mkdir()
        flat_card.rename(card)
        card.write_text(card.read_text().replace("status:", "ticket: T06\nstatus:"))
        for stage, status, source in (
            ("scope", "not_started", "docs/dev/t.md"),
            ("build", "not_started", str(card)),
            ("review", "not_started", "docs/dev/.spacedock-state/t/index.md"),
            ("done", "done", "docs/dev/t/index.md"),
        ):
            self.log.write_text("")
            if stage == "done":
                archive = directory / "_archive"
                archive.mkdir()
                card.parent.rename(archive / "t")
                card = archive / "t/index.md"
            card.write_text("".join(f"status: {stage}\n" if line.startswith("status: ") else line
                                    for line in card.read_text().splitlines(keepends=True)))
            _, added, update = self.mirror(board=board_row("T06", "Manual ticket", source))
            self.assertIsNone(added)
            self.assertEqual(update.split()[2:7], ["T06", "--status", status, "--stage", stage])
            self.assertEqual(update.split(" --source ")[1], str(card.relative_to(self.repo)))

    def test_d_only_a_hand_ticket_can_follow_another_card_of_the_same_owner(self):
        self.layout("$inline", False)
        self.write_hand_card("t", "T5", "first")
        self.write_hand_card("u", "T6", "second")
        self.write_hand_card("v", "T7", "")
        cached = self.repo / "docs/dev/w.md"
        cached.write_text("---\nowner: first\nstatus: scope\n---\n")
        (self.repo / "docs/review/_archive/previous").mkdir(parents=True)
        (self.repo / "docs/review/README.md").write_text(PAGE.format(state="$inline").replace("[progress]", "[]"))
        (self.repo / "docs/review/_archive/previous/index.md").write_text("---\nowner: first\n---\n")
        board = "\n".join(board_row(ticket, "Manual ticket", "docs/review/previous.md (Card)")
                          for ticket in ("T5", "T6", "T7", "T8"))
        self.mirror(board=board, seeded={"docs/dev/w": "T8"})
        self.assertEqual(self.ticket_updates(), ["T5"])

    def test_e_title_must_name_the_whole_slug_and_source_must_name_the_exact_card(self):
        self.layout("$inline", False)
        (self.repo / "docs/dev/t.md").unlink()
        self.write_hand_card("alpha", "T1", "first")
        self.write_hand_card("beta", "T2", "first")
        self.write_hand_card("gamma", "T3", "first")
        self.write_hand_card("delta", "T4", "first")
        self.write_hand_card("epsilon", "T5", "first")
        board = "\n".join((
            board_row("T1", "Unrelated manual ticket"),
            board_row("T2", "Review (beta)", status="Working, build stage"),
            board_row("T3", "Review pre-gamma-next", "docs/dev/gamma-long.md"),
            board_row("T4", "Different workflow", "docs/review/delta/index.md"),
            "  T5 invalid format epsilon",
        ))
        self.mirror(board=board)
        self.assertEqual(self.ticket_updates(), ["T2"])
        self.assertFalse(any(line.startswith("ticket add ") for line in self.calls()))

    def test_f_refusal_is_quiet_until_a_card_changes_and_board_is_read_once(self):
        self.layout("$inline", False)
        self.write_hand_card("t", "T1", "first")
        self.write_hand_card("u", "T2", "first")
        board = "\n".join((board_row("T1", "Unrelated"), board_row("T2", "Also unrelated")))
        self.mirror(board=board)
        self.mirror(board=board)
        self.assertEqual(self.calls(), ["show"])
        self.set_stage("t", "build")
        self.set_stage("u", "review")
        self.mirror(board=board)
        self.assertEqual(self.calls(), ["show", "show"])

    def test_no_answer_retries_when_the_panel_returns(self):
        self.layout("$inline", False)
        self.write_hand_card("t", "T1", "first")
        board = board_row("T1", "Manual ticket", "docs/dev/t.md")
        with mock.patch.dict(os.environ, {"NO_ANSWER": "1"}):
            self.mirror(board=board)
        self.assertEqual(self.calls(), ["show"])
        self.mirror(board=board)
        self.assertEqual(self.ticket_updates(), ["T1"])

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
        self.assertEqual(len(self.calls()), len(before) + 2)
        self.assertIn("ticket update T1 --status done --stage done", self.calls()[-1])

    def test_g_a_preexisting_snapshot_file_for_100_unchanged_cards_needs_no_board_call(self):
        self.layout("$inline", False)
        directory = self.repo / "docs/dev"
        cards = {"docs/dev/t": dict(ticket="T1", status="not_started", stage="scope", owner="")}
        for index in range(2, 101):
            slug = f"card-{index}"
            (directory / f"{slug}.md").write_text(CARD.format(title="Synthetic", estimate=30))
            cards[f"docs/dev/{slug}"] = dict(ticket=f"T{index}", status="not_started", stage="scope", owner="")
        self.mirror(seeded={"entity_dirs": {"docs/dev": str(directory)}, "cards": cards})
        self.assertEqual(self.calls(), [])

    def test_h_a_title_names_the_slug_beside_chinese_text(self):
        self.layout("$inline", False)
        (self.repo / "docs/dev/t.md").unlink()
        self.write_hand_card("alpha", "T1", "first")
        self.mirror(board=board_row("T1", "審查alpha的結果"))
        self.assertEqual(self.ticket_updates(), ["T1"])

    def test_k_a_working_ticket_that_waits_for_another_is_still_read(self):
        self.layout("$inline", False)
        self.write_hand_card("t", "T2", "first", "build")
        self.mirror(board=board_row("T2", "Hand", "docs/dev/t.md", "Waiting for T1, build stage"))
        self.assertEqual(self.ticket_updates(), ["T2"])

    def test_title_does_not_match_the_same_slug_in_another_workflow(self):
        self.layout("$inline", False)
        (self.repo / "docs/dev/t.md").unlink()
        plan = self.repo / "docs/plan"
        plan.mkdir()
        (plan / "README.md").write_text(PAGE.format(state="$inline").replace("entity-type: task", "entity-type: plan"))
        card = plan / "foo.md"
        card.write_text(CARD.format(title="A plan", estimate=30))
        with mock.patch.dict(os.environ, {"PASEO_WORKSPACE_ID": "one"}):
            self.mirror()
        self.assertEqual(self.ticket_updates(), ["T1"])

        self.log.write_text("")
        task = self.repo / "docs/dev/foo.md"
        task.write_text(CARD.format(title="A task", estimate=30))
        with mock.patch.dict(os.environ, {"PASEO_WORKSPACE_ID": "two"}):
            self.mirror()
            self.assertEqual(self.ticket_updates(), ["T1"])
            self.log.write_text("")
            card.write_text(card.read_text().replace("status: scope", "status: build"))
            _, added, update = self.mirror()
            self.assertIsNone(added)
            self.assertIsNone(update)

            self.set_stage("foo", "build")
            _, added, update = self.mirror()
            self.assertIsNone(added)
            self.assertEqual(self.ticket_updates(), ["T1"])
            self.assertEqual(update.split(" --source ")[1], "docs/dev/foo.md")

            self.write_hand_card("alpha", "T2", "first")
            self.write_hand_card("beta", "T3", "first")
            self.mirror(board="\n".join((
                board_row("T2", "Review alpha"),
                board_row("T3", "Review beta", "https://example.com/spec"),
            )))
            self.assertEqual(self.ticket_updates(), ["T1", "T2", "T3"])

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

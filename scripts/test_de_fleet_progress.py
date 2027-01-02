import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DE = ROOT / "bin" / "de"
NOW = datetime.now(timezone.utc).replace(microsecond=0)
WS, OTHER = "wks_" + "a" * 16, "wks_" + "b" * 16
AGENT, WORKER, HELPER = ("-".join((c * 8, c * 4, "4" + c * 3, "8" + c * 3, c * 12)) for c in "123")
PAGE = """---
entity-type: task
id-style: slug
trunk: main
stages:
  states:
    - name: scope
      initial: true
    - name: build
    - name: done
      terminal: true
---
"""


def ago(minutes):
    return (NOW - timedelta(minutes=minutes)).isoformat().replace("+00:00", ".000Z")


def event(kind, minutes=1, ws=WS, by=AGENT, **more):
    return {"v": 1, "ts": ago(minutes), "type": kind, "ws": ws, **({"by": by} if by else {}), **more}


def ticket(name, minutes=1, source=None, by=AGENT, ws=WS, **more):
    return event("ticket.add", minutes, ws, by, id=name, title="step " + name, estimateMin=30,
                 **({"source": {"path": source}} if source else {}), **more)


def name_of(folder, ws=WS):
    real = os.path.realpath(folder)
    return "%s-%s:%s" % (os.path.basename(real), hashlib.sha1(real.encode()).hexdigest()[:8], ws)


class FleetProgress(unittest.TestCase):
    def setUp(self):
        # A run of many tests takes minutes, and the limits of the reader are measured from its own clock.
        global NOW
        NOW = datetime.now(timezone.utc).replace(microsecond=0)
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.home = Path(os.path.realpath(scratch.name)) / "home"
        self.root = self.home / "project"
        for workflow in ("plan", "dev", "review"):
            (self.root / "docs" / workflow / ".spacedock-state").mkdir(parents=True)
            (self.root / "docs" / workflow / "README.md").write_text(PAGE)
        bin_folder = self.home / "bin"
        bin_folder.mkdir()
        self.paseo = bin_folder / "paseo"
        self.agents()
        self.paseo.chmod(0o755)
        self.env = {**os.environ, "HOME": str(self.home), "PATH": "%s:%s" % (bin_folder, os.environ["PATH"])}
        self.git("init", "-q", "-b", "main")
        self.commit()

    def agents(self, *rows):
        self.paseo.write_text("#!/bin/sh\necho '%s'\n" % json.dumps(rows))

    def git(self, *args):
        subprocess.run(["git", "-C", self.root, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", *args],
                       check=True, capture_output=True)

    def commit(self):
        self.git("add", "-A", "-f")
        self.git("commit", "-q", "--allow-empty", "-m", "records")

    def card(self, workflow, slug, text="", archived=False, **head):
        folder = self.root / "docs" / workflow / ".spacedock-state" / ("_archive" if archived else "")
        folder.mkdir(exist_ok=True)
        lines = ["%s: %s" % (key, value) for key, value in {"title": slug, "status": "build", **head}.items()]
        (folder / (slug + ".md")).write_text("---\n%s\n---\n\n%s" % ("\n".join(lines), text))

    def board(self, *events, folder=None, tail=""):
        real = os.path.realpath(folder or self.root)
        path = self.home / ".local/state/paseo-progress" / ("%s-%s" % (os.path.basename(real), hashlib.sha1(real.encode()).hexdigest()[:8]))
        path.mkdir(parents=True, exist_ok=True)
        (path / "progress.jsonl").write_text("".join(json.dumps(e, ensure_ascii=False) + "\n" for e in events) + tail)

    def read(self, *args):
        done = subprocess.run([sys.executable, DE, "fleet", "progress", "--json", *(() if "--root" in args else ("--root", self.root)), *args], capture_output=True, text=True, env=self.env)
        self.assertEqual(done.returncode, 0, done.stderr)
        return json.loads(done.stdout)

    def boards(self):
        return self.read("--only", "boards")["boards"]

    def states(self, purpose):
        return {s["id"]: s["state"] for s in purpose["steps"]}

    def test_starters_include_earlier_runs_on_the_same_board(self):
        self.board(event("run.start", 90, title="Fence", by=WORKER), event("run.start", 30, title="Gate"),
                   ticket("T01", 10, by=HELPER), event("run.start", 5, title="Garden"))
        self.assertEqual(self.boards()["starters"], sorted([WORKER, AGENT]))

    def test_a_board_of_one_purpose_gives_its_steps_and_their_states(self):
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", 80, status="working"), event("ticket.update", 60, id="T01", status="done"),
                   ticket("T02", 80, status="working"), event("question.ask", 5, id="Q1", title="Which red?", question="Which?", ticket="T02"),
                   ticket("T03", 5, status="working"), ticket("T04", 50, status="working"), ticket("T05", 9, waitsFor="T03"), ticket("T06", 9),
                   ticket("T07", 9, status="skipped"), ticket("T08", 9, status="blocked"), event("ticker.set", 2, text="mixing paint"))
        purpose, = self.boards()["purposes"]
        self.assertEqual(self.states(purpose), {"T01": "done", "T02": "waiting", "T03": "working", "T04": "working", "T05": "queued", "T06": "todo",
                                                "T07": "skipped", "T08": "stuck"})
        self.assertEqual((purpose["title"], purpose["own_board"], purpose["now"]["text"]), ("Paint the shed", True, "mixing paint"))
        self.assertEqual(purpose["steps"][4]["waits_for"], "step T03")

    def test_a_question_says_which_steps_wait_for_its_step_and_null_when_it_names_none(self):
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", 80, status="working"), ticket("T02", 9, waitsFor="T01"),
                   ticket("T03", 9, waitsFor="T01", status="done"), ticket("T04", 9), event("question.ask", 5, id="Q1", question="Which red?", ticket="T01"),
                   event("question.ask", 5, id="Q2", question="Which door?", ticket="T04"), event("question.ask", 5, id="Q3", question="Which day?"))
        self.assertEqual([q["holds"] for q in self.boards()["questions"]], [[{"id": "T02", "title": "step T02"}], [], None])

    def test_every_agent_names_its_work_and_the_agent_that_made_it(self):
        self.agents({"id": AGENT, "name": "one", "status": "idle"},
                    {"id": WORKER, "name": "two", "status": "idle", "createdAt": "2026-01-02T03:00:00Z", "workspaceId": WS,
                     "labels": {"seat": "helper", "task": "roof", "ticket": "T01", "paseo.parent-agent-id": AGENT}})
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01"))
        nothing = {"seat": None, "workspaceId": None, "created": None, "parent": None, "task": None, "ticket": None}
        self.assertEqual(self.boards()["agents"], {
            AGENT: {"name": "one", **nothing},
            WORKER: {"name": "two", "seat": "helper", "workspaceId": WS, "created": "2026-01-02T03:00:00Z", "parent": AGENT, "task": "roof", "ticket": "T01"}})

    def test_the_dash_that_stands_for_no_title_is_no_name(self):
        self.agents({"id": AGENT, "name": "-", "status": "idle"}, {"id": WORKER, "name": "a - b", "status": "idle"})
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", by=AGENT))
        boards = self.boards()
        self.assertEqual([boards["agents"][key]["name"] for key in (AGENT, WORKER)] + [boards["people"][AGENT]["name"]], [None, "a - b", None])

    def test_an_agent_that_cannot_be_used_is_named_and_the_boards_are_still_read(self):
        self.agents({"id": AGENT, "name": "one", "status": "idle"}, {"id": WORKER, "status": "running", "labels": {"paseo.parent-agent-id": [AGENT]}})
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01"))
        read = self.read("--only", "boards")
        self.assertEqual((list(read["boards"]["agents"]), len(read["boards"]["purposes"]), len(read["failed"])), ([AGENT], 1, 1))

    def test_a_stage_that_needs_him_says_so_until_a_question_is_asked_or_the_stage_moves_on(self):
        def needs(stage, *more, **ended):
            self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", 80), *(e for e in more if e["ts"] < ago(60)),
                       event("ticket.update", 60, id="T01", stage=stage, **ended), *(e for e in more if e["ts"] >= ago(60)))
            return self.boards()["purposes"][0]["steps"][0]["needs"]

        def asks(minute, **more):
            return event("question.ask", minute, id="Q1", title="Which red?", question="Which red?", **{"ticket": "T01", **more})

        needed = {"what": "決定顏色", "since": ago(60)}
        self.assertEqual([needs(stage) for stage in ("等你決定顏色", "要你：決定顏色", "等你：決定顏色")], [needed] * 3)
        self.assertEqual(needs("等你"), {"what": None, "since": ago(60)})
        for stage in ("第一層，等你決定顏色", "要你決定顏色", "等你回答 Q12", "等你回覆Q2的選項", "paint"):
            self.assertIsNone(needs(stage), stage)
        self.assertIsNone(needs("等你決定顏色", status="done"))
        self.assertIsNone(needs("等你決定顏色", asks(30)), "asked since")
        self.assertIsNone(needs("等你決定顏色", asks(70)), "asked before and still open")
        answered = event("question.answer", 65, id="Q1", choice="A")
        self.assertEqual(needs("等你決定顏色", asks(70), answered), needed, "that one was over already")
        self.assertEqual(needs("等你決定顏色", asks(30, ticket="T02")), needed, "a question of another step")
        self.assertIsNone(needs("等你決定顏色", event("ticket.update", 20, id="T01", stage="paint")))
        self.assertEqual(needs("等你決定FAQ2的顏色"), {"what": "決定FAQ2的顏色", "since": ago(60)}, "a number inside another word")

    def test_only_entering_a_stage_makes_a_need(self):
        def needs(*later):
            self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", 80), event("ticket.update", 60, id="T01", stage="等你決定顏色"), *later)
            return self.boards()["purposes"][0]["steps"][0]["needs"]

        def update(minute, **more):
            return event("ticket.update", minute, id="T01", **more)

        asked = event("question.ask", 50, id="Q1", title="Which red?", question="Which red?", ticket="T01")
        answered, blocked, done, again = event("question.answer", 40, id="Q1", choice="A"), update(30, status="blocked"), update(30, status="done"), update(20, status="working")
        needed = {"what": "決定顏色", "since": ago(60)}
        self.assertEqual(needs(blocked), needed, "as old as before")
        self.assertIsNone(needs(asked, answered, blocked))
        self.assertIsNone(needs(asked, answered, done, again))
        self.assertIsNone(needs(done, again), "it ended with the step")
        for later in ([done, update(20, status="working", stage="等你決定顏色")], [update(30, stage="paint"), update(20, stage="等你決定顏色")]):
            self.assertEqual(needs(asked, answered, *later), {**needed, "since": ago(20)}, "entered again")
        for over in ("done", "skipped"):
            ended, edited = update(30, status=over), update(25, stage="等你：確認會議")
            self.assertIsNone(needs(ended, edited), over)
            self.assertIsNone(needs(ended, edited, again), f"{over}: written while it was over")
            self.assertIsNone(needs(update(30, status=over, stage="等你：確認會議"), again), f"{over}: written as it ended")
            self.assertIsNone(needs(ended, update(25, status="skipped", stage="等你：確認會議"), again), f"{over}: ended otherwise")
            reopened = update(20, status="working", stage="等你：確認會議")
            self.assertEqual(needs(ended, edited, reopened), {"what": "確認會議", "since": ago(20)}, f"{over}: given as it began again")
            self.assertIsNone(needs(ended, reopened, update(15, status=over), update(10, status="working")), f"{over}: twice")

    def test_a_question_he_answered_settles_a_need_also_when_it_is_removed(self):
        def needs(*between):
            self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", 80, stage="等你決定顏色"),
                       event("question.ask", 50, id="Q1", title="Which red?", question="Which red?", ticket="T01"), *between, event("question.remove", 20, id="Q1"))
            read = self.boards()
            self.assertEqual(read["questions"], [])
            return read["purposes"][0]["steps"][0]["needs"]

        self.assertIsNone(needs(event("question.answer", 40, id="Q1", choice="A")))
        self.assertEqual(needs(), {"what": "決定顏色", "since": ago(80)}, "taken back before he answered")

    def test_what_was_done_and_made_names_the_agent_that_signed_it(self):
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", 80), event("ticket.update", 70, by=WORKER, id="T01", stage="second coat"),
                   event("activity.add", 60, by=WORKER, id="A1", text="sanded", ticket="T01"), event("deliverable.add", 50, by=None, id="D1", title="list", path="list.md", ticket="T01"))
        purpose = self.boards()["purposes"][0]
        step = purpose["steps"][0]
        self.assertEqual([entry["by"] for entry in step["line"]], [AGENT, WORKER])
        for row in (purpose, step):
            self.assertEqual([row["activity"][0]["by"], row["outputs"][0]["by"]], [WORKER, None])

    def test_an_activity_somebody_else_wrote_anew_names_the_one_whose_words_it_shows(self):
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", 80), event("activity.add", 60, id="A1", text="sanded", ticket="T01"),
                   event("activity.update", 50, by=WORKER, id="A1", text="not sanded"))
        shown = self.boards()["purposes"][0]["activity"][0]
        self.assertEqual((shown["text"], shown["by"], shown["at"]), ("not sanded", WORKER, ago(60)))

    def test_the_read_says_whether_it_has_every_open_agent(self):
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01"))
        self.agents({"id": AGENT, "name": "one", "status": "idle"})
        self.assertTrue(self.boards()["agents_read"])
        self.agents({"id": AGENT, "name": "one"}, {"id": WORKER, "labels": {"paseo.parent-agent-id": [AGENT]}})
        self.assertFalse(self.boards()["agents_read"])
        self.paseo.write_text("#!/bin/sh\nexit 1\n")
        boards = self.boards()
        self.assertEqual((boards["people"], boards["agents_read"], len(boards["purposes"])), ({}, False, 1))

    def test_shared_board_keeps_notes_and_files_without_a_ticket_but_skips_alarm_notes(self):
        self.board(event("run.start", title="Garden"),
                   event("ticket.add", id="T01", title="Seeds", status="working", source={"path": "seed.md"}),
                   event("ticket.add", id="T02", title="Soil", status="working", source={"path": "soil.md"}),
                   event("ticket.add", id="T03", title="Alarm", by=None),
                   event("activity.add", id="A1", text="Rain", by=None),
                   dict(event("deliverable.add", id="D1", title="Weather", path="seed.md", by=None), kind="file"),
                   event("activity.add", id="A2", text="Wind", by=WORKER),
                   dict(event("deliverable.add", id="D2", title="Forecast", path="soil.md", by=WORKER), kind="file"),
                   event("activity.add", id="A3", text="Alarm note", ticket="T03", by=None),
                   dict(event("deliverable.add", id="D3", title="Plan", path="seed.md", ticket="T01"), kind="file"),
                   event("ticket.add", id="T04", title="Plants"),
                   event("activity.add", id="A4", text="Spare seeds", ticket="T04", by=None),
                   dict(event("deliverable.add", id="D4", title="Seedlings", path="soil.md", ticket="T04"), kind="file"),
                   event("ticket.remove", id="T04"),
                   event("ticket.add", id="T05", title="Water", source={"path": "seed.md"}))
        boards = self.boards()
        self.assertEqual([t["id"] for t in boards["tickets"]], ["T02"])
        purpose, = boards["purposes"]
        self.assertEqual([s["id"] for s in purpose["steps"]], ["T01", "T05"])
        self.assertEqual([d["id"] for d in purpose["outputs"]], ["D3"])
        self.assertEqual(purpose["activity"], [])
        self.assertEqual(len(boards.get("unattached", [])), 1)
        rows, = boards["unattached"]
        self.assertEqual((rows["board"], rows["starter"]), (name_of(self.root), AGENT))
        self.assertEqual([(a["id"], a["by"]) for a in rows["activity"]], [("A1", None), ("A2", WORKER), ("A4", None)])
        self.assertEqual([(d["id"], d["by"], d["ticket"]) for d in rows["outputs"]], [("D1", None, None), ("D2", WORKER, None), ("D4", AGENT, None)])

    def test_archived_signers_keep_their_parent_or_the_only_board_starter(self):
        self.board(event("run.start", title="Garden"),
                   event("activity.add", id="A1", text="Wind", by=WORKER),
                   dict(event("deliverable.add", id="D1", title="Forecast", path="soil.md", by=HELPER), kind="file"))
        self.agents({"id": AGENT}, {"id": WORKER, "archivedAt": ago(1), "labels": {"paseo.parent-agent-id": HELPER}},
                    {"id": HELPER, "archivedAt": ago(1), "labels": {"paseo.parent-agent-id": AGENT}})
        boards = self.boards()
        rows, = boards["unattached"]
        self.assertEqual(rows.get("pages"), {WORKER: AGENT, HELPER: AGENT})
        self.assertEqual(set(boards["agents"]), {AGENT})
        self.assertEqual((rows["activity"][0]["by"], rows["outputs"][0]["by"]), (WORKER, HELPER))
        self.agents({"id": AGENT})
        self.assertEqual(self.boards()["unattached"][0].get("pages"), {WORKER: AGENT, HELPER: AGENT})
        self.agents({"id": AGENT}, {"id": 3})
        self.assertNotIn("pages", self.boards()["unattached"][0])

    def test_linked_owner_counts_even_without_a_signature(self):
        self.board(event("run.start", 10, title="Garden"), ticket("T01", 8, "seed.md", WORKER, status="working"),
                   ticket("T02", 7, "soil.md", WORKER), event("activity.add", id="A1", text="Rain", by=WORKER))
        record = self.home / ".local/state/delegated-engineering/pieces.jsonl"
        record.parent.mkdir(parents=True)
        link = dict(board=name_of(self.root), run=ago(10), ticket="T01")
        record.write_text(json.dumps(dict(v=1, kind="add", at=ago(5), id="P1", owner=HELPER, by=HELPER,
                                          title="Seeds", link=link, place="doing")) + "\n")
        record.chmod(0o600)
        self.agents({"id": AGENT}, {"id": HELPER}, {"id": WORKER, "archivedAt": ago(1)})
        boards = self.boards()
        self.assertEqual(boards["tickets"][0]["piece_id"], "P1")
        self.assertNotIn("pages", boards["unattached"][0])

    def test_an_officer_signed_only_an_earlier_run(self):
        self.board(event("run.start", 12, ws=OTHER, title="Shed", by=HELPER),
                   event("run.start", 10, title="Path"), ticket("T01", 9, by=HELPER),
                   event("run.start", 6, title="Garden"), event("activity.add", id="A1", text="Rain", by=WORKER))
        for labels in ({}, {"paseo.parent-agent-id": HELPER}):
            with self.subTest(labels=labels):
                self.agents({"id": AGENT}, {"id": HELPER, "archivedAt": ago(2)},
                            {"id": WORKER, "archivedAt": ago(1), "labels": labels})
                self.assertNotIn("pages", self.boards()["unattached"][0])

    def test_a_missing_parent_is_not_the_board_starter(self):
        self.board(event("run.start", title="Garden"), event("activity.add", id="A1", text="Rain", by=WORKER))
        worker = {"id": WORKER, "archivedAt": ago(1), "labels": {"paseo.parent-agent-id": HELPER}}
        self.agents({"id": AGENT}, worker, {"id": HELPER})
        self.assertEqual(self.boards()["unattached"][0]["pages"], {WORKER: HELPER})
        for parent in ([], [{"id": HELPER, "archivedAt": ago(2)}]):
            with self.subTest(parent=parent):
                self.agents({"id": AGENT}, worker, *parent)
                self.assertNotIn("pages", self.boards()["unattached"][0])

    def test_a_second_officer_on_this_run_rules_out_guessing_the_page(self):
        self.board(event("run.start", ws="shed", by=HELPER, title="Shed"),
                   event("run.start", title="Garden"),
                   event("activity.add", id="A1", text="Rain", by=HELPER),
                   event("activity.add", id="A2", text="Wind", by=WORKER))
        self.agents({"id": AGENT}, {"id": HELPER})
        self.assertNotIn("pages", self.boards()["unattached"][0])
        self.agents({"id": AGENT}, {"id": HELPER},
                    {"id": WORKER, "archivedAt": ago(1), "labels": {"paseo.parent-agent-id": HELPER}})
        self.assertEqual(self.boards()["unattached"][0].get("pages"), {WORKER: HELPER})

    def test_a_board_without_tickets_keeps_only_the_current_runs_notes(self):
        self.board(event("run.start", title="Soil"), event("activity.add", id="A1", text="Mixed"),
                   event("run.start", title="Seeds", by=None), event("activity.add", id="A2", text="Planted", by=None))
        boards = self.boards()
        self.assertFalse(boards["purposes"] or boards["tickets"])
        self.assertEqual(len(boards.get("unattached", [])), 1)
        rows, = boards["unattached"]
        self.assertIsNone(rows["starter"])
        self.assertEqual([a["id"] for a in rows["activity"]], ["A2"])

    def test_a_shared_board_groups_steps_by_card_and_never_makes_steps_up(self):
        self.card("plan", "shed")
        for slug, plan in (("roof", "shed"), ("door", "shed"), ("fence", None)):
            self.card("dev", slug, **({"plan": plan} if plan else {}))
        at = "docs/dev/.spacedock-state/%s.md"
        self.board(event("run.start", 90, title="everything"), ticket("T01", source=at % "roof"), ticket("T02", source=at % "door"),
                   ticket("T03", source=at % "fence", stage="step 2 of 6"), ticket("T04", by=None), ticket("T05", source="docs/plan/.spacedock-state/inbox.md"))
        read = self.boards()
        purpose, = read["purposes"]
        self.assertEqual((purpose["card"], [s["id"] for s in purpose["steps"]], purpose["own_board"], purpose["now"]), ("plan/shed", ["T01", "T02"], False, None))
        self.assertEqual([(t["id"], t["root"], t["stage"]) for t in read["tickets"]], [("T03", "dev/fence", "step 2 of 6"), ("T05", None, None)])
        self.assertEqual({t["finished"] for t in read["tickets"]}, {None})
        self.board(event("run.start", 90, title="everything"), ticket("T01", source=at % "roof"), ticket("T02", source=at % "fence"), event("run.finish", 2))
        self.assertEqual({t["finished"] for t in self.boards()["tickets"]}, {ago(2)})

    def test_a_purpose_names_the_piece_its_steps_belong_to_and_a_plan_leaves_that_to_each_step(self):
        self.card("plan", "shed")
        self.card("dev", "roof", plan="shed")
        self.card("dev", "door", plan="shed")
        self.card("dev", "fence")
        at = "docs/dev/.spacedock-state/%s.md"
        self.board(event("run.start", 90, title="everything"), ticket("T01", source=at % "roof"), ticket("T02", source=at % "door"),
                   ticket("T03", source=at % "fence"), ticket("T04", source=at % "fence"),
                   event("run.start", 80, OTHER, title="roof alone"), ticket("T01", source=at % "roof", ws=OTHER), ticket("T02", ws=OTHER))
        found = {p["title"]: (p["pieces"], [s["card"] for s in p["steps"]]) for p in self.boards()["purposes"]}
        self.assertEqual(found, {"shed": ([], ["dev/roof", "dev/door"]), "fence": (["dev/fence"], ["dev/fence"] * 2), "roof alone": (["dev/roof"], ["dev/roof", None])})

    def test_a_closed_card_ends_its_ticket_and_a_made_title_loses_its_wrapping(self):
        self.card("dev", "roof", archived=True)
        self.board(event("run.start", 90, title="roof"), {**ticket("T01", 80, "docs/dev/.spacedock-state/roof.md", status="working"), "title": "Task roof: Mend the roof (Owner: a-seat)"})
        step, = self.boards()["purposes"][0]["steps"]
        self.assertEqual((step["state"], step["title"]), ("done", "Mend the roof"))

    def test_boards_are_split_by_workspace_and_read_from_linked_worktrees(self):
        tree = self.home / "elsewhere"
        self.git("worktree", "add", "-q", str(tree))
        self.board(event("run.start", 9, title="one"), ticket("T01"), event("run.start", 8, OTHER, title="two"), ticket("T01", ws=OTHER))
        self.board(event("run.start", 9, title="three"), ticket("T01"), folder=tree)
        self.board(event("run.start", 9, title="not ours"), ticket("T01"), folder=self.home)
        self.assertEqual([p["title"] for p in self.boards()["purposes"]], ["one", "two", "three"])
        self.assertEqual(self.read("--only", "boards", "--root", str(tree))["root"], str(self.root))

    def test_every_question_is_kept_with_its_answer_and_only_the_present_run_waits(self):
        options = [{"letter": "A", "label": "red", "consequence": "two coats"}]
        self.board(event("run.start", 90, title="old"), event("question.ask", 80, id="Q1", title="Which red?", question="Which?", options=options),
                   event("question.answer", 70, id="Q1", choice="A", words="Q1 A"), event("question.ask", 65, id="Q2", title="left behind", question="?"),
                   event("run.start", 60, title="new"), ticket("T01"),
                   event("question.ask", 5, id="Q3", title="Which red now?", question="Which?", ticket="T01", background="Why.\nBefore: Q1"))
        asked = {q["id"]: q for q in self.boards()["questions"]}
        self.assertEqual([(i, q["waits"]) for i, q in asked.items()], [("Q1", False), ("Q2", False), ("Q3", True)])
        self.assertEqual((asked["Q1"]["answer"]["choice"], asked["Q1"]["options"][0]["label"]), ("A", "red"))
        self.assertEqual((asked["Q3"]["earlier"], asked["Q2"]["earlier"]), (asked["Q1"]["key"], None))

    def test_a_question_carries_what_he_was_shown_and_each_file_says_whether_it_is_there(self):
        (self.root / "red.md").write_text("# red\n")
        self.board(event("run.start", 90, title="paint"), ticket("T01"),
                   event("question.ask", 5, id="Q1", title="Which red?", question="Which?", ticket="T01", recommend="A", background="Two are left.", big="cannot be undone",
                         files=[{"label": "the reds", "path": "red.md"}, {"label": "a page", "url": "https://example.com"}]),
                   event("question.update", 4, id="Q1", files=[{"label": "the old list", "path": "old.md"}, {"label": "all", "path": "docs"}]))
        asked, = self.boards()["questions"]
        self.assertEqual((asked["recommend"], asked["background"], asked["big"]), ("A", "Two are left.", "cannot be undone"))
        self.assertEqual([(f["label"], f["url"], f["open"], f["gone"]) for f in asked["files"]], [
            ("the reds", None, str(self.root / "red.md"), False), ("a page", "https://example.com", None, False),
            ("the old list", None, None, True), ("all", None, None, False)])

    def test_an_output_names_its_step_and_a_note_its_own_time(self):
        self.board(event("run.start", 90, title="paint"), ticket("T01", 80, status="working"),
                   event("ticket.update", 50, id="T01", note="first coat"), event("ticket.update", 20, id="T01", note="second coat"),
                   event("deliverable.add", 9, id="D1", title="photo", path="photo.png", ticket="T01"), event("deliverable.add", 8, id="D2", title="list", path="list.md"))
        purpose, = self.boards()["purposes"]
        self.assertEqual([(d["id"], d["ticket"], d["gone"]) for d in purpose["outputs"]], [("D1", "T01", True), ("D2", None, True)])
        entry, = purpose["steps"][0]["line"]
        self.assertEqual(entry["notes"], [{"at": ago(50), "text": "first coat"}, {"at": ago(20), "text": "second coat"}])

    def test_a_page_too_large_for_the_preview_says_so(self):
        sizes = {"plain.html": "a" * 2_000_000, "large.html": "a" * 2_200_000, "escaped.html": "\u4e00" * 300_000, "large.png": "a" * 2_200_000}
        for name, body in sizes.items():
            (self.root / name).write_text(body)
        self.board(event("run.start", 90, title="paint"), ticket("T01"),
                   *(event("deliverable.add", 9, id=name, title=name, path=name, ticket="T01") for name in sizes))
        purpose, = self.boards()["purposes"]
        self.assertEqual([d["id"] for d in purpose["outputs"] if d["too_big"]], ["large.html", "escaped.html"])

    def test_everyone_who_wrote_a_step_is_named(self):
        self.agents({"id": AGENT, "name": "one", "status": "idle"}, {"id": WORKER, "name": "two", "status": "idle", "workspaceId": WS, "labels": {"seat": "helper"}})
        self.board(event("run.start", 9, title="paint"), ticket("T01"), ticket("T02"), ticket("T03", by=WORKER))
        self.assertEqual(self.boards()["people"], {AGENT: {"name": "one", "seat": None, "workspaceId": None}, WORKER: {"name": "two", "seat": "helper", "workspaceId": WS}})

    def since(self):
        rows = self.boards()
        return {s["id"]: (s["state"], s["state_since"]) for s in rows["tickets"] + [s for p in rows["purposes"] for s in p["steps"]]}

    def test_a_step_under_way_is_silent_after_an_hour_without_a_word_of_its_own(self):
        self.agents({"id": AGENT, "status": "idle"})
        self.board(event("run.start", 900, title="paint"), ticket("T01", 800, status="working"), ticket("T02", 800, status="working"),
                   ticket("T03", 800, status="working"), ticket("T04", 800, status="working"), ticket("T05", 800),
                   event("ticket.update", 61, id="T01", stage="second coat"), event("activity.add", 59, id="A1", text="sanded", ticket="T02"),
                   event("question.ask", 700, id="Q1", question="Which red?", ticket="T03"), event("question.answer", 20, id="Q1", words="dark"),
                   event("activity.add", 5, by=None, id="A2", text="alarm", ticket="T04"))
        self.assertEqual(self.since(), {"T01": ("silent", ago(61)), "T02": ("working", ago(800)), "T03": ("working", ago(800)),
                                        "T04": ("silent", ago(800)), "T05": ("todo", None)})

    def test_a_step_last_moved_no_earlier_than_it_fell_silent(self):
        self.agents({"id": AGENT, "status": "idle"})
        self.board(event("run.start", 900, title="paint"), ticket("T01", 800, status="working", source="docs/notes/fence.md"),
                   ticket("T02", 800, source="docs/notes/shed.md"), event("ticket.update", 480, id="T01", stage="second coat"),
                   event("activity.add", 420, id="A1", text="sanded", ticket="T01"))
        rows = self.boards()
        step, = [s for p in rows["purposes"] for s in p["steps"] if s["id"] == "T01"] + [s for s in rows["tickets"] if s["id"] == "T01"]
        self.assertEqual((step["state_since"], step["updated"]), (ago(420), ago(420)))

    def test_silence_names_the_last_signed_event_and_reads_the_same_in_plain_text(self):
        self.board(event("run.start", 400, title="paint"), ticket("T01", 350, status="working", stage="sand"),
                   event("activity.add", 240, id="A1", ticket="T01", text="sanded"),
                   event("activity.update", 180, id="A1", text="sanded the door"),
                   event("activity.add", 5, by=None, id="A2", text="alarm", ticket="T01"))
        step, = self.boards()["purposes"][0]["steps"]
        self.assertEqual((step["state"], step["state_since"], step["news"]), ("silent", ago(180), "sanded the door"))
        output = subprocess.check_output([sys.executable, DE, "fleet", "progress", "--root", self.root], text=True, env=self.env)
        self.assertEqual(next(line.split()[0] for line in output.splitlines() if "T01" in line.split()), step["state"])

    def test_an_answer_to_an_earlier_run_moves_no_step_of_this_one(self):
        self.board(event("run.start", 900), ticket("T01", 890), event("question.ask", 880, id="Q1", question="Which red?", ticket="T01"),
                   event("run.finish", 870), event("run.start", 200), ticket("T01", 190), ticket("T02", 190),
                   event("question.answer", 5, id="Q1", words="dark"))
        rows = self.boards()
        steps = {s["id"]: s["updated"] for s in [s for p in rows["purposes"] for s in p["steps"]] + rows["tickets"]}
        self.assertEqual(steps, {"T01": ago(190), "T02": ago(190)})

    def test_who_answers_a_question_of_an_earlier_run_has_no_part_in_this_one(self):
        self.agents({"id": AGENT, "status": "idle"},
                    {"id": WORKER, "status": "running", "createdAt": ago(100), "labels": {"paseo.parent-agent-id": HELPER, "ticket": "T01"}})
        self.board(event("run.start", 900, title="paint"), event("question.ask", 880, by=HELPER, id="Q1", question="Which red?"),
                   event("run.start", 200, title="paint"), ticket("T01", 190, status="working"), event("question.answer", 5, by=HELPER, id="Q1", words="dark"))
        self.assertEqual(self.since(), {"T01": ("silent", ago(190))})
        self.assertEqual([p["last"] for p in self.boards()["purposes"]], [ago(190)])

    def test_only_an_agent_that_has_the_step_keeps_it_running(self):
        steps = [ticket(name, 300, status="working", source="docs/notes/%s.md" % name) for name in ("T01", "T02")]
        label = {"paseo.parent-agent-id": AGENT, "ticket": "T01"}
        made = lambda minutes, labels: {"id": WORKER, "status": "running", "createdAt": ago(minutes), "labels": labels}
        for rows, running in (
            # The one that writes both steps runs, and may be busy with either or with something else.
            (({"id": AGENT, "status": "running"},), []),
            (({"id": AGENT, "status": "idle"}, made(200, label)), ["T01"]),
            (({"id": AGENT, "status": "idle"}, {**made(200, label), "status": "idle"}), []),
            # The number is of an earlier run, or of another board.
            ((made(400, label),), []),
            ((made(200, {**label, "paseo.parent-agent-id": WORKER}),), []),
        ):
            self.agents(*rows)
            self.board(event("run.start", 400, title="paint"), *steps)
            self.assertEqual([name for name, (state, _) in self.since().items() if state == "working"], running, rows)
        # The worker of one step ran a command that wrote the stage of the other.
        self.agents({"id": AGENT, "status": "idle"}, made(200, label))
        self.board(event("run.start", 400, title="paint"), *steps, event("ticket.update", 90, by=WORKER, id="T02", stage="second coat"))
        self.assertEqual({name: state for name, (state, _) in self.since().items()}, {"T01": "working", "T02": "silent"})

    def test_an_agent_has_the_step_its_label_names_or_else_the_only_one_under_way_it_said_the_last_word_of(self):
        label = {"id": WORKER, "createdAt": ago(200), "labels": {"paseo.parent-agent-id": AGENT, "ticket": "T01"}}
        first, last_word = ticket("T01", 300, status="working"), event("activity.add", 83, by=WORKER, id="A1", text="sanded", ticket="T01")
        elsewhere = [first, event("run.start", 400, ws=OTHER, title="fence"), ticket("T02", 120, ws=OTHER, by=WORKER, status="working")]
        for name, records, runs, working in (
            ("signed it, another spoke last", [first, last_word], {"id": AGENT}, []),
            ("spoke last", [first, last_word], {"id": WORKER}, ["T01"]),
            ("the label is of the first board", elsewhere, label, ["T01"]),
            ("another signs the labelled step later", [first, event("ticket.update", 83, by=HELPER, id="T01", stage="second coat")], label, ["T01"]),
            ("no label", elsewhere, {"id": WORKER}, ["T02"]),
            ("a second under way", [first, ticket("T02", 300, status="working")], {"id": AGENT}, []),
            ("a second not begun", [first, ticket("T02", 300)], {"id": AGENT}, ["T01"]),
            ("a second finished", [first, ticket("T02", 300, status="done")], {"id": AGENT}, ["T01"]),
            ("a second paused behind it", [first, ticket("T02", 300, status="working", waitsFor="T01")], {"id": AGENT}, ["T01"]),
            ("a second in a run that ended", [*elsewhere, event("run.finish", 90, ws=OTHER), last_word], {"id": WORKER}, ["T01"]),
        ):
            with self.subTest(name):
                self.agents({**runs, "status": "running"}, {"id": WORKER if runs["id"] == AGENT else AGENT, "status": "idle"})
                self.board(event("run.start", 400, title="paint"), *records)
                self.assertEqual([step for step, (state, _) in self.since().items() if state == "working"], working)

    def test_an_agent_whose_creation_time_cannot_be_read_has_no_step_and_all_else_stands(self):
        self.board(event("run.start", 400, title="paint"), ticket("T01", 300, status="working"), ticket("T02", 5, status="working"))
        for made, who, labels in ((made, *of) for made in ("broken", "2020-01-01T00:00:00") for of in (
                (WORKER, {"paseo.parent-agent-id": AGENT, "ticket": "T01"}), (AGENT, {}), (AGENT, {"paseo.parent-agent-id": WORKER, "ticket": "T09"}))):
            self.agents({"id": who, "name": "painter", "status": "running", "createdAt": made, "labels": labels})
            read = self.read("--only", "boards")
            self.assertEqual((self.states(read["boards"]["purposes"][0]), list(read["boards"]["agents"])), ({"T01": "silent", "T02": "working"}, [who]))
            self.assertEqual([who in line for line in read["failed"]], [True])

    def test_a_label_names_the_step_of_one_folder_and_not_of_another_with_the_same_name(self):
        trees = [self.home / side / "shed" for side in ("left", "right")]
        for tree, by in zip(trees, (AGENT, HELPER)):
            self.git("worktree", "add", "-q", "-b", tree.parent.name, str(tree))
            self.board(event("run.start", 400, title=tree.parent.name), ticket("T01", 300, by=by, status="working"), folder=tree)
        self.agents({"id": WORKER, "status": "running", "createdAt": ago(200), "labels": {"paseo.parent-agent-id": AGENT, "ticket": "T01"}})
        self.assertEqual({p["folder"]: self.states(p) for p in self.boards()["purposes"]},
                         {str(trees[0]): {"T01": "working"}, str(trees[1]): {"T01": "silent"}})

    def test_a_board_has_one_name_by_its_whole_folder_and_a_person_reads_the_folder(self):
        trees = [self.home / side / "shed" for side in ("left", "right")]
        for tree in trees:
            self.git("worktree", "add", "-q", "-b", tree.parent.name, str(tree))
            self.board(event("run.start", 90, title="own"), ticket("T01", 80), event("question.ask", 70, id="Q1", question="Which red?", ticket="T01"),
                       event("run.start", 90, ws=OTHER, title="shared"), *(ticket(name, 80, "notes/%s.md" % page, ws=OTHER) for name, page in
                                                                          (("T01", "a"), ("T02", "a"), ("T03", "b"))), folder=tree, tail="{broken\n")
        read = self.read("--only", "boards")
        boards = read["boards"]
        own, shared = ({name_of(tree, ws) for tree in trees} for ws in (WS, OTHER))
        self.assertEqual({p["id"] for p in boards["purposes"]}, own | {name + "/notes/a.md" for name in shared})
        self.assertEqual({p["board"] for p in boards["purposes"]}, own | shared)
        self.assertEqual({t["board"] for t in boards["tickets"]}, shared)
        self.assertEqual({(q["board"], q["key"]) for q in boards["questions"]}, {(name, name + "#Q1") for name in own})
        printed = subprocess.run([sys.executable, DE, "fleet", "progress", "--only", "boards", "--root", self.root], capture_output=True, text=True, env=self.env).stdout
        for tree in trees:
            self.assertEqual([str(tree) in line for line in read["failed"]].count(True), 1)
            self.assertIn(str(tree), printed)
            self.assertNotIn(name_of(tree).split(":")[0], printed + "".join(read["failed"]))

    def test_an_agent_counts_as_the_maker_on_a_board_where_it_signed_any_event_of_the_run(self):
        self.agents({"id": WORKER, "status": "running", "createdAt": ago(200), "labels": {"paseo.parent-agent-id": AGENT, "ticket": "T01"}})
        start = lambda by: event("run.start", 400, by=by, title="paint")
        step = ticket("T01", 300, by=HELPER, status="working")
        for name, records, state in (
            ("the start", [start(AGENT), step], "working"),
            ("the ticker", [start(HELPER), step, event("ticker.set", 290, text="mixing paint")], "working"),
            ("a question for the whole board", [start(HELPER), step, event("question.ask", 290, id="Q1", question="Which red?")], "working"),
            ("an activity tied to nothing", [start(HELPER), step, event("activity.add", 290, id="A1", text="opened the shed")], "working"),
            ("an earlier run alone", [event("run.start", 500, title="roof"), start(HELPER), step], "silent"),
            ("nothing", [start(HELPER), step], "silent"),
        ):
            with self.subTest(name):
                self.board(*records)
                self.assertEqual(self.since()["T01"], (state, ago(300)))

    def test_what_a_run_left_when_it_ended_neither_runs_nor_is_stuck(self):
        self.agents({"id": AGENT, "status": "running"})
        self.board(event("run.start", 90, title="paint"), ticket("T01", 80, status="done"), ticket("T02", 5, status="working"), ticket("T03", 80, status="blocked"),
                   ticket("T04", 80, status="working", waitsFor="T03"), ticket("T05", 80), event("question.ask", 70, id="Q1", question="Which red?", ticket="T05"),
                   event("run.finish", 2))
        self.assertEqual(list(self.boards()["starts"].values()), [ago(90)])
        self.assertEqual(self.since(), {"T01": ("done", None), **{name: ("unfinished", ago(2)) for name in ("T02", "T03", "T04", "T05")}})

    def test_stuck_reason_reaches_the_mark_and_last_news(self):
        self.board(event("run.start", 300, title="plant"),
                   ticket("T1", 250, status="working"), event("stuck.set", 200, id="S1", ticket="T1", reason="wet soil"),
                   ticket("T2", 250, status="working"), event("stuck.set", 200, id="S2", ticket="T2", text="no pots", reason="unused"),
                   ticket("T3", 250, status="working"), event("stuck.set", 200, id="S3", ticket="T3", reason="no seeds"),
                   event("stuck.clear", 190, id="S3", by=None))
        first, second, cleared = self.boards()["purposes"][0]["steps"]
        self.assertEqual(first["mark"], {"text": "wet soil", "by": AGENT})
        self.assertEqual(second["mark"]["text"], "no pots")
        self.assertEqual(cleared["news"], "no seeds")

    def test_what_is_reported_blocked_is_stuck_at_once_and_the_step_behind_it_says_so(self):
        self.board(event("run.start", 90, title="paint"), ticket("T01", 80, status="working"), event("ticket.update", 9, id="T01", status="blocked"),
                   event("ticket.update", 3, id="T01", stage="no paint"), ticket("T02", 80, waitsFor="T01"), ticket("T03", 80, waitsFor="T02"),
                   ticket("T04", 5, status="working"), event("stuck.set", 2, id="S1", ticket="T04", text="no brush"))
        self.assertEqual(self.since(), {"T01": ("stuck", ago(9)), "T02": ("queued", None), "T03": ("queued", None), "T04": ("stuck", ago(2))})
        self.assertEqual([s["waits_for_stuck"] for s in self.boards()["purposes"][0]["steps"]], [False, True, False, False])

    def test_a_step_that_began_and_waits_for_another_is_paused_whoever_runs(self):
        steps = [ticket("T01", 80, status="working"), ticket("T02", 80, status="working", waitsFor="T01"), ticket("T03", 5, status="working", waitsFor="T02")]
        self.agents({"id": AGENT, "status": "idle"}, {"id": WORKER, "status": "running", "createdAt": ago(4), "labels": {"paseo.parent-agent-id": AGENT, "ticket": "T02"}})
        self.board(event("run.start", 90, title="paint"), *steps)
        self.assertEqual(self.since(), {"T01": ("silent", ago(80)), "T02": ("paused", ago(80)), "T03": ("paused", ago(5))})
        self.assertEqual([(s["waits_for_id"], s["waits_for_stuck"]) for s in self.boards()["purposes"][0]["steps"]], [(None, False), ("T01", False), ("T02", False)])
        for clears in (event("ticket.update", 1, id="T01", status="done"), event("ticket.update", 1, id="T02", waitsFor=None)):
            self.board(event("run.start", 90, title="paint"), *steps, clears)
            self.assertEqual(self.since()["T02"], ("working", ago(80)))

    def test_nothing_waits_for_a_step_whose_card_is_closed(self):
        self.card("dev", "roof", archived=True)
        self.commit()
        self.agents({"id": AGENT, "status": "idle"})
        self.board(event("run.start", 90, title="roof"), ticket("T01", 80, "docs/dev/.spacedock-state/roof.md", status="working"),
                   ticket("T02", 80, status="working", waitsFor="T01"))
        self.assertEqual(self.since(), {"T01": ("done", None), "T02": ("silent", ago(80))})

    def test_a_silent_step_with_an_announced_time_ahead_is_neither_running_nor_stuck(self):
        for minutes, state in ((-30, "announced"), (30, "silent")):
            self.board(event("run.start", 900, title="paint"), ticket("T01", 800, status="working"), event("ticket.update", 300, id="T01", eta=ago(minutes)))
            self.assertEqual(self.since(), {"T01": (state, ago(300))})

    def test_an_announced_time_that_cannot_be_read_is_named_and_harms_no_other_step(self):
        self.agents({"id": AGENT, "status": "idle"})
        for eta in ("this evening", "2030-01-01T00:00:00"):
            self.board(event("run.start", 900, title="paint"), ticket("T01", 300, status="working"), event("ticket.update", 200, id="T01", eta=eta),
                       ticket("T02", 5, waitsFor="T01"))
            self.assertEqual(self.since(), {"T01": ("silent", ago(300)), "T02": ("queued", None)})
            self.assertEqual(len(self.read("--only", "boards")["failed"]), 1)

    def map_slices(self, *slices):
        folder = self.root / "docs/plan/.spacedock-state/blueprint"
        folder.mkdir(exist_ok=True)
        cards = [{"id": "card-o", "type": "outcome", "text": "Grow herbs"}, {"id": "card-b", "type": "bet", "text": "Pots"}]
        placements = [{"card": "card-b", "board": "card-o", "rank": 1}]
        for i, fields in enumerate(slices):
            key = "card-s%d" % i
            cards.append({"id": key, "type": "slice", "text": key, **fields})
            placements.append({"card": key, "board": "card-b", "rank": i})
        (folder / "map.json").write_text(json.dumps({"cards": cards, "placements": placements}))

    def test_map_slices_without_tasks_keep_their_progress_without_a_date(self):
        states = [None, "no-acceptance-method", "incomplete", "not-started", "unknown", [],
                  "in-progress", "waiting", "agent-observed", "evidence-observed", "person-observed", "done"]
        self.map_slices({}, *({"state": state} for state in states))
        read = self.read("--only", "work")
        self.assertEqual(read["failed"], [])
        pieces = read["outcomes"][0]["bets"][0]["pieces"]
        self.assertEqual([(p["state"], p["moved"]) for p in pieces], [("todo", None)] * 7 + [("moving", None)] * 3 + [("done", None)] * 3)

    def test_map_slice_with_a_task_still_uses_its_task(self):
        self.map_slices({"state": "done"})
        self.card("dev", "pots", status="scope", map="[card-s0]")
        piece, = self.read("--only", "work")["outcomes"][0]["pieces"]
        self.assertEqual((piece["key"], piece["state"]), ("dev/pots", "todo"))

    def test_map_slices_roll_up_to_the_bet_and_outcome_without_dates(self):
        for states, expected in [(("done", None), "moving"), (("waiting", None), "moving"),
                                 (("done", "person-observed"), "done"), ((None, None), "todo")]:
            with self.subTest(states=states):
                self.map_slices(*({"state": state} for state in states))
                outcome, = self.read("--only", "work")["outcomes"]
                for node in (outcome, outcome["bets"][0]):
                    self.assertEqual((node["state"], node["moved"]), (expected, None))

    def test_map_slices_count_in_the_plain_report(self):
        self.map_slices({"state": "done"}, {"state": "in-progress"}, {})
        report = subprocess.check_output([sys.executable, DE, "fleet", "progress", "--only", "work", "--root", self.root], text=True, env=self.env)
        self.assertIn("moving   1/3  Grow herbs", report)

    def test_merged_work_a_person_can_meet_is_untried_until_he_tried_it(self):
        walk = "## Scope\n\nWalk: user | he opens the door\n"
        self.card("dev", "door", walk, archived=True, status="done", pr="pr-merge:7", captain_tried="no", map="[card-s1]")
        self.card("dev", "hinge", "## Scope\n\nWalk: none (inside)\n", archived=True, status="done", pr="pr-merge:8", captain_tried="no", map="[card-s2]")
        self.card("dev", "loose-end", status="scope")
        cells = [("card-o", "outcome", "The shed opens"), ("card-b", "bet", "A door"), ("card-s1", "slice", "door"), ("card-s2", "slice", "hinge")]
        folder = self.root / "docs/plan/.spacedock-state/blueprint"
        folder.mkdir()
        (folder / "map.json").write_text(json.dumps({"cards": [{"id": i, "type": t, "text": x, "state": None} for i, t, x in cells], "placements": [
            {"card": c, "board": b, "rank": r} for c, b, r in (("card-o", "root", "1"), ("card-b", "card-o", "1"), ("card-s1", "card-b", "1"), ("card-s2", "card-b", "2"))]}))
        self.board(event("run.start", 9, title="doors"), ticket("T01", source="docs/dev/.spacedock-state/_archive/door.md"))
        self.commit()
        read = self.read()
        outcome, = read["outcomes"]
        self.assertEqual((outcome["state"], {p["key"]: p["state"] for p in outcome["pieces"]}), ("untried", {"dev/door": "untried", "dev/hinge": "done"}))
        self.assertEqual([(p["key"], p["state"]) for p in read["loose"]], [("dev/loose-end", "todo")])
        self.assertEqual((read["boards"]["purposes"][0]["outcome"], read["boards"]["purposes"][0]["bet"]), ("card-o", "card-b"))

    def test_a_purpose_says_its_name_and_why_and_a_missing_line_is_not_recorded(self):
        folder = self.root / "docs/plan/.spacedock-state/purposes"
        folder.mkdir()
        self.card("plan", "shed")
        self.card("dev", "roof", plan="shed")
        (folder / "shed.md").write_text("---\nname: The shed\nwhy: \"it leaks\"\nsaid: 2026-01-02\nwhere: Q1\nserves: plan/shed\n---\n\n## Names\n\ndev/roof: The roof\nmain-fo: Main\n")
        (folder / "paint.md").write_text("---\nname: Paint\nserves: plan/shed, dev/roof\nboard: %s\n---\n" % name_of(self.root, OTHER))
        (folder / "gate.md").write_text("---\nwhy: \"it squeaks\"\nserves: step T04\n---\n")
        at = "docs/dev/.spacedock-state/roof.md"
        self.board(event("run.start", 9, title="all"), ticket("T01", source=at), ticket("T02", source=at), ticket("T03", source="notes.md"), ticket("T04"),
                   event("run.start", 8, OTHER, title="paint"), ticket("T01", ws=OTHER), event("run.start", 7, "wks_" + "c" * 16, title="unnamed"), ticket("T01", ws="wks_" + "c" * 16))
        read = self.read("--only", "boards")
        said = {p["title"]: (p["name"], p["why"] and p["why"]["why"]) for p in read["boards"]["purposes"]}
        self.assertEqual(said, {"shed": ("The shed", '"it leaks"'), "paint": ("Paint", None), "unnamed": (None, None)})
        self.assertEqual({p["title"]: p["same_as"] for p in read["boards"]["purposes"]}, {"shed": name_of(self.root, OTHER), "paint": None, "unnamed": None})
        self.assertEqual({p["title"]: p["pieces"] for p in read["boards"]["purposes"]}, {"shed": [], "paint": ["dev/roof"], "unnamed": []})
        self.assertEqual({t["id"]: t["why"] and t["why"]["why"] for t in read["boards"]["tickets"]}, {"T03": None, "T04": '"it squeaks"'})
        self.assertEqual((read["names"]["dev/roof"], read["names"]["main-fo"]), ("The roof", "Main"))

    def test_a_why_without_date_or_place_is_printed_alone(self):
        folder = self.root / "docs/plan/.spacedock-state/purposes"
        folder.mkdir()
        self.board(event("run.start", 9, title="paint"), ticket("T01"))
        for more, printed in (("", '"it leaks"'), ("said: 2026-01-02\n", '"it leaks" (2026-01-02)'), ("said: 2026-01-02\nwhere: Q1\n", '"it leaks" (2026-01-02, Q1)')):
            (folder / "shed.md").write_text("---\nwhy: \"it leaks\"\n%sserves: paint\nboard: %s\n---\n" % (more, name_of(self.root)))
            done = subprocess.run([sys.executable, DE, "fleet", "progress", "--only", "boards", "--root", self.root], capture_output=True, text=True, env=self.env)
            self.assertIn("    why: %s\n" % printed, done.stdout)

    def test_a_line_it_cannot_use_is_named_and_the_rest_is_read(self):
        good = [event("run.start", 90, title="Paint the shed"), ticket("T01", 80, status="working")]
        bad = ["{truncated", json.dumps([]), json.dumps(event("ticket.add")), json.dumps(event("ticket.add", id="T09", source="a page")),
               json.dumps(event("question.ask", id="Q9", options=["red"])), json.dumps(event("question.ask", id="Q9", options=[{"letter": "A", "label": ["red"]}])),
               json.dumps({**ticket("T09"), "estimateMin": float("nan")}), json.dumps({**ticket("T09"), "estimateMin": True}), json.dumps({**ticket("T09"), "v": 2}), json.dumps({**ticket("T09"), "ts": "2026-01-02T03:00:00"})]
        for line in bad:
            self.board(*good, tail=line + "\n" + json.dumps(event("question.ask", 5, id="Q1", question="Which red?")) + "\n")
            read = self.read("--only", "boards")
            self.assertEqual(len(read["failed"]), 2 if "Q9" in line else 1, line)
            purpose, = read["boards"]["purposes"]
            self.assertEqual((list(self.states(purpose)), [q["id"] for q in read["boards"]["questions"]]), (["T01"], ["Q1"]), line)
        self.board(*good, tail='{"v": 1, "type": "ticket.a')
        self.assertEqual(self.read("--only", "boards")["failed"], [], "still being written")

    def test_broken_fields_keep_the_reader_order_and_nested_error(self):
        for fields, reason in [
            ({"status": 4, "title": []}, "ValueError: no usable `title`"),
            ({"options": [1]}, "AttributeError: 'int' object has no attribute 'get'"),
            ({"files": [1]}, "AttributeError: 'int' object has no attribute 'get'"),
        ]:
            with self.subTest(fields=fields):
                self.board(event("run.start", 4), event("question.ask", id="Q1", **fields))
                self.assertTrue(self.read("--only", "boards")["failed"][0].endswith(reason))

    def test_a_question_whose_line_cannot_be_used_is_named_until_the_record_settles_it(self):
        start, step = event("run.start", 90, title="Paint the shed"), ticket("T01", 80)
        asks, broken = event("question.ask", 60, id="Q1", question="Which red?"), event("question.ask", 60, id="Q1", options="red")
        again = event("run.start", 30, title="Paint the roof")
        said = event("question.answer", 40, id="Q1", choice="A")
        cut = json.dumps(asks)[:40]

        def read(*events):
            lines = "".join((line if isinstance(line, str) else json.dumps(line)) + "\n" for line in events)
            self.board(tail=lines)
            told = self.read("--only", "boards")
            named = [why for why in told["failed"] if ", Q1: " in why]
            return named, [key.rsplit("#")[-1] for key in told["boards"]["closed"]], list(told["boards"]["runs"].values()), told["failed"]

        named, closed, since, failed = read(start, step, broken)
        where = "%s, %s" % (self.root, start["ws"])
        self.assertEqual((named, closed, since), (["%s, Q1: line 3: ValueError: no usable `options`" % where], [], [ago(90)]))
        self.assertEqual(failed[0], "Progress, %s: 1 lines left out, line 3: ValueError: no usable `options`" % self.root)
        for later, over in ((said, ["Q1"]), (event("question.remove", 40, id="Q1"), ["Q1"]), (asks, []), (again, [])):
            self.assertEqual(read(start, step, broken, later)[:2], ([], over), later["type"])
        self.assertEqual(read(start, step, asks, said, broken)[:2], ([], []), "it is still there")
        # What settled it says whether he answered, and what.
        removed, never = event("question.remove", 30, id="Q1"), event("question.answer", 40, id="Q1", choice="B", words="the matt one", by=AGENT)
        told = {"at": ago(40), "choice": "B", "words": "the matt one", "by": AGENT, "since": ago(90)}
        exact, anew = {**told, "since": ago(60)}, {**told, "since": ago(50)}
        for lines, answered in (((broken, never), [told]), ((cut, never), [told]), ((broken, never, removed), [told]), ((asks, never, removed), [exact]),
                                ((broken, never, again), [told]), ((asks, event("question.remove", 50, id="Q1"), broken, never), [anew]),
                                ((broken, removed), []), ((asks, removed), []), ((broken, never, again, asks), [])):
            read(start, step, *lines)
            self.assertEqual(list(self.boards()["answered"].values()), answered, lines)
        # The number of an earlier question, asked anew by the damaged line: the answer is not that one's.
        read(event("run.start", 95), event("question.ask", 94, id="Q1", question="Which blue?"), start, step, broken, never)
        self.assertEqual((self.boards()["questions"], list(self.boards()["answered"].values())), ([], [told]))
        read(never, step)
        self.assertEqual(self.boards()["answered"], {}, "no line says when that number began")
        self.assertEqual(read(start, step, asks, event("question.remove", 50, id="Q1"), broken)[1], [], "asked anew since")
        # Nobody can say which one a cut line was, but what came after it can settle it.
        self.assertEqual([read(start, step, cut)[:2], read(start, step, cut, said)[:2]], [([], []), ([], ["Q1"])])
        self.assertEqual(read(start, step, cut, again)[2], [ago(30)])
        self.assertEqual(read(start, event("run.finish", 20))[2], [ago(20)])

    def test_a_refused_line_is_no_word_about_its_step(self):
        self.board(event("run.start", 900, title="paint"), ticket("T01", 800, status="working"), event("ticket.update", 5, id="T01", status=None))
        read = self.read("--only", "boards")
        purpose, = read["boards"]["purposes"]
        self.assertEqual((len(read["failed"]), purpose["last"], self.since()), (1, ago(800), {"T01": ("silent", ago(800))}))

    def test_no_record_that_is_not_utf_8_is_shown_with_other_letters(self):
        self.board(event("run.start", 90), ticket("T01"), ticket("T02"))
        self.card("dev", "door", "one")
        broken = [*self.home.glob(".local/state/paseo-progress/*/progress.jsonl"), self.root / "docs/dev/.spacedock-state/door.md"]
        for path, word in zip(broken, (b"step T02", b"one")):
            path.write_bytes(path.read_bytes().replace(word, b"\xff"))
        read = self.read("--only", "boards")
        self.assertEqual((len(read["failed"]), list(self.states(read["boards"]["purposes"][0]))), (2, ["T01"]))

    def test_half_a_letter_that_json_can_hold_is_printed_again(self):
        half = "Red or \ud83d"
        self.board(event("run.start", 90), ticket("T01"), tail=json.dumps(event("question.ask", id="Q1", question=half)) + "\n")
        self.assertEqual(self.boards()["questions"][0]["question"], half)

    def test_a_line_separator_inside_a_text_ends_no_line(self):
        self.board(event("run.start", 90), event("question.ask", 5, id="Q1", question="Which red?"), event("question.answer", 4, id="Q1", words="dark\u2028matt"))
        question, = self.boards()["questions"]
        self.assertEqual((question["waits"], question["answer"]["words"]), (False, "dark\u2028matt"))

    def test_an_event_of_an_unknown_type_moves_nothing(self):
        self.board(event("run.start", 90), ticket("T01", 80, status="working"), event("cat.fed", 1))
        purpose, = self.boards()["purposes"]
        self.assertEqual((purpose["last"], purpose["steps"][0]["state"]), (ago(80), "silent"))

    def test_only_watch_boards_add_links_and_a_damaged_register_is_not_no_link(self):
        self.env["DE_WATCH_BETS"] = "1"
        self.assertNotIn("goals", self.read())
        self.assertNotIn("goals", self.read("--only", "work"))
        path = self.home / ".local/state/delegated-engineering/bets.jsonl"
        first = self.read("--only", "boards")
        self.assertIn(str(path), first["sources"])
        self.assertFalse(first["goals"]["failed"])
        self.assertFalse(path.exists())
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("broken\n")
        path.chmod(0o600)
        self.assertTrue(self.read("--only", "boards")["goals"]["failed"])

    def test_a_damaged_map_is_named_and_the_questions_are_still_read(self):
        page = self.root / "docs/plan/.spacedock-state/blueprint/map.json"
        page.parent.mkdir()
        self.board(event("question.ask", 5, id="Q1", question="Which red?"))
        for text in ("{", "[]", json.dumps({"cards": [{"id": "card-1"}], "placements": []})):
            page.write_text(text)
            read = self.read("--only", "boards")
            self.assertEqual(([q["id"] for q in read["boards"]["questions"]], len(read["failed"])), (["Q1"], 1), text)
        self.assertEqual(self.read("--only", "work")["outcomes"], [])
        good = {"id": "card-o", "type": "outcome", "text": "The shed opens"}
        for card in ({**good, "text": ""}, {**good, "type": ["outcome"]}, {**good, "id": 7}, "card"):
            page.write_text(json.dumps({"cards": [card, {**good, "id": "card-2"}], "placements": [
                {"card": "card-2", "board": "root", "rank": 1}, {"card": "card-3", "board": "card-4", "rank": "1"}, {"card": "card-4", "board": "card-3", "rank": "1"}]}))
            read = self.read()
            self.assertEqual(([o["id"] for o in read["outcomes"]], [q["id"] for q in read["boards"]["questions"]], len(read["failed"])), (["card-2"], ["Q1"], 1), card)

    def test_questions_of_two_projects_whose_folders_share_a_name_have_different_keys(self):
        other = self.home / "elsewhere" / self.root.name
        other.mkdir(parents=True)
        subprocess.run(["git", "-C", other, "init", "-q"], check=True)
        keys = set()
        for folder in (self.root, other):
            self.board(event("question.ask", ws=None, id="Q1", question="Which red?"), folder=folder)
            keys |= {q["key"] for q in self.read("--only", "boards", "--root", folder)["boards"]["questions"]}
        self.assertEqual(len(keys), 2)

    def test_steps_that_share_one_card_keep_their_own_titles(self):
        self.card("dev", "roof")
        self.card("dev", "door")
        folder = self.root / "docs/plan/.spacedock-state/purposes"
        folder.mkdir()
        (folder / "shed.md").write_text("---\nname: The shed\nserves: dev/roof\n---\n\n## Names\ndev/door: The door\n")
        at = "docs/dev/.spacedock-state/%s.md"
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", source=at % "roof"), ticket("T02", source=at % "roof"))
        purpose, = self.boards()["purposes"]
        self.assertEqual((purpose["name"], [step["name"] for step in purpose["steps"]]), ("The shed", [None, None]))
        self.board(event("run.start", 90, title="Paint the door"), ticket("T01", source=at % "door"))
        self.assertEqual([step["name"] for step in self.boards()["purposes"][0]["steps"]], ["The door"])

    def test_whatever_is_recorded_changes_a_file_that_the_read_named(self):
        def git(folder, *args):
            subprocess.run(["git", "-C", folder, "-c", "user.name=Demo", "-c", "user.email=demo@example.test", "-c", "commit.gpgsign=false", *args], check=True, capture_output=True)

        dev, plan, review = (self.root / "docs" / workflow / ".spacedock-state" for workflow in ("dev", "plan", "review"))
        self.card("dev", "roof")
        self.board(event("run.start", 90, title="Paint the shed"))
        git(self.root, "commit", "-q", "--allow-empty", "-m", "Begin")
        git(dev, "init", "-q")
        git(dev, "commit", "-q", "--allow-empty", "-m", "Begin")
        git(dev, "worktree", "add", "-q", "--detach", review)
        tree = self.home / "tree"
        done = {
            "a line on the board": ("boards", lambda: self.board(event("run.start", 90, title="Paint the shed"), ticket("T01"))),
            "a word in a card": ("boards", lambda: self.card("dev", "roof", "Blueprint: c1")),
            "a new card": ("boards", lambda: self.card("dev", "door")),
            "a closed card": ("boards", lambda: self.card("dev", "wall", archived=True)),
            "a name": ("boards", lambda: ((plan / "purposes").mkdir(), (plan / "purposes" / "shed.md").write_text("---\nname: Shed\n---\n"))),
            "another name": ("boards", lambda: (plan / "purposes" / "shed.md").write_text("---\nname: The shed\n---\n")),
            "the map": ("boards", lambda: ((plan / "blueprint").mkdir(), (plan / "blueprint" / "map.json").write_text('{"cards": [], "placements": []}'))),
            "a worktree": ("boards", lambda: git(self.root, "worktree", "add", "-q", "--detach", tree)),
            "a board of the worktree": ("boards", lambda: self.board(event("run.start", 90, title="Doors"), folder=tree)),
            "a commit of the cards": ("work", lambda: git(dev, "commit", "-q", "--allow-empty", "-m", "Next")),
            "a commit in a linked checkout": ("work", lambda: git(review, "commit", "-q", "--allow-empty", "-m", "Next")),
            "a commit": ("work", lambda: git(self.root, "commit", "-q", "--allow-empty", "-m", "Next")),
        }

        def stand(paths):
            return [(os.stat(path).st_mtime_ns, os.stat(path).st_size) if os.path.exists(path) else None for path in paths]

        for what, (part, act) in done.items():
            with self.subTest(what):
                named = self.read("--only", part)["sources"]
                before = stand(named)
                act()
                self.assertNotEqual(stand(named), before)

    def test_an_unknown_argument_is_refused(self):
        for wrong in (["--write"], ["--root", self.root, "--root", self.home]):
            done = subprocess.run([sys.executable, DE, "fleet", "progress", *wrong], capture_output=True, text=True, env=self.env)
            self.assertEqual((done.returncode, done.stdout, done.stderr.startswith("usage: de fleet progress")), (2, "", True))


if __name__ == "__main__":
    unittest.main()

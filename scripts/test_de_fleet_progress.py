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
AGENT, WORKER = ("-".join((c * 8, c * 4, "4" + c * 3, "8" + c * 3, c * 12)) for c in "12")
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


class FleetProgress(unittest.TestCase):
    def setUp(self):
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

    def test_a_board_of_one_purpose_gives_its_steps_and_their_states(self):
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01", 80, status="working"), event("ticket.update", 60, id="T01", status="done"),
                   ticket("T02", 80, status="working"), event("question.ask", 5, id="Q1", title="Which red?", question="Which?", ticket="T02"),
                   ticket("T03", 5, status="working"), ticket("T04", 70, status="working"), ticket("T05", 9, waitsFor="T03"), ticket("T06", 9),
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
                    {"id": WORKER, "name": "two", "status": "idle", "createdAt": "2026-01-02T03:00:00Z",
                     "labels": {"task": "roof", "ticket": "T01", "paseo.parent-agent-id": AGENT}})
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01"))
        nothing = {"created": None, "parent": None, "task": None, "ticket": None}
        self.assertEqual(self.boards()["agents"], {
            AGENT: {"name": "one", **nothing},
            WORKER: {"name": "two", "created": "2026-01-02T03:00:00Z", "parent": AGENT, "task": "roof", "ticket": "T01"}})

    def test_an_agent_that_cannot_be_used_is_named_and_the_boards_are_still_read(self):
        self.agents({"id": AGENT, "name": "one", "status": "idle"}, {"id": WORKER, "status": "running", "labels": {"paseo.parent-agent-id": [AGENT]}})
        self.board(event("run.start", 90, title="Paint the shed"), ticket("T01"))
        read = self.read("--only", "boards")
        self.assertEqual((list(read["boards"]["agents"]), len(read["boards"]["purposes"]), len(read["failed"])), ([AGENT], 1, 1))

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

    def test_a_long_silence_is_not_told_while_an_agent_of_the_purpose_runs(self):
        self.board(event("run.start", 90, title="quiet"), ticket("T01", 25, status="working"))
        quiet = lambda: self.boards()["purposes"][0]["quiet_minutes"]
        self.agents({"id": AGENT, "status": "idle"}, {"id": WORKER, "status": "running", "labels": {}})
        self.assertGreaterEqual(quiet(), 24)
        self.agents({"id": AGENT, "status": "running"})
        self.assertIsNone(quiet())
        self.agents({"id": AGENT, "status": "idle"}, {"id": WORKER, "status": "running", "labels": {"paseo.parent-agent-id": AGENT}})
        self.assertIsNone(quiet())

    def test_a_long_silence_is_told_only_while_a_step_is_under_way(self):
        self.board(event("run.start", 90, title="quiet"), ticket("T01", 25, status="working"))
        self.assertGreaterEqual(self.boards()["purposes"][0]["quiet_minutes"], 24)
        self.board(event("run.start", 90, title="quiet"), ticket("T01", 25, status="done"))
        self.assertIsNone(self.boards()["purposes"][0]["quiet_minutes"])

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
        (folder / "paint.md").write_text("---\nname: Paint\nserves: plan/shed, dev/roof\nboard: project:%s\n---\n" % OTHER)
        (folder / "gate.md").write_text("---\nwhy: \"it squeaks\"\nserves: step T04\n---\n")
        at = "docs/dev/.spacedock-state/roof.md"
        self.board(event("run.start", 9, title="all"), ticket("T01", source=at), ticket("T02", source=at), ticket("T03", source="notes.md"), ticket("T04"),
                   event("run.start", 8, OTHER, title="paint"), ticket("T01", ws=OTHER), event("run.start", 7, "wks_" + "c" * 16, title="unnamed"), ticket("T01", ws="wks_" + "c" * 16))
        read = self.read("--only", "boards")
        said = {p["title"]: (p["name"], p["why"] and p["why"]["why"]) for p in read["boards"]["purposes"]}
        self.assertEqual(said, {"shed": ("The shed", '"it leaks"'), "paint": ("Paint", None), "unnamed": (None, None)})
        self.assertEqual({p["title"]: p["same_as"] for p in read["boards"]["purposes"]}, {"shed": "project:" + OTHER, "paint": None, "unnamed": None})
        self.assertEqual({p["title"]: p["pieces"] for p in read["boards"]["purposes"]}, {"shed": [], "paint": ["dev/roof"], "unnamed": []})
        self.assertEqual({t["id"]: t["why"] and t["why"]["why"] for t in read["boards"]["tickets"]}, {"T03": None, "T04": '"it squeaks"'})
        self.assertEqual((read["names"]["dev/roof"], read["names"]["main-fo"]), ("The roof", "Main"))

    def test_a_why_without_date_or_place_is_printed_alone(self):
        folder = self.root / "docs/plan/.spacedock-state/purposes"
        folder.mkdir()
        self.board(event("run.start", 9, title="paint"), ticket("T01"))
        for more, printed in (("", '"it leaks"'), ("said: 2026-01-02\n", '"it leaks" (2026-01-02)'), ("said: 2026-01-02\nwhere: Q1\n", '"it leaks" (2026-01-02, Q1)')):
            (folder / "shed.md").write_text("---\nwhy: \"it leaks\"\n%sserves: paint\nboard: project:%s\n---\n" % (more, WS))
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
            self.assertEqual(len(read["failed"]), 1, line)
            purpose, = read["boards"]["purposes"]
            self.assertEqual((list(self.states(purpose)), [q["id"] for q in read["boards"]["questions"]]), (["T01"], ["Q1"]), line)
        self.board(*good, tail='{"v": 1, "type": "ticket.a')
        self.assertEqual(self.read("--only", "boards")["failed"], [], "still being written")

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
        self.assertEqual((purpose["last"], purpose["quiet_minutes"] is None), (ago(80), False))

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

    def test_an_unknown_argument_is_refused(self):
        for wrong in (["--write"], ["--root", self.root, "--root", self.home]):
            done = subprocess.run([sys.executable, DE, "fleet", "progress", *wrong], capture_output=True, text=True, env=self.env)
            self.assertEqual((done.returncode, done.stdout, done.stderr.startswith("usage: de fleet progress")), (2, "", True))


if __name__ == "__main__":
    unittest.main()

"""Exercise the command, with only fabricated host and Progress data."""
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

BIN = Path(__file__).resolve().parents[1] / "bin"
with patch.object(sys, "path", [str(BIN), *sys.path]):
    import de_piece
    from de_fleet_boards import board_file
    from de_fleet_progress import collect
    from de_piece_record import location

LEAD, OTHER, CHILD, LEAF = "oak", "elm", "twig", "bud"
NUMBER = "Q" + str(8 * 9)
FUTURE = (datetime.now().date() + timedelta(days=4)).isoformat()


class Host:
    @staticmethod
    def tool_json(command):
        return [{"id": who, "labels": {"paseo.parent-agent-id": parent}} for who, parent in
                [(LEAD, None), (OTHER, None), (CHILD, LEAD), (LEAF, CHILD)]]

    @staticmethod
    def registered_worktrees(root):
        return [root]


class Pieces(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.home = Path(scratch.name).resolve()
        self.board = board_file(self.home, self.home)
        self.key = self.board.parent.name + ":lake"
        home = patch.dict(os.environ, HOME=str(self.home), PASEO_HOME=str(self.home / "host"), TMPDIR=str(self.home))
        home.start()
        self.addCleanup(home.stop)
        host = patch.object(de_piece, "Paseo", Host)
        host.start()
        self.addCleanup(host.stop)

    def call(self, *args, who=LEAD, person=False, code=0):
        output = io.StringIO()
        with patch.dict(os.environ, PASEO_AGENT_ID=who, DE_WATCH_ACT="person" if person else ""), redirect_stdout(output):
            status = de_piece.command(BIN.parent, [*args, "--json"])
        self.assertEqual(status, code, (args, output.getvalue()))
        return json.loads(output.getvalue())

    def refused(self, *args, **options):
        before = self.call("list")["pieces"]
        error = self.call(*args, code=1, **options)["error"]
        self.assertEqual(self.call("list")["pieces"], before, args)
        return error

    def add(self, *titles, who=LEAD):
        for title in titles:
            self.call("add", title, who=who)

    def rows(self):
        return {r["id"]: r for r in self.call("list")["pieces"]}

    def group(self, place):
        return [key for key, row in self.rows().items() if row["place"] == place and row["owner"] == LEAD]

    def event(self, kind, workspace="lake", path=None, by=LEAD, **values):
        path = path or self.board
        path.parent.mkdir(parents=True, exist_ok=True)
        record = dict(type=kind, ws=workspace, ts=values.pop("ts", datetime.now().astimezone().isoformat()), by=by, **values)
        with path.open("a") as stream:
            print(json.dumps(record), file=stream)

    def ask(self, workspace="lake", answer=False):
        self.event("question.ask", workspace, id=NUMBER, title="Choose for P2 and P3")
        if answer:
            self.event("question.answer", workspace, id=NUMBER, choice="B")

    def fleet(self):
        return collect(Host, self.home, BIN.parent, "boards", datetime.now().astimezone())

    def test_project_and_register_replay_each_file_once_per_read(self):
        other = board_file(self.home, self.home / "other")
        self.event("ticket.add", id="T1", status="working")
        self.event("ticket.add", id="T1", status="working", path=other)
        with patch.object(Path, "read_bytes", autospec=True, side_effect=Path.read_bytes) as read:
            first = self.fleet()
            self.event("ticket.update", id="T1", status="done")
            second = self.fleet()
        self.assertEqual([p["place"] for p in first["register"]["pieces"]], ["doing", "doing"])
        self.assertCountEqual([p["place"] for p in second["register"]["pieces"]], ["doing", "done"])
        self.assertCountEqual([call.args[0] for call in read.call_args_list], [self.board, other] * 2)

    def test_ticket_questions_match_board_order_and_open_state_after_each_event(self):
        from de_fleet_boards import Board, Told

        told = Told()
        second = NUMBER + "1"
        for kind, key, ticket in [
            ("run.start", None, None), ("question.ask", NUMBER, "T1"), ("question.ask", second, "T2"),
            ("question.answer", NUMBER, None), ("question.answer", NUMBER, None), ("question.ask", NUMBER, "T2"),
            ("question.remove", NUMBER, None), ("question.ask", NUMBER, "T2"), ("question.ask", second, None),
            ("run.finish", None, None), ("run.start", None, None), ("question.ask", second, "T2"),
            ("question.answer", NUMBER, None), ("question.ask", NUMBER, "T2"),
        ]:
            row = dict(type=kind, ts=datetime.now().astimezone().isoformat(), id=key, ticket=ticket)
            told.settle(row)
            told.add(row)
            board = Board(str(self.home), "lake", told, {}, datetime.now().astimezone())
            for name in ("T1", "T2"):
                expected = [q for q in told.questions.values() if q["run"] is board.run and q.get("ticket") == name]
                self.assertEqual(board.asked({"id": name}), expected)
                self.assertEqual(told.open_about(board.run, name), {q["id"] for q in expected if not q["answer"]})

    def busy(self):
        self.add("ink", "paper", "press", "bind")
        for key in ("P1", "P2"):
            self.call("start", key)

    def test_linked_run_accepts_utc_suffix(self):
        start = "2026-01-02T08:00:00.000Z"
        self.event("run.start", ts=start, title="Bind")
        self.event("ticket.add", id="T1", status="working", ts=start)
        self.call("add", "Bind", "--link", self.key)
        self.assertEqual(self.rows()["P1"]["link"]["run"], start)
        self.assertFalse(self.fleet()["failed"])

    def test_progress_clears_fields_without_losing_the_update(self):
        from de_fleet_boards import read_events

        clear = dict(source="", stage="", waitsFor="", progress="", detail="")
        self.event("ticket.add", id="T1", source={"path": "field"}, status="working")
        self.event("ticket.update", id="T1", status="done", **clear)
        self.event("ticket.add", id="T2", **clear)
        boards, wrong = read_events(self.board)
        self.assertFalse(wrong)
        rows = boards["lake"].runs[-1].tickets
        self.assertEqual(rows["T1"]["status"], "done")
        for ticket in rows.values():
            for key in ("source", "stage", "waits_for", "report"):
                self.assertIsNone(ticket[key])
        self.assertFalse(self.fleet()["failed"])
        for kind, value in (("ticket.add", 4), ("ticket.update", [])):
            self.event(kind, id="T3", source=value)
        self.assertEqual(len(read_events(self.board)[1]), 2)

    def test_progress_notices_distinguish_skipped_lines_and_unreadable_files(self):
        self.event("ticket.add", id="T1", status="working")
        self.event("ticket.update", id="T1", source=4)
        self.assertEqual(self.fleet()["issues"], [dict(kind="lines", name=self.home.name, count=1)])
        self.board.chmod(0)
        try:
            self.assertEqual(self.fleet()["issues"], [dict(kind="board", name=self.home.name)])
        finally:
            self.board.chmod(0o600)
        self.event("ticket.add", id="T2")
        self.assertEqual(self.fleet()["issues"][0]["kind"], "lines")

    def test_refusal_uses_the_owner_and_limit_before_a_hand_over(self):
        self.busy()
        self.refused("start", "P3", who=OTHER)
        self.refused("start", "P3")
        self.call("hand", "P3", OTHER)
        events = [e for e in self.fleet()["register"]["events"] if e["kind"] == "refused"]
        self.assertEqual([(e["owner"], e["at_limit"]) for e in events], [(LEAD, False), (LEAD, True)])
        self.assertNotIn("at_limit", location().read_text())

    def test_identity_and_ownership_at_every_entry(self):
        for args in (["list"], ["add", "paint"], ["first", "P1"], ["request", "P1"]):
            self.call(*args, who="", code=1, person=args[0] == "first")
        self.assertFalse(location().exists())
        self.busy()
        self.ask(answer=True)
        for agent in (CHILD, LEAF):
            for args in (["add", "paper"], ["start", "P3"], ["start", "P3", "--allow", NUMBER],
                         ["start", "P3", "--swap", "P1"], ["first", "P3", NUMBER]):
                error = self.refused(*args, who=agent)
                for token in (LEAD, "P1", "hand"):
                    self.assertIn(token, error)
        for args in (["start", "P3"], ["first", "P3", NUMBER], ["hand", "P3", CHILD], ["hand", "all", CHILD],
                     ["wait", "P1", FUTURE], ["pause", "P1", FUTURE, NUMBER], ["done", "P1"]):
            self.refused(*args, who=OTHER)
        for target in ("missing", LEAD):
            self.refused("hand", "P3", target)
        self.call("hand", "P3", LEAF)
        self.call("start", "P3", who=LEAF)
        self.call("hand", "all", OTHER, who=LEAF)
        self.add("sew", who=LEAF)
        self.assertEqual(self.rows()["P5"]["owner"], LEAF)

    def test_limit_swap_and_agent_first(self):
        self.busy()
        self.assertEqual(self.group("next"), ["P3", "P4"])
        error = self.refused("start", "P3")
        for token in ("P1", "ink", "P2", "paper", "--swap", "queued", "hand", "until"):
            self.assertIn(token, error)
        self.assertEqual(self.call("list")["events"][-1]["kind"], "refused")
        for target in ("P4", "P3", "P0"):
            self.refused("start", "P3", "--swap", target)
        self.call("start", "P4", "--swap", "P2")
        self.assertEqual(self.group("next"), ["P2", "P3"])
        self.refused("first", "P3")
        self.ask(answer=True)
        self.call("first", "P3", NUMBER)
        self.assertEqual(self.group("doing"), ["P3", "P1"])
        self.assertEqual(self.group("next"), ["P4", "P2"])
        self.assertEqual(self.rows()["P3"]["agreed"], self.key + "#" + NUMBER)
        self.refused("start", "P3")

    def test_only_one_special_start_and_it_expires(self):
        self.busy()
        self.ask(answer=True)
        self.call("start", "P3", "--allow", NUMBER)
        self.assertEqual(self.rows()["P3"]["allowed"], self.key + "#" + NUMBER)
        for tail in ([], ["--allow", NUMBER], ["--swap", "P1"]):
            self.refused("start", "P4", *tail)
        self.refused("first", "P4", person=True)
        self.call("done", "P1")
        self.refused("start", "P4", "--allow", NUMBER)
        self.call("start", "P4", "--swap", "P3")
        self.assertIsNone(self.rows()["P3"]["allowed"])
        self.refused("start", "P3")
        self.refused("start", "P3", "--allow", NUMBER)
        self.call("done", "P4")
        self.refused("start", "P3", "--allow", NUMBER)

    def test_approval_and_wait_always_resolve_the_board(self):
        self.busy()
        self.ask()
        for args in (["start", "P3", "--allow"], ["pause", "P2", FUTURE], ["first", "P3"]):
            self.refused(*args, NUMBER)
        self.ask("sand", answer=True)
        for args in (["wait", "P1"], ["pause", "P2", FUTURE], ["first", "P3"], ["start", "P3", "--allow"]):
            for token in (NUMBER, NUMBER[1:]):
                self.assertIn(self.key, self.refused(*args, token))
            self.refused(*args, "absent#" + NUMBER)
        prefix = self.key.split(":")[0]
        self.call("pause", "P2", FUTURE, prefix + ":sand#" + NUMBER)
        self.assertEqual(self.rows()["P2"]["until"], FUTURE)
        self.refused("wait", "P1", prefix + ":sand#" + NUMBER)
        self.call("wait", "P1", self.key + "#" + NUMBER)
        self.refused("start", "P1")
        self.refused("first", "P2", person=True)
        self.event("question.answer", id=NUMBER, choice="A")
        self.ask()
        before = location().read_bytes()
        self.assertEqual(self.group("next"), ["P1", "P3", "P4"])
        self.assertEqual(location().read_bytes(), before)
        self.assertEqual(self.fleet()["register"], self.call("list"))

    def test_removed_question_releases_its_own_wait(self):
        self.busy()
        self.ask()
        self.call("wait", "P1", NUMBER)
        self.event("question.remove", id=NUMBER)
        self.ask(answer=True)
        self.assertEqual(self.rows()["P1"]["released"]["reason"], "removed")

    def test_no_worker_job_own_finished_or_missing_dependency(self):
        self.busy()
        self.add("wire", who=OTHER)
        for value in ("worker", "job", CHILD, "P1", "P2", "P9", "2001-01-01", "3000-02-30", NUMBER):
            self.refused("wait", "P1", value)
        self.refused("wait", "P4", "P5")
        self.call("wait", "P1", "P5")
        self.refused("hand", "P1", OTHER)
        self.refused("hand", "all", LEAD, who=OTHER)
        self.call("done", "P5", who=OTHER)
        self.assertEqual(self.group("next")[0], "P1")
        self.refused("wait", "P2", "P5")
        self.refused("start", "P5", who=OTHER)

    def test_day_and_pause_return_without_a_writer(self):
        self.busy()
        self.ask(answer=True)
        self.refused("pause", "P2", "2000-01-01", NUMBER)
        self.call("wait", "P1", FUTURE)
        self.call("pause", "P2", FUTURE, NUMBER)
        self.assertEqual(self.group("paused"), ["P2"])
        self.assertEqual(self.group("waiting"), ["P1"])
        original = location().read_bytes()
        view = collect(Host, self.home, BIN.parent, "boards", datetime.now().astimezone() + timedelta(days=5))
        next_up = [r["id"] for r in view["register"]["pieces"] if r["place"] == "next"]
        self.assertEqual(next_up[:2], ["P1", "P2"])
        self.assertEqual(location().read_bytes(), original)

    def test_panel_owner_request_and_atomic_seat(self):
        self.busy()
        self.refused("request", "P3")
        self.refused("start", "P3", person=True)
        self.refused("request", "P1", person=True)
        event = self.call("first", "P4", person=True)["events"][-1]
        self.assertEqual((event["by"], event["owner"]), ("person", LEAD))
        self.assertEqual(self.group("doing"), ["P4", "P1"])
        self.call("request", "P3", person=True)
        self.assertEqual(self.rows()["P3"]["requested"]["to"], LEAD)
        self.refused("request", "P3", person=True)
        self.add("sand", who=OTHER)
        self.call("start", "P5", who=OTHER)
        self.refused("hand", "all", OTHER)
        self.call("done", "P5", who=OTHER)
        size = len(location().read_text().splitlines())
        self.call("hand", "all", OTHER)
        self.assertEqual(len(location().read_text().splitlines()), size + 1)
        self.assertEqual({r["owner"] for r in self.rows().values()}, {OTHER})
        self.assertIsNone(self.rows()["P3"]["requested"])

    def test_old_runs_steps_and_link_across_workspaces(self):
        paths = [self.board, self.board, board_file(self.home, self.home / "hill")]
        for ws, path in zip(("lake", "sea", "field"), paths):
            self.event("run.start", ws, path, title=ws)
            for ticket in ("T01", "T02"):
                self.event("ticket.add", ws, path, id=ticket, status="working")
        before = [p.read_bytes() for p in paths]
        self.assertEqual(len(self.group("doing")), 3)
        self.assertFalse(location().exists())
        self.add("cedar")
        error = self.refused("start", "P1")
        for token in ("lake", "sea", "field", "--link"):
            self.assertIn(token, error)
        self.call("add", "lake", "--link", self.key + "#T01")
        self.assertEqual(len(self.group("doing")), 3)
        self.refused("add", "again", "--link", self.key)
        self.assertEqual(self.rows()["P2"]["link"]["run"], self.fleet()["boards"]["starts"][self.key])
        purpose = next(p for p in self.fleet()["boards"]["purposes"] if p["board"] == self.key)
        self.assertEqual([s.get("piece_id") for s in purpose["steps"]], ["P2", None])
        self.assertEqual([p.read_bytes() for p in paths], before)
        self.call("done", "P2")
        self.refused("start", "P1")
        self.event("run.finish", "sea")
        self.call("start", "P1")
        self.event("run.start", title="second")
        self.event("ticket.add", id="T01", status="working")
        self.assertIn(self.key, self.rows())
        self.assertFalse(any(s.get("piece_id") for p in self.fleet()["boards"]["purposes"] for s in p["steps"]))

    def test_ambiguous_signatures_do_not_count(self):
        self.event("run.start", title="press")
        for signer in (LEAD, OTHER):
            self.event("ticket.add", id=signer, by=signer, status="working")
        self.event("run.start", "sea", by="gone", title="mill")
        self.event("run.start", "sky", by=None, title="ring")
        self.busy()
        old = [r for r in self.rows().values() if r["legacy"]]
        self.assertEqual([r["owner"] for r in old], [None] * 3)
        self.refused("add", "press", "--link", self.key)

    def test_faults_leave_the_safe_prefix_and_block_writes(self):
        self.add("ink")
        original = location().read_bytes()
        self.assertEqual(location().stat().st_mode & 0o777, 0o600)
        for damage in (b'{"v":', b'{"v":2,"kind":"done"}\n', b'{}\n'):
            location().write_bytes(original + damage)
            view = self.call("list", code=2)
            self.assertEqual([r["title"] for r in view["pieces"]], ["ink"])
            self.assertTrue(view["failed"])
            self.assertTrue(self.fleet()["failed"])
            for args in (["add", "stone"], ["start", "P1"], ["done", "P1"]):
                self.call(*args, code=2)
            self.assertEqual(location().read_bytes(), original + damage)
        location().chmod(0)
        try:
            self.assertTrue(self.call("list", code=2)["failed"])
            self.assertIn("NOT", self.call("add", "wax", code=2)["error"])
        finally:
            location().chmod(0o600)

    def test_unknown_kind_and_limited_history_keep_every_piece(self):
        self.add("ink")
        with location().open("a") as stream:
            print(json.dumps(dict(kind="unrecognized", v=1)), file=stream)
            for index in range(200):
                print(json.dumps(dict(kind="refused", v=1, by=LEAD, at=datetime.now().astimezone().isoformat(), id="P1")), file=stream)
        view = self.call("start", "P1")
        self.assertTrue(view["cut"])
        self.assertEqual(len(view["events"]), 200)
        self.assertEqual(self.group("doing"), ["P1"])

    def test_worker_signatures_count_under_the_owner_and_link_once(self):
        self.add("desk", "bed")
        self.call("start", "P1")
        self.event("run.start", by=LEAF, title="saw")
        self.event("ticket.add", by=LEAF, id="T01", status="working")
        self.refused("start", "P2")
        self.refused("add", "saw", "--link", self.key, who=LEAF)
        self.call("add", "saw", "--link", self.key)
        self.assertEqual(len(self.group("doing")), 2)
        self.assertEqual(self.fleet()["boards"]["purposes"][0]["piece_id"], "P3")
        self.call("hand", "P3", LEAF)
        self.call("start", "P2")
        self.refused("start", "P1", "--swap", "P3")

    def test_shared_board_links_and_foreign_signers(self):
        for key in ("T01", "T02"):
            self.event("ticket.add", id=key, source={"path": key}, status="working")
        self.refused("add", "paper", "--link", self.key)
        self.refused("add", "paper", "--link", self.key + "#T01", who=OTHER)
        self.call("add", "paper", "--link", self.key + "#T01")
        self.assertEqual(len(self.group("doing")), 2)
        self.assertEqual(self.fleet()["boards"]["tickets"][0]["piece_id"], "P1")
        self.event("run.finish")
        self.refused("add", "pen", "--link", self.key + "#T02")

    def test_bad_agent_list_and_missing_caller_do_not_authorize_writes(self):
        self.add("lamp")
        self.refused("start", "P1", who="missing")
        with patch.object(Host, "tool_json", side_effect=OSError("unavailable")):
            self.call("start", "P1", code=2)
        self.assertEqual(self.group("next"), ["P1"])

    def test_agent_text_list_and_full_list(self):
        self.add("ring")
        self.add("bowl", who=OTHER)
        for options, count in (([], 1), (["--all"], 2)):
            output = io.StringIO()
            with redirect_stdout(output), patch.dict(os.environ, PASEO_AGENT_ID=LEAD):
                self.assertEqual(de_piece.command(BIN.parent, ["list", *options]), 0)
            self.assertEqual(len(output.getvalue().splitlines()), count + 1)
            self.assertIn("POSITION", output.getvalue().splitlines()[0])
            self.assertIn("ring", output.getvalue())

    def test_two_processes_compete_for_one_place(self):
        self.add("press", "bind", "print")
        self.call("start", "P1")
        stub = self.home / "paseo"
        stub.write_text("#!/bin/sh\necho '" + json.dumps(Host.tool_json([])) + "'\n")
        stub.chmod(0o700)
        env = dict(os.environ, PATH=f"{self.home}:{os.environ['PATH']}", PASEO_AGENT_ID=LEAD, DE_WATCH_ACT="")
        children = [subprocess.Popen([sys.executable, BIN / "de", "piece", "start", key], cwd=self.home, env=env,
                                     stdout=subprocess.PIPE, stderr=subprocess.PIPE) for key in ("P2", "P3")]
        replies = [child.communicate(timeout=20) for child in children]
        self.assertEqual(sorted(child.returncode for child in children), [0, 1], replies)
        self.assertEqual(len(self.group("doing")), 2)
        self.assertEqual([event["kind"] for event in self.call("list")["events"][-2:]], ["start", "refused"])

    def test_scoped_approvals(self):
        self.busy()
        original = location().read_bytes()
        forms = (["start", "P3", "--allow"], ["pause", "P3", FUTURE], ["first", "P3"])
        for by, fields in ((OTHER, dict(title="P3")), (None, dict(question="P3")), (LEAD, dict(question="P30 XP3 P3_")),
                           (LEAD, dict(background="P3")), (LEAD, dict(options=[dict(label="P4")]))):
            self.event("question.ask", by=by, id=NUMBER, **fields)
            self.event("question.answer", id=NUMBER, choice="A")
            for form in forms:
                for reference in (NUMBER, self.key + "#" + NUMBER):
                    with self.subTest(by=by, fields=fields, form=form, reference=reference):
                        location().write_bytes(original)
                        error = self.refused(*form, reference)
                        self.assertIn("P3", error)
                        self.assertIn("?", error)
        for by, fields in ((LEAD, dict(question="(P3)?")), (CHILD, dict(title="P3?")),
                           (LEAF, dict(options=[dict(label="P3", letter="B")]))):
            location().write_bytes(original)
            self.event("question.ask", by=by, id=NUMBER, **fields)
            self.event("question.answer", id=NUMBER, words="synthetic reply")
            self.call("first", "P3", NUMBER)
            self.assertNotIn("synthetic", location().read_text())
        self.call("hand", "P4", LEAF)
        self.event("question.ask", by=LEAD, id=NUMBER, question="P4?")
        self.event("question.answer", id=NUMBER, choice="B")
        self.call("pause", "P4", FUTURE, NUMBER, who=LEAF)

    def test_one_question_one_act(self):
        self.busy()
        self.event("question.ask", id=NUMBER, title="P3 and P4")
        self.event("question.answer", id=NUMBER, choice="A")
        original = location().read_bytes()

        def form(verb, key):
            return {"allow": ["start", key, "--allow"], "pause": ["pause", key, FUTURE], "first": ["first", key]}[verb]

        for first in ("allow", "first", "pause"):
            for second in ("allow", "first", "pause"):
                with self.subTest(first=first, second=second):
                    location().write_bytes(original)
                    self.call(*form(first, "P3"), NUMBER)
                    if first == "allow":
                        self.call("done", "P3")
                    self.assertIn("used", self.refused(*form(second, "P4"), self.key + "#" + NUMBER))

    def test_progress_warnings_do_not_block(self):
        other = board_file(self.home, self.home / "other")
        other.parent.mkdir(parents=True)
        other.write_text("broken\n")
        self.ask(answer=True)
        self.event("ticket.add", "shore", id="T01")
        self.event("ticket.add", "pond", id="T02")
        original = self.board.read_bytes()
        board = self.key.partition(":")[0]
        commands = [["list"], ["add", "wood", "--link", board + ":shore"], ["add", "lamp"],
                    ["link", "P2", board + ":pond"], ["add", "chair"], ["add", "brush"], ["start", "P1"], ["start", "P2"],
                    ["start", "P3", "--allow", NUMBER], ["done", "P3"], ["start", "P4", "--swap", "P1"],
                    ["wait", "P4", FUTURE], ["first", "P1"], ["hand", "P1", OTHER], ["wait", "P2", "P1"],
                    ["hand", "all", CHILD], ["add", "tool"], ["request", "P5"], ["add", "bench"],
                    ["first", "P6", NUMBER], ["start", "P5"], ["add", "car"], ["add", "bike"],
                    ["start", "P7", "--swap", "P5"], ["wait", "P7", NUMBER], ["pause", "P8", FUTURE, NUMBER]]
        for args in commands:
            if args[0] in ("first", "wait", "pause") and args[-1] == NUMBER:
                self.event("question.ask", id=NUMBER, title=args[1])
                if args[0] != "wait":
                    self.event("question.answer", id=NUMBER, choice="A")
                original = self.board.read_bytes()
            with self.subTest(args=args), redirect_stderr(io.StringIO()) as stderr:
                view = self.call(*args, person=args[0] in ("first", "request") and len(args) == 2)
                self.assertFalse(view["failed"])
                self.assertEqual(len(view["warnings"]), 1)
                self.assertIn("Warning", stderr.getvalue())
        result = self.fleet()
        self.assertFalse(result["failed"])
        self.assertEqual(len(result["register"]["warnings"]), 1)
        self.assertEqual(self.board.read_bytes(), original)

    def test_link_after_start_and_relink(self):
        self.add("bench", "stool")
        self.call("start", "P1")
        self.event("ticket.add", id="T01", status="working")
        self.refused("start", "P2")
        self.call("link", "P1", self.key)
        self.call("start", "P2")
        self.assertEqual(self.group("doing"), ["P1", "P2"])
        self.refused("link", "P2", self.key)
        self.event("run.start", title="again")
        self.event("ticket.add", id="T01", status="working")
        self.refused("link", "P1", self.key, who=OTHER)
        self.call("link", "P1", self.key + "#T01")
        self.assertEqual(self.fleet()["boards"]["purposes"][0]["steps"][0]["piece_id"], "P1")
        self.assertEqual(len(self.group("doing")), 2)
        self.call("done", "P1")
        self.refused("link", "P1", self.key)

    def test_link_capacity_and_shared_board(self):
        self.busy()
        self.event("run.start", by=None, title="old")
        self.refused("link", "P3", self.key)
        self.call("done", "P1")
        self.call("link", "P3", self.key)
        self.assertEqual(len(self.group("doing")), 2)
        for key in ("T01", "T02"):
            self.event("ticket.add", "river", id=key, by=OTHER, source={"path": key}, status="working")
        board = self.key.split(":")[0] + ":river"
        self.refused("link", "P4", board + "#T01")
        self.add("tool", who=OTHER)
        self.refused("link", "P5", board, who=OTHER)
        self.call("link", "P5", board + "#T02", who=OTHER)
        self.assertEqual(self.rows()["P5"]["place"], "doing")

    def test_resolve_signers_before_counting(self):
        self.add("boat")
        agents = Host.tool_json([]) + [dict(id="past", labels={"paseo.parent-agent-id": LEAD}, archivedAt=FUTURE)]
        for ws, signers in {"one": [CHILD, LEAF], "two": [LEAD, "missing"], "three": ["past"], "four": [LEAF, OTHER]}.items():
            for signer in signers:
                self.event("ticket.add", ws, by=signer, status="working", id=signer)
        with patch.object(Host, "tool_json", return_value=agents):
            self.assertEqual(len(self.group("doing")), 3)
            self.assertEqual(self.fleet()["register"], self.call("list"))
            self.refused("start", "P1")
            self.refused("first", "P1", person=True)
            self.assertIsNone(self.rows()[self.key.split(":")[0] + ":four"]["owner"])

    def test_transfer_counts_recipient_workers(self):
        self.add("sail")
        self.call("start", "P1")
        for workspace in ("left", "right"):
            self.event("ticket.add", workspace, by=LEAF, status="working", id="T01")
        original = location().read_bytes()
        for key in ("P1", "all"):
            with self.subTest(key=key):
                location().write_bytes(original)
                self.refused("hand", key, CHILD)
        location().write_bytes(original)
        self.event("run.finish", "left")
        self.call("hand", "all", CHILD)
        self.assertEqual(len([r for r in self.rows().values() if r["owner"] == CHILD and r["place"] == "doing"]), 2)

    def test_question_release_reasons(self):
        self.busy()
        self.ask()
        self.call("wait", "P1", NUMBER)
        self.ask()
        self.call("wait", "P2", self.key + "#" + NUMBER)
        self.event("question.remove", id=NUMBER)
        original = location().read_bytes()
        self.assertEqual(self.group("next")[:2], ["P2", "P1"])
        self.assertEqual([self.rows()[k]["released"]["reason"] for k in ("P1", "P2")], ["replaced", "removed"])
        self.assertEqual(self.call("list"), self.fleet()["register"])
        self.assertEqual(location().read_bytes(), original)
        self.call("first", "P1", person=True)
        self.call("start", "P2")

    def test_wait_rejects_cycles(self):
        self.busy()
        self.add("raft", "rope", who=OTHER)
        self.call("start", "P5", who=OTHER)
        self.call("start", "P6", who=OTHER)
        self.call("wait", "P1", "P5")
        initial = location().read_bytes()
        with self.subTest(length=2):
            self.refused("wait", "P5", "P1", who=OTHER)
        location().write_bytes(initial)
        self.call("wait", "P5", "P2", who=OTHER)
        self.call("wait", "P2", "P6")
        self.refused("wait", "P6", "P1", who=OTHER)

    def test_closed_owner_request_and_take(self):
        self.add("ship")
        self.call("start", "P1")
        self.call("hand", "P1", CHILD)
        self.refused("take", "P1")
        agents = Host.tool_json([])
        agents[2]["archivedAt"] = FUTURE
        with patch.object(Host, "tool_json", return_value=agents):
            self.refused("take", "P1")
            self.refused("request", "P1", who=CHILD)
            self.call("request", "P1", who=CHILD, person=True)
            self.refused("take", "P1", who=OTHER)
            self.refused("take", "P1", who=LEAF, person=True)
            self.add("hook", "line")
            self.call("start", "P2")
            self.call("start", "P3")
            self.refused("take", "P1")
            self.call("done", "P2")
            self.call("take", "P1")
            self.assertIsNone(self.rows()["P1"]["requested"])
            self.assertEqual(self.rows()["P1"]["owner"], LEAD)

    def test_successor_requires_request_and_missing_owner(self):
        self.add("ship")
        agents = Host.tool_json([])[1:]
        with patch.object(Host, "tool_json", return_value=agents):
            self.refused("take", "P1", who=CHILD)
            self.call("request", "P1", person=True)
            self.refused("take", "P1", who=OTHER)
            self.call("take", "P1", who=CHILD)
            self.assertEqual(self.rows()["P1"]["owner"], CHILD)

    def test_first_use_errors(self):
        self.add("ship")
        self.call("start", "P1")
        for args in (["strat", "P1"], ["start", "P1", "P2"], ["start", "P1", "--force"]):
            with self.subTest(args=args):
                self.assertIn(args[-1] if args[0] == "start" else args[0], self.refused(*args).splitlines()[0])
        with self.subTest(cause="already"):
            self.assertIn("already", self.refused("start", "P1"))
        with self.subTest(cause="agents"), patch.object(Host, "tool_json", side_effect=subprocess.CalledProcessError(1, [], stderr=b"daemon offline")):
            error = self.call("add", "plane", code=2)["error"]
            self.assertIn("offline", error)
            self.assertNotIn("sandbox", error)
        with self.subTest(cause="damage"):
            location().write_bytes(b"[]\n")
            error = self.call("done", "P1", code=2)["error"]
            self.assertIn("restore", error)
            self.assertNotIn("indices", error)

    def test_take_includes_worker_load_and_progress_warning(self):
        self.add("beam")
        self.call("start", "P1")
        roster = Host.tool_json([])[1:]
        with patch.object(Host, "tool_json", return_value=roster):
            for ws in ("river", "pond"):
                self.event("ticket.add", ws, by=LEAF, id="T01", status="working")
            self.call("request", "P1", person=True)
            self.refused("take", "P1", who=CHILD)
            self.event("run.finish", "pond")
            with self.board.open("a") as stream:
                print("damaged", file=stream)
            with redirect_stderr(io.StringIO()) as errors:
                view = self.call("take", "P1", who=CHILD)
            self.assertEqual(len(view["warnings"]), 1)
            self.assertIn("Warning", errors.getvalue())
            self.assertEqual(view["events"][-1]["by"], CHILD)

    def test_running_links_cannot_cancel_a_pause_or_wait(self):
        self.busy()
        self.ask(answer=True)
        self.call("pause", "P1", FUTURE, NUMBER, code=1)
        self.call("pause", "P2", FUTURE, NUMBER)
        self.call("wait", "P1", FUTURE)
        self.event("ticket.add", id="T01", status="working")
        for key in ("P1", "P2"):
            self.refused("link", key, self.key)

    def test_person_marker_on_start_and_bad_title(self):
        self.add("bench")
        self.refused("start", "P1", person=True)
        self.assertEqual(self.call("list")["events"][-1]["by"], LEAD)
        self.refused("add", "chair" + chr(0xdcfe))

    def test_write_sync_failure_is_uncertain(self):
        with patch("os.fsync", side_effect=OSError("sync")):
            result = self.call("add", "sink", code=2)
        self.assertIn("uncertain", result["error"])
        self.assertEqual(self.group("next"), ["P1"])

    def test_active_progress_disagreement_is_visible(self):
        self.event("ticket.add", id="T01")
        self.call("add", "lamp", "--link", self.key)
        self.event("ticket.update", id="T01", status="working")
        with redirect_stderr(io.StringIO()):
            self.assertTrue(self.call("list")["warnings"])
            self.assertFalse(self.call("start", "P1")["warnings"])
            self.assertTrue(self.call("done", "P1")["warnings"])

    def old_run(self, ws="lake", by=LEAD):
        old = (datetime.now().astimezone() - timedelta(hours=25)).isoformat()
        self.event("run.start", ws, by=by, ts=old, title=ws)
        self.event("ticket.add", ws, by=by, ts=old, id="T01", status="working")

    def test_quiet_legacy_load(self):
        self.old_run()
        self.old_run("seaside")
        self.add("one", "two", "three")
        self.call("start", "P1")
        self.call("start", "P2")
        self.call("start", "P3", "--swap", "P1")
        self.assertTrue(self.rows()[self.key]["quiet"])
        self.assertEqual(self.fleet()["register"], self.call("list"))
        self.refused("link", "P1", self.key)
        self.refused("add", "extra", "--link", self.key)
        self.call("done", "P2")
        self.call("link", "P1", self.key)
        self.assertFalse(self.rows()["P1"].get("quiet"))
        self.add("four")
        self.refused("start", "P4")
        self.event("activity.add", "seaside", id="note", text="news")
        self.assertFalse(self.rows()[self.key.split(":")[0] + ":seaside"].get("quiet"))
        later = collect(Host, self.home, BIN.parent, "boards", datetime.now().astimezone() + timedelta(days=2))
        for row in later["register"]["pieces"]:
            self.assertEqual(bool(row.get("quiet")), row["legacy"])

    def test_quiet_receiver_load(self):
        self.busy()
        for ws in ("bay", "river"):
            self.old_run(ws, OTHER)
        self.call("hand", "all", OTHER)
        self.old_run("marsh", LEAF)
        self.old_run("canal", LEAF)
        roster = Host.tool_json([])
        roster[1]["archivedAt"] = FUTURE
        roster[2]["labels"]["paseo.parent-agent-id"] = OTHER
        with patch.object(Host, "tool_json", return_value=roster):
            self.call("request", "P1", who=OTHER, person=True)
            self.call("take", "P1", who=CHILD)
            self.assertEqual(self.rows()["P1"]["owner"], CHILD)

    def test_unreadable_board_blocks_increases_only(self):
        self.busy()
        self.ask(answer=True)
        self.event("ticket.add", id="T01")
        broken = self.board.parent.parent / "broken" / "progress.jsonl"
        broken.mkdir(parents=True)
        with redirect_stderr(io.StringIO()):
            self.add("five")
            self.call("link", "P1", self.key)
            self.call("hand", "P5", OTHER)
            self.refused("hand", "P1", OTHER)
            self.refused("hand", "all", OTHER)
            self.refused("start", "P3", "--allow", NUMBER)
            self.refused("start", "P3", "--swap", "P1")
            self.call("pause", "P2", FUTURE, NUMBER)
            self.call("wait", "P1", FUTURE)
            for args, pane in ((["start", "P3"], False), (["first", "P3"], True)):
                message = self.refused(*args, person=pane)
                self.assertIn(str(broken), message)
                self.assertIn("retry", message)
            self.call("done", "P1")
            self.assertTrue(self.call("list")["warnings"])

    def test_unreadable_folder_and_take(self):
        self.add("sail")
        self.call("start", "P1")
        self.call("hand", "P1", CHILD)
        agents = Host.tool_json([])
        agents[2]["archivedAt"] = FUTURE
        root = self.board.parent.parent
        with patch.object(Host, "tool_json", return_value=agents), redirect_stderr(io.StringIO()):
            self.call("request", "P1", who=CHILD, person=True)
            with patch.object(Path, "iterdir", side_effect=PermissionError("denied")):
                self.assertIn(str(root), self.refused("take", "P1"))
                self.add("rope")
                self.refused("start", "P2")
            self.call("take", "P1")

    def test_run_ends_release_question_wait(self):
        self.busy()
        self.ask()
        self.call("wait", "P1", NUMBER)
        self.event("run.start")
        self.ask()
        self.call("wait", "P2", NUMBER)
        self.event("run.finish")
        original = location().read_bytes()
        self.assertEqual(self.group("next")[:2], ["P2", "P1"])
        self.assertEqual([self.rows()[key]["released"]["reason"] for key in ("P1", "P2")],
                         ["run_replaced", "run_finished"])
        self.assertEqual(original, location().read_bytes())
        self.call("start", "P1")

    def test_limit_suggests_existing_link(self):
        self.add("mill", "shed")
        self.call("start", "P1")
        self.event("run.start", title="mill")
        error = self.refused("start", "P2")
        self.assertIn("link", error)
        self.assertNotIn("--link", error)
        self.assertIn(self.key, error)

    def test_closed_parent_advice(self):
        agents = Host.tool_json([])
        agents[0]["archivedAt"] = FUTURE
        with patch.object(Host, "tool_json", return_value=agents):
            self.assertIn("closed", self.refused("add", "pole", who=CHILD))
        self.add("raft")
        with patch.object(Host, "tool_json", return_value=agents):
            error = self.refused("add", "pole", who=LEAF)
            self.assertIn("request", error)
            self.assertIn("take", error)
        with patch.object(Host, "tool_json", return_value=agents[1:]):
            self.call("request", "P1", person=True)
            error = self.refused("take", "P1", who=OTHER)
            self.assertIn("Paseo", error)
            self.assertIn("descendant", error)

    def test_help_explains_child_and_warnings(self):
        self.assertIn("warnings", de_piece.HELP)
        self.assertIn("before adding", de_piece.HELP)

    def test_piece_token_boundaries(self):
        self.busy()
        original = location().read_bytes()
        for token in ("P3-4", "P3.1", "P3/P4", "P2/P3", "P2-P3", "P2.P3"):
            with self.subTest(token=token):
                location().write_bytes(original)
                self.event("question.ask", id=NUMBER, title=token)
                self.event("question.answer", id=NUMBER, choice="A")
                self.refused("start", "P3", "--allow", NUMBER)
        for token in ("P3.", "P3,", "P3. Next"):
            location().write_bytes(original)
            self.event("question.ask", id=NUMBER, title=token)
            self.event("question.answer", id=NUMBER, choice="A")
            self.call("start", "P3", "--allow", NUMBER)

    def test_owner_failure_is_one_line(self):
        reason = json.dumps({"error": {"message": "Daemon unavailable.\nCheck daemon.", "code": "offline"}}, indent=2)
        error = subprocess.CalledProcessError(1, [], stderr=reason.encode())
        with patch.object(Host, "tool_json", side_effect=error):
            message = self.call("add", "boat", code=2)["error"]
        self.assertIn("unavailable", message)
        self.assertNotIn("{", message)
        self.assertNotIn("daemon.", message)
        self.assertEqual(len(message.splitlines()), 1)

    def test_question_at_answer_time(self):
        self.busy()
        original = location().read_bytes()
        for action in (["start", "P3", "--allow"], ["first", "P3"], ["pause", "P3", FUTURE]):
            with self.subTest(action=action):
                location().write_bytes(original)
                self.event("question.ask", id=NUMBER, question="other")
                self.event("question.answer", id=NUMBER, choice="A")
                self.event("question.update", id=NUMBER, question="P3")
                self.refused(*action, NUMBER)
        location().write_bytes(original)
        self.event("question.ask", id=NUMBER, question="other")
        self.event("question.update", id=NUMBER, question="P3")
        self.event("question.answer", id=NUMBER, choice="A")
        self.event("question.update", id=NUMBER, question="other")
        self.call("first", "P3", NUMBER)

"""Exercise the command, with only fabricated host and Progress data."""
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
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
        record = dict(type=kind, ws=workspace, ts=datetime.now().astimezone().isoformat(), by=by, **values)
        with path.open("a") as stream:
            print(json.dumps(record), file=stream)

    def ask(self, workspace="lake", answer=False):
        self.event("question.ask", workspace, id=NUMBER)
        if answer:
            self.event("question.answer", workspace, id=NUMBER, choice="B")

    def fleet(self):
        return collect(Host, self.home, BIN.parent, "boards", datetime.now().astimezone())

    def busy(self):
        self.add("ink", "paper", "press", "bind")
        for key in ("P1", "P2"):
            self.call("start", key)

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

    def test_reused_number_does_not_release_an_older_wait(self):
        self.busy()
        self.ask()
        self.call("wait", "P1", NUMBER)
        self.event("question.remove", id=NUMBER)
        self.ask(answer=True)
        self.assertEqual(self.rows()["P1"]["place"], "waiting")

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
            self.assertEqual(len(output.getvalue().splitlines()), count)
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

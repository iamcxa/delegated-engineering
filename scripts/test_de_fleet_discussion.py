import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bin"))
import de_fleet_boards
import de_fleet_discussion

DE = ROOT / "bin" / "de"
PAINTER, CLOSED, OTHER = "painter", "closed one", "elsewhere"


def entry(name, minute, agent=PAINTER, **more):
    at = "2026-01-02T03:%02d:00.000Z" % minute
    return {"id": name, "workspaceId": "w", "agentId": agent, "cardKey": None, "card": "", "target": "agent", "ask": "words of " + name, "askedOf": agent,
            "state": "answered", "answer": "answer to " + name, "error": None, "askedAt": at, "settledAt": at, "deliveredAt": at, "by": "developer", "via": "chat",
            "parentId": None, "readAt": None, "done": None, "task": None, "origin": None, **more}


def board(name, minute, agent=PAINTER, **more):
    at = "2026-01-02T03:%02d:00.000Z" % minute
    return {"id": name, "agent": agent, "asked": at, "sent": at, "settled": None, "said": "words of " + name, "answer": None, "state": "asking", "via": "board",
            "about": "A card", "before": None, "error": None, "cards": ["a"], "board": "star", "opened": False, **more}


class FleetDiscussion(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.home = Path(os.path.realpath(scratch.name))
        self.root, self.file = self.home / "project", self.home / "paseo/plugin-data/follow-up/context.json"
        for folder in (self.root, self.home / "bin", self.file.parent):
            folder.mkdir(parents=True)
        subprocess.run(["git", "-C", self.root, "init", "-q"], check=True)
        self.env = {**os.environ, "HOME": str(self.home), "PASEO_HOME": str(self.home / "paseo"), "PATH": "%s:%s" % (self.home / "bin", os.environ["PATH"])}
        self.agents({"id": PAINTER, "name": "The painter", "cwd": str(self.root), "archivedAt": None},
                    {"id": CLOSED, "name": "The roofer", "cwd": str(self.root / "roof"), "archivedAt": "2026-01-02T04:00:00Z"},
                    {"id": OTHER, "name": "The baker", "cwd": str(self.home / "bakery")})

    def agents(self, *rows):
        tool = self.home / "bin/paseo"
        tool.write_text("#!/bin/sh\necho '%s'\n" % json.dumps(rows))
        tool.chmod(0o755)

    def keep(self, *rows, **more):
        self.file.write_text(json.dumps({"version": 2, "requests": rows, "notes": [], **more}))

    def keep_board(self, name, *rows, place=None, **more):
        folder, kept_for = self.home / ".local/state/blueprint/questions", str((place or self.root) / (name + ".json"))
        folder.mkdir(parents=True, exist_ok=True)
        file = folder / (hashlib.sha256(kept_for.encode()).hexdigest()[:16] + ".json")
        file.write_text(json.dumps({"version": 1, "map": kept_for, "entries": rows, **more}))
        return file

    def git(self, folder, *args):
        subprocess.run(["git", "-C", folder, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false", *args], check=True, capture_output=True)

    def read(self, root=None):
        done = subprocess.run([sys.executable, DE, "fleet", "discussion", "--json", "--root", root or self.root], capture_output=True, text=True, env=self.env)
        self.assertEqual(done.returncode, 0, done.stderr)
        return json.loads(done.stdout)

    def refused(self):
        read = self.read()
        self.assertIsNone(read["entries"])
        self.assertTrue(read["why"])

    def test_the_entries_of_this_project_newest_first_a_closed_agent_too(self):
        self.keep(entry("one", 1), entry("two", 2, CLOSED, parentId="one"), entry("three", 3, OTHER), entry("four", 4, by="agent:x"), entry("five", 5, "unknown"))
        read = self.read()
        self.assertEqual([(row["id"], row["before"]) for row in read["entries"]], [("two", "one"), ("one", None)])
        self.assertEqual((read["entries"][1]["said"], read["entries"][1]["answer"]), ("words of one", "answer to one"))
        self.assertEqual(read["agents"], {PAINTER: {"name": "The painter", "closed": False}, CLOSED: {"name": "The roofer", "closed": True}})
        self.assertEqual((read["why"], read["unplaced"], read["older_dropped"]), (None, 1, False))

    def test_what_he_asked_on_a_board_stands_among_the_rest(self):
        self.keep(entry("one", 1), entry("three", 3))
        self.keep_board("a", board("two", 2, state="answered", answer="# Whole\n\nanswer"))
        self.keep_board("a", board("far", 5), place=self.home / "bakery")
        self.keep_board("b", board("four", 4), board("bad", 5, asked="2026-01-02T03:05:00+08:00"))
        self.keep_board("c", version=2)
        read = self.read()
        self.assertEqual([(row["id"], row["about"]) for row in read["entries"]], [("four", "A card"), ("three", None), ("two", "A card"), ("one", None)])
        self.assertEqual((read["entries"][2]["answer"], len(read["failed"])), ("# Whole\n\nanswer", 2))

    def test_an_older_python_reads_the_times_too(self):
        class Older(datetime):
            @classmethod
            def fromisoformat(cls, text):
                if text.endswith("Z"):
                    raise ValueError("Invalid isoformat string: %r" % text)
                return super().fromisoformat(text)

        with mock.patch.object(de_fleet_boards, "datetime", Older):
            self.assertEqual(de_fleet_discussion.board_entry(board("one", 1))["asked"], "2026-01-02T03:01:00.000Z")
            self.assertEqual(de_fleet_discussion.entry(entry("two", 2))["asked"], "2026-01-02T03:02:00.000Z")

    def test_the_board_is_read_without_the_other_record_which_is_then_named(self):
        self.keep_board("a", board("one", 1))
        read = self.read()
        self.assertEqual(([row["id"] for row in read["entries"]], read["why"], len(read["failed"])), (["one"], None, 1))
        self.keep_board("a")
        self.refused()

    def test_a_board_question_belongs_to_the_project_of_its_map_whoever_was_asked(self):
        records, away = self.root / "docs/records", self.home / "away"
        records.mkdir(parents=True)
        self.git(records, "init", "-q")
        self.git(self.root, "commit", "-q", "--allow-empty", "-m", "start")
        self.git(self.root, "worktree", "add", "-q", "--detach", away)
        (away / "records").mkdir()
        self.git(away / "records", "init", "-q")
        self.keep()
        self.keep_board("a", board("elsewhere", 1, OTHER), board("gone", 2, "nobody knows"))
        self.keep_board("a", board("in the records", 3), place=records)
        self.keep_board("a", board("in a checkout", 4), place=away / "records")
        bakery = self.home / "bakery"
        bakery.mkdir()
        self.git(bakery, "init", "-q")
        self.keep_board("a", board("not ours", 5), board("bad", 6, asked="yesterday"), place=bakery)
        read = self.read()
        self.assertEqual([row["id"] for row in read["entries"]], ["in a checkout", "in the records", "gone", "elsewhere"])
        self.assertEqual((set(read["agents"]), read["unplaced"], read["failed"]), ({PAINTER, OTHER}, 0, []))
        self.assertEqual([row["id"] for row in self.read(bakery)["entries"]], ["not ours"])
        self.agents()
        self.assertEqual((len(self.read()["entries"]), self.read()["agents"]), (4, {}))
        plain = subprocess.run([sys.executable, DE, "fleet", "discussion", "--root", self.root], capture_output=True, text=True, env=self.env)
        self.assertEqual(plain.returncode, 0, plain.stderr)

    def test_a_checkout_that_is_moved_or_removed_keeps_its_board_questions(self):
        self.git(self.root, "commit", "-q", "--allow-empty", "-m", "start")
        away, records, bakery = self.home / "away", self.home / "away/records", self.home / "bakery"
        self.git(self.root, "worktree", "add", "-q", "--detach", away)
        for folder in (records, bakery):
            folder.mkdir()
            self.git(folder, "init", "-q")
        self.keep()
        self.keep_board("a", board("on its map", 1), place=away, repositories=[str(self.root / ".git")])
        self.keep_board("a", board("in its records", 2), place=records, repositories=[str(records / ".git"), str(self.root / ".git")])
        for change in (["move", away, self.home / "moved"], ["remove", "--force", self.home / "moved"]):
            self.git(self.root, "worktree", *change)
            read = self.read()
            self.assertEqual(([row["id"] for row in read["entries"]], read["failed"]), (["in its records", "on its map"], []), change[0])
            self.assertEqual(self.read(bakery)["entries"], [])

    def test_a_copy_and_a_link_beside_the_files_are_not_read(self):
        self.keep(entry("one", 1))
        file = self.keep_board("a", board("two", 2))
        shutil.copy(file, file.with_name("before-upgrade.json"))
        shutil.copy(file, file.with_name("0" * 16 + ".json"))
        self.assertEqual(([row["id"] for row in self.read()["entries"]], self.read()["failed"]), (["two", "one"], []))
        away = self.home / "backup.json"
        file.rename(away)
        file.symlink_to(away)
        self.assertEqual(([row["id"] for row in self.read()["entries"]], len(self.read()["failed"])), (["one"], 1))
        file.unlink()
        away.rename(file)
        file.parent.rename(self.home / "backup")
        file.parent.symlink_to(self.home / "backup")
        self.assertEqual(([row["id"] for row in self.read()["entries"]], len(self.read()["failed"])), (["one"], 1))

    def test_a_large_store_leaves_out_its_older_answers_and_no_other_talk(self):
        self.keep(entry("one", 1))
        long, limit = "\u66f8" * 100_000, 16 * 1024 * 1024
        file = self.keep_board("a", *[board("long %d" % at, 2 + at, state="answered", answer=long) for at in range(40)])
        read = self.read()
        self.assertEqual([row["id"] for row in read["entries"]], ["long %d" % at for at in reversed(range(40))] + ["one"])
        whole = [row["answer"] == long for row in read["entries"][:-1]]
        self.assertEqual((whole, read["entries"][-1]["answer"], len(read["failed"])), (sorted(whole, reverse=True), "answer to one", 1))
        self.assertTrue(whole[0] and not whole[-1] and str(file) in read["entries"][-2]["answer"])
        self.assertLess(len(json.dumps(read)), limit)
        # The questions alone are too much here, and around them stands a name that is long too.
        self.agents({"id": PAINTER, "name": "n" * 5_000_000, "cwd": str(self.root)})
        asked = [board("long %d" % at, at, said=long[:50_000]) for at in range(1, 41)]
        file = self.keep_board("a", board("short", 0, state="answered", answer="Yes"), *asked, board("answered", 50, state="answered", answer=long))
        read = self.read()
        there = [row["id"] for row in read["entries"]]
        self.assertEqual(there[:1] + there[-1:], ["answered", "one"])
        self.assertEqual(there[1:-1], ["long %d" % at for at in range(40, 40 - len(there[1:-1]), -1)])
        self.assertLess(len(json.dumps(read)), limit)
        self.assertNotEqual(read["entries"][0]["answer"], long)
        # How many questions are gone, and how many answers.
        [left_out] = read["failed"]
        self.assertEqual([int(count) for count in re.findall(r"(?<!\S)\d+(?!\S)", left_out)], [42 - (len(there) - 1), 1])
        self.assertIn(str(file), left_out)

    def test_the_other_talks_alone_may_fill_the_list_and_only_what_is_left_out_is_counted(self):
        many = [entry(str(at), at % 60, answer="\u66f8" * 20_000) for at in range(150)]
        self.keep_board("a", board("short", 0))
        self.keep(*many[:130])
        read = self.read()
        self.assertEqual((len(read["entries"]), read["failed"]), (131, []))
        self.keep(*many)
        read = self.read()
        self.assertEqual(({row["answer"] for row in read["entries"]}, len(read["entries"]), len(read["failed"])), ({many[0]["answer"]}, 150, 1))
        self.keep_board("a")
        self.assertEqual(self.read()["failed"], [])

    def test_an_entry_belongs_to_the_innermost_git_project_around_its_agent(self):
        shop, away, gone = self.root / "shop", self.root / "shop/away", self.home / "gone"
        shop.mkdir()
        self.git(shop, "init", "-q")
        self.git(self.root, "commit", "-q", "--allow-empty", "-m", "start")
        for tree in (away, gone):
            self.git(self.root, "worktree", "add", "-q", "--detach", tree)
        shutil.rmtree(gone)
        places = {"at home": self.root, "shop": shop / "till", "away": away, "gone": gone / "roof", "no folder": None}
        self.agents(*[{"id": name, "name": name, "cwd": str(place) if place else None} for name, place in places.items()])
        self.keep(*[entry(name, 1, name) for name in places])
        self.assertEqual({row["id"] for row in self.read()["entries"]}, {"at home", "away", "gone"})
        self.assertEqual([row["id"] for row in self.read(shop)["entries"]], ["shop"])

    def test_a_record_with_nothing_in_it_is_an_empty_list(self):
        self.keep()
        self.assertEqual((self.read()["entries"], self.read()["why"]), ([], None))

    def test_a_missing_file_is_refused(self):
        self.refused()

    def test_a_newer_file_is_refused(self):
        self.keep(entry("one", 1), version=3)
        self.refused()

    def test_a_file_of_another_shape_is_refused_and_one_bad_entry_is_left_out(self):
        for text in ("not json", "[]", json.dumps({"version": 2, "entries": []})):
            self.file.write_text(text)
            self.refused()
        broken = [{"ask": None}, {"state": "parked"}, {"askedAt": "yesterday"}, {"settledAt": "2026-01-02T03:00:00"}]
        for more in broken:
            self.keep(entry("one", 1), entry("two", 2, **more))
            read = self.read()
            self.assertEqual(([row["id"] for row in read["entries"]], len(read["failed"])), (["one"], 1), more)
            self.keep(entry("two", 2, **more))
            self.refused()
        renamed = entry("one", 1)
        renamed["answers"] = [renamed.pop("answer")]
        self.keep(renamed)
        self.refused()

    def test_without_the_agents_no_entry_is_placed_and_the_read_says_so(self):
        self.keep(entry("one", 1))
        for rows in ((), ({"name": "no ID", "cwd": str(self.root)},), ({"id": PAINTER, "cwd": 12},)):
            self.agents(*rows)
            self.refused()
        (self.home / "bin/paseo").write_text("#!/bin/sh\nexit 1\n")
        self.refused()

    def test_an_agent_that_cannot_be_used_is_named_and_hides_only_its_own_entries(self):
        self.keep(entry("one", 1), entry("two", 2, CLOSED))
        self.agents({"id": PAINTER, "name": "The painter", "cwd": str(self.root)}, {"id": CLOSED, "cwd": 12})
        read = self.read()
        self.assertEqual(([row["id"] for row in read["entries"]], read["unplaced"], len(read["failed"])), (["one"], 1, 1))

    def test_a_full_workspace_says_that_older_entries_are_dropped(self):
        self.keep(*[entry(str(at), at % 60) for at in range(200)])
        self.assertTrue(self.read()["older_dropped"])

    def test_an_empty_question_is_printed_without_the_json_flag_too(self):
        self.keep(entry("one", 1, ask=""))
        done = subprocess.run([sys.executable, DE, "fleet", "discussion", "--root", self.root], capture_output=True, text=True, env=self.env)
        self.assertEqual(done.returncode, 0, done.stderr)

    def test_an_agent_without_a_name_is_printed_by_its_id(self):
        self.agents({"id": PAINTER, "name": None, "cwd": str(self.root)})
        self.keep(entry("one", 1))
        done = subprocess.run([sys.executable, DE, "fleet", "discussion", "--root", self.root], capture_output=True, text=True, env=self.env)
        self.assertIn("%s: words of one\n" % PAINTER, done.stdout)

    def test_an_argument_outside_the_usage_is_refused_with_exit_2(self):
        for wrong in (["--write"], ["--root", self.root, "--root", self.home]):
            done = subprocess.run([sys.executable, DE, "fleet", "discussion", *wrong], capture_output=True, text=True, env=self.env)
            self.assertEqual((done.returncode, done.stdout), (2, ""))


if __name__ == "__main__":
    unittest.main()

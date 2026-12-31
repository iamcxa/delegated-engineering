"""Conversation links in a temporary home, project and linked worktree."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path

DE = Path(__file__).resolve().parents[1] / "bin/de"


def day(offset):
    return (date.today() + timedelta(days=offset)).isoformat()


class Bets(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.home = Path(temp.name).resolve()
        self.env = dict(os.environ, HOME=str(self.home), PASEO_HOME=str(self.home / "host"), TMPDIR=str(self.home))
        self.root = self.home / "orchard"
        self.root.mkdir()
        self.file = self.home / ".local/state/delegated-engineering/bets.jsonl"
        self.map = self.root / "docs/plan/.spacedock-state/blueprint/map.json"
        self.map.parent.mkdir(parents=True)
        self.bet = dict(id="fruit", type="bet", text="Pick pears\nA private goal")
        self.plan(-1, 3)

    def plan(self, first, last):
        self.bet["plan"] = dict(start=day(first), target_day=day(last))
        self.save()

    def save(self):
        cards = [self.bet, dict(id="basket", type="bet", text="Fill baskets"), dict(id="path", type="slice", text="Path")]
        self.map.write_text(json.dumps(dict(cards=cards)))

    def de(self, *args, agent="oak", cwd=None, code=0):
        result = subprocess.run([sys.executable, DE, "bet", *args], cwd=cwd or self.root, capture_output=True,
                                text=True, env=dict(self.env, PASEO_AGENT_ID=agent))
        self.assertEqual(result.returncode, code, (args, result.stderr, result.stdout))
        return result

    def show(self, *args, **options):
        return json.loads(self.de("show", "--json", *args, **options).stdout)

    def test_overview_omits_a_bet_when_either_name_is_blank(self):
        sys.path.insert(0, str(DE.parent))
        self.addCleanup(sys.path.pop, 0)
        from de_bet import overview
        from unittest.mock import patch
        cells = {"day": dict(type="outcome", text="New fruit"), "fruit": self.bet,
                 "night": dict(type="outcome", text=" \n"), "basket": dict(type="bet", text="Fill baskets"),
                 "empty": dict(type="bet", text="    ")}
        with patch.dict(os.environ, self.env):
            found = overview("orchard", cells, {"fruit": "day", "basket": "night", "empty": "day"}, {})
        self.assertEqual([b["id"] for b in found["bets"]], ["fruit"])
        self.assertFalse(found["failed"])

    def test_refusals_leave_no_file(self):
        for card, agent in (("fruit", ""), ("absent", "oak"), ("path", "oak"), ("fruit", "/tmp/sample")):
            self.de("work", card, agent=agent, code=1)
        self.assertIn("PASEO_AGENT_ID", self.de("leave", agent="", code=1).stderr)
        self.map.write_text("{")
        self.assertIn("map", self.de("work", "fruit", code=1).stderr)
        self.assertFalse(self.file.exists())

    def test_nearest_link_in_one_read(self):
        self.de("work", "fruit", agent="trunk")
        self.de("work", "basket", agent="branch")
        chain = ["--agent", "twig", "--agent", "branch", "--agent", "trunk"]
        self.assertEqual(self.show(*chain)["card"], "basket")
        self.de("leave", agent="branch")
        self.assertEqual(self.show(*chain)["card"], "fruit")

    def test_worktree_reads_trunk_and_stores_only_the_link(self):
        other = self.home / "sprout"
        for args in (["init", "-q"], ["-c", "user.name=Test", "-c", "user.email=test@example.invalid",
                                      "commit", "-qm", "start", "--allow-empty"],
                     ["worktree", "add", "-q", "--detach", other]):
            subprocess.run(["git", *args], cwd=self.root, env=self.env, check=True)
        self.de("work", "fruit", cwd=other)
        self.assertIsNone(self.show(agent="elm")["card"])
        self.assertIsNone(self.show(cwd=self.home)["card"])
        self.assertEqual(self.show("--agent", "oak", agent="")["name"], self.bet["text"].splitlines()[0])
        self.de("work", "basket")
        self.assertEqual(self.show(cwd=other)["card"], "basket")
        self.assertIn("dates", self.de("show").stdout)
        self.de("leave", cwd=other)
        self.assertIsNone(self.show()["card"])
        self.assertEqual(self.file.stat().st_mode & 0o777, 0o600)
        acts = [json.loads(line) for line in self.file.read_text().splitlines()]
        self.assertEqual([act["kind"] for act in acts], ["work", "work", "leave"])
        for act in acts:
            self.assertEqual(set(act), {"v", "at", "kind", "project", "card", "conversation"})
            self.assertEqual((act["project"], act["conversation"]), ("orchard", "oak"))
        self.file.chmod(0o644)
        self.assertIn("0600", self.de("work", "fruit", code=1).stderr)

    def test_show_reads_current_map_inclusive_local_days(self):
        original = self.map.read_bytes()
        self.de("work", "fruit")
        self.assertEqual(self.map.read_bytes(), original)
        row = self.show()
        self.assertEqual((row["day"], row["days"], row["end"]), (2, 5, day(3)))
        self.assertEqual(row["line"], f'Bet "Pick pears": day 2 of 5, ends {day(3)}.')
        self.bet["text"] = "Sort pears"
        self.plan(0, 0)
        self.assertIn(f'Bet "Sort pears": day 1 of 1, ends {day(0)}.', self.de("show").stdout)
        self.plan(-3, -1)
        self.assertEqual(self.show()["line"], f'Bet "Sort pears": ended {day(-1)}, 1 day ago.')
        self.plan(-4, -2)
        self.assertEqual(self.show()["line"], f'Bet "Sort pears": ended {day(-2)}, 2 days ago.')
        self.plan(1, 3)
        self.assertIn("starts", self.de("show").stdout)
        self.plan(1, 0)
        self.assertIsNone(self.show()["line"])
        self.map.unlink()
        self.assertIn("map", self.de("show").stdout)
        self.assertEqual(self.show()["card"], "fruit")
        self.de("leave")

    def test_dates_follow_blueprint_even_when_the_bet_was_taken_late(self):
        self.de("work", "fruit")
        self.bet["bet"] = dict(taken=dict(day=day(-2)), days=10)
        for plan, expected in [
            (dict(start=day(-1), target_day=day(3), end=day(5)), (2, 5)),
            (dict(start=day(-1), end=day(2)), (2, 4)),
            (dict(target_day=day(1)), (3, 4)),
            (dict(start=None, target_day=None, end=day(0)), (3, 3)),
            (dict(end=day(-3)), (None, 1)),
            ({}, (None, None)),
        ]:
            with self.subTest(plan=plan):
                self.bet["plan"] = plan
                self.save()
                result = self.show()
                self.assertEqual((result["day"], result["days"]), expected)
                self.assertEqual(bool(result["line"]), expected[1] is not None)
        self.bet.pop("bet")
        self.bet["plan"] = dict(target_day=day(2))
        self.save()
        self.assertIsNone(self.show()["line"])

    def test_damage_reported_past_good_and_unknown_lines_only_blocks_writes(self):
        self.de("work", "fruit")
        act = json.loads(self.file.read_text())
        with self.file.open("a") as stream:
            for change in (dict(kind="unknown"), dict(v=8), dict(card="basket")):
                print(json.dumps({**act, **change}), file=stream)
            stream.write('{"v":')
        before = self.file.read_bytes()
        read = self.de("show", "--json")
        self.assertEqual(json.loads(read.stdout)["card"], "basket")
        for number in (2, 3, 5):
            self.assertIn(f"line {number}", read.stderr)
        self.assertIn("cut-off", read.stderr)
        self.de("work", "fruit", code=1)
        self.de("leave", code=1)
        self.assertEqual(self.file.read_bytes(), before)

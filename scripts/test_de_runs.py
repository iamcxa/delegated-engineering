import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import test_de_watch as watch_fixtures
from test_de_watch import DE, FAKE_SPACEDOCK, NOW, ROOT, load

de_runs = load("de_runs", ROOT / "bin" / "de_runs.py")

PAGE = """---
stages:
  states:
    - name: scope
      initial: true
      gate: true
    - name: build
      worktree: true
    - name: done
      terminal: true
---
# workflow
"""
STAND_IN_PASEO = """#!%s
print('[{"id": "aaaaaaaa-1", "name": "worker one", "status": "running", "cwd": "%s", "labels": {"task": "ship"}, "updatedAt": "2026-12-10T00:00:00Z"}]')
"""


class Runs(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        base = Path(os.path.realpath(self.folder.name))
        self.root, self.config, self.state = base / "repo", base / "config", base / "state"
        self.flow = self.root / "docs" / "dev"
        for made in (self.flow, self.config, self.state):
            made.mkdir(parents=True)
        (self.flow / "README.md").write_text(PAGE)
        cards = [
            {"slug": "asks", "status": "scope", "gate-readiness": "awaiting-captain"},
            {"slug": "waits-to-start", "status": "scope", "gate-readiness": "needs-preparation"},
            {"slug": "ship", "status": "build", "started": "2026-12-01T00:00:00Z"},
            {"slug": "off-page", "status": "backlog"},
            {"slug": "over", "status": "done"},
        ]
        git = lambda *args, when: subprocess.run(["git", "-C", str(self.root), *args], check=True, capture_output=True, env={
            **os.environ, "GIT_AUTHOR_DATE": when, "GIT_COMMITTER_DATE": when,
            "GIT_AUTHOR_NAME": "a", "GIT_AUTHOR_EMAIL": "a@b", "GIT_COMMITTER_NAME": "a", "GIT_COMMITTER_EMAIL": "a@b"})
        quiet = (NOW - timedelta(minutes=90)).isoformat()
        git("init", "-q", when=quiet)
        for card in cards:
            (self.flow / (card["slug"] + ".md")).write_text(
                "---\ntitle: %s\nstatus: %s\n---\n" % (card["slug"], card["status"]))
        git("add", "-A", when=quiet)
        git("commit", "-qm", "cards", when=quiet)
        listing = {"entities": cards, "dispatchable": ["ship"], "closed": [],
                   "paths": {card["slug"]: str(self.flow / (card["slug"] + ".md")) for card in cards}}
        fixture = base / "spacedock.json"
        fixture.write_text(json.dumps({str(self.flow): listing}))
        tools = base / "tools"
        tools.mkdir()
        for name, text in (("spacedock", FAKE_SPACEDOCK % sys.executable),
                           ("paseo", STAND_IN_PASEO % (sys.executable, self.root))):
            (tools / name).write_text(text)
            (tools / name).chmod(0o755)
        (self.config / "projects.json").write_text(json.dumps([{"root": str(self.root), "notify": "bbbbbbbb-2", "workflows": [str(self.flow)]}]))
        self.env = {"WATCHER_CONFIG_DIR": str(self.config), "WATCHER_INSTALL_STATE": str(self.state),
                    "FIXTURE_SPACEDOCK": str(fixture), "WATCHER_SPACEDOCK": str(tools / "spacedock"),
                    "PATH": "%s%s%s" % (tools, os.pathsep, os.environ["PATH"])}

    def tearDown(self):
        self.folder.cleanup()

    def notice(self, name, minutes, **more):
        event = {"source": "watcher", "id": name, "time": (NOW - timedelta(minutes=minutes)).isoformat(), "kind": "stopped-work",
                 "status": "logged", "queued_at": (NOW - timedelta(minutes=minutes)).isoformat(), "notified_at": None,
                 "acknowledged_at": None, "root": str(self.root), "workflow": str(self.flow), "slug": "ship", "stage": "build",
                 "activity": "c1", **more}
        journal = self.state / "service-notices.jsonl"
        with journal.open("a") as out:
            out.write(json.dumps(event) + "\n")
        journal.chmod(0o600)

    def read(self):
        with mock.patch.dict(os.environ, self.env):
            return de_runs.read_runs(de_runs.load_watcher(ROOT), str(self.root), NOW)

    def run_of(self, result, slug):
        return next(r for r in result["runs"] if r["slug"] == slug)

    def test_every_open_card_is_one_run_and_a_finished_one_is_none(self):
        result = self.read()
        self.assertEqual(sorted(r["slug"] for r in result["runs"]), ["asks", "off-page", "ship", "waits-to-start"])
        self.assertTrue(result["watched"])

    def test_only_a_gate_that_waits_on_the_captain_is_stuck(self):
        result = self.read()
        self.assertEqual(self.run_of(result, "asks")["reasons"], [{"code": "gate"}])
        idle = self.run_of(result, "waits-to-start")
        self.assertEqual((idle["stuck"], idle["started"]), (False, False))
        self.assertFalse(self.run_of(result, "off-page")["started"])

    def test_a_card_past_the_limit_is_stuck_with_its_worker(self):
        ship = self.run_of(self.read(), "ship")
        self.assertEqual(ship["reasons"], [{"code": "quiet", "minutes": 90}])
        self.assertEqual(ship["worker"], {"id": "aaaaaaaa-1", "name": "worker one", "status": "running"})

    def test_a_notice_not_sent_is_named_from_its_first_queueing(self):
        self.notice("a" * 32, 60)
        self.notice("b" * 32, 10)
        reasons = self.run_of(self.read(), "ship")["reasons"]
        self.assertEqual(reasons[1], {"code": "notice-unsent", "minutes": 60})

    def test_a_notice_sent_and_not_acted_on_is_named(self):
        self.notice("a" * 32, 90, notified_at=None)
        sent = (NOW - timedelta(minutes=70)).isoformat()
        journal = self.state / "service-notices.jsonl"
        with journal.open("a") as out:
            out.write(json.dumps({"source": "watcher", "id": "a" * 32, "time": sent, "status": "submission-started", "sender": "s"}) + "\n")
            out.write(json.dumps({"source": "watcher", "id": "a" * 32, "time": sent, "status": "notified", "message_id": "m"}) + "\n")
        self.assertEqual(self.run_of(self.read(), "ship")["reasons"][1], {"code": "notice-unacted", "minutes": 70})

    def test_a_notice_of_an_earlier_stage_does_not_light_the_card(self):
        self.notice("a" * 32, 60, stage="scope")
        self.assertEqual([r["code"] for r in self.run_of(self.read(), "ship")["reasons"]], ["quiet"])

    def test_the_command_prints_the_same_facts_as_data_and_as_lines(self):
        env = {**os.environ, **self.env}
        data = subprocess.run([str(DE), "flow", "runs", "--json", "--root", str(self.root)], env=env, capture_output=True, text=True)
        self.assertEqual(data.returncode, 0, data.stderr)
        runs = json.loads(data.stdout)["runs"]
        lines = subprocess.run([str(DE), "flow", "runs", "dev"], cwd=self.root, env=env, capture_output=True, text=True)
        self.assertEqual(lines.returncode, 0, lines.stderr)
        for run in runs:
            self.assertIn("dev/%s" % run["slug"], lines.stdout)
        self.assertIn(de_runs.why({"code": "gate"}, 30), lines.stdout)

    def test_an_unknown_workflow_or_argument_is_refused(self):
        env = {**os.environ, **self.env}
        for args in (["nope"], ["--bogus"], ["--root", "relative"]):
            done = subprocess.run([str(DE), "flow", "runs", *args], cwd=self.root, env=env, capture_output=True, text=True)
            self.assertEqual(done.returncode, 2, args)


if __name__ == "__main__":
    unittest.main()

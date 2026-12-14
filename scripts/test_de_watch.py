import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
DE = ROOT / "bin" / "de"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.path.insert(0, str(ROOT / "bin"))
    try:
        spec.loader.exec_module(module)
    finally:
        sys.path.remove(str(ROOT / "bin"))
    return module


de_watch = load("de_watch", ROOT / "bin" / "de_watch.py")
install = load("watcher_install", ROOT / "watcher" / "install.py")

NOW = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)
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
FAKE_SPACEDOCK = """#!%s
import json, os, sys
args = sys.argv[1:]
config = json.load(open(os.environ['FIXTURE_SPACEDOCK']))[args[args.index('--workflow-dir') + 1]]
if '--resolve' in args:
    print(json.dumps({'path': config['paths'][args[args.index('--resolve') + 1]]}))
elif '--next' in args:
    print(json.dumps({'dispatchable': [{'slug': s} for s in config['dispatchable']]}))
elif '--archived' in args:
    print(json.dumps({'entities': config['closed']}))
else:
    print(json.dumps({'entities': config['entities']}))
"""


def git(folder, *args, when=None):
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid",
           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid"}
    if when:
        env["GIT_COMMITTER_DATE"] = env["GIT_AUTHOR_DATE"] = when.isoformat()
    done = subprocess.run(["git", "-C", str(folder), *args], env=env, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr


def tree_bytes(folder):
    return {str(p.relative_to(folder)): p.read_bytes() for p in sorted(Path(folder).rglob("*")) if p.is_file()}


class Fleet(unittest.TestCase):
    def setUp(self):
        holder = tempfile.TemporaryDirectory()
        self.addCleanup(holder.cleanup)
        self.tmp = Path(holder.name).resolve()
        self.home = self.tmp / "home"
        self.config = self.home / install.FIXED_INSTANCE
        self.state = self.home / install.FIXED_STATE
        self.config.mkdir(parents=True)
        self.state.mkdir(parents=True)
        self.root = self.tmp / "project"
        for workflow in ("dev", "other"):
            (self.root / "docs" / workflow).mkdir(parents=True)
            (self.root / "docs" / workflow / "README.md").write_text(PAGE)
        git(self.root, "init", "-q")
        fixture = {}
        for workflow, cards in {
            "dev": [("stopped", "build", 300, ""), ("moving", "build", 1, ""), ("pausing", "build", 300, "x until 2026-12-11T00:00:00Z"),
                    ("gated", "scope", 300, ""), ("owned", "build", 1, ""), ("lost", "build", 1, "")],
            "other": [("unwatched", "build", 300, "")],
        }.items():
            entities, paths = [], {}
            for slug, stage, quiet, waiting in cards:
                path = self.root / "docs" / workflow / (slug + ".md")
                path.write_text("---\nstatus: %s\n%s---\n" % (stage, "waiting: %s\n" % waiting if waiting else ""))
                git(self.root, "add", str(path))
                git(self.root, "commit", "-q", "-m", slug, when=NOW - timedelta(minutes=quiet))
                paths[slug] = str(path)
                entity = {"slug": slug, "status": stage, "archived": False, "completed": "", "owner": "seat-a" if slug == "owned" else "",
                          "worktree": "not/a/worktree" if slug == "lost" else ""}
                entities.append(entity)
            fixture[str(self.root / "docs" / workflow)] = {
                "entities": entities, "paths": paths, "dispatchable": [c[0] for c in cards if c[1] == "build"],
                "closed": [{"slug": "old-a", "title": "A", "owner": "seat-a", "completed": "2026-12-01", "pr": "1", "verdict": "PASSED"},
                           {"slug": "old-b", "title": "B", "owner": "", "completed": "2026-12-02", "pr": "", "verdict": "PASSED"}]
                if workflow == "dev" else []}
        self.fixture = fixture
        self.save_fixture()
        self.spacedock = self.tmp / "spacedock"
        self.spacedock.write_text(FAKE_SPACEDOCK % sys.executable)
        self.spacedock.chmod(0o700)
        self.projects([{"root": str(self.root), "notify": "notifyagent", "workflows": [str(self.root / "docs" / "dev")]}])
        (self.state / "heartbeat.json").write_text(json.dumps({"started": "a", "finished": "2026-12-10T11:58:00Z", "result": "ok"}))
        self.env = {**{k: v for k, v in os.environ.items() if not k.startswith("WATCHER_")},
                    "HOME": str(self.home), "WATCHER_SPACEDOCK": str(self.spacedock),
                    "FIXTURE_SPACEDOCK": str(self.tmp / "fixture.json")}
        patcher = mock.patch.dict(os.environ, self.env, clear=True)
        patcher.start()
        self.addCleanup(patcher.stop)

    def save_fixture(self):
        (self.tmp / "fixture.json").write_text(json.dumps(self.fixture))

    def projects(self, entries):
        (self.config / "projects.json").write_text(json.dumps(entries))

    def read(self):
        os.environ.update(de_watch.fixed_env(os.environ))
        w = de_watch.load_watcher(ROOT)
        return w, de_watch.read_fleet(w, NOW)

    def cards(self, fleet):
        return {(c["workflow"], c["slug"]): c for c in fleet["projects"][0]["open"]}

    def test_each_open_card_is_read_with_its_verdict_and_closed_cards_with_their_seat(self):
        _, fleet = self.read()
        cards = self.cards(fleet)
        self.assertTrue(cards[("dev", "stopped")]["stopped"])
        self.assertEqual(cards[("dev", "stopped")]["quiet_minutes"], 300)
        self.assertFalse(cards[("dev", "moving")]["stopped"])
        self.assertTrue(cards[("dev", "pausing")]["waiting"])
        self.assertFalse(cards[("dev", "pausing")]["stopped"])
        self.assertIsNone(cards[("dev", "gated")]["stopped"])
        self.assertEqual(cards[("dev", "owned")]["owner"], "seat-a")
        self.assertIsNone(cards[("other", "unwatched")]["stopped"])
        project = fleet["projects"][0]
        self.assertEqual([c["slug"] for c in project["closed"]], ["old-a", "old-b"])
        self.assertEqual(project["no_seat"], [{"workflow": "dev", "slug": "old-b"}])
        self.assertEqual(fleet["tick"], {"finished": "2026-12-10T11:58:00Z", "result": "ok"})

    def test_the_tick_and_status_judge_the_same_cards_stopped(self):
        w, fleet = self.read()
        woken = []
        w.queue_notice = lambda target, host, message, kind, **kw: woken.append(kw["extra"]["slug"]) or (0, "id", "")
        w.log = lambda line: None
        agents = [{"id": "notifyagent", "cwd": None, "status": "idle", "labels": {}}]
        project = w.load_projects()[0]
        w.stopped_work_workflow(project, str(self.root), str(self.root / "docs" / "dev"), 30, "local", agents, NOW, [])
        status_stopped = sorted(c["slug"] for c in fleet["projects"][0]["open"] if c["stopped"])
        self.assertEqual(sorted(woken), status_stopped)
        self.assertEqual(status_stopped, ["stopped"])

    def test_status_writes_nothing_and_the_watcher_log_lands_in_failed(self):
        before = (tree_bytes(self.state), tree_bytes(self.config))
        _, fleet = self.read()
        self.assertEqual((tree_bytes(self.state), tree_bytes(self.config)), before)
        logged = [f for f in fleet["projects"][0]["failed"] if f["where"] == "watcher"]
        self.assertTrue(logged, fleet["projects"][0]["failed"])
        self.assertTrue(all(f["why"] for f in logged))

    def test_the_fixed_folders_are_the_default_when_no_folder_variable_is_set(self):
        done = subprocess.run([sys.executable, "-B", str(DE), "fleet", "status", "--json"], env={
            k: v for k, v in self.env.items()}, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        fleet = json.loads(done.stdout)
        self.assertEqual([p["root"] for p in fleet["projects"]], [str(self.root)])
        self.assertEqual(fleet["tick"]["result"], "ok")
        self.assertEqual(fleet["failed"], [])

    def new_failures(self, before, after):
        return [f for f in after["failed"] if f not in before["failed"]]

    def test_a_non_object_card_row_names_its_workflow(self):
        _, clean = self.read()
        dev = str(self.root / "docs" / "dev")
        self.fixture[dev]["entities"].append(None)
        self.save_fixture()
        _, fleet = self.read()
        new = self.new_failures(clean["projects"][0], fleet["projects"][0])
        self.assertTrue(any(f["where"].startswith(dev) for f in new), new)
        self.assertEqual(fleet["projects"][0]["open"], clean["projects"][0]["open"])

    def test_a_closed_row_with_an_empty_completion_names_workflow_and_slug(self):
        _, clean = self.read()
        dev = str(self.root / "docs" / "dev")
        self.fixture[dev]["closed"].append({"slug": "bad-closed", "completed": "  "})
        self.save_fixture()
        _, fleet = self.read()
        project = fleet["projects"][0]
        new = self.new_failures(clean["projects"][0], project)
        self.assertIn(dev, [f["where"] for f in new], new)
        self.assertTrue(any("bad-closed" in f["why"] for f in new), new)
        self.assertNotIn("bad-closed", [c["slug"] for c in project["closed"]])
        self.assertNotIn("bad-closed", [c["slug"] for c in project["no_seat"]])

    def test_a_malformed_project_entry_or_closed_card_is_a_failure_with_its_place(self):
        self.projects([{"root": "relative", "notify": "notifyagent"},
                       {"root": str(self.root), "notify": "notifyagent", "workflows": [str(self.root / "docs" / "dev")],
                        "stopped_minutes": "soon"},
                       {"root": str(self.root), "notify": "notifyagent", "workflows": [str(self.root / "docs" / "dev")]}])
        self.fixture[str(self.root / "docs" / "dev")]["closed"].append({"title": "no slug"})
        self.save_fixture()
        _, fleet = self.read()
        self.assertEqual(len(fleet["projects"]), 2)
        wheres = [f["where"] for f in fleet["failed"]]
        self.assertTrue(any(w.endswith("entry 0") for w in wheres))
        self.assertTrue(any(w.endswith("entry 1") for w in wheres))
        self.assertTrue(any("closed card entry" in f["why"] for f in fleet["projects"][0]["failed"]))
        self.assertEqual(len(fleet["projects"][0]["closed"]), 2)

    def test_any_other_fleet_verb_is_the_watcher_command_with_its_exit_code(self):
        env = de_watch.fixed_env(self.env)
        for args in (["list"], ["no-such-verb"]):
            direct = subprocess.run([sys.executable, "-B", str(ROOT / "watcher" / "watcher"), *args], env=env, capture_output=True, text=True)
            through = subprocess.run([sys.executable, "-B", str(DE), "fleet", *args], env=self.env, capture_output=True, text=True)
            self.assertEqual(through.returncode, direct.returncode, args)
            self.assertEqual(through.stdout, direct.stdout, args)

    def test_the_fixed_folders_match_the_installer(self):
        self.assertEqual(de_watch.FIXED_CONFIG, str(install.FIXED_INSTANCE))
        self.assertEqual(de_watch.FIXED_STATE, str(install.FIXED_STATE))

    def test_registered_project_survives_tick_threshold_fallback(self):
        dev = self.root / "docs" / "dev"
        self.projects([{"root": str(self.root), "notify": "notifyagent",
                        "workflows": [str(dev)], "stopped_minutes": 0}])
        os.environ.update(de_watch.fixed_env(os.environ))
        w = de_watch.load_watcher(ROOT)
        notices = []

        def collect_notice(*args, **kwargs):
            notices.append(kwargs["extra"]["slug"])
            return 0, "id", ""

        w.queue_notice = collect_notice
        w.log = lambda line: None
        agents = [{"id": "notifyagent", "cwd": None, "status": "idle", "labels": {}}]
        w.stopped_work_project(w.load_projects()[0], agents, NOW, [])
        self.assertEqual(notices, ["stopped"])
        fleet = de_watch.read_fleet(w, NOW)
        reported = [card["slug"] for project in fleet["projects"]
                    for card in project["open"] if card["stopped"]]
        self.assertEqual(reported, notices, fleet)
        self.assertTrue(any("stopped_minutes" in f["why"] for f in fleet["failed"]), fleet["failed"])

    def test_readme_index_does_not_create_workflow_errors(self):
        command = [sys.executable, "-B", str(DE), "fleet", "status", "--json"]
        before = json.loads(subprocess.check_output(command, env=self.env))
        index = self.root / "docs" / "reference"
        index.mkdir()
        (index / "README.md").write_text("# Reference pages\n")
        after = json.loads(subprocess.check_output(command, env=self.env))
        new = [item["where"] for item in after["projects"][0]["failed"]
               if item not in before["projects"][0]["failed"]]
        self.assertEqual(new, [])

    def failed_after(self, name, text):
        command = [sys.executable, "-B", str(DE), "fleet", "status", "--json"]
        before = json.loads(subprocess.check_output(command, env=self.env))
        folder = self.root / "docs" / name
        folder.mkdir(exist_ok=True)
        (folder / "README.md").write_text(text)
        after = json.loads(subprocess.check_output(command, env=self.env))
        return after, [item for item in after["projects"][0]["failed"] if item not in before["projects"][0]["failed"]]

    def test_a_workflow_whose_front_matter_quotes_stages_is_read(self):
        card = self.root / "docs" / "quoted" / "q.md"
        card.parent.mkdir()
        card.write_text("---\nstatus: scope\n---\n")
        self.fixture[str(self.root / "docs" / "quoted")] = {
            "entities": [{"slug": "q", "status": "scope", "archived": False, "completed": "", "owner": ""}],
            "paths": {"q": str(card)}, "dispatchable": [], "closed": []}
        self.save_fixture()
        after, new = self.failed_after("quoted", PAGE.replace("stages:", '"stages":', 1))
        self.assertEqual(new, [])
        self.assertIn(("quoted", "q"), {(c["workflow"], c["slug"]) for c in after["projects"][0]["open"]})

    def test_malformed_front_matter_is_not_a_workflow(self):
        _, new = self.failed_after("broken", "---\nstages: [unclosed\n  - : :\n---\n# x\n")
        self.assertEqual(new, [])
        w, _ = self.read()
        self.assertFalse(de_watch.is_workflow_page(w, self.root / "docs" / "broken" / "README.md"))

    def test_status_takes_the_tick_fallback_threshold_from_the_watcher(self):
        scratch = self.tmp / "scratch"
        shutil.copytree(ROOT / "watcher", scratch / "watcher")
        program = scratch / "watcher" / "watcher"
        text = program.read_text()
        edited = text.replace("STOPPED_DEFAULT_MIN = 30", "STOPPED_DEFAULT_MIN = 400")
        self.assertNotEqual(edited, text)
        program.write_text(edited)
        os.environ.update(de_watch.fixed_env(os.environ))
        stopped = lambda root: sorted(c["slug"] for c in de_watch.read_fleet(de_watch.load_watcher(root), NOW)[
            "projects"][0]["open"] if c["stopped"])
        self.assertEqual(stopped(ROOT), ["stopped"])
        self.assertEqual(stopped(scratch), [])


if __name__ == "__main__":
    unittest.main()

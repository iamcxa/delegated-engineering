import importlib.util
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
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
if '--boot' in args:
    print(json.dumps({'entity_dir': args[args.index('--workflow-dir') + 1]}))
elif '--resolve' in args:
    print(json.dumps({'path': config['paths'][args[args.index('--resolve') + 1]]}))
elif '--next' in args:
    print(json.dumps({'dispatchable': [{'slug': s} for s in config['dispatchable']]}))
elif '--archived' in args:
    print(json.dumps({'entities': config['closed']}))
else:
    print(json.dumps({'entities': config['entities']}))
"""
FAKE_PASEO = """#!%s
import json, os, sys
said = json.load(open(os.environ['FIXTURE_TOOLS']))['paseo']
if said is None:
    sys.exit(3)
print(json.dumps(said))
"""
FAKE_GH = """#!%s
import json, os, sys
said = json.load(open(os.environ['FIXTURE_TOOLS']))['gh'].get(sys.argv[3])
if said is None:
    sys.stderr.write('no pull request found\\n')
    sys.exit(1)
print(said if isinstance(said, str) else json.dumps(said))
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
        for workflow in ("dev", "other", "council"):
            (self.root / "docs" / workflow).mkdir(parents=True)
            (self.root / "docs" / workflow / "README.md").write_text(PAGE)
        git(self.root, "init", "-q")
        fixture = {}
        for workflow, cards in {
            "dev": [("stopped", "build", 300, ""), ("moving", "build", 1, ""), ("pausing", "build", 300, "x until 2026-12-11T00:00:00Z"),
                    ("gated", "scope", 300, ""), ("owned", "build", 1, ""), ("lost", "build", 1, ""),
                    ("vague", "build", 1, "soon")],
            "other": [("unwatched", "build", 300, "")],
            "council": [("ruling", "scope", 300, "")],
        }.items():
            entities, paths = [], {}
            for slug, stage, quiet, waiting in cards:
                path = self.root / "docs" / workflow / (slug + ".md")
                extra = {"stopped": "title: Halted\npr: '#7'\n", "moving": "pr: see 12\n", "ruling": "title: A ruling\n"}.get(slug, "")
                path.write_text("---\nstatus: %s\n%s%s---\n" % (stage, extra, "waiting: %s\n" % waiting if waiting else ""))
                git(self.root, "add", str(path))
                git(self.root, "commit", "-q", "-m", slug, when=NOW - timedelta(minutes=quiet))
                if slug == "stopped":
                    git(self.root, "worktree", "add", "-q", "--detach", str(self.root / "trees" / "stopped"))
                paths[slug] = str(path)
                entity = {"slug": slug, "status": stage, "archived": False, "completed": "", "owner": "seat-a" if slug == "owned" else "",
                          "worktree": {"lost": "not/a/worktree", "stopped": "trees/stopped"}.get(slug, "")}
                entities.append(entity)
            fixture[str(self.root / "docs" / workflow)] = {
                "entities": entities, "paths": paths, "dispatchable": [c[0] for c in cards if c[1] == "build"],
                "closed": [{"slug": "old-a", "title": "A", "owner": "seat-a", "completed": "2026-12-01", "pr": "1", "verdict": "PASSED"},
                           {"slug": "old-b", "title": "B", "owner": "", "completed": "2026-12-02", "pr": "", "verdict": "PASSED"}]
                if workflow == "dev" else []}
        self.fixture = fixture
        self.save_fixture()
        tools = self.tmp / "tools"
        tools.mkdir()
        self.spacedock = tools / "spacedock"
        for name, text in (("spacedock", FAKE_SPACEDOCK), ("paseo", FAKE_PASEO), ("gh", FAKE_GH)):
            (tools / name).write_text(text % sys.executable)
            (tools / name).chmod(0o700)
        self.tools = {"paseo": [
            {"id": "workeragent", "name": "Worker", "status": "idle", "cwd": str(self.root / "trees" / "stopped"),
             "labels": {"task": "stopped", "paseo.parent-agent-id": "officeragent"}},
            {"id": "officeragent", "name": "Officer", "status": "idle", "cwd": str(self.root), "labels": {}}],
            "gh": {"7": {"number": 7, "state": "OPEN", "isDraft": True}}}
        self.save_tools()
        self.paseo_home = self.tmp / "paseo"
        (self.paseo_home / "schedules").mkdir(parents=True)
        schedule = {"id": "s1", "name": "Nightly", "prompt": "run", "target": {"type": "agent", "agentId": "officeragent"},
                    "cadence": {"type": "cron", "expression": "0 2 * * *"}, "status": "active", "nextRunAt": "2026-12-11T02:00:00Z",
                    "runs": [{"id": "r1", "startedAt": "2026-12-10T02:00:00Z", "status": "succeeded"}], "createdBy": "someone"}
        (self.paseo_home / "schedules" / "a.json").write_text(json.dumps(schedule))
        (self.paseo_home / "schedules" / "b.json").write_text(json.dumps({**schedule, "id": "s2", "runs": [
            {"startedAt": "2026-12-10T03:00:00Z", "status": "failed"}, {"status": "exploded"}]}))
        (self.paseo_home / "schedules" / "c.json").write_text("{not json")
        self.other_root = self.tmp / "elsewhere"
        (self.other_root / "docs" / "dev").mkdir(parents=True)
        (self.other_root / "docs" / "dev" / "README.md").write_text(PAGE)
        (self.other_root / "docs" / "dev" / "far.md").write_text("---\nstatus: build\n---\n")
        git(self.other_root, "init", "-q")
        git(self.other_root, "add", ".")
        git(self.other_root, "commit", "-q", "-m", "far", when=NOW - timedelta(minutes=300))
        self.fixture[str(self.other_root / "docs" / "dev")] = {
            "entities": [{"slug": "far", "status": "build", "archived": False, "completed": "", "owner": ""}],
            "paths": {"far": str(self.other_root / "docs" / "dev" / "far.md")}, "dispatchable": ["far"], "closed": []}
        self.save_fixture()
        self.projects([{"root": str(self.root), "notify": "notifyagent", "workflows": [str(self.root / "docs" / "dev")]}])
        (self.state / "heartbeat.json").write_text(json.dumps({"started": "a", "finished": "2026-12-10T11:58:00Z", "result": "ok"}))
        self.env = {**{k: v for k, v in os.environ.items() if not k.startswith("WATCHER_")},
                    "HOME": str(self.home), "WATCHER_SPACEDOCK": str(self.spacedock),
                    "PATH": str(tools) + os.pathsep + os.environ["PATH"], "PASEO_HOME": str(self.paseo_home), "TZ": "Asia/Singapore",
                    "FIXTURE_SPACEDOCK": str(self.tmp / "fixture.json"), "FIXTURE_TOOLS": str(self.tmp / "tools.json")}
        patcher = mock.patch.dict(os.environ, self.env, clear=True)
        patcher.start()
        self.addCleanup(patcher.stop)

    def save_fixture(self):
        (self.tmp / "fixture.json").write_text(json.dumps(self.fixture))

    def save_tools(self):
        (self.tmp / "tools.json").write_text(json.dumps(self.tools))

    def status(self, *args):
        done = subprocess.run([sys.executable, "-B", str(DE), "fleet", "status", "--json", *args], env=self.env, capture_output=True, text=True)
        self.assertEqual(done.returncode, 0, done.stderr)
        return json.loads(done.stdout)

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
        self.assertEqual(fleet["tick"], {"finished": "2026-12-10T11:58:00Z", "result": "ok", "state": "complete", "gap": None})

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
        (self.state / "gap.json").write_text(json.dumps({"from": "2026-12-10T10:00:00Z", "to": "2026-12-10T10:30:00Z", "minutes": 30}))
        folders = (self.state, self.config, self.root / "docs", self.other_root / "docs", self.paseo_home)
        before = [tree_bytes(folder) for folder in folders]
        _, fleet = self.read()
        self.status("--root", str(self.other_root))
        self.assertEqual([tree_bytes(folder) for folder in folders], before)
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

    def test_an_open_row_carries_what_the_stopped_tab_shows(self):
        _, fleet = self.read()
        cards = self.cards(fleet)
        stopped = cards[("dev", "stopped")]
        self.assertEqual(stopped["title"], "Halted")
        self.assertEqual(de_watch.load_watcher(ROOT).parse(stopped["stage_since"]), NOW - timedelta(minutes=300))
        self.assertEqual(stopped["worker"], {"id": "workeragent", "name": "Worker", "status": "idle"})
        self.assertEqual(stopped["first_officer"], {"id": "officeragent", "name": "Officer", "status": "idle"})
        self.assertEqual((stopped["pr"], stopped["pr_missing"]), ({"number": 7, "state": "open", "draft": True}, None))
        moving = cards[("dev", "moving")]
        self.assertEqual((moving["pr"], moving["pr_missing"]), (None, "prUnparsed"))
        self.assertTrue(any(f["where"].endswith(":moving") and "see 12" in f["why"] for f in fleet["projects"][0]["failed"]))
        self.assertEqual(cards[("dev", "vague")]["waiting_problem"], {"cause": "noUntil", "value": "soon"})
        self.assertIsNone(cards[("dev", "vague")]["waiting_unreadable"])
        self.assertEqual((cards[("dev", "gated")]["worker"], cards[("other", "unwatched")]["title"]), (None, None))
        self.assertEqual(fleet["projects"][0]["stopped_minutes"], 30)
        self.assertEqual(fleet["projects"][0]["workflows"], ["council", "dev", "other"])

    def test_the_first_officer_is_the_agent_the_tick_would_wake(self):
        w, fleet = self.read()
        woken = []
        w.queue_notice = lambda target, host, message, kind, **kw: woken.append(target) or (0, "id", "")
        w.log = lambda line: None
        w.stopped_work_workflow(w.load_projects()[0], str(self.root), str(self.root / "docs" / "dev"), 30, "local", w.listed_agents(), NOW, [])
        stopped = self.cards(fleet)[("dev", "stopped")]
        self.assertEqual(sorted(woken), sorted([stopped["worker"]["id"], stopped["first_officer"]["id"]]))

    def test_a_worker_outside_the_worktree_is_found_by_its_task_label_inside_the_project(self):
        agent = lambda name, **labels: {"id": name, "name": name, "status": "idle", "cwd": str(self.root), "labels": labels,
                                        "updatedAt": "2026-12-10T0%d:00:00Z" % len(self.tools["paseo"])}
        self.tools["paseo"] = []
        for name, labels in (("elsewhere", {"task": "other-card"}), ("earlier", {"task": "stopped", "stage": "scope"}),
                             ("older", {"task": "stopped"}), ("labelled", {"task": "stopped", "stage": "build"})):
            self.tools["paseo"].append(agent(name, **labels))
        self.tools["paseo"].append({**agent("outside", task="stopped", stage="build"), "cwd": str(self.other_root)})
        self.save_tools()
        _, fleet = self.read()
        self.assertEqual(self.cards(fleet)[("dev", "stopped")]["worker"], {"id": "labelled", "name": "labelled", "status": "idle"})
        self.tools["paseo"] = [row for row in self.tools["paseo"] if row["id"] != "labelled"]
        self.save_tools()
        _, fleet = self.read()
        self.assertEqual(self.cards(fleet)[("dev", "stopped")]["worker"]["id"], "older")

    def test_a_tool_that_fails_is_a_failure_under_its_own_name(self):
        self.tools = {"paseo": None, "gh": {"7": "not json"}}
        self.save_tools()
        _, fleet = self.read()
        stopped = self.cards(fleet)[("dev", "stopped")]
        self.assertIn("paseo ls", [f["where"] for f in fleet["failed"]])
        self.assertEqual((stopped["worker"], stopped["first_officer"]), (None, None))
        self.assertEqual((stopped["pr"], stopped["pr_missing"]), (None, "prNoState"))
        self.tools["gh"] = {}
        self.save_tools()
        _, fleet = self.read()
        stopped = self.cards(fleet)[("dev", "stopped")]
        self.assertEqual((stopped["pr"], stopped["pr_missing"]), (None, "prReadFailed"))
        self.assertIn("gh pr view 7", [f["where"] for f in fleet["projects"][0]["failed"]])

    def test_only_reads_one_section_and_leaves_the_others_null(self):
        keys = {"open": ["open"], "closed": ["closed", "no_seat"], "council": ["council"]}
        for section in de_watch.SECTIONS:
            fleet = self.status("--only", section)
            project = fleet["projects"][0]
            for name, held in keys.items():
                for key in held:
                    self.assertEqual(project[key] is not None, name == section, (section, key))
            self.assertEqual(fleet["tick"] is not None, section == "health", section)
            self.assertEqual(fleet["schedules"] is not None, section == "schedules", section)
        whole = self.status()
        self.assertTrue(all(whole["projects"][0][key] is not None for held in keys.values() for key in held))
        self.assertTrue(whole["tick"] and whole["schedules"])

    def test_a_section_that_needs_no_cards_does_not_ask_spacedock_or_the_other_tools(self):
        for name in ("spacedock", "paseo", "gh"):
            (self.tmp / "tools" / name).write_text("#!/bin/sh\nexit 9\n")
        for section in ("health", "schedules"):
            fleet = self.status("--only", section)
            self.assertEqual(fleet["failed"] + fleet["projects"][0]["failed"], [], section)

    def test_root_reads_one_project_and_an_unwatched_root_is_not_judged(self):
        fleet = self.status("--only", "open", "--root", str(self.other_root))
        self.assertEqual([p["root"] for p in fleet["projects"]], [str(self.other_root)])
        project = fleet["projects"][0]
        self.assertEqual([(c["slug"], c["stopped"], c["quiet_minutes"]) for c in project["open"]], [("far", None, None)])
        self.assertIsNone(project["stopped_minutes"])
        (self.config / "projects.json").unlink()
        self.assertEqual(self.status("--only", "open", "--root", str(self.other_root))["failed"], [])
        self.assertTrue(self.status("--only", "health")["failed"])
        self.projects([{"root": str(self.root), "notify": "notifyagent", "workflows": [str(self.root / "docs" / "dev")]}])
        os.environ.update(de_watch.fixed_env(os.environ))
        watched = de_watch.read_fleet(de_watch.load_watcher(ROOT), NOW, only="open", root=str(self.root))["projects"]
        self.assertEqual([p["root"] for p in watched], [str(self.root)])
        self.assertEqual(sorted(c["slug"] for c in watched[0]["open"] if c["stopped"]), ["stopped"])

    def test_an_argument_outside_the_usage_is_refused_with_exit_2(self):
        for args in (["--only", "cards"], ["--only"], ["--root", "relative"], ["--root", str(self.tmp / "absent")],
                     ["--only", "open", "--only", "closed"], ["--all"], ["--json", "--json"]):
            done = subprocess.run([sys.executable, "-B", str(DE), "fleet", "status", *args], env=self.env, capture_output=True, text=True)
            self.assertEqual((done.returncode, done.stdout), (2, ""), args)
            self.assertEqual(done.stderr, de_watch.USAGE + "\n")

    def health(self, beat=None, gap=None):
        if beat is not None:
            (self.state / "heartbeat.json").write_text(json.dumps(beat))
        if gap is not None:
            (self.state / "gap.json").write_text(json.dumps(gap))
        os.environ.update(de_watch.fixed_env(os.environ))
        return de_watch.read_fleet(de_watch.load_watcher(ROOT), NOW, only="health")

    def test_health_reads_the_heartbeat_and_the_gap_and_refuses_a_key_outside_them(self):
        beat = {"started": "2026-12-10T11:57:00Z", "finished": "2026-12-10T11:58:00Z", "result": "ok", "program": "/x/watcher"}
        gap = {"from": "2026-12-10T10:00:00Z", "to": "2026-12-10T10:30:00Z", "minutes": 30, "sent_at": "2026-12-10T10:31:00Z",
               "retired_at": "2026-12-10T10:31:00Z", "send_failures": 2}
        fleet = self.health(beat, gap)
        self.assertEqual(fleet["tick"], {"finished": beat["finished"], "result": "ok", "state": "complete",
                                         "gap": {"from": gap["from"], "to": gap["to"], "minutes": 30}})
        self.assertEqual(fleet["failed"], [])
        w = de_watch.load_watcher(ROOT)
        (self.state / "gap.json").write_text(json.dumps({**gap, "surprise": "x"}))
        self.assertEqual(set(w.read_gap()), de_watch.GAP_KEYS)
        for bad in ({**gap, "surprise": "x"}, {**gap, "minutes": 29}, {**gap, "to": "2026-12-11T10:30:00Z", "minutes": 1470}):
            fleet = self.health(gap=bad)
            self.assertIsNone(fleet["tick"]["gap"], bad)
            self.assertEqual([f["where"] for f in fleet["failed"]], [str(self.state / "gap.json")], bad)
        fleet = self.health({**beat, "surprise": "x"}, gap)
        self.assertEqual((fleet["tick"]["state"], fleet["tick"]["finished"]), ("unreadable", None))
        self.assertEqual([f["where"] for f in fleet["failed"]], [str(self.state / "heartbeat.json")])
        self.assertEqual(self.health({**beat, "finished": "2026-12-10T12:30:00Z"})["tick"]["state"], "unreadable")
        (self.state / "heartbeat.json").unlink()
        self.assertEqual(self.health()["tick"]["state"], "missing")
        (self.state / "elsewhere.json").write_text(json.dumps(beat))
        (self.state / "heartbeat.json").symlink_to(self.state / "elsewhere.json")
        self.assertEqual(self.health()["tick"]["state"], "unreadable")

    def test_a_project_key_outside_the_format_is_reported_and_the_project_is_still_read(self):
        page = self.config / "projects.json"
        rows = json.loads(page.read_text())
        rows[0].update(notify_host="local", stopped_minutes=30, unacted_minutes=60, progress_workspace="wks_0123456789abcdef")
        self.projects(rows)
        self.assertEqual(self.status("--only", "health")["failed"], [])
        rows[0]["mystery"] = True
        self.projects(rows)
        fleet = self.status("--only", "open")
        self.assertEqual([f["where"] for f in fleet["failed"]], [str(page) + " entry 0"])
        self.assertTrue(fleet["projects"][0]["open"])

    def test_a_card_time_that_is_not_an_instant_refuses_that_card_only(self):
        w, _ = self.read()
        run = w.run_in

        for field in ("time", "fileUpdated", "treeUpdated"):
            def corrupt(cwd, argv, **kwargs):
                rc, out, err = run(cwd, argv, **kwargs)
                if "--cards" in argv:
                    data = json.loads(out)
                    card = next(c for c in data["cards"] if c["slug"] == "stopped")
                    (card["steps"][-1] if field == "time" else card)[field] = "not-a-timestamp"
                    out = json.dumps(data)
                return rc, out, err

            with patch.object(w, "run_in", corrupt):
                fleet = de_watch.read_fleet(w, NOW, only="open")
            self.assertIn("dev:stopped", [f["where"] for f in fleet["projects"][0]["failed"]], field)
            rows = self.cards(fleet)
            self.assertIsNone(rows["dev", "stopped"]["stage_since"], field)
            self.assertIsNotNone(rows["dev", "moving"]["stage_since"], field)

    def test_a_card_time_outside_the_plugin_schema_refuses_only_that_card(self):
        # Python accepts these as ISO; the plugin's zod schema does not, and one bad time drops the whole project.
        w, _ = self.read()
        run = w.run_in
        for bad in ("2026-12-10T12:00Z", "2026-12-10T12:00:00+01:60", "2026-12-10T12:00:00+0100", "2026-12-10T24:00:00Z"):
            def corrupt(cwd, argv, **kwargs):
                rc, out, err = run(cwd, argv, **kwargs)
                if "--cards" in argv:
                    data = json.loads(out)
                    card = next(c for c in data["cards"] if c["slug"] == "stopped")
                    card["steps"][-1]["time"] = bad
                    out = json.dumps(data)
                return rc, out, err

            with patch.object(w, "run_in", corrupt):
                fleet = de_watch.read_fleet(w, NOW, only="open")
            self.assertIn("dev:stopped", [f["where"] for f in fleet["projects"][0]["failed"]], bad)
            rows = self.cards(fleet)
            self.assertIsNone(rows["dev", "stopped"]["stage_since"], bad)
            self.assertIsNotNone(rows["dev", "moving"]["stage_since"], bad)

    def test_the_command_accepts_exactly_the_plugin_schema_instants(self):
        w, _ = self.read()
        for good in ("2026-12-10T12:00:00Z", "2026-12-10T12:00:00.5Z", "2026-12-10T12:00:00+01:00", "2026-12-10T12:00:00-23:59"):
            self.assertIsNotNone(de_watch.instant(w, good), good)
        for bad in ("2026-12-10T12:00Z", "2026-12-10T12:00:00+01:60", "2026-12-10T12:00:00+0100", "2026-12-10T24:00:00Z",
                    "2026-12-10T12:00:00.Z", "2026-12-10t12:00:00z"):
            self.assertIsNone(de_watch.instant(w, bad), bad)

    def test_schedules_are_read_from_the_paseo_folder_and_a_file_outside_the_format_marks_it_incomplete(self):
        schedules = self.status("--only", "schedules")["schedules"]
        self.assertEqual((schedules["state"], schedules["source"], schedules["zone"], schedules["incomplete"]),
                         ("complete", "configured", "Asia/Singapore", True))
        self.assertEqual([(i["id"], i["status"], [r["status"] for r in i["runs"]], i["incompleteRuns"]) for i in schedules["items"]],
                         [("s1", "active", ["succeeded"], False), ("s2", "active", ["failed"], True)])
        self.assertNotIn("createdBy", schedules["items"][0])
        (self.paseo_home / "schedules" / "a.json").unlink()
        (self.paseo_home / "schedules" / "b.json").unlink()
        self.assertEqual(self.status("--only", "schedules")["schedules"]["state"], "unreadable")
        (self.paseo_home / "schedules" / "c.json").unlink()
        empty = self.status("--only", "schedules")["schedules"]
        self.assertEqual((empty["state"], empty["items"]), ("complete", []))
        shutil.rmtree(self.paseo_home / "schedules")
        self.assertEqual(self.status("--only", "schedules")["schedules"]["state"], "missing")
        (self.paseo_home / "schedules").write_text("not a folder")
        self.assertEqual(self.status("--only", "schedules")["schedules"]["state"], "unreadable")

    def test_a_commit_ahead_of_the_clock_counts_as_no_quiet_time(self):
        card = self.root / "docs" / "dev" / "moving.md"
        card.write_text(card.read_text() + "later\n")
        git(self.root, "commit", "-q", "-m", "ahead", str(card), when=NOW + timedelta(minutes=10))
        _, fleet = self.read()
        row = self.cards(fleet)["dev", "moving"]
        self.assertEqual((row["quiet_minutes"], row["stopped"]), (0, False))

    def test_a_schedule_removed_during_the_scan_leaves_the_others(self):
        w, _ = self.read()
        listdir = os.listdir

        def listed(path):
            names = listdir(path)
            (self.paseo_home / "schedules" / "a.json").unlink()
            return names

        with patch.object(os, "listdir", listed):
            schedules = de_watch.read_schedules(w)
        self.assertEqual([item["id"] for item in schedules["items"]], ["s2"])

    def test_a_card_does_not_take_the_worker_of_a_project_nested_inside_its_own(self):
        w, _ = self.read()
        inner = str(self.root / "nested")
        agent = {"id": "nestedworker", "cwd": inner, "status": "running", "labels": {"task": "stopped", "stage": "build"}}
        for root, roots, expected in ((str(self.root), [str(self.root), inner], None),
                                      (inner, [str(self.root), inner], "nestedworker")):
            worker, _ = de_watch.card_people(w, {"notify": "notifyagent"}, root, roots, "stopped", "build", None, None, [agent], {})
            self.assertEqual(worker and worker["id"], expected, root)

    def test_a_step_event_that_is_not_text_refuses_only_that_card(self):
        w, _ = self.read()
        run = w.run_in

        def corrupt(cwd, argv, **kwargs):
            rc, out, err = run(cwd, argv, **kwargs)
            if "--cards" in argv:
                data = json.loads(out)
                next(c for c in data["cards"] if c["slug"] == "stopped")["steps"][-1]["event"] = []
                out = json.dumps(data)
            return rc, out, err

        with patch.object(w, "run_in", corrupt):
            fleet = de_watch.read_fleet(w, NOW, only="open")
        self.assertIn("dev:stopped", [f["where"] for f in fleet["projects"][0]["failed"]])
        self.assertIsNotNone(self.cards(fleet)["dev", "moving"]["stage_since"])

    def test_council_cards_come_from_the_timeline_script(self):
        council = self.status("--only", "council")["projects"][0]["council"]
        self.assertTrue(council["adopted"])
        self.assertEqual([(c["slug"], c["title"], c["status"]) for c in council["cards"]], [("ruling", "A ruling", "scope")])
        self.assertEqual(council["cards"][0]["steps"][0]["event"], "opened")

    def test_a_timeline_card_outside_the_named_keys_is_refused(self):
        good = {"slug": "a", "workflow": "dev", "options": [["A", "one"]], "steps": [
            {"id": "1", "time": "2026-12-10T00:00:00+00:00", "workflow": "dev", "card": "a", "event": "opened", "returned": True}]}
        w = de_watch.load_watcher(ROOT)
        self.assertIsNone(de_watch.card_problem(w, good, de_watch.CARD_TEXT))
        for bad in ({**good, "mood": "fine"}, {**good, "title": 3}, {**good, "archived": False}, {k: v for k, v in good.items() if k != "steps"},
                    {**good, "steps": [{**good["steps"][0], "event": "exploded"}]}, {**good, "steps": [{**good["steps"][0], "mood": "x"}]},
                    {**good, "options": [["A"]]}, "text"):
            self.assertTrue(de_watch.card_problem(w, bad, de_watch.CARD_TEXT), bad)


if __name__ == "__main__":
    unittest.main()

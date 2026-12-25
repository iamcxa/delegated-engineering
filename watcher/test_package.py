"""Exercise a clean watcher install against a disposable private Spacedock checkout."""

from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import json
import re
import os
import pwd
import site
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
import time
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch


PACKAGE = Path(__file__).resolve().parent
REAL_SPACEDOCK = shutil.which("spacedock")
ORIGIN = datetime(2026, 1, 1, tzinfo=timezone.utc)
NOTE = ("## Goal\nContinue the approved task.\n## Position\nImplementation.\n"
        "## Completed\nCandidate prepared.\n## Next action or wait\nReview the candidate.\n"
        "## Detail pointers\nPrivate task record.\n")


def stamp(seconds):
    return (ORIGIN + timedelta(seconds=seconds)).isoformat()


def actor(name, parent=None):
    return {"agent_id": name, "server_id": "server-fixture", "workspace": "fixture",
            "parent": parent, "conversation_url": f"https://example.invalid/chat/{name}"}


def role(member, grant, successor=None):
    return {"holder": member, "generation": 1, "grant": grant, "successor": successor,
            "checkpoint": "checkpoint-v1", "conversation_url": member["conversation_url"]}


def iso_at(hour, minute=0, day=8):
    return "2026-12-%02dT%02d:%02d:00Z" % (day, hour, minute)


def git(directory, *args, when=None):
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid",
           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid"}
    if when:
        env["GIT_COMMITTER_DATE"] = env["GIT_AUTHOR_DATE"] = when
    done = subprocess.run(["git", "-C", str(directory), *args], env=env, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
    return done.stdout.strip()


def jsonl(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r) + "\n" for r in rows))


def fo_row(kind, at, content=None, usage=None, blocks=None, cwd=None, **extra):
    row = {"type": kind, "timestamp": at, "cwd": cwd, "uuid": "u-" + at + kind}
    if kind == "user":
        row["message"] = {"role": "user", "content": content}
    else:
        row["message"] = {"role": "assistant", "id": "m-" + at, "content": blocks or [], "usage": usage}
    row.update(extra)
    return row


def say(text):
    return {"type": "text", "text": text}


def asks(kind, **extra):
    return {"type": "tool_use", "name": "mcp__paseo__follow_needs_you", "input": {"ask": "x", "kind": kind, **extra}}


def build_metrics_sources(root):
    """Disposable copies of the record shapes the metrics read: state history, LEARNING.md, Progress logs, agent
    records and transcripts of the three providers, and the main first officer's session. Returns (repo, env)."""
    repo, state = root / "metricsrepo", root / "metricsrepo" / "docs" / "dev" / ".spacedock-state"
    state.mkdir(parents=True)
    git(repo, "init", "-q")
    git(state, "init", "-q")
    for slug, stage, at in (("oldtask", "build", iso_at(10, day=5)), ("alpha", "build", iso_at(10)), ("beta", "build", iso_at(13)),
                            ("gamma", "build", iso_at(14)), ("gamma", "learn", iso_at(14, 30))):
        git(state, "commit", "-q", "--allow-empty", "-m", "dispatch: %s entering %s" % (slug, stage), when=at)
    git(repo, "commit", "-q", "--allow-empty", "-m", "merge alpha", when=iso_at(12))
    sha = git(repo, "rev-parse", "HEAD")
    (repo / "LEARNING.md").write_text("## docs/dev/alpha 2026-12-08T12:05+00:00 minutes=120 returns=0 pr=5 merge=%s\n" % sha)
    log = [{"type": "ticket.add", "ts": iso_at(9), "id": "T01", "source": {"path": "docs/dev/.spacedock-state/alpha.md"}},
           {"type": "ticket.update", "ts": iso_at(10, 5), "id": "T01", "source": {"url": "https://example.invalid/pull/5"}},
           {"type": "question.ask", "ts": iso_at(9, 30), "id": "Q1", "ticket": "T01", "title": "before", "question": "q"},
           {"type": "question.ask", "ts": iso_at(10, 30), "id": "Q2", "ticket": "T01", "title": "after", "question": "q"},
           {"type": "question.answer", "ts": iso_at(10, 40), "id": "Q2"},
           {"type": "question.ask", "ts": iso_at(10, 50), "id": "Q3", "title": "withdrawn", "question": "mentions alpha"},
           {"type": "question.remove", "ts": iso_at(10, 55), "id": "Q3"},
           {"type": "question.ask", "ts": iso_at(13, 10), "id": "Q4", "title": "beta", "question": "about beta"},
           {"type": "ticket.update", "ts": iso_at(12, 30), "id": "T01", "source": {"path": "docs/dev/.spacedock-state/beta.md"}}]
    jsonl(root / "progress" / "metricsrepo-1" / "progress.jsonl", log)
    jsonl(root / "progress" / "other-2" / "progress.jsonl",
          [{"type": "question.ask", "ts": iso_at(11), "id": "Q9", "ticket": "T77", "title": "no card", "question": "q"}])

    def agent(ident, provider, title, at, sid, cwd=None):
        (root / "agents" / "p").mkdir(parents=True, exist_ok=True)
        (root / "agents" / "p" / (ident + ".json")).write_text(json.dumps({
            "id": ident, "provider": provider, "title": title, "createdAt": at, "cwd": cwd or str(repo / ".worktrees" / "w"),
            "persistence": {"provider": provider, "sessionId": sid}}))

    def usage(i, o, cr, cc):
        return {"input_tokens": i, "output_tokens": o, "cache_read_input_tokens": cr, "cache_creation_input_tokens": cc}
    agent("a1", "claude", "Build alpha", iso_at(10, 1), "claude-session-1")
    jsonl(root / "claude" / "p" / "claude-session-1.jsonl", [
        fo_row("user", iso_at(10, 1), "go"),
        fo_row("assistant", iso_at(10, 2), usage=usage(5, 5, 0, 0), blocks=[say("a")], **{}) | {"message": {"role": "assistant", "id": "m1", "content": [], "usage": usage(5, 5, 0, 0)}},
        fo_row("assistant", iso_at(10, 3)) | {"message": {"role": "assistant", "id": "m1", "content": [], "usage": usage(100, 40, 1000, 10)}},
        fo_row("assistant", iso_at(10, 4)) | {"message": {"role": "assistant", "id": "m2", "content": [], "usage": usage(50, 10, 0, 0)}}])
    jsonl(root / "claude" / "p" / "claude-session-1" / "subagents" / "agent-s1.jsonl", [
        fo_row("assistant", iso_at(10, 5)) | {"message": {"role": "assistant", "id": "s1", "content": [], "usage": usage(11, 7, 500, 0)}}])
    agent("a2", "codex", "Review alpha", iso_at(11), "codex-session-1")
    jsonl(root / "codex" / "2026" / "12" / "08" / "rollout-x-codex-session-1.jsonl", [
        {"payload": {"type": "token_count", "info": {"total_token_usage": {"input_tokens": 500, "cached_input_tokens": 100, "output_tokens": 20}}}},
        {"payload": {"type": "token_count", "info": {"total_token_usage": {"input_tokens": 1000, "cached_input_tokens": 400, "output_tokens": 50}}}}])
    agent("a3", "antigravity", "Check alpha", iso_at(11, 30), 'plugin:{"version":1,"data":{"sessionId":"agy-session-1"}}')
    jsonl(root / "brain" / "agy-session-1" / ".system_generated" / "logs" / "transcript_full.jsonl", [
        {"step_index": 0, "source": "USER_EXPLICIT", "type": "USER_INPUT", "content": "go"},
        {"step_index": 1, "source": "MODEL", "input_tokens": 10, "cache_read_tokens": 5, "output_tokens": 3},
        {"step_index": 2, "source": "MODEL", "input_tokens": 10, "cache_read_tokens": 5, "output_tokens": 3}])
    agent("a4", "claude", "Dispatch", iso_at(14, 5), "claude-session-2")
    jsonl(root / "claude" / "p" / "claude-session-2.jsonl", [
        fo_row("user", iso_at(14, 5), "please work on gamma"),
        fo_row("assistant", iso_at(14, 6)) | {"message": {"role": "assistant", "id": "g1", "content": [], "usage": usage(7, 3, 0, 0)}}])
    agent("a5", "claude", "Build alpha too early", iso_at(9), "claude-session-3")
    jsonl(root / "claude" / "p" / "claude-session-3.jsonl", [fo_row("assistant", iso_at(9, 1)) | {"message": {"role": "assistant", "id": "e1", "content": [], "usage": usage(1000, 1000, 0, 0)}}])
    agent("a6", "claude", "Build alpha elsewhere", iso_at(10, 30), "claude-session-4", cwd="/elsewhere/other")
    jsonl(root / "claude" / "p" / "claude-session-4.jsonl", [fo_row("assistant", iso_at(10, 31)) | {"message": {"role": "assistant", "id": "e2", "content": [], "usage": usage(900, 900, 0, 0)}}])

    cwd = str(repo)
    captain = lambda at, text="ok": fo_row("user", at, text, cwd=cwd)
    machine = lambda at, text, **x: fo_row("user", at, text, cwd=cwd, **x)
    turn = lambda at, blocks, u: fo_row("assistant", at, blocks=blocks, usage=usage(*u), cwd=cwd)
    jsonl(root / "claude" / "-metricsrepo" / "fo-1.jsonl", [
        captain(iso_at(8), "start"),
        turn(iso_at(8, 1), [say("nothing named here")], (1, 1, 0, 0)),
        captain(iso_at(10, 34), "continue"),
        turn(iso_at(10, 35), [say("alpha waits.\n等待: 你，見卡片 Q4")], (8, 2, 0, 0)),
        machine(iso_at(10, 41), "From the first officer: hello"),
        captain(iso_at(10, 45)),
        turn(iso_at(10, 50), [say("alpha"), asks("decision", context="alpha")], (100, 20, 500, 5)),
        machine(iso_at(11), "<task-notification>done</task-notification>", origin={"kind": "task-notification"}),
        machine(iso_at(11, 5), "ok, going ahead", origin={"kind": "peer"}),
        captain(iso_at(11, 20)),
        turn(iso_at(11, 30), [say("alpha and beta both\n等待: None from Kent")], (10, 10, 0, 0)),
        captain(iso_at(11, 35)),
        turn(iso_at(11, 40), [say("a status\n等待: 你，見卡片 Q9")], (3, 3, 0, 0)),
        machine(iso_at(11, 41), "<task-notification>another</task-notification>", origin={"kind": "task-notification"}),
        turn(iso_at(11, 42), [say("alpha\n等待: 你"), {"type": "tool_use", "name": "mcp__paseo__progress_question_ask", "input": {"title": "alpha"}}], (1, 1, 0, 0)),
        captain(iso_at(11, 50))])
    jsonl(root / "claude" / "-metricsrepo" / "worker-1.jsonl", [
        captain(iso_at(10, 10), "do alpha"),
        turn(iso_at(10, 11), [say("alpha"), asks("decision")], (5000, 5000, 0, 0))])
    jsonl(root / "claude" / "-other" / "fo-2.jsonl", [captain(iso_at(10, d)) | {"cwd": "/elsewhere/other"} for d in (1, 2, 3)] +
          [turn(iso_at(10, 6), [say("alpha"), asks("decision")], (4000, 4000, 0, 0)) | {"cwd": "/elsewhere/other"}])
    env = {"WATCHER_PASEO_RECORDS": str(root / "agents"), "WATCHER_CLAUDE_PROJECTS": str(root / "claude"),
           "WATCHER_CODEX_SESSIONS": str(root / "codex"), "WATCHER_CODEX_ARCHIVED": str(root / "archived"),
           "WATCHER_ANTIGRAVITY_BRAIN": str(root / "brain"), "WATCHER_METRICS_PROGRESS_LOGS": str(root / "progress" / "*" / "progress.jsonl"),
           "WATCHER_GH": str(root / "no-such-gh"), "WATCHER_METRICS_SINCE": "2026-12-07T00:00:00+00:00",
           "WATCHER_METRICS_REPO_EPOCH": ""}
    return repo, state, env


USER_SITE_BASE = site.getuserbase()  # a scratch HOME hides the user site, where PyYAML may live
REAL_PROGRESS_STORE = Path(pwd.getpwuid(os.getuid()).pw_dir) / ".local" / "state" / "paseo-progress"
_real_stores_before = {}


def authorless_lines(store):
    """How many events in each store folder carry neither a `by` nor a `ws`: what a fixture writes, and no real caller."""
    counts = {}
    for folder in store.iterdir() if store.exists() else []:
        count = 0
        file = folder / "progress.jsonl"
        for line in file.read_text().splitlines() if file.exists() else []:
            try:
                event = json.loads(line)
            except ValueError:
                continue
            count += isinstance(event, dict) and "by" not in event and "ws" not in event
        counts[folder.name] = count
    return counts


def setUpModule():
    _real_stores_before.clear()
    _real_stores_before.update(authorless_lines(REAL_PROGRESS_STORE))


def tearDownModule():
    """The suite must leave the real progress store alone: no new line without an author, in a new folder or an
    old one. What another program writes meanwhile carries a `by` or a `ws`."""
    now = authorless_lines(REAL_PROGRESS_STORE)
    leaked = sorted(name for name, count in now.items() if count > _real_stores_before.get(name, 0))
    if leaked:
        raise AssertionError("the suite wrote into the real progress store: %s" % ", ".join(leaked))


class PackageTest(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory(prefix="watcher-install-")
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.prefix = self.root / "new program"
        self.instance = self.root / "private data"
        self.intake = self.root / "spacedock state" / "_seat" / "intake"
        self.note_dir = self.intake.parent / "continuity"
        self.log = self.instance / "state" / "service-notices.jsonl"
        self.legacy_send = self.root / "unexpected-paseo-send"
        self.addCleanup(lambda: self.assertFalse(self.legacy_send.exists(), "Paseo send was called"))
        self.guide = self.note_dir / "role.md"
        self.guide.parent.mkdir(parents=True)
        self.guide.write_text("Keep the current authority and actor.\n")
        self.duty = actor("duty-holder")
        parent = {"server_id": self.duty["server_id"], "agent_id": "chief-holder"}
        self.chief = actor("chief-holder")
        self.target = actor("packet-holder", parent)
        self.successor = actor("packet-successor", parent)
        self.directory = {"schema_version": 1, "duty_holder": self.duty, "grant": "duty-grant",
                          "roles": {"chief": role(self.chief, "chief-grant"),
                                    "on-duty": role(self.duty, "duty-grant"),
                                    "packet:fixture": role(self.target, "packet-grant", self.successor)},
                          "questions": {}}
        self.write(self.intake / "intake.json", self.directory)
        self.bin = self.root / "bin"
        self.bin.mkdir()
        fake = self.bin / "paseo"
        fake.write_text(f"#!{sys.executable}\n" + """\
import json, os, pathlib, sys
args = sys.argv[1:]
if args[0] == 'inspect' and args[1] in ('chief-holder', 'duty-holder', 'packet-holder', 'packet-successor'):
    observation = pathlib.Path(os.environ['FIXTURE_AGENT_OBSERVATION'])
    agent = {'Id': args[1], 'Name': args[1], 'Status': 'running',
             'UpdatedAt': '2026-01-01T00:00:00+00:00', 'Archived': False}
    if args[1] == 'packet-holder' and observation.exists():
        agent.update(json.loads(observation.read_text()))
        if agent.get('timeout'):
            print('timeout after 45s', file=sys.stderr)
            sys.exit(124)
    print(json.dumps(agent))
elif args[0] == 'ls':
    if os.environ.get('FIXTURE_LS_FAIL'):
        sys.exit('daemon unreachable')
    rows = json.loads(pathlib.Path(os.environ['FIXTURE_AGENTS']).read_text())
    print(json.dumps([row for row in rows if '--background' in args or not row.get('background')]))
elif args[0] == 'send':
    pathlib.Path(os.environ['FIXTURE_LEGACY_SEND']).touch()
    sys.exit('watcher attempted a user-attributed send')
else:
    sys.exit('AGENT_NOT_FOUND')
""")
        fake.chmod(0o700)
        spacedock = self.bin / "spacedock"
        spacedock.write_text(f"#!{sys.executable}\n" + """\
import json, os, sys
args = sys.argv[1:]
config = json.load(open(os.environ['FIXTURE_SPACEDOCK'])).get(os.path.realpath(os.getcwd()), {})
if config.get('fail'):
    sys.exit('spacedock failed')
if '--boot' in args:
    print(json.dumps({'command': 'boot', 'definition_dir': config['definition_dir'], 'entity_dir': config['definition_dir']}))
elif '--resolve' in args:
    print(json.dumps({'command': 'resolve', 'path': config['paths'][args[args.index('--resolve') + 1]]}))
elif '--next' in args:
    print(json.dumps({'command': 'next', 'dispatchable': config.get('dispatchable', [])}))
else:
    council = args[args.index('--workflow-dir') + 1].endswith('/council') if '--workflow-dir' in args else False
    print(json.dumps({'command': 'status', 'entities': config['council'] if council and 'council' in config else config['entities']}))
""")
        spacedock.chmod(0o700)
        self.env = {key: value for key, value in os.environ.items()
                    if not key.startswith("WATCHER_") and key not in ("PASEO_AGENT_ID", "PASEO_WORKSPACE_ID")}
        # No test may reach the real home: the home is a scratch one and the progress command is one that does not
        # exist until a test installs a stand-in; the guard below checks both at the end of every test.
        (self.root / "scratch-home").mkdir()
        self.env.update(HOME=str(self.root / "scratch-home"), XDG_STATE_HOME=str(self.root / "scratch-home" / "state"),
                        PYTHONUSERBASE=USER_SITE_BASE, PASEO_HOME=str(self.root / "paseo-home"), WATCHER_PROGRESS=str(self.root / "no-such-progress-command"))
        self.addCleanup(lambda: self.assertTrue(
            all(Path(self.env[k]).resolve().is_relative_to(self.root.resolve()) for k in ("HOME", "WATCHER_PROGRESS")),
            "a test pointed HOME or the progress command outside its scratch folder"))
        self.env.update(
            PATH=str(self.bin) + os.pathsep + self.env["PATH"],
            FIXTURE_LEGACY_SEND=str(self.legacy_send), FIXTURE_AGENTS=str(self.root / "agents.json"),
            FIXTURE_SPACEDOCK=str(self.root / "spacedock.json"), FIXTURE_AGENT_OBSERVATION=str(self.root / "observation.json"),
            WATCHER_SPACEDOCK_INTAKE_DIR=str(self.intake),
            WATCHER_PASEO_RECORDS=str(self.root / "agents"),
            WATCHER_CLAUDE_PROJECTS=str(self.root / "claude"),
            WATCHER_CODEX_SESSIONS=str(self.root / "codex"),
            PASEO_AGENT_ID=self.duty["agent_id"],
        )

    def write(self, path, data):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, indent=2))
        if path.name == "projects.json" and self.env.get("FIXTURE_PROGRESS") and self.seed_runs:
            for project in data:
                if project.get("progress_workspace"):
                    self.seed_store(project["root"], project["progress_workspace"])

    seed_runs = True

    def command(self, *args, code=0):
        result = subprocess.run([str(arg) for arg in args], cwd=self.root, env=self.env,
                                capture_output=True, text=True, timeout=10)
        self.assertEqual(result.returncode, code, result.stdout + result.stderr)
        return result

    def install(self, source=PACKAGE):
        return self.command(sys.executable, "-B", source / "install.py",
                            "--program-dir", self.prefix, "--instance-dir", self.instance).stdout.strip()

    def cli(self, *args, code=0):
        return self.command(self.prefix / "watcher", *args, code=code).stdout

    def notices(self):
        return [json.loads(line) for line in self.log.read_text().splitlines()] if self.log.exists() else []

    def test_captain_channel_journal_and_explicit_ack(self):
        self.install()
        report = {"new": [{"id": "q-first-hand", "answered_at": {"utc": stamp(30)}}],
                  "open": 0, "open_questions": []}
        check = self.bin / "captain-channel"
        check.write_text(f"#!{sys.executable}\nprint({json.dumps(report)!r})\n")
        check.chmod(0o700)
        self.write(self.instance / "seat.json", {"agent_id": "chief-holder", "host": "local",
                                               "channel_cmd": str(check)})
        self.cli("tick")
        self.cli("tick")
        event, = self.notices()
        self.assertEqual((event["source"], event["kind"], event["recipient"], event["recipient_host"]),
                         ("watcher", "captain-channel-queued", "chief-holder", "local"))
        self.assertIn("q-first-hand", event["message"])
        self.assertEqual(event["status"], "logged")
        self.assertTrue(event["queued_at"])
        self.assertIsNone(event["notified_at"])
        self.assertEqual(self.log.stat().st_mode & 0o777, 0o600)
        self.assertEqual(json.loads(self.cli("journal")), event)
        self.assertEqual(self.cli("journal", "--recipient", "duty-holder"), "")
        self.cli("journal", "--ack", "0" * 32, code=1)
        receipt = json.loads(self.cli("journal", "--ack", event["id"]))
        self.assertTrue(receipt["acknowledged_at"])
        self.assertIsNone(receipt["notified_at"])
        self.assertEqual(self.cli("journal"), "")
        self.assertEqual(json.loads(self.cli("journal", "--all")), receipt)
        self.assertEqual(json.loads(self.cli("journal", "--ack", event["id"])), receipt)
        self.assertEqual(len(self.notices()), 2)

    @contextmanager
    def installed_runtime(self):
        if not self.prefix.exists():
            self.install()
        program = self.prefix / "current" / "watcher"
        env = {**self.env, "WATCHER_CONFIG_DIR": str(self.instance)}
        with patch.dict(os.environ, env, clear=True), patch.object(sys, "path", [str(program.parent), *sys.path]):
            yield runpy.run_path(str(program))["main"].__globals__

    def test_note_request_retry_recovers_the_journal_event(self):
        watch = {"target": "packet-holder", "host": "local", "alert_to": "seat"}
        with self.installed_runtime() as handlers:
            request = handlers["codex_note_request"]
            attempted = []

            def interrupt_before_append(stream, row):
                attempted.append(row["id"])
                raise OSError("interrupted before append")

            def interrupt_before_receipt(*args):
                raise InterruptedError("interrupted before receipt")

            with patch.dict(handlers, append_notice=interrupt_before_append):
                request(watch, "session-fixture", None, 90, None, False)
            self.assertEqual(self.notices(), [])

            with patch.dict(handlers, atomic_write=interrupt_before_receipt):
                with self.assertRaises(InterruptedError):
                    request(watch, "session-fixture", None, 90, None, False)
            event, = self.notices()
            self.cli("journal", "--ack", event["id"])
            request(watch, "session-fixture", None, 90, None, False)
            request(watch, "session-fixture", None, 90, None, False)
            self.assertEqual(self.cli("journal"), "")
            self.assertEqual(attempted, [event["id"]], "the retry uses the original ID even before the first append")
            self.assertEqual(len(self.notices()), 2, "one notice and its acknowledgement")
            folder = self.instance / "state" / "continuity" / "note-requests" / "session-fixture"
            record, = folder.glob("*.json")
            self.assertEqual(json.loads(record.read_text())["journal_id"], event["id"])

    def test_note_request_keeps_prior_receipts_and_distinct_routes_and_windows(self):
        watch = {"target": "packet-holder", "host": "local", "alert_to": "seat"}
        sid = "session-fixture"
        folder = self.instance / "state" / "continuity" / "note-requests" / sid
        numbered = {"journal_id": "0" * 32, "recipient": "packet-holder", "send_result": "queued"}
        legacy = {"recipient": "packet-holder", "send_result": "ok"}
        with self.installed_runtime() as handlers:
            request = handlers["codex_note_request"]
            self.write(folder / "1-first.json", numbered)
            self.write(folder / "earlier.json", legacy)
            request(watch, sid, {"window_number": 1, "window_id": "first"}, 90, None, True)
            request(watch, sid, {"window_number": 0, "window_id": "earlier"}, 90, None, True)
            self.assertEqual(self.notices(), [])
            successor = {**watch, "target": "packet-successor"}
            first = {"window_number": 1, "window_id": "first"}
            request(successor, sid, first, 90, None, True)
            request({**successor, "host": "fixture-remote"}, sid, first, 90, None, True)
            later = {**first, "window_number": 2}
            request(successor, sid, later, 90, None, False)
            request(watch, sid, later, 90, None, False)
            request(successor, "different-session", first, 90, None, False)

        events = self.notices()
        self.assertEqual([event["recipient_host"] for event in events], ["local", "fixture-remote", "local", "local", "local"])
        self.assertEqual(len({event["id"] for event in events}), 5)
        self.assertEqual(json.loads((folder / "1-first.json").read_text()), numbered)
        self.assertEqual(json.loads((folder / "earlier.json").read_text()), legacy)

    def installer(self, *args, code=0):
        return self.command(sys.executable, "-B", PACKAGE / "install.py", "--program-dir", self.prefix, *args, code=code)

    PLUGIN = "delegated-engineering@de-next"

    def plugin(self, home, side="claude", version="0.44.0", listed=True):
        """A copy of this package's watcher as the plugin installed on one side of a home folder; returns the program."""
        root = home / (".claude/plugins/cache/any-name/delegated-engineering" if side == "claude"
                       else ".codex/plugins/cache/delegated-engineering/delegated-engineering") / version
        shutil.copytree(PACKAGE, root / "watcher", ignore=shutil.ignore_patterns("__pycache__"))
        if side == "claude" and listed:
            self.write(home / ".claude/plugins/installed_plugins.json",
                       {"version": 2, "plugins": {self.PLUGIN: [{"scope": "user", "installPath": str(root), "version": version}]}})
        return root / "watcher" / "watcher"

    def fixed(self, installed=True):
        """A throwaway home folder for the test, with the plugin installed on the Claude side, and the two fixed folders under it."""
        home = (self.root / "home").resolve()
        home.mkdir(exist_ok=True)
        self.env["HOME"] = str(home)
        if installed and not (home / ".claude").exists():
            self.plugin(home)
        return home, home / ".config/delegated-engineering/watcher", home / ".local/state/delegated-engineering/watcher"

    def test_an_install_told_no_instance_directory_uses_the_two_fixed_folders(self):
        home, settings, state = self.fixed()
        for inside, said in ((state.parent, "program and state directories must be separate"),
                             (settings / "program", "program and instance directories must be separate")):
            with self.subTest(program=inside):
                self.assertIn(said, self.command(sys.executable, "-B", PACKAGE / "install.py", "--program-dir", inside, code=1).stderr)
        self.assertEqual([path.name for path in home.iterdir()], [".claude"], "a refused install makes nothing under the home folder")
        self.installer()
        for folder in (settings, state):
            self.assertEqual(folder.stat().st_mode & 0o777, 0o700, folder)
        record, launcher = self.prefix / ".watcher-install", self.prefix / "watcher"
        self.assertEqual(record.read_text(), f"{settings}\n{state}\n")
        self.cli("tick")
        self.assertTrue((state / "heartbeat.json").is_file())
        self.assertFalse((settings / "state").exists())
        self.installer()
        self.env["WATCHER_STATE"] = str(self.root / "override")
        self.cli("tick")
        self.assertTrue((self.root / "override" / "heartbeat.json").is_file(), "a state variable the caller sets still comes first")
        del self.env["WATCHER_STATE"]
        self.assertIn("bound to another instance directory", self.installer("--instance-dir", settings, code=1).stderr)
        self.assertIn("bound to another instance directory", self.installer("--instance-dir", self.root / "other", code=1).stderr)
        self.assertNotEqual(self.command(sys.executable, "-B", PACKAGE / "install.py", "--program-dir", self.prefix,
                                         "--state-dir", self.root / "elsewhere", code=2).stderr, "", "no state directory can be named")

    def test_an_update_of_the_fixed_kind_takes_only_its_own_record_and_makes_no_folder(self):
        home, settings, state = self.fixed()
        self.installer()
        self.cli("tick")
        record, launcher = self.prefix / ".watcher-install", (self.prefix / "watcher").read_text()
        good, heartbeat = record.read_text(), (state / "heartbeat.json").read_bytes()
        (self.root / "relative state").mkdir(mode=0o700)
        for name, text in (("a space after the state folder", good.rstrip("\n") + " \n"),
                           ("a state folder that is not absolute", f"{settings}\nrelative state\n"),
                           ("an empty second line", f"{settings}\n\n"),
                           ("the record of an installation told an instance directory", f"{settings}\n"),
                           ("three lines", good + "more\n")):
            with self.subTest(name):
                record.write_text(text)
                self.assertIn("was not made with this home's two fixed folders", self.installer(code=1).stderr)
        record.write_text(good)
        aside = state.with_name("set aside")
        for name, replace in (("the state folder is gone", lambda: None),
                              ("the state folder is a link to the program folder", lambda: state.symlink_to(self.prefix)),
                              ("the state folder is a link to another folder", lambda: state.symlink_to(aside)),
                              ("the state folder is a file", lambda: state.write_text(""))):
            with self.subTest(name):
                state.rename(aside)
                replace()
                refused = self.installer(code=1).stderr
                if name == "the state folder is gone":
                    self.assertIn("is missing; an install makes no other", refused)
                self.assertEqual((aside / "heartbeat.json").read_bytes(), heartbeat)
                if state.is_symlink() or state.is_file():
                    state.unlink()
                self.assertFalse(state.exists(), "an update makes no folder in place of one that is gone")
                aside.rename(state)
        other = (self.root / "another home").resolve()
        other.mkdir()
        self.plugin(other)
        self.env["HOME"] = str(other)
        self.assertIn("was not made with this home's two fixed folders", self.installer(code=1).stderr)
        self.assertEqual([path.name for path in other.iterdir()], [".claude"], "nothing is made under a home the installation was not made with")
        self.env["HOME"] = str(home)
        self.assertEqual(sorted(path.name for path in state.parent.iterdir()), ["watcher"], "no other state folder was made")
        self.assertEqual((self.prefix / "watcher").read_text(), launcher, "the launcher names the state it always did")
        self.installer()
        self.assertIn("watcher last ran", self.cli("list"))

    def test_a_fixed_folder_that_is_open_to_others_or_that_its_owner_cannot_use_is_refused(self):
        home, settings, state = self.fixed()
        state.mkdir(parents=True)
        self.addCleanup(state.chmod, 0o700)
        for mode in (0o755, 0o500, 0o600):
            with self.subTest(oct(mode)):
                state.chmod(mode)
                self.assertIn("(mode 0700)", self.installer(code=1).stderr)
                self.assertFalse((self.prefix / "watcher").exists(), "no launcher for a watcher that could not run")
        state.chmod(0o700)
        self.installer()
        self.cli("tick")
        state.chmod(0o755)
        self.assertIn("(mode 0700)", self.installer(code=1).stderr)

    def test_an_installation_told_an_instance_directory_is_as_it_always_was(self):
        home, settings, state = self.fixed()
        self.install()
        record, launcher = self.prefix / ".watcher-install", self.prefix / "watcher"
        self.assertEqual(record.read_text(), str(self.instance.resolve()) + "\n", "the record an earlier installer wrote and reads")
        self.assertNotIn("WATCHER_INSTALL_STATE", launcher.read_text())
        self.assertIn("name its --instance-dir", self.installer(code=1).stderr)
        self.install()
        self.cli("tick")
        self.assertTrue((self.instance / "state" / "heartbeat.json").is_file())
        self.assertEqual([path.name for path in home.iterdir()], [".claude"], "nothing was made in the home folder")

    def test_the_fixed_kind_runs_the_installed_plugins_watcher_and_follows_its_updates(self):
        home, settings, state = self.fixed()
        first = home / ".claude/plugins/cache/any-name/delegated-engineering/0.44.0/watcher/watcher"
        self.installer()
        self.assertEqual(sorted(path.name for path in (self.prefix / "current").iterdir()), ["launch.py"], "no copy of the watcher is kept")
        ran = lambda: json.loads((state / "heartbeat.json").read_text())["program"]
        self.cli("tick")
        self.assertEqual(ran(), str(first))
        self.assertIn(f"  by {first}", self.cli("list"), "the list says which program ran the last pass")
        newer = self.plugin(home, version="0.45.0")
        self.assertTrue(first.is_file(), "the older version's folder is still there")
        self.cli("tick")
        self.assertEqual(ran(), str(newer), "the plugin was updated and nothing else was done")
        elsewhere = self.root / "a session's own configuration"
        self.write(elsewhere / "plugins/installed_plugins.json",
                   {"version": 2, "plugins": {self.PLUGIN: [{"scope": "user", "installPath": str(first.parent.parent), "version": "0.44.0"}]}})
        self.env["CLAUDE_CONFIG_DIR"] = str(elsewhere)
        self.cli("tick")
        self.assertEqual(ran(), str(newer), "a session's configuration variable does not change which copy is found")
        time.sleep(1.1)  # the skip is told from the last pass by a time kept to the second
        (state / "tick.lock").mkdir()
        self.assertIn("SKIP another tick holds tick.lock", self.cli("tick"), "one pass at a time, whoever starts it")
        (state / "tick.lock").rmdir()
        skipped = self.cli("list")
        self.assertIn("ticks skipped since (lock held)", skipped)
        self.assertIn(f"  by {newer}", skipped, "the line for a skipped pass names the program too")
        (home / ".claude/plugins/installed_plugins.json").write_text("not a list of plugins")
        self.plugin(home, side="codex")
        stopped = self.command(self.prefix / "watcher", "list", code=1).stderr
        self.assertIn("Claude's list of installed plugins cannot be read", stopped, "Codex's copy is not run in its place")
        self.assertIn("Claude's list of installed plugins cannot be read", self.installer(code=1).stderr)
        (home / ".claude/plugins/installed_plugins.json").unlink()
        self.assertIn("lists no user install", self.command(self.prefix / "watcher", "list", code=1).stderr,
                      "a copy in Codex's folder, whether Codex installed it or someone put it back, is not run")

    def test_the_fixed_launcher_runs_with_only_either_channel_installed(self):
        home, _, _ = self.fixed()
        self.installer()
        listing = home / ".claude/plugins/installed_plugins.json"
        data = json.loads(listing.read_text())
        entry = data["plugins"][self.PLUGIN]
        for plugin in (self.PLUGIN, "delegated-engineering@de-edge"):
            with self.subTest(plugin=plugin):
                data["plugins"] = {plugin: entry}
                listing.write_text(json.dumps(data))
                self.command(self.prefix / "watcher", "--help", code=0)

    def test_a_copy_older_than_the_fixed_folders_still_keeps_its_state_in_them(self):
        home, settings, state = self.fixed()
        program = home / ".claude/plugins/cache/any-name/delegated-engineering/0.44.0/watcher/watcher"
        text = program.read_text()
        known = 'INSTALL_STATE = os.environ.get("WATCHER_INSTALL_STATE")'
        self.assertEqual(text.count(known), 1)
        program.write_text(text.replace(known, "INSTALL_STATE = None"))
        self.installer()
        self.cli("tick")
        self.assertTrue((state / "heartbeat.json").is_file())
        self.assertFalse((settings / "state").exists(), "a fresh heartbeat beside the settings would be a watcher with no watches")

    def test_claudes_list_gives_the_watcher_or_a_reason_and_a_copy_in_codex_is_never_run(self):
        sys.path.insert(0, str(PACKAGE))
        import launch
        listed = lambda *entries: {"version": 2, "plugins": {self.PLUGIN: list(entries)}}
        user = lambda path: {"scope": "user", "installPath": str(path)}

        def home(name, claude=None, codex=None, config=None):
            """claude: None, or what its list holds given the installed copy's folder; codex: None, or how many versions its cache holds."""
            folder = self.root / name
            folder.mkdir()
            if claude is not None:
                copy = self.plugin(folder, listed=False).parent.parent
                found = claude(copy)
                (folder / ".claude/plugins/installed_plugins.json").write_text(found if isinstance(found, str) else json.dumps(found))
            if codex is not None:
                (folder / ".codex/plugins/cache/delegated-engineering/delegated-engineering").mkdir(parents=True)
                for number in range(codex):
                    self.plugin(folder, side="codex", version=f"0.4{number}.0")
            if config is not None:
                (folder / ".codex").mkdir(exist_ok=True)
                (folder / ".codex/config.toml").write_text(config)
            return folder

        good = lambda copy: listed(user(copy))
        entry = lambda **fields: (lambda copy: listed({"installPath": str(copy), **fields}))
        cases = (("only Claude", dict(claude=good), "claude"),
                 ("both", dict(claude=good, codex=1), "claude"),
                 ("only Codex", dict(codex=1), "lists no user install"),
                 ("Claude has only a project install", dict(claude=entry(scope="project"), codex=1), "lists no user install"),
                 ("Claude lists other plugins", dict(claude=lambda copy: {"version": 2, "plugins": {}}, codex=1), "lists no user install"),
                 ("Claude lists only the old id", dict(claude=lambda copy: {"version": 2, "plugins": {"delegated-engineering@delegated-engineering": [user(copy)]}}, codex=1), "lists no user install"),
                 ("Claude lists no install of this one", dict(claude=lambda copy: listed(), codex=1), "lists no user install"),
                 ("neither", dict(), "lists no user install"),
                 ("Claude's list is not JSON", dict(claude=lambda copy: "{", codex=1), "cannot be read"),
                 ("Claude's list is not an object", dict(claude=lambda copy: [], codex=1), "cannot be read"),
                 ("Claude's plugins is not an object", dict(claude=lambda copy: {"plugins": []}, codex=1), "cannot be read"),
                 ("Claude's entries for it are an object", dict(claude=lambda copy: {"plugins": {self.PLUGIN: {}}}, codex=1), "cannot be read"),
                 ("Claude's entries for it are text", dict(claude=lambda copy: {"plugins": {self.PLUGIN: ""}}, codex=1), "cannot be read"),
                 ("Claude lists an entry that is no object", dict(claude=lambda copy: listed("user"), codex=1), "cannot be read"),
                 ("Claude lists an entry with no scope", dict(claude=entry(), codex=1), "cannot be read"),
                 ("Claude lists an entry with an empty scope", dict(claude=entry(scope=None), codex=1), "cannot be read"),
                 ("Claude lists an entry with a scope it never had", dict(claude=entry(scope="everyone"), codex=1), "cannot be read"),
                 ("Claude lists two user installs", dict(claude=lambda copy: listed(user(copy), user(copy)), codex=1), "2 user installs"),
                 ("Claude lists a folder with no watcher", dict(claude=lambda copy: listed(user(copy / "gone")), codex=1), "there is no watcher at"),
                 ("Claude lists a path that is not absolute", dict(claude=lambda copy: listed(user("relative-plugin")), codex=1), "no absolute path"),
                 ("Claude lists a path that is no text", dict(claude=lambda copy: listed({"scope": "user", "installPath": 7}), codex=1), "no absolute path"))
        for name, sides, expected in cases:
            with self.subTest(name):
                folder = home(name, **sides)
                if expected == "claude":
                    self.assertIn("/.claude/", str(launch.installed(folder)))
                else:
                    with self.assertRaises(launch.Unusable) as refused:
                        launch.installed(folder)
                    self.assertIn(expected, str(refused.exception))
        dangling = home("Claude's list is a link to nothing", codex=1)
        (dangling / ".claude/plugins").mkdir(parents=True)
        (dangling / ".claude/plugins/installed_plugins.json").symlink_to(dangling / "nowhere")
        with self.assertRaises(launch.Unusable):
            launch.installed(dangling)
        relative = home("a relative path beside the caller", claude=lambda copy: listed(user("here")))
        (relative / "here/watcher").mkdir(parents=True)
        (relative / "here/watcher/watcher").write_text("")
        with patch("os.getcwd", return_value=str(relative)), self.assertRaises(launch.Unusable):
            launch.installed(relative)

    def test_the_installer_makes_nothing_when_no_installed_plugin_is_found(self):
        home, settings, state = self.fixed(installed=False)
        self.assertIn("Claude lists no user install", self.installer(code=1).stderr)
        self.plugin(home, side="codex")
        self.assertIn("Claude lists no user install", self.installer(code=1).stderr, "nor for a copy in Codex's folder")
        self.assertEqual([path.name for path in home.iterdir()], [".codex"], "the installer made nothing")
        self.assertFalse((self.prefix / "watcher").exists())

    def git(self, cwd, *args, when=None):
        env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t",
               "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
        if when:
            env.update(GIT_AUTHOR_DATE=when.isoformat(), GIT_COMMITTER_DATE=when.isoformat())
        subprocess.run(["git", "-C", str(cwd), *args], check=True, capture_output=True, env=env)

    def scratch_project(self, name, cards, age, folder=(), gate_comment=False, bare=(), gate="review"):
        """A scratch repository with a workflow, and one card per (slug, stage) committed `age` minutes ago;
        each card has its own task worktree. The fake Spacedock answers as the real one does: a gate card
        carries `gate-readiness`, a finished card `completed`, an initial card is dispatchable with
        next != current, and `folder` slugs live in `<slug>/index.md`, `bare` slugs have no worktree yet."""
        root = (self.root / name).resolve()
        flow = root / "docs" / "dev"
        flow.mkdir(parents=True)
        flow.joinpath("README.md").write_text(
            "---\nentity-type: task\nstate: $inline\nstages:\n  defaults:\n    concurrency: 2\n  states:\n"
            "    - name: intake\n      initial: true\n    - name: scope\n      initial: true\n      gate: true\n    - name: build\n"
            "      worktree: true\n    - name: %s\n      gate: true%s\n    - name: verify\n"
            "    - name: done\n      terminal: true\n---\n\n# Scratch\n" % (gate, " # mandatory" if gate_comment else ""))
        listed, paths, dispatchable = [], {}, []
        for slug, stage in cards:
            path = flow / slug / "index.md" if slug in folder else flow / (slug + ".md")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("---\nstatus: %s\n---\n" % stage + ("" if slug in bare else "worktree: .worktrees/%s\n" % slug))
            paths[slug] = str(path)
            entry = {"slug": slug, "id": slug, "status": stage, "worktree": "" if slug in bare else ".worktrees/" + slug,
                     "gate-readiness": "validating" if stage in ("scope", gate) else "",
                     "completed": "2026-01-01T00:00:00Z" if stage == "done" and slug != "unmarked" else ""}
            listed.append(entry)
            if stage == "scope":
                entry["gate-readiness"] = ""
                dispatchable.append({"slug": slug, "current": "scope", "next": "build", "worktree": "no"})
            elif slug in bare:
                dispatchable.append({"slug": slug, "current": stage, "next": stage, "worktree": "no"})
        self.git(root, "init", "-q", "-b", "main")
        self.git(root, "add", "-A")
        self.git(root, "commit", "-qm", "cards", when=datetime.now(timezone.utc) - timedelta(minutes=age))
        for slug, _ in cards:
            if slug not in bare:
                self.git(root, "worktree", "add", "-q", "-b", slug, str(root / ".worktrees" / slug))
        config = json.loads((self.root / "spacedock.json").read_text()) if (self.root / "spacedock.json").exists() else {}
        config[str(root)] = {"definition_dir": str(flow), "entities": listed, "paths": paths,
                             "dispatchable": dispatchable}
        self.write(self.root / "spacedock.json", config)
        return root

    def set_agents(self, *agents):
        self.write(self.root / "agents.json", [{"id": i, "status": status, "cwd": str(cwd), "archivedAt": None,
                                               "labels": rest[0] if rest else {}, "background": len(rest) > 1 and rest[1]}
                                              for i, status, cwd, *rest in agents])

    def stopped(self):
        return [row for row in self.notices() if row.get("kind") == "stopped-work"]

    def test_stopped_work_wakes_each_target_once_backs_off_and_resets_on_a_commit(self):
        self.install()
        sender, worker, chief = "watcher-service-fixture", "worker-agent", "chief-agent"
        root = self.scratch_project("project", [("stuck", "build")], age=31)
        tree = root / ".worktrees" / "stuck"
        self.set_agents((worker, "idle", tree), (chief, "idle", root), ("other-agent", "idle", self.root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief, "notify_host": "local"}])
        calls, timeline = [], {}

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return timeline
            self.assertEqual(args[:3], ("--no-wait", "--behavior", "queue"))
            calls.append((recipient, args[4]))
            return {"agentId": recipient, "status": "queued", "activeTurnBehavior": "queue"}

        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            start = datetime.now(timezone.utc)
            step, deliver = runtime["stopped_work_step"], runtime["sender_pass"]
            policy = self.instance / "service-sender.json"
            self.write(policy, {"agent_id": sender})
            policy.chmod(0o600)

            def deliver_all():
                for event_id in list(deliver(SimpleNamespace(), sender)):
                    runtime["wake_notice"](SimpleNamespace(), sender, event_id)

            step(start)
            first = self.stopped()
            self.assertEqual(sorted(row["recipient"] for row in first), [chief, worker])
            self.assertTrue(all("stuck" in row["message"] and "build" in row["message"] for row in first))
            deliver_all()
            self.assertEqual(sorted(recipient for recipient, _ in calls), [chief, worker])
            for recipient, prompt in calls:
                timeline.update(agentId=recipient, items=[{
                    "type": "tool_call", "name": "agent_message", "callId": "paseo-agent-message:m-" + recipient,
                    "agentMessage": {"sender": {"id": sender}, "text": prompt}}])
                deliver_all()
            deliver_all()
            self.assertEqual(len(calls), 2)
            events = {row["id"]: row for row in map(json.loads, self.cli("journal", "--all").splitlines())}
            self.assertTrue(all(row["notified_at"] for row in events.values()))
            step(start)
            step(start + timedelta(minutes=29))
            self.assertEqual(len(self.stopped()), 2)
            step(start + timedelta(minutes=61))
            self.assertEqual(len(self.stopped()), 4)
            step(start + timedelta(minutes=70))
            self.assertEqual(len(self.stopped()), 4)
            self.git(tree, "commit", "-q", "--allow-empty", "-m", "work")
            step(start + timedelta(minutes=5))
            self.assertEqual(len(self.stopped()), 4)
            step(start + timedelta(minutes=40))
            self.assertEqual(len(self.stopped()), 6)

    def test_stopped_work_skips_cards_that_are_not_working_and_agents_that_are_running(self):
        self.install()
        sender, worker, chief = "watcher-service-fixture", "worker-agent", "chief-agent"
        root = self.scratch_project("project", [("a-scope", "scope"), ("b-gate", "review"), ("c-done", "done"),
                                                ("d-build", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((worker, "running", root / ".worktrees" / "d-build"), (chief, "idle", root),
                        ("scope-worker", "idle", root / ".worktrees" / "a-scope"))
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        rows = self.stopped()
        self.assertEqual([row["recipient"] for row in rows], [chief])
        self.assertIn("d-build", rows[0]["message"])

        def cli(_options, verb, recipient, *args):
            self.assertNotEqual(verb, "send", "a send reached an unregistered or running recipient")
            return {"Id": recipient, "Archived": False, "Status": "running"}

        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            with self.assertRaises(FileNotFoundError):
                list(runtime["sender_pass"](SimpleNamespace(), sender))
            policy = self.instance / "service-sender.json"
            self.write(policy, {"agent_id": "someone-else"})
            policy.chmod(0o600)
            with self.assertRaisesRegex(ValueError, "identity"):
                list(runtime["sender_pass"](SimpleNamespace(), sender))
            self.write(policy, {"agent_id": sender})
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)
        self.assertNotIn("submission", rows[0])

    def test_a_terminal_or_initial_card_with_a_worktree_is_left_alone_without_completed_or_next(self):
        self.install()
        chief = "chief-agent"
        root = self.scratch_project("project", [("unmarked", "done"), ("held", "intake"), ("d-build", "build")],
                                    age=90)
        self.set_agents((chief, "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        rows = self.stopped()
        self.assertEqual([row["recipient"] for row in rows], [chief])
        self.assertIn("d-build", rows[0]["message"])

    def check_queued_notice_after(self, change):
        sender, chief = "service-fixture", "chief-fixture"
        self.install()
        root = self.scratch_project("repo", [("card", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        policy = self.instance / "service-sender.json"
        self.write(policy, {"agent_id": sender})
        policy.chmod(0o600)
        status = self.root / "spacedock.json"
        configs = json.loads(status.read_text())
        data = configs[str(root)]
        card, = data["entities"]
        path = Path(data["paths"]["card"])
        sent = []

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return {}
            sent.append(args[-1])
            return {"agentId": recipient, "status": "queued", "activeTurnBehavior": "queue"}

        t = datetime.now(timezone.utc)
        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli, now=lambda: t):
            runtime["stopped_work_step"](t)
            self.assertEqual(len(self.stopped()), 1)
            if change == "terminal":
                card["status"] = "done"
                path.write_text(path.read_text().replace("status: build", "status: done"))
            elif change == "archived":
                card["archived"] = "2026-12-08"
                path.write_text(path.read_text().replace("status: build", "status: build\narchived: 2026-12-08"))
            elif change == "new-commit":
                self.git(root / card["worktree"], "commit", "-q", "--allow-empty", "-m", "resumed", when=t)
            elif change == "reassigned-worktree":
                new_tree = root / ".worktrees" / "replacement"
                self.git(root, "worktree", "add", "-q", "-b", "replacement", str(new_tree))
                self.git(new_tree, "commit", "-q", "--allow-empty", "-m", "new work", when=t)
                card["worktree"] = ".worktrees/replacement"
                path.write_text(path.read_text().replace("worktree: .worktrees/card", "worktree: .worktrees/replacement"))
                self.write(status, configs)
            if change in ("terminal", "archived"):
                self.write(status, configs)
                self.git(root, "commit", "-qam", change, when=t)
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)
            self.assertEqual(len(sent), 1 if change == "unchanged" else 0)
            if change != "unchanged":
                self.assertIn("STOPPED-WORK-DROPPED", (self.instance / "state" / "alerts.log").read_text())
                self.assertEqual(list(runtime["sender_pass"](SimpleNamespace(), sender)), [])

    def test_a_queued_notice_is_dropped_when_its_card_reached_a_terminal_stage(self):
        self.check_queued_notice_after("terminal")

    def test_a_queued_notice_is_dropped_when_its_card_was_archived(self):
        self.check_queued_notice_after("archived")

    def test_a_queued_notice_is_dropped_when_its_card_got_a_new_commit(self):
        self.check_queued_notice_after("new-commit")

    def test_a_queued_notice_is_dropped_when_its_card_moved_to_another_worktree(self):
        self.check_queued_notice_after("reassigned-worktree")

    def test_a_queued_notice_for_an_unchanged_card_is_still_sent(self):
        self.check_queued_notice_after("unchanged")

    def test_a_worker_whose_folder_paseo_prints_under_the_home_folder_is_woken(self):
        self.install()
        worker, chief = "worker-agent", "chief-agent"
        root = self.scratch_project("project", [("stuck", "build")], age=31)
        tree = root / ".worktrees" / "stuck"
        self.set_agents((worker, "idle", "~/" + str(tree.relative_to(self.root.resolve()))), (chief, "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief, "notify_host": "local"}])
        with self.installed_runtime() as runtime, patch.dict(os.environ, HOME=str(self.root.resolve())):
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual(sorted(row["recipient"] for row in self.stopped()), [chief, worker])

    def test_workflows_with_the_same_folder_name_get_their_own_notices(self):
        self.install()
        chief = "chief-fixture"
        root = (self.root / "repo").resolve()
        definitions = [root / "left" / "delivery", root / "right" / "delivery"]
        for p in definitions:
            p.mkdir(parents=True)
            (p / "README.md").write_text("---\nstages:\n  states:\n    - name: build\n---\n")
            (p / "same.md").write_text("---\nstatus: build\n---\n")
        t = datetime.now(timezone.utc)
        self.git(root, "init", "-q", "-b", "main")
        self.git(root, "add", "-A")
        self.git(root, "commit", "-qm", "both cards", when=t - timedelta(minutes=90))
        self.set_agents((chief, "idle", root))
        self.write(self.instance / "projects.json", [
            {"root": str(root), "notify": chief, "workflows": [str(p) for p in definitions]}])
        with self.installed_runtime() as runtime:
            original = runtime["tool_json"]

            def tool_json(args, cwd=None):
                if args[0] == "spacedock":
                    definition = Path(args[args.index("--workflow-dir") + 1])
                    if "--resolve" in args:
                        return {"path": str(definition / "same.md")}
                    if "--next" in args:
                        return {"dispatchable": [{"slug": "same", "current": "build", "next": "build"}]}
                    return {"entities": [{"slug": "same", "status": "build"}]}
                return original(args, cwd)

            with patch.dict(runtime, tool_json=tool_json):
                runtime["stopped_work_step"](t)
        rows = self.stopped()
        self.assertEqual(len(rows), 2)
        self.assertEqual(sorted(("left/delivery" in row["message"], "right/delivery" in row["message"]) for row in rows),
                         [(False, True), (True, False)])

    def test_no_stage_flags_means_no_wake_and_one_log_line(self):
        self.install()
        chief = "chief-agent"
        root = self.scratch_project("project", [("d-build", "build")], age=90)
        (root / "docs" / "dev" / "README.md").write_text("---\nstages: [unclosed\n---\n")
        self.set_agents((chief, "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual(self.stopped(), [])
        alerts = (self.instance / "state" / "alerts.log").read_text()
        self.assertEqual(alerts.count("STOPPED-WORK-ERROR dev no stage flags"), 1)
        self.assertEqual(len(alerts.splitlines()), 1)

    def test_a_stage_named_on_is_read_as_text_and_its_gate_is_left_alone(self):
        self.install()
        chief = "chief-agent"
        root = self.scratch_project("project", [("b-gate", "on"), ("d-build", "build")], age=90,
                                    gate_comment=True, gate="on")
        self.set_agents((chief, "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual(["d-build" in row["message"] for row in self.stopped()], [True])

    def test_a_folder_card_is_found_where_spacedock_resolves_it(self):
        self.install()
        chief = "chief-agent"
        root = self.scratch_project("project", [("stuck", "build")], age=45, folder=("stuck",), bare=("stuck",))
        self.set_agents((chief, "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual([row["recipient"] for row in self.stopped()], [chief])

    def test_a_gate_is_left_alone_however_the_workflow_page_writes_it(self):
        self.install()
        chief = "chief-agent"
        root = self.scratch_project("project", [("b-gate", "review"), ("d-build", "build")], age=90,
                                    gate_comment=True)
        self.set_agents((chief, "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual(["d-build" in row["message"] for row in self.stopped()], [True])
        self.assertFalse(any("b-gate" in row["message"] for row in self.stopped()))

    def test_notices_queued_while_the_recipient_ran_are_not_all_sent_at_once(self):
        self.install()
        sender, chief = "watcher-service-fixture", "chief-agent"
        root = self.scratch_project("project", [("stuck", "build")], age=31)
        self.set_agents((chief, "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        status, calls = {"now": "running"}, []

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": status["now"]}
            if verb == "logs":
                return {}
            calls.append(recipient)
            return {"agentId": recipient, "status": "queued", "activeTurnBehavior": "queue"}

        with self.installed_runtime() as runtime:
            start = datetime.now(timezone.utc)
            policy = self.instance / "service-sender.json"
            self.write(policy, {"agent_id": sender})
            policy.chmod(0o600)

            def deliver_all(at):
                with patch.dict(runtime, sender_paseo=cli, now=lambda: at):
                    for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                        runtime["wake_notice"](SimpleNamespace(), sender, event_id)

            runtime["stopped_work_step"](start)
            runtime["stopped_work_step"](start + timedelta(minutes=31))
            self.assertEqual(len(self.stopped()), 2)
            deliver_all(start + timedelta(minutes=32))
            self.assertEqual(calls, [])
            status["now"] = "idle"
            deliver_all(start + timedelta(minutes=33))
            deliver_all(start + timedelta(minutes=34))
            self.assertEqual(len(calls), 1, "one send per card, target and activity inside the backoff")
            deliver_all(start + timedelta(minutes=62))
            self.assertEqual(len(calls), 1)
            deliver_all(start + timedelta(minutes=63, seconds=1))
            self.assertEqual(len(calls), 2)

    def test_the_alert_log_is_not_followed_out_of_the_state_folder(self):
        self.install()
        chief = "chief-agent"
        root = self.scratch_project("project", [("stuck", "build")], age=45)
        self.set_agents((chief, "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        outside = self.root / "outside.log"
        outside.write_text("untouched\n")
        (self.instance / "state").mkdir(parents=True)
        (self.instance / "state" / "alerts.log").symlink_to(outside)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual(outside.read_text(), "untouched\n")
        self.assertEqual(len(self.stopped()), 1, "the notice is still queued in the journal")

    def test_a_failing_spacedock_or_paseo_ls_logs_and_the_pass_goes_on(self):
        self.install()
        good = self.scratch_project("good", [("stuck", "build")], age=60)
        bad = self.scratch_project("bad", [("stuck", "build")], age=60)
        config = json.loads((self.root / "spacedock.json").read_text())
        config[str(bad)]["fail"] = True
        self.write(self.root / "spacedock.json", config)
        self.set_agents(("chief-agent", "idle", good))
        self.write(self.instance / "projects.json", [{"root": str(bad), "notify": "chief-agent"},
                                                    {"root": str(good), "notify": "chief-agent"}])
        self.cli("tick")
        self.assertEqual([row["message"].count("stuck") > 0 for row in self.stopped()], [True])
        alerts = (self.instance / "state" / "alerts.log").read_text()
        self.assertEqual(alerts.count("STOPPED-WORK-ERROR"), 1)
        self.assertEqual(json.loads((self.instance / "state" / "heartbeat.json").read_text())["result"], "ok")
        self.env["FIXTURE_LS_FAIL"] = "1"
        self.cli("tick")
        self.assertEqual(len(self.stopped()), 1)
        self.assertEqual((self.instance / "state" / "alerts.log").read_text().count("TICK-ERROR stopped_work_step"), 1)
        self.assertIn("finished", json.loads((self.instance / "state" / "heartbeat.json").read_text()))

    def test_the_decision_file_says_per_project_whether_the_watcher_listed_it(self):
        self.install()
        good = self.scratch_project("good", [("stuck", "build")], age=60)
        bad = self.scratch_project("bad", [("stuck", "build")], age=60)
        config = json.loads((self.root / "spacedock.json").read_text())
        config[str(bad)]["fail"] = True
        self.write(self.root / "spacedock.json", config)
        self.set_agents(("chief-agent", "idle", good))
        self.write(self.instance / "projects.json", [{"root": str(bad), "notify": "chief-agent"},
                                                    {"root": str(good), "notify": "chief-agent"}])
        self.cli("tick")
        listed = {Path(entry["root"]).name: entry for entry in self.decisions()["projects"]}
        self.assertEqual({name: entry["listed"] for name, entry in listed.items()}, {"good": True, "bad": False})
        self.assertTrue(listed["bad"]["error"])
        self.assertNotIn("error", listed["good"])

    def test_a_notice_is_not_confirmed_while_the_card_keeps_changing_between_the_two_reads(self):
        self.install()
        sender, chief = "service-fixture", "chief-fixture"
        root = self.scratch_project("repo", [("one", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        policy = self.instance / "service-sender.json"
        self.write(policy, {"agent_id": sender})
        policy.chmod(0o600)
        calls, timeline = [], {}

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return timeline
            calls.append((recipient, args[4]))
            return {"agentId": recipient, "status": "queued", "activeTurnBehavior": "queue"}

        def deliver_all(runtime):
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)

        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            runtime["stopped_work_step"](datetime.now(timezone.utc))
            deliver_all(runtime)
            timeline.update(agentId=chief, items=[{"type": "tool_call", "name": "agent_message", "callId": "paseo-agent-message:m",
                                                   "agentMessage": {"sender": {"id": sender}, "text": calls[0][1]}}])
            counter = iter(range(1000))
            with patch.dict(runtime, card_revision=lambda event: "rev%d" % next(counter)):
                deliver_all(runtime)
            self.assertEqual([row for row in self.notices() if row.get("status") == "notified"], [])
            self.assertIn("NOTIFIED-BOUNDARY", (self.instance / "state" / "alerts.log").read_text())
            deliver_all(runtime)
            confirmed = [row for row in self.notices() if row.get("status") == "notified"]
            self.assertEqual([row["card_rev"] for row in confirmed], [self.revision(root, "one")])

    def delivery_rig(self, root, chief, sender="service-fixture"):
        """(calls, timeline, deliver_all) for a fake Paseo that records sends and answers readback from `timeline`."""
        policy = self.instance / "service-sender.json"
        self.write(policy, {"agent_id": sender})
        policy.chmod(0o600)
        calls, timeline = [], {}

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return timeline
            calls.append((recipient, args[4]))
            return {"agentId": recipient, "status": "queued", "activeTurnBehavior": "queue"}

        def deliver_all(runtime):
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)

        return calls, timeline, cli, deliver_all

    def test_folder_and_flat_cards_that_are_archived_or_removed_end_their_notice_before_or_after_confirmation(self):
        self.install()
        chief = "chief-fixture"
        kinds = [("flat-arch", True), ("flat-rm", False), ("dir-arch", True), ("dir-rm", False)]
        slugs = [name + "-" + when for when in ("after", "before") for name, _ in kinds]
        root = self.scratch_project("repo", [(slug, "build") for slug in slugs], age=90, folder=tuple(s for s in slugs if s.startswith("dir-")))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        calls, timeline, cli, deliver_all = self.delivery_rig(root, chief)
        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            t = datetime.now(timezone.utc)
            runtime["stopped_work_step"](t)
            deliver_all(runtime)
            self.assertEqual(len(calls), 8)
            timeline.update(agentId=chief, items=[
                {"type": "tool_call", "name": "agent_message", "callId": "paseo-agent-message:m%d" % i,
                 "agentMessage": {"sender": {"id": "service-fixture"}, "text": text}}
                for i, (_, text) in enumerate(calls) if "-after" in text])
            deliver_all(runtime)
            confirmed = {row["slug"] for row in self.stopped() if any(r.get("id") == row["id"] and r.get("status") == "notified" for r in self.notices())}
            self.assertEqual(confirmed, {s for s in slugs if s.endswith("-after")})
            for name, archive in kinds:
                for when in ("after", "before"):
                    self.leave(root, name + "-" + when, datetime.now(timezone.utc) + timedelta(minutes=1), archive=archive)
            runtime["stopped_work_step"](t + timedelta(minutes=2))
            deliver_all(runtime)
            deliver_all(runtime)
        acted = {row["slug"]: row["how"] for row in self.notices() if row.get("status") == "acted"}
        self.assertEqual(acted, {s: "status" for s in slugs if s.endswith("-after")})
        by_id = {row["id"]: row["slug"] for row in self.stopped()}
        closed = {by_id[row["id"]]: row["why"] for row in self.notices() if row.get("status") == "closed"}
        self.assertEqual(closed, {s: "card-gone" for s in slugs if s.endswith("-before")})
        self.assertEqual(len(calls), 8, "a closed notice is never sent again")

    def test_a_notice_whose_readback_window_passes_is_closed_and_never_sent_again(self):
        self.install()
        chief = "chief-fixture"
        root = self.scratch_project("repo", [("one", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        calls, timeline, cli, deliver_all = self.delivery_rig(root, chief)
        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            runtime["stopped_work_step"](datetime.now(timezone.utc))
            deliver_all(runtime)
            deliver_all(runtime)
            self.assertEqual([row for row in self.notices() if row.get("status") == "closed"], [])
            original = runtime["now"]
            with patch.dict(runtime, now=lambda: original() + timedelta(hours=25)):
                deliver_all(runtime)
                deliver_all(runtime)
            self.assertEqual([row["why"] for row in self.notices() if row.get("status") == "closed"], ["readback-expired"])
            deliver_all(runtime)
        self.assertEqual(len(calls), 1)
        self.assertNotIn(self.stopped()[0]["id"], self.cli("journal"))

    def test_a_gap_alert_whose_seat_holder_is_gone_is_retired_once_and_not_retried(self):
        self.install()
        gap_file = self.instance / "state" / "gap.json"
        for reason, retired in (("archived", True), ("unknown", True), ("inspect-failed", False)):
            with self.subTest(reason=reason):
                self.write(gap_file, {"from": "2026-12-07T12:13:09Z", "to": "2026-12-07T13:23:15Z", "minutes": 70})
                heartbeat = self.instance / "state" / "heartbeat.json"
                self.write(heartbeat, {"finished": "2026-12-07T13:23:15Z"})
                refusal = (False, "seat holder refused: " + reason, "seat", "local")
                with self.installed_runtime() as runtime, patch.dict(runtime, seat_alert=lambda _text: refusal):
                    now = datetime(2026, 12, 7, 13, 25, tzinfo=timezone.utc)
                    runtime["gap_step"](now)
                    runtime["gap_step"](now)
                    gap = json.loads(gap_file.read_text())
                    log = (self.instance / "state" / "alerts.log").read_text()
                    self.assertEqual("retired_at" in gap, retired)
                    self.assertEqual(gap.get("send_failures"), 1 if retired else 2)
                    self.assertEqual(log.count("GAP-RETIRED"), 1 if retired else 0)
                    self.assertNotIn("gap sent", log)
                (self.instance / "state" / "alerts.log").unlink(missing_ok=True)

    def test_a_worker_naming_a_parent_wakes_that_first_officer_and_notify_is_only_the_fallback(self):
        self.install()
        root = self.scratch_project("project", [("stuck", "build")], age=45)
        tree = root / ".worktrees" / "stuck"
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "fallback-fo"}])
        label = "paseo.parent-agent-id"
        cases = (("a live parent", {label: "card-fo", "task": "stuck"}, ["card-fo", "worker"]),
                 ("no label", {}, ["fallback-fo", "worker"]),
                 ("a parent that is gone", {label: "gone-fo", "task": "stuck"}, ["fallback-fo", "worker"]),
                 ("a parent on an agent of another task", {label: "card-fo", "task": "other"}, ["fallback-fo", "worker"]))
        for name, labels, expected in cases:
            with self.subTest(name):
                self.set_agents(("worker", "idle", tree, labels), ("card-fo", "idle", self.root),
                                ("fallback-fo", "idle", self.root))
                before = len(self.stopped())
                with self.installed_runtime() as runtime:
                    runtime["stopped_work_step"](datetime.now(timezone.utc) + timedelta(days=len(self.stopped())))
                self.assertEqual(sorted(row["recipient"] for row in self.stopped()[before:]), expected)

    def test_only_the_card_worker_and_background_workers_decide_the_first_officer(self):
        self.install()
        root = self.scratch_project("project", [("stuck", "build")], age=45)
        tree = root / ".worktrees" / "stuck"
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "fallback-fo"}])
        label = "paseo.parent-agent-id"
        mine = {label: "card-fo", "task": "stuck"}
        cases = (("a background worker", [("worker", "idle", tree, mine, True)], ["card-fo", "worker"]),
                 ("a bystander in the worktree", [("worker", "idle", tree, mine),
                                                  ("bystander", "running", tree, {label: "other-parent"})],
                  ["card-fo", "worker"]))
        for name, agents, expected in cases:
            with self.subTest(name):
                self.set_agents(*agents, ("card-fo", "idle", self.root), ("other-parent", "idle", self.root),
                                ("fallback-fo", "idle", self.root))
                before = len(self.stopped())
                with self.installed_runtime() as runtime:
                    runtime["stopped_work_step"](datetime.now(timezone.utc) + timedelta(days=before))
                self.assertEqual(sorted(row["recipient"] for row in self.stopped()[before:]), expected)

    def card_fields(self, root, slug, **fields):
        """Set fields on the fake Spacedock's answer for one card, as `status --all-fields` would print them."""
        status = self.root / "spacedock.json"
        configs = json.loads(status.read_text())
        card, = [c for c in configs[str(root)]["entities"] if c["slug"] == slug]
        card.update(fields)
        self.write(status, configs)

    def wait_on(self, root, slug, value):
        """Give a card a one-line waiting field in its file and in the fake Spacedock's answer."""
        path = Path(json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"][slug])
        body = [line for line in path.read_text().split("\n") if not line.startswith("waiting:")]
        body.insert(1, "waiting: %s" % value)
        path.write_text("\n".join(body))
        self.card_fields(root, slug, waiting=value)

    def revision(self, root, slug):
        path = Path(json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"][slug])
        out = subprocess.run(["git", "-C", str(path.parent), "log", "-1", "--format=%H", "--", path.name],
                             capture_output=True, text=True, check=True).stdout.strip()
        return out or None

    def notified(self, event_id, rev=None):
        """Journal the delivery of a notice, recording the card revision the way the sender does."""
        stamp_now = datetime.now(timezone.utc).isoformat()
        with open(self.log, "a") as journal:
            for row in ({"status": "submission-started", "sender": "svc"},
                        {"status": "notified", "message_id": "m", **({"card_rev": rev} if rev else {})}):
                journal.write(json.dumps({"source": "watcher", "id": event_id, "time": stamp_now, **row}) + "\n")

    def test_a_card_owner_receives_the_notice_before_the_worker_parent_and_the_fallback(self):
        self.install()
        root = self.scratch_project("project", [("stuck", "build")], age=45)
        tree = root / ".worktrees" / "stuck"
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "fallback-fo"}])
        self.card_fields(root, "stuck", owner="seat-x")
        worker = ("worker", "idle", tree, {"paseo.parent-agent-id": "card-fo", "task": "stuck"})
        base = [("fallback-fo", "idle", self.root), ("card-fo", "idle", self.root)]
        elsewhere = self.root / "another-workspace"
        cases = [("owner seat live", [("owner-agent", "idle", root, {"seat": "seat-x"}), ("other", "idle", root, {"seat": "seat-y"}), worker, *base],
                  ["owner-agent", "worker"]),
                 ("owner seat closed", [("owner-agent", "closed", root, {"seat": "seat-x"}), worker, *base], ["card-fo", "worker"]),
                 ("seat in another workspace", [("stranger", "idle", elsewhere, {"seat": "seat-x"}), worker, *base], ["card-fo", "worker"]),
                 ("seat in another workspace and no worker", [("stranger", "idle", elsewhere, {"seat": "seat-x"}), *base], ["fallback-fo"]),
                 ("no agent for the seat", base, ["fallback-fo"])]
        for name, agents, expected in cases:
            with self.subTest(name):
                self.set_agents(*agents)
                before = len(self.stopped())
                with self.installed_runtime() as runtime:
                    runtime["stopped_work_step"](datetime.now(timezone.utc) + timedelta(days=before))
                rows = self.stopped()[before:]
                self.assertEqual(sorted(row["recipient"] for row in rows), expected)
                self.assertEqual({row["owner"] for row in rows}, {"seat-x"})

    def test_an_owner_that_is_not_a_seat_name_is_ignored_and_logged_once(self):
        self.install()
        root = self.scratch_project("project", [("stuck", "build")], age=45)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "fallback-fo"}])
        self.set_agents(("fallback-fo", "idle", root), ("odd", "idle", root, {"seat": "Seat X!"}))
        self.card_fields(root, "stuck", owner="Seat X!")
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
            runtime["stopped_work_step"](datetime.now(timezone.utc) + timedelta(days=1))
        self.assertEqual(len(self.stopped()), 2)
        self.assertEqual({row["recipient"] for row in self.stopped()}, {"fallback-fo"})
        self.assertEqual((self.instance / "state" / "alerts.log").read_text().count("is not a seat name"), 1)

    def test_a_waiting_time_that_is_not_a_full_real_timestamp_holds_nothing_back(self):
        self.install()
        with self.installed_runtime() as runtime:
            waiting = runtime["card_waiting"]
            self.assertIsNotNone(waiting("a review until 2026-12-10T08:00:00Z"))
            self.assertIsNotNone(waiting("a review until 2026-12-10T08:00"))
            for bad in ("2027-02-30T10:00:00Z", "9999", "never", "2026-12-10", "2026-12-10T24:00:00Z", "2026-13-01T00:00:00Z"):
                self.assertIsNone(waiting("a review until " + bad), bad)

    def test_a_card_commit_in_the_same_second_as_the_delivery_is_acted_on(self):
        self.install()
        root = self.scratch_project("project", [("one", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        t = datetime.now(timezone.utc)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](t)
            event_id = self.stopped()[0]["id"]
            self.notified(event_id, self.revision(root, "one"))
            delivered = datetime.fromisoformat(self.notices()[-1]["time"])
            self.edit_card(root, "one", None, "note\n", delivered.replace(microsecond=0))
            runtime["stopped_work_step"](t + timedelta(minutes=2))
        self.assertEqual([row["how"] for row in self.notices() if row.get("status") == "acted"], ["commit"])

    def test_the_acted_reason_comes_from_committed_card_states_only(self):
        self.install()
        root = self.scratch_project("project", [("one", "build"), ("two", "build"), ("three", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        t = datetime.now(timezone.utc)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](t)
            by_slug = {row["slug"]: row["id"] for row in self.stopped()}
            for slug, event_id in by_slug.items():
                self.notified(event_id, self.revision(root, slug))
            paths = json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"]
            later = datetime.now(timezone.utc) + timedelta(minutes=5)
            self.edit_card(root, "one", None, "note\n", later)
            self.edit_card(root, "two", None, "note\n", later)
            Path(paths["one"]).write_text(Path(paths["one"]).read_text().replace("status: build", "status: verify"))
            Path(paths["two"]).unlink()
            Path(paths["three"]).unlink()
            runtime["stopped_work_step"](t + timedelta(minutes=2))
        rows = {row["slug"]: row["how"] for row in self.notices() if row.get("status") == "acted"}
        self.assertEqual(rows, {"one": "commit", "two": "commit"}, "an uncommitted edit or removal decides nothing")

    def test_an_acted_record_that_does_not_fit_its_notice_is_ignored(self):
        self.install()
        root = self.scratch_project("project", [("one", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
            event_id = self.stopped()[0]["id"]
            before = datetime.now(timezone.utc) - timedelta(minutes=1)
            with open(self.log, "a") as journal:
                journal.write(json.dumps({"source": "watcher", "id": event_id, "time": before.isoformat(), "status": "acted", "how": "commit"}) + "\n")
            self.notified(event_id, self.revision(root, "one"))
            after = (datetime.now(timezone.utc) + timedelta(minutes=1)).isoformat()
            with open(self.log, "a") as journal:
                for row in ({"how": "magic"}, {"how": "commit", "slug": "another"}):
                    journal.write(json.dumps({"source": "watcher", "id": event_id, "time": after, "status": "acted", **row}) + "\n")
            with open(self.log, "a") as journal:
                for row in ({"how": "commit"}, {"how": "commit", "slug": "one", "time": "2099-01-01T00:00:00"}, {"how": "commit", "slug": "one", "time": "2099-02-30T10:02:00Z"}):
                    journal.write(json.dumps({"source": "watcher", "id": event_id, "time": after, "status": "acted", **row}) + "\n")
            event = json.loads(self.cli("journal", "--all").splitlines()[0])
            self.assertNotIn("acted_at", event)
            with open(self.log, "a") as journal:
                journal.write(json.dumps({"source": "watcher", "id": event_id, "time": after, "status": "acted", "how": "status", "slug": "one"}) + "\n")
            event = json.loads(self.cli("journal", "--all").splitlines()[0])
            self.assertEqual(event["acted_how"], "status")

    def test_a_queued_notice_is_dropped_when_the_cards_owner_changes_without_a_commit(self):
        self.install()
        sender = "service-fixture"
        root = self.scratch_project("repo", [("card", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.card_fields(root, "card", owner="seat-a")
        self.set_agents(("chief", "idle", root), ("a-agent", "idle", root, {"seat": "seat-a"}), ("b-agent", "idle", root, {"seat": "seat-b"}))
        policy = self.instance / "service-sender.json"
        self.write(policy, {"agent_id": sender})
        policy.chmod(0o600)
        sent = []

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return {}
            sent.append(recipient)
            return {}

        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            runtime["stopped_work_step"](datetime.now(timezone.utc))
            self.assertEqual([row["recipient"] for row in self.stopped()], ["a-agent"])
            self.card_fields(root, "card", owner="seat-b")
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)
        self.assertEqual(sent, [])
        self.assertIn("STOPPED-WORK-DROPPED", (self.instance / "state" / "alerts.log").read_text())

    def test_a_seat_agent_in_a_nested_registered_project_is_not_the_parents_owner(self):
        self.install()
        root = self.scratch_project("outer", [("stuck", "build")], age=45)
        child = self.scratch_project("outer/inner", [("other", "build")], age=45)
        self.card_fields(root, "stuck", owner="seat-x")
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "outer-fo"}, {"root": str(child), "notify": "inner-fo"}])
        self.set_agents(("outer-fo", "idle", root), ("inner-fo", "idle", child), ("outer-seat", "idle", root, {"seat": "seat-x"}),
                        ("inner-seat", "idle", child, {"seat": "seat-x"}))
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual(sorted(row["recipient"] for row in self.stopped() if row["slug"] == "stuck"), ["outer-seat"])

    def test_an_agent_in_a_linked_worktree_belongs_to_the_worktrees_repository(self):
        self.install()
        root = self.scratch_project("project", [("stuck", "build")], age=45, bare=("stuck",))
        other = self.scratch_project("other", [("idle", "build")], age=45)
        outside = self.root.resolve()
        linked, registered = outside / "linked", outside / "registered"
        for tree in (linked, registered):
            subprocess.run(["git", "-C", str(root), "worktree", "add", "-q", "--detach", str(tree)], check=True)
        self.card_fields(root, "stuck", owner="seat-x")
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "fallback"}, {"root": str(registered), "notify": "fallback"}])
        seat = {"seat": "seat-x"}
        self.set_agents(("fallback", "idle", root), ("linked-seat", "idle", linked, seat),
                        ("registered-seat", "idle", registered, seat), ("foreign-seat", "idle", other, seat))
        with self.installed_runtime() as runtime:
            asked, run_in = [], runtime["run_in"]

            def counted(cwd, cmd, *args, **kwargs):
                if "worktree" in cmd:
                    asked.append(cwd)
                return run_in(cwd, cmd, *args, **kwargs)

            with patch.dict(runtime, run_in=counted):
                agents, roots = runtime["listed_agents"](), [str(root), str(registered)]
                for _ in range(2):
                    self.assertEqual(runtime["seated_agents"](agents, "seat-x", str(root), roots), {"linked-seat"})
                self.assertEqual(asked, [str(root)])
                self.assertIn("registered-seat", runtime["seated_agents"](agents, "seat-x", str(registered), roots))
                runtime["stopped_work_step"](datetime.now(timezone.utc))
            self.assertEqual([row["recipient"] for row in self.stopped() if row["slug"] == "stuck"], ["linked-seat"])
            runtime["WORKTREES"].clear()
            with patch.dict(runtime, run_in=lambda *args, **kwargs: (1, "", "no git")):
                self.assertEqual(runtime["seated_agents"](agents, "seat-x", str(root), [str(root)]), set())
                self.assertEqual(runtime["seated_agents"](agents, "seat-x", str(registered), [str(registered)]), {"registered-seat"})

    FORMS = [("folded", "waiting: >-\n  the captain reply\n  until {u}"), ("folded keep", "waiting: >\n  the captain reply until {u}"),
             ("literal", "waiting: |\n  the captain reply\n  until {u}"), ("literal strip", "waiting: |-\n  the captain reply until {u}"),
             ("plain continued", "waiting: the captain reply\n  until {u}"), ("double-quoted continued", 'waiting: "the captain reply\n  until {u}"'),
             ("quoted key, folded", '"waiting": >-\n  the captain reply\n  until {u}'), ("single-quoted key, literal", "'waiting': |\n  the captain reply until {u}")]
    ONE_LINE = [("comment line under it", "waiting: the captain reply until {u}\n  # a note"), ("trailing comment", "waiting: the captain reply until {u} # note"),
                ("quoted key", '"waiting": the captain reply until {u}'), ("quoted value", "waiting: 'the captain reply until {u}'")]

    def test_a_one_line_waiting_holds_the_card_back_whatever_its_key_quotes_and_comments(self):
        self.install()
        until = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        names = ["one%d" % i for i in range(len(self.ONE_LINE))]
        root = self.scratch_project("project", [(n, "build") for n in names], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        paths = json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"]
        for name, (_, field) in zip(names, self.ONE_LINE):
            Path(paths[name]).write_text("---\nstatus: build\n%s\nowner: seat-a\n---\n" % field.format(u=until))
            self.card_fields(root, name, waiting="the captain reply until " + until)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual(self.stopped(), [])

    def test_a_commit_made_as_the_delivery_is_stamped_is_not_acted_on(self):
        self.install()
        sender, chief = "service-fixture", "chief-fixture"
        root = self.scratch_project("repo", [("one", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        policy = self.instance / "service-sender.json"
        self.write(policy, {"agent_id": sender})
        policy.chmod(0o600)
        calls, timeline = [], {}

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return timeline
            calls.append((recipient, args[4]))
            return {"agentId": recipient, "status": "queued", "activeTurnBehavior": "queue"}

        def deliver_all(runtime):
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)

        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            t = datetime.now(timezone.utc)
            runtime["stopped_work_step"](t)
            deliver_all(runtime)
            timeline.update(agentId=chief, items=[{"type": "tool_call", "name": "agent_message", "callId": "paseo-agent-message:m",
                                                   "agentMessage": {"sender": {"id": sender}, "text": calls[0][1]}}])
            original, native, armed = runtime["now"], runtime["native_notice_id"], []

            def found(*args):
                armed.append(native(*args))
                return armed[-1]

            def racing_now():
                if armed and len(armed) == 1:
                    armed.append(None)
                    self.edit_card(root, "one", None, "note\n", datetime.now(timezone.utc))
                return original()

            with patch.dict(runtime, now=racing_now, native_notice_id=found):
                deliver_all(runtime)
            runtime["stopped_work_step"](t + timedelta(minutes=2))
            self.assertEqual([row for row in self.notices() if row.get("status") == "acted"], [],
                             "a commit made before the notified time is not after it")
            self.edit_card(root, "one", None, "more\n", datetime.now(timezone.utc) + timedelta(minutes=5))
            runtime["stopped_work_step"](t + timedelta(minutes=3))
            self.assertEqual([row["how"] for row in self.notices() if row.get("status") == "acted"], ["commit"])

    def test_a_waiting_over_several_lines_is_malformed_and_holds_nothing_back(self):
        self.install()
        until = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        names = ["form%d" % i for i in range(len(self.FORMS))]
        root = self.scratch_project("project", [(n, "build") for n in names] + [("single", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        paths = json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"]
        folded = "the captain reply until " + until
        for name, (_, field) in zip(names, self.FORMS):
            Path(paths[name]).write_text("---\nstatus: build\n%s\nowner: seat-a\n---\n" % field.format(u=until))
            self.card_fields(root, name, waiting=folded)
        Path(paths["single"]).write_text('---\nstatus: build\nwaiting: "%s"\n---\n' % folded)
        self.card_fields(root, "single", waiting=folded)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual(sorted(row["slug"] for row in self.stopped()), sorted(names))
        decided = {card["slug"]: card for card in self.decisions()["cards"]}
        self.assertEqual({decided[n]["problem"]["cause"] for n in names}, {"multiline"})
        self.assertEqual(decided["single"]["state"], "waiting")

    def decisions(self):
        return json.loads((self.instance / "state" / "waiting-decisions.json").read_text())

    def test_a_quoted_one_line_waiting_with_an_escaped_newline_is_malformed_and_holds_nothing_back(self):
        self.install()
        until = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        root = self.scratch_project("project", [("escaped", "build"), ("plain", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        paths = json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"]
        Path(paths["escaped"]).write_text('---\nstatus: build\nwaiting: "the captain reply\\nuntil %s"\n---\n' % until)
        self.card_fields(root, "escaped", waiting="the captain reply\nuntil " + until)
        Path(paths["plain"]).write_text("---\nstatus: build\nwaiting: the captain reply until %s\n---\n" % until)
        self.card_fields(root, "plain", waiting="the captain reply until " + until)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual([row["slug"] for row in self.stopped()], ["escaped"])
        by_slug = {card["slug"]: card for card in self.decisions()["cards"]}
        self.assertEqual(by_slug["escaped"]["state"], "malformed")
        self.assertEqual(by_slug["escaped"]["problem"]["cause"], "multiline")
        self.assertEqual(by_slug["plain"]["state"], "waiting")

    def test_every_pass_writes_the_waiting_decision_of_each_card_with_a_waiting_field(self):
        self.install()
        root = self.scratch_project("project", [("held", "build"), ("late", "build"), ("odd", "build"), ("free", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        t = datetime.now(timezone.utc)
        paths = json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"]
        reason, deadline = "a reply", (t + timedelta(hours=2)).isoformat()
        for name, value in (("held", reason + " until " + deadline),
                            ("late", "a reply until " + (t - timedelta(hours=2)).isoformat()),
                            ("odd", "a reply until 2027-02-30T10:00:00Z")):
            Path(paths[name]).write_text("---\nstatus: build\nwaiting: %s\n---\n" % value)
            self.card_fields(root, name, waiting=value)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](t)
        written = self.decisions()
        self.assertEqual(datetime.fromisoformat(written["decided_at"]).tzinfo is not None, True)
        by_slug = {card["slug"]: card for card in written["cards"]}
        self.assertEqual(sorted(by_slug), ["held", "late", "odd"])
        self.assertEqual({k: v["state"] for k, v in by_slug.items()}, {"held": "waiting", "late": "none", "odd": "malformed"})
        self.assertEqual((by_slug["held"]["reason"], by_slug["held"]["until"]), (reason, deadline))
        self.assertEqual(by_slug["odd"]["problem"]["cause"], "impossibleDate")
        self.assertEqual({card["workflow"] for card in written["cards"]}, {"dev"})
        self.assertEqual(sorted(row["slug"] for row in self.stopped()), ["free", "late", "odd"])
        self.assertEqual([p.name for p in (self.instance / "state").iterdir() if p.name.startswith("waiting-decisions")], ["waiting-decisions.json"])

    def test_a_card_whose_file_cannot_be_read_is_written_as_an_unreadable_decision(self):
        self.install()
        root = self.scratch_project("project", [("gone", "build"), ("toolfail", "build"), ("here", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        paths = json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"]
        for slug in ("here", "gone", "toolfail"):
            self.wait_on(root, slug, "a reply until 2099-12-10T08:00:00Z")
        Path(paths["gone"]).unlink()
        Path(paths["toolfail"]).unlink()
        with self.installed_runtime() as runtime:
            real = runtime["tool_json"]

            def tool(cmd, cwd=None):
                if "--resolve" in cmd and "toolfail" in cmd:
                    raise runtime["StepFailed"]("spacedock exit 1")
                return real(cmd, cwd)

            with patch.dict(runtime, tool_json=tool):
                runtime["stopped_work_step"](datetime.now(timezone.utc))
        by_slug = {card["slug"]: card for card in self.decisions()["cards"]}
        self.assertEqual(by_slug["toolfail"]["cause"], "read", "a failing Spacedock tool is not a missing card")
        self.assertEqual(by_slug["gone"]["state"], "unreadable")
        self.assertEqual(by_slug["gone"]["cause"], "missing")
        self.assertEqual(by_slug["here"]["state"], "waiting")

    def test_a_waiting_value_with_any_line_break_or_a_non_string_value_is_malformed_with_its_cause(self):
        self.install()
        until = "2099-12-10T08:00:00Z"
        breaks = [("cr", "\\r"), ("line separator", "\\L"), ("paragraph separator", "\\P"), ("next line", "\\N"),
                  ("vertical tab", "\\v"), ("form feed", "\\f"), ("file separator", "\\x1c"), ("group separator", "\\x1d"),
                  ("record separator", "\\x1e")]
        others = [("sequence", "waiting: [a, b]", "notString"), ("mapping", "waiting: {a: b}", "notString"),
                  ("empty block", "waiting: >-\n", "notString"), ("empty", "waiting:", None), ("empty quoted", 'waiting: ""', None)]
        cards = [("b%d" % i, 'waiting: "the reply %s until %s"' % (code, until), "multiline") for i, (_, code) in enumerate(breaks)]
        cards += [("o%d" % i, field, cause) for i, (_, field, cause) in enumerate(others)]
        root = self.scratch_project("project", [(slug, "build") for slug, _, _ in cards], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        paths = json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"]
        for slug, field, _ in cards:
            Path(paths[slug]).write_text("---\nstatus: build\n%s\nowner: seat-a\n---\n" % field)
            self.card_fields(root, slug, waiting="x")
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        by_slug = {card["slug"]: card for card in self.decisions()["cards"]}
        for slug, field, cause in cards:
            with self.subTest(field=field):
                if cause:
                    self.assertEqual(by_slug[slug]["state"], "malformed")
                    self.assertEqual(by_slug[slug]["problem"]["cause"], cause)
                else:
                    self.assertEqual(by_slug[slug]["state"], "none")
        self.assertEqual(sorted(row["slug"] for row in self.stopped()), sorted(slug for slug, _, _ in cards))

    def test_a_notice_is_not_confirmed_when_the_git_history_cannot_be_read_or_has_no_revision(self):
        self.install()
        sender, chief = "service-fixture", "chief-fixture"
        root = self.scratch_project("repo", [("one", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        calls, timeline, cli, deliver_all = self.delivery_rig(root, chief)
        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            runtime["stopped_work_step"](datetime.now(timezone.utc))
            deliver_all(runtime)
            timeline.update(agentId=chief, items=[{"type": "tool_call", "name": "agent_message", "callId": "paseo-agent-message:m",
                                                   "agentMessage": {"sender": {"id": sender}, "text": calls[0][1]}}])
            real = runtime["run_in"]

            def broken(cwd, cmd, timeout=45):
                return (128, "", "fatal: broken") if cmd[:2] == ["git", "log"] else real(cwd, cmd, timeout)

            with patch.dict(runtime, run_in=broken):
                deliver_all(runtime)
            self.assertEqual([row for row in self.notices() if row.get("status") == "notified"], [])
            with patch.dict(runtime, card_revision=lambda event: None):
                deliver_all(runtime)
            self.assertEqual([row for row in self.notices() if row.get("status") == "notified"], [])
            deliver_all(runtime)
        confirmed = [row for row in self.notices() if row.get("status") == "notified"]
        self.assertEqual([row.get("card_rev") for row in confirmed], [self.revision(root, "one")])

    def test_a_card_with_no_committed_history_is_notified_with_an_empty_baseline_and_its_first_commit_is_acted_on(self):
        self.install()
        sender, chief = "service-fixture", "chief-fixture"
        root = self.scratch_project("repo", [("one", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        calls, timeline, cli, deliver_all = self.delivery_rig(root, chief)
        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            t = datetime.now(timezone.utc)
            runtime["stopped_work_step"](t)
            deliver_all(runtime)
            timeline.update(agentId=chief, items=[{"type": "tool_call", "name": "agent_message", "callId": "paseo-agent-message:m",
                                                   "agentMessage": {"sender": {"id": sender}, "text": calls[0][1]}}])
            real = runtime["card_commits"]
            empty = {"on": True}

            def history(folder, names, strict=False):
                return [] if empty["on"] else real(folder, names, strict)

            with patch.dict(runtime, card_commits=history):
                deliver_all(runtime)
                notified = [row for row in self.notices() if row.get("status") == "notified"]
                self.assertEqual([row.get("card_rev") for row in notified], [""])
                runtime["stopped_work_step"](t + timedelta(minutes=2))
                self.assertEqual([row for row in self.notices() if row.get("status") == "acted"], [])
                empty["on"] = False
                self.edit_card(root, "one", None, "first\n", datetime.now(timezone.utc) + timedelta(minutes=5))
                runtime["stopped_work_step"](t + timedelta(minutes=3))
            self.assertEqual([row["how"] for row in self.notices() if row.get("status") == "acted"], ["commit"])

    @unittest.skipUnless(REAL_SPACEDOCK, "needs the real spacedock binary")
    def test_a_list_valued_waiting_is_malformed_in_a_real_spacedock_workflow_that_lists_no_such_field(self):
        self.install()
        repo = (self.root / "real").resolve()
        flow = repo / "docs" / "dev"
        flow.mkdir(parents=True)
        flow.joinpath("README.md").write_text(
            "---\nentity-type: task\nid-style: slug\nstate: .spacedock-state\nstages:\n  defaults:\n    concurrency: 2\n  states:\n"
            "    - name: scope\n      initial: true\n    - name: build\n    - name: done\n      terminal: true\n---\n\n# Real\n")
        git = lambda *args, cwd=repo: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=cwd, check=True, capture_output=True)
        git("init", "-q", "-b", "main")
        git("add", "-A")
        git("commit", "-qm", "init")
        git("worktree", "add", "-q", "-b", "spacedock-state/dev", str(flow / ".spacedock-state"))
        state = flow / ".spacedock-state"
        state.joinpath("listed.md").write_text("---\ntitle: A\nstatus: build\nwaiting:\n  - a\n  - b\n---\n")
        state.joinpath("folded.md").write_text("---\ntitle: B\nstatus: build\nwaiting: >-\n---\n")
        git("add", "-A", cwd=state)
        git("commit", "-qm", "cards", cwd=state)
        ran = subprocess.run([REAL_SPACEDOCK, "status", "--json", "--all-fields", "--workflow-dir", str(flow)],
                             cwd=repo, capture_output=True, text=True)
        listing = json.loads(ran.stdout or "{}")
        self.assertEqual(ran.returncode, 0, ran.stdout + ran.stderr)
        self.assertTrue(listing["entities"], listing)
        self.assertTrue(all("waiting" not in card for card in listing["entities"]), "the real listing carries no waiting field")
        decisions = []
        real_env = dict(os.environ)
        with self.installed_runtime() as runtime, patch.dict(runtime, SPACEDOCK=REAL_SPACEDOCK), patch.dict(os.environ, real_env):
            runtime["working_cards"](str(repo), str(flow), datetime.now(timezone.utc), decisions)
        self.assertEqual({d["slug"]: (d["state"], d["problem"]["cause"]) for d in decisions},
                         {"listed": ("malformed", "notString"), "folded": ("malformed", "notString")})

    def test_one_damaged_or_outside_card_file_affects_only_its_own_decision(self):
        self.install()
        until = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        slugs = ["held", "bodybad", "headbad", "linked", "dirlinked", "plain"]
        root = self.scratch_project("project", [(slug, "build") for slug in slugs], age=90, folder=("dirlinked",))
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        paths = {slug: Path(path) for slug, path in json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"].items()}
        paths["held"].write_text("---\nstatus: build\nwaiting: a reply until %s\n---\n" % until)
        paths["bodybad"].write_bytes(b"---\nstatus: build\n---\nbody \xff\xfe\n")
        paths["headbad"].write_bytes(b"---\nstatus: build\nnote: \xff\n---\n")
        outside = self.root / "outside.md"
        outside.write_text("---\nstatus: build\nwaiting: a reply until %s\n---\n" % until)
        paths["linked"].unlink()
        paths["linked"].symlink_to(outside)
        shutil.rmtree(paths["dirlinked"].parent)
        (self.root / "outside-dir").mkdir()
        (self.root / "outside-dir" / "index.md").write_text(outside.read_text())
        paths["dirlinked"].parent.symlink_to(self.root / "outside-dir")
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        by_slug = {card["slug"]: card for card in self.decisions()["cards"]}
        self.assertEqual(by_slug["held"]["state"], "waiting")
        self.assertEqual(by_slug["headbad"]["state"], "unreadable")
        for slug in ("linked", "dirlinked"):
            self.assertEqual(by_slug[slug]["state"], "unreadable", slug)
            self.assertEqual(by_slug[slug]["cause"], "containment", slug)
        self.assertEqual(by_slug["headbad"]["cause"], "read")
        self.assertNotIn("plain", by_slug)
        self.assertNotIn("bodybad", by_slug)
        self.assertNotIn("held", [row["slug"] for row in self.stopped()])

    def test_a_card_that_overflows_the_parser_or_memory_or_the_size_cap_affects_only_itself(self):
        self.install()
        until = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        slugs = ["held", "deep", "memory", "huge"]
        root = self.scratch_project("project", [(slug, "build") for slug in slugs], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        paths = {slug: Path(path) for slug, path in json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"].items()}
        paths["held"].write_text("---\nstatus: build\nwaiting: a reply until %s\n---\n" % until)
        paths["deep"].write_text("---\nstatus: build\nnest: %s\n---\n" % ("[" * 4000))
        paths["memory"].write_text("---\nstatus: build\nnote: MEMORY-MARK\n---\n")
        paths["huge"].write_text("---\nstatus: build\n%s---\n" % ("pad: x\n" * 12000))
        with self.installed_runtime() as runtime:
            real = runtime["waiting_read"]

            def read(frontmatter):
                if "MEMORY-MARK" in frontmatter:
                    raise MemoryError("injected")
                return real(frontmatter)

            with patch.dict(runtime, waiting_read=read):
                runtime["stopped_work_step"](datetime.now(timezone.utc))
        by_slug = {card["slug"]: card for card in self.decisions()["cards"]}
        self.assertEqual(by_slug["held"]["state"], "waiting")
        for slug in ("deep", "memory", "huge"):
            self.assertEqual(by_slug[slug]["state"], "unreadable", slug)
        self.assertEqual({slug: by_slug[slug]["cause"] for slug in ("deep", "memory", "huge")}, {"deep": "parse", "memory": "parse", "huge": "size"})

    def test_an_error_on_the_second_parse_or_in_a_derived_value_affects_only_that_card_and_the_file_is_fresh(self):
        self.install()
        until = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        slugs = ["healthy", "second", "derived"]
        root = self.scratch_project("project", [(slug, "build") for slug in slugs], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        paths = {slug: Path(path) for slug, path in json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"].items()}
        paths["healthy"].write_text("---\nstatus: build\nwaiting: a reply until %s\n---\n" % until)
        paths["second"].write_text("---\nstatus: build\nwaiting: SECOND until %s\n---\n" % until)
        paths["derived"].write_text("---\nstatus: build\nwaiting: DERIVED until %s\n---\n" % until)
        stale = self.instance / "state" / "waiting-decisions.json"
        self.write(stale, {"decided_at": "2000-01-01T00:00:00+00:00", "projects": [], "cards": []})
        with self.installed_runtime() as runtime:
            real_read, real_waiting = runtime["waiting_read"], runtime["card_waiting"]
            reads = {}

            def read(frontmatter):
                reads[frontmatter] = reads.get(frontmatter, 0) + 1
                if "SECOND" in frontmatter and reads[frontmatter] > 1:
                    raise RecursionError("injected on the second parse")
                return real_read(frontmatter)

            def waiting(value):
                if "DERIVED" in value:
                    raise MemoryError("injected")
                return real_waiting(value)

            with patch.dict(runtime, waiting_read=read, card_waiting=waiting):
                runtime["stopped_work_step"](datetime.now(timezone.utc))
        written = self.decisions()
        self.assertGreater(datetime.fromisoformat(written["decided_at"]), datetime.now(timezone.utc) - timedelta(minutes=5))
        by_slug = {card["slug"]: card for card in written["cards"]}
        self.assertEqual(by_slug["healthy"]["state"], "waiting")
        self.assertEqual((by_slug["derived"]["state"], by_slug["derived"]["cause"]), ("unreadable", "parse"))
        self.assertEqual(by_slug["second"]["state"], "waiting", "a card is parsed once, so a second parse never happens")

    def test_the_frontmatter_cap_counts_bytes_before_decoding(self):
        self.install()
        root = self.scratch_project("project", [("wide", "build"), ("healthy", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        paths = {slug: Path(path) for slug, path in json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"].items()}
        header = "note: " + "\u00e9" * 40000
        self.assertLess(len(header), 64 * 1024)
        self.assertGreater(len(header.encode("utf-8")), 64 * 1024)
        paths["wide"].write_bytes(("---\nstatus: build\n%s\nwaiting: a reply until 2099-01-01T00:00:00Z\n---\n" % header).encode("utf-8"))
        paths["healthy"].write_text("---\nstatus: build\nwaiting: a reply until 2099-01-01T00:00:00Z\n---\n")
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        by_slug = {card["slug"]: card for card in self.decisions()["cards"]}
        self.assertEqual((by_slug["wide"]["state"], by_slug["wide"]["cause"]), ("unreadable", "size"))
        self.assertEqual(by_slug["healthy"]["state"], "waiting")

    def test_the_frontmatter_byte_cap_holds_for_every_reader_of_frontmatter(self):
        self.install()
        wide = "note: " + "\u00e9" * 40000
        oversized = "---\nstatus: build\n%s\n---\n" % wide
        small = "---\nstatus: build\n---\n"
        flow = self.root / "flow"
        flow.mkdir()
        flow.joinpath("README.md").write_text("---\nstate: .cards\n---\n")
        with self.installed_runtime() as runtime:
            self.assertEqual(runtime["frontmatter_fields"](small), {"status": "build"})
            self.assertEqual(runtime["frontmatter_fields"](oversized), {})
            self.assertEqual(runtime["state_folder"](str(flow)), str(flow / ".cards"))
            flow.joinpath("README.md").write_text("---\nstate: .cards\n%s\n---\n" % wide)
            self.assertIsNone(runtime["state_folder"](str(flow)))
            with self.assertRaises(runtime["StepFailed"]):
                runtime["split_frontmatter"](oversized.splitlines(keepends=True))

    def test_a_missing_yaml_library_fails_the_pass_not_each_card(self):
        self.install()
        root = self.scratch_project("project", [("one", "build")], age=90)
        with self.installed_runtime() as runtime, patch.dict(runtime, yaml=None):
            with self.assertRaises(runtime["StepFailed"]):
                runtime["working_cards"](str(root), str(root / "docs" / "dev"), datetime.now(timezone.utc), [])

    @unittest.skipUnless(REAL_SPACEDOCK, "needs the real spacedock binary")
    def test_every_frontmatter_delimiter_variant_real_spacedock_reads_holds_a_valid_wait(self):
        self.install()
        until = "2099-01-01T00:00:00Z"
        repo = (self.root / "variants").resolve()
        flow = repo / "docs" / "dev"
        flow.mkdir(parents=True)
        flow.joinpath("README.md").write_text(
            "---\nentity-type: task\nid-style: slug\nstate: .spacedock-state\nstages:\n  defaults:\n    concurrency: 2\n  states:\n"
            "    - name: scope\n      initial: true\n    - name: build\n    - name: done\n      terminal: true\n---\n\n# V\n")
        git = lambda *args, cwd=repo: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *args], cwd=cwd, check=True, capture_output=True)
        git("init", "-q", "-b", "main")
        git("add", "-A")
        git("commit", "-qm", "init")
        git("worktree", "add", "-q", "-b", "spacedock-state/dev", str(flow / ".spacedock-state"))
        state = flow / ".spacedock-state"
        variants = {"plain": ("---\n", "---\n"), "close-spaces": ("---\n", "---  \n"), "close-tab": ("---\n", "---\t\n"),
                    "close-comment": ("---\n", "--- # end of fields\n"), "close-text-after-space": ("---\n", "--- x\n"),
                    "close-dots": ("---\n", "...\n"), "close-dots-comment": ("---\n", "... # end\n"), "close-eof": ("---\n", "---"),
                    "blank-lines-first": ("\n\n---\n", "---\n"), "bom": ("\ufeff---\n", "---\n"), "crlf": ("---\r\n", "---  \r\n")}
        for name, (opening, closing) in variants.items():
            body = "title: T\nstatus: build\nwaiting: a reply until %s\n" % until
            if name == "crlf":
                body = body.replace("\n", "\r\n")
            (state / (name + ".md")).write_bytes((opening + body + closing + "\nbody\n").encode())
        git("add", "-A", cwd=state)
        git("commit", "-qm", "cards", cwd=state)
        ran = subprocess.run([REAL_SPACEDOCK, "status", "--json", "--all-fields", "--workflow-dir", str(flow)], cwd=repo, capture_output=True, text=True)
        self.assertEqual(ran.returncode, 0, ran.stdout + ran.stderr)
        read = {card["slug"] for card in json.loads(ran.stdout)["entities"] if card.get("status") == "build" and card.get("waiting")}
        self.assertEqual(read, set(variants), "real Spacedock reads every variant")
        decisions = []
        real_env = dict(os.environ)
        with self.installed_runtime() as runtime, patch.dict(runtime, SPACEDOCK=REAL_SPACEDOCK), patch.dict(os.environ, real_env):
            runtime["working_cards"](str(repo), str(flow), datetime.now(timezone.utc), decisions)
            fields = {name: runtime["frontmatter_fields"]((state / (name + ".md")).read_bytes().decode("utf-8")) for name in variants}
        self.assertEqual({d["slug"]: d["state"] for d in decisions}, {name: "waiting" for name in variants})
        self.assertEqual({name: f.get("status") for name, f in fields.items()}, {name: "build" for name in variants})

    def test_an_escaped_spelling_of_the_waiting_key_still_holds_the_card_back(self):
        self.install()
        until = (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
        root = self.scratch_project("project", [("held", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        path = Path(json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"]["held"])
        path.write_text('---\nstatus: build\n"wait\\x69ng": a reply until %s\n---\n' % until)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual(self.stopped(), [])
        self.assertEqual([card["state"] for card in self.decisions()["cards"]], ["waiting"])

    def test_the_workflow_page_is_read_once_per_listing(self):
        self.install()
        slugs = ["c%d" % i for i in range(5)]
        root = self.scratch_project("project", [(slug, "build") for slug in slugs], age=90)
        reads = []
        with self.installed_runtime() as runtime:
            original = runtime["state_folder"]
            with patch.dict(runtime, state_folder=lambda definition: reads.append(definition) or original(definition)):
                runtime["working_cards"](str(root), str(root / "docs" / "dev"), datetime.now(timezone.utc), [])
        self.assertEqual(len(reads), 1)

    def test_a_commit_dated_after_the_first_stamp_forces_a_new_stamp_and_is_not_acted_on(self):
        self.install()
        sender, chief = "service-fixture", "chief-fixture"
        root = self.scratch_project("repo", [("one", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        policy = self.instance / "service-sender.json"
        self.write(policy, {"agent_id": sender})
        policy.chmod(0o600)
        calls, timeline = [], {}

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return timeline
            calls.append((recipient, args[4]))
            return {"agentId": recipient, "status": "queued", "activeTurnBehavior": "queue"}

        def deliver_all(runtime):
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)

        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            t = datetime.now(timezone.utc)
            runtime["stopped_work_step"](t)
            deliver_all(runtime)
            timeline.update(agentId=chief, items=[{"type": "tool_call", "name": "agent_message", "callId": "paseo-agent-message:m",
                                                   "agentMessage": {"sender": {"id": sender}, "text": calls[0][1]}}])
            original, native, state = runtime["now"], runtime["native_notice_id"], {"armed": False, "first": None, "commit": None}

            def found(*args):
                state["armed"] = True
                return native(*args)

            def racing_now():
                if not state["armed"]:
                    return original()
                if state["first"] is None:
                    state["first"] = original() - timedelta(seconds=20)
                    state["commit"] = state["first"] + timedelta(seconds=5)
                    self.edit_card(root, "one", None, "note\n", state["commit"])
                    return state["first"]
                return original()

            with patch.dict(runtime, now=racing_now, native_notice_id=found):
                deliver_all(runtime)
            notified = [row for row in self.notices() if row.get("status") == "notified"][-1]
            self.assertGreaterEqual(datetime.fromisoformat(notified["time"]), state["commit"])
            self.assertEqual(notified["card_rev"], self.revision(root, "one"))
            runtime["stopped_work_step"](t + timedelta(minutes=2))
            self.assertEqual([row for row in self.notices() if row.get("status") == "acted"], [])
            self.edit_card(root, "one", None, "more\n", datetime.now(timezone.utc) + timedelta(minutes=5))
            runtime["stopped_work_step"](t + timedelta(minutes=3))
            self.assertEqual([row["how"] for row in self.notices() if row.get("status") == "acted"], ["commit"])

    def test_the_acted_reason_for_an_archived_field_needs_a_transition_into_archived(self):
        self.install()
        root = self.scratch_project("project", [("plain", "build"), ("false-field", "build"), ("moved-in", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        t = datetime.now(timezone.utc)
        self.edit_card(root, "false-field", "status: build", "status: build\narchived: false", t - timedelta(minutes=80))
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](t)
            by_slug = {row["slug"]: row["id"] for row in self.stopped()}
            for slug, event_id in by_slug.items():
                self.notified(event_id, self.revision(root, slug))
            later = datetime.now(timezone.utc) + timedelta(minutes=5)
            self.edit_card(root, "plain", None, "note\n", later)
            self.edit_card(root, "false-field", None, "note\n", later)
            self.edit_card(root, "moved-in", "status: build", "status: build\narchived: 2026-12-09", later)
            runtime["stopped_work_step"](t + timedelta(minutes=2))
        rows = {row["slug"]: row["how"] for row in self.notices() if row.get("status") == "acted"}
        self.assertEqual(rows, {"plain": "commit", "false-field": "commit", "moved-in": "status"})

    def test_a_change_between_the_send_and_the_confirmed_delivery_is_not_acted_on(self):
        self.install()
        sender, chief = "service-fixture", "chief-fixture"
        root = self.scratch_project("repo", [("body", "build"), ("archived", "build"), ("removed", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        policy = self.instance / "service-sender.json"
        self.write(policy, {"agent_id": sender})
        policy.chmod(0o600)
        calls, timeline = [], {}

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return timeline
            calls.append((recipient, args[4]))
            return {"agentId": recipient, "status": "queued", "activeTurnBehavior": "queue"}

        def deliver_all(runtime):
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)

        acted = lambda: {row["slug"]: row["how"] for row in self.notices() if row.get("status") == "acted"}
        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            t = datetime.now(timezone.utc)
            runtime["stopped_work_step"](t)
            deliver_all(runtime)
            self.assertEqual(len(calls), 3)
            now_ = datetime.now(timezone.utc)
            self.edit_card(root, "body", None, "note\n", now_)
            self.leave(root, "archived", now_, archive=True)
            self.leave(root, "removed", now_)
            timeline.update(agentId=chief, items=[{"type": "tool_call", "name": "agent_message", "callId": "paseo-agent-message:m%d" % i,
                                                   "agentMessage": {"sender": {"id": sender}, "text": prompt}} for i, (_, prompt) in enumerate(calls)])
            deliver_all(runtime)
            runtime["stopped_work_step"](t + timedelta(minutes=1))
            self.assertEqual(acted(), {}, "changes made before the delivery was confirmed are not after it")
            self.edit_card(root, "body", None, "more\n", datetime.now(timezone.utc) + timedelta(minutes=5))
            runtime["stopped_work_step"](t + timedelta(minutes=2))
            self.assertEqual(acted(), {"body": "commit"})

    def test_a_notice_without_a_recorded_revision_reads_a_body_only_commit_as_commit(self):
        self.install()
        root = self.scratch_project("project", [("one", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        t = datetime.now(timezone.utc)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](t)
            self.edit_card(root, "one", "status: build", "status: verify", t)
            self.notified(self.stopped()[0]["id"])
            self.edit_card(root, "one", None, "note\n", datetime.now(timezone.utc) + timedelta(minutes=5))
            runtime["stopped_work_step"](t + timedelta(minutes=2))
        self.assertEqual([row["how"] for row in self.notices() if row.get("status") == "acted"], ["commit"])

    def test_the_acted_row_is_stamped_when_it_is_written_and_written_once(self):
        self.install()
        root = self.scratch_project("project", [("one", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        t = datetime.now(timezone.utc)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](t)
            event_id = self.stopped()[0]["id"]
            self.notified(event_id, self.revision(root, "one"))
            delivered = datetime.fromisoformat(self.notices()[-1]["time"])
            self.edit_card(root, "one", None, "note\n", datetime.now(timezone.utc) + timedelta(minutes=1))
            early = t - timedelta(hours=1)
            runtime["acted_step"](early)
            runtime["acted_step"](early)
            runtime["acted_step"](t + timedelta(minutes=3))
        rows = [row for row in self.notices() if row.get("status") == "acted"]
        self.assertEqual(len(rows), 1)
        self.assertGreater(datetime.fromisoformat(rows[0]["time"]), delivered)
        self.assertEqual(json.loads(self.cli("journal", "--all").splitlines()[0])["acted_how"], "commit")

    def test_a_waiting_card_raises_no_notice_until_its_time(self):
        self.install()
        root = self.scratch_project("project", [("held", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        t = datetime.now(timezone.utc)
        until = t + timedelta(hours=2)
        self.wait_on(root, "held", "a decision from the captain until " + until.isoformat())
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](t)
            runtime["stopped_work_step"](t + timedelta(minutes=90))
            self.assertEqual(self.stopped(), [])
            self.wait_on(root, "held", "no time given")
            runtime["stopped_work_step"](t + timedelta(minutes=91))
            self.assertEqual(len(self.stopped()), 1, "a waiting field that cannot be read holds nothing back")
            self.wait_on(root, "held", "a decision from the captain until " + until.isoformat())
            runtime["stopped_work_step"](t + timedelta(days=1))
            self.assertEqual(len(self.stopped()), 2, "an expired waiting no longer holds the card back")

    def test_a_queued_notice_is_dropped_when_its_card_starts_waiting(self):
        self.install()
        sender, chief = "service-fixture", "chief-fixture"
        root = self.scratch_project("repo", [("card", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        self.set_agents((chief, "idle", root))
        policy = self.instance / "service-sender.json"
        self.write(policy, {"agent_id": sender})
        policy.chmod(0o600)
        sent = []

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return {}
            sent.append(recipient)
            return {}

        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            runtime["stopped_work_step"](datetime.now(timezone.utc))
            self.wait_on(root, "card", "a review until " + (datetime.now(timezone.utc) + timedelta(days=1)).isoformat())
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)
        self.assertEqual(sent, [])
        self.assertIn("is waiting until", (self.instance / "state" / "alerts.log").read_text())

    def edit_card(self, root, slug, old, new, when):
        path = Path(json.loads((self.root / "spacedock.json").read_text())[str(root)]["paths"][slug])
        path.write_text(path.read_text().replace(old, new) if old else path.read_text() + new)
        self.git(root, "commit", "-qam", "edit " + slug, when=when)

    def leave(self, root, slug, when, archive=False):
        """Archive the card (move it under _archive) or remove it, in a commit made at `when`; Spacedock stops listing it."""
        status = self.root / "spacedock.json"
        configs = json.loads(status.read_text())
        data = configs[str(root)]
        data["entities"] = [c for c in data["entities"] if c["slug"] != slug]
        self.write(status, configs)
        path = Path(data["paths"][slug])
        card = path.parent if path.name == "index.md" else path
        if archive:
            (card.parent / "_archive").mkdir(exist_ok=True)
            card.rename(card.parent / "_archive" / card.name)
        elif card.is_dir():
            shutil.rmtree(card)
        else:
            card.unlink()
        self.git(root, "add", "-A")
        self.git(root, "commit", "-qm", "leave " + slug, when=when)

    def test_a_delivered_notice_is_journaled_acted_once_its_card_changes_after_the_delivery(self):
        self.install()
        root = self.scratch_project("project", [("one", "build"), ("two", "build"), ("three", "build"), ("four", "build"),
                                                ("five", "build"), ("six", "build"), ("seven", "build"), ("eight", "build"),
                                                ("nine", "build"), ("ten", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        t = datetime.now(timezone.utc)
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](t)
            by_slug = {row["slug"]: row["id"] for row in self.stopped()}
            self.assertEqual(len(by_slug), 10)
            acted = lambda: {row["id"]: row for row in self.notices() if row.get("status") == "acted"}
            until = (t + timedelta(days=2)).isoformat()
            # Changes made after the notice was queued and before it was delivered do not count.
            self.edit_card(root, "five", "status: build", "status: verify", t)
            self.card_fields(root, "five", status="verify")
            self.edit_card(root, "six", "status: build", "status: build\nwaiting: early until %s" % until, t)
            self.card_fields(root, "six", waiting="early until " + until)
            self.leave(root, "seven", t, archive=True)
            self.leave(root, "eight", t)
            for slug, event_id in by_slug.items():
                self.notified(event_id, self.revision(root, slug))
            runtime["stopped_work_step"](t + timedelta(minutes=2))
            self.assertEqual(acted(), {}, "a change before the delivery, or none, is not acted on")
            later = datetime.now(timezone.utc) + timedelta(minutes=5)
            self.edit_card(root, "one", None, "note\n", later)
            self.edit_card(root, "two", "status: build", "status: verify", later)
            self.card_fields(root, "two", status="verify")
            self.edit_card(root, "three", "status: build", "status: build\nwaiting: the captain until %s" % until, later)
            self.card_fields(root, "three", waiting="the captain until " + until)
            self.edit_card(root, "five", None, "note\n", later)
            self.leave(root, "nine", later, archive=True)
            self.leave(root, "ten", later)
            runtime["stopped_work_step"](t + timedelta(minutes=3))
            rows = acted()
            self.assertEqual({row["slug"]: row["how"] for row in rows.values()},
                             {"one": "commit", "two": "status", "three": "waiting", "five": "commit",
                              "nine": "status", "ten": "status"})
            self.assertEqual(rows[by_slug["one"]]["id"], by_slug["one"])
            runtime["stopped_work_step"](t + timedelta(minutes=4))
            self.assertEqual(len(acted()), 6, "an acted row is written once")
            events = {row["id"]: row for row in map(json.loads, self.cli("journal", "--all").splitlines())}
            self.assertEqual(events[by_slug["one"]]["acted_how"], "commit")
            self.assertNotIn("acted_at", events[by_slug["four"]])
            for slug in ("six", "seven", "eight"):
                self.assertNotIn("acted_at", events[by_slug[slug]], slug)

    def test_a_card_worktree_must_be_a_relative_registered_path_inside_the_project(self):
        self.install()
        root = self.scratch_project("project", [("good", "build"), ("up", "build"), ("absolute", "build"),
                                                ("unlisted", "build"), ("linked", "build")], age=90)
        (root / ".worktrees" / "unlisted-dir").mkdir()
        outside = self.root / "outside-tree"
        outside.mkdir()
        (root / ".worktrees" / "link").symlink_to(outside)
        self.card_fields(root, "up", worktree="../" + root.name + "/.worktrees/up")
        self.card_fields(root, "absolute", worktree=str(root / ".worktrees" / "absolute"))
        self.card_fields(root, "unlisted", worktree=".worktrees/unlisted-dir")
        self.card_fields(root, "linked", worktree=".worktrees/link")
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc))
        self.assertEqual([row["slug"] for row in self.stopped()], ["good"])
        self.assertIn("is not a registered worktree", (self.instance / "state" / "alerts.log").read_text())

    def test_a_watcher_pass_makes_no_github_call(self):
        self.install()
        counter = self.root / "gh-calls"
        gh = self.bin / "gh"
        gh.write_text("#!/bin/sh\necho \"$@\" >> %s\nexit 1\n" % counter)
        gh.chmod(0o700)
        root = self.scratch_project("project", [("stuck", "build")], age=90)
        self.set_agents(("chief", "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        with self.installed_runtime() as runtime:
            for minutes in (0, 1, 2):
                runtime["stopped_work_step"](datetime.now(timezone.utc) + timedelta(minutes=minutes))
        self.assertEqual(len(self.stopped()), 1)
        self.assertFalse(counter.exists())

    def test_a_fallback_notice_is_dropped_once_the_card_has_a_known_first_officer(self):
        self.install()
        sender = "watcher-service-fixture"
        root = self.scratch_project("project", [("stuck", "build")], age=45)
        tree = root / ".worktrees" / "stuck"
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "fallback-fo"}])
        calls = []

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return {}
            calls.append(recipient)
            return {}

        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            self.set_agents(("fallback-fo", "idle", self.root), ("card-fo", "idle", self.root))
            runtime["stopped_work_step"](datetime.now(timezone.utc))
            self.set_agents(("worker", "idle", tree, {"paseo.parent-agent-id": "card-fo", "task": "stuck"}),
                            ("fallback-fo", "idle", self.root), ("card-fo", "idle", self.root))
            runtime["stopped_work_step"](datetime.now(timezone.utc) + timedelta(minutes=1))
            policy = self.instance / "service-sender.json"
            self.write(policy, {"agent_id": sender})
            policy.chmod(0o600)
            for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                runtime["wake_notice"](SimpleNamespace(), sender, event_id)
        self.assertEqual(sorted(set(calls)), ["card-fo", "worker"])
        self.assertIn("STOPPED-WORK-DROPPED", (self.instance / "state" / "alerts.log").read_text())

    def test_a_wake_send_that_fails_or_is_uncertain_is_read_back_and_never_repeated(self):
        self.install()
        sender, chief = "watcher-service-fixture", "chief-agent"
        root = self.scratch_project("project", [("stuck", "build")], age=45)
        self.set_agents((chief, "idle", root))
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": chief}])
        calls, timeline = [], {}

        def cli(_options, verb, recipient, *args):
            if verb == "inspect":
                return {"Id": recipient, "Archived": False, "Status": "idle"}
            if verb == "logs":
                return timeline
            calls.append(args[4])
            return {}

        with self.installed_runtime() as runtime, patch.dict(runtime, sender_paseo=cli):
            runtime["stopped_work_step"](datetime.now(timezone.utc))
            policy = self.instance / "service-sender.json"
            self.write(policy, {"agent_id": sender})
            policy.chmod(0o600)
            for _ in range(3):
                for event_id in list(runtime["sender_pass"](SimpleNamespace(), sender)):
                    runtime["wake_notice"](SimpleNamespace(), sender, event_id)
        self.assertEqual(len(calls), 1)
        event = json.loads(self.cli("journal"))
        self.assertEqual(event["submission"]["result"], "uncertain")
        self.assertIsNone(event["notified_at"])

    def test_clean_install_and_update(self):
        first = self.install()
        self.assertTrue((self.prefix / "current" / "model-prices.json").is_file(), "the program's price table travels with it")
        self.assertIn("watcher last ran: NEVER", self.cli("list"))
        self.assertFalse((self.instance / "state").exists())
        self.assertEqual(first, self.install())
        source = self.root / "updated source"
        source.mkdir()
        for path in ("watcher", "seat_directory.py", "metrics.py", "model-prices.json", "install.py"):
            (source / path).write_bytes((PACKAGE / path).read_bytes())
        with (source / "watcher").open("a") as changed:
            changed.write("\n# update fixture\n")
        marker = self.instance / "retained"
        marker.write_bytes(b"private bytes\n")
        previous = (self.prefix / "current").readlink()
        self.assertNotEqual(self.install(source), first)
        self.assertNotEqual((self.prefix / "current").readlink(), previous)
        self.assertEqual(marker.read_bytes(), b"private bytes\n")
        self.assertIn("watcher last ran: NEVER", self.cli("list"))
        self.assertFalse((self.prefix / "current" / "retained").exists())
        self.assertFalse((self.prefix / "current" / "state").exists())

    def setup_provider(self, provider):
        session = f"native-{provider}"
        self.write(self.root / "agents" / "fixture" / "packet-holder.json",
                   {"persistence": {"provider": provider, "sessionId": session}})
        if provider == "codex":
            transcript = self.root / "codex" / "2026" / "01" / "01" / f"rollout-fixture-{session}.jsonl"
            usage = lambda n: {"payload": {"type": "token_count", "info": {"last_token_usage": {"total_tokens": n}}}}
            compaction = {"type": "compacted", "timestamp": stamp(90),
                          "payload": {"window_id": "native-event", "window_number": 1, "previous_window_id": "w0"}}
        else:
            transcript = self.root / "claude" / "fixture" / f"{session}.jsonl"
            usage = lambda n: {"type": "assistant", "message": {"usage": {"input_tokens": n, "output_tokens": 0}}}
            compaction = {"type": "system", "subtype": "compact_boundary", "uuid": "native-event",
                          "timestamp": stamp(90), "compactMetadata": {"preTokens": 700, "postTokens": 120}}
        transcript.parent.mkdir(parents=True)
        return session, transcript, usage, compaction

    def test_provider_continuity_from_installed_entry(self):
        for provider in ("claude", "codex"):
            with self.subTest(provider=provider):
                self.check_provider(provider)

    def check_provider(self, provider):
        self.install()
        session, transcript, usage, compaction = self.setup_provider(provider)
        transcript.write_text(json.dumps(usage(100)) + "\n")
        episode = self.note_dir / "episodes" / provider / "index.md"
        episode.parent.mkdir(parents=True)
        self.write(self.instance / "continuity.json",
                   {"episodes": str(episode.parents[1]), "episodes_base": str(self.note_dir)})
        note_ref = f"{provider}-note-v1.md"
        note = self.note_dir / note_ref
        sha = hashlib.sha256(NOTE.encode()).hexdigest()
        role_sha = hashlib.sha256(self.guide.read_bytes()).hexdigest()
        episode.write_text(f"---\nstatus: compaction\nrole: first-officer\nholder: packet-holder\n"
                           f"native-session: {session}\nnote-ref: {note_ref}\nnote-sha256: {sha}\n"
                           f"note-time: {stamp(60)}\nrole-ref: role.md\nrole-revision: fixture-v1\n"
                           f"role-files: '[\"role.md {role_sha}\"]'\n---\n")
        if self.log.exists():
            self.log.unlink()
        watch = self.cli("register", "packet-holder", "--alert-to", "seat", "--seat-role", "packet:fixture",
                         "--alert-on", "context", "--ctx-max", "1000").strip().splitlines()[-1]
        self.cli("tick")
        self.assertEqual(self.notices(), [])
        with transcript.open("a") as stream:
            stream.write(json.dumps(usage(950)) + "\n")
        self.cli("tick")
        self.cli("tick")
        first = self.notices()
        self.assertEqual(len(first), 1)
        self.assertEqual(first[0]["recipient"], "packet-holder")
        self.assertIn("five fields: goal, position, completed, next action or wait, and detail pointers", first[0]["message"])
        self.assertIn("Spacedock state branch", first[0]["message"])
        note.write_text(NOTE)
        with transcript.open("a") as stream:
            stream.write(json.dumps(compaction) + "\n")
        self.cli("tick")
        self.cli("tick")
        messages = self.notices()
        self.assertEqual(len(messages), 2)
        self.assertEqual(messages[1]["recipient"], first[0]["recipient"])
        prompt = messages[1]["message"]
        self.assertIn(f"Native {provider.title()} compaction", prompt)
        self.assertIn(NOTE, prompt)
        stem = self.instance / "state" / "continuity" / f"{session}-1-native-event"
        intent = json.loads(stem.with_suffix(".json").read_text())
        self.assertEqual(intent["note_sha256"], sha)
        readback = Path(str(stem) + ".readback.md")
        readback.write_text(f"WATCHER-COMPACTION {session} 1 native-event\nPending: review {note_ref} {sha}.\n")
        self.cli("tick")
        acknowledgement = json.loads(Path(str(stem) + ".readback.json").read_text())
        self.assertEqual(acknowledgement["status"], "readback present")
        self.assertIn(sha, readback.read_text())
        self.cli("stop", watch)

    def test_remote_idle_alert_survives_interrupted_observations(self):
        self.install()
        watch = self.cli("register", "packet-holder", "--host", "ssh://fixture.example",
                         "--alert-on", "idle", "--alert-to", "duty-holder").strip()
        observation = self.root / "observation.json"
        original = {"Status": "error", "UpdatedAt": stamp(10)}
        self.write(observation, original)
        self.cli("tick")
        self.assertEqual(len(self.notices()), 1)
        self.assertIn("acknowledged 1", self.cli("ack", watch, "idle"))

        self.write(observation, {"timeout": True})
        self.cli("tick")
        self.write(observation, original)
        self.cli("tick")
        self.assertEqual(len(self.notices()), 1, "a timeout must preserve the acknowledged episode")

        self.write(observation, dict(original, Status="running"))
        self.cli("tick")
        self.write(observation, original)
        self.cli("tick")
        self.assertEqual(len(self.notices()), 1, "an unchanged timestamp is the same episode")

        self.write(observation, dict(original, UpdatedAt=stamp(20)))
        self.cli("tick")
        self.assertEqual(len(self.notices()), 2)
        self.assertIn("acknowledged 1", self.cli("ack", watch, "idle"))
        self.write(observation, original)
        self.cli("tick")
        self.assertEqual(len(self.notices()), 2, "a stale observation must not alert")

    def watched(self, alert_to="duty-holder", status="running"):
        self.install()
        self.cli("register", "packet-holder", "--host", "ssh://fixture.example", "--alert-on", "idle", "--alert-to", alert_to)
        self.write(self.root / "observation.json", {"Status": status, "UpdatedAt": stamp(10)})

    @contextmanager
    def watcher_in_process(self):
        import contextlib, io
        program = self.prefix / "current" / "watcher"
        env = {**self.env, "WATCHER_CONFIG_DIR": str(self.instance)}
        with patch.dict(os.environ, env, clear=True), patch.object(sys, "path", [str(program.parent), *sys.path]), \
                contextlib.redirect_stdout(io.StringIO()):
            yield runpy.run_path(str(program))["finish_watch"].__globals__

    def one_watch_file(self):
        watch, = (self.instance / "state" / "watches").glob("*.json")
        return watch

    def test_a_wait_replaced_by_a_command_while_a_pass_is_out_survives_the_pass_save(self):
        """The seat's reproduction of 2026-12-02: a pass read the watch, a command replaced its wait, and the pass's
        save put the earlier wait back, so the new wait's looks and deadline were lost with no error."""
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the first build", "--id", "one", "--every", "5", "--box", "30",
                 "--task-minutes", "30")
        with self.watcher_in_process() as watcher:
            in_pass = watcher["load_watches"]()[0]   # the pass reads the watches
            watcher["remember_loaded"](in_pass)
            self.cli("unwait", "packet-holder", "--id", "one")   # then commands end the wait and register another
            self.cli("wait", "packet-holder", "--for", "the continuation", "--id", "two", "--every", "5", "--box", "10",
                     "--task-minutes", "10")
            by_command = json.loads(self.one_watch_file().read_text())
            w, = in_pass
            w["wait"]["looks"] = 3                              # what a pass does to the copy it read
            watcher["finish_watch"](w, None)                    # and the pass saves
        after = json.loads(self.one_watch_file().read_text())
        self.assertEqual(after["wait"], by_command["wait"], "the command's wait stands")
        self.assertEqual(after["wait"]["id"], "two")
        self.assertEqual(after["task_limit"], by_command["task_limit"], "and so does its task deadline")
        self.assertNotIn("_as_loaded", after)

    def test_a_wait_ended_by_a_command_while_a_pass_is_out_does_not_come_back(self):
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the first build", "--id", "one", "--every", "5", "--box", "30",
                 "--task-minutes", "30")
        with self.watcher_in_process() as watcher:
            in_pass = watcher["load_watches"]()[0]
            watcher["remember_loaded"](in_pass)
            self.cli("unwait", "packet-holder", "--id", "one")
            watcher["finish_watch"](in_pass[0], None)
        after = json.loads(self.one_watch_file().read_text())
        self.assertNotIn("wait", after)
        self.assertNotIn("task_limit", after)

    def test_with_no_command_in_between_the_pass_keeps_what_it_did_to_the_wait(self):
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the first build", "--id", "one", "--every", "5", "--box", "30")
        with self.watcher_in_process() as watcher:
            in_pass = watcher["load_watches"]()[0]
            watcher["remember_loaded"](in_pass)
            w, = in_pass
            w["wait"]["looks"] = 3
            w["wait"]["last_look"] = "2026-01-01T00:00:10Z"
            watcher["finish_watch"](w, None)
        after = json.loads(self.one_watch_file().read_text())
        self.assertEqual((after["wait"]["id"], after["wait"]["looks"], after["wait"]["last_look"]), ("one", 3, "2026-01-01T00:00:10Z"))

    def command_in_the_window(self, *args, setup=None):
        """Run `finish_watch` in-process with a real watcher command started as a second process once the pass has
        re-read the file and before it saves. Returns (command exited inside the window, the file after)."""
        import time
        with self.watcher_in_process() as watcher:
            in_pass = watcher["load_watches"]()[0]
            watcher["remember_loaded"](in_pass)
            w, = in_pass
            w["last_obs"] = "written by the pass"
            real_keep, seen = watcher["keep_acks"], {}

            def keep_then_let_a_command_run(x):
                real_keep(x)
                proc = subprocess.Popen([str(self.prefix / "watcher"), *args], cwd=self.root, env=self.env,
                                        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
                seen["proc"] = proc
                deadline = time.monotonic() + 3
                while proc.poll() is None and time.monotonic() < deadline:
                    time.sleep(0.05)
                seen["done_in_window"] = proc.poll() is not None

            watcher["keep_acks"] = keep_then_let_a_command_run
            watcher["finish_watch"](w, None)
        out, err = seen["proc"].communicate(timeout=10)
        self.assertEqual(seen["proc"].returncode, 0, out + err)
        return seen["done_in_window"], json.loads(self.one_watch_file().read_text())

    def test_a_wait_written_after_the_pass_re_read_and_before_its_save_waits_for_the_save_and_stands(self):
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the first build", "--id", "one", "--every", "5", "--box", "30",
                 "--task-minutes", "30")
        done, after = self.command_in_the_window("wait", "packet-holder", "--for", "the continuation", "--id", "two",
                                                 "--every", "5", "--box", "10", "--task-minutes", "10")
        self.assertFalse(done, "the command must wait for the pass's lock")
        self.assertEqual(after["wait"]["id"], "two")
        self.assertEqual(after["task_limit"]["id"], "two")
        self.assertEqual(after["last_obs"], "written by the pass", "the command saved on top of the pass's save")
        self.assertNotIn("_as_loaded", after)

    def test_a_wait_ended_after_the_pass_re_read_and_before_its_save_does_not_come_back(self):
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the first build", "--id", "one", "--every", "5", "--box", "30",
                 "--task-minutes", "30")
        done, after = self.command_in_the_window("unwait", "packet-holder", "--id", "one")
        self.assertFalse(done, "the command must wait for the pass's lock")
        self.assertNotIn("wait", after)
        self.assertNotIn("task_limit", after)
        self.assertEqual(after["last_obs"], "written by the pass")

    def test_a_watch_lock_file_is_not_a_watch_and_not_a_bad_file(self):
        self.watched()
        self.cli("wait", "packet-holder", "--for", "x", "--id", "one", "--every", "5", "--box", "30")
        self.assertTrue(list((self.instance / "state" / "watches").glob("*.lock")))
        with self.watcher_in_process() as watcher:
            good, bad, err = watcher["load_watches"]()
        self.assertEqual((len(good), bad, err), (1, [], None))

    def test_a_pass_that_cannot_take_the_watch_lock_writes_nothing_and_says_so(self):
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the first build", "--id", "one", "--every", "5", "--box", "30",
                 "--task-minutes", "30")
        watch = self.one_watch_file()
        with self.watcher_in_process() as watcher:
            in_pass = watcher["load_watches"]()[0]
            watcher["remember_loaded"](in_pass)
            self.cli("unwait", "packet-holder", "--id", "one")
            self.cli("wait", "packet-holder", "--for", "the continuation", "--id", "two", "--every", "5", "--box", "10",
                     "--task-minutes", "10")
            by_command = watch.read_bytes()
            lock = watch.with_suffix(".lock")
            lock.unlink()
            lock.mkdir()                      # the lock can no longer be opened
            w, = in_pass
            w["last_obs"] = "written by the pass"
            raised = watcher["finish_watch"](w, None)
        self.assertEqual(raised, "WatchLockUnavailable", "the pass's result names the watch it did not write")
        self.assertEqual(watch.read_bytes(), by_command, "what the command committed stands, byte for byte")
        self.assertIn("not written: its lock could not be taken", (self.instance / "state" / "alerts.log").read_text())

    def test_a_wait_that_registers_nothing_fails_and_says_so(self):
        import argparse
        self.watched()
        watch = self.one_watch_file()
        with self.watcher_in_process() as watcher:
            stale = watcher["wait_targets"]("packet-holder")       # read while the watch is active
            self.cli("stop", watch.stem, "--reason", "stopped meanwhile")
            watcher["wait_targets"] = lambda prefix, host=None: stale
            with self.assertRaises(SystemExit) as refused:
                watcher["cmd_wait"](argparse.Namespace(target="packet-holder", what="a build", id="one", every=5.0, box=15.0,
                                                       task_minutes=None))
        self.assertIn("no longer active; nothing was registered", str(refused.exception.code))
        self.assertNotIn("wait", json.loads(watch.read_text()))

    def time_up(self):
        return [send for send in self.notices() if "condition time-up" in send["message"]]

    def test_the_tasks_minutes_running_out_alert_once_whatever_the_first_officer_is_doing(self):
        """docs/adr/0148: the task's deadline is its own condition, apart from an overdue look, which is told only of a
        stopped target."""
        import time
        for route, alert_to in (("the seat route", "duty-holder"), ("the direct route", "packet-holder")):
            for status in ("running", "idle"):
                with self.subTest(route=route, status=status):
                    self.setUp()
                    self.watched(alert_to, status)
                    self.cli("wait", "packet-holder", "--for", "the build of task t", "--id", "implementation-1", "--every", "5", "--box", "15",
                             "--task-minutes", "0.02")
                    time.sleep(2.5)
                    self.cli("tick")
                    self.cli("tick")
                    sent = self.time_up()
                    self.assertEqual(len(sent), 1, self.notices())
                    self.assertEqual(sent[0]["recipient"], alert_to)
                    self.assertIn("the task's approved minutes ran out", sent[0]["message"])
                    self.assertIn("the worker is left running", sent[0]["message"])

    def test_an_earlier_box_is_not_the_tasks_deadline(self):
        import time
        self.watched(status="idle")
        self.cli("wait", "packet-holder", "--for", "the build of task t", "--id", "implementation-1", "--every", "0.01", "--box", "0.02",
                 "--task-minutes", "30")
        time.sleep(2.5)
        self.cli("tick")
        self.assertEqual(self.time_up(), [], "the wait's own box has passed; the task's minutes have not")
        self.assertTrue(any("condition waiting" in send["message"] for send in self.notices()), "the overdue look is told as itself")

    def test_another_wait_on_the_same_first_officer_leaves_the_tasks_deadline_standing(self):
        import time
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the build of task t", "--id", "implementation-1", "--every", "5", "--box", "15",
                 "--task-minutes", "0.02")
        self.cli("wait", "packet-holder", "--for", "a reply from the seat", "--id", "seat-reply", "--every", "5", "--box", "15")
        self.assertIn("task-deadline=", self.cli("list"))
        self.cli("unwait", "packet-holder", "--id", "seat-reply")
        time.sleep(2.5)
        self.cli("tick")
        self.assertEqual(len(self.time_up()), 1, "an unrelated wait, registered and ended, does not drop the deadline")

    def test_the_workers_return_and_an_ordinary_wait_send_no_time_up(self):
        import time
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the build of task t", "--id", "implementation-1", "--every", "5", "--box", "15",
                 "--task-minutes", "0.02")
        self.cli("wait", "packet-holder", "--for", "a reply from the seat", "--id", "seat-reply", "--every", "5", "--box", "15")
        self.assertIn("task deadline implementation-1 ended", self.cli("unwait", "packet-holder", "--id", "implementation-1"))
        time.sleep(2.5)
        self.cli("tick")
        self.assertEqual(self.time_up(), [], "its worker came back: the deadline is cleared though another wait is open")
        self.cli("unwait", "packet-holder", "--id", "seat-reply")
        self.cli("wait", "packet-holder", "--for", "a report", "--id", "report-1", "--every", "0.01", "--box", "0.02")
        time.sleep(2.5)
        self.cli("tick")
        self.assertEqual(self.time_up(), [], "an ordinary wait past its box says nothing of a task's minutes")
        self.cli("wait", "packet-holder", "--for", "x", "--id", "x-1", "--every", "1", "--box", "2", "--task-minutes", "0", code=1)

    def test_a_bare_unwait_ends_the_open_wait_and_leaves_another_workers_deadline(self):
        import time
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the build of task t", "--id", "implementation-1", "--every", "5", "--box", "15",
                 "--task-minutes", "0.04")
        self.cli("wait", "packet-holder", "--for", "a reply from the seat", "--id", "seat-reply", "--every", "5", "--box", "15")
        out = self.cli("unwait", "packet-holder")
        self.assertIn("wait seat-reply ended", out)
        self.assertNotIn("task deadline", out, "a bare unwait ends the wait that is open, not another worker's deadline")
        self.assertIn("DEADLINE", self.cli("list"), "the standing deadline is shown though no wait is open")
        self.cli("unwait", "packet-holder", code=1)
        time.sleep(3.5)
        self.cli("tick")
        self.assertEqual(len(self.time_up()), 1, "worker implementation-1 is still out: its deadline alerts")
        self.assertIn("task deadline implementation-1 ended", self.cli("unwait", "packet-holder", "--id", "implementation-1"))

    def test_a_bare_unwait_of_the_workers_own_wait_ends_its_deadline(self):
        import time
        self.watched()
        self.cli("wait", "packet-holder", "--for", "the build of task t", "--id", "implementation-1", "--every", "5", "--box", "15",
                 "--task-minutes", "0.02")
        out = self.cli("unwait", "packet-holder")
        self.assertIn("task deadline implementation-1 ended", out)
        time.sleep(2.5)
        self.cli("tick")
        self.assertEqual(self.time_up(), [])

    def test_the_same_dispatch_registered_again_keeps_its_deadline_and_is_told_once(self):
        import time
        register = lambda minutes: self.cli("wait", "packet-holder", "--for", "the build of task t", "--id", "implementation-1", "--every", "5",
                                            "--box", "15", "--task-minutes", minutes)
        deadline = lambda text: re.search(r"task-deadline=(\S+)", text).group(1)
        self.watched()
        first = deadline(register("0.05"))
        time.sleep(2)
        self.assertEqual(deadline(register("0.05")), first, "the identical registration does not move the deadline")
        time.sleep(2.5)
        self.cli("tick")
        self.assertEqual(len(self.time_up()), 1, "told at the original time")
        register("0.05")
        self.cli("tick")
        self.assertEqual(len(self.time_up()), 1, "registering again after the notice, with no new dispatch, tells nothing more")
        later = deadline(self.cli("wait", "packet-holder", "--for", "the second build", "--id", "implementation-2", "--every", "5", "--box", "15",
                                  "--task-minutes", "30"))
        self.assertNotEqual(later, first, "a fresh dispatch has its own deadline")

    def test_a_watch_alerts_once_on_context_at_ninety_whatever_the_provider_and_whatever_levels_it_was_given(self):
        # blocks: a notice at 60 percent, asking for a continuity note while most of the window is free, and a line that
        # differs by provider; his words: one line, 90, for both
        for provider in ("claude", "codex"):
            with self.subTest(provider=provider):
                self.install()
                _, transcript, usage, _ = self.setup_provider(provider)
                transcript.write_text(json.dumps(usage(100)) + "\n")
                if self.log.exists():
                    self.log.unlink()
                for stale in ((), ("--levels", "60,88"), ("--ctx-pct", "88"), ("--ctx-pct", "60")):
                    watch = self.cli("register", "packet-holder", "--alert-to", "seat", "--seat-role", "packet:fixture",
                                     "--alert-on", "context", "--ctx-max", "1000", *stale).strip().splitlines()[-1]
                    saved = json.loads((self.instance / "state" / "watches" / f"{watch}.json").read_text())
                    self.assertEqual(saved["ctx_pct"], 90, stale)
                    self.assertNotIn("levels", saved, stale)
                    self.cli("stop", watch)
                watch = self.cli("register", "packet-holder", "--alert-to", "seat", "--seat-role", "packet:fixture",
                                 "--alert-on", "context", "--ctx-max", "1000").strip().splitlines()[-1]
                path = self.instance / "state" / "watches" / f"{watch}.json"
                inherited = json.loads(path.read_text())
                inherited.update({"levels": [60, 88], "levels_state": {}, "ctx_pct": 88})
                path.write_text(json.dumps(inherited))
                plain = self.cli("register", "packet-holder", "--alert-to", "seat", "--seat-role", "packet:fixture",
                                 "--alert-on", "context", "--ctx-max", "1000").strip().splitlines()[-1]
                plain_path = self.instance / "state" / "watches" / f"{plain}.json"
                plain_path.write_text(json.dumps({**json.loads(plain_path.read_text()), "ctx_pct": 88}))
                for used in (650, 880, 895):
                    with transcript.open("a") as stream:
                        stream.write(json.dumps(usage(used)) + "\n")
                    self.cli("tick")
                    self.cli("tick")
                    self.assertEqual(self.notices(), [], f"nothing is sent at {used} of 1000")
                after = json.loads(path.read_text())
                self.assertEqual((after["ctx_pct"], "levels" in after), (90, False), "the inherited levels are retired where the watch is read")
                with transcript.open("a") as stream:
                    stream.write(json.dumps(usage(910)) + "\n")
                self.cli("tick")
                self.cli("tick")
                self.cli("tick")
                self.assertEqual(json.loads(plain_path.read_text())["ctx_pct"], 90, "a saved plain 88 is the one line too")
                self.assertTrue(self.notices(), "the line is crossed at 91 percent")
                self.tearDown()
                self.setUp()

    def test_a_token_line_governs_a_codex_watch_bound_to_no_role(self):
        # blocks: a Codex watch registered on a count of tokens, bound to no seat role, that says nothing at that count
        # and then asks for a note at the percentage line instead
        self.install()
        _, transcript, usage, _ = self.setup_provider("codex")
        transcript.write_text(json.dumps(usage(599)) + "\n")
        if self.log.exists():
            self.log.unlink()
        self.cli("register", "packet-holder", "--alert-to", "seat", "--alert-on", "context", "--ctx-tokens", "600")
        self.cli("tick")
        self.assertEqual(self.notices(), [], "below the count")
        counts = []
        for used in (600, 600, 900000):
            with transcript.open("a") as stream:
                stream.write(json.dumps(usage(used)) + "\n")
            self.cli("tick")
            counts.append(len(self.notices()))
        self.assertEqual(counts, [1, 1, 1], "one alert at the count, none again, and none at the percentage line")
        self.assertNotIn("90%", self.notices()[0]["message"])

    def test_current_holder_is_read_and_stale_watch_is_suppressed(self):
        self.install()
        for name in ("chief", "on-duty", "packet:fixture"):
            self.assertEqual(json.loads(self.cli("intake", "role", name)), self.directory["roles"][name])
        _, transcript, usage, _ = self.setup_provider("codex")
        transcript.write_text(json.dumps(usage(950)) + "\n")
        watch = self.cli("register", "packet-holder", "--alert-to", "seat", "--seat-role", "packet:fixture",
                         "--alert-on", "context", "--ctx-max", "1000").strip()
        prior, next_ = self.root / "former.json", self.root / "successor.json"
        self.write(prior, self.target)
        self.write(next_, {**self.successor, "parent": None})
        action = ("intake", "promote", "packet:fixture", "--generation", "1", "--former", prior,
                  "--successor-readback", next_, "--checkpoint", "checkpoint-v1")
        self.cli(*action, code=1)
        self.write(next_, self.successor)
        current = json.loads(self.cli(*action))
        self.assertEqual(current["holder"], self.successor)
        self.assertEqual(current["conversation_url"], self.successor["conversation_url"])
        self.cli(*action, code=1)
        self.cli("tick")
        self.assertEqual(self.notices(), [])
        state = json.loads((self.instance / "state" / "watches" / f"{watch}.json").read_text())
        self.assertEqual(state["stop_reason"], "seat-holder-changed")

    def test_a_retired_domain_deputy_row_stays_readable_and_acts_on_nothing(self):
        self.install()
        _, transcript, usage, _ = self.setup_provider("codex")
        transcript.write_text(json.dumps(usage(950)) + "\n")
        context = ("--alert-on", "context", "--ctx-max", "1000")
        old = self.cli("register", "packet-holder", "--alert-to", "seat", "--seat-role", "packet:fixture",
                       *context).strip()
        saved = self.instance / "state" / "watches" / f"{old}.json"
        self.write(saved, {**json.loads(saved.read_text()), "seat_role": "domain-deputy:fixture"})
        retired = role(self.target, "deputy-grant", self.successor)
        self.directory["roles"]["domain-deputy:fixture"] = retired
        self.directory["roles"]["packet:fixture"]["parent_role"] = "domain-deputy:fixture"
        self.write(self.intake / "intake.json", self.directory)

        self.assertEqual(json.loads(self.cli("intake", "role", "domain-deputy:fixture")), retired)
        refused = self.command(self.prefix / "watcher", "register", "packet-holder", "--alert-to", "seat",
                               "--seat-role", "domain-deputy:fixture", *context, code=1)
        self.assertIn("retired role", refused.stderr)
        prior, next_ = self.root / "former.json", self.root / "successor.json"
        self.write(prior, self.target)
        self.write(next_, self.successor)
        for name in ("domain-deputy:fixture", "packet:fixture"):
            refused = self.command(self.prefix / "watcher", "intake", "promote", name, "--generation", "1",
                                   "--former", prior, "--successor-readback", next_,
                                   "--checkpoint", "checkpoint-v1", code=1)
            self.assertIn("retired role", refused.stderr)
        self.assertEqual(json.loads((self.intake / "intake.json").read_text()), self.directory)

        kept = self.cli("register", "packet-holder", "--alert-to", "seat", "--seat-role", "packet:fixture",
                        "--alert-on", "idle").strip()
        self.write(self.root / "observation.json", {"Status": "error", "UpdatedAt": stamp(10)})
        self.cli("tick")
        self.assertEqual(json.loads(saved.read_text())["stop_reason"], "role-retired")
        self.assertEqual([send["recipient"] for send in self.notices()], ["chief-holder"])
        self.assertIn(kept, self.notices()[0]["message"])
        self.cli("tick")
        self.assertEqual(len(self.notices()), 1)

        del self.directory["roles"]["packet:fixture"]["parent_role"]
        self.write(self.intake / "intake.json", self.directory)
        self.write(next_, self.successor)
        current = json.loads(self.cli("intake", "promote", "packet:fixture", "--generation", "1", "--former", prior,
                                      "--successor-readback", next_, "--checkpoint", "checkpoint-v1"))
        self.assertEqual(current["holder"], self.successor)
        self.cli("register", "duty-holder", "--alert-to", "seat", "--seat-role", "on-duty", "--alert-on", "idle")

    def test_cutover_from_a_domain_deputy_settles_reroutes_and_adopts_once(self):
        self.install()
        idle = ("--alert-on", "idle")
        role_watch = ("register", "packet-holder", "--alert-to", "seat", "--seat-role", "packet:fixture", *idle)
        ended = self.cli("register", "packet-holder", "--alert-to", "duty-holder", "--seat-role",
                         "packet:fixture", "--alert-on", "permission").strip()
        watch = self.cli(*role_watch).strip()
        saved = self.instance / "state" / "watches" / f"{ended}.json"
        retry = {"cond": "expired", "detail": "watch reached its end time", "name": "packet-holder", "ticks": 1}
        self.write(saved, {**json.loads(saved.read_text()), "seat_role": "domain-deputy:fixture",
                           "status": "stopped", "stop_reason": "expired", "end_retry": retry})
        deputy = actor("deputy-holder", self.target["parent"])
        self.directory["roles"]["domain-deputy:fixture"] = role(deputy, "deputy-grant")
        former_parent = {"server_id": deputy["server_id"], "agent_id": deputy["agent_id"]}
        self.directory["roles"]["packet:fixture"]["holder"] = {**self.target, "parent": former_parent}
        self.write(self.intake / "intake.json", self.directory)
        self.write(self.root / "observation.json", {"Status": "error", "UpdatedAt": stamp(10)})

        self.cli("tick")
        settled = json.loads(saved.read_text())
        self.assertNotIn("end_retry", settled)
        self.assertEqual({**retry, "reason": "role-retired"},
                         {key: value for key, value in settled["end_retry_settled"].items() if key != "settled_at"})
        self.assertEqual([send["recipient"] for send in self.notices()], ["chief-holder"])
        self.assertIn(watch, self.notices()[0]["message"])

        prior, next_ = self.root / "former.json", self.root / "successor.json"
        self.write(prior, {**self.target, "parent": former_parent})
        self.write(next_, {**self.successor, "parent": former_parent})
        promote = ("intake", "promote", "packet:fixture", "--generation", "1", "--former", prior,
                   "--successor-readback", next_, "--checkpoint", "checkpoint-v1")
        refused = self.command(self.prefix / "watcher", *promote, code=1)
        self.assertIn("run intake adopt first", refused.stderr)

        route = {"role": "packet:fixture", "holder": "packet-holder", "generation": 1,
                 "alerts_to": {"agent_id": "chief-holder", "host": "local"},
                 "chief": "chief-holder", "to_chief": True}
        explicit = self.cli("register", "packet-holder", "--alert-to", "duty-holder", "--seat-role",
                            "packet:fixture", "--alert-on", "permission").strip()

        def read_route():
            seen = json.loads(self.cli("intake", "route", "packet:fixture"))
            watches = {row["id"]: (row["alerts_to"], row["alerts_to_host"]) for row in seen.pop("active_watches")}
            self.assertEqual(seen, route)
            return watches
        both = {watch: ("chief-holder", "local"), explicit: ("duty-holder", "local")}
        self.assertEqual(read_route(), both)
        adopted = json.loads(self.cli("intake", "adopt", "packet:fixture"))
        self.assertEqual(adopted["holder"]["parent"], self.target["parent"])
        self.assertEqual(adopted["parent_role"], "chief")
        self.assertEqual(adopted["adopted_from"], {"parent": former_parent, "parent_role": None})
        self.assertEqual(adopted["generation"], 1)
        stored = (self.intake / "intake.json").read_text()
        self.assertEqual(json.loads(self.cli("intake", "adopt", "packet:fixture")), adopted)
        self.assertEqual((self.intake / "intake.json").read_text(), stored)
        self.assertEqual(json.loads(stored)["roles"]["domain-deputy:fixture"],
                         self.directory["roles"]["domain-deputy:fixture"])

        self.assertEqual(read_route(), both)
        renewed = self.cli(*role_watch, "--hours", "12").strip()
        self.assertNotEqual(renewed, watch, "register keeps its own meaning: a new watch, here the renewal")
        self.cli("stop", renewed)
        self.assertEqual(read_route(), both)
        self.cli("tick")
        self.assertEqual(len(self.notices()), 1, "one watch, one notice for the same idle episode")
        self.write(prior, adopted["holder"])
        self.write(next_, self.successor)
        self.assertEqual(json.loads(self.cli(*promote))["holder"], self.successor)

    def test_a_parent_that_also_holds_a_live_role_is_left_alone(self):
        self.install()
        self.directory["roles"]["domain-deputy:fixture"] = role(self.duty, "deputy-grant")
        duty = {"server_id": self.duty["server_id"], "agent_id": self.duty["agent_id"]}
        self.directory["roles"]["packet:fixture"]["holder"] = {**self.target, "parent": duty}
        self.directory["roles"]["custom:fixture"] = role({**self.successor, "parent": duty}, "custom-grant")
        officer = {**self.target, "parent": duty}
        self.directory["roles"]["first-officer:fixture"] = role(officer, "officer-grant", {**self.successor, "parent": duty})
        self.write(self.intake / "intake.json", self.directory)
        stored = (self.intake / "intake.json").read_text()
        for name in ("packet:fixture", "custom:fixture"):
            seen = json.loads(self.cli("intake", "route", name))
            self.assertEqual((seen["alerts_to"]["agent_id"], seen["to_chief"]), ("duty-holder", False))
            self.assertEqual(json.loads(self.cli("intake", "adopt", name)), self.directory["roles"][name])
        self.assertEqual((self.intake / "intake.json").read_text(), stored)

        watch = self.cli("register", "packet-holder", "--alert-to", "seat", "--seat-role", "first-officer:fixture",
                         "--alert-on", "idle").strip()
        self.write(self.root / "observation.json", {"Status": "error", "UpdatedAt": stamp(10)})
        self.cli("tick")
        self.assertEqual([send["recipient"] for send in self.notices()], ["chief-holder"])
        prior, next_ = self.root / "former.json", self.root / "successor.json"
        self.write(prior, officer)
        self.write(next_, {**self.successor, "parent": duty})
        refused = self.command(self.prefix / "watcher", "intake", "promote", "first-officer:fixture", "--generation",
                               "1", "--former", prior, "--successor-readback", next_, "--checkpoint",
                               "checkpoint-v1", code=1)
        self.assertIn("run intake adopt first", refused.stderr)
        adopted = json.loads(self.cli("intake", "adopt", "first-officer:fixture"))
        self.assertEqual((adopted["holder"]["parent"]["agent_id"], adopted["parent_role"]), ("chief-holder", "chief"))
        self.assertEqual(adopted["adopted_from"], {"parent": duty, "parent_role": None})
        seen = json.loads(self.cli("intake", "route", "first-officer:fixture"))
        self.assertEqual((seen["to_chief"], [row["id"] for row in seen["active_watches"]]), (True, [watch]))

        named = json.loads(self.cli("intake", "adopt", "packet:fixture", "--first-officer"))
        self.assertEqual(named["holder"]["parent"]["agent_id"], "chief-holder")
        self.assertTrue(json.loads(self.cli("intake", "route", "packet:fixture"))["to_chief"])
        after = json.loads((self.intake / "intake.json").read_text())["roles"]
        self.assertEqual(after["custom:fixture"], self.directory["roles"]["custom:fixture"])
        self.assertEqual(after["on-duty"], self.directory["roles"]["on-duty"])

    def test_intake_times_answers_and_authority(self):
        self.install()
        past = datetime.now(timezone.utc) - timedelta(minutes=5)
        present, checked = past.isoformat(), (past + timedelta(minutes=4)).isoformat()
        early = (past + timedelta(minutes=1)).isoformat()
        questions = self.directory["questions"]
        for key in ("timeout", "early", "race", "reserved", "unknown", "undelivered", "before-deadline"):
            check = {"id": key, "at": checked, "state": "absent"}
            questions[key] = {"presented_to_kent_at": present, "authority": "routine", "grant": "written-grant",
                              "answer_check": check}
        questions["reserved"]["authority"] = "captain"
        questions["unknown"]["answer_check"]["state"] = "unobservable"
        questions["undelivered"]["presented_to_kent_at"] = None
        questions["before-deadline"]["presented_to_kent_at"] = (past + timedelta(minutes=4)).isoformat()
        questions["early"]["answer_check"].update(state="answered", answered_at=early, source="direct-answer")
        self.write(self.intake / "intake.json", self.directory)
        self.cli("tick")
        self.cli("tick")
        self.assertEqual(len(self.notices()), 3)
        for key in ("timeout", "race", "reserved"):
            self.assertEqual(sum(f"question {key} " in row["message"] for row in self.notices()), 1)
        self.assertTrue(all(row["recipient"] == "duty-holder" for row in self.notices()))
        stored = json.loads((self.intake / "intake.json").read_text())
        stored["questions"]["race"]["answer_check"].update(state="answered", answered_at=checked,
                                                            source="reply-before-action")
        self.write(self.intake / "intake.json", stored)
        for key in ("timeout", "early", "race", "reserved", "unknown", "undelivered", "before-deadline"):
            check = self.root / "check.json"
            self.write(check, {"id": key, "state": "absent", "at": checked})
            args = ("intake", "decide", key, "--answer-check", check, "--grant", "written-grant",
                    "--decision", "routine disposition")
            if key in ("reserved", "unknown", "undelivered", "before-deadline"):
                self.cli(*args, code=1)
                continue
            resolution = json.loads(self.cli(*args))
            self.assertEqual(resolution["id"], key)
            self.assertEqual(json.loads(self.cli(*args)), resolution)
            if key == "timeout":
                self.assertEqual(resolution["kind"], "delegated")
                self.assertEqual(resolution["grant"], "written-grant")
                self.assertEqual(resolution["signer"], self.duty)
            else:
                self.assertEqual(resolution["kind"], "captain-answer")
                self.assertNotIn("signer", resolution)

        later = datetime.now(timezone.utc)
        self.write(check, {"id": "timeout", "state": "answered", "at": later.isoformat(),
                           "answered_at": later.isoformat(), "source": "later-first-hand-reply"})
        args = ("intake", "decide", "timeout", "--answer-check", check)
        self.assertEqual(self.cli(*args), self.cli(*args))
        saved = json.loads((self.intake / "intake.json").read_text())["questions"]["timeout"]
        self.assertEqual(saved["resolution"]["kind"], "delegated")
        self.assertEqual([row["source"] for row in saved["subsequent_rulings"]], ["later-first-hand-reply"])

    def test_intake_preserves_the_optional_duty_route(self):
        self.install()
        del self.directory["roles"]["on-duty"]
        past = datetime.now(timezone.utc) - timedelta(minutes=5)
        self.directory["questions"]["old-question"] = {
            "authority": "routine", "grant": "packet-grant", "presented_to_kent_at": past.isoformat(),
            "answer_check": {"id": "old-question", "state": "absent",
                             "at": (past + timedelta(minutes=4)).isoformat()},
        }
        self.write(self.intake / "intake.json", self.directory)
        self.cli("tick")
        self.cli("tick")
        self.assertEqual([send["recipient"] for send in self.notices()], ["chief-holder"])

        check = self.root / "check.json"
        args = ("intake", "decide", "old-question", "--answer-check", check)
        current = datetime.now(timezone.utc).isoformat()
        self.write(check, {"id": "old-question", "at": current, "state": "absent"})
        self.env["PASEO_AGENT_ID"] = "chief-holder"
        self.cli(*args, "--grant", "packet-grant", "--decision", "unsigned", code=1)

        self.write(check, {"id": "old-question", "at": current, "state": "answered",
                           "answered_at": current, "source": "direct-answer"})
        self.env["PASEO_AGENT_ID"] = "duty-holder"
        self.cli(*args, code=1)
        self.env["PASEO_AGENT_ID"] = "chief-holder"
        result = json.loads(self.cli(*args))
        self.assertEqual(result["kind"], "captain-answer")
        self.assertEqual(result["recorded_by"], self.chief)
        self.assertEqual(json.loads(self.cli(*args)), result)
        self.cli("tick")
        self.assertEqual(len(self.notices()), 1)

    PROGRESS_STUB = """\
import json, os, pathlib, re, sys
raw = sys.argv[1:]
words = raw[:2] if raw[0] in ('ticket', 'question', 'deliverable', 'activity') else raw[:1]
opts, pos, rest, bare = [], [], raw[len(words):], False
for i, a in enumerate(rest):
    if bare:
        pos.append(a)
    elif a == '--':
        bare = True
    elif a.startswith('-') and a.split('=', 1)[0] not in ('--estimate', '--status', '--recommend', '--background', '--note', '--item-label', '--kind'):
        print('Unknown option ' + a)
        sys.exit(1)
    elif a.startswith('--') and '=' in a:
        opts += a.split('=', 1)
    elif a.startswith('--'):
        opts.append(a)
    elif i and rest[i - 1].startswith('--') and '=' not in rest[i - 1] and rest[i - 1] != '--':
        opts.append(a)
    else:
        pos.append(a)
args = words + pos + opts
directory = os.path.realpath(os.getcwd())
while not os.path.exists(os.path.join(directory, '.git')) and os.path.dirname(directory) != directory:
    directory = os.path.dirname(directory)
store = pathlib.Path(os.environ['FIXTURE_PROGRESS']) / (re.sub(r'\\W', '_', directory) + ('' if os.environ.get('PASEO_WORKSPACE_ID') in (None, os.environ.get('FIXTURE_MAIN_WS')) else '@' + os.environ['PASEO_WORKSPACE_ID']))
store.parent.mkdir(parents=True, exist_ok=True)
data = json.loads(store.read_text()) if store.exists() else {'tickets': {}, 'questions': {}, 'n': 0, 'finished': False, 'calls': [], 'leaks': []}
data['calls'].append(args)
data['leaks'] += [k for k in ('PASEO_AGENT_ID', 'PASEO_AGENT_CWD') if os.environ.get(k)]
workspace = os.environ.get('PASEO_WORKSPACE_ID')
data.setdefault('workspaces', []).append(workspace)
import hashlib
folder = pathlib.Path(os.environ['HOME']) / '.local' / 'state' / 'paseo-progress' / ('%s-%s' % (os.path.basename(directory), hashlib.sha1(directory.encode()).hexdigest()[:8]))
def record(event):
    folder.mkdir(parents=True, exist_ok=True)
    if workspace:
        event['ws'] = workspace
    with open(folder / 'progress.jsonl', 'a') as f:
        f.write(json.dumps(event) + '\\n')
def done(text, code=0):
    store.write_text(json.dumps(data))
    print(text)
    sys.exit(code)
def option(name):
    return args[args.index(name) + 1] if name in args else None
if os.environ.get('FIXTURE_PROGRESS_FAIL'):
    done('the progress plugin is not reachable', 1)
command = ' '.join(args[:2]) if args[0] in ('ticket', 'question', 'deliverable', 'activity') else args[0]
if os.environ.get('FIXTURE_PROGRESS_FAIL_ON') and os.environ['FIXTURE_PROGRESS_FAIL_ON'] in ' '.join(args):
    done('this one write is refused', 1)
if command == 'start':
    data.update(finished=False, tickets={}, questions={}, deliverables={}, n=0)
    data['run'] = args[1]
    data['ws'] = workspace
    record({'type': 'run.start', 'title': args[1]})
    data['label'] = option('--item-label') or 'Ticket'
    done('Started run: ' + args[1])
if command == 'finish':
    data['finished'] = True
    record({'type': 'run.finish', 'outcome': 'x'})
    done('Finished run')
if command != 'start' and data.get('run') and data.get('ws') != workspace:
    if command == 'show':
        done('Worktree: ' + directory + '\\n\\nNo run yet. Start one with: paseo-progress start "<title>"')
    done('No run yet. Start one with: paseo-progress start "<title>"', 1)
if data['finished'] and command == 'show':
    done('\\n'.join([data['run'], '0 of 0 done', 'Finished 10:00 (now): done', 'This run is closed. Start new work with: paseo-progress start "<title>"', '', 'Tickets']))
if data['finished']:
    done('The run "x" is finished. Start new work with: paseo-progress start "<title>"', 1)
if command == 'ticket add':
    data['n'] += 1
    ident = 'T%02d' % data['n']
    data['tickets'][ident] = {'title': args[2], 'status': option('--status') or 'not_started', 'note': None}
    done('Added %s: %s (1m)' % (ident, args[2]))
if command == 'ticket update':
    if args[2] not in data['tickets']:
        done('No ticket %s in this run.' % args[2], 1)
    if option('--status'):
        data['tickets'][args[2]]['status'] = option('--status')
    if option('--note'):
        data['tickets'][args[2]]['note'] = option('--note')
    done('Updated ' + args[2])
if command == 'question ask':
    data['n'] += 1
    ident = 'Q%d' % data['n']
    data['questions'][ident] = {'title': args[2], 'question': args[3], 'recommend': option('--recommend'), 'answer': None}
    done('Asked %s (%s).' % (ident, args[2]))
if command == 'question answer':
    data['questions'][args[2]]['answer'] = args[3]
    done('Answered ' + args[2])
if command == 'question remove':
    if args[2] not in data['questions']:
        done('No question %s in this run.' % args[2], 1)
    del data['questions'][args[2]]
    done('Removed ' + args[2])
if command == 'deliverable add':
    data['n'] += 1
    ident = 'D%d' % data['n']
    # the real command stores a path inside the run's root relative to it, and shows it so
    absolute = os.path.abspath(args[3])
    inside = os.path.relpath(absolute, os.getcwd())
    data.setdefault('deliverables', {})[ident] = {'title': args[2], 'path': absolute if inside.startswith('..') else inside, 'kind': option('--kind')}
    done('Added %s: %s' % (ident, args[2]))
if command == 'activity add':
    data.setdefault('activity', []).append(args[2])
    done('Logged A%d: %s' % (len(data['activity']), args[2]))
if command == 'deliverable remove':
    if args[2] not in data.get('deliverables', {}):
        done('No deliverable %s in this run. Deliverables: none.' % args[2], 1)
    del data['deliverables'][args[2]]
    done('Removed ' + args[2])
if command == 'show':
    if 'run' not in data:
        done('Worktree: ' + directory + '\\n\\nNo run yet. Start one with: paseo-progress start "<title>"')
    lines = ['Worktree: ' + directory, '', data.get('label', 'Ticket') + 's'] + ['  %s  %s  1m  %s' % (i, t['status'].replace('_', ' ').capitalize(), t['title']) for i, t in data['tickets'].items()]
    lines += ['', 'Questions waiting'] + ['  %s (%s): %s' % (i, q['title'], q['question']) for i, q in data['questions'].items() if not q['answer']]
    lines += ['', 'Answered'] + ['  %s (%s): %s' % (i, q['title'], q['answer']) for i, q in data['questions'].items() if q['answer']]
    if data.get('deliverables'):
        lines += ['', 'Latest deliverables'] + ['  %s  %s: %s' % (i, d['title'], d['path']) for i, d in reversed(list(data['deliverables'].items()))][:5]
    done('\\n'.join(lines))
done('unknown command ' + command, 1)
"""

    def progress_stub(self):
        stub = self.bin / "paseo-progress"
        stub.write_text(f"#!{sys.executable}\n" + self.PROGRESS_STUB)
        stub.chmod(0o700)
        self.env["FIXTURE_PROGRESS"] = str(self.root / "progress")
        self.env["FIXTURE_MAIN_WS"] = self.WS
        self.env["WATCHER_PROGRESS"] = str(stub)

    def board(self, root, workspace=None):
        """What the stand-in progress command holds for the run of the checkout at `root` (of another workspace's
        runs, when one is named: each workspace keeps its own)."""
        path = self.root / "progress" / (re.sub(r"\W", "_", str(Path(root).resolve())) + ("@" + workspace if workspace else ""))
        return json.loads(path.read_text()) if path.exists() else {"tickets": {}, "questions": {}, "calls": [], "leaks": []}

    def board_pass(self, minutes, runtime=None):
        with self.installed_runtime() as runtime:
            runtime["stopped_work_step"](datetime.now(timezone.utc) + timedelta(minutes=minutes))

    def stuck_and_delivered(self, name="project", owner=None, agents=(), age=90):
        """A project with one stopped card whose notice was delivered; returns (root, event id)."""
        self.install()
        self.progress_stub()
        root = self.scratch_project(name, [("stuck", "build")], age=age)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        if owner:
            self.card_fields(root, "stuck", owner=owner)
        self.set_agents(("chief", "idle", root), *[(i, st, root if cwd == "ROOT" else cwd, *rest) for i, st, cwd, *rest in agents])
        self.board_pass(0)
        event_id = self.stopped()[0]["id"]
        self.notified(event_id, self.revision(root, "stuck"))
        return root, event_id

    def log_text(self):
        path = self.instance / "state" / "alerts.log"
        return path.read_text() if path.exists() else ""

    def test_an_unacted_notice_becomes_one_blocked_ticket_in_the_main_checkout_and_closes_when_the_card_moves(self):
        root, _ = self.stuck_and_delivered()
        tree = root / ".worktrees" / "stuck"
        self.board_pass(30)
        self.assertEqual(self.board(root)["tickets"], {}, "a delivered notice gets its time before it is raised")
        self.board_pass(61)
        self.board_pass(65)
        (ticket,) = self.board(root)["tickets"].values()
        self.assertEqual(ticket["status"], "blocked")
        self.assertTrue(ticket["title"].startswith("stuck ") and "build" in ticket["title"])
        self.assertTrue(ticket["note"].startswith("docs/dev/stuck.md"))
        self.assertNotIn(str(root), ticket["note"], "no absolute path in a note")
        self.assertEqual([c[:2] for c in self.board(root)["calls"] if c[:2] == ["ticket", "add"]], [["ticket", "add"]], "added once")
        self.assertEqual(self.board(tree)["tickets"], {}, "nothing is written into a linked worktree's run")
        self.card_fields(root, "stuck", status="review", **{"gate-readiness": "validating"})
        self.board_pass(70)
        self.assertEqual([t["status"] for t in self.board(root)["tickets"].values()], ["done"])
        self.board_pass(75)
        self.assertEqual(len([c for c in self.board(root)["calls"] if "--status" in c and c[:2] == ["ticket", "update"]]), 1, "closed once")

    def test_a_project_root_that_is_a_linked_worktree_files_into_the_main_checkout(self):
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        with self.installed_runtime() as runtime:
            self.assertEqual(runtime["main_checkout"](str(root / ".worktrees" / "stuck")), str(root))
            self.assertEqual(runtime["main_checkout"](str(root)), str(root))

    def test_a_card_whose_owner_cannot_be_found_becomes_a_blocked_ticket_naming_the_owner(self):
        root, _ = self.stuck_and_delivered(owner="seat-x")
        self.board_pass(1)
        (ticket,) = self.board(root)["tickets"].values()
        self.assertEqual(ticket["status"], "blocked")
        self.assertTrue(ticket["title"].startswith("stuck ") and "build" in ticket["title"])
        self.assertIn("seat-x", ticket["note"])
        self.assertTrue(ticket["note"].startswith("docs/dev/stuck.md") and str(root) not in ticket["note"])
        self.set_agents(("chief", "idle", root), ("seat-agent", "idle", root, {"seat": "seat-x"}))
        self.board_pass(2)
        self.assertEqual([t["status"] for t in self.board(root)["tickets"].values()], ["done"])

    def test_a_card_with_a_found_owner_and_a_fresh_notice_raises_nothing(self):
        root, _ = self.stuck_and_delivered(owner="seat-x", agents=(("seat-agent", "idle", "ROOT", {"seat": "seat-x"}),))
        self.board_pass(5)
        self.assertEqual(self.board(root)["tickets"], {})

    def test_only_a_valid_acted_record_clears_an_unacted_notice(self):
        root, event_id = self.stuck_and_delivered()
        later = (datetime.now(timezone.utc) + timedelta(minutes=1)).isoformat()
        with open(self.log, "a") as journal:
            journal.write(json.dumps({"source": "watcher", "id": event_id, "time": later, "status": "acted",
                                      "how": "magic", "slug": "stuck"}) + "\n")
        self.board_pass(61)
        self.assertEqual(len(self.board(root)["tickets"]), 1, "an acted record of an unknown kind does not count")
        with open(self.log, "a") as journal:
            journal.write(json.dumps({"source": "watcher", "id": event_id, "time": later, "status": "acted",
                                      "how": "commit", "slug": "stuck"}) + "\n")
        self.board_pass(62)
        self.assertEqual([t["status"] for t in self.board(root)["tickets"].values()], ["done"])

    def council_card(self, slug, **fields):
        return {"slug": slug, "status": "done", "title": "Q " + slug, "choice": "B", "applied_to": "", "archived": None,
                "decided": datetime.now(timezone.utc).strftime("%Y-%m-%d"), **fields}

    def test_a_council_ruling_that_tallies_his_becomes_one_question_and_is_removed_once_it_is_taken_up(self):
        self.install()
        self.progress_stub()
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        (root / "docs" / "council").mkdir()
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        config = json.loads((self.root / "spacedock.json").read_text())
        config[str(root)]["council"] = [
            self.council_card("his-new", verdict="his"), self.council_card("ruled", verdict="ruled"),
            self.council_card("his-taken", verdict="his", applied_to="Q5"),
            self.council_card("his-old", verdict="his", decided="2026-01-01"),
            self.council_card("his-gone", verdict="his", archived=True)]
        self.write(self.root / "spacedock.json", config)
        self.board_pass(0)
        self.board_pass(5)
        (question,) = self.board(root)["questions"].values()
        self.assertIn("his-new", question["title"])
        self.assertEqual(question["recommend"], "B")
        self.assertEqual([c[:2] for c in self.board(root)["calls"] if c[0] == "question"], [["question", "ask"]])
        config[str(root)]["council"][0]["applied_to"] = "Q9"
        self.write(self.root / "spacedock.json", config)
        self.board_pass(10)
        self.assertEqual(self.board(root)["questions"], {})

    def test_an_answered_council_question_is_left_as_the_captain_recorded_it(self):
        self.install()
        self.progress_stub()
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        (root / "docs" / "council").mkdir()
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        config = json.loads((self.root / "spacedock.json").read_text())
        config[str(root)]["council"] = [self.council_card("his-new", verdict="his")]
        self.write(self.root / "spacedock.json", config)
        self.board_pass(0)
        (ident,) = self.board(root)["questions"]
        subprocess.run([str(self.bin / "paseo-progress"), "question", "answer", ident, "B"], cwd=root, env=self.captain(), check=True,
                       capture_output=True)
        self.assertEqual(self.board(root)["questions"][ident]["answer"], "B")
        config[str(root)]["council"][0]["applied_to"] = ident
        self.write(self.root / "spacedock.json", config)
        self.board_pass(10)
        self.assertEqual(self.board(root)["questions"][ident]["answer"], "B")
        self.assertNotIn(["question", "remove", ident], self.board(root)["calls"])

    def schedule_file(self, name, **fields):
        folder = self.root / "paseo-home" / "schedules"
        folder.mkdir(parents=True, exist_ok=True)
        base = {"id": name, "name": name, "status": "active", "runs": [], "nextRunAt": None}
        (folder / (name + ".json")).write_text(json.dumps({**base, **fields}))

    def test_a_missed_or_failed_schedule_run_becomes_a_blocked_ticket_and_closes_when_it_runs(self):
        self.install()
        self.progress_stub()
        self.env["PASEO_HOME"] = str(self.root / "paseo-home")
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        now_utc = datetime.now(timezone.utc)
        iso = lambda minutes: (now_utc + timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        failed = {"id": "r2", "scheduledFor": iso(-30), "status": "failed"}
        self.schedule_file("fails", runs=[{"id": "r1", "scheduledFor": iso(-90), "status": "succeeded"}, failed], nextRunAt=iso(30))
        self.schedule_file("late", runs=[], nextRunAt=iso(-40))
        self.schedule_file("fine", runs=[{"id": "r1", "scheduledFor": iso(-90), "status": "succeeded"}], nextRunAt=iso(20))
        self.schedule_file("soon", nextRunAt=iso(-3))
        self.schedule_file("paused", status="paused", nextRunAt=iso(-300), runs=[])
        self.board_pass(0)
        self.board_pass(5)
        tickets = self.board(root)["tickets"]
        self.assertEqual(sorted(str(t["note"]) for t in tickets.values()), ["None", "run r2"])
        self.assertEqual({t["status"] for t in tickets.values()}, {"blocked"})
        self.assertEqual(len([c for c in self.board(root)["calls"] if c[:2] == ["ticket", "add"]]), 2)
        self.schedule_file("fails", runs=[{"id": "r3", "scheduledFor": iso(-1), "status": "succeeded"}, failed], nextRunAt=iso(60))
        self.schedule_file("late", runs=[{"id": "r4", "scheduledFor": iso(-1), "status": "succeeded"}], nextRunAt=iso(60))
        self.board_pass(10)
        self.assertEqual({t["status"] for t in self.board(root)["tickets"].values()}, {"done"})

    def test_an_unreadable_source_does_not_close_what_it_raised(self):
        root, _ = self.stuck_and_delivered(owner="seat-x")
        self.board_pass(1)
        self.assertEqual([t["status"] for t in self.board(root)["tickets"].values()], ["blocked"])
        config = json.loads((self.root / "spacedock.json").read_text())
        config[str(root)]["fail"] = True
        self.write(self.root / "spacedock.json", config)
        self.board_pass(2)
        self.assertEqual([t["status"] for t in self.board(root)["tickets"].values()], ["blocked"])

    def test_a_filed_council_question_stays_past_the_filing_window_until_it_is_taken_up(self):
        self.install()
        self.progress_stub()
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        (root / "docs" / "council").mkdir()
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        config = json.loads((self.root / "spacedock.json").read_text())
        config[str(root)]["council"] = [self.council_card("his-new", verdict="his", choice="")]
        self.write(self.root / "spacedock.json", config)
        self.board_pass(0)
        (question,) = self.board(root)["questions"].values()
        self.assertTrue(question["recommend"], "a card with no choice still carries a recommendation")
        self.assertEqual([c[0] for c in self.board(root)["calls"]].count("start"), 1, "only the Captain's own start")
        self.board_pass(5 * 24 * 60)
        self.assertEqual(len(self.board(root)["questions"]), 1, "the window decides filing only, not withdrawal")
        self.assertEqual([c[:2] for c in self.board(root)["calls"] if c[0] == "question"], [["question", "ask"]])

    def test_a_failed_last_run_is_filed_whatever_the_schedule_status_inside_the_window_only(self):
        self.install()
        self.progress_stub()
        self.env["PASEO_HOME"] = str(self.root / "paseo-home")
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        now_utc = datetime.now(timezone.utc)
        iso = lambda minutes: (now_utc + timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        self.schedule_file("one-shot", status="completed", runs=[{"id": "r1", "scheduledFor": iso(-60), "status": "failed"}])
        self.schedule_file("paused-one", status="paused", runs=[{"id": "r1", "scheduledFor": iso(-60), "status": "failed"}])
        self.schedule_file("ancient", status="completed", runs=[{"id": "r1", "scheduledFor": iso(-60 * 24 * 9), "status": "failed"}])
        self.board_pass(0)
        titles = sorted(t["title"] for t in self.board(root)["tickets"].values())
        self.assertEqual(len(titles), 2)
        self.assertTrue(all("one" in t for t in titles) and not any("ancient" in t for t in titles))
        self.board_pass(4 * 24 * 60)
        self.assertEqual({t["status"] for t in self.board(root)["tickets"].values()}, {"blocked"}, "age never withdraws a ticket")

    def test_a_run_that_changed_is_not_updated_by_an_old_reference_and_the_item_is_filed_again(self):
        root, _ = self.stuck_and_delivered(owner="seat-x")
        self.board_pass(1)
        (first,) = self.board(root)["tickets"].values()
        stub = str(self.bin / "paseo-progress")
        clean = {k: v for k, v in self.env.items() if not k.startswith("PASEO_")}
        for command in (["start", "another run"], ["ticket", "add", "someone else's work", "--estimate", "1"]):
            subprocess.run([stub, *command], cwd=root, env=self.captain(), check=True, capture_output=True)
        self.board_pass(2)
        tickets = self.board(root)["tickets"]
        self.assertEqual(sorted(t["title"].split()[0] for t in tickets.values()), ["someone", "stuck"])
        self.assertEqual({t["title"]: t["status"] for t in tickets.values()}["someone else's work"], "not_started")
        self.card_fields(root, "stuck", status="verify")
        self.board_pass(3)
        tickets = self.board(root)["tickets"].values()
        self.assertEqual([t["status"] for t in tickets if t["title"].startswith("someone")], ["not_started"],
                         "the old reference never touches another run's ticket")
        self.assertIn("done", [t["status"] for t in tickets if t["title"].startswith("stuck")])
        subprocess.run([stub, "start", "third run"], cwd=root, env=self.captain(), check=True, capture_output=True)
        subprocess.run([stub, "ticket", "add", "unrelated", "--estimate", "1"], cwd=root, env=self.captain(), check=True, capture_output=True)
        self.board_pass(4)
        self.assertEqual([t["status"] for t in self.board(root)["tickets"].values() if t["title"] == "unrelated"], ["not_started"])

    def test_one_failed_write_leaves_the_rest_of_the_pass_written(self):
        self.install()
        self.progress_stub()
        self.env["PASEO_HOME"] = str(self.root / "paseo-home")
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        now_utc = datetime.now(timezone.utc)
        when = (now_utc - timedelta(minutes=60)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        for name in ("alpha", "beta", "gamma"):
            self.schedule_file(name, status="completed", runs=[{"id": "r1", "scheduledFor": when, "status": "failed"}])
        self.env["FIXTURE_PROGRESS_FAIL_ON"] = "beta"
        self.board_pass(0)
        titles = " ".join(t["title"] for t in self.board(root)["tickets"].values())
        self.assertTrue("alpha" in titles and "gamma" in titles and "beta" not in titles)
        self.assertIn("PROGRESS-ERROR", self.log_text())
        del self.env["FIXTURE_PROGRESS_FAIL_ON"]
        self.board_pass(1)
        self.assertEqual(len(self.board(root)["tickets"]), 3)

    def test_the_progress_command_is_started_when_the_service_path_has_no_node(self):
        self.install()
        home = self.root / "fake-home"
        (home / "n" / "bin").mkdir(parents=True)
        stub = self.root / "stub-body.py"
        stub.write_text(f"#!{sys.executable}\n" + self.PROGRESS_STUB)
        node = home / "n" / "bin" / "node"
        node.write_text(f"#!/bin/sh\nscript=$1; shift\nexec {sys.executable} {stub} \"$@\"\n")
        node.chmod(0o755)
        command = self.root / "needs-node"
        command.write_text("#!/usr/bin/env node\n")
        command.chmod(0o755)
        self.env.update(HOME=str(home), PATH="%s:/usr/bin:/bin" % self.bin, WATCHER_PROGRESS=str(command),
                        FIXTURE_PROGRESS=str(self.root / "progress"), FIXTURE_MAIN_WS=self.WS)
        root = self.scratch_project("project", [("stuck", "build")], age=90)
        self.seed_runs = False
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        subprocess.run([sys.executable, str(stub), "start", "the captain's run"], cwd=root, env=self.captain(), check=True,
                       capture_output=True)
        self.card_fields(root, "stuck", owner="seat-x")
        self.set_agents(("chief", "idle", root))
        self.board_pass(0)
        self.assertEqual(len(self.board(root)["tickets"]), 1)

    def test_a_title_with_a_line_break_in_the_run_does_not_make_the_watcher_file_again(self):
        self.install()
        self.progress_stub()
        self.env["PASEO_HOME"] = str(self.root / "paseo-home")
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        when = (datetime.now(timezone.utc) - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        self.schedule_file("nightly\nsweep", id="nightly", status="completed", runs=[{"id": "r1", "scheduledFor": when, "status": "failed"}])
        self.schedule_file("plain", status="completed", runs=[{"id": "r1", "scheduledFor": when, "status": "failed"}])
        stub = str(self.bin / "paseo-progress")
        clean = {k: v for k, v in self.env.items() if not k.startswith("PASEO_")}
        subprocess.run([stub, "start", "mine"], cwd=root, env=self.captain(), check=True, capture_output=True)
        subprocess.run([stub, "ticket", "add", "someone's two\nline title", "--estimate", "1"], cwd=root, env=self.captain(), check=True,
                       capture_output=True)
        for minute in (0, 1, 2):
            self.board_pass(minute)
        tickets = self.board(root)["tickets"].values()
        self.assertEqual(len([t for t in tickets if "nightly" in t["title"]]), 1)
        self.assertEqual(len([t for t in tickets if "plain" in t["title"]]), 1)
        self.assertTrue(all("\n" not in t["title"] for t in tickets if "nightly" in t["title"]))
        self.assertEqual(len([c for c in self.board(root)["calls"] if c[:2] == ["ticket", "add"]]), 3)

    def test_an_open_item_with_the_same_title_is_taken_as_ours_not_filed_twice(self):
        self.install()
        self.progress_stub()
        self.env["PASEO_HOME"] = str(self.root / "paseo-home")
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        when = (datetime.now(timezone.utc) - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        self.schedule_file("nightly", status="completed", runs=[{"id": "r1", "scheduledFor": when, "status": "failed"}])
        self.board_pass(0)
        path = self.instance / "state" / "progress-items.json"
        path.unlink()
        self.board_pass(1)
        self.assertEqual(len(self.board(root)["tickets"]), 1, "the lost record is rebuilt from the open item")
        self.assertEqual(len(json.loads(path.read_text())), 1)

    def test_a_value_that_starts_with_a_dash_and_an_odd_record_do_not_stop_the_pass(self):
        self.install()
        self.progress_stub()
        self.env["PASEO_HOME"] = str(self.root / "paseo-home")
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        when = (datetime.now(timezone.utc) - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        self.schedule_file("--flag", status="completed", runs=[{"id": "-r1", "scheduledFor": when, "status": "failed"}])
        self.write(self.instance / "state" / "progress-items.json", {"junk": "text"})
        self.board_pass(0)
        self.assertEqual(len(self.board(root)["tickets"]), 1)
        self.assertIn("skipped", self.log_text())
        with self.installed_runtime() as runtime:
            runtime["PROGRESS_WS"][str(root)] = self.WS
            runtime["progress_add"](str(root), {"kind": "ticket", "scope": "stopped:x", "spec": {"title": "--bad title", "status": "blocked"}}, {})
            runtime["progress_add"](str(root), {"kind": "question", "scope": "council:x", "spec": {
                "title": "-t", "question": "--dry-run keep?", "recommend": "-1", "background": "-b"}}, {})
        self.assertEqual(len(self.board(root)["tickets"]), 2)
        self.assertEqual([q["recommend"] for q in self.board(root)["questions"].values()], ["-1"])

    def test_a_ticket_he_marked_skipped_is_left_alone_when_its_cause_clears(self):
        root, _ = self.stuck_and_delivered(owner="seat-x")
        self.board_pass(1)
        (ident,) = self.board(root)["tickets"]
        subprocess.run([str(self.bin / "paseo-progress"), "ticket", "update", ident, "--status", "skipped"], cwd=root,
                       env=self.captain(), check=True, capture_output=True)
        self.card_fields(root, "stuck", status="verify")
        self.board_pass(2)
        self.assertEqual(self.board(root)["tickets"][ident]["status"], "skipped")

    def test_a_failed_show_is_tried_once_a_pass(self):
        self.install()
        self.progress_stub()
        self.env["PASEO_HOME"] = str(self.root / "paseo-home")
        root = self.scratch_project("project", [("stuck", "build")], age=1)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        when = (datetime.now(timezone.utc) - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        for name in ("a", "b", "c"):
            self.schedule_file(name, status="completed", runs=[{"id": "r1", "scheduledFor": when, "status": "failed"}])
        self.env["FIXTURE_PROGRESS_FAIL"] = "1"
        self.board_pass(0)
        self.assertEqual([c[0] for c in self.board(root)["calls"]], ["start", "show"], "one show, not one per item")

    def items_found_under_a_run_labelled(self, label):
        self.install()
        self.progress_stub()
        self.env["PASEO_HOME"] = str(self.root / ("paseo-home-" + label))
        root = self.scratch_project("project" + label, [("stuck", "build")], age=1)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        when = (datetime.now(timezone.utc) - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        folder = self.root / ("paseo-home-" + label) / "schedules"
        folder.mkdir(parents=True)
        (folder / "s.json").write_text(json.dumps({"id": "s", "name": "nightly", "status": "completed", "nextRunAt": None,
                                                   "runs": [{"id": "r1", "scheduledFor": when, "status": "failed"}]}))
        clean = {k: v for k, v in self.env.items() if not k.startswith("PASEO_")}
        subprocess.run([str(self.bin / "paseo-progress"), "start", "mine", "--item-label", label], cwd=root, env=self.captain(),
                       check=True, capture_output=True)
        for minute in (0, 1, 2):
            self.board_pass(minute)
        self.assertEqual(list(self.board(root)["tickets"]), ["T01"], "one ticket, one reference, over three passes")

    def test_the_items_are_found_in_a_run_whose_tickets_are_called_steps(self):
        self.items_found_under_a_run_labelled("Step")

    def test_the_items_are_found_under_a_heading_that_is_neither_label(self):
        self.items_found_under_a_run_labelled("Chore")

    def test_a_failed_progress_write_is_logged_and_does_not_stop_the_notices_and_is_retried(self):
        self.install()
        self.progress_stub()
        root = self.scratch_project("project", [("stuck", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.card_fields(root, "stuck", owner="seat-x")
        self.set_agents(("chief", "idle", root))
        self.env["FIXTURE_PROGRESS_FAIL"] = "1"
        self.board_pass(0)
        self.assertEqual(len(self.stopped()), 1, "the wake notice is still written")
        self.assertIn("PROGRESS-ERROR", self.log_text())
        self.assertFalse((self.instance / "state" / "progress-items.json").exists())
        del self.env["FIXTURE_PROGRESS_FAIL"]
        self.board_pass(1)
        self.assertEqual(len(self.board(root)["tickets"]), 1)

    def test_a_missing_progress_command_is_logged_and_does_not_stop_the_notices(self):
        self.install()
        root = self.scratch_project("project", [("stuck", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.card_fields(root, "stuck", owner="seat-x")
        self.set_agents(("chief", "idle", root))
        self.env["WATCHER_PROGRESS"] = str(self.root / "no-such-command")
        self.board_pass(0)
        self.assertEqual(len(self.stopped()), 1)
        self.assertIn("PROGRESS-ERROR", self.log_text())

    def test_the_progress_command_gets_no_agent_and_the_runs_workspace_not_the_watchers_own(self):
        root, _ = self.stuck_and_delivered(owner="seat-x")
        self.board_pass(1)
        self.env["PASEO_WORKSPACE_ID"] = "wks_aaaaaaaaaaaaaaaa"
        self.env["PASEO_AGENT_CWD"] = str(root / ".worktrees" / "stuck")
        self.card_fields(root, "stuck", status="verify")
        self.board_pass(2)
        data = self.board(root)
        self.assertEqual(data["leaks"], [])
        self.assertEqual(set(data["workspaces"][-2:]), {self.WS}, "the project's workspace, not the watcher's own")

    def seed_store(self, root, workspace=None):
        """The Captain's run, already in the main checkout's store under his workspace: the watcher starts none."""
        env = {k: v for k, v in self.env.items() if not k.startswith("PASEO_")}
        env["PASEO_WORKSPACE_ID"] = workspace or self.WS
        subprocess.run([str(self.bin / "paseo-progress"), "start", "the captain's run"], cwd=root, env=env, check=True,
                       capture_output=True)

    WS = "wks_0123456789abcdef"

    def captain(self):
        """The environment of a Captain-side caller of the run: his workspace, no agent."""
        env = {k: v for k, v in self.env.items() if not k.startswith("PASEO_AGENT")}
        env["PASEO_WORKSPACE_ID"] = self.WS
        return env

    def captains_run(self, workspace=None, scope="project"):
        """A project whose main checkout already holds a run, started under `workspace` (his, by default)."""
        self.install()
        self.progress_stub()
        self.seed_runs = False
        root = self.scratch_project(scope, [("stuck", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.card_fields(root, "stuck", owner="seat-x")
        self.set_agents(("chief", "idle", root))
        env = {**self.captain(), "PASEO_WORKSPACE_ID": workspace or self.WS}
        for command in (["start", "the captain's run"], ["ticket", "add", "his own ticket", "--estimate", "5"]):
            subprocess.run([str(self.bin / "paseo-progress"), *command], cwd=root, env=env, check=True, capture_output=True)
        return root

    def test_the_items_are_written_under_the_workspace_the_project_names_and_no_run_is_started(self):
        root = self.captains_run()
        self.board_pass(0)
        data = self.board(root)
        self.assertEqual(set(data["workspaces"]), {self.WS}, "every call carries the project's workspace")
        self.assertEqual(data["leaks"], [])
        self.assertEqual([c[0] for c in data["calls"]].count("start"), 1, "only the Captain's own start")
        self.assertEqual(sorted(t["title"].split()[0] for t in data["tickets"].values()), ["his", "stuck"])

    def test_a_run_shown_only_to_another_workspace_is_never_written_to_or_started_over(self):
        other = "wks_ffffffffffffffff"
        root = self.captains_run(other)
        before = self.board(root, other)
        self.board_pass(0)
        self.board_pass(1)
        self.assertEqual(self.board(root, other), before, "that run is left exactly as it was")
        self.assertEqual([c[0] for c in self.board(root)["calls"] if c[0] in ("start", "ticket", "question")], [])
        self.assertEqual(self.log_text().count("PROGRESS-ERROR no run is shown"), 1, "logged once a day, not every pass")

    def test_another_workspaces_newer_run_does_not_redirect_the_items(self):
        root = self.captains_run()
        other = "wks_ffffffffffffffff"
        subprocess.run([str(self.bin / "paseo-progress"), "start", "an agent's own run"], cwd=root,
                       env={**self.captain(), "PASEO_WORKSPACE_ID": other}, check=True, capture_output=True)
        self.board_pass(0)
        self.assertEqual(sorted(t["title"].split()[0] for t in self.board(root)["tickets"].values()), ["his", "stuck"])
        self.assertEqual(self.board(root, other)["tickets"], {}, "nothing went into the agent's run")

    def test_a_project_that_names_no_workspace_gets_nothing_written_and_one_line_a_day(self):
        self.install()
        self.progress_stub()
        root = self.scratch_project("project", [("stuck", "build")], age=90)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief"}])
        self.card_fields(root, "stuck", owner="seat-x")
        self.set_agents(("chief", "idle", root))
        for minute in (0, 1, 2):
            self.board_pass(minute)
        self.assertEqual(self.board(root)["calls"], [])
        self.assertEqual(self.log_text().count("no progress_workspace"), 1)
        self.board_pass(26 * 60)
        self.assertEqual(self.log_text().count("no progress_workspace"), 2, "the next day it is said again")

    def test_a_finished_run_is_not_restarted(self):
        root = self.captains_run()
        subprocess.run([str(self.bin / "paseo-progress"), "finish", "done"], cwd=root, env=self.captain(), check=True,
                       capture_output=True)
        self.board_pass(0)
        self.assertEqual([c[0] for c in self.board(root)["calls"]].count("start"), 1)
        self.assertEqual(self.log_text().count("PROGRESS-ERROR no run is shown to workspace"), 1)
        names = [c[0] for c in self.board(root)["calls"]]
        self.assertEqual(names[names.index("finish") + 1:], ["show"],
                         "a finished run as the real command shows it (exit 0, `This run is closed.`) takes no write")

    def test_no_run_shown_to_the_workspace_means_nothing_is_written_for_schedules_either(self):
        self.install()
        self.progress_stub()
        self.env["PASEO_HOME"] = str(self.root / "paseo-home")
        self.seed_runs = False
        root = self.scratch_project("project", [("fine", "build")], age=1)
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.set_agents(("chief", "idle", root))
        when = (datetime.now(timezone.utc) - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        self.schedule_file("nightly", status="completed", runs=[{"id": "r1", "scheduledFor": when, "status": "failed"}])
        self.board_pass(0)
        self.assertEqual([c[0] for c in self.board(root)["calls"]], ["show"])
        self.assertIn("PROGRESS-ERROR", self.log_text())

    def test_install_fills_the_workspace_of_a_project_that_has_none_from_the_paseo_environment(self):
        self.write(self.instance / "projects.json", [{"root": "/a", "notify": "chief"},
                                                     {"root": "/b", "notify": "chief", "progress_workspace": "wks_aaaaaaaaaaaaaaaa"}])
        (self.instance).chmod(0o700)
        self.env["PASEO_WORKSPACE_ID"] = self.WS
        self.install()
        rows = json.loads((self.instance / "projects.json").read_text())
        self.assertEqual([r.get("progress_workspace") for r in rows], [self.WS, "wks_aaaaaaaaaaaaaaaa"])
        del self.env["PASEO_WORKSPACE_ID"]
        self.write(self.instance / "projects.json", [{"root": "/a", "notify": "chief"}])
        self.install()
        self.assertNotIn("progress_workspace", json.loads((self.instance / "projects.json").read_text())[0])

    def test_the_real_progress_command_files_the_ticket_in_the_main_checkouts_run(self):
        plugin = next(iter(sorted((Path.home() / ".paseo" / "plugins" / "progress").glob("*/node_modules/*/paseo-progress"))), None)
        node = shutil.which("node")
        entry = plugin and next((p for p in (plugin / "dist" / "server" / "cli.js", plugin / "server" / "cli.ts") if p.exists()), None)
        if not (entry and node):
            self.skipTest("the progress plugin is not installed here")
        if subprocess.run([node, "-e", "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a==22&&b>=18)?0:1)"]).returncode:
            self.skipTest("Node 22.18 or later is needed")
        self.install()
        wrapper = self.bin / "paseo-progress"
        wrapper.write_text("#!/bin/sh\nexec %s %s \"$@\"\n" % (node, entry))
        wrapper.chmod(0o700)
        home = self.root / "home"
        home.mkdir()
        self.env.update(HOME=str(home), PASEO_PROGRESS_PLUGIN_DIR=str(plugin), PASEO_WORKSPACE_ID="wks_aaaaaaaaaaaaaaaa",
                        WATCHER_PROGRESS=str(wrapper))
        root = self.scratch_project("project", [("stuck", "build")], age=90)
        self.seed_runs = False
        self.write(self.instance / "projects.json", [{"root": str(root), "notify": "chief", "progress_workspace": self.WS}])
        self.card_fields(root, "stuck", owner="seat-x")
        self.set_agents(("chief", "idle", root))
        for command in (["start", "the captain's run"], ["ticket", "add", "his own ticket", "--estimate", "5"]):
            subprocess.run([str(wrapper), *command], cwd=root, env=self.captain(), check=True, capture_output=True)
        self.board_pass(0)
        self.board_pass(1)
        files = list((home / ".local" / "state" / "paseo-progress").glob("*/progress.jsonl"))
        self.assertEqual(len(files), 1, "one run, in one folder")
        self.assertTrue(files[0].parent.name.startswith("project-"), "the folder is the main checkout's")
        events = [json.loads(line) for line in files[0].read_text().splitlines()]
        self.assertEqual([e["type"] for e in events].count("run.start"), 1, "the watcher started no run")
        added = [e for e in events if e["type"] == "ticket.add"]
        self.assertEqual([(e["status"], "stuck" in e["title"]) for e in added if "stuck" in e["title"]], [("blocked", True)])
        self.assertEqual(len(added), 2, "his own ticket and the watcher's")
        self.assertEqual({e.get("ws") for e in events}, {self.WS}, "every event is under the project's workspace")
        self.card_fields(root, "stuck", status="review", **{"gate-readiness": "validating"})
        self.board_pass(2)
        events = [json.loads(line) for line in files[0].read_text().splitlines()]
        self.assertEqual([e["status"] for e in events if e["type"] == "ticket.update" and "status" in e], ["done"])

    def test_the_leak_guard_sees_a_new_folder_and_a_line_added_to_an_old_one(self):
        module = sys.modules[__name__]
        store = self.root / "pretend-real-store"
        old = store / "old-00000000"
        old.mkdir(parents=True)
        (old / "progress.jsonl").write_text(json.dumps({"type": "run.start", "ws": self.WS}) + "\n")
        with patch.object(module, "REAL_PROGRESS_STORE", store), patch.dict(module._real_stores_before):
            module.setUpModule()
            module.tearDownModule()
            with open(old / "progress.jsonl", "a") as f:
                f.write(json.dumps({"type": "ticket.add", "by": "an-agent"}) + "\n")
            module.tearDownModule()
            with open(old / "progress.jsonl", "a") as f:
                f.write(json.dumps({"type": "ticket.add", "title": "stuck"}) + "\n")
            with self.assertRaises(AssertionError):
                module.tearDownModule()
            (old / "progress.jsonl").write_text(json.dumps({"type": "run.start", "ws": self.WS}) + "\n")
            (store / "new-11111111").mkdir()
            (store / "new-11111111" / "progress.jsonl").write_text(json.dumps({"type": "ticket.add", "title": "stuck"}) + "\n")
            with self.assertRaises(AssertionError):
                module.tearDownModule()

    def test_item_times_are_local_clock_and_quiet_times_read_in_hours(self):
        with self.installed_runtime() as runtime:
            when = datetime(2026, 12, 9, 12, 49, tzinfo=timezone.utc)
            local = when.astimezone()
            self.assertEqual(runtime["clock"](when), "%d/%d %02d:%02d" % (local.month, local.day, local.hour, local.minute))
            self.assertEqual(runtime["clock"]("2026-12-09T12:49:00.000Z"), runtime["clock"](when))
            self.assertEqual([runtime["span"](m) for m in (45, 60, 100, 120)], ["45 分鐘", "1小時", "1小時40分", "2小時"])

    def test_a_notice_unacted_names_its_owner_in_the_title_only(self):
        root, _ = self.stuck_and_delivered(owner="seat-x", agents=(("seat-agent", "idle", "ROOT", {"seat": "seat-x"}),))
        self.board_pass(61)
        (ticket,) = self.board(root)["tickets"].values()
        self.assertIn("seat-x", ticket["title"])
        self.assertNotIn("seat-x", ticket["note"])

    def metrics_cfg(self):
        sys.path.insert(0, str(PACKAGE))
        import metrics
        self.metrics = metrics
        repo, state, env = build_metrics_sources(self.root)
        cfg = metrics.build_cfg(str(repo), str(state), str(self.root / "out"), env=env, home=str(self.root / "nohome"))
        cfg["zone"] = timezone.utc
        return cfg

    def test_metrics_per_task_numbers_come_from_the_records(self):
        cfg = self.metrics_cfg()
        rows = {r["slug"]: r for r in self.metrics.compute(cfg)["tasks"]}
        self.assertEqual(sorted(rows), ["alpha", "beta", "gamma"], "a task that began before the start date is not counted")
        alpha = rows["alpha"]
        self.assertEqual((alpha["total_min"], alpha["end_source"]), (120.0, "merge commit date"))
        self.assertEqual((alpha["q_before"], alpha["q_after"]), (1, 1), "a withdrawn question and another store's unmatched one are not counted")
        self.assertEqual((alpha["wait_min"], alpha["wait_chat_min"], alpha["active_min"]), (45.0, 40.0, 75.0),
                         "the Progress wait and the chat waits are merged where they overlap")
        self.assertEqual(alpha["tokens_agents"], 210 + 18 + 650 + 26, "Claude message usage once per message id and the session's subagent transcripts, Codex net of cache, Antigravity per step; an agent "
                         "before the window or outside the repository adds nothing")
        self.assertEqual(alpha["tokens_fo"], 125 + 10 + 2)
        gamma = rows["gamma"]
        self.assertEqual((gamma["end_source"], gamma["total_min"], gamma["q_after"], gamma["wait_min"]),
                         ("first commit entering learn (no merge found)", 30.0, 0, 0.0))
        self.assertEqual(gamma["tokens_agents"], 10, "an agent whose title names no task is found by its first prompt")

    def test_metrics_a_number_that_cannot_be_computed_is_missing_not_zero(self):
        cfg = self.metrics_cfg()
        rows = {r["slug"]: r for r in self.metrics.compute(cfg)["tasks"]}
        beta = rows["beta"]
        for field in ("end", "total_min", "wait_min", "active_min", "q_after", "tokens_agents", "tokens_fo"):
            self.assertIsNone(beta[field], field)
        self.assertIsNone(rows["gamma"]["tokens_fo"])
        page = self.metrics.render_html(self.metrics.compute(cfg))
        beta_row = re.search(r"<tr><td>beta</td>.*?</tr>", page).group(0)
        self.assertEqual(beta_row.count('class="n missing">缺'), 6)
        self.assertNotIn(">0<", beta_row)

    def test_metrics_the_main_fo_session_is_told_by_its_handovers_and_the_captains_own_messages(self):
        cfg = self.metrics_cfg()
        found = self.metrics.main_fo_sessions(cfg, cfg["since"])
        self.assertEqual([Path(f["path"]).name for f in found], ["fo-1.jsonl"],
                         "a worker with one typed message and a session from another folder are not the main FO")
        self.assertEqual(len(found[0]["captain"]), 6, "task notices, peer messages and 'From the' rows are not the Captain's")
        result = self.metrics.compute(cfg)
        day = next(d for d in result["days"] if d["day"] == "2026-12-08")
        self.assertEqual((day["shared_fo_tokens"], day["shared_wait_min"]), (2 + 20 + 6, 10.0),
                         "turns naming no task or two tasks, and a wait naming no task, stay in the shared line")

    def test_metrics_per_day_medians_and_coverage(self):
        cfg = self.metrics_cfg()
        result = self.metrics.compute(cfg)
        day = next(d for d in result["days"] if d["day"] == "2026-12-08")
        self.assertEqual((day["tasks"], day["with_end"], day["tokens_covered"]), (3, 2, 2))
        self.assertEqual((day["q_after"], day["total_min"], day["wait_min"], day["active_min"], day["tokens_agents"]),
                         (0.5, 75.0, 22.5, 52.5, 457.0))
        self.assertEqual(result["main_fo_sessions"], 1)

    def test_metrics_end_is_the_pr_merge_time_only_when_it_agrees_with_the_merge_commit(self):
        cfg = self.metrics_cfg()
        gh = self.root / "fake-gh"
        gh.write_text("#!%s\nimport os, sys\nprint('{\"mergedAt\": \"%%s\"}' %% os.environ['FIXTURE_MERGED'])\n" % sys.executable)
        gh.chmod(0o700)
        cfg["gh"] = [str(gh)]
        with patch.dict(os.environ, {"FIXTURE_MERGED": iso_at(12, 10)}):
            row = next(r for r in self.metrics.compute(cfg)["tasks"] if r["slug"] == "alpha")
        self.assertEqual((row["end_source"], row["total_min"]), ("pr merge time", 130.0))
        os.remove(cfg["pr_cache"])
        with patch.dict(os.environ, {"FIXTURE_MERGED": iso_at(14, 0)}):
            row = next(r for r in self.metrics.compute(cfg)["tasks"] if r["slug"] == "alpha")
        self.assertEqual((row["end_source"], row["total_min"]), ("merge commit date", 120.0), "a PR number from another numbering is not trusted")
        cfg["gh"] = [str(self.root / "no-such-gh")]
        row = next(r for r in self.metrics.compute(cfg)["tasks"] if r["slug"] == "alpha")
        self.assertEqual(row["total_min"], 120.0)

    def test_metrics_captain_tried_is_read_from_the_card_and_missing_is_null(self):
        scratch = {"HOME": str(self.root / "scratch-home"), "XDG_STATE_HOME": str(self.root / "scratch-home" / "state"),
                   "PASEO_HOME": str(self.root / "paseo-home")}
        patcher = patch.dict(os.environ, scratch)
        patcher.start()
        self.addCleanup(patcher.stop)
        cfg = self.metrics_cfg()
        state = Path(cfg["state_dir"])
        (state / "_archive").mkdir(exist_ok=True)
        (state / "alpha.md").write_text("---\nid: x\ncaptain_tried: yes\n---\n")
        (state / "_archive" / "beta.md").write_text("---\nid: x\ncaptain_tried: no\n---\n")
        (state / "gamma.md").write_text("---\nid: x\n---\n")
        (state / "delta.md").write_text("---\nid: x\ncaptain_tried: ' Yes '\n---\n")
        (state / "epsilon.md").write_text("---\nid: x\ncaptain_tried: maybe\n---\n")
        tasks = {r["slug"]: r["captain_tried"] for r in self.metrics.compute(cfg)["tasks"]}
        self.assertEqual((tasks["alpha"], tasks["beta"], tasks["gamma"]), (True, False, None))
        self.assertEqual([self.metrics.card_tried(cfg, s) for s in ("delta", "epsilon")], [True, None])

    def dispatch_cfg(self):
        """The metrics fixture plus cards with a `pr:` and the three kinds of dispatch the ledger reads."""
        scratch = {"HOME": str(self.root / "scratch-home"), "XDG_STATE_HOME": str(self.root / "scratch-home" / "state"),
                   "PASEO_HOME": str(self.root / "paseo-home")}
        patcher = patch.dict(os.environ, scratch)
        patcher.start()
        self.addCleanup(patcher.stop)
        cfg = self.metrics_cfg()
        repo, state = Path(cfg["repo_root"]), Path(cfg["state_dir"])
        for name, pr in (("alpha.md", 5), ("beta.md", 6), ("_archive/gamma.md", 7)):
            (state / name).parent.mkdir(exist_ok=True)
            (state / name).write_text("---\nid: x\npr: %d\n---\n" % pr)
        sessions = self.root / "claude" / "-metricsrepo" / "fo-1" / "subagents"

        def msg(at, ident, model, i, o, cr, cc):
            return {"type": "assistant", "timestamp": at, "cwd": str(repo), "uuid": "u-" + ident + at, "message": {
                "role": "assistant", "id": ident, "model": model, "content": [],
                "usage": {"input_tokens": i, "output_tokens": o, "cache_read_input_tokens": cr, "cache_creation_input_tokens": cc}}}

        def sub(name, description, order, at, rows=(), cwd=None, meta=None, **extra):
            (sessions).mkdir(parents=True, exist_ok=True)
            (sessions / (name + ".meta.json")).write_text(meta if meta is not None else json.dumps(
                {"description": description, "model": "opus", "pickedEffortModel": "claude-meta-model", **extra}))
            jsonl(sessions / (name + ".jsonl"), [{"type": "user", "timestamp": at, "cwd": cwd or str(repo), "message": {"role": "user", "content": order}}, *rows])
        opus, sonnet = "claude-opus-5-5", "claude-sonnet-5-5"
        sub("agent-s1", "verify: PR 6 handoff", "ORDER-S1 you check it. card /s/alpha.md", iso_at(13, 5), [
            msg(iso_at(13, 6), "m1", opus, 1, 1, 1, 1), msg(iso_at(13, 7), "m1", opus, 10, 5, 100, 20),
            msg(iso_at(13, 8), "m2", sonnet, 4, 6, 0, 0), msg(iso_at(13, 9), "m3", "<synthetic>", 900, 900, 0, 0)])
        sub("agent-s2", "build: alpha", "ORDER-S2 card /s/beta.md delegated-engineering:verify", iso_at(10, 20), effort="medium")
        sub("agent-s3", "Quick check", "ORDER-S3 delegated-engineering:review-diff of /s/gamma.md and alpha", iso_at(14, 10),
            [msg(iso_at(14, 11), "g1", opus, 3, 2, 0, 5)])
        sub("agent-s4", "Stage 2 feasibility evaluation", "ORDER-S4 alphabet and alpha-two only", iso_at(15))
        sub("agent-s5", "build: alpha", "ORDER-S5 elsewhere", iso_at(10, 30), cwd="/elsewhere/other")
        sub("agent-s6", "build: alpha", "ORDER-S6 too early", iso_at(9, day=5))
        sub("agent-s7", None, "ORDER-S7", iso_at(10, 40), meta="{not json")
        sub("agent-s8", "x", "ORDER-S8 broken \ud800 end", iso_at(15, 10))
        sub("agent-s9", "review-diff-learning-detail build", "ORDER-S9 nothing named", iso_at(15, 20))
        sub("agent-s10", "x", [{"type": "text", "text": "ORDER-S10"}, {"type": "text", "text": None}], iso_at(15, 30))

        def agent(ident, provider, title, at, sid, model, effort):
            (self.root / "agents" / "p").mkdir(parents=True, exist_ok=True)
            (self.root / "agents" / "p" / (ident + ".json")).write_text(json.dumps({
                "id": ident, "provider": provider, "title": title, "createdAt": at, "cwd": str(repo / ".worktrees" / "w"),
                "config": {"model": model, "thinkingOptionId": effort}, "persistence": {"provider": provider, "sessionId": sid}}))
        agent("p1", "claude", "verify: PR 5", iso_at(12, 30), "claude-session-p1", "claude-requested", "high")
        jsonl(self.root / "claude" / "p" / "claude-session-p1.jsonl", [
            {"type": "user", "timestamp": iso_at(12, 30), "message": {"role": "user", "content": "ORDER-P1"}},
            msg(iso_at(12, 31), "p1", opus, 7, 3, 0, 0)])
        agent("c1", "codex", "Review gamma", iso_at(14, 20), "codex-session-c1", "gpt-requested", None)
        jsonl(self.root / "codex" / "2026" / "12" / "08" / "rollout-x-codex-session-c1.jsonl", [
            {"type": "turn_context", "payload": {"model": "gpt-6.1-terra", "effort": "low"}},
            {"type": "turn_context", "payload": {"model": "gpt-6.2-astra", "effort": "high"}},
            {"type": "event_msg", "payload": {"type": "user_message", "message": "ORDER-C1"}},
            {"payload": {"type": "token_count", "info": {"total_token_usage": {"input_tokens": 1000, "cached_input_tokens": 400, "output_tokens": 50}}}}])
        fo_rows = [json.loads(line) for line in (self.root / "claude" / "-metricsrepo" / "fo-1.jsonl").read_text().splitlines()]
        jsonl(self.root / "claude" / "-metricsrepo" / "fo-main-session.jsonl", fo_rows)
        (self.root / "agents" / "p" / "m1.json").write_text(json.dumps({
            "id": "m1", "provider": "claude", "title": "Review beta", "createdAt": iso_at(15, 40), "cwd": str(repo / ".worktrees" / "w"),
            "config": None, "persistence": {"provider": "claude", "sessionId": "claude-session-m1", "metadata": ["x"]}}))
        agent("f1", "claude", "Build alpha", iso_at(8, 5), "fo-main-session", "claude-requested", None)
        agent("c2", "codex", "Verify beta", iso_at(13, 20), "codex-session-c2", None, None)
        item = lambda text: {"type": "response_item", "payload": {"type": "message", "role": "user", "content": [{"type": "input_text", "text": text}]}}
        jsonl(self.root / "codex" / "2026" / "12" / "08" / "rollout-x-codex-session-c2.jsonl", [
            item("# AGENTS.md instructions\nstanding rules"), {"type": "turn_context", "payload": {"model": "gpt-6.2-sol"}}, item("ORDER-C2 the task"),
            {"payload": {"type": "token_count", "info": {"total_token_usage": {"input_tokens": 10, "cached_input_tokens": 0, "output_tokens": 5}}}}])
        return cfg

    def ledger(self, cfg):
        return {e["order"].split()[0] if e["order"] else "-": e for e in self.metrics.compute(cfg)["dispatches"]}

    def test_dispatches_a_claude_subagent_gives_one_line_with_slug_stage_model_and_tokens_by_model(self):
        s1 = self.ledger(self.dispatch_cfg())["ORDER-S1"]
        self.assertEqual((s1["slug"], s1["stage"], s1["provider"], s1["at"]), ("beta", "verify", "claude", "2026-12-08T13:05:00+00:00"),
                         "'PR 6' in the description names the card whose pr: is 6, though the prompt cites another card's path; the verify prefix names the stage")
        self.assertEqual(s1["tokens_by_model"], {"claude-opus-5-5": 35, "claude-sonnet-5-5": 10},
                         "usage counts once per message id, the last row wins, and a synthetic row is no spend")
        self.assertEqual((s1["model"], s1["tokens"]["spent"], s1["tokens"]["cache_read"]), ("claude-opus-5-5", 45, 100),
                         "the model is the one that spent most, not the alias in the meta file")
        self.assertEqual(s1["order_path"], "work-orders/%s.txt" % s1["id"])

    def test_dispatches_the_description_beats_the_prompt_and_a_card_path_beats_a_bare_name(self):
        ledger = self.ledger(self.dispatch_cfg())
        s2, s3 = ledger["ORDER-S2"], ledger["ORDER-S3"]
        self.assertEqual((s2["slug"], s2["stage"]), ("alpha", "build"), "the slug in the description wins over the card path in the prompt")
        self.assertEqual((s3["slug"], s3["stage"]), ("gamma", "review"),
                         "a card path in the prompt beats an earlier-or-later bare slug, and a skill named in the prompt gives the stage")
        self.assertEqual((s2["model"], s2["tokens"], s2["tokens_by_model"]), ("opus", None, None),
                         "a dispatch with no usage keeps the meta file's own model, not the one its effort picker named, and shows tokens as missing, not 0")
        self.assertEqual((s2["effort"], ledger["ORDER-S1"]["effort"]), ("medium", None), "effort is the meta file's when it has one, else missing")

    def test_dispatches_one_that_names_nothing_has_no_slug_and_no_stage_and_foreign_ones_are_left_out(self):
        ledger = self.ledger(self.dispatch_cfg())
        s4 = ledger["ORDER-S4"]
        self.assertEqual((s4["slug"], s4["stage"]), (None, None), "'alpha-two' and 'alphabet' are not the card 'alpha'")
        for gone in ("ORDER-S5", "ORDER-S6", "ORDER-S7"):
            self.assertNotIn(gone, ledger, "another folder's agent, one before the start date and one with a damaged meta file are not listed")

    def test_dispatches_a_paseo_agent_takes_model_from_its_transcript_and_effort_from_its_record(self):
        p1 = self.ledger(self.dispatch_cfg())["ORDER-P1"]
        self.assertEqual((p1["slug"], p1["stage"], p1["provider"], p1["model"], p1["effort"]),
                         ("alpha", "verify", "claude", "claude-opus-5-5", "high"),
                         "the requested model in the record gives way to the model the transcript says answered")
        self.assertEqual(p1["tokens_by_model"], {"claude-opus-5-5": 10})

    def test_dispatches_a_paseo_task_and_stage_label_win_over_the_title_and_a_bad_label_falls_back(self):
        cfg = self.dispatch_cfg()
        repo = Path(cfg["repo_root"])

        def paseo(name, labels):
            (self.root / "agents" / "p" / (name + ".json")).write_text(json.dumps({
                "id": name, "provider": "claude", "title": "verify: PR 5", "createdAt": iso_at(16, 0),
                "cwd": str(repo / ".worktrees" / "w"), "config": None,
                "labels": labels, "persistence": {"provider": "claude", "sessionId": "claude-session-" + name}}))
            jsonl(self.root / "claude" / "p" / ("claude-session-" + name + ".jsonl"), [
                {"type": "user", "timestamp": iso_at(16, 0), "message": {"role": "user", "content": "ORDER-" + name}}])
        paseo("l1", {"task": "beta", "stage": "build"})
        paseo("l2", {"task": "no-such-card", "stage": "dance"})
        paseo("l3", {"task": 7, "stage": ["build"]})
        paseo("l4", {})
        ledger = self.ledger(cfg)
        self.assertEqual((ledger["ORDER-l1"]["slug"], ledger["ORDER-l1"]["stage"]), ("beta", "build"),
                         "a task label that names a card and a stage label in STAGE_WORDS win over the title 'verify: PR 5'")
        self.assertEqual((ledger["ORDER-l2"]["slug"], ledger["ORDER-l2"]["stage"]), ("alpha", "verify"),
                         "a task label naming no card and a stage label outside STAGE_WORDS fall back to the title's PR 5 and verify prefix")
        self.assertEqual((ledger["ORDER-l3"]["slug"], ledger["ORDER-l3"]["stage"]), ("alpha", "verify"),
                         "non-string labels are ignored and the guess is used")
        self.assertEqual((ledger["ORDER-l4"]["slug"], ledger["ORDER-l4"]["stage"]), ("alpha", "verify"),
                         "a record without labels gives the same line as before the labels were read")

    def test_dispatches_a_stage_word_followed_by_a_hyphen_is_not_a_stage(self):
        s9 = self.ledger(self.dispatch_cfg())["ORDER-S9"]
        self.assertEqual(s9["stage"], None, "'review-diff-learning-detail' names no stage")

    def test_dispatches_a_malformed_record_is_skipped_and_the_rest_are_still_listed(self):
        ledger = self.ledger(self.dispatch_cfg())
        self.assertIn("ORDER-S10", ledger, "a content item whose text is null does not stop the run")
        m1 = [e for e in ledger.values() if e["provider"] == "claude" and e["stage"] == "review" and e["slug"] == "beta"]
        self.assertEqual(len(m1), 1, "a Paseo record whose metadata and config are not objects is still a dispatch, with nothing from them")

    def test_dispatches_a_lone_surrogate_in_a_prompt_does_not_stop_the_outputs(self):
        cfg = self.dispatch_cfg()
        out = self.root / "out"
        self.metrics.write_outputs(cfg, str(out))
        lines = [json.loads(line) for line in (out / "dispatches.jsonl").read_text().splitlines()]
        written = {line["id"]: (out / line["order_path"]).read_text() for line in lines if line["order_path"]}
        escaped = "ORDER-S8 broken \\ud800 end"
        self.assertEqual(sum(text == escaped for text in written.values()), 1, "the lone surrogate is written as an escape, not an error")
        self.assertTrue((out / "metrics-latest.json").exists())

    def test_dispatches_a_line_stays_after_the_host_deletes_its_transcript(self):
        cfg = self.dispatch_cfg()
        out = self.root / "out"
        self.metrics.write_outputs(cfg, str(out))
        before = [json.loads(x) for x in (out / "dispatches.jsonl").read_text().splitlines()]
        gone = self.root / "claude" / "-metricsrepo" / "fo-1" / "subagents" / "agent-s1"
        gone.with_suffix(".jsonl").unlink()
        gone.with_suffix(".meta.json").unlink()
        self.metrics.write_outputs(cfg, str(out))
        after = [json.loads(x) for x in (out / "dispatches.jsonl").read_text().splitlines()]
        self.assertEqual([x["id"] for x in after], [x["id"] for x in before], "the deleted one stays and none is listed twice")
        s1 = next(x for x in after if x["slug"] == "beta" and x["stage"] == "verify")
        self.assertEqual(s1["tokens_by_model"], {"claude-opus-5-5": 35, "claude-sonnet-5-5": 10})
        self.assertTrue((out / s1["order_path"]).exists())
        beta = next(t for t in json.loads((out / "metrics-latest.json").read_text())["tasks"] if t["slug"] == "beta")
        self.assertEqual(beta["tokens_by_model"], {"claude-opus-5-5": 35, "claude-sonnet-5-5": 10, "gpt-6.2-sol": 15},
                         "a task's split is summed from the kept ledger, so it survives the cleanup too")

    def test_dispatches_a_paseo_backed_line_keeps_what_its_deleted_transcript_gave(self):
        cfg = self.dispatch_cfg()
        out = self.root / "out"
        self.metrics.write_outputs(cfg, str(out))
        read = lambda: {x["id"]: x for x in map(json.loads, (out / "dispatches.jsonl").read_text().splitlines())}
        before = read()
        orders = {i: (out / x["order_path"]).read_text() for i, x in before.items() if x["order_path"]}
        (self.root / "codex" / "2026" / "12" / "08" / "rollout-x-codex-session-c1.jsonl").unlink()
        (self.root / "claude" / "p" / "claude-session-p1.jsonl").unlink()
        self.metrics.write_outputs(cfg, str(out))
        after = read()
        backed = [i for i, x in before.items() if x["provider"] == "codex" and x["slug"] == "gamma" or x["slug"] == "alpha" and x["stage"] == "verify" and x["provider"] == "claude" and x["effort"] == "high"]
        self.assertEqual(len(backed), 2, "the Codex rollout's line and the Paseo Claude transcript's line")
        for did in backed:
            self.assertEqual(after[did], before[did], "the Paseo record is read again but gives no tokens, order, model or effort; the kept ones stay")
            self.assertEqual((out / after[did]["order_path"]).read_text(), orders[did], "the work order is not overwritten with an empty one")
            self.assertNotEqual(orders[did], "")
        self.assertEqual(sum(x["tokens"] is not None for x in after.values()), sum(x["tokens"] is not None for x in before.values()))
        gamma = next(t for t in json.loads((out / "metrics-latest.json").read_text())["tasks"] if t["slug"] == "gamma")
        self.assertEqual(gamma["tokens_by_model"], {"claude-opus-5-5": 10, "gpt-6.2-astra": 650, "unknown": 10})

    def test_dispatches_a_damaged_or_incomplete_kept_line_is_dropped_and_an_old_one_too(self):
        cfg = self.dispatch_cfg()
        out = self.root / "out"
        out.mkdir()
        full = {"id": "claude-aaaaaaaaaaaa", "at": "2026-12-09T01:00:00+00:00", "slug": None, "stage": None, "provider": "claude", "model": "m",
                "effort": None, "order_path": None, "tokens": None, "tokens_by_model": {"m": 5}}
        lines = [full, {"id": "claude-bbbbbbbbbbbb"}, dict(full, id="claude-cccccccccccc", at="not a time"),
                 dict(full, id="claude-dddddddddddd", tokens_by_model="text"), dict(full, id="claude-eeeeeeeeeeee", tokens_by_model={"m": "x"}),
                 dict(full, id="claude-ffffffffffff", at=None), {k: v for k, v in dict(full, id="claude-hhhhhhhhhhhh").items() if k != "slug"}, dict(full, id="claude-gggggggggggg", at="2026-12-01T01:00:00+00:00")]
        (out / "dispatches.jsonl").write_text("".join(json.dumps(x) + "\n" for x in lines) + "{broken\n[1]\n")
        self.metrics.write_outputs(cfg, str(out))
        ids = {x["id"] for x in map(json.loads, (out / "dispatches.jsonl").read_text().splitlines())}
        self.assertIn("claude-aaaaaaaaaaaa", ids, "a complete line is kept")
        self.assertEqual({i for i in ids if i.startswith("claude-") and i[7:] == i[7] * 12} - {"claude-aaaaaaaaaaaa", "claude-gggggggggggg"}, set(),
                         "a line with missing keys, an unreadable time or a wrong shape is not kept")
        self.assertNotIn("claude-gggggggggggg", ids, "a kept line older than the start date is dropped")

    def test_dispatches_the_same_records_reached_by_another_path_give_the_same_ids(self):
        cfg = self.dispatch_cfg()
        out = self.root / "out"
        self.metrics.write_outputs(cfg, str(out))
        read = lambda: [json.loads(line) for line in (out / "dispatches.jsonl").read_text().splitlines()]
        before = read()
        (self.root / "claude-link").symlink_to(self.root / "claude", target_is_directory=True)
        self.metrics.write_outputs(dict(cfg, claude_projects=str(self.root / "claude-link")), str(out))
        after = read()
        self.assertEqual([x["id"] for x in after], [x["id"] for x in before], "no line is listed twice, none is new")
        beta = next(t for t in json.loads((out / "metrics-latest.json").read_text())["tasks"] if t["slug"] == "beta")
        self.assertEqual(beta["tokens_by_model"], {"claude-opus-5-5": 35, "claude-sonnet-5-5": 10, "gpt-6.2-sol": 15})

    def test_dispatches_a_paseo_record_whose_persistence_is_not_an_object_is_skipped(self):
        cfg = self.dispatch_cfg()
        (self.root / "agents" / "p" / "bad.json").write_text(json.dumps({
            "id": "bad", "provider": "claude", "title": "x", "createdAt": iso_at(15, 50), "cwd": str(Path(cfg["repo_root"]) / "w"), "persistence": "text"}))
        self.assertIn("ORDER-S1", self.ledger(cfg))

    def test_dispatches_a_main_first_officer_session_is_not_a_dispatch(self):
        cfg = self.dispatch_cfg()
        self.assertIn("fo-main-session.jsonl", [Path(f["path"]).name for f in self.metrics.main_fo_sessions(cfg, cfg["since"])])
        self.assertNotIn("start", self.ledger(cfg), "the Paseo record of a session that is a main first officer is not a worker")

    def test_dispatches_a_codex_rollout_gives_its_model_effort_and_net_tokens(self):
        cfg = self.dispatch_cfg()
        c1 = self.ledger(cfg)["ORDER-C1"]
        self.assertEqual((c1["slug"], c1["stage"], c1["provider"], c1["model"], c1["effort"]),
                         ("gamma", "review", "codex", "gpt-6.2-astra", "high"))
        self.assertEqual((c1["tokens"]["spent"], c1["tokens"]["cache_read"], c1["tokens_by_model"]), (650, 400, {"gpt-6.2-astra": 650}),
                         "cached input is not spend")
        c2 = self.ledger(cfg)["ORDER-C2"]
        self.assertEqual((c2["slug"], c2["stage"], c2["model"]), ("beta", "verify", "gpt-6.2-sol"),
                         "a rollout without a user_message event gives its order from the first user message that is not injected instructions")

    def test_dispatches_each_task_gains_tokens_by_model_over_all_its_dispatches(self):
        cfg = self.dispatch_cfg()
        rows = {r["slug"]: r for r in self.metrics.compute(cfg)["tasks"]}
        self.assertEqual(rows["beta"]["tokens_by_model"], {"claude-opus-5-5": 35, "claude-sonnet-5-5": 10, "gpt-6.2-sol": 15})
        self.assertEqual(rows["gamma"]["tokens_by_model"], {"claude-opus-5-5": 10, "gpt-6.2-astra": 650, "unknown": 10},
                         "a record that names no model is kept under 'unknown', not dropped")
        self.assertEqual(rows["alpha"]["tokens_by_model"]["claude-opus-5-5"], 10)

    def outcome_cfg(self):
        cfg = self.dispatch_cfg()
        reviews = self.root / "review-cards"
        (reviews / "_archive").mkdir(parents=True)
        for name, task, pr, rnd in (("pr-5.md", "alpha", "5", "4"), ("_archive/pr-5b.md", "alpha", "5", "2"),
                                    ("public-pr-5.md", "beta", "5", "8"), ("small-pr-5.md", "", "5", "9"), ("public-pr-6.md", "", "6", "3"),
                                    ("pr-6.md", "alpha", "6", "9"), ("pr-6b.md", "docs/dev/beta (a note)", "6", "5"), ("pr-7.md", "gamma", "7", "")):
            (reviews / name).write_text("---\ntitle: Review\ntask: %s\npr: %s\nround: %s\n---\nround: 7\n" % (task, pr, rnd))
        prices = self.root / "prices.json"
        full = lambda i, o, r, w: {"input": i, "output": o, "cache_read": r, "cache_write_5m": w}
        prices.write_text(json.dumps({"prices": {"unknown": full(1000, 10000, 100, 2000), "claude-opus-5-5": full(1000, 10000, 100, 2000),
                                                 "bad": {"input": 1}}}))
        cfg.update(review_dir=str(reviews), price_table=str(prices))
        return cfg

    def compute_outcome(self):
        cfg = self.outcome_cfg()
        return self.metrics.compute(cfg)

    def test_outcome_review_round_is_the_round_of_the_review_card_with_the_same_pr_that_names_the_task(self):
        rows = {r["slug"]: r for r in self.compute_outcome()["tasks"]}
        self.assertEqual(rows["alpha"]["review_round"], 4, "the highest round among its own cards, archived included; beta's card of PR 5 is not its")
        self.assertEqual(rows["beta"]["review_round"], 5, "PR 6: alpha's card is another task's, the card naming no task is the fallback, and a task written as a path with a note still names beta")
        self.assertIsNone(rows["gamma"]["review_round"], "a card with no round says nothing")

    def test_outcome_review_round_is_null_without_a_review_folder(self):
        cfg = self.outcome_cfg()
        cfg["review_dir"] = None
        self.assertTrue(all(r["review_round"] is None for r in self.metrics.compute(cfg)["tasks"]))

    def test_outcome_cost_prices_the_four_token_kinds_of_each_dispatch_and_is_null_when_any_model_has_no_price(self):
        cfg = self.outcome_cfg()
        rows = {r["slug"]: r for r in self.metrics.compute(cfg)["tasks"]}
        self.assertEqual(rows["alpha"]["cost_usd"], 13.028)
        self.assertIsNone(rows["beta"]["cost_usd"], "one dispatch spans two models and another is unpriced")
        self.assertIsNone(rows["gamma"]["cost_usd"], "gpt-6.2-astra has no price")
        cfg["price_table"] = str(self.root / "no-such-prices.json")
        self.assertTrue(all(r["cost_usd"] is None for r in self.metrics.compute(cfg)["tasks"]))

    def test_outcome_cost_ignores_a_price_entry_with_a_number_missing(self):
        cfg = self.outcome_cfg()
        dispatch = {"tokens_by_model": {"bad": 1}, "tokens": {"input": 1, "output": 0, "cache_read": 0, "cache_creation": 0}}
        prices = self.metrics.load_prices(cfg["price_table"])
        self.assertNotIn("bad", prices)
        self.assertIsNone(self.metrics.task_cost([dispatch], prices))
        priced = {"claude-opus-5-5": prices["claude-opus-5-5"]}
        for tokens in (None, {"input": 1}):
            self.assertIsNone(self.metrics.task_cost([dict(dispatch, tokens_by_model={"claude-opus-5-5": 1}, tokens=tokens)], priced),
                              "a kept ledger line with an unreadable token split does not stop the run")

    def test_outcome_cost_of_the_shipped_price_table_has_a_dated_cited_entry_for_each_price(self):
        self.metrics_cfg()
        table = json.loads((PACKAGE / "model-prices.json").read_text())
        priced = self.metrics.load_prices(str(PACKAGE / "model-prices.json"))
        self.assertTrue(priced)
        for model in priced:
            self.assertRegex(table["prices"][model]["as_of"], r"^\d{4}-\d{2}-\d{2}$")
            self.assertTrue(table["prices"][model]["source"])

    def test_outcome_use_rate_counts_tokens_of_dispatches_whose_stage_is_new_to_the_task(self):
        self.metrics_cfg()

        def d(at, stage, n):
            return {"at": at, "stage": stage, "tokens_by_model": {"m": n} if n else None}
        mine = [d("2026-12-08T13:00", "build", 30), d("2026-12-08T10:00", "build", 100), d("2026-12-08T11:00", "verify", 50),
                d("2026-12-08T12:00", "review", 20), d("2026-12-08T14:00", "verify", 0)]
        self.assertEqual(self.metrics.use_rate(mine), 0.85, "170 of 200: the later build is a repeat, in time order not list order")
        self.assertIsNone(self.metrics.use_rate(mine + [d("2026-12-08T15:00", None, 5)]), "a dispatch with tokens and no stage")
        self.assertEqual(self.metrics.use_rate(mine + [d("2026-12-08T15:00", None, 0)]), 0.85, "no tokens, nothing unknown")
        self.assertIsNone(self.metrics.use_rate([]))
        self.assertIsNone(self.metrics.use_rate([d("2026-12-08T10:00", "build", 0)]))

    def test_outcome_use_rate_reaches_the_task_rows(self):
        rows = {r["slug"]: r for r in self.compute_outcome()["tasks"]}
        self.assertEqual(rows["beta"]["use_rate"], 0.75)
        self.assertIsNone(rows["alpha"]["use_rate"], "one of its dispatches with tokens has no stage")

    def test_outcome_coverage_is_shares_per_day_and_overall_and_shows_a_mostly_null_field(self):
        result = self.compute_outcome()
        every = {"tasks_with_tokens": 1.0, "review_round": 0.667, "cost_usd": 0.333, "use_rate": 0.333, "dispatches_with_slug": 0.75}
        self.assertEqual(result["all"]["coverage"], every)
        self.assertEqual([d["coverage"] for d in result["days"]], [every])
        rows = [{"tokens_by_model": {"m": 1}, "review_round": 2, "cost_usd": 0.0, "use_rate": None},
                {"tokens_by_model": None, "review_round": None, "cost_usd": None, "use_rate": None},
                {"tokens_by_model": {"m": 2}, "review_round": None, "cost_usd": None, "use_rate": None}]
        self.assertEqual(self.metrics.coverage(rows, [{"slug": "a"}, {"slug": None}, {"slug": None}, {"slug": None}]),
                         {"tasks_with_tokens": 0.667, "review_round": 0.333, "cost_usd": 0.333, "use_rate": 0.0, "dispatches_with_slug": 0.25})
        self.assertEqual(self.metrics.coverage([], []), dict.fromkeys(every))

    def test_outcome_cost_is_null_for_a_dispatch_spanning_two_priced_models(self):
        cfg = self.outcome_cfg()
        prices = self.metrics.load_prices(cfg["price_table"])
        tokens = {"input": 1, "output": 0, "cache_read": 0, "cache_creation": 0}
        self.assertIsNone(self.metrics.task_cost([{"tokens_by_model": {"claude-opus-5-5": 1, "unknown": 1}, "tokens": tokens}], prices))

    def test_outcome_review_round_falls_back_to_a_card_naming_no_task(self):
        self.outcome_cfg()
        self.assertEqual(self.metrics.review_round({5: [("", 2), ("other", 4)]}, 5, "mine"), 2)
        self.assertIsNone(self.metrics.review_round({5: [("other", 4)]}, 5, "mine"))

    def test_outcome_day_coverage_counts_only_that_days_dispatches(self):
        cfg = self.outcome_cfg()
        first = self.metrics.compute(cfg)
        os.makedirs(cfg["ledger_dir"], exist_ok=True)
        line = {"id": "kept-other-day", "at": "2099-01-01T00:00:00+00:00", "slug": None, "stage": None, "provider": "claude",
                "model": None, "effort": None, "order_path": None, "tokens": None, "tokens_by_model": None}
        with open(os.path.join(cfg["ledger_dir"], "dispatches.jsonl"), "w") as f:
            f.write(json.dumps(line) + "\n")
        again = self.metrics.compute(cfg)
        self.assertEqual([d["coverage"] for d in again["days"] if d["day"] == first["days"][0]["day"]], [first["days"][0]["coverage"]])
        self.assertNotEqual(again["all"]["coverage"], first["all"]["coverage"])

    def test_outcome_the_default_sources_sit_beside_the_program(self):
        cfg = self.outcome_cfg()
        built = self.metrics.build_cfg(cfg["repo_root"], cfg["state_dir"], str(self.root / "o2"), env={})
        self.assertEqual(Path(built["price_table"]).resolve(), Path(self.metrics.__file__).resolve().parent / "model-prices.json")
        self.assertEqual(Path(built["review_dir"]), Path(cfg["repo_root"]) / "docs" / "review" / ".spacedock-state")
        moved = self.metrics.build_cfg(cfg["repo_root"], cfg["state_dir"], str(self.root / "o2"),
                                       env={"WATCHER_METRICS_REVIEW_DIR": "/r", "WATCHER_METRICS_PRICES": "/p.json"})
        self.assertEqual((moved["review_dir"], moved["price_table"]), ("/r", "/p.json"))

    def test_dispatches_the_run_writes_the_ledger_and_the_work_orders_beside_the_metrics(self):
        cfg = self.dispatch_cfg()
        out = self.root / "out"
        result = self.metrics.write_outputs(cfg, str(out))
        lines = [json.loads(x) for x in (out / "dispatches.jsonl").read_text().splitlines()]
        self.assertEqual(len(lines), len(result["dispatches"]))
        self.assertEqual([x["at"] for x in lines], sorted(x["at"] for x in lines), "oldest first")
        s1 = next(x for x in lines if x["slug"] == "beta" and x["stage"] == "verify")
        self.assertNotIn("order", s1, "the work order is in its own file, not in the line")
        given = "ORDER-S1 you check it. card /s/alpha.md"
        self.assertEqual((out / s1["order_path"]).read_text(), given)
        latest = json.loads((out / "metrics-latest.json").read_text())
        beta = next(t for t in latest["tasks"] if t["slug"] == "beta")
        self.assertEqual(beta["tokens_by_model"], {"claude-opus-5-5": 35, "claude-sonnet-5-5": 10, "gpt-6.2-sol": 15})
        self.assertNotIn("dispatches", latest)
        self.metrics.write_outputs(cfg, str(out))
        self.assertEqual(len((out / "dispatches.jsonl").read_text().splitlines()), len(lines), "a second run rewrites, it does not append")

    def test_metrics_a_shared_wait_is_cut_at_local_midnight(self):
        cfg = self.metrics_cfg()
        zone = timezone(timedelta(hours=8))
        cut = self.metrics.split_by_day([(datetime(2026, 12, 8, 15, 30, tzinfo=timezone.utc), datetime(2026, 12, 8, 17, 0, tzinfo=timezone.utc))], zone)
        self.assertEqual({day: self.metrics.merge_intervals(iv) for day, iv in cut.items()}, {"2026-12-08": 30.0, "2026-12-09": 60.0})

    def test_metrics_page_is_one_offline_chinese_file(self):
        cfg = self.metrics_cfg()
        page = self.metrics.render_html(self.metrics.compute(cfg))
        self.assertIn('lang="zh-Hant"', page)
        self.assertIn("每日中位數", page)
        alpha_row = re.search(r"<tr><td>alpha</td>.*?</tr>", page).group(0)
        self.assertEqual(re.findall(r"<td class=\"n\">([^<]*)</td>", alpha_row), ["1", "120.0", "45.0", "75.0", "904", "137"])
        for outward in ("http://", "https://", "<script", "<link", "src="):
            self.assertNotIn(outward, page)

    def metrics_run_setup(self):
        self.install()
        self.progress_stub()
        repo, _state, env = build_metrics_sources(self.root)
        self.env.update(env)
        for workflow in ("council", "learn", "plan", "review"):
            other = repo / "docs" / workflow / ".spacedock-state"
            other.mkdir(parents=True)
            git(other, "init", "-q")
            git(other, "commit", "-q", "--allow-empty", "-m", "dispatch: %s-card entering build" % workflow, when=iso_at(15))
        self.write(self.instance / "projects.json", [{"root": str(repo), "notify": "chief", "progress_workspace": self.WS}])
        return repo

    def test_metrics_run_writes_the_tables_and_replaces_the_deliverable_each_day(self):
        repo = self.metrics_run_setup()
        self.cli("metrics", "run")
        out = self.metrics_out()
        data = json.loads((out / "metrics-latest.json").read_text())
        self.assertEqual(sorted(r["slug"] for r in data["tasks"]), ["alpha", "beta", "gamma"])
        self.assertIn("任務指標", (out / "report.html").read_text())
        published = repo.resolve() / "progress-files" / "task-metrics"
        (first,) = self.board(repo)["deliverables"].items()
        self.assertEqual((first[1]["kind"], first[1]["path"]), ("report", "progress-files/task-metrics/report.html"),
                         "the page is registered from inside the worktree, shown root-relative as the real command does")
        self.assertEqual((published / "report.html").read_text(), (out / "report.html").read_text())
        self.assertEqual(json.loads((published / "metrics-latest.json").read_text())["tasks"], data["tasks"])
        self.cli("metrics", "run")
        board = self.board(repo)
        (second,) = board["deliverables"].items()
        self.assertNotEqual(first[0], second[0], "yesterday's deliverable is removed and today's added")
        adds = [c for c in board["calls"] if c[:2] == ["deliverable", "add"]]
        self.assertEqual(len(adds), 2, "one add a day although the project keeps five state checkouts")
        self.assertEqual(board["leaks"], [])
        state = json.loads((self.instance / "state" / "metrics" / "state.json").read_text())
        self.assertEqual(state["done_day"], datetime.now(timezone.utc).astimezone().date().isoformat())
        self.assertEqual(sorted(str(f.relative_to(repo)) for f in repo.glob("**/report.html")), ["progress-files/task-metrics/report.html"],
                         "nothing but the published page is written into the repository")

    def test_metrics_the_tasks_are_those_of_the_dev_workflow_only(self):
        repo = self.metrics_run_setup()
        self.cli("metrics", "run")
        data = json.loads((self.metrics_out() / "metrics-latest.json").read_text())
        self.assertEqual(sorted(r["slug"] for r in data["tasks"]), ["alpha", "beta", "gamma"], "no council, learn, plan or review card")

    def test_metrics_yesterdays_deliverable_is_removed_only_when_the_run_still_lists_it_as_ours(self):
        repo = self.metrics_run_setup()
        self.cli("metrics", "run")
        (ours,) = self.board(repo)["deliverables"]
        clean = {k: v for k, v in self.env.items() if not k.startswith("PASEO_")}
        clean["PASEO_WORKSPACE_ID"] = self.WS
        for args in (["start", "the next run"], ["deliverable", "add", "a screenshot", "/tmp/shot.png"]):
            subprocess.run([str(self.bin / "paseo-progress"), *args], cwd=repo, env=clean, check=True, capture_output=True)
        (theirs,) = self.board(repo)["deliverables"]
        self.assertEqual(theirs, ours, "the new run's first deliverable has the id the record holds")
        self.cli("metrics", "run")
        board = self.board(repo)
        self.assertEqual(sorted(d["title"] for d in board["deliverables"].values()), ["a screenshot", "任務指標：開工後問我、耗時、token"])
        self.assertEqual([c for c in board["calls"] if c[:2] == ["deliverable", "remove"]], [], "another agent's deliverable is left alone")

    def metrics_out(self):
        (folder,) = (self.instance / "state" / "metrics").glob("metricsrepo-*")
        return folder

    def alerts(self):
        return (self.instance / "state" / "alerts.log").read_text()

    def more_fo_sessions(self, cfg, sessions):
        """Extra main first officer sessions: {name: [(time, blocks or None for a typed message)]}; each is made of
        three typed messages first so it counts as one, and every row sits in the repository."""
        cwd = cfg["repo_root"]
        for name, rows in sessions.items():
            body = [fo_row("user", iso_at(7, m), "hello", cwd=cwd) for m in (1, 2, 3)]
            for at, blocks in rows:
                body.append(fo_row("user", at, "ok", cwd=cwd) if blocks is None else
                            fo_row("assistant", at, blocks=blocks, usage={"input_tokens": 0, "output_tokens": 0}, cwd=cwd))
            jsonl(self.root / "claude" / "-metricsrepo" / (name + ".jsonl"), body)

    def day_8(self, cfg):
        result = self.metrics.compute(cfg)
        rows = {r["slug"]: r for r in result["tasks"]}
        return rows, next(d for d in result["days"] if d["day"] == "2026-12-08"), result

    def test_metrics_a_progress_question_follows_the_turn_that_asked_it_else_the_day(self):
        cfg = self.metrics_cfg()
        before_rows, before_day, _ = self.day_8(cfg)
        ask = {"type": "tool_use", "name": "mcp__paseo__progress_question_ask", "input": {"title": "gamma thing", "question": "q"}}
        self.more_fo_sessions(cfg, {"fo-session-3": [(iso_at(14, 10), [say("gamma"), ask]), (iso_at(14, 25), None)]})
        with open(self.root / "progress" / "metricsrepo-1" / "progress.jsonl", "a") as f:
            for event in ({"type": "question.ask", "ts": iso_at(14, 10, 8).replace(":00Z", ":30Z"), "id": "Q11", "title": "unrelated", "question": "x"},
                          {"type": "question.answer", "ts": iso_at(14, 20), "id": "Q11"},
                          {"type": "question.ask", "ts": iso_at(12, 20), "id": "Q12", "title": "names no task", "question": "x"},
                          {"type": "question.answer", "ts": iso_at(12, 50), "id": "Q12"}):
                f.write(json.dumps(event) + "\n")
        rows, day, _ = self.day_8(cfg)
        self.assertEqual((before_rows["gamma"]["q_after"], before_rows["gamma"]["wait_min"]), (0, 0.0))
        self.assertEqual((rows["gamma"]["q_after"], rows["gamma"]["wait_min"]), (1, 9.5), "the turn that asked names gamma")
        self.assertEqual((before_day["shared_wait_min"], day["shared_wait_min"]), (10.0, 40.0),
                         "a question no turn and no ticket places is the day's shared wait")

    def ask_call(self, title):
        return {"type": "tool_use", "name": "mcp__paseo__progress_question_ask", "input": {"title": title, "question": "q"}}

    def questions_with_asks(self, cfg, sessions, events):
        self.more_fo_sessions(cfg, sessions)
        with open(self.root / "progress" / "metricsrepo-1" / "progress.jsonl", "a") as f:
            for event in events:
                f.write(json.dumps(event) + "\n")
        stores = self.metrics.load_stores(cfg)
        fo = self.metrics.first_officer(cfg, {"alpha", "beta", "gamma"}, stores, cfg["zone"], cfg["since"])
        qs, unclaimed = self.metrics.questions_by_task(stores, ["alpha", "beta", "gamma"], fo["asked"], self.metrics.main_stores(cfg, stores))
        return {slug: sorted(q["id"] for q in found) for slug, found in qs.items()}, sorted(q["id"] for q in unclaimed)

    def test_metrics_a_questions_own_ticket_beats_a_nearby_turn_of_another_task(self):
        cfg = self.metrics_cfg()
        ids, _ = self.questions_with_asks(
            cfg, {"fo-session-3": [(iso_at(14, 10), [say("gamma"), self.ask_call("gamma q")]), (iso_at(14, 25), None)]},
            [{"type": "question.ask", "ts": iso_at(14, 10, 8).replace(":00Z", ":20Z"), "id": "Q20", "ticket": "T01", "title": "tied", "question": "x"}])
        self.assertEqual((ids["beta"], ids["gamma"]), (["Q20", "Q4"], []), "T01 names beta by then; the gamma turn beside it does not take it")

    def test_metrics_two_asks_seconds_apart_for_different_tasks_each_keep_their_own_question(self):
        cfg = self.metrics_cfg()
        ids, unclaimed = self.questions_with_asks(
            cfg, {"fo-session-3": [(iso_at(14, 10), [say("gamma"), self.ask_call("gamma q")]), (iso_at(14, 25), None)],
                  "fo-session-4": [(iso_at(14, 10, 8).replace(":00Z", ":20Z"), [say("alpha"), self.ask_call("alpha q")]), (iso_at(14, 26), None)]},
            [{"type": "question.ask", "ts": iso_at(14, 10, 8).replace(":00Z", ":05Z"), "id": "Q30", "title": "gamma q", "question": "x"},
             {"type": "question.ask", "ts": iso_at(14, 10, 8).replace(":00Z", ":25Z"), "id": "Q31", "title": "alpha q", "question": "x"},
             {"type": "question.ask", "ts": iso_at(14, 10, 8).replace(":00Z", ":15Z"), "id": "Q32", "title": "a third title", "question": "x"},
             {"type": "question.answer", "ts": iso_at(14, 40), "id": "Q32"}])
        self.assertEqual((ids["gamma"], ids["alpha"]), (["Q30"], ["Q1", "Q2", "Q31"]), "Q31 is alpha's, Q30 gamma's")
        self.assertIn("Q32", unclaimed, "a question whose own call is not found, with two calls beside it, is the day's shared wait")

    def test_metrics_a_bare_time_match_needs_exactly_one_call_beside_the_question(self):
        cfg = self.metrics_cfg()
        ids, unclaimed = self.questions_with_asks(
            cfg, {"fo-session-3": [(iso_at(14, 10), [say("gamma"), self.ask_call("g1")]),
                                   (iso_at(14, 10, 8).replace(":00Z", ":10Z"), [say("gamma"), self.ask_call("g2")]), (iso_at(14, 25), None)]},
            [{"type": "question.ask", "ts": iso_at(14, 10, 8).replace(":00Z", ":05Z"), "id": "Q40", "title": "neither", "question": "x"},
             {"type": "question.answer", "ts": iso_at(14, 40), "id": "Q40"},
             {"type": "question.ask", "ts": iso_at(16, 0), "id": "Q41", "title": "no call at all", "question": "x"},
             {"type": "question.answer", "ts": iso_at(16, 10), "id": "Q41"}])
        self.assertEqual((ids["gamma"], sorted(set(unclaimed) & {"Q40", "Q41"})), ([], ["Q40", "Q41"]))

    def test_metrics_waits_of_overlapping_sessions_are_a_union_not_a_sum(self):
        cfg = self.metrics_cfg()
        _, before, _ = self.day_8(cfg)
        self.more_fo_sessions(cfg, {"fo-session-3": [(iso_at(15, 0), [say("x"), asks("decision")]), (iso_at(15, 30), None)],
                                    "fo-session-4": [(iso_at(15, 5), [say("y"), asks("decision")]), (iso_at(15, 25), None)]})
        _, day, _ = self.day_8(cfg)
        self.assertEqual(day["shared_wait_min"] - before["shared_wait_min"], 30.0)

    def test_metrics_the_main_fos_own_subagents_count_to_the_task_their_prompt_names(self):
        cfg = self.metrics_cfg()
        before_rows, before_day, _ = self.day_8(cfg)
        self.more_fo_sessions(cfg, {"fo-session-3": [(iso_at(14, 10), [say("nothing"), asks("decision")])]})
        folder = self.root / "claude" / "-metricsrepo" / "fo-session-3" / "subagents"

        def worker(name, prompt, ident):
            usage = {"input_tokens": 20, "output_tokens": 10}
            jsonl(folder / name, [fo_row("user", iso_at(14, 12), prompt),
                                  fo_row("assistant", iso_at(14, 13)) | {"message": {"role": "assistant", "id": ident, "content": [], "usage": usage}},
                                  fo_row("assistant", iso_at(14, 14)) | {"message": {"role": "assistant", "id": ident, "content": [], "usage": usage}}])
        worker("agent-a.jsonl", "verify gamma", "v1")
        worker("agent-b.jsonl", "review something else", "v2")
        rows, day, _ = self.day_8(cfg)
        self.assertEqual((before_rows["gamma"]["tokens_fo"], rows["gamma"]["tokens_fo"]), (None, 30), "once per message id")
        self.assertEqual((before_day["shared_fo_tokens"], day["shared_fo_tokens"]), (28, 58))

    def test_metrics_the_main_fo_is_not_also_counted_as_a_named_agent(self):
        cfg = self.metrics_cfg()
        before_rows, _, _ = self.day_8(cfg)
        self.more_fo_sessions(cfg, {"fo-session-3": [(iso_at(10, 20), [say("alpha")])]})
        jsonl(self.root / "claude" / "-metricsrepo" / "fo-session-3.jsonl", [
            fo_row("user", iso_at(7, m), "hello", cwd=cfg["repo_root"]) for m in (1, 2, 3)] + [
            fo_row("assistant", iso_at(10, 20), blocks=[say("alpha"), asks("decision")], cwd=cfg["repo_root"]) |
            {"message": {"role": "assistant", "id": "big", "content": [say("alpha"), asks("decision")], "usage": {"input_tokens": 5000, "output_tokens": 5000}}}])
        (self.root / "agents" / "p" / "a9.json").write_text(json.dumps({
            "id": "a9", "provider": "claude", "title": "Build alpha again", "createdAt": iso_at(10, 20), "cwd": cfg["repo_root"] + "/.worktrees/w",
            "persistence": {"provider": "claude", "sessionId": "fo-session-3"}}))
        rows, _, _ = self.day_8(cfg)
        self.assertEqual(rows["alpha"]["tokens_agents"], before_rows["alpha"]["tokens_agents"], "a main FO session is not a dispatched agent")

    def test_metrics_a_state_folder_belongs_to_one_project_root(self):
        self.install()
        with self.installed_runtime() as runtime:
            names = {runtime["metrics_out_dir"]("proj", root) for root in ("/a/x/proj", "/b/y/proj")}
        self.assertEqual(len(names), 2, "two projects with one folder name do not share a state folder")

    def test_metrics_a_ticket_title_saying_finished_is_not_a_closed_run(self):
        repo = self.metrics_run_setup()
        clean = {k: v for k, v in self.env.items() if not k.startswith("PASEO_")}
        clean["PASEO_WORKSPACE_ID"] = self.WS
        subprocess.run([str(self.bin / "paseo-progress"), "ticket", "add", "--estimate=1", "--", "the build is finished"],
                       cwd=repo, env=clean, check=True, capture_output=True)
        self.cli("metrics", "run")
        self.assertEqual(len(self.board(repo)["deliverables"]), 1)
        self.assertEqual(self.alerts().count("no run is shown"), 0)

    def test_metrics_the_activity_line_carries_the_days_medians_in_chinese(self):
        cfg = self.metrics_cfg()
        result = self.metrics.compute(cfg)
        self.assertEqual(self.metrics.activity_line(result, "2026-12-08"),
                         "任務指標 12/08（3 件）：開工後問我 0.5 次｜總耗時 75.0 分｜等我 22.5 分｜工作 52.5 分")
        self.assertEqual(self.metrics.activity_line(result, "2026-12-09"), "任務指標 12/09：當天沒有開工的任務")
        row = next(d for d in result["days"] if d["day"] == "2026-12-08")
        row["wait_min"] = None
        self.assertIn("等我 缺 分", self.metrics.activity_line(result, "2026-12-08"), "a value that cannot be computed is 缺, never 0")

    def test_metrics_one_activity_line_a_day_after_the_page_is_published(self):
        repo = self.metrics_run_setup()
        yesterday = (datetime.now(timezone.utc).astimezone().date() - timedelta(days=1)).strftime("%m/%d")
        self.cli("metrics", "run")
        self.cli("metrics", "run")
        board = self.board(repo)
        self.assertEqual(board["activity"], ["任務指標 %s：當天沒有開工的任務" % yesterday], "a second pass on the same day adds nothing")
        record = self.metrics_out() / "deliverable.json"
        kept = json.loads(record.read_text())
        kept["activity_day"] = "2020-01-01"
        record.write_text(json.dumps(kept))
        self.cli("metrics", "run")
        self.assertEqual(len(self.board(repo)["activity"]), 2, "the next day adds its own line")

    def test_metrics_a_finished_run_gets_no_deliverable_and_no_new_run_and_one_log_line_a_day(self):
        repo = self.metrics_run_setup()
        clean = {k: v for k, v in self.env.items() if not k.startswith("PASEO_")}
        clean["PASEO_WORKSPACE_ID"] = self.WS
        subprocess.run([str(self.bin / "paseo-progress"), "finish", "done"], cwd=repo, env=clean, check=True, capture_output=True)
        self.cli("metrics", "run")
        self.cli("metrics", "run")
        board = self.board(repo)
        self.assertEqual((len(board.get("deliverables", {})), board["finished"], [c[0] for c in board["calls"] if c[0] == "start"]),
                         (0, True, ["start"]), "the only start is the Captain's own")
        self.assertEqual(board.get("activity", []), [], "no line to a closed run")
        self.assertEqual(self.alerts().count("PROGRESS-ERROR no run is shown to workspace"), 1)
        out = self.metrics_out()
        self.assertTrue((out / "metrics-latest.json").exists(), "the numbers are still written to the state folder")

    def test_metrics_a_finished_run_as_the_real_command_shows_it_is_no_run_and_the_day_is_done(self):
        repo = self.metrics_run_setup()
        clean = {k: v for k, v in self.env.items() if not k.startswith("PASEO_")}
        clean["PASEO_WORKSPACE_ID"] = self.WS
        subprocess.run([str(self.bin / "paseo-progress"), "finish", "done"], cwd=repo, env=clean, check=True, capture_output=True)
        shown = subprocess.run([str(self.bin / "paseo-progress"), "show"], cwd=repo, env=clean, capture_output=True, text=True)
        self.assertEqual((shown.returncode, "This run is closed." in shown.stdout, "is finished" in shown.stdout), (0, True, False))
        self.cli("metrics", "run")
        state = json.loads((self.instance / "state" / "metrics" / "state.json").read_text())
        self.assertEqual(state["done_day"], datetime.now(timezone.utc).astimezone().date().isoformat(), "handled, not retried every hour")
        self.assertNotIn("METRICS-ERROR", self.alerts())

    def metrics_run_exit(self):
        r = subprocess.run([str(self.prefix / "watcher"), "metrics", "run"], cwd=self.root, env=self.env, capture_output=True, text=True, timeout=60)
        return r.returncode, r.stdout + r.stderr

    def test_metrics_a_price_table_of_the_wrong_shape_prices_nothing(self):
        self.metrics_run_setup()
        bad = self.root / "bad-prices.json"
        bad.write_text('{"prices": ["x"]}')
        self.env["WATCHER_METRICS_PRICES"] = str(bad)
        self.assertEqual(self.metrics_run_exit()[0], 0)

    def test_metrics_a_kept_ledger_line_with_a_stage_of_the_wrong_shape_does_not_stop_the_next_project(self):
        repo = self.metrics_run_setup()
        second = self.root / "second" / "metricsrepo"
        shutil.copytree(repo, second, symlinks=True)
        self.write(self.instance / "projects.json", [{"root": str(repo), "notify": "chief", "progress_workspace": self.WS},
                                                    {"root": str(second), "notify": "chief"}])
        self.cli("metrics", "run")
        mark = hashlib.sha256(str(repo.resolve()).encode()).hexdigest()[:8]
        (first,) = (self.instance / "state" / "metrics").glob("metricsrepo-" + mark)
        (other,) = [o for o in (self.instance / "state" / "metrics").glob("metricsrepo-*") if o != first]
        line = {"id": "claude-zzzzzzzzzzzz", "at": "2026-12-08T13:30:00+00:00", "slug": "alpha", "stage": ["build"], "provider": "claude",
                "model": "m", "effort": None, "order_path": None, "tokens": None, "tokens_by_model": {"m": 5}}
        with (first / "dispatches.jsonl").open("a") as f:
            f.write(json.dumps(line) + "\n")
        before = json.loads((other / "metrics-latest.json").read_text())["generated"]
        self.assertEqual(self.metrics_run_exit()[0], 0)
        self.assertNotEqual(json.loads((other / "metrics-latest.json").read_text())["generated"], before)

    def test_metrics_a_review_card_with_a_non_ascii_digit_counts_for_nothing(self):
        self.metrics_cfg()
        reviews = self.root / "cards"
        reviews.mkdir()
        (reviews / "pr-5.md").write_text("---\ntask: alpha\npr: \u00b2\nround: 1\n---\n")
        (reviews / "pr-6.md").write_text("---\ntask: alpha\npr: 6\nround: \u00b2\n---\n")
        self.assertEqual(self.metrics.review_rounds({"review_dir": str(reviews)}), {})

    def test_metrics_a_bad_projects_file_is_a_logged_error_not_a_traceback(self):
        self.metrics_run_setup()
        (self.instance / "projects.json").write_text('{"not": "a list"}')
        result = self.command(self.prefix / "watcher", "metrics", "run", code=1)
        self.assertNotIn("Traceback", result.stdout + result.stderr)
        self.assertEqual(self.alerts().count("METRICS-ERROR projects"), 1)

    def test_metrics_the_daily_step_is_part_of_every_tick(self):
        repo = self.metrics_run_setup()
        self.cli("tick")
        state_file = self.instance / "state" / "metrics" / "state.json"
        for _ in range(100):
            if state_file.exists() and json.loads(state_file.read_text()).get("done_day"):
                break
            time.sleep(0.2)
        self.assertTrue(json.loads(state_file.read_text()).get("done_day"), "the tick started the day's run and it finished")
        self.assertEqual(len(self.board(repo)["deliverables"]), 1)

    def test_metrics_a_negated_wait_line_does_not_hand_him_anything(self):
        self.metrics_cfg()
        for line in ("審查工人回報；今晚 01:00 的測試排程（無需你動作）", "驗證者交回（不需要你）", "無", "None from Kent",
                     "審查者（無須 Kent）", "the verifier (no need for you)"):
            self.assertFalse(self.metrics.names_him({"handover": set(), "final": "等待: " + line}), line)
        for line in ("你，見卡片 Q4", "審查工人回報；你要決定 A 或 B", "Kent to rule on it"):
            self.assertTrue(self.metrics.names_him({"handover": set(), "final": "等待: " + line}), line)

    def test_metrics_gh_is_found_where_a_service_path_has_none(self):
        self.metrics_cfg()
        home = self.root / "gh-home"
        (home / ".local" / "bin").mkdir(parents=True)
        (home / "empty").mkdir()
        gh = home / ".local" / "bin" / "gh"
        gh.write_text("#!/bin/sh\n")
        gh.chmod(0o755)
        self.assertEqual(self.metrics.find_gh({"PATH": str(home / "empty")}, str(home), ("/no/such/gh", "~/.local/bin/gh")), str(gh))
        self.assertEqual(self.metrics.find_gh({"PATH": str(home / "empty")}, str(home), ("/no/such/gh",)), "gh", "nothing found: the bare name")
        self.assertEqual(self.metrics.find_gh({"PATH": str(home / "empty"), "WATCHER_GH": "/x/gh"}, str(home), ("~/.local/bin/gh",)), "/x/gh")

    def test_metrics_merge_times_that_cannot_be_read_are_logged_once_a_day(self):
        self.metrics_run_setup()
        self.cli("metrics", "run")
        self.cli("metrics", "run")
        self.assertEqual(self.alerts().count("PROGRESS-ERROR PR merge times could not be read for 1 task(s) in metricsrepo"), 1)

    def test_metrics_a_run_of_another_workspace_gets_nothing(self):
        repo = self.metrics_run_setup()
        self.seed_runs = False
        self.write(self.instance / "projects.json", [{"root": str(repo), "notify": "chief", "progress_workspace": "wks_fedcba9876543210"}])
        self.cli("metrics", "run")
        board = self.board(repo)
        self.assertEqual((len(board.get("deliverables", {})), [c[0] for c in board["calls"] if c[0] == "start"]), (0, ["start"]))
        self.assertEqual(board.get("activity", []), [], "no line where no run is shown")
        self.assertEqual(self.alerts().count("PROGRESS-ERROR no run is shown to workspace wks_fedcba9876543210"), 1)

    def test_metrics_a_project_without_progress_workspace_gets_nothing_and_one_log_line_a_day(self):
        repo = self.metrics_run_setup()
        self.write(self.instance / "projects.json", [{"root": str(repo), "notify": "chief"}])
        self.cli("metrics", "run")
        self.cli("metrics", "run")
        board = self.board(repo)
        self.assertEqual((len(board.get("deliverables", {})), [c[0] for c in board["calls"]]), (0, ["start"]))
        self.assertEqual(board.get("activity", []), [], "no line without a workspace key")
        self.assertEqual(self.alerts().count("PROGRESS-ERROR no progress_workspace in projects.json for metricsrepo"), 1)

    def test_metrics_run_starts_once_per_local_day_on_the_first_pass(self):
        repo = self.metrics_run_setup()
        state_dir = self.root / "state-checkout"
        now = datetime(2026, 12, 10, 3, 0, tzinfo=timezone.utc)
        with self.installed_runtime() as runtime, patch.object(subprocess, "Popen") as popen:
            runtime["metrics_projects"] = lambda: [("metricsrepo", str(repo), str(state_dir))]
            step = runtime["metrics_step"]
            step(now)
            step(now + timedelta(minutes=5))
            self.assertEqual(popen.call_count, 1, "a run already started is not started again within the hour")
            step(now + timedelta(minutes=90))
            self.assertEqual(popen.call_count, 2, "a run that never finished is tried again after an hour")
            runtime["atomic_write"](runtime["METRICS_STATE"], {"done_day": runtime["local_day"](now)})
            step(now + timedelta(minutes=120))
            self.assertEqual(popen.call_count, 2, "a day that is done is not run again")
            step(now + timedelta(hours=26))
            self.assertEqual(popen.call_count, 3, "the first pass of the next local day runs")
            self.assertEqual(popen.call_args.args[0][-2:], ["metrics", "run"])

    def test_metrics_a_tick_in_a_folder_with_no_state_checkout_starts_nothing(self):
        self.install()
        with self.installed_runtime() as runtime, patch.object(subprocess, "Popen") as popen:
            runtime["metrics_step"](datetime.now(timezone.utc))
            popen.assert_not_called()

    def test_the_watcher_executable_stays_mode_755(self):
        self.assertEqual((PACKAGE / "watcher").stat().st_mode & 0o777, 0o755)


if __name__ == "__main__":
    unittest.main()

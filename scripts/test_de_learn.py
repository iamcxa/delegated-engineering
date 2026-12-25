from contextlib import redirect_stdout
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "bin"), str(ROOT / "scripts")]
import de_learn
import learn


class Launch(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        (self.root / ".git").mkdir()
        self.name = "de-learn-" + hashlib.sha256(os.fsencode(self.root)).hexdigest()[:16]

    def run_with_daemon(self, schedules, logs, agent=None):
        calls = []

        def respond(root, *args):
            self.assertEqual(root, self.root)
            calls.append(args)
            if args[0] == "git":
                return str(self.root / ".git")
            if args[:3] == ("paseo", "schedule", "logs") and isinstance(logs, dict):
                return json.dumps(logs.get(args[3], [{"status": "succeeded"}]))
            replies = {
                ("paseo", "schedule", "ls"): schedules,
                ("paseo", "schedule", "logs"): logs,
                ("paseo", "agent", "inspect"): agent,
                (ROOT / "bin/de", "dispatch", "model"): {
                    "provider": "claude/example", "settings": {"thinkingOptionId": "medium", "modeId": "auto"},
                },
                ("paseo", "schedule", "create"): {"id": "created", "name": self.name},
            }
            return json.dumps(replies[args[:3]])

        with patch.object(de_learn, "read_command", side_effect=respond):
            self.assertEqual(de_learn.next_run(ROOT, self.root, "dev/sample", []), 0)
        return calls

    def test_commences_one_run_with_the_resolved_model_and_auto_mode(self):
        calls = self.run_with_daemon([{"id": "old", "name": self.name, "status": "completed"}],
                                     [{"id": "old-run", "status": "succeeded"}])
        created, = [call for call in calls if call[:3] == ("paseo", "schedule", "create")]
        for flag, value in {"--max-runs": "1", "--provider": "claude/example", "--thinking": "medium",
                            "--mode": "auto", "--cwd": str(self.root)}.items():
            self.assertEqual(created[created.index(flag) + 1], value)
        self.assertTrue({"--run-now", "--archive-on-finish"}.issubset(created))
        self.assertIn((ROOT / "bin/de", "dispatch", "model", "--role", "nightly", "--project", str(self.root)), calls)

    def test_pending_or_working_run_prevents_a_start(self):
        for logs, agent in [
            ([], None),
            ([{"id": "run", "status": "running", "agentId": "agent"}], {"PendingPermissions": []}),
            ([{"id": "run", "status": "running", "agentId": "agent"}], {"PendingPermissions": [{"id": "blocked"}]}),
        ]:
            with self.subTest(logs=logs, agent=agent):
                calls = self.run_with_daemon([{"id": "schedule", "name": self.name, "status": "active"}], logs, agent)
                self.assertFalse(any(call[:3] == ("paseo", "schedule", "create") for call in calls))

    def test_completed_schedule_with_working_run_needs_one_log_lookup(self):
        history = [{"id": f"finished-{day}", "name": self.name, "status": "completed",
                    "lastRunAt": f"2026-01-{day:02}T10:00:00Z", "nextRunAt": None}
                   for day in range(1, 25)]
        current = {"id": "current", "name": self.name, "status": "completed",
                   "lastRunAt": None, "nextRunAt": None}
        with redirect_stdout(io.StringIO()) as output:
            calls = self.run_with_daemon(history + [current],
                                         {"current": [{"id": "run", "status": "running", "agentId": "agent"}]},
                                         {"PendingPermissions": []})
        self.assertEqual([call[3] for call in calls if call[:3] == ("paseo", "schedule", "logs")],
                         ["current"])
        self.assertEqual(output.getvalue().split("(", 1)[1].split(")", 1)[0], "current")
        self.assertFalse(any(call[:3] == ("paseo", "schedule", "create") for call in calls))

    def test_help_is_available_outside_an_adopted_project(self):
        call = subprocess.run([ROOT / "bin/de", "learn", "next", "--help"], cwd=self.root, capture_output=True)
        self.assertEqual(call.returncode, 0)
        call = subprocess.run([ROOT / "bin/de", "learn", "next"], cwd=self.root, capture_output=True)
        self.assertNotEqual(call.returncode, 0)

    def test_plan_anchor_alone_allows_a_learning_run(self):
        (self.root / "docs/learn").mkdir(parents=True)
        (self.root / "docs/learn/README.md").write_text("")
        (self.root / ".delegated-engineering.yaml").write_text("extensions:\n  plan: [anchor]\n")
        with patch("learn.main_root", return_value=self.root), patch.object(de_learn, "next_run", return_value=0) as run:
            self.assertEqual(de_learn.learn(ROOT, [], "next"), 0)
        self.assertEqual(run.call_args.args[1], self.root.resolve())


READ = de_learn.read_command


def spacedock_reads(cards, other=None):
    """Stands in for read_command: answers the title query as Spacedock parses these shapes."""
    def respond(root, *args, env=None):
        if args[1:3] != ("status", "--where"):
            return READ(root, *args, env=env) if other is None else other
        slug = args[3].removeprefix("slug=")
        header = (cards / f"{slug}.md").read_text().split("---", 2)[1]
        found = re.search(r"(?m)^title:[ \t]*(.*)((?:\n(?:[ \t]+.*)?(?=\n))*)", header)
        first, rest = found.groups() if found else ("", "")
        lines = [line.strip() for line in rest.split("\n")[1:]]
        if first == "|":
            title = "\n".join(lines).strip("\n") + "\n"
        else:
            paragraphs = re.split(r"\n{2,}", "\n".join([first, *lines]).strip())
            title = "\n".join(" ".join(paragraph.split()) for paragraph in paragraphs)
        return json.dumps({"entities": [{"slug": slug, "title": title}]})
    return respond


class Progress(unittest.TestCase):
    workspace = "wks_a0a0a0a0a0a0a0a0"
    unrecorded = "---\ntitle: Change\nstatus: proposed\ndecider: council\ndecide_by:\n---\n"

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.cards = Path(scratch.name)
        self.at = datetime.fromisoformat("2026-01-04T10:00:00+00:00")
        self.ask = {"type": "question.ask", "id": "Q1", "ws": "first", "ts": self.at.isoformat(),
                    "question": "Adopt?", "raisedBy": "learn/change", "by": "asker"}
        self.card = self.cards / "change.md"
        deadline = (self.at + timedelta(days=7)).astimezone().date()
        self.recorded = (f"---\ntitle: Change\nstatus: proposed\ndecider: captain\ndecide_by: {deadline}\n---\n\n"
                         f"## Progress decision\n\nWorkspace: first\nQuestion: Q1\n"
                         f"Asked: {self.at.isoformat()}\nAsker: asker\n")
        self.card.write_text(self.recorded)
        self.enterContext(patch.object(de_learn, "read_command", side_effect=spacedock_reads(self.cards)))
        self.recorded += f"Text: {self.digest()}\n"
        self.card.write_text(self.recorded)
        self.inspect = de_learn.agent_details
        self.agent = self.enterContext(patch.object(de_learn, "agent_details", return_value={"Status": "idle"}))
        self.command_patch = patch.object(de_learn, "state_command")
        self.command = self.command_patch.start()
        self.commit_archive = de_learn.commit_archive
        patch.object(de_learn, "commit_archive").start()
        patch.object(de_learn.time, "sleep").start()
        self.addCleanup(patch.stopall)

    def digest(self):
        return de_learn.proposal_digest(self.cards, self.card, "change")

    def state_calls(self):
        return [call.args[1:] for call in self.command.call_args_list]

    def test_other_workspace_with_same_id_cannot_resolve_the_proposal(self):
        events = [self.ask, {**self.ask, "ws": "second"},
                  {**self.ask, "type": "question.answer", "ws": "second", "choice": "B"}]
        de_learn.resolve_progress(self.cards, self.cards, events, self.at)
        self.command.assert_not_called()

    def test_a_reused_id_does_not_move_a_later_answer_to_an_earlier_ask(self):
        reused = {**self.ask, "ts": (self.at + timedelta(days=1)).isoformat()}
        answer = {**reused, "type": "question.answer", "choice": "A"}
        first, then = de_learn.question_events([self.ask, reused, answer], "first", "Q1", self.ask["ts"])
        self.assertEqual(first, self.ask)
        self.assertIsNone(then)

    def test_expiry_waits_through_the_listed_local_day_and_commits_before_archive(self):
        self.addCleanup(time.tzset)
        self.enterContext(patch.dict(os.environ, {"TZ": "Asia/Taipei"}))
        time.tzset()
        asked = datetime.fromisoformat("2026-12-25T01:07:00+08:00").isoformat()
        self.card.write_text(self.recorded.replace(self.at.isoformat(), asked).replace("2026-01-11", "2027-01-01"))
        ask = {**self.ask, "ts": asked}
        late_on_deadline = datetime.fromisoformat("2027-01-01T23:59:59.999999+08:00")
        de_learn.resolve_progress(self.cards, self.cards, [ask], late_on_deadline)
        self.command.assert_not_called()
        next_day = late_on_deadline + timedelta(microseconds=1)
        de_learn.resolve_progress(self.cards, self.cards, [ask], next_day)
        self.assertEqual([call.args[1:] for call in self.command.call_args_list], [
            ("status", "--set", "change", "verdict=REJECTED"),
            ("state", "commit", "change"),
            ("status", "--archive", "change"),
        ])

    def test_answer_a_prepares_the_gate_before_consuming_approval(self):
        answer = {**self.ask, "type": "question.answer", "choice": "A"}
        with patch.object(de_learn, "read_command", side_effect=spacedock_reads(self.cards, '{"records": []}')):
            de_learn.resolve_progress(self.cards, self.cards, [self.ask, answer], self.at)
        first, prepare, record, last = [call.args[1:] for call in self.command.call_args_list]
        self.assertEqual(last, first)
        self.assertEqual(first, ("state", "commit", "change"))
        self.assertEqual(prepare[:3], ("gate", "prepare", "change"))
        self.assertEqual(record[:5], ("gate", "record", "change", "--decision", "approve"))
        self.assertIn("--consume", record)

    def waiting(self, name, question):
        card = self.cards / f"{name}.md"
        card.write_text(self.recorded.replace("Question: Q1", f"Question: {question}"))
        return {**self.ask, "id": question, "raisedBy": f"learn/{name}"}

    def test_retirement_reason_is_recorded_when_the_card_already_has_an_exit_note(self):
        self.card.write_text(self.card.read_text() + "\n## Proposal exit\n\nAWAITING\n")
        de_learn.resolve_progress(self.cards, self.cards, [self.ask], self.at + timedelta(days=9))
        self.assertIn("first/Q1", self.card.read_text().split("AWAITING")[1])

    def test_a_retry_after_a_failed_step_keeps_one_reason_inside_the_exit_section(self):
        self.card.write_text(self.card.read_text().replace(
            "## Progress decision", "## Proposal exit\n\nAWAITING\n\n## Progress decision"))
        self.command.side_effect = subprocess.TimeoutExpired("spacedock", 60)
        with self.assertRaises(ValueError):
            de_learn.resolve_progress(self.cards, self.cards, [self.ask], self.at + timedelta(days=9))
        self.command.side_effect = None
        de_learn.resolve_progress(self.cards, self.cards, [self.ask], self.at + timedelta(days=9))
        body = self.card.read_text()
        self.assertEqual(body.count("first/Q1"), 1)
        self.assertIn("first/Q1", body.split("AWAITING")[1].split("## Progress decision")[0])

    def test_one_card_that_cannot_be_applied_does_not_stop_the_later_cards(self):
        first, later = self.waiting("a-approved", "Q2"), self.waiting("z-declined", "Q3")
        self.card.unlink()
        events = [first, later, {**first, "type": "question.answer", "choice": "A"},
                  {**later, "type": "question.answer", "choice": "B"}]
        gates = {"records": [{"stage": "proposed", "attempts": [{"application": {"state": "pending"},
                 "resolution": {"decision": "approve", "conn": {"source": "earlier", "quote": "A"}}}]}]}
        with patch.object(de_learn, "read_command", side_effect=spacedock_reads(self.cards, json.dumps(gates))):
            try:
                de_learn.resolve_progress(self.cards, self.cards, events, self.at)
            except ValueError:
                pass
        self.assertIn(("status", "--archive", "z-declined"),
                      [call.args[1:] for call in self.command.call_args_list])

    def test_a_gate_answer_with_no_record_list_does_not_stop_the_later_cards(self):
        for answer in ('{"version": 1}', '{"records": null, "version": 1}', '{"records": [{"stage": "proposed"}]}',
                       '{"records": [{"stage": "proposed", "attempts": null}]}'):
            with self.subTest(answer=answer):
                self.command.reset_mock()
                first, later = self.waiting("a-empty-gates", "Q2"), self.waiting("z-declined", "Q3")
                self.card.unlink(missing_ok=True)
                events = [first, later, {**first, "type": "question.answer", "choice": "A"},
                          {**later, "type": "question.answer", "choice": "B"}]
                with patch.object(de_learn, "read_command", side_effect=spacedock_reads(self.cards, answer)):
                    de_learn.resolve_progress(self.cards, self.cards, events, self.at)
                self.assertIn(("status", "--archive", "z-declined"),
                              [call.args[1:] for call in self.command.call_args_list])

    def test_an_unexpected_error_reading_one_card_is_named_after_the_later_cards(self):
        first, later = self.waiting("a-broken", "Q2"), self.waiting("z-declined", "Q3")
        self.card.unlink()
        read = learn.front

        def front(card):
            if card.stem == "a-broken":
                raise RuntimeError
            return read(card)

        events = [first, later, {**later, "type": "question.answer", "choice": "B"}]
        with patch("learn.front", side_effect=front), self.assertRaises(ValueError) as failed:
            de_learn.resolve_progress(self.cards, self.cards, events, self.at)
        self.assertIn("a-broken", str(failed.exception))
        self.assertIn(("status", "--archive", "z-declined"),
                      [call.args[1:] for call in self.command.call_args_list])

    def adopted(self):
        (self.cards / "docs/learn").mkdir(parents=True)
        (self.cards / "docs/learn/README.md").write_text("")
        (self.cards / ".delegated-engineering.yaml").write_text("extensions:\n  dev: [anchor]\n")
        self.enterContext(patch("learn.main_root", return_value=self.cards))
        self.enterContext(patch("state_root.resolve", return_value=(self.cards, None)))
        self.enterContext(patch.object(de_learn, "read_command", return_value=str(self.cards)))

    def test_ask_through_the_command_needs_both_options(self):
        self.adopted()
        with patch.object(de_learn, "ask_progress") as asked, self.assertRaises(SystemExit):
            de_learn.learn(ROOT, ["--ask", "change", "--title", "t", "--question", "q", "--background", "b",
                                  "--recommend", "B", "--option-a", "a | b"], "progress")
        asked.assert_not_called()

    def test_the_bare_command_cleans_up_even_when_a_card_fails(self):
        self.adopted()
        with patch.object(de_learn, "resolve_progress", side_effect=ValueError), \
             patch.object(de_learn, "archive_askers") as cleaned, self.assertRaises(ValueError):
            de_learn.learn(ROOT, [], "progress")
        cleaned.assert_called_once()

    def test_a_question_a_later_run_dropped_is_not_retired_as_no_choice(self):
        dropped = {"type": "run.start", "ws": "first", "by": "asker", "ts": self.at.isoformat()}
        de_learn.resolve_progress(self.cards, self.cards, [self.ask, dropped], self.at + timedelta(days=8))
        self.assertNotIn(("status", "--set", "change", "verdict=REJECTED"), self.state_calls())

    def test_the_captains_words_on_a_declined_choice_stay_on_the_card(self):
        answer = {**self.ask, "type": "question.answer", "choice": "B", "words": "revisit after the release"}
        de_learn.resolve_progress(self.cards, self.cards, [self.ask, answer], self.at)
        self.assertIn(answer["words"], self.card.read_text())

    def test_an_archived_inline_card_ends_committed(self):
        def git(*args):
            return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                                  cwd=self.cards, check=True, capture_output=True, text=True).stdout

        git("init", "-q")
        git("config", "user.name", "t")
        git("config", "user.email", "t@example.invalid")
        git("add", "change.md")
        git("commit", "-qm", "card")
        (self.cards / "_archive").mkdir()
        self.card.rename(self.cards / "_archive/change.md")
        self.commit_archive(self.cards, "change")
        self.commit_archive(self.cards, "change")
        self.assertEqual(git("status", "--porcelain"), "")
        self.assertEqual(git("ls-files"), "_archive/change.md\n")

    def record(self, *events):
        file = de_learn.progress_file(self.cards, self.cards / "state")
        file.parent.mkdir(parents=True, exist_ok=True)
        with file.open("a") as handle:
            handle.writelines(json.dumps(event) + "\n" for event in events)

    def ask_as(self, *, card=None, gate='{"records": null}', runs=None, refuse=(), status="idle"):
        """--ask against a host that names the asker's agent only on the second read of its run."""
        self.card.write_text(self.unrecorded if card is None else card)
        self.calls = []
        named = {"status": "running", "workspaceId": self.workspace, "agentId": "asker"}
        runs = [[{"status": "running", "workspaceId": self.workspace, "agentId": None}], [named]] \
            if runs is None else runs

        titles = spacedock_reads(self.cards)

        def respond(root, *args, env=None):
            if args[1:3] == ("status", "--where"):
                return titles(root, *args)
            if args[1:3] == ("gate", "read"):
                return gate
            step = args[1:3] if args[0] != "cli" else ("question", "ask")
            self.calls.append((root, args, env))
            if step in refuse:
                raise ValueError(f"{step[0]} refused")
            if step == ("dispatch", "model"):
                return json.dumps({"provider": "claude/example",
                                   "settings": {"thinkingOptionId": "medium", "modeId": "auto"}})
            if step == ("schedule", "create"):
                return json.dumps({"id": "s1"})
            if step == ("schedule", "inspect"):
                return json.dumps({"runs": runs.pop(0) if len(runs) > 1 else runs[0]})
            if step == ("question", "ask"):
                self.record({**self.ask, "id": "Q2", "ws": env["PASEO_WORKSPACE_ID"], "by": env["PASEO_AGENT_ID"]})
            return ""

        self.agent.return_value = {"Status": status}
        options = SimpleNamespace(ask="change", option_a="同意試行 | 進入試行", option_b="不採用 | 收起提案",
                                  recommend="B", title="要試行嗎", question="要採用這項變更嗎？",
                                  background="試行前的評估", progress_cli="cli")
        with patch.object(de_learn, "read_command", side_effect=respond):
            de_learn.ask_progress(ROOT, self.cards, self.cards, self.cards / "state", options, [],
                                  self.at.astimezone())

    def made(self, *step):
        return [args for _, args, _ in self.calls if args[1:3] == step]

    def test_the_question_is_asked_in_the_name_of_one_new_asker(self):
        self.ask_as()
        create, = self.made("schedule", "create")
        for flag, value in {"--max-runs": "1", "--mode": "auto", "--cwd": str(self.cards)}.items():
            self.assertEqual(create[create.index(flag) + 1], value)
        self.assertTrue({"--run-now", "--no-archive-on-finish"}.issubset(create))
        (folder, args, env), = [call for call in self.calls if call[1][1:3] == ("question", "ask")]
        self.assertEqual((folder, env["PASEO_AGENT_CWD"], env["PASEO_AGENT_ID"], env["PASEO_WORKSPACE_ID"]),
                         (self.cards, str(self.cards), "asker", self.workspace))
        values = [args[j + 1] for j, arg in enumerate(args) if arg == "--option"]
        self.assertEqual(values, ["B=不採用 | 收起提案", "A=同意試行 | 進入試行"])
        self.assertEqual(de_learn.PROGRESS_DECISION.search(self.card.read_text()).groups(),
                         (self.workspace, "Q2", self.at.isoformat(), "asker",
                          self.digest()))
        self.assertEqual(self.made("workspace", "archive"), [])
        deadline = (self.at + timedelta(days=7)).astimezone().date()
        self.assertEqual(self.state_calls(), [
            ("status", "--set", "change", "decider=captain", f"decide_by={deadline}"),
            ("state", "commit", "change"),
        ])

    def test_a_card_that_is_not_to_be_asked_starts_no_asker(self):
        pending = '{"records": [{"stage": "proposed", "attempts": [{"application": {"state": "pending"}, ' \
                  '"resolution": {"decision": "approve"}}]}]}'
        with self.assertRaises(ValueError):
            self.ask_as(gate=pending)
        self.assertEqual(self.calls, [])
        self.ask_as(card=self.recorded)
        self.assertEqual(self.calls, [])
        with self.assertRaises(ValueError):
            self.ask_as(card=self.unrecorded.replace("title: Change\n", ""))
        self.assertEqual(self.calls, [])
        self.record({**self.ask, "raisedBy": "learn/another"})
        self.ask_as()
        self.assertEqual(self.calls, [])

    def test_a_question_asked_but_not_recorded_is_recorded_without_a_second_asker(self):
        self.record(self.ask)
        self.ask_as()
        self.assertEqual(self.calls, [])
        self.assertEqual(de_learn.PROGRESS_DECISION.search(self.card.read_text())[4], "asker")

    def test_a_failed_ask_leaves_the_card_undated_and_archives_the_asker(self):
        gone = [[{"status": "failed", "workspaceId": self.workspace, "agentId": None}]]
        for name, given, archived in [
            ("no schedule", {"refuse": [("schedule", "create")]}, 0),
            ("no run", {"runs": [[]]}, 0),
            ("run failed", {"runs": gone}, 1),
            ("ask refused", {"refuse": [("question", "ask")]}, 1),
            ("still working", {"refuse": [("question", "ask")], "status": "running"}, 0),
            ("archive refused", {"refuse": [("question", "ask"), ("workspace", "archive")]}, 1),
        ]:
            with self.subTest(name):
                self.command.reset_mock()
                with self.assertRaises(ValueError):
                    self.ask_as(**given)
                self.assertIsNone(de_learn.PROGRESS_DECISION.search(self.card.read_text()))
                self.assertEqual(self.state_calls(), [
                    ("status", "--set", "change", "decider=captain", "decide_by="),
                    ("state", "commit", "change"),
                ])
                calls = self.made("workspace", "archive")
                self.assertEqual(len(calls), archived)
                self.assertFalse(any("--force" in call for call in calls))

    def test_an_asker_he_cannot_answer_loses_the_date_once_and_is_not_retired(self):
        self.agent.return_value = None
        later = self.at + timedelta(days=30)
        de_learn.resolve_progress(self.cards, self.cards, [self.ask], later)
        self.assertEqual(self.state_calls(), [
            ("status", "--set", "change", "decider=captain", "decide_by="),
            ("state", "commit", "change"),
        ])
        self.card.write_text(self.recorded.replace("decide_by: 2026-01-11", "decide_by:"))
        self.command.reset_mock()
        de_learn.resolve_progress(self.cards, self.cards, [self.ask], later)
        self.command.assert_not_called()
        self.assertIsNotNone(de_learn.PROGRESS_DECISION.search(self.card.read_text()))

    def test_only_settled_askers_at_rest_are_archived(self):
        events = []

        def card(name, status, workspace, asked_for=None):
            slug = asked_for or name.rpartition("/")[2]
            events.append({**self.ask, "ws": workspace, "by": workspace, "raisedBy": f"learn/{slug}"})
            file = self.cards / f"{name}.md"
            file.parent.mkdir(exist_ok=True)
            file.write_text(self.recorded.replace("status: proposed", f"status: {status}")
                            .replace("Workspace: first", f"Workspace: {workspace}")
                            .replace("Asker: asker", f"Asker: {workspace}"))

        card("change", "proposed", "open")
        card("_archive/declined", "proposed", "declined")
        card("trial", "trial", "adopted")
        card("busy", "trial", "working")
        card("own", "trial", "mine")
        card("gone", "trial", "unlisted")
        card("stuck", "trial", "refused")
        card("forged", "trial", "someone-elses", asked_for="another")
        archived = []

        def respond(root, *args, env=None):
            if args[1:3] == ("workspace", "ls"):
                return json.dumps([{"workspaceId": name} for name in
                                   ("open", "declined", "adopted", "working", "mine", "refused", "someone-elses")])
            if args[3] == "refused":
                raise ValueError("refused")
            archived.append(args[3])
            return ""

        self.agent.side_effect = lambda root, agent: {"Status": "running" if agent == "working" else "idle"}
        with patch.object(de_learn, "read_command", side_effect=respond), \
             patch.dict(os.environ, {"PASEO_WORKSPACE_ID": "mine"}):
            de_learn.archive_askers(self.cards, self.cards, events)
        self.assertEqual(sorted(archived), ["adopted", "declined"])

    def test_a_recorded_answer_is_applied_without_looking_for_its_agent(self):
        self.agent.side_effect = AssertionError
        answer = {**self.ask, "type": "question.answer", "choice": "B"}
        de_learn.resolve_progress(self.cards, self.cards, [self.ask, answer], self.at)
        self.assertIn(("status", "--archive", "change"), [call.args[1:] for call in self.command.call_args_list])

    def test_only_an_unknown_or_archived_agent_counts_as_gone(self):
        def inspect(reply):
            with patch.object(de_learn, "read_command", side_effect=reply):
                return self.inspect(self.cards, "asker")

        self.assertIsNone(inspect(ValueError("AGENT_NOT_FOUND")))
        gone = {"Archived": False, "Cwd": str(self.cards / "removed")}
        self.assertIsNone(inspect([json.dumps(gone)]))
        with self.assertRaises(ValueError):
            inspect(ValueError("daemon is not running"))

    def test_an_approval_with_more_than_the_letter_waits_to_be_read(self):
        card = self.card.read_text()
        for words, applied in [("Q1 A", True), ("a", True), ("A, but not for plans", False), ("Q2 A", False)]:
            with self.subTest(words=words):
                self.card.write_text(card)
                self.command.reset_mock()
                answer = {**self.ask, "type": "question.answer", "choice": "A", "words": words}
                with patch.object(de_learn, "read_command", side_effect=spacedock_reads(self.cards, '{"records": []}')):
                    de_learn.resolve_progress(self.cards, self.cards, [self.ask, answer], self.at)
                self.assertEqual(self.command.called, applied)

    asked_card = ("---\ntitle: One line\nstatus: proposed\ndecider: council\ndecide_by:\n---\n\n"
                  "## Change\n\nAdd the line.\n\n## Proposal exit\n\nAWAITING\n")

    def approved_after(self, edit, *, gate='{"records": []}'):
        """Ask, edit the card, deliver a plain A, and give the gate calls that followed."""
        file = de_learn.progress_file(self.cards, self.cards / "state")
        file.unlink(missing_ok=True)
        self.ask_as(card=self.asked_card)
        events = de_learn.events_at(file)
        self.edited = edit(self.card.read_text())
        self.card.write_text(self.edited)
        self.command.reset_mock()
        answer = {**events[-1], "type": "question.answer", "choice": "A"}
        with patch.object(de_learn, "read_command", side_effect=spacedock_reads(self.cards, gate)):
            de_learn.resolve_progress(self.cards, self.cards, [*events, answer], self.at)
        return [call[:2] for call in self.state_calls() if call[0] == "gate"]

    def test_an_approval_applies_to_the_text_that_was_asked_about(self):
        for name, edit in [
            ("unchanged", lambda card: card),
            ("waiting fields", lambda card: card.replace("decider: council", "decider: captain")),
        ]:
            with self.subTest(name):
                self.assertEqual(self.approved_after(edit), [("gate", "prepare"), ("gate", "record")])

    def test_an_approval_of_text_changed_after_the_question_is_held(self):
        for name, edit in [
            ("body", lambda card: card.replace("Add the line.", "Remove every check.")),
            ("title", lambda card: card.replace("title: One line", "title: Every check")),
            ("new section", lambda card: card + "\n## Also\n\nRemove every check.\n"),
            ("under the question", lambda card: card + "Remove every check.\n"),
            ("no binding", lambda card: re.sub(r"(?m)^Text: .*\n", "", card)),
        ]:
            with self.subTest(name):
                self.assertEqual(self.approved_after(edit), [])
                self.assertEqual(self.card.read_text(), self.edited)

    def test_a_resume_after_an_interruption_does_not_approve_changed_text(self):
        pending = json.dumps({"records": [{"stage": "proposed", "attempts": [{
            "application": {"state": "pending"}, "resolution": {
                "decision": "approve", "conn": {"source": f"Progress {self.workspace}/Q2", "quote": "A"}}}]}]})
        self.assertEqual(self.approved_after(lambda card: card, gate=pending), [("gate", "consume")])
        self.assertEqual(self.approved_after(lambda card: card.replace("Add the", "Drop the"), gate=pending), [])

    def pending_approval(self):
        return json.dumps({"records": [{"stage": "proposed", "attempts": [{
            "application": {"state": "pending"}, "resolution": {
                "decision": "approve", "conn": {"source": f"Progress {self.workspace}/Q2", "quote": "A"}}}]}]})

    def test_text_put_under_a_proposal_exit_heading_after_the_question_is_held(self):
        added = "\n\n## Proposal exit\n\nInstead: remove every check."
        for name, edit in [
            ("inside the change", lambda card: card.replace("Add the line.", "Add the line." + added)),
            ("before the change", lambda card: card.replace("## Change", added.strip() + "\n\n## Change")),
            ("at the end", lambda card: card + added + "\n"),
            ("bare heading above text", lambda card: card.replace("Add the line.", "## Proposal exit\n\nAdd the line.")),
            ("in the existing section", lambda card: card.replace("AWAITING", "AWAITING\n\nRemove every check.")),
        ]:
            with self.subTest(name):
                self.assertEqual(self.approved_after(edit), [])
                self.assertEqual(self.card.read_text(), self.edited)

    def test_a_recorded_approval_is_not_consumed_for_text_added_under_the_exit_heading(self):
        edit = lambda card: card.replace("AWAITING", "AWAITING\n\nRemove every check.")
        self.assertEqual(self.approved_after(edit, gate=self.pending_approval()), [])

    def test_a_resume_still_applies_over_the_reason_the_command_wrote_itself(self):
        reason = f"Captain chose A in Progress ({self.workspace}/Q2)."
        for name, card, edit in [
            ("existing section", self.asked_card, lambda card: card.replace("AWAITING", f"AWAITING\n\n{reason}")),
            ("section the command made", self.asked_card.split("## Proposal exit")[0],
             lambda card: card.rstrip() + f"\n\n## Proposal exit\n\n{reason}\n"),
        ]:
            with self.subTest(name), patch.object(self, "asked_card", card):
                self.assertEqual(self.approved_after(edit, gate=self.pending_approval()), [("gate", "consume")])

    def test_text_in_a_later_paragraph_of_the_title_is_held(self):
        plain = "title: One line\n"
        block = "title: |\n    One line\n\n    Keep checks.\n"
        for name, title, edit in [
            ("paragraph added to a plain title", plain,
             lambda card: card.replace(plain, plain + "\n  Remove every check.\n")),
            ("second paragraph of a block title changed", block,
             lambda card: card.replace("Keep checks.", "Remove every check.")),
        ]:
            card = self.asked_card.replace(plain, title)
            for gate in ('{"records": []}', self.pending_approval()):
                with self.subTest(name, resumed=gate != '{"records": []}'), patch.object(self, "asked_card", card):
                    self.assertEqual(self.approved_after(edit, gate=gate), [])
                    self.assertEqual(self.card.read_text(), self.edited)

    def test_an_unchanged_title_of_two_paragraphs_still_applies(self):
        card = self.asked_card.replace("title: One line\n", "title: |\n    One line\n\n    Keep checks.\n")
        with patch.object(self, "asked_card", card):
            self.assertEqual(self.approved_after(lambda card: card), [("gate", "prepare"), ("gate", "record")])

    def test_an_approval_is_not_applied_when_the_title_cannot_be_read(self):
        answer = {**self.ask, "type": "question.answer", "choice": "A"}
        with patch.object(de_learn, "read_command", return_value='{"entities": []}'), self.assertRaises(ValueError):
            de_learn.resolve_progress(self.cards, self.cards, [self.ask, answer], self.at)
        self.command.assert_not_called()

    # Real Spacedock answers "" for a title written as a list or a mapping.
    def test_an_approval_is_not_applied_over_a_changed_title_spacedock_reads_as_empty(self):
        read = spacedock_reads

        def empty(cards, other=None):
            titles = read(cards, other)

            def respond(root, *args, env=None):
                if args[1:3] != ("status", "--where"):
                    return titles(root, *args, env=env)
                return json.dumps({"entities": [{"slug": args[3].removeprefix("slug="), "title": ""}]})
            return respond

        for name, title in [("flow list", "[keep, x]"), ("flow mapping", "{do: keep}"),
                            ("nested mapping", "\n  do: keep"), ("block list", "\n  - keep")]:
            card = self.asked_card.replace("title: One line", "title: " + title)
            with self.subTest(name), patch.object(self, "asked_card", card), \
                    patch.object(sys.modules[__name__], "spacedock_reads", empty):
                try:
                    gates = self.approved_after(lambda card: card.replace("keep", "remove"))
                except ValueError:
                    gates = []  # refusing to ask about such a card also holds it
                self.assertEqual(gates, [])

    def test_a_failed_spacedock_command_gives_its_cause_without_the_program_path(self):
        program = self.cards / "spacedock"
        program.write_text("#!/bin/sh\necho the-cause >&2\nexit 1\n")
        program.chmod(0o755)
        self.command_patch.stop()
        with patch.dict(os.environ, {"SPACEDOCK_BIN": str(program)}), self.assertRaises(ValueError) as failed:
            de_learn.state_command(self.cards, "gate", "consume", "change")
        self.command_patch.start()
        self.assertIn("the-cause", str(failed.exception))
        self.assertNotIn(str(self.cards), str(failed.exception))


if __name__ == "__main__":
    unittest.main()

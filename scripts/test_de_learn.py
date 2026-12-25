from contextlib import redirect_stdout
import hashlib
import io
import json
import os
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

    def run_with_daemon(self, schedules, logs, agent=None, closer="closing-agent"):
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
            self.assertEqual(de_learn.next_run(ROOT, self.root, "dev/sample", "closing-workspace", [], closer), 0)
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
        self.assertIn("--workspace closing-workspace --asker closing-agent", created[3])

    def test_a_run_without_a_closing_agent_is_given_no_way_to_ask(self):
        calls = self.run_with_daemon([], [], closer="")
        created, = [call for call in calls if call[:3] == ("paseo", "schedule", "create")]
        self.assertNotIn("--asker", created[3])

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


class Progress(unittest.TestCase):
    workspace = "wks_a0a0a0a0a0a0a0a0"

    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.cards = Path(scratch.name)
        self.at = datetime.fromisoformat("2026-01-04T10:00:00+00:00")
        self.ask = {"type": "question.ask", "id": "Q1", "ws": "first", "ts": self.at.isoformat(),
                    "question": "Adopt?", "raisedBy": "learn/change", "by": "closer"}
        self.card = self.cards / "change.md"
        self.card.write_text(f"---\nstatus: proposed\n---\n\n## Progress decision\n\n"
                             f"Workspace: first\nQuestion: Q1\nAsked: {self.at.isoformat()}\nAsker: closer\n")
        self.inspect = de_learn.agent_details
        self.agent = self.enterContext(patch.object(de_learn, "agent_details", return_value={"Cwd": str(self.cards)}))
        self.command_patch = patch.object(de_learn, "state_command")
        self.command = self.command_patch.start()
        self.commit_archive = de_learn.commit_archive
        patch.object(de_learn, "commit_archive").start()
        self.addCleanup(patch.stopall)

    def test_other_workspace_with_same_id_cannot_resolve_the_proposal(self):
        events = [self.ask, {**self.ask, "ws": "second"},
                  {**self.ask, "type": "question.answer", "ws": "second", "choice": "B"}]
        de_learn.resolve_progress(self.cards, self.cards, [events], self.at)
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
        self.card.write_text(self.card.read_text().replace(self.at.isoformat(), asked))
        ask = {**self.ask, "ts": asked}
        late_on_deadline = datetime.fromisoformat("2027-01-01T23:59:59.999999+08:00")
        de_learn.resolve_progress(self.cards, self.cards, [[ask]], late_on_deadline)
        self.command.assert_not_called()
        next_day = late_on_deadline + timedelta(microseconds=1)
        de_learn.resolve_progress(self.cards, self.cards, [[ask]], next_day)
        self.assertEqual([call.args[1:] for call in self.command.call_args_list], [
            ("status", "--set", "change", "verdict=REJECTED"),
            ("state", "commit", "change"),
            ("status", "--archive", "change"),
        ])

    def test_answer_a_prepares_the_gate_before_consuming_approval(self):
        answer = {**self.ask, "type": "question.answer", "choice": "A"}
        with patch.object(de_learn, "read_command", return_value='{"records": []}'):
            de_learn.resolve_progress(self.cards, self.cards, [[self.ask, answer]], self.at)
        first, prepare, record, last = [call.args[1:] for call in self.command.call_args_list]
        self.assertEqual(last, first)
        self.assertEqual(first, ("state", "commit", "change"))
        self.assertEqual(prepare[:3], ("gate", "prepare", "change"))
        self.assertEqual(record[:5], ("gate", "record", "change", "--decision", "approve"))
        self.assertIn("--consume", record)

    def waiting(self, name, question):
        card = self.cards / f"{name}.md"
        card.write_text(f"---\nstatus: proposed\n---\n\n## Progress decision\n\n"
                        f"Workspace: first\nQuestion: {question}\nAsked: {self.at.isoformat()}\nAsker: closer\n")
        return {**self.ask, "id": question, "raisedBy": f"learn/{name}"}

    def test_retirement_reason_is_recorded_when_the_card_already_has_an_exit_note(self):
        self.card.write_text(self.card.read_text() + "\n## Proposal exit\n\nAWAITING\n")
        de_learn.resolve_progress(self.cards, self.cards, [[self.ask]], self.at + timedelta(days=9))
        self.assertIn("first/Q1", self.card.read_text().split("AWAITING")[1])

    def test_a_retry_after_a_failed_step_keeps_one_reason_inside_the_exit_section(self):
        self.card.write_text(self.card.read_text().replace(
            "## Progress decision", "## Proposal exit\n\nAWAITING\n\n## Progress decision"))
        self.command.side_effect = subprocess.TimeoutExpired("spacedock", 60)
        with self.assertRaises(ValueError):
            de_learn.resolve_progress(self.cards, self.cards, [[self.ask]], self.at + timedelta(days=9))
        self.command.side_effect = None
        de_learn.resolve_progress(self.cards, self.cards, [[self.ask]], self.at + timedelta(days=9))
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
        with patch.object(de_learn, "read_command", return_value=json.dumps(gates)):
            try:
                de_learn.resolve_progress(self.cards, self.cards, [events], self.at)
            except ValueError:
                pass
        self.assertIn(("status", "--archive", "z-declined"),
                      [call.args[1:] for call in self.command.call_args_list])

    def test_ask_refuses_a_card_with_an_approval_still_to_apply(self):
        gates = {"records": [{"stage": "proposed", "attempts": [{"application": {"state": "pending"},
                 "resolution": {"decision": "approve"}}]}]}
        with self.assertRaises(ValueError):
            self.ask_as("closer", gate=json.dumps(gates))
        self.assertEqual(self.sent, [])
        self.command.assert_not_called()

    def test_a_gate_answer_with_no_record_list_does_not_stop_the_later_cards(self):
        for answer in ('{"version": 1}', '{"records": null, "version": 1}', '{"records": [{"stage": "proposed"}]}',
                       '{"records": [{"stage": "proposed", "attempts": null}]}'):
            with self.subTest(answer=answer):
                self.command.reset_mock()
                first, later = self.waiting("a-empty-gates", "Q2"), self.waiting("z-declined", "Q3")
                self.card.unlink(missing_ok=True)
                events = [first, later, {**first, "type": "question.answer", "choice": "A"},
                          {**later, "type": "question.answer", "choice": "B"}]
                with patch.object(de_learn, "read_command", return_value=answer):
                    de_learn.resolve_progress(self.cards, self.cards, [events], self.at)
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
            de_learn.resolve_progress(self.cards, self.cards, [events], self.at)
        self.assertIn("a-broken", str(failed.exception))
        self.assertIn(("status", "--archive", "z-declined"),
                      [call.args[1:] for call in self.command.call_args_list])

    def test_ask_through_the_command_needs_both_options_and_the_named_closer(self):
        (self.cards / "docs/learn").mkdir(parents=True)
        (self.cards / "docs/learn/README.md").write_text("")
        (self.cards / ".delegated-engineering.yaml").write_text("extensions:\n  dev: [anchor]\n")
        ask = ["--ask", "change", "--title", "要試行嗎", "--question", "要採用這項變更嗎？", "--background",
               "試行前的評估", "--recommend", "B", "--option-a", "同意試行 | 進入試行"]
        other = ["--option-b", "不採用 | 收起提案"]
        closer = ["--workspace", self.workspace, "--asker", "closer"]
        ambient = {"PASEO_WORKSPACE_ID": self.workspace, "PASEO_AGENT_ID": "the-run"}
        with patch("learn.main_root", return_value=self.cards), patch.dict(os.environ, ambient), \
             patch("state_root.resolve", return_value=(self.cards, None)), \
             patch.object(de_learn, "read_command", return_value=str(self.cards)), \
             patch.object(de_learn, "ask_progress", wraps=de_learn.ask_progress) as asked:
            with self.assertRaises(SystemExit) as refused:
                de_learn.learn(ROOT, ask + closer, "progress")
            self.assertEqual(refused.exception.code, 2)
            asked.assert_not_called()
            for given in ([], closer[:2], closer[2:]):
                with self.subTest(given=given), self.assertRaises(ValueError):
                    de_learn.learn(ROOT, ask + other + given, "progress")
        self.command.assert_not_called()

    def test_the_captains_words_on_a_declined_choice_stay_on_the_card(self):
        answer = {**self.ask, "type": "question.answer", "choice": "B", "words": "revisit after the release"}
        de_learn.resolve_progress(self.cards, self.cards, [[self.ask, answer]], self.at)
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

    def record(self, folder, *events):
        file = self.cards / "state" / folder / "progress.jsonl"
        file.parent.mkdir(parents=True, exist_ok=True)
        with file.open("a") as handle:
            handle.writelines(json.dumps(event) + "\n" for event in events)

    def ask_as(self, asker, *, gate='{"records": null, "version": 1}', agent=None, card=None, options=None):
        if card is not None:
            self.card.write_text(card)
        (self.cards / "closing").mkdir(exist_ok=True)
        self.sent = []
        details = agent or {"Archived": False, "Cwd": str(self.cards / "closing")}

        def respond(root, *args, env=None):
            if args[1:3] == ("gate", "read"):
                return gate
            if args[:3] == ("paseo", "agent", "inspect"):
                return json.dumps(details)
            self.sent.append((root, args, env))
            record = de_learn.record_of(self.cards / "state", root)
            self.record(record.parent.name, {**self.ask, "id": "Q2", "ws": env["PASEO_WORKSPACE_ID"],
                                             "by": env["PASEO_AGENT_ID"], "ts": self.at.isoformat()})
            return ""

        self.agent.side_effect = self.inspect
        options = options or SimpleNamespace(
            ask="change", asker=asker, workspace=self.workspace, option_a="同意試行 | 進入試行", option_b="不採用 | 收起提案", recommend="B",
            title="要試行嗎", question="要採用這項變更嗎？", background="試行前的評估", progress_cli=None)
        with patch.object(de_learn, "read_command", side_effect=respond):
            de_learn.ask_progress(self.cards, self.cards, self.cards / "state", options, self.at.astimezone())

    def test_the_ask_runs_in_the_closing_agents_folder_and_name(self):
        self.record("another-project", {**self.ask, "id": "Q9", "ws": self.workspace,
                                        "ts": (self.at - timedelta(days=2)).isoformat()})
        self.ask_as("closer", card="---\nstatus: proposed\n---\n")
        (folder, args, env), = self.sent
        self.assertEqual(folder, str(self.cards / "closing"))
        self.assertEqual((env["PASEO_AGENT_ID"], env["PASEO_AGENT_CWD"], env["PASEO_WORKSPACE_ID"]),
                         ("closer", folder, self.workspace))
        values = [args[j + 1] for j, arg in enumerate(args) if arg == "--option"]
        self.assertEqual(values, ["B=不採用 | 收起提案", "A=同意試行 | 進入試行"])
        body = self.card.read_text()
        self.assertEqual(de_learn.PROGRESS_DECISION.search(body).groups(),
                         (self.workspace, "Q2", self.at.isoformat(), "closer"))
        self.assertNotIn(str(self.cards), body)
        deadline = (self.at + timedelta(days=7)).astimezone().date()
        self.assertEqual([call.args[1:] for call in self.command.call_args_list], [
            ("status", "--set", "change", "decider=captain", f"decide_by={deadline}"),
            ("state", "commit", "change"),
        ])

    def test_an_archived_closing_agent_is_not_asked_through(self):
        self.ask_as("closer", card="---\nstatus: proposed\n---\n",
                    agent={"Archived": True, "Cwd": str(self.cards)})
        self.assertEqual(self.sent, [])
        self.assertIsNone(de_learn.PROGRESS_DECISION.search(self.card.read_text()))
        self.assertEqual(self.command.call_args_list[0].args[1:],
                         ("status", "--set", "change", "decider=captain", "decide_by="))

    def test_ask_without_the_closing_agent_sends_nothing(self):
        with self.assertRaises(ValueError):
            self.ask_as("", card="---\nstatus: proposed\n---\n")
        self.assertEqual(self.sent, [])

    def test_a_question_he_could_not_answer_is_kept_and_asked_three_times_in_all(self):
        self.card.write_text("---\nstatus: proposed\n---\n")
        for attempt in range(1, 4):
            self.ask_as(f"closer-{attempt}")
            self.assertEqual(len(self.sent), 1)
            self.command.reset_mock()
            self.agent.side_effect, self.agent.return_value = None, None
            events = de_learn.progress_records(self.cards / "state")
            de_learn.resolve_progress(self.cards, self.cards, events, self.at + timedelta(days=30))
            self.assertEqual([call.args[1:] for call in self.command.call_args_list], [
                ("status", "--set", "change", "decider=captain", "decide_by="),
                ("state", "commit", "change"),
            ])
            self.assertEqual(len(de_learn.ANY_ASK.findall(self.card.read_text())), attempt)
            self.command.reset_mock()
            de_learn.resolve_progress(self.cards, self.cards, events, self.at + timedelta(days=30))
            self.command.assert_not_called()
            self.at += timedelta(days=1)
        self.ask_as("closer-4")
        self.assertEqual(self.sent, [])

    def test_a_later_run_or_a_withdrawal_is_not_no_choice(self):
        card = self.card.read_text()
        for later in ({"type": "run.start", "ws": "first"}, {"type": "question.remove", "ws": "first", "id": "Q1"}):
            with self.subTest(later=later):
                self.card.write_text(card)
                self.command.reset_mock()
                de_learn.resolve_progress(self.cards, self.cards, [[self.ask, later]], self.at + timedelta(days=9))
                self.assertNotIn(("status", "--set", "change", "verdict=REJECTED"),
                                 [call.args[1:] for call in self.command.call_args_list])
                self.assertIsNone(de_learn.PROGRESS_DECISION.search(self.card.read_text()))

    def test_an_answer_to_another_cards_or_agents_question_is_not_applied(self):
        for other in ({"raisedBy": "learn/another"}, {"by": "someone-else"}):
            with self.subTest(other=other):
                ask = {**self.ask, **other}
                answer = {**ask, "type": "question.answer", "choice": "B"}
                de_learn.resolve_progress(self.cards, self.cards, [[ask, answer]], self.at)
                self.command.assert_not_called()

    def test_a_recorded_answer_is_applied_without_looking_for_its_agent(self):
        self.agent.side_effect = AssertionError
        answer = {**self.ask, "type": "question.answer", "choice": "B"}
        de_learn.resolve_progress(self.cards, self.cards, [[self.ask, answer]], self.at)
        self.assertIn(("status", "--archive", "change"), [call.args[1:] for call in self.command.call_args_list])

    def test_only_an_unknown_or_archived_agent_counts_as_gone(self):
        def inspect(reply):
            with patch.object(de_learn, "read_command", side_effect=reply):
                return self.inspect(self.cards, "closer")

        self.assertIsNone(inspect(ValueError("AGENT_NOT_FOUND")))
        gone = {"Archived": False, "Cwd": str(self.cards / "removed")}
        self.assertIsNone(inspect([json.dumps(gone)]))
        with self.assertRaises(ValueError):
            inspect(ValueError("daemon is not running"))

    def test_one_learning_question_a_day_counts_asks_on_archived_cards(self):
        archived = self.cards / "_archive/old.md"
        archived.parent.mkdir()
        archived.write_text(self.card.read_text().replace("## Progress decision", "## Unanswered ask"))
        self.ask_as("closer", card="---\nstatus: proposed\n---\n")
        self.assertEqual(self.sent, [])
        self.command.assert_not_called()

    def test_an_approval_with_more_than_the_letter_waits_to_be_read(self):
        card = self.card.read_text()
        for words, applied in [("Q1 A", True), ("a", True), ("A, but not for plans", False), ("Q2 A", False)]:
            with self.subTest(words=words):
                self.card.write_text(card)
                self.command.reset_mock()
                answer = {**self.ask, "type": "question.answer", "choice": "A", "words": words}
                with patch.object(de_learn, "read_command", return_value='{"records": []}'):
                    de_learn.resolve_progress(self.cards, self.cards, [[self.ask, answer]], self.at)
                self.assertEqual(self.command.called, applied)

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

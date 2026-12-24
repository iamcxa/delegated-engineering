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
            self.assertEqual(de_learn.next_run(ROOT, self.root, "dev/sample", "closing-workspace", []), 0)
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


class Progress(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.cards = Path(scratch.name)
        self.at = datetime.fromisoformat("2026-01-04T10:00:00+00:00")
        self.ask = {"type": "question.ask", "id": "Q1", "ws": "first", "ts": self.at.isoformat(),
                    "question": "Adopt?", "raisedBy": "learn/change"}
        self.card = self.cards / "change.md"
        self.card.write_text(f"---\nstatus: proposed\n---\n\n## Progress decision\n\n"
                             f"Workspace: first\nQuestion: Q1\nAsked: {self.at.isoformat()}\n")
        self.command = self.enterContext(patch.object(de_learn, "state_command"))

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
        self.card.write_text(self.card.read_text().replace(self.at.isoformat(), asked))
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
        with patch.object(de_learn, "read_command", return_value='{"records": []}'):
            de_learn.resolve_progress(self.cards, self.cards, [self.ask, answer], self.at)
        first, prepare, record = [call.args[1:] for call in self.command.call_args_list]
        self.assertEqual(first, ("state", "commit", "change"))
        self.assertEqual(prepare[:3], ("gate", "prepare", "change"))
        self.assertEqual(record[:5], ("gate", "record", "change", "--decision", "approve"))
        self.assertIn("--consume", record)

    def waiting(self, name, question):
        card = self.cards / f"{name}.md"
        card.write_text(f"---\nstatus: proposed\n---\n\n## Progress decision\n\n"
                        f"Workspace: first\nQuestion: {question}\nAsked: {self.at.isoformat()}\n")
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
        with patch.object(de_learn, "read_command", return_value=json.dumps(gates)):
            try:
                de_learn.resolve_progress(self.cards, self.cards, events, self.at)
            except ValueError:
                pass
        self.assertIn(("status", "--archive", "z-declined"),
                      [call.args[1:] for call in self.command.call_args_list])

    def test_ask_refuses_a_card_with_an_approval_still_to_apply(self):
        self.card.write_text("---\nstatus: proposed\n---\n")
        gates = {"records": [{"stage": "proposed", "attempts": [{"application": {"state": "pending"},
                 "resolution": {"decision": "approve"}}]}]}
        with patch.object(de_learn, "read_command", return_value=json.dumps(gates)) as command:
            with self.assertRaises(ValueError):
                de_learn.ask_progress(self.cards, self.cards, self.cards / "progress.jsonl", [], "wks_a0a0a0a0a0a0a0a0",
                                      SimpleNamespace(ask="change", option_a="同意試行 | 進入試行", option_b="不採用 | 收起提案",
                                                      recommend="B", title="要試行嗎", question="要採用這項變更嗎？", background="試行前的評估",
                                                      progress_cli=None), self.at.astimezone())
        self.assertFalse(any(call.args[2:4] == ("question", "ask") for call in command.call_args_list))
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

    def call_ask(self, *options):
        self.card.write_text("---\nstatus: proposed\n---\n")
        (self.cards / "docs/learn").mkdir(parents=True, exist_ok=True)
        (self.cards / "docs/learn/README.md").write_text("")
        (self.cards / ".delegated-engineering.yaml").write_text("extensions:\n  dev: [anchor]\n")
        workspace = "wks_a0a0a0a0a0a0a0a0"
        with patch("learn.main_root", return_value=self.cards), patch("state_root.resolve", return_value=(self.cards, None)), \
             patch.dict(os.environ, {"PASEO_WORKSPACE_ID": workspace}), \
             patch.object(de_learn, "events_at", side_effect=[[], [{**self.ask, "ws": workspace}]]), \
             patch.object(de_learn, "read_command", side_effect=lambda root, *args, **kwargs:
                          '{"records": null, "version": 1}' if args[1:3] == ("gate", "read") else str(self.cards)) as run:
            args = ["--ask", "change", "--title", "要試行嗎", "--question", "要採用這項變更嗎？",
                    "--background", "試行前的評估", "--recommend", "B", *options]
            if "--option-b" not in options:
                with self.assertRaises(SystemExit) as refused:
                    de_learn.learn(ROOT, args, "progress")
                self.assertEqual(refused.exception.code, 2)
                self.assertFalse(any(call.args[2:4] == ("question", "ask") for call in run.call_args_list))
                self.command.assert_not_called()
                return
            self.assertEqual(de_learn.learn(ROOT, args, "progress"), 0)
            sent, = [call for call in run.call_args_list if call.args[2:4] == ("question", "ask")]
            self.assertEqual(sent.kwargs["env"]["PASEO_WORKSPACE_ID"], workspace)
            values = [sent.args[j+1] for j,arg in enumerate(sent.args) if arg == "--option"]
            self.assertEqual(values, ["B=" + options[3], "A=" + options[1]])
        body = self.card.read_text()
        for key, value in {"Workspace": workspace, "Question": self.ask["id"], "Asked": self.ask["ts"]}.items():
            self.assertIn(f"{key}: {value}\n", body)
        deadline = (self.at + timedelta(days=7)).astimezone().date()
        self.assertEqual([call.args[1:] for call in self.command.call_args_list], [
            ("status", "--set", "change", "decider=captain", f"decide_by={deadline}"),
            ("state", "commit", "change"),
        ])

    def test_ask_passes_both_labels_in_recommendation_order_and_records_event(self):
        self.call_ask("--option-a", "同意試行 | 進入試行",
                      "--option-b", "不採用 | 收起提案")

    def test_ask_refuses_a_missing_label_before_calling_progress(self):
        self.call_ask()

    def test_day_limit_applies_across_workspaces(self):
        other = self.cards / "other.md"
        other.write_text("---\nstatus: proposed\n---\n")
        options = SimpleNamespace(ask="other")
        with patch.object(de_learn, "read_command", return_value='{"records": []}') as command:
            de_learn.ask_progress(self.cards, self.cards, None, [self.ask], "wks_a0a0a0a0a0a0a0a0", options, self.at.astimezone())
        self.assertFalse(any(call.args[2:4] == ("question", "ask") for call in command.call_args_list))
        self.command.assert_not_called()


if __name__ == "__main__":
    unittest.main()

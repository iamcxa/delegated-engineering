import concurrent.futures
import contextlib
import io
import json
import os
import shlex
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import practice


class Practice(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.repo = self.root / "project with spaces"
        subprocess.run(["git", "init", "-q", self.repo], check=True)
        subprocess.run(["git", "-C", self.repo, "-c", "user.name=Test", "-c",
                        "user.email=test@example.invalid", "commit", "--allow-empty",
                        "-qm", "initial"], check=True)
        self.directory = practice.common_directory(self.repo)
        self.transcript = self.root / "transcript.jsonl"
        self.call = {"cwd": str(self.repo), "session_id": "session",
                     "transcript_path": str(self.transcript), "prompt": "A correction"}
        path = os.environ.get("PATH", os.defpath)
        self.env = patch.dict(os.environ, {"CLAUDE_PLUGIN_ROOT": str(self.root), "PATH": path}, clear=True)
        self.env.start()
        self.addCleanup(self.env.stop)

    def transcript_with_reply(self):
        def message(role, text):
            return json.dumps({"type": role, "message": {"content": [
                {"type": "text", "text": text}]}})
        self.transcript.write_text("\n".join([message("user", "Question"),
                                               message("assistant", "First reply")]) + "\n")

    def submit(self):
        with patch("practice.shutil.which", return_value="present"), contextlib.redirect_stdout(io.StringIO()) as out:
            practice.hook("submit", self.call)
        return out.getvalue()

    def test_targeted_undo_preserves_later_undo_and_notices(self):
        practice.append_line(self.directory, 'one', 'First line.')
        practice.append_line(self.directory, 'two', 'Second line.')
        practice.undo(self.directory, 'First line.')
        self.assertEqual((self.directory / 'lines.md').read_text().splitlines(), ['Second line.'])
        self.assertEqual((self.directory / 'undone.md').read_text().splitlines(), ['First line.'])
        self.assertEqual([item['line'] for item in practice.pending(self.directory)], ['Second line.'])
        practice.undo(self.directory)
        self.assertEqual((self.directory / 'lines.md').read_text(), '')
        self.assertEqual(set((self.directory / 'undone.md').read_text().splitlines()), {'First line.', 'Second line.'})

    def test_first_message_and_fixed_sender_filters_do_not_spawn(self):
        self.transcript_with_reply()
        with patch("practice.start_worker") as spawn:
            for prompt in ["prefix <paseo-message kind='agent'>", "prefix <task-notification>",
                           "Follow-up checks pending", "Follow-up batch ready", "<chat-history-summary>"]:
                self.call["prompt"] = prompt
                self.submit()
            self.transcript.unlink()
            self.call["prompt"] = "First question"
            self.submit()
            spawn.assert_not_called()
            self.transcript_with_reply()
            self.call["prompt"] = "Follow-up answer: use concise summaries"
            self.submit()
            self.assertEqual(spawn.call_count, 1)

    def test_real_transcript_last_reply_and_no_parent_lookup_in_hook(self):
        self.transcript_with_reply()
        with self.transcript.open("a") as file:
            file.write(json.dumps({"type": "user", "message": {"content": [
                {"type": "text", "text": self.call["prompt"]}]}}) + "\n")
        with patch("practice.has_parent", side_effect=AssertionError), patch("practice.start_worker") as spawn:
            self.submit()
        job = spawn.call_args.args[0]
        self.assertEqual(practice.last_assistant(job["transcript_path"], job["transcript_size"], job["prompt"]), "First reply")
        self.assertEqual(spawn.call_args.args[0]["prompt"], self.call["prompt"])

    def test_worker_recursion_and_non_claude_hooks_do_not_spawn(self):
        self.transcript_with_reply()
        with patch("practice.start_worker") as spawn:
            os.environ[practice.WORKER] = "1"
            self.submit()
            del os.environ[practice.WORKER]
            del os.environ["CLAUDE_PLUGIN_ROOT"]
            self.submit()
        spawn.assert_not_called()

    def test_missing_commands_and_bad_json_leave_conversation_alone(self):
        self.transcript_with_reply()
        with patch("practice.shutil.which", return_value=None), patch("practice.start_worker") as spawn:
            practice.hook("submit", self.call)
        spawn.assert_not_called()
        self.assertFalse((self.directory / "lines.md").exists())
        self.assertEqual((self.directory / "practice.log").read_text().splitlines(), ["error: missing command"])
        malformed = subprocess.run([sys.executable, "-B", practice.__file__, "submit"],
                                   input="{", text=True, capture_output=True)
        self.assertEqual((malformed.returncode, malformed.stdout, malformed.stderr), (0, "", ""))

    def test_no_paseo_install_required_and_custom_cli_used_for_parent(self):
        self.transcript_with_reply()
        with patch("practice.shutil.which", side_effect=lambda cmd: "claude" if cmd == "claude" else None):
            with patch("practice.start_worker") as start:
                practice.hook("submit", self.call)
        job = start.call_args.args[0]
        with patch("practice.judge", return_value=("Use short headings.", "標題要短。", "A correction")) as judge:
            practice.worker(job)
        judge.assert_called_once()
        self.assertEqual((self.directory / "lines.md").read_text().splitlines(), ["Use short headings."])
        os.environ["PASEO_AGENT_ID"] = "child"
        os.environ["PASEO_CLI"] = "/custom/paseo"
        with patch("practice.subprocess.run", return_value=subprocess.CompletedProcess([], 0, '{"ParentAgentId":"parent"}')) as run:
            self.assertTrue(practice.has_parent())
        self.assertEqual(run.call_args.args[0], ["/custom/paseo", "agent", "inspect", "child", "--json"])

    def test_parent_and_lookup_failure_skip_judge(self):
        self.transcript_with_reply()
        job = {**self.call, "transcript_size": self.transcript.stat().st_size}
        with patch("practice.has_parent", side_effect=[True, KeyError("private text")]), patch("practice.judge") as judge:
            practice.worker(job)
            practice.worker(job)
        judge.assert_not_called()
        self.assertEqual((self.directory / "practice.log").read_text().splitlines(),
                         ["skipped: parent", "error: KeyError"])

    def test_judge_no_tools_no_persistence_and_shape(self):
        responses = [
            {"subtype": "success", "result": json.dumps(dict(en="Check the result before reporting.", zh="先檢查結果。", quote="Correction"))},
            {"subtype": "success", "result": "NONE"},
            {"subtype": "success", "result": "First line.\nSecond line."},
        ]
        with patch("practice.subprocess.run") as run:
            run.side_effect = [subprocess.CompletedProcess([], 0, json.dumps(response)) for response in responses]
            self.assertEqual(practice.judge("Correction", "Reply"), ("Check the result before reporting.", "先檢查結果。", "Correction"))
            args, kwargs = run.call_args
            command = args[0]
            self.assertEqual(command[command.index("--tools") + 1], "")
            self.assertIn("--strict-mcp-config", command)
            self.assertIn("--safe-mode", command)
            self.assertIn("--no-session-persistence", command)
            self.assertEqual(kwargs["env"][practice.WORKER], "1")
            self.assertEqual(json.loads(kwargs["input"]), {"person": "Correction", "assistant": "Reply"})
            self.assertIsNone(practice.judge("Request", "Reply"))
            with self.assertRaises(ValueError):
                practice.judge("Request", "Reply")

    def test_concurrent_additions_notice_and_one_undo_shared_by_worktrees(self):
        first, second = "Use short headings.", "Prefer clear examples."
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(lambda line: practice.append_line(self.directory, "session", line),
                          [first, second]))
        lines = (self.directory / "lines.md").read_text().splitlines()
        self.assertCountEqual(lines, [first, second])
        self.transcript_with_reply()
        with patch("practice.start_worker"):
            self.call["session_id"] = "another"
            output = self.submit()
            for line in lines:
                self.assertIn(line, output)
            self.assertEqual(self.submit(), "")
        worktree = self.root / "linked"
        subprocess.run(["git", "-C", self.repo, "worktree", "add", "-qb", "linked", worktree], check=True)
        self.assertEqual(practice.common_directory(worktree), self.directory)
        with patch("practice.shutil.which", return_value="present"), contextlib.redirect_stdout(io.StringIO()) as out:
            practice.hook("start", {"cwd": str(worktree)})
        self.assertEqual(out.getvalue(), practice.HEADING + "\n" + "\n".join(lines) + "\n\n")
        with contextlib.redirect_stdout(io.StringIO()):
            practice.undo(practice.common_directory(worktree))
            practice.undo(practice.common_directory(worktree))
        self.assertEqual((self.directory / "lines.md").read_text(), lines[0] + "\n")

    def test_printed_undo_targets_the_origin_from_another_project(self):
        other = self.root / "other project"
        subprocess.run(["git", "init", "-q", other], check=True)
        theirs = practice.common_directory(other)
        practice.append_line(self.directory, "session", "Use short headings.")
        practice.append_line(theirs, "session", "Prefer clear examples.")
        before = (theirs / "lines.md").read_text()
        with contextlib.redirect_stdout(io.StringIO()) as out:
            practice.notice(self.directory, "session")
        words = shlex.split(out.getvalue().splitlines()[-1])
        subprocess.run(words[words.index(sys.executable):], cwd=other, check=True, capture_output=True)
        self.assertEqual((self.directory / "lines.md").read_text(), "")
        self.assertEqual((theirs / "lines.md").read_text(), before)

    def test_intervening_user_rows_and_system_tag(self):
        for rows in (("<command-name>/model</command-name>", "<local-command-stdout>Set model</local-command-stdout>"), ("[Request interrupted by user]",)):
            self.transcript_with_reply()
            with self.transcript.open("a") as file:
                for text in rows:
                    file.write(json.dumps({"type": "user", "message": {"content": text}}) + "\n")
            self.assertEqual(practice.last_assistant(str(self.transcript), self.transcript.stat().st_size, "A correction"), "First reply")
        self.call["prompt"] = "<paseo-system kind='agent-finished'>Done</paseo-system>"
        with patch("practice.start_worker") as spawn:
            self.submit()
        spawn.assert_not_called()

    def test_judged_command_and_term_lose_markup(self):
        for raw, expected in [("Run `make check`.", "Run make check."), ('Use "card".', "Use card.")]:
            reply = subprocess.CompletedProcess([], 0, json.dumps({"subtype": "success", "result": json.dumps(dict(en=raw, zh="測試", quote="Made up"))}))
            with patch("practice.subprocess.run", return_value=reply):
                self.assertEqual(practice.judge("Correction", "Reply"), (expected, "測試", None))

    def test_notice_shown_once_per_session_and_removed_on_next_message(self):
        practice.append_line(self.directory, "old", "Use short headings.")
        with patch("practice.start_worker"):
            self.call["prompt"] = "<paseo-system>notice</paseo-system>"
            self.assertEqual(self.submit(), "")
            self.assertEqual(len(practice.pending(self.directory)), 1)
            self.call["prompt"] = "A correction"
            self.assertTrue(self.submit())
            self.call["session_id"] = "another"
            self.assertTrue(self.submit())
            self.assertEqual(len(practice.pending(self.directory)), 1)
            self.assertEqual(self.submit(), "")
            self.assertEqual(practice.pending(self.directory), [])
            self.call["session_id"] = "third"
            self.assertEqual(self.submit(), "")

    def test_hook_does_not_read_transcript(self):
        practice.append_line(self.directory, "old", "Use short headings.")
        self.transcript.write_text("not JSON")
        with patch("practice.last_assistant", side_effect=AssertionError), patch("practice.start_worker") as spawn:
            self.assertTrue(self.submit())
        self.assertEqual(spawn.call_args.args[0]["transcript_size"], self.transcript.stat().st_size)

    def test_undo_removes_shown_notice(self):
        practice.append_line(self.directory, "old", "Use short headings.")
        with patch("practice.start_worker"):
            self.submit()
        with contextlib.redirect_stdout(io.StringIO()):
            practice.undo(self.directory)
        self.assertEqual(practice.pending(self.directory), [])

    def test_worker_decline_and_error_do_not_append_or_log_message(self):
        self.transcript_with_reply()
        job = {**self.call, "transcript_size": self.transcript.stat().st_size}
        with patch("practice.has_parent", return_value=False), patch("practice.judge", side_effect=[None, RuntimeError("private text")]):
            practice.worker(job)
            practice.worker(job)
        self.assertFalse((self.directory / "lines.md").exists())
        self.assertEqual((self.directory / "practice.log").read_text().splitlines(),
                         ["judged: none", "error: RuntimeError"])

    def rows(self, directory=None):
        with practice.practices(directory or self.directory) as book:
            return book["rows"]

    def test_import_removal_wins_and_legacy_writers(self):
        d = self.directory
        d.mkdir()
        (d / "lines.md").write_text("First.\nSecond.\n")
        (d / "undone.md").write_text("First.\nThird.\n")
        rows = self.rows()
        self.assertEqual([r["active"] for r in rows], [False, True, False])
        self.assertTrue(all(r["seen"] and r["source"] is None and r["removedAt"] is None for r in rows))
        self.assertEqual((d / "lines.md").read_text(), "Second.\n")
        self.assertEqual((d / "practices.json").stat().st_mode & 0o777, 0o600)
        (d / "lines.md").write_text("First.\nFourth.\n")
        self.assertEqual([r["id"] for r in self.rows()], ["P1", "P2", "P3", "P4"])
        self.assertEqual((d / "lines.md").read_text().splitlines(), ['Second.', 'Fourth.'])
        (d / "lines.md").write_text("Fourth.\n")
        (d / "undone.md").write_text("Second.\n")
        self.assertFalse(self.rows()[1]["active"])
        self.assertEqual((d / "undone.md").read_text().splitlines(), ['First.', 'Second.', 'Third.'])
        practice.edit(d, "restore", "P1")
        self.assertEqual((d / "undone.md").read_text().splitlines(), ['Second.', 'Third.'])
        (d / "practices.json").write_text('{"version":2,"rows":[],"next":1}')
        with self.assertRaises(ValueError):
            self.rows()
        self.assertEqual((d / "lines.md").read_text().splitlines(), ['First.', 'Fourth.'])

    def test_correction_source_without_conversation_or_invented_quote(self):
        self.transcript_with_reply()
        job = {**self.call, "at": "2026-01-10T12:00:00Z", "transcript_size": self.transcript.stat().st_size}
        os.environ["PASEO_AGENT_ID"] = "demo"
        details = json.dumps(dict(Title="Baker", ParentAgentId=None))
        result = json.dumps(dict(en="Label each tray.", zh="每盤要標示。", quote="Not in message"))
        with patch("practice.common_directory", return_value=self.directory), \
                patch("practice.subprocess.run", return_value=subprocess.CompletedProcess([], 0, details)), \
                patch("practice.model", return_value=result):
            practice.worker(job)
        row, = self.rows()
        self.assertEqual(row["source"], dict(kind="correction", agent="demo", name="Baker", at=job["at"], quote=None))
        self.assertEqual(row["versions"][0]["zh"], "每盤要標示。")
        self.assertNotIn(practice.last_assistant(self.transcript, job["transcript_size"], job["prompt"]), json.dumps(row))
        self.assertFalse(row["seen"])

    def test_commands_seen_restore_and_rewrite(self):
        def run(*args, text=None, code=0):
            result = subprocess.run([Path(practice.__file__).parents[1] / "bin/de", "practice", *args],
                                    cwd=self.repo, input=text, text=True, capture_output=True)
            self.assertEqual(result.returncode, code, result.stderr)
            return result.stdout

        tool = self.root / "claude"
        tool.write_text('#!/bin/sh\necho \'{"subtype":"success","result":"Label every loaf."}\'\n')
        tool.chmod(0o755)
        os.environ["PATH"] = str(self.root) + os.pathsep + os.environ["PATH"]
        d = self.directory
        practice.append_line(d, "close:bread", "Label trays.", from_close=True)
        practice.append_line(d, "other", "Count trays.")
        run("seen", "P1")
        first, second = json.loads(run("list", "--json"))
        self.assertEqual(first["source"], {"kind": "close", "slug": "bread"})
        self.assertTrue(first["seen"])
        self.assertFalse(second["seen"])
        run("remove", "P1", "--if-rev", "1")
        self.assertIsNotNone(self.rows()[0]["removedAt"])
        run("restore", "P1", "--if-rev", "1", code=1)
        run("restore", "P1", "--if-rev", "2")
        run("rewrite", "P1", "--stdin", text="每條麵包都要標示。")
        row = self.rows()[0]
        self.assertEqual(row["versions"][-1]["zh"], "每條麵包都要標示。")
        self.assertEqual(practice.effective(row), "Label every loaf.")
        self.assertFalse(practice.append_line(d, "close:bread", "Label trays.", from_close=True))
        practice.undo(d)
        self.assertEqual((d / "lines.md").read_text().splitlines(), ['Label every loaf.'])
        self.assertEqual((d / "undone.md").read_text().splitlines(), ['Count trays.'])

    def test_translation_failure_retry_collision_and_superseded_result(self):
        d = self.directory
        practice.append_line(d, "test", "Label trays.")
        practice.append_line(d, "test", "Label bags.")
        with patch("practice.model", side_effect=[OSError(), "每盤標示。"]) as model:
            self.assertFalse(practice.translate(d, "P1", missing=True))
            practice.translate(d, "P1", missing=True)
            self.assertEqual(model.call_count, 1)
            self.assertTrue(practice.translate(d, "P1"))
            practice.translate(d, "P1")
            self.assertEqual(model.call_count, 2)
        practice.edit(d, "rewrite", "P1", text="每袋標示。")
        with patch("practice.model", return_value="Label bags."):
            self.assertFalse(practice.translate(d, "P1"))
        self.assertEqual(self.rows()[0]["versions"][-1]["translation"], "failed")

        def replace_while_translating(*_):
            practice.edit(d, "rewrite", "P1", text="每條標示。")
            return "An older translation."

        with patch("practice.model", side_effect=replace_while_translating):
            self.assertFalse(practice.translate(d, "P1"))
        self.assertEqual((d / "lines.md").read_text().splitlines(), ['Label trays.', 'Label bags.'])

    def test_reopen_after_each_write(self):
        # Reopen independent copies of every intermediate disk state, including the old undo and notice files.
        def capture(path, content):
            practice_replace(path, content)
            snapshots.append({p.name: p.read_bytes() for p in d.iterdir()})

        practice_replace = practice.replace
        for action in ("add", "remove", "restore", "rewrite"):
            d = self.root / action
            practice.append_line(d, "demo", "First.")
            if action == "restore":
                practice.edit(d, "remove", "P1")
            snapshots = []
            with patch("practice.replace", side_effect=capture):
                if action == "add":
                    practice.append_line(d, "demo", "Second.")
                elif action == "rewrite":
                    practice.edit(d, action, "P1", text="改寫。")
                    with patch("practice.model", return_value="Reworded."):
                        practice.translate(d, "P1")
                else:
                    practice.edit(d, action, "P1")
            self.assertGreater(len(snapshots), 1)
            for i, snapshot in enumerate(snapshots):
                with self.subTest(action=action, write=i):
                    copy = self.root / f"{action}-{i}"
                    copy.mkdir()
                    for name, content in snapshot.items():
                        (copy / name).write_bytes(content)
                    committed = json.loads(snapshot["practices.json"])
                    rows = self.rows(copy)
                    self.assertEqual(rows, committed["rows"])
                    self.assertEqual(self.rows(copy), rows)
                    live = [practice.effective(r) for r in rows if r["active"]]
                    gone = [practice.effective(r) for r in rows if not r["active"]]
                    self.assertEqual((copy / "lines.md").read_text().splitlines(), live)
                    self.assertEqual((copy / "undone.md").read_text().splitlines(), gone)
                    self.assertEqual([n["line"] for n in practice.pending(copy)], [] if action == "restore" else live)
                    previous = copy / "previous.md"
                    self.assertEqual(previous.exists(), "undo" in committed)
                    if previous.exists():
                        self.assertEqual(previous.read_text().splitlines(), live[:-1])

    def test_worker_launch_detaches_and_passes_payload_outside_argv(self):
        with patch("practice.subprocess.Popen") as popen:
            def check_payload(command, **kwargs):
                self.assertEqual(json.load(kwargs["stdin"]), {"prompt": "Private text"})
                self.assertTrue(kwargs["start_new_session"])
                self.assertEqual(kwargs["stdout"], subprocess.DEVNULL)
                self.assertEqual(kwargs["stderr"], subprocess.DEVNULL)
                self.assertNotIn("Private text", command)
            popen.side_effect = check_payload
            practice.start_worker({"prompt": "Private text"})
        self.assertEqual(popen.call_count, 1)


if __name__ == "__main__":
    unittest.main()

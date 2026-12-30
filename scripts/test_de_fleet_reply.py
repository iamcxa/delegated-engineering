import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

DE = Path(__file__).resolve().parents[1] / "bin/de"
PRESS = "a3" * 16


class FleetReply(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        home = Path(scratch.name).resolve()
        self.project = home / "bakery"
        self.pane = home / ".local/state/delegated-engineering/pane"
        self.drop = home / ("de-reply-" + PRESS)
        self.drop.mkdir(mode=0o700)
        self.file = self.drop / "answer.json"
        self.env = dict(os.environ, HOME=str(home), PASEO_AGENT_ID="oven", DE_TEST_PANE_DIR=str(self.pane))
        self.pane.mkdir(parents=True)
        subprocess.run(["git", "init", "-q", self.project], check=True)
        self.sent = {"press": PRESS, "state": "sent", "target": {"agent": "oven", "project": str(self.project), "drop": str(self.drop)}}
        self.keep(self.sent)

    def keep(self, *rows):
        (self.pane / "work-talks.json").write_text(json.dumps({"version": 1, "given": rows, "drafts": {}}))

    def reply(self, words="Ready", press=PRESS):
        return subprocess.run([DE, "fleet", "reply", press], cwd=self.project, env=self.env,
                              text=True, input=words, capture_output=True).returncode

    def test_private_word_for_word_and_only_the_same_answer_twice(self):
        words = "  Warm.\nNext batch at noon.\n"
        self.assertEqual(self.reply(words), 0)
        self.assertEqual(self.file.stat().st_mode & 0o777, 0o600)
        before = self.file.read_bytes()
        self.assertEqual(json.loads(before)["answer"], words)
        self.assertEqual(self.reply(words), 0)
        self.assertEqual(self.reply("Different"), 1)
        self.assertEqual(self.file.read_bytes(), before)

        self.assertFalse((self.pane / "replies").exists())
        final = self.pane / "replies" / (PRESS + ".json")
        final.parent.mkdir()
        self.file.rename(final)
        self.drop.rmdir()
        self.assertEqual(self.reply(words), 0)
        self.assertEqual(self.reply("Different"), 1)

    def test_oversize_utf8_answer_can_be_shortened_and_retried(self):
        result = subprocess.run([DE, "fleet", "reply", PRESS], cwd=self.project, env=self.env,
                                input=("麵" * 22000).encode(), capture_output=True)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(len(result.stderr.splitlines()), 1)
        self.assertIn(b"shorter", result.stderr)
        self.assertIn(b"same command", result.stderr)
        self.assertFalse(self.file.exists())
        self.assertEqual(self.reply("麵" * 20000), 0)

    def test_never_recreate_a_purged_drop_or_use_a_public_one(self):
        self.drop.chmod(0o755)
        self.assertEqual(self.reply(), 1)
        self.drop.rmdir()
        self.assertEqual(self.reply(), 1)
        self.assertFalse(self.drop.exists())

    def test_ambiguous_press_across_question_and_work_is_refused(self):
        rows = {"version": 1, "given": [dict(self.sent, kind="ask")], "drafts": {}}
        (self.pane / "answers.json").write_text(json.dumps(rows))
        self.assertEqual(self.reply(), 1)
        self.assertFalse(self.file.exists())
        self.keep()
        self.assertEqual(self.reply(), 0)

    def test_only_one_outstanding_press(self):
        for rows in [[], [self.sent, self.sent], *[[dict(self.sent, state=s)] for s in ("held", "failed", "gone", "closed")]]:
            self.keep(*rows)
            self.assertEqual(self.reply(), 1, rows)
        self.keep(self.sent)
        self.assertEqual(self.reply(press="b4" * 16), 1)
        self.assertEqual(self.reply(press="../other"), 2)
        self.assertEqual(self.reply(" \n"), 1)
        self.assertFalse(self.file.exists())

    def test_only_the_named_agent_in_this_project(self):
        for who in ("", "mill"):
            self.env["PASEO_AGENT_ID"] = who
            self.assertEqual(self.reply(), 1)
        self.env["PASEO_AGENT_ID"] = "oven"
        self.project = self.project / "other"
        subprocess.run(["git", "init", "-q", self.project], check=True)
        self.assertEqual(self.reply(), 1)
        self.assertFalse(self.file.exists())

    def test_fast_reply_from_another_checkout_and_a_racing_writer(self):
        self.keep(dict(self.sent, state="sending"))
        git = ["git", "-C", self.project, "-c", "user.name=test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false"]
        subprocess.run([*git, "commit", "--allow-empty", "-qm", "start"], check=True)
        self.project = self.project.parent / "second"
        subprocess.run([*git, "worktree", "add", "-q", "--detach", self.project], check=True)
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(2) as pool:
            answers = ["First", "Second"]
            results = list(pool.map(self.reply, answers))
        self.assertCountEqual(results, [0, 1])
        self.assertEqual(json.loads(self.file.read_bytes())["answer"], answers[results.index(0)])

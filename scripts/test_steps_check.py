"""The steps check, run against throwaway records and messages."""
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "steps_check.py"

CMD = "make build && make test"
LINK = "https://example.com/pull/7"
FENCE = "```"


def message(*commands, prose="Please run this:"):
    body = "\n".join(commands)
    return f"{prose}\n\n{FENCE}\n{body}\n{FENCE}\n" if commands else prose + "\n"


def step(n, asked, ran=None, observed=None, only=None):
    lines = [f"### Step {n}", f"Asked: {asked}"]
    if ran is not None:
        lines.append(f"Ran: {ran}")
    if observed is not None:
        lines.append(f"Observed:{observed}")
    if only is not None:
        lines.append(f"Only he can: {only}")
    return "\n".join(lines) + "\n"


def record(*steps):
    return "# Steps 1\n\nCandidate: abc\n\n" + "\n".join(steps)


RAN = step(1, CMD, "in a fresh shell", " exit 0, 12 passed")


class Check(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir, True)

    def run_check(self, rec, msg, write_record=True):
        rec_path = self.dir / "1.md"
        if write_record and rec is not None:
            rec_path.write_text(rec)
        msg_path = self.dir / "message.txt"
        msg_path.write_text(msg)
        proc = subprocess.run(
            [sys.executable, "-B", str(SCRIPT), str(rec_path), "--text-file", str(msg_path)],
            capture_output=True, text=True,
        )
        return proc.returncode, proc.stdout.strip().splitlines(), proc.stderr.strip()

    def test_message_that_asks_nothing_passes_without_a_record(self):
        code, out, _ = self.run_check(None, message(), write_record=False)
        self.assertEqual((code, out), (0, ["steps complete: 0 steps, 0 left to him"]))

    def test_fenced_command_with_an_observed_run_passes(self):
        code, out, _ = self.run_check(record(RAN), message(CMD))
        self.assertEqual((code, out), (0, ["steps complete: 1 steps, 0 left to him"]))

    def test_link_with_an_observed_run_passes(self):
        rec = record(step(1, LINK, "fetched by the first officer", " status 200"))
        code, out, _ = self.run_check(rec, message(prose=f"Read {LINK} please"))
        self.assertEqual((code, out), (0, ["steps complete: 1 steps, 0 left to him"]))

    def test_step_with_no_run_and_no_only_he_can_is_held(self):
        rec = record(step(1, CMD))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertEqual(len(out), 1)
        self.assertIn("step 1", out[0])

    def test_ran_without_observed_is_held(self):
        rec = record(step(1, CMD, "in a fresh shell"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1", out[0])

    def test_ran_none_is_read_as_not_run(self):
        rec = record(step(1, CMD, "none, it is far too slow", " exit 0"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1", out[0])

    def test_ran_none_with_only_he_can_passes(self):
        rec = record(step(1, CMD, "none, it needs his phone", only="scan the code — it needs his own phone"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual((code, out), (0, ["steps complete: 1 steps, 1 left to him"]))

    def test_empty_observed_does_not_count(self):
        rec = record("### Step 1\nAsked: " + CMD + "\nRan: in a fresh shell\nObserved:\n\n### Step 2\nAsked: x\n")
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1", out[0])

    def test_only_he_can_alone_passes_and_is_counted(self):
        rec = record(step(1, CMD, only="open the page — it needs his login"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual((code, out), (0, ["steps complete: 1 steps, 1 left to him"]))

    def test_only_he_can_without_a_two_word_reason_is_held(self):
        rec = record(step(1, CMD, only="open the page — login"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1", out[0])

    def test_run_observed_and_only_he_can_passes_and_counts_as_left_to_him(self):
        rec = record(step(1, CMD, "in a fresh shell", " exit 0", "approve the result — it is his call"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual((code, out), (0, ["steps complete: 1 steps, 1 left to him"]))

    def test_asked_text_missing_from_the_message_is_held(self):
        rec = record(RAN, step(2, "make deploy", "in a fresh shell", " exit 0"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertEqual(len(out), 1)
        self.assertIn("step 2", out[0])

    def test_fenced_command_in_no_step_is_held_and_quoted(self):
        code, out, _ = self.run_check(record(RAN), message(CMD, "rm -rf build"))
        self.assertEqual(code, 1)
        self.assertEqual(len(out), 1)
        self.assertIn("rm -rf build", out[0])

    def test_link_in_no_step_is_held_and_quoted(self):
        code, out, _ = self.run_check(record(RAN), message(CMD, prose=f"See {LINK}"))
        self.assertEqual(code, 1)
        self.assertIn(LINK, out[0])

    def test_every_problem_gets_its_own_line(self):
        rec = record(step(1, CMD), step(2, "make deploy", "x", " y"))
        code, out, _ = self.run_check(rec, message(CMD, "other"))
        self.assertEqual(code, 1)
        self.assertEqual(len(out), 3)

    def test_lines_before_the_first_step_are_ignored(self):
        rec = "Asked: nothing\nOnly he can: nobody\n" + record(RAN)
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual((code, out), (0, ["steps complete: 1 steps, 0 left to him"]))

    def test_unreadable_record_when_needed_exits_two(self):
        code, out, err = self.run_check(None, message(CMD), write_record=False)
        self.assertEqual((code, out), (2, []))
        self.assertTrue(err)
        self.assertEqual(len(err.splitlines()), 1)

    def test_unreadable_message_exits_two(self):
        proc = subprocess.run(
            [sys.executable, "-B", str(SCRIPT), str(self.dir / "1.md"), "--text-file", str(self.dir / "absent.txt")],
            capture_output=True, text=True,
        )
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(len(proc.stderr.strip().splitlines()), 1)


    def test_tilde_fence_with_an_unrecorded_command_is_held(self):
        code, out, _ = self.run_check(record(RAN), f"Run:\n\n~~~sh\n{CMD}\nrm -rf build\n~~~\n")
        self.assertEqual(code, 1)
        self.assertIn("rm -rf build", out[0])

    def test_unclosed_fence_treats_the_rest_as_commands(self):
        code, out, _ = self.run_check(record(RAN), f"{FENCE}\n{CMD}\nthen do rm -rf build\n")
        self.assertEqual(code, 1)
        self.assertIn("rm -rf build", out[0])

    def test_command_that_only_prefixes_a_recorded_one_is_held(self):
        rec = record(step(1, "printf pending-later", "in a fresh shell", " ok"))
        code, out, _ = self.run_check(rec, message("printf pending-later", "printf pending"))
        self.assertEqual(code, 1)
        self.assertIn("printf pending", out[0])

    def test_link_that_only_prefixes_a_recorded_one_is_held(self):
        rec = record(step(1, "https://example.com/ready-later", "fetched", " 200"))
        code, out, _ = self.run_check(rec, "See https://example.com/ready-later and https://example.com/ready\n")
        self.assertEqual(code, 1)
        self.assertIn("https://example.com/ready", out[-1])

    def test_markdown_link_with_parentheses_matches_whole(self):
        url = "https://example.com/ready(v2)"
        rec = record(step(1, url, "fetched", " 200"))
        code, out, _ = self.run_check(rec, f"See [x]({url}) now\n")
        self.assertEqual((code, out), (0, ["steps complete: 1 steps, 0 left to him"]))

    def test_only_he_can_without_a_separator_is_held(self):
        rec = record(step(1, CMD, only="nothing needed from him at all"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1", out[0])

    def test_only_he_can_with_nothing_after_the_separator_is_held(self):
        rec = record(step(1, CMD, only="open the page —"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1", out[0])

    def test_empty_asked_is_held(self):
        rec = record(RAN, step(2, "", "in a fresh shell", " ok"))
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 2", out[0])

    def test_duplicate_step_number_is_held(self):
        code, out, _ = self.run_check(record(RAN, RAN), message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1: duplicate", out)

    def test_undecodable_message_exits_two_without_traceback(self):
        msg = self.dir / "bad.txt"
        msg.write_bytes(b"\xff\n")
        proc = subprocess.run([sys.executable, "-B", str(SCRIPT), str(self.dir / "1.md"), "--text-file", str(msg)],
                              capture_output=True, text=True)
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(len(proc.stderr.strip().splitlines()), 1)
        self.assertIn("bad.txt", proc.stderr)

    def test_undecodable_record_exits_two_without_traceback(self):
        rec = self.dir / "bad.md"
        rec.write_bytes(b"\xff\n")
        msg = self.dir / "m.txt"
        msg.write_text(message(CMD))
        proc = subprocess.run([sys.executable, "-B", str(SCRIPT), str(rec), "--text-file", str(msg)],
                              capture_output=True, text=True)
        self.assertEqual(proc.returncode, 2)
        self.assertEqual(len(proc.stderr.strip().splitlines()), 1)
        self.assertIn("bad.md", proc.stderr)


    def test_observed_text_only_on_the_lines_below_is_held(self):
        rec = record("### Step 1\nAsked: " + CMD + "\nRan: in a fresh shell\nObserved:\n  exit 0\n  12 passed\n")
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1", out[0])

    def test_observed_with_text_on_its_line_and_more_below_passes(self):
        rec = record("### Step 1\nAsked: " + CMD + "\nRan: in a fresh shell\nObserved: exit 0\n  12 passed\n  more\n")
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual((code, out), (0, ["steps complete: 1 steps, 0 left to him"]))

    def test_empty_observed_then_an_indented_heading_and_notes_is_held(self):
        rec = record("### Step 1\nAsked: " + CMD + "\nRan: in a fresh shell\nObserved:\n  ## Unrelated\n  notes\n")
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1", out[0])

    def test_empty_observed_then_text_and_a_dashed_underline_is_held(self):
        rec = record("### Step 1\nAsked: " + CMD + "\nRan: in a fresh shell\nObserved:\nUnrelated\n---------\nnotes\n")
        code, out, _ = self.run_check(rec, message(CMD))
        self.assertEqual(code, 1)
        self.assertIn("step 1", out[0])

    def test_every_line_in_a_longer_fence_is_a_command_including_inner_markers(self):
        msg = f"````\n{CMD}\n```\nrm -rf build\n```\n````\n"
        code, out, _ = self.run_check(record(RAN), msg)
        self.assertEqual(code, 1)
        self.assertEqual(out, ["not in any step: ```", "not in any step: rm -rf build"])

    def test_other_fence_marker_line_inside_a_fence_is_a_command(self):
        code, out, _ = self.run_check(record(RAN), f"{FENCE}\n{CMD}\n~~~ note\n{FENCE}\n")
        self.assertEqual((code, out), (1, ["not in any step: ~~~ note"]))

    def test_commands_joined_across_two_recorded_lines_are_held(self):
        rec = record(step(1, "echo first\necho second", "in a fresh shell", " ok"))
        code, out, _ = self.run_check(rec, message("echo first echo second"))
        self.assertEqual((code, out), (1, ["not in any step: echo first echo second"]))

    def test_link_in_angle_brackets_with_a_trailing_dot_is_held(self):
        rec = record(step(1, "https://example.com/ready", "fetched", " 200"))
        code, out, _ = self.run_check(rec, "See <https://example.com/ready.> now\n")
        self.assertEqual(code, 1)
        self.assertIn("https://example.com/ready.", out[-1])

    def test_link_ending_a_sentence_is_held(self):
        rec = record(step(1, "https://example.com/ready", "fetched", " 200"))
        code, out, _ = self.run_check(rec, "The page is at https://example.com/ready.\n")
        self.assertEqual(code, 1)
        self.assertIn("https://example.com/ready.", out[-1])


if __name__ == "__main__":
    unittest.main()

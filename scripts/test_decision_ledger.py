#!/usr/bin/env python3
import contextlib
import importlib.util
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent / "decision_ledger.py"
spec = importlib.util.spec_from_file_location("decision_ledger", SCRIPT)
dl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dl)

GATES = """gates:
    version: 1
    records:
        - id: gate:sample:scope
          stage: scope
          attempts:
            - id: gate-attempt:sample-scope-1
              briefing:
                id: briefing:sample:scope:attempt-1:revision-1
                room-ref: '@review/scope/briefing-1'
              resolution:
                type: Resolution
                id: resolution:spacedock:sample:scope:1
                by: person:captain
                at: "2026-10-01T01:00:00Z"
                decision: approve
                reason: 'Q10 A, his answer, wrapped
                    onto a second line. Recommendation: followed'
              application:
                target-stage: build
                state: consumed
        - id: gate:sample:verify
          stage: verify
          attempts:
            - id: gate-attempt:sample-verify-1
              briefing:
                room-ref: '@review/verify/briefing-1'
              withdrawal:
                by: agent:first-officer
                at: "2026-10-02T01:00:00Z"
                reason: superseded
            - id: gate-attempt:sample-verify-2
              briefing:
                room-ref: '@review/verify/briefing-2'
              resolution:
                type: Resolution
                by: person:captain
                at: "2026-10-03T01:00:00Z"
                decision: revise
                reason: 'Override: recommended option A; Captain chose option B; area: db'
        - id: gate:sample:review
          stage: review
          attempts:
            - id: gate-attempt:sample-review-1
              briefing:
                room-ref: '@review/review/briefing-1'
              resolution:
                type: Resolution
                by: agent:first-officer
                at: "2026-10-05T01:00:00Z"
                decision: approve
                reason: repair passed under the delivery grant. Recommendation: followed
                conn:
                    quote: 照這樣修
                    source: 'Captain chat 2026-10-04'
"""
CARD = "---\ntitle: A sample task\nstatus: done\n" + GATES + "started: 2026-10-01T00:00:00Z\n---\n\n## Scope\n\nAn outcome.\n"
ADR = "# 0007. A rule\n\n## Decision\n\n**Words:** 「one record per ruling」 — Captain, 2026-10-01\n\n**Recommended:** none\n"
OVERRIDE = "Override: recommended option A; Captain chose option B; area: model policy"


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


class LedgerTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.state = self.root / "docs" / "dev" / ".spacedock-state"
        write(self.state / "README.md", "---\nentity-type: task\n---\n")
        write(self.state / "_archive" / "sample.md", CARD)
        write(self.state / "_archive" / "sample" / "review" / "scope" / "briefing-1" / "index.json",
              json.dumps({"question": "Approve the scope?"}))
        self.rows = dl.ledger(self.state)

    def test_every_resolution_and_withdrawal_is_a_row(self):
        self.assertEqual([(r["stage"], r["kind"]) for r in self.rows], [
            ("scope", "resolution"), ("verify", "withdrawal"), ("verify", "resolution"), ("review", "resolution")])
        self.assertTrue(all(r["archived"] and r["task"] == "sample" for r in self.rows))

    def test_wrapped_single_quoted_reason_is_folded(self):
        self.assertEqual(self.rows[0]["reason"], "Q10 A, his answer, wrapped onto a second line. Recommendation: followed")
        self.assertTrue(self.rows[0]["followed"])

    def test_question_comes_from_the_briefing_room_and_is_none_without_one(self):
        self.assertEqual(self.rows[0]["question"], "Approve the scope?")
        self.assertIsNone(self.rows[2]["question"])

    def test_override_is_parsed(self):
        self.assertEqual(self.rows[2]["override"], {"rec": "option A", "chose": "option B", "area": "db"})
        self.assertIsNone(self.rows[0]["override"])

    def test_delegated_decision_keeps_its_grant(self):
        self.assertEqual((self.rows[3]["by"], self.rows[3]["conn_quote"]), ("agent:first-officer", "照這樣修"))
        self.assertEqual(self.rows[3]["conn_source"], "Captain chat 2026-10-04")

    def test_folder_cards_active_and_archived_are_read_and_underscore_folders_are_not(self):
        write(self.state / "folded" / "index.md", CARD)
        write(self.state / "_triage" / "index.md", CARD)
        write(self.state / "_archive" / "old" / "index.md", CARD)
        tasks = {(r["task"], r["archived"]) for r in dl.ledger(self.state)}
        self.assertEqual(tasks, {("sample", True), ("folded", False), ("old", True)})

    def test_cli_prints_one_json_line_per_row(self):
        run = subprocess.run([sys.executable, "-B", str(SCRIPT), str(self.state)], capture_output=True, text=True)
        self.assertEqual(run.returncode, 0)
        self.assertEqual(len(run.stdout.splitlines()), 4)
        self.assertEqual(json.loads(run.stdout.splitlines()[0])["stage"], "scope")

    def test_missing_directory_is_a_usage_error(self):
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(dl.main([str(self.state / "nope")]), 2)


class GapsTest(LedgerTest):
    def gaps(self, card=CARD, adr=None):
        write(self.state / "_archive" / "sample.md", card)
        write(self.root / "docs" / "adr" / "0007-a-rule.md", adr or ADR)
        return dl.gaps(self.state, "sample", self.root / "docs" / "adr")

    def test_a_captain_reason_without_a_declaration_is_a_gap(self):
        found = self.gaps()
        self.assertEqual([g for g in found if "neither Override" in g], [])
        card = CARD.replace("onto a second line. Recommendation: followed'", "onto a second line'")
        found = self.gaps(card)
        self.assertEqual(len([g for g in found if "neither Override" in g]), 1)
        self.assertIn("scope gate-attempt:sample-scope-1", found[0])

    def test_a_ruling_with_no_adr_and_no_mark_is_a_gap_and_either_clears_it(self):
        self.assertEqual(len([g for g in self.gaps() if "no Ruling: mark" in g]), 3)
        marked = CARD + "\nRuling: Q10 | ADR: none — it governs only this task\n"
        self.assertEqual(len([g for g in self.gaps(marked) if "no Ruling: mark" in g]), 2)
        marked += "Ruling: gate-attempt:sample-verify-2 | ADR: T5\n"
        self.assertEqual(len([g for g in self.gaps(marked) if "no Ruling: mark" in g]), 1)
        cited = CARD.replace("area: db", "area: db; settled in ADR 7")
        self.assertEqual(len([g for g in self.gaps(cited) if "no Ruling: mark" in g]), 2)

    def test_a_mark_for_another_question_does_not_clear_it(self):
        other = CARD + "\nRuling: Q100 | ADR: T5\n"
        self.assertEqual(len([g for g in self.gaps(other) if "no Ruling: mark" in g]), 3)

    def test_precedent_must_quote_the_words_line(self):
        good = CARD + "\nPrecedent: ADR 7 — 「one record per ruling」\n"
        self.assertEqual([g for g in self.gaps(good) if "Precedent" in g], [])
        spaced = CARD + "\nPrecedent: ADR 7 — 「one record  per ruling」\n"
        self.assertEqual([g for g in self.gaps(spaced) if "Precedent" in g], [])
        wrong = CARD + "\nPrecedent: ADR 7 — 「something else」\n"
        self.assertEqual([g for g in self.gaps(wrong) if "Precedent" in g], ["Precedent: ADR 7 quote is not its Words line"])
        bare = CARD + "\nPrecedent: ADR 7\n"
        self.assertIn("does not follow", [g for g in self.gaps(bare) if "Precedent" in g][0])

    def test_precedent_marked_no_words_line_needs_an_adr_with_none(self):
        card = CARD + "\nPrecedent: ADR 7 (no Words line) — 「the sentence」\n"
        self.assertEqual(self.gaps(card).count("Precedent: ADR 7 has a Words line but is quoted as having none"), 1)
        old = ADR.replace("**Words:** 「one record per ruling」 — Captain, 2026-10-01\n", "")
        self.assertEqual([g for g in self.gaps(card, old) if "Precedent" in g], [])

    def test_the_form_quoted_in_backticks_is_prose_not_a_precedent(self):
        card = CARD + "\nApply it as `Precedent: ADR <n> — 「<Words line>」`.\n"
        self.assertEqual([g for g in self.gaps(card) if "Precedent" in g], [])

    def test_followed_with_a_choice_that_differs_from_the_recommendation_is_a_gap(self):
        write(self.state / "_archive" / "sample" / "review" / "scope" / "briefing-1" / "index.json",
              json.dumps({"question": "Which naming? Recommended option A (snake_case)."}))
        card = CARD.replace("Q10 A, his answer, wrapped\n                    onto a second line. Recommendation: followed",
                            "Q900: I choose option B (camelCase). Recommendation: followed")
        self.assertEqual(len([g for g in self.gaps(card) if "differs" in g]), 1)
        agree = card.replace("option B (camelCase)", "option A (snake_case)")
        self.assertEqual([g for g in self.gaps(agree) if "differs" in g], [])
        overridden = card.replace("Recommendation: followed", OVERRIDE)
        self.assertEqual([g for g in self.gaps(overridden) if "differs" in g or "neither" in g], [])

    def test_a_ruling_the_first_officer_recorded_on_his_quote_is_checked_too(self):
        card = CARD.replace("reason: repair passed under the delivery grant. Recommendation: followed", "reason: applied his answer")
        found = self.gaps(card)
        self.assertTrue(any(g.startswith("review gate-attempt:sample-review-1: reason carries neither") for g in found), found)

    def test_a_precedent_naming_a_missing_adr_is_a_gap(self):
        card = CARD + "\nPrecedent: ADR 9999 — 「any words」\n"
        found = [g for g in self.gaps(card) if "Precedent" in g]
        self.assertEqual(len(found), 1)
        self.assertIn("ADR 9999 is not in", found[0])

    def test_a_ruling_outside_a_gate_is_not_seen_and_the_last_line_says_so(self):
        card = CARD.replace("onto a second line. Recommendation: followed", "onto a second line. Recommendation: followed; ADR 3") .replace(
            "reason: 'Override: recommended option A; Captain chose option B; area: db'", "reason: 'Override: recommended option A; Captain chose option B; area: db; ADR 4'").replace(
            "reason: repair passed under the delivery grant. Recommendation: followed", "reason: repair passed. Recommendation: followed; ADR 5")
        card += "\n## Feedback\n\nHe said 「from now on every export is signed」 in chat.\n"
        write(self.state / "_archive" / "sample.md", card)
        out = subprocess.run([sys.executable, "-B", str(SCRIPT), str(self.state), "--gaps", "sample"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout)
        self.assertEqual(out.stdout.splitlines(), [dl.COVERAGE])

    def test_cli_exit_codes(self):
        write(self.state / "_archive" / "sample.md", CARD)
        run = lambda *a: subprocess.run([sys.executable, "-B", str(SCRIPT), str(self.state), *a], capture_output=True, text=True)
        out = run("--gaps", "sample")
        self.assertEqual(out.returncode, 1)
        self.assertTrue(out.stdout.startswith("sample  scope gate-attempt:sample-scope-1: ruling has no ADR"))
        self.assertEqual(run("--gaps", "nope").returncode, 2)


class ReasonTest(unittest.TestCase):
    QUESTION = "Approve the review? Recommended option A."

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.path = self.root / "reason.txt"
        self.task = self.root / "sample.md"
        write(self.task, CARD.replace("              resolution:\n                type: Resolution\n                by: agent:first-officer",
                                      "              pending:\n                type: Resolution\n                by: agent:first-officer"))
        self.room = self.root / "sample" / "review" / "review" / "briefing-1" / "index.json"
        write(self.room, json.dumps({"question": self.QUESTION}))

    def check(self, reason, bound=True, task=None):
        suffix = f"; answering 「{self.QUESTION}」" if bound and reason.strip() else ""
        self.path.write_text(reason + suffix, encoding="utf-8")
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = dl.main(["--reason", str(self.path), "--task", str(task or self.task)])
        return code, out.getvalue(), err.getvalue()

    def test_a_reason_with_neither_line_holds_and_names_both(self):
        code, out, _ = self.check("Captain 「准」 (chat, 2026-11-02)")
        self.assertEqual(code, 1)
        self.assertIn("missing declaration", out)
        self.assertIn("Override:", out)
        self.assertIn("Recommendation: followed", out)
        self.assertEqual(out.count("next:"), 1)

    def test_each_form_passes(self):
        self.assertEqual(self.check("Captain 「准」\n" + OVERRIDE)[:2], (0, "reason: override (area: model policy)\n"))
        self.assertEqual(self.check("Captain 「准」 chose option A\nRecommendation: followed")[:2], (0, "reason: followed\n"))

    def test_the_reason_must_quote_the_question_open_on_the_task(self):
        code, out, _ = self.check("Recommendation: followed", bound=False)
        self.assertEqual(code, 1)
        self.assertIn("reason: does not quote the bound question\nnext:", out)
        self.assertIn("review/review/briefing-1/index.json", out)
        self.path.write_text("Recommendation: followed; answering 「Approve the review?」")
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(dl.main(["--reason", str(self.path), "--task", str(self.task)]), 1)
        spaced = "Recommendation: followed; answering 「Approve  the review?\n Recommended option A.」"
        self.path.write_text(spaced)
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(dl.main(["--reason", str(self.path), "--task", str(self.task)]), 0)

    def test_followed_with_a_different_choice_than_the_recommendation_holds(self):
        code, out, _ = self.check("I choose option B. Recommendation: followed")
        self.assertEqual(code, 1)
        self.assertIn("differs from the recommendation", out)
        self.assertEqual(self.check("I choose option B.\n" + OVERRIDE)[0], 0)
        self.assertEqual(self.check("Q3 A. Recommendation: followed")[0], 0)

    def test_a_task_with_no_or_two_open_attempts_or_an_unreadable_room_is_exit_two(self):
        original = self.task.read_text()
        for text in (CARD, original.replace("              withdrawal:", "              pending:")):
            self.task.write_text(text)
            code, _, err = self.check("Recommendation: followed")
            self.assertEqual(code, 2)
            self.assertIn(str(self.task), err)
        self.task.write_text(original)
        for content in (None, "{", "{}", "[]", '{"question": 1}'):
            if content is None:
                self.room.unlink()
            else:
                write(self.room, content)
            code, _, err = self.check("Recommendation: followed")
            self.assertEqual(code, 2)
            self.assertIn(str(self.room), err)

    def test_a_folder_card_is_found_by_its_folder_or_its_index(self):
        folder = self.root / "folded"
        write(folder / "index.md", self.task.read_text())
        write(folder / "review" / "review" / "briefing-1" / "index.json", json.dumps({"question": self.QUESTION}))
        self.assertEqual(self.check("Recommendation: followed", task=folder)[0], 0)
        self.assertEqual(self.check("Recommendation: followed", task=folder / "index.md")[0], 0)

    def test_both_declarations_and_placeholders_hold(self):
        code, out, _ = self.check(OVERRIDE + "\nRecommendation: followed")
        self.assertEqual((code, "both declarations" in out), (1, True))
        for value in ("<option>", ".", "...", "…"):
            with self.subTest(value=value):
                self.assertEqual(self.check(OVERRIDE.replace("option A", value))[0], 1)

    def test_malformed_lines_hold(self):
        for reason in ("Recommendation followed", "Override: recommended A; Captain chose B"):
            with self.subTest(reason=reason):
                self.assertEqual(self.check(reason)[0], 1)

    def test_empty_and_unreadable_input_is_exit_two(self):
        for value in ("", " \n\t"):
            self.assertEqual(self.check(value)[0], 2)
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(dl.main(["--reason", str(self.root / "missing"), "--task", str(self.task)]), 2)
            self.path.write_bytes(b"\xff")
            self.assertEqual(dl.main(["--reason", str(self.path), "--task", str(self.task)]), 2)


if __name__ == "__main__":
    unittest.main()

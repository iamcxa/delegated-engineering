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
    def gaps(self, card=CARD, adr=None, question=None):
        write(self.state / "_archive" / "sample.md", card)
        write(self.root / "docs" / "adr" / "0007-a-rule.md", adr or ADR)
        if question is not None:
            write(self.state / "_archive" / "sample" / "review" / "scope" / "briefing-1" / "index.json",
                  json.dumps({"question": question}))
        return dl.gaps(self.state, "sample", self.root / "docs" / "adr")

    def only(self, needle, *args, **kw):
        return [g for g in self.gaps(*args, **kw)[0] if needle in g]

    def test_a_captain_reason_without_a_usable_declaration_is_a_gap(self):
        self.assertEqual(self.only("declaration"), [])
        card = CARD.replace("onto a second line. Recommendation: followed'", "onto a second line'")
        found = self.only("declaration", card)
        self.assertEqual(len(found), 1)
        self.assertIn("scope gate-attempt:sample-scope-1", found[0])

    def test_a_declaration_quoted_as_evidence_does_not_count_and_two_hold(self):
        quoted = CARD.replace("onto a second line. Recommendation: followed'", "onto a second line 「Recommendation: followed」'")
        self.assertEqual(len(self.only("declaration", quoted)), 1)
        ticked = CARD.replace("onto a second line. Recommendation: followed'", "onto a second line `Recommendation: followed`'")
        self.assertEqual(len(self.only("declaration", ticked)), 1)
        two = CARD.replace("Recommendation: followed'", "Recommendation: followed. Recommendation: followed'")
        self.assertIn("more than one", self.only("declaration", two)[0])
        both = CARD.replace("Recommendation: followed'", OVERRIDE + ". Recommendation: followed'")
        self.assertIn("both declarations", self.only("declaration", both)[0])

    def test_an_override_with_an_empty_or_placeholder_field_is_a_gap(self):
        for bad in ("Override: recommended <option>; Captain chose option B; area: db",
                    "Override: recommended option A; Captain chose <option>; area: db",
                    "Override: recommended option A; Captain chose option B; area: <area>"):
            with self.subTest(bad=bad):
                card = CARD.replace("Override: recommended option A; Captain chose option B; area: db", bad)
                self.assertIn("placeholder", self.only("declaration", card)[0])

    def test_a_ruling_with_no_adr_this_task_added_and_no_mark_is_a_gap(self):
        self.assertEqual(len(self.only("no Ruling: mark")), 3)
        marked = CARD + "\nRuling: Q10 | ADR: none — it governs only this task\n"
        self.assertEqual(len(self.only("no Ruling: mark", marked)), 2)
        marked += "Ruling: gate-attempt:sample-verify-2 | ADR: T5\n"
        self.assertEqual(len(self.only("no Ruling: mark", marked)), 1)
        other = CARD + "\nRuling: Q100 | ADR: T5\n"
        self.assertEqual(len(self.only("no Ruling: mark", other)), 3)

    def test_only_an_adr_this_task_added_counts_not_a_mention_of_an_old_one(self):
        cited = CARD.replace("area: db'", "area: db; ADR 7'")
        self.assertEqual(len(self.only("no Ruling: mark", cited)), 3)
        guarded = cited + "\n## Number guards\n\nADR: 0007\n"
        self.assertEqual(len(self.only("no Ruling: mark", guarded)), 2)
        reported = cited + "\n## Stage Report: build\n\n- DONE: ADR: 0007\n"
        self.assertEqual(len(self.only("no Ruling: mark", reported)), 2)
        missing_file = cited + "\n## Number guards\n\nADR: 0008\n"
        self.assertEqual(len(self.only("no Ruling: mark", missing_file)), 3)

    def test_precedent_must_quote_the_words_line(self):
        good = CARD + "\nPrecedent: ADR 7 — 「one record per ruling」\n"
        self.assertEqual(self.only("Precedent", good), [])
        spaced = CARD + "\nPrecedent: ADR 7 — 「one record  per ruling」\n"
        self.assertEqual(self.only("Precedent", spaced), [])
        wrong = CARD + "\nPrecedent: ADR 7 — 「something else」\n"
        self.assertEqual(self.only("Precedent", wrong), ["Precedent: ADR 7 quote is not its Words line"])
        self.assertIn("does not follow", self.only("Precedent", CARD + "\nPrecedent: ADR 7\n")[0])

    def test_a_precedent_in_the_gate_summary_is_read_too(self):
        write(self.state / "_archive" / "sample" / "review" / "scope" / "briefing-1" / "index.json", json.dumps({
            "question": "Approve?", "artifacts": [{"summary": "Precedent: ADR 7 — 「something else」"}]}))
        self.assertEqual(self.only("Precedent"), ["Precedent: ADR 7 quote is not its Words line"])
        write(self.state / "_archive" / "sample" / "review" / "scope" / "briefing-1" / "index.json", json.dumps({
            "question": "Approve?", "summary": "Precedent: ADR 9999 — 「x」"}))
        self.assertIn("ADR 9999 is not in", self.only("Precedent")[0])

    def test_precedent_marked_no_words_line_needs_an_adr_with_none(self):
        card = CARD + "\nPrecedent: ADR 7 (no Words line) — 「the sentence」\n"
        self.assertEqual(self.only("Precedent", card), ["Precedent: ADR 7 has a Words line but is quoted as having none"])
        old = ADR.replace("**Words:** 「one record per ruling」 — Captain, 2026-10-01\n", "")
        self.assertEqual(self.only("Precedent", card, old), [])

    def test_the_form_quoted_in_backticks_is_prose_not_a_precedent(self):
        self.assertEqual(self.only("Precedent", CARD + "\nApply it as `Precedent: ADR <n> — 「<Words line>」`.\n"), [])

    def test_a_precedent_naming_a_missing_adr_is_a_gap(self):
        found = self.only("Precedent", CARD + "\nPrecedent: ADR 9999 — 「any words」\n")
        self.assertEqual(len(found), 1)
        self.assertIn("ADR 9999 is not in", found[0])

    def test_followed_with_a_choice_that_differs_from_the_recommendation_is_a_gap(self):
        card = CARD.replace("Q10 A, his answer, wrapped\n                    onto a second line. Recommendation: followed",
                            "Q900 B. Recommendation: followed")
        q = "Which naming? Recommended option A (snake_case)."
        self.assertEqual(len(self.only("differs", card, question=q)), 1)
        self.assertEqual(self.only("differs", card.replace("Q900 B.", "Q900 A."), question=q), [])
        self.assertEqual(self.only("differs", card.replace("Recommendation: followed", OVERRIDE), question=q), [])

    def test_a_chinese_recommendation_is_read_and_the_quoted_question_is_never_the_choice(self):
        card = CARD.replace("Q10 A, his answer, wrapped\n                    onto a second line. Recommendation: followed",
                            "Q900 B. Recommendation: followed")
        self.assertEqual(len(self.only("differs", card, question="用哪個命名？建議選項 A（snake_case）。")), 1)
        quoted = CARD.replace("Q10 A, his answer, wrapped\n                    onto a second line. Recommendation: followed",
                              "Captain 「I choose option B」. Recommendation: followed")
        gaps, notes = self.gaps(quoted, question="Which? Recommended option A.")
        self.assertEqual([g for g in gaps if "differs" in g], [])
        self.assertIn("scope gate-attempt:sample-scope-1: not compared", notes)

    def test_the_delegated_quote_is_the_choice_only_when_it_is_a_letter(self):
        card = CARD.replace("Q10 A, his answer, wrapped\n                    onto a second line. Recommendation: followed",
                            "applied his answer. Recommendation: followed")
        gaps, notes = self.gaps(card, question="Which? Recommended option A.")
        self.assertEqual([g for g in gaps if "differs" in g], [])
        delegated = CARD.replace("                    quote: 照這樣修", "                    quote: B")
        found = self.only("differs", delegated.replace("by: agent:first-officer", "by: agent:first-officer"),
                          question="x")
        self.assertEqual(found, [])
        review_q = self.state / "_archive" / "sample" / "review" / "review" / "briefing-1" / "index.json"
        write(review_q, json.dumps({"question": "Merge? Recommended option A."}))
        self.assertEqual(len(self.only("differs", delegated)), 1)

    def test_a_ruling_the_first_officer_recorded_on_his_quote_is_checked_too(self):
        card = CARD.replace("reason: repair passed under the delivery grant. Recommendation: followed", "reason: applied his answer")
        self.assertTrue(any(g.startswith("review gate-attempt:sample-review-1: reason has no usable") for g in self.gaps(card)[0]))

    def test_a_ruling_outside_a_gate_is_not_seen_and_the_last_line_says_so(self):
        card = CARD.replace("onto a second line. Recommendation: followed", "onto a second line. Recommendation: followed; ADR 7") \
            .replace("area: db'", "area: db; ADR 7'") \
            .replace("repair passed under the delivery grant. Recommendation: followed", "repair passed. Recommendation: followed; ADR 7")
        card += "\n## Number guards\n\nADR: 0007\n\n## Feedback\n\nHe said 「from now on every export is signed」 in chat.\n"
        write(self.state / "_archive" / "sample.md", card)
        write(self.root / "docs" / "adr" / "0007-a-rule.md", ADR)
        out = subprocess.run([sys.executable, "-B", str(SCRIPT), str(self.state), "--gaps", "sample"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout)
        self.assertEqual(out.stdout.splitlines()[-1], dl.COVERAGE)
        self.assertTrue(all(l.endswith("not compared") for l in out.stdout.splitlines()[:-1]), out.stdout)

    def test_the_adr_folder_comes_from_the_workflow_page(self):
        self.assertEqual(dl.adr_folder(self.state), self.root.resolve() / "docs" / "adr")
        write(self.state.parent / "README.md", "---\nadr-path: records/adr\n---\n")
        self.assertEqual(dl.adr_folder(self.state), self.root.resolve() / "records" / "adr")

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
        self.assertEqual(self.check("Q3 A\nRecommendation: followed")[:2], (0, "reason: followed\n"))
        self.assertEqual(self.check("Captain 「准」\nRecommendation: followed")[:2], (0, "reason: followed (not compared)\n"))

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
        code, out, _ = self.check("Q3 B. Recommendation: followed")
        self.assertEqual(code, 1)
        self.assertIn("differs from the recommendation", out)
        self.assertEqual(self.check("I choose option B. Recommendation: followed")[:2], (0, "reason: followed (not compared)\n"))
        self.assertEqual(self.check("Q3 B\n" + OVERRIDE)[0], 0)
        self.assertEqual(self.check("Q3 A. Recommendation: followed")[0], 0)

    def test_a_declaration_inside_quoted_evidence_does_not_count_and_two_hold(self):
        for reason in ("He wrote 「Recommendation: followed」 here", "see `Recommendation: followed`", "> Recommendation: followed",
                       "Recommendation: followed\nRecommendation: followed"):
            with self.subTest(reason=reason):
                code, out, _ = self.check(reason)
                self.assertEqual(code, 1)
                self.assertIn("declaration", out)

    def test_the_delegated_quote_is_compared_only_when_it_is_a_letter(self):
        self.path.write_text(f"Recommendation: followed; answering 「{self.QUESTION}」")
        run = lambda quote: (dl.main(["--reason", str(self.path), "--task", str(self.task), "--conn-quote", quote]))
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(run("B"), 1)
            self.assertEqual(run("A"), 0)
            self.assertEqual(run("照這樣修"), 0)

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

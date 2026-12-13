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
                reason: "Q10 A, his answer.\\nRecommendation: followed"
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
                reason: "repair passed.\\nRecommendation: followed"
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

    def test_a_double_quoted_reason_keeps_its_lines(self):
        self.assertEqual(self.rows[0]["reason"], "Q10 A, his answer.\nRecommendation: followed")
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
    SCOPE_REASON = 'reason: "Q10 A, his answer.\\nRecommendation: followed"'
    REVIEW_REASON = 'reason: "repair passed.\\nRecommendation: followed"'

    def gaps(self, card=CARD, adr=None):
        write(self.state / "_archive" / "sample.md", card)
        write(self.root / "docs" / "adr" / "0007-a-rule.md", adr or ADR)
        return dl.gaps(self.state, "sample", self.root / "docs" / "adr", self.root)

    def only(self, needle, *args):
        return [g for g in self.gaps(*args) if needle in g]

    def test_a_captain_reason_without_a_usable_declaration_is_a_gap(self):
        self.assertEqual(self.only("declaration"), [])
        card = CARD.replace(self.SCOPE_REASON, 'reason: "Q10 A, his answer."')
        found = self.only("declaration", card)
        self.assertEqual(len(found), 1)
        self.assertIn("scope gate-attempt:sample-scope-1", found[0])

    def test_only_a_declaration_line_counts_not_a_mention_in_a_sentence_or_a_quote(self):
        for text in ("He said Recommendation: followed here.", "Q10 A 「Recommendation: followed」", "`Recommendation: followed`",
                     "> Recommendation: followed", "Recommendation: followed, he said", "see Override: recommended option A; Captain chose option B; area: db"):
            with self.subTest(text=text):
                card = CARD.replace(self.SCOPE_REASON, f'reason: "{text}"')
                self.assertEqual(len(self.only("scope gate-attempt:sample-scope-1: reason has no usable", card)), 1)

    def test_a_declaration_inside_a_fence_or_a_multi_line_quote_does_not_count(self):
        for text in ("Q10 A\\n```\\nRecommendation: followed\\n```", "Q10 A\\n「he wrote\\nRecommendation: followed\\nthere」"):
            with self.subTest(text=text):
                card = CARD.replace(self.SCOPE_REASON, f'reason: "{text}"')
                self.assertEqual(len(self.only("scope gate-attempt:sample-scope-1: reason has no usable", card)), 1)

    def test_a_declaration_inside_a_nested_or_unclosed_quote_does_not_count(self):
        for text in ("「He said 「yes」\\nRecommendation: followed\\n」", "Q10 A\\n「a 「b 「c」 d」\\nRecommendation: followed\\n」",
                     "Q10 A\\n「never closed\\nRecommendation: followed"):
            with self.subTest(text=text):
                card = CARD.replace(self.SCOPE_REASON, f'reason: "{text}"')
                self.assertEqual(len(self.only("scope gate-attempt:sample-scope-1: reason has no usable", card)), 1)
        stray = CARD.replace(self.SCOPE_REASON, 'reason: "Q10 A」\\nRecommendation: followed"')
        self.assertEqual(self.only("declaration", stray), [])

    def test_a_nested_quote_in_a_reason_file_holds_for_the_reason_check(self):
        rt = ReasonTest("test_each_form_passes")
        rt.setUp()
        try:
            code, out, _ = rt.check("「He said 「yes」\nRecommendation: followed\n」")
            self.assertEqual((code, "missing declaration" in out), (1, True))
        finally:
            rt.doCleanups()

    def test_the_bound_question_is_removed_with_the_space_inside_its_brackets(self):
        write(self.state / "_archive" / "sample" / "review" / "scope" / "briefing-1" / "index.json", json.dumps({"question": "Approve?"}))
        card = CARD.replace(self.SCOPE_REASON, 'reason: "Q10 A\\nRecommendation: followed\\nanswering 「 Approve? 」"')
        self.assertEqual(self.only("declaration", card), [])

    def test_two_declarations_or_both_kinds_hold(self):
        two = CARD.replace(self.SCOPE_REASON, 'reason: "Recommendation: followed\\nRecommendation: followed"')
        self.assertIn("more than one", self.only("declaration", two)[0])
        both = CARD.replace(self.SCOPE_REASON, f'reason: "Recommendation: followed\\n{OVERRIDE}"')
        self.assertIn("both declarations", self.only("declaration", both)[0])

    def test_the_declaration_may_follow_the_quoted_bound_question_on_its_line(self):
        write(self.state / "_archive" / "sample" / "review" / "scope" / "briefing-1" / "index.json", json.dumps({"question": "Approve?"}))
        card = CARD.replace(self.SCOPE_REASON, 'reason: "Q10 A\\nRecommendation: followed; answering 「Approve?」"')
        self.assertEqual(self.only("declaration", card), [])
        inside = CARD.replace(self.SCOPE_REASON, 'reason: "Q10 A\\nanswering 「Approve?\\nRecommendation: followed」"')
        self.assertEqual(len(self.only("declaration", inside)), 1)

    def test_an_override_with_an_empty_or_placeholder_field_is_a_gap(self):
        for bad in ("Override: recommended <option>; Captain chose option B; area: db",
                    "Override: recommended option A; Captain chose <option>; area: db",
                    "Override: recommended option A; Captain chose option B; area: <area>",
                    "Override: recommended option A; Captain chose option B"):
            with self.subTest(bad=bad):
                card = CARD.replace("Override: recommended option A; Captain chose option B; area: db", bad)
                self.assertIn("Override fields", self.only("declaration", card)[0])

    def test_a_ruling_is_cleared_only_by_a_mark_naming_it_with_an_existing_adr(self):
        self.assertEqual(len(self.only("no Ruling: mark")), 3)
        for mark, left in (("Ruling: Q10 | ADR: none — it governs only this task", 2),
                           ("Ruling: Q10 | ADR: 7", 3),
                           ("Ruling: Q100 | ADR: none — x", 3),
                           ("Ruling: Q10 | ADR: none", 3),
                           ("Ruling: Q10 | ADR: docs/adr/0007-a-rule.md", 2),
                           ("Ruling: Q10 | ADR: docs/adr/0099-nope.md", 3),
                           ("Ruling: gate-attempt:sample-verify-2 | ADR: none — x", 2)):
            with self.subTest(mark=mark):
                self.assertEqual(len(self.only("no Ruling: mark", CARD + "\n" + mark + "\n")), left)

    def test_a_q_number_clears_only_at_the_start_of_the_reason(self):
        card = CARD.replace(self.SCOPE_REASON, 'reason: "Unlike Q9, A.\\nRecommendation: followed"')
        self.assertEqual(len(self.only("no Ruling: mark", card + "\nRuling: Q9 | ADR: none — x\n")), 3)
        lead = CARD.replace(self.SCOPE_REASON, 'reason: "Q9 A.\\nRecommendation: followed"')
        self.assertEqual(len(self.only("no Ruling: mark", lead + "\nRuling: Q9 | ADR: none — x\n")), 2)

    def test_a_ref_must_equal_the_gate_attempt_or_resolution_id_not_a_prefix(self):
        for ref, left in (("gate-attempt:sample-scope", 3), ("gate:sample:scope", 2), ("gate-attempt:sample-scope-1", 2),
                          ("resolution:spacedock:sample:scope:1", 2), ("resolution:spacedock:sample:scope", 3)):
            with self.subTest(ref=ref):
                card = CARD.replace("                by: person:captain\n                at: \"2026-10-01T01:00:00Z\"",
                                    "                id: resolution:spacedock:sample:scope:1\n                by: person:captain\n                at: \"2026-10-01T01:00:00Z\"")
                self.assertEqual(len(self.only("no Ruling: mark", card + f"\nRuling: {ref} | ADR: none — x\n")), left)

    def test_an_adr_path_must_be_a_numbered_record_inside_the_adr_folder(self):
        write(self.root / "docs" / "adr" / "README.md", "x")
        write(self.root / "docs" / "other" / "0007-a-rule.md", ADR)
        for value, left in (("docs/adr/0007-a-rule.md", 2), ("docs/adr/README.md", 3), ("docs/adr", 3),
                            ("docs/other/0007-a-rule.md", 3), ("docs/adr/../other/0007-a-rule.md", 3)):
            with self.subTest(value=value):
                self.assertEqual(len(self.only("no Ruling: mark", CARD + f"\nRuling: gate:sample:scope | ADR: {value}\n")), left)

    def test_a_number_clears_only_when_this_task_added_it(self):
        mark = "\nRuling: gate:sample:scope | ADR: 7\n"
        self.assertEqual(len(self.only("no Ruling: mark", CARD + mark)), 3)
        self.assertEqual(len(self.only("no Ruling: mark", CARD + mark + "\n## Number guards\n\nADR: 0007\n")), 2)
        self.assertEqual(len(self.only("no Ruling: mark", CARD + mark + "\n## Stage Report: build\n\n- DONE: ADR: 0007\n")), 2)
        self.assertEqual(len(self.only("no Ruling: mark", CARD + mark + "\n## Number guards\n\nADR: 0008\n")), 3)

    def test_a_mention_of_an_adr_in_the_reason_clears_nothing(self):
        card = CARD.replace(self.SCOPE_REASON, 'reason: "Q10 A, ADR 7.\\nRecommendation: followed"') + "\n## Number guards\n\nADR: 0007\n"
        self.assertEqual(len(self.only("no Ruling: mark", card)), 3)

    def test_precedent_must_quote_the_words_line(self):
        self.assertEqual(self.only("Precedent", CARD + "\nPrecedent: ADR 7 — 「one record per ruling」\n"), [])
        self.assertEqual(self.only("Precedent", CARD + "\nPrecedent: ADR 7 — 「one record  per ruling」\n"), [])
        self.assertEqual(self.only("Precedent", CARD + "\nPrecedent: ADR 7 — 「something else」\n"), ["Precedent: ADR 7 quote is not its Words line"])
        self.assertIn("does not follow", self.only("Precedent", CARD + "\nPrecedent: ADR 7\n")[0])

    def test_a_precedent_in_the_gate_summary_is_read_too(self):
        room = self.state / "_archive" / "sample" / "review" / "scope" / "briefing-1" / "index.json"
        write(room, json.dumps({"question": "Approve?", "artifacts": [{"summary": "Precedent: ADR 7 — 「something else」"}]}))
        self.assertEqual(self.only("Precedent"), ["Precedent: ADR 7 quote is not its Words line"])
        write(room, json.dumps({"question": "Approve?", "summary": "Precedent: ADR 9999 — 「x」"}))
        self.assertIn("ADR 9999 is not in", self.only("Precedent")[0])

    def test_precedent_marked_no_words_line_needs_an_adr_with_none(self):
        card = CARD + "\nPrecedent: ADR 7 (no Words line) — 「the sentence」\n"
        self.assertEqual(self.only("Precedent", card), ["Precedent: ADR 7 has a Words line but is quoted as having none"])
        self.assertEqual(self.only("Precedent", card, ADR.replace("**Words:** 「one record per ruling」 — Captain, 2026-10-01\n", "")), [])

    def test_the_form_quoted_in_backticks_is_prose_not_a_precedent(self):
        self.assertEqual(self.only("Precedent", CARD + "\nApply it as `Precedent: ADR <n> — 「<Words line>」`.\n"), [])

    def test_a_precedent_naming_a_missing_adr_is_a_gap(self):
        self.assertIn("ADR 9999 is not in", self.only("Precedent", CARD + "\nPrecedent: ADR 9999 — 「any words」\n")[0])

    def test_the_script_does_not_compare_his_choice_with_the_recommendation(self):
        write(self.state / "_archive" / "sample" / "review" / "scope" / "briefing-1" / "index.json",
              json.dumps({"question": "Which? Recommended option A."}))
        card = CARD.replace(self.SCOPE_REASON, 'reason: "Q10 B\\nRecommendation: followed"')
        self.assertEqual(self.only("differ", card), [])
        self.assertEqual(self.only("declaration", card), [])

    def test_a_ruling_the_first_officer_recorded_on_his_quote_is_checked_too(self):
        card = CARD.replace(self.REVIEW_REASON, 'reason: "applied his answer"')
        self.assertTrue(any(g.startswith("review gate-attempt:sample-review-1: reason has no usable") for g in self.gaps(card)))

    def test_a_ruling_outside_a_gate_is_not_seen_and_the_last_line_says_so(self):
        marks = "".join(f"Ruling: {r} | ADR: none — x\n" for r in ("gate-attempt:sample-scope-1", "gate-attempt:sample-verify-2", "gate-attempt:sample-review-1"))
        card = CARD + "\n" + marks + "\n## Feedback\n\nHe said 「from now on every export is signed」 in chat.\n"
        write(self.state / "_archive" / "sample.md", card)
        out = subprocess.run([sys.executable, "-B", str(SCRIPT), str(self.state), "--gaps", "sample"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stdout)
        self.assertEqual(out.stdout.splitlines(), [dl.COVERAGE])

    def test_the_adr_folder_comes_from_the_page_in_both_layouts(self):
        self.assertEqual(dl.adr_folder(self.state), self.root.resolve() / "docs" / "adr")
        write(self.state.parent / "README.md", "---\nadr-path: records/adr\n---\n")
        self.assertEqual(dl.adr_folder(self.state), self.root.resolve() / "records" / "adr")
        inline = self.root / "docs" / "plan"
        write(inline / "README.md", "---\nadr-path: elsewhere\n---\n")
        self.assertEqual(dl.adr_folder(inline), self.root.resolve() / "elsewhere")
        write(inline / "README.md", "---\nentity-type: task\n---\n")
        self.assertEqual(dl.adr_folder(inline), self.root.resolve() / "docs" / "adr")

    def test_cli_exit_codes(self):
        write(self.state / "_archive" / "sample.md", CARD)
        run = lambda *a: subprocess.run([sys.executable, "-B", str(SCRIPT), str(self.state), *a], capture_output=True, text=True)
        out = run("--gaps", "sample")
        self.assertEqual(out.returncode, 1)
        self.assertTrue(out.stdout.startswith("sample  scope gate-attempt:sample-scope-1: ruling has no Ruling: mark"))
        self.assertEqual(out.stdout.splitlines()[-1], dl.COVERAGE)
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

    def test_his_choice_is_not_compared_with_the_recommendation(self):
        self.assertEqual(self.check("Q3 B\nRecommendation: followed")[:2], (0, "reason: followed\n"))

    def test_a_mention_or_quote_is_not_a_declaration_and_two_hold(self):
        for reason in ("He wrote 「Recommendation: followed」 here", "see `Recommendation: followed`", "> Recommendation: followed",
                       "Recommendation: followed, he said", "I did Recommendation: followed",
                       "Recommendation: followed\nRecommendation: followed", OVERRIDE + "\nRecommendation: followed"):
            with self.subTest(reason=reason):
                code, out, _ = self.check(reason)
                self.assertEqual(code, 1)
                self.assertIn("declaration", out)

    def test_the_reason_must_quote_the_question_open_on_the_task(self):
        code, out, _ = self.check("Recommendation: followed", bound=False)
        self.assertEqual(code, 1)
        self.assertIn("reason: does not quote the bound question\nnext:", out)
        self.assertIn("review/review/briefing-1/index.json", out)
        self.path.write_text("Recommendation: followed\nanswering 「Approve the review?」")
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(dl.main(["--reason", str(self.path), "--task", str(self.task)]), 1)
        self.path.write_text("Recommendation: followed\nanswering 「Approve  the review?\n Recommended option A.」")
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(dl.main(["--reason", str(self.path), "--task", str(self.task)]), 0)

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

    def test_placeholders_and_missing_fields_hold(self):
        for value in ("<option>", ".", "...", "…"):
            with self.subTest(value=value):
                self.assertEqual(self.check(OVERRIDE.replace("option A", value))[0], 1)
        self.assertEqual(self.check("Override: recommended A; Captain chose B")[0], 1)

    def test_empty_and_unreadable_input_is_exit_two(self):
        for value in ("", " \n\t"):
            self.assertEqual(self.check(value)[0], 2)
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(dl.main(["--reason", str(self.root / "missing"), "--task", str(self.task)]), 2)
            self.path.write_bytes(b"\xff")
            self.assertEqual(dl.main(["--reason", str(self.path), "--task", str(self.task)]), 2)


if __name__ == "__main__":
    unittest.main()

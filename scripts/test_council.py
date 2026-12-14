import json
import shutil
import subprocess
import sys
import tempfile
import hashlib
import unittest
from unittest import mock
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import council  # noqa: E402

TOP = ["claude-fable-5-2", "gpt-6.3-astra", "gemini-4-neon"]
QUESTION = "**Options:**\n- A. one\n- B. two\n- C. three\n"


def card(risk="no", places="1", undo="easy", options="3", members="", status="done", verdict="his", ruling=""):
    return (f"---\ntitle: q\nstatus: {status}\nverdict: {verdict}\nrisk: {risk}\nplaces: {places}\nundo: {undo}\noptions: {options}\n---\n\n"
            f"## Question\n\n{QUESTION}\n## Members\n\n{members}\n## Ruling\n{ruling}")


REASONING = ["medium", "high", "high"]


def members(*answers, models=TOP, reasoning=None):
    return "".join(f"- {m} ({reasoning or REASONING[i]}): {a}\n" for i, (m, a) in enumerate(zip(models, answers)))


class ClassifyTest(unittest.TestCase):
    def test_simple_when_none_holds(self):
        self.assertEqual(council.classify(card(options="2")), "simple")

    def test_each_criterion_makes_it_complex(self):
        for kwargs in ({"risk": "yes"}, {"places": "2"}, {"undo": "hard"}, {"options": "3"}):
            self.assertEqual(council.classify(card(**{"options": "2", **kwargs})), "complex", kwargs)

    def test_missing_unreadable_or_impossible_field(self):
        for kwargs in ({"risk": "maybe"}, {"places": "two"}, {"places": "-1"}, {"places": "0"}, {"options": "-2"},
                       {"options": "1"}):
            self.assertIsNone(council.classify(card(**kwargs)), kwargs)
        self.assertIsNone(council.classify("---\ntitle: q\n---\n"))

    def test_yaml_comment_is_read(self):
        self.assertEqual(council.classify(card(places="1 # one place", options="2")), "simple")

    def test_cli_prints_class_and_three_members_of_three_families(self):
        for kwargs, kind, seats in (
                ({}, "complex", [["claude-fable-5-2", "medium"], ["gpt-6.3-astra", "high"], ["gemini-4-neon", "high"]]),
                ({"options": "2"}, "simple", [["claude-sonnet-5-5", "medium"], ["gpt-6.2-sol", "high"], ["gemini-4-neon", "medium"]])):
            with tempfile.NamedTemporaryFile("w", suffix=".md") as f:
                f.write(card(**kwargs))
                f.flush()
                out = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "classify", f.name],
                                     capture_output=True, text=True)
            lines = out.stdout.splitlines()
            self.assertEqual((out.returncode, lines[0]), (0, kind))
            self.assertEqual([line.split()[0] for line in lines[1:]], ["claude", "codex", "antigravity"])
            self.assertEqual([line.split()[1:] for line in lines[1:]], [seat + ['auto'] for seat in seats])


class TableTest(unittest.TestCase):
    def test_members_follow_the_table(self):
        self.assertEqual(council.seated("complex"), [("claude", TOP[0], "medium"), ("codex", TOP[1], "high"),
                                                     ("antigravity", TOP[2], "high")])
        self.assertEqual(council.seated("simple"), [("claude", "claude-sonnet-5-5", "medium"), ("codex", "gpt-6.2-sol", "high"),
                                                    ("antigravity", "gemini-4-neon", "medium")])

    def test_changing_the_table_changes_the_members(self):
        with tempfile.TemporaryDirectory() as d:
            table = Path(d) / "MODELS.md"
            table.write_text(council.TABLE.read_text()
                             .replace("| complex | claude-fable-5-2 at medium |",
                                      "| complex | complex-fixture at low |")
                             .replace("| medium | claude-sonnet-5-5 at medium |",
                                      "| medium | medium-fixture at high |"))
            with mock.patch.object(council, "TABLE", table):
                self.assertEqual(council.seated("complex")[0], ("claude", "complex-fixture", "low"))
                self.assertEqual(council.seated("simple")[0], ("claude", "medium-fixture", "high"))

    def test_replacement_uses_the_other_rows_current_cell(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            shutil.copytree(HERE.parent / "bin", root / "bin")
            (root / "scripts").mkdir()
            for name in ("workflow_check.py", "council.py"):
                shutil.copy(HERE / name, root / "scripts")
            (root / "MODELS.md").write_text(council.TABLE.read_text()
                                             .replace("claude-fable-5-2 at medium", "primary at high")
                                             .replace("gpt-6.2-sol at high", "alternate at medium"))
            question = root / "vote.md"
            question.write_text(card())

            def run(action):
                return subprocess.run([sys.executable, "-B", root / "scripts/council.py", action, question],
                                      text=True, capture_output=True)

            classified = run("classify")
            self.assertEqual(classified.returncode, 0, classified.stdout)
            seats = [line.split() for line in classified.stdout.splitlines()[1:]]
            self.assertEqual(seats[0], ["claude", "primary", "high", "auto"])
            votes = ("- primary (high): A\n- gpt-6.3-astra (high): B\n- gemini-4-neon (high): out — unavailable\n")
            for model, effort, code in [("alternate", "medium", 0), ("alternate", "high", 2),
                                        ("gpt-6.2-sol", "high", 2), ("gpt-6.3-astra", "high", 2)]:
                with self.subTest(model=model, effort=effort):
                    question.write_text(card(members=votes + f"- {model} ({effort}) for gemini-4-neon: B\n"))
                    result = run("tally")
                    self.assertEqual(result.returncode, code, result.stdout)
                    if not code:
                        self.assertEqual(result.stdout.split(), ["ruled", "B"])

    def test_columns_are_bound_by_heading_not_position(self):
        moved = []
        for line in council.TABLE.read_text().splitlines():
            c = [x.strip() for x in line.strip().strip("|").split("|")]
            if line.startswith("|") and len(c) == 4:
                c[1], c[2] = c[2], c[1]
                line = "| " + " | ".join(c) + " |"
            moved.append(line)
        self.assertIn("| Level | Codex | Claude |", "\n".join(moved))
        with tempfile.TemporaryDirectory() as d:
            table = Path(d) / "MODELS.md"
            table.write_text("\n".join(moved) + "\n")
            with mock.patch.object(council, "TABLE", table):
                self.assertEqual(council.seated("complex"), [("claude", TOP[0], "medium"), ("codex", TOP[1], "high"),
                                                             ("antigravity", TOP[2], "high")])
                self.assertEqual(council.seated("simple")[:2], [("claude", "claude-sonnet-5-5", "medium"),
                                                                ("codex", "gpt-6.2-sol", "high")])

    def test_a_missing_or_unknown_family_heading_fails(self):
        with tempfile.TemporaryDirectory() as d:
            table = Path(d) / "MODELS.md"
            for old, new in (("| Codex |", "|  |"), ("| Codex |", "| Mistral |"), ("| Gemini (through Antigravity) |", "| Claude |")):
                table.write_text(council.TABLE.read_text().replace(old, new, 1))
                with mock.patch.object(council, "TABLE", table):
                    with self.assertRaises(ValueError, msg=new):
                        council.seated("complex")

    def test_a_commented_out_row_neither_overrides_nor_supplies_a_level(self):
        text = council.TABLE.read_text()
        row = next(line for line in text.splitlines() if line.startswith("| complex |"))
        old = text.replace("claude-sonnet-5-5", "claude-sonnet-old").replace("claude-fable-5-2", "claude-fable-old")
        commented = "<!-- old table:\n" + old + "| bonus | a at low | b at low | c at low |\n-->\n\n"
        with tempfile.TemporaryDirectory() as d:
            table = Path(d) / "MODELS.md"
            with mock.patch.object(council, "TABLE", table):
                table.write_text(commented + text)
                self.assertEqual(council.seated("complex")[0], ("claude", TOP[0], "medium"))
                self.assertEqual(council.seated("simple")[0], ("claude", "claude-sonnet-5-5", "medium"))
                table.write_text(commented + text.replace(row + "\n", ""))
                with self.assertRaises(ValueError):
                    council.seated("complex")

    def test_a_level_row_that_appears_twice_fails(self):
        text = council.TABLE.read_text()
        row = next(line for line in text.splitlines() if line.startswith("| complex |"))
        with tempfile.TemporaryDirectory() as d:
            table = Path(d) / "MODELS.md"
            table.write_text(text.replace(row + "\n", row + "\n" + row.replace("at high", "at low") + "\n"))
            with mock.patch.object(council, "TABLE", table):
                with self.assertRaises(ValueError):
                    council.seated("complex")

    def test_a_repeated_level_row_fails_whatever_its_width(self):
        text = council.TABLE.read_text()
        row = next(line for line in text.splitlines() if line.startswith("| complex |"))
        short = "| " + " | ".join(c.strip() for c in row.strip().strip("|").split("|")[:-1]) + " |"
        long = row + " extra |"
        with tempfile.TemporaryDirectory() as d:
            table = Path(d) / "MODELS.md"
            with mock.patch.object(council, "TABLE", table):
                for again in (short, long, "| complex |"):
                    table.write_text(text.replace(row + "\n", row + "\n" + again + "\n"))
                    with self.assertRaises(ValueError, msg=again):
                        council.seated("complex")

    def test_a_row_missing_a_family_cell_it_needs_fails(self):
        text = council.TABLE.read_text()
        row = next(line for line in text.splitlines() if line.startswith("| complex |"))
        cut = "| complex | claude-fable-5-2 at medium |"
        with tempfile.TemporaryDirectory() as d:
            table = Path(d) / "MODELS.md"
            table.write_text(text.replace(row, cut))
            with mock.patch.object(council, "TABLE", table):
                with self.assertRaises(ValueError):
                    council.seated("complex")
                self.assertEqual(council.seated("simple")[0][0], "claude")

    def test_a_missing_level_or_table_fails_loudly(self):
        with tempfile.TemporaryDirectory() as d:
            table = Path(d) / "MODELS.md"
            for text in ("| Level | Claude | Codex | Gemini |\n|---|---|---|---|\n| medium | a at high | b at high | c at high |\n",
                         council.TABLE.read_text().replace("claude-fable-5-2 at medium", "claude-fable-5-2")):
                table.write_text(text)
                with mock.patch.object(council, "TABLE", table):
                    with self.assertRaises(ValueError):
                        council.seated("complex")
                    self.assertIsNone(council.tally(card(risk="yes", members=members("A", "A", "B")))[0])
            with mock.patch.object(council, "TABLE", Path(d) / "absent.md"):
                with self.assertRaises(ValueError):
                    council.seated("simple")


class TallyTest(unittest.TestCase):
    def result(self, text):
        return council.tally(text)[0]

    def test_two_agree(self):
        self.assertEqual(self.result(card(members=members("A — x", "A — y", "B — z"))), "ruled A")

    def test_three_differ(self):
        self.assertEqual(self.result(card(members=members("A — x", "B — y", "C — z"))),
                         "his A: the three members chose three different options")

    def test_any_his_wins_and_carries_a_recommendation(self):
        self.assertEqual(self.result(card(members=members("A — x", "A — y", "his H2: B — a GitHub setting"))),
                         "his A: gemini-4-neon names PROTOCOL H2")

    def test_formats_tolerated(self):
        text = members("A — x", "A — y", "his   PROTOCOL 5: A — z").replace("- gpt", "* gpt").replace("- gemini", "  - `gemini")
        text = text.replace("gemini-4-neon (", "gemini-4-neon` (").replace("): his", "):\t`his").replace("— z", "— z`")
        self.assertEqual(self.result(card(members=text)), "his A: gemini-4-neon names PROTOCOL 5")

    def test_bare_letters_count(self):
        self.assertEqual(self.result(card(members=members("A", "A", "B"))), "ruled A")

    def test_a_seat_recorded_out_leaves_two_votes_that_rule(self):
        for out in range(3):
            lines = [f"- {m} ({REASONING[i]}): A — x\n" for i, m in enumerate(TOP)]
            lines[out] = f"- {TOP[out]} ({REASONING[out]}): out — its family's quota is out\n"
            self.assertEqual(self.result(card(members="".join(lines))), "ruled A", out)

    def test_an_out_record_without_a_reason_is_refused(self):
        for out in ("out", "out —", "out -", "out —  "):
            text = f"- {TOP[0]} (medium): A — x\n- {TOP[1]} (high): A — y\n- {TOP[2]} (high): {out}\n"
            result, why = council.tally(card(members=text))
            self.assertIsNone(result, out)
            self.assertTrue(why, out)

    def test_two_votes_that_differ_go_to_him(self):
        text = f"- {TOP[0]} (medium): A — x\n- {TOP[1]} (high): B — y\n- {TOP[2]} (high): out — failed twice\n"
        self.assertEqual(self.result(card(members=text)), "his A: the two members chose different options")

    def test_fewer_than_two_votes_is_refused(self):
        text = f"- {TOP[0]} (medium): A — x\n- {TOP[1]} (high): out — quota\n- {TOP[2]} (high): out — quota\n"
        result, why = council.tally(card(members=text))
        self.assertIsNone(result)
        self.assertTrue(why)

    def test_a_missing_vote_not_recorded_out_is_refused(self):
        for text in (members("A", "A"), members("A", "A") + f"- {TOP[2]} (high): —\n",
                     members("A", "A") + f"- {TOP[2]} (high): outage\n"):
            self.assertIsNone(council.tally(card(members=text))[0], text)

    def test_refused_shapes(self):
        cases = {
            "the same model three times": members("A", "A", "A", models=[TOP[0]] * 3),
            "a fourth vote": members("A", "B", "B") + f"- {TOP[0]} (medium): A\n",
            "two members": members("A", "A"),
            "his without an item": members("A", "A", "his — c"),
            "his with an unknown item": members("A", "A", "his 99: A — c"),
            "an option not on the card": members("Z", "Z", "A"),
            "the simple row on a complex card": members("A", "A", "A", models=["claude-sonnet-5-5", "gpt-6.2-sol", "gemini-4-hydrogen"],
                                                       reasoning="high"),
            "the wrong reasoning": members("A", "A", "A", reasoning="high"),
            "votes in a fenced block": "```\n" + members("A", "A", "B") + "```\n",
        }
        for name, text in cases.items():
            result, why = council.tally(card(members=text))
            self.assertIsNone(result, name)
            self.assertTrue(why, name)


class KeySeatTest(unittest.TestCase):
    def test_key_seat_at_the_tally_cli(self):
        votes = members("A — first", "A — second", "B — third")
        split = members("A — first", "B — second", "C — third")
        too_few = members("A — first", "out — quota", "out — quota")
        dissent = "- key example-seat: B — the risk belongs to him\n"
        agrees = "- key example-seat: A — the smaller change\n"
        out = "- key example-seat: out — unavailable\n"
        cases = (
            ("no key seat", votes, 0, "ruled A"),
            ("dissent", votes + dissent, 0, "his A: key seat example-seat answers B — the risk belongs to him"),
            ("agreement", votes + agrees, 0, "ruled A"),
            ("protocol hand-back even on agreement", votes + "- key example-seat: his 11: A — cannot undo\n", 0,
             "his A: key seat example-seat names PROTOCOL 11 and answers A — cannot undo"),
            ("ASCII separator", votes + "- key example-seat: B - separate review\n", 0,
             "his A: key seat example-seat answers B — separate review"),
            ("ASCII separator when out", votes + "- key example-seat: out - unavailable\n", 0,
             "ruled A: key seat example-seat is out — unavailable"),
            ("dissent on existing hand-back", members("A", "A", "his 11: B — cannot undo") + dissent, 0,
             f"his A: {TOP[2]} names PROTOCOL 11; key seat example-seat answers B — the risk belongs to him"),
            ("dissent compared with the tie recommendation", members("B", "A", "C") + agrees, 0,
             "his B: the three members chose three different options; key seat example-seat answers A — the smaller change"),
            ("unknown protocol item", votes + "- key example-seat: his 99: A — cannot undo\n", 2,
             "invalid ## Members line: - key example-seat: his 99: A — cannot undo"),
            ("out", votes + out, 0, "ruled A: key seat example-seat is out — unavailable"),
            ("duplicate", votes + agrees + dissent, 2, "## Members may name only one key seat"),
            ("does not break a tie", split + agrees, 0, "his A: the three members chose three different options"),
            ("does not supply missing votes", too_few + agrees, 2,
             "a council needs at least two votes; a seat not voting must be recorded `out — <why>`"),
            ("unknown option", votes + "- key example-seat: Z — not an option\n", 2,
             "key seat example-seat: option Z is not on the card (it has A, B, C)"),
            ("missing reason", votes + "- key example-seat: out —\n", 2,
             "invalid ## Members line: - key example-seat: out —"),
        )
        for name, lines, code, output in cases:
            with self.subTest(name=name), tempfile.NamedTemporaryFile("w", suffix=".md") as f:
                f.write(card(members=lines))
                f.flush()
                result = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "tally", f.name],
                                        capture_output=True, text=True)
                self.assertEqual((result.returncode, result.stdout.strip()), (code, output))


class ReplacementTest(unittest.TestCase):
    def tally(self, lines, **fields):
        with tempfile.NamedTemporaryFile("w", suffix=".md") as f:
            f.write(card(members=lines, **fields))
            f.flush()
            result = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "tally", f.name],
                                    capture_output=True, text=True)
        return result.returncode, result.stdout.strip()

    def test_gemini_replacement_breaks_a_split_in_both_classes(self):
        for models, gemini_reasoning, alternate, fields in (
            (TOP, "high", "gpt-6.2-sol", {}),
            (["claude-sonnet-5-5", "gpt-6.2-sol", TOP[2]], "medium", "gpt-6.3-astra", {"options": "2"}),
        ):
            with self.subTest(models=models):
                lines = members("A — first view", "B — second view", models=models)
                lines += f"- {models[2]} ({gemini_reasoning}): out — quota\n"
                self.assertEqual(self.tally(lines, **fields), (0, "his A: the two members chose different options"))
                lines += f"- {alternate} (high) for {models[2]}: B — third view\n"
                self.assertEqual(self.tally(lines, **fields), (0, "ruled B"))

    def test_replacement_must_be_a_distinct_model_from_another_family_in_the_other_row(self):
        for replacement, target, why in (
            ("gemini-4-neon (medium)", 1, "already sitting"),
            ("gpt-6.2-sol (high)", 1, "same family"),
            ("unlisted-model (high)", 2, "not in the medium row of MODELS.md"),
            ("gpt-6-luna (medium)", 2, "not in the medium row of MODELS.md"),
            ("gpt-6.2-sol (medium)", 2, "seats it at high"),
        ):
            with self.subTest(replacement=replacement):
                answers = ["A", "B", "B"]
                answers[target] = "out — failed twice"
                lines = members(*answers) + f"- {replacement} for {TOP[target]}: B — third view\n"
                code, out = self.tally(lines)
                self.assertEqual(code, 2)
                self.assertIn(why, out)

    def test_replacement_needs_an_out_seat_that_has_not_already_been_filled(self):
        replacement = f"- gpt-6.2-sol (high) for {TOP[2]}: B — third view\n"
        second = f"- claude-sonnet-5-5 (medium) for {TOP[2]}: B — fourth view\n"
        for lines in (members("A", "B", "B") + replacement,
                      members("A", "B", "out — failed twice") + replacement + second):
            with self.subTest(lines=lines):
                code, out = self.tally(lines)
                self.assertEqual(code, 2)
                self.assertIn("unfilled seat recorded out", out)

    def test_review_round_one_rejects_malformed_members_and_names_the_line(self):
        lines = ("- claude-sonnet-5-5 (medium): A\n"
                 "- gpt-6.2-sol (high): A\n"
                 "- gemini-4-neon (medium): out — quota\n")
        for bad in ("- gpt-6.3-astra (high) for gemini-4-neon (medium): his H2: B — z",
                    "- gpt-6.3-astra (high) for  gemini-4-neon : his H2: B — z",
                    "- gpt-6.3-astra (high) replacing gemini-4-neon: his H2: B — z",
                    "  * unreadable member", "+ incomplete member"):
            with self.subTest(bad=bad):
                code, output = self.tally(lines + bad + "\n", options="2")
                self.assertEqual(code, 2)
                self.assertIn(bad.strip(), output)
        self.assertEqual(self.tally(lines + "- gpt-6.3-astra (high) for gemini-4-neon: his H2: B — z\n",
                                    options="2"), (0, "his A: gpt-6.3-astra names PROTOCOL H2"))

    def test_review_round_one_requires_two_families_to_cast_votes(self):
        lines = members("out — quota", "A", "out — quota")
        vote = "- gpt-6.2-sol (high) for gemini-4-neon: A — agrees\n"
        for attempt in ("", "- claude-sonnet-5-5 (medium) for gemini-4-neon: out — quota too\n"):
            with self.subTest(attempt=attempt):
                code, output = self.tally(lines + attempt + vote)
                self.assertEqual(code, 2)
                self.assertIn("at least two model families", output)

    def test_review_round_one_an_out_replacement_leaves_the_seat_open(self):
        lines = members("A", "B", "out — quota")
        lines += "- gpt-6.2-sol (high) for gemini-4-neon: out — quota too\n"
        self.assertEqual(self.tally(lines), (0, "his A: the two members chose different options"))
        lines += "- claude-sonnet-5-5 (medium) for gemini-4-neon: B — agrees\n"
        self.assertEqual(self.tally(lines), (0, "ruled B"))

    def test_review_round_one_workflow_pages_say_when_to_record_a_seat_out(self):
        for page in ("docs/council/README.md", "workflows/council/workflow/README.md"):
            with self.subTest(page=page):
                deliberate = (HERE.parent / page).read_text().split("### `deliberate`", 1)[1].split("###", 1)[0]
                self.assertRegex(deliberate, r"quota is out after any route .?MODELS\.md.? gives it, or it failed twice")

    def test_claude_via_antigravity_counts_in_its_original_seat(self):
        lines = ("- claude-sonnet-5-5 (medium): B — same model via Antigravity\n"
                 "- gpt-6.2-sol (high): A — first view\n"
                 "- gemini-4-neon (medium): B — second view\n")
        self.assertEqual(self.tally(lines, options="2"), (0, "ruled B"))


class BriefTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        (self.root / "docs/council/.spacedock-state").mkdir(parents=True)
        (self.root / "docs/council/README.md").write_text("x\n")
        (self.root / "docs/adr").mkdir(parents=True)
        (self.root / "docs/adr/0001-kept.md").write_text("# 0001. Kept rule\n\n## Status\n\nAccepted\n\n## Decision\n\nKEPT-RULE\n")
        (self.root / "docs/adr/0002-draft.md").write_text("# 0002. Draft\n\n## Status\n\nProposed\n\n## Decision\n\nDRAFT-RULE\n")
        self.card = self.root / "docs/council/.spacedock-state/q.md"
        self.card.write_text(card(members=members("A", "A", "SECRET-VOTE"), ruling="SECRET-RULING")
                             .replace("## Members", "## Premises tried\n\n- PREMISE-ONE\n\n```text\n## FENCED-EVIDENCE\n```\n\n"
                                       "## Facts\n\n- FACT-ONE: Q61 A, his words\n\n## Members"))

    def test_the_brief_holds_what_a_member_decides_from_and_nothing_it_must_not_see(self):
        text = council.brief(self.card)
        for needed in ("Answer from it in one turn", "- A. one", "PREMISE-ONE", "## OUTCOMES.md", "## PROTOCOL.md",
                       "**12**", "KEPT-RULE", "## FENCED-EVIDENCE", "FACT-ONE"):
            self.assertIn(needed, text)
        for hidden in ("SECRET-VOTE", "SECRET-RULING", "DRAFT-RULE", "Protocol: @"):
            self.assertNotIn(hidden, text)

    def test_the_brief_carries_every_question_he_answered_in_his_words(self):
        home = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, home)
        real = str(self.root.resolve())
        store = home / ".local/state/paseo-progress" / f"{Path(real).name}-{hashlib.sha1(real.encode()).hexdigest()[:8]}"
        store.mkdir(parents=True)
        events = [{"type": "question.ask", "id": "Q7", "title": "PAST-TITLE", "question": "PAST-QUESTION",
                   "options": [{"letter": "A", "label": "PAST-LABEL", "consequence": "PAST-CONSEQUENCE"}]},
                  {"type": "question.update", "id": "Q7", "question": "PAST-QUESTION as reworded"},
                  {"type": "question.answer", "id": "Q7", "choice": "A", "words": "PAST-WORDS"},
                  {"type": "question.update", "id": "Q7", "question": "LATE-EDIT"},
                  {"type": "question.ask", "id": "Q8", "title": "OPEN-QUESTION", "question": "x"}]
        events += [{"type": "question.ask", "ws": "other", "id": "Q7", "title": "OTHER-TITLE", "question": "OTHER-QUESTION"},
                   {"type": "question.answer", "ws": "other", "id": "Q7", "choice": "B", "words": "OTHER-WORDS"},
                   {"type": "question.ask", "ws": ["bad"], "id": "Q9", "title": "BAD-WS", "options": "x"},
                   {"type": "question.answer", "ws": ["bad"], "id": "Q9", "choice": "A"},
                   {"type": "question.answer", "ws": "third", "id": "Q7", "choice": "A", "words": "INHERITED-WORDS"}]
        (store / "progress.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events) + '{"broken"\n[]\n')
        with mock.patch.object(Path, "home", return_value=home):
            text = council.brief(self.card)
        for needed in ("PAST-TITLE", "PAST-QUESTION", "PAST-LABEL", "PAST-CONSEQUENCE", "PAST-WORDS", "OTHER-QUESTION He chose B",
                       "OTHER-WORDS", "PAST-QUESTION as reworded He chose A (PAST-LABEL: PAST-CONSEQUENCE). His words: \"PAST-WORDS\"",
                       "LATE-EDIT He chose A (PAST-LABEL: PAST-CONSEQUENCE). His words: \"INHERITED-WORDS\""):
            self.assertIn(needed, text)
        self.assertIn("PAST-QUESTION as reworded", text)
        self.assertNotIn("OPEN-QUESTION", text)

    def test_a_card_without_a_question_has_no_brief(self):
        self.card.write_text("---\ntitle: q\n---\n")
        out = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "brief", str(self.card)],
                             capture_output=True, text=True)
        self.assertEqual(out.returncode, 2)


class FactsTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        (self.root / "docs/council/.spacedock-state").mkdir(parents=True)
        (self.root / "docs/council/README.md").write_text("x\n")
        (self.root / "here.txt").write_text("IN-ROOT\n")
        self.card = self.root / "docs/council/.spacedock-state/q.md"

    def run_facts(self, premises):
        self.card.write_text(card(members="KEPT-MEMBERS\n").replace(
            "## Members", f"## Premises tried\n\n{premises}\n## Facts\n\nOLD-FACTS\n\n## Members"))
        out = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "facts", str(self.card)],
                             capture_output=True, text=True)
        return out.returncode, out.stdout, self.card.read_text()

    def test_premises_that_still_print_the_same_hold(self):
        code, out, text = self.run_facts("- in root\n\n```premise\n$ cat here.txt\nIN-ROOT\n```\n")
        self.assertEqual((code, out.strip()), (0, "facts: 1 holds, 0 contradicted"))
        self.assertIn("- holds: `cat here.txt`", text)
        self.assertNotIn("OLD-FACTS", text)
        self.assertIn("KEPT-MEMBERS", text)

    def test_a_premise_that_prints_otherwise_now_is_contradicted(self):
        code, out, text = self.run_facts("```premise\n$ cat here.txt\nIN-ROOT\n```\n\n```premise\n$ echo NOW\nTHEN\n```\n")
        self.assertEqual((code, out.strip()), (1, "facts: 1 holds, 1 contradicted"))
        self.assertIn("- contradicted: `echo NOW` now prints:", text)
        self.assertIn("NOW", text.split("## Facts")[1])

    def test_a_longer_closing_fence_still_closes_the_block(self):
        code, out, _ = self.run_facts("```premise\n$ echo NOW\nTHEN\n````\n")
        self.assertEqual((code, out.strip()), (1, "facts: 0 holds, 1 contradicted"))

    def test_a_premise_block_without_a_command_is_refused(self):
        for block in ("```premise\nIN-ROOT\n```\n", "```premise\n$  \n\n```\n"):
            code, _, text = self.run_facts(block)
            self.assertEqual(code, 2, block)
            self.assertIn("OLD-FACTS", text)

    def test_output_is_compared_in_the_order_printed_and_to_the_byte(self):
        code, _, _ = self.run_facts("```premise\n$ printf 'a\\n'; printf 'b\\n' >&2; printf 'c\\n'\na\nb\nc\n```\n")
        self.assertEqual(code, 0)
        code, _, _ = self.run_facts("```premise\n$ printf 'x \\n'\nx\n```\n")
        self.assertEqual(code, 1)
        code, _, _ = self.run_facts("```premise\n$ printf 'a\\r\\nb\\n'\na\nb\n```\n")
        self.assertEqual(code, 1)


class GuardTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        subprocess.run(["git", "init", "-q", str(self.root)], check=True)
        folder = self.root / "docs/council"
        folder.mkdir(parents=True)
        (folder / "README.md").write_text("x\n")
        (folder / "q-his.md").write_text(card(members=members("A", "A", "his H2: A — x")))
        (folder / "q-ruled.md").write_text(card(members=members("A", "A", "B")))
        (folder / "q-open.md").write_text(card(members=members("A", "A", "his H2: A — x"), status="deliberate"))
        (folder / "q-stub.md").write_text("---\ntitle: q\nverdict: his\nstatus: done\n---\n")
        (folder / "q-mislabelled.md").write_text(card(members=members("A", "A", "his H2: A — x"), verdict="ruled"))
        (folder / "q-unavailable.md").write_text(card(verdict="unavailable", ruling="gemini-4-neon failed twice\n"))
        (folder / "q-unavailable-bare.md").write_text(card(verdict="unavailable"))
        (folder / "q-bytes.md").write_bytes(b"\xff")

    def mcp(self, background, question="q"):
        return {"tool_name": "mcp__paseo__progress_question_ask", "cwd": str(self.root),
                "tool_input": {"title": "t", "question": question, "background": background}}

    def bash(self, command):
        return {"tool_name": "Bash", "cwd": str(self.root), "tool_input": {"command": command}}

    def code(self, call):
        return council.guard(call)[0]

    def test_bare_questions_are_refused_in_every_shape(self):
        for command in ('paseo-progress question ask "t" "q" --recommend A',
                        'P=paseo-progress; $P question ask "t" "q"',
                        '"paseo-progress" "question" "ask" "t" "q"',
                        'paseo-progress question \\\nask "t" "q"',
                        'paseo-progress  question\task "t" "q"'):
            self.assertEqual(self.code(self.bash(command)), 2, command)
        code, why = council.guard(self.mcp("none"))
        self.assertEqual(code, 2)
        self.assertIn("delegated-engineering:council", why)

    def test_his_card_in_the_background_passes(self):
        self.assertEqual(self.code(self.mcp("Council: docs/council/q-his.md")), 0)
        self.assertEqual(self.code(self.bash('paseo-progress question ask "t" "q" --background "Council: docs/council/q-his.md"')), 0)
        self.assertEqual(self.code(self.bash('paseo-progress question ask "t" "q" --background="His: H2"')), 0)

    def test_reference_outside_the_background_does_not_count(self):
        self.assertEqual(self.code(self.mcp("unrelated", question="Council: docs/council/q-his.md")), 2)
        self.assertEqual(self.code(self.mcp("unrelated", question="His: H2")), 2)
        self.assertEqual(self.code(self.bash('paseo-progress question ask "His: H2" "q"  # His: H2')), 2)

    def test_ruled_open_stub_or_missing_card_is_refused(self):
        for name in ("q-ruled", "q-open", "q-stub", "nope", "q-mislabelled", "q-unavailable-bare", "q-bytes"):
            self.assertEqual(self.code(self.mcp(f"Council: docs/council/{name}.md")), 2, name)

    def test_card_in_the_split_root_state_checkout(self):
        state = self.root / "docs/council/.spacedock-state"
        state.mkdir()
        (self.root / "docs/council/q-his.md").rename(state / "q-his.md")
        self.assertEqual(self.code(self.mcp("Council: docs/council/q-his.md")), 0)
        (state / "q-ruled.md").write_text(card(members=members("A", "A", "B"), verdict="ruled"))
        self.assertEqual(self.code(self.mcp("Council: docs/council/q-ruled.md")), 2)

    def test_progress_tool_question_path(self):
        def call(*args):
            return {"tool_name": "mcp__paseo__paseo_progress", "cwd": str(self.root), "tool_input": {"args": list(args)}}
        self.assertEqual(self.code(call("question", "ask", "t", "q", "--recommend", "A")), 2)
        self.assertEqual(self.code(call("question", "ask", "t", "q", "--background", "Council: docs/council/q-his.md")), 0)
        self.assertEqual(self.code(call("question", "ask", "t", "q", "--background=His: H2")), 0)
        self.assertEqual(self.code(call("question", "ask", "t", "q", "--background", "Council: docs/council/q-ruled.md")), 2)
        self.assertEqual(council.guard(call("ticket", "add", "question ask", "--estimate", "5")), (0, ""))
        self.assertEqual(council.guard(call("question", "ask", "--help")), (0, ""))

    def test_hook_matcher_names_all_three_paths(self):
        hooks = json.loads((HERE.parent / "hooks/hooks.json").read_text())["hooks"]["PreToolUse"]
        entry = next(e for e in hooks if "council.py" in e["hooks"][0]["command"])
        self.assertEqual(set(entry["matcher"].split("|")),
                         {"Bash", "mcp__paseo__progress_question_ask", "mcp__paseo__paseo_progress"})

    def linked_tree(self):
        subprocess.run(["git", "-C", str(self.root), "commit", "-q", "--allow-empty", "-m", "x"], check=True,
                       env={"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
                            "GIT_COMMITTER_EMAIL": "t@t", "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"})
        tree = self.root / "wt"
        subprocess.run(["git", "-C", str(self.root), "worktree", "add", "-q", str(tree)], check=True)
        (tree / "docs/council").mkdir(parents=True)
        (tree / "docs/council/README.md").write_text("x\n")
        return tree

    def test_card_in_the_main_checkout_state_from_a_worktree(self):
        tree = self.linked_tree()
        state = self.root / "docs/council/.spacedock-state"
        state.mkdir()
        (self.root / "docs/council/q-his.md").rename(state / "q-his.md")
        call = self.mcp("Council: docs/council/q-his.md")
        call["cwd"] = str(tree)
        self.assertEqual(self.code(call), 0)

    def test_cost_follows_the_card_for_both_rows_and_guard(self):
        tree = self.linked_tree()
        outside = self.root / "outside"
        outside.mkdir()
        state = self.root / "docs/council/.spacedock-state"
        state.mkdir()
        subprocess.run(["git", "init", "-q", state], check=True)
        rows = [
            [("claude-haiku-5-5", "medium"), ("gpt-6-luna", "medium"), ("gemini-4-hydrogen", "medium")],
            [("claude-sonnet-5-5", "medium"), ("gpt-6.2-sol", "high"), ("gemini-4-neon", "medium")],
            list(zip(TOP, REASONING)),
        ]

        def run(action):
            args = [sys.executable, "-B", HERE / "council.py", action]
            if action != "guard":
                args.append(question)
            call = self.mcp(f"Council: docs/council/{question.name}")
            call["cwd"] = str(tree)
            return subprocess.run(args, cwd=outside, input=json.dumps(call), capture_output=True, text=True)

        for folder, owner, other in [(tree / "docs/council", tree, self.root), (state, self.root, tree)]:
            question = folder / (owner.name + ".md")
            for cost, opposite in [("low", "standard"), ("standard", "low"), ("invalid", "standard")]:
                for project, setting in [(owner, cost), (other, opposite), (outside, opposite)]:
                    (project / ".delegated-engineering.yaml").write_text(f"state: .spacedock-state\ncost: {setting}\n")
                for index, kind in enumerate(("simple", "complex")):
                    with self.subTest(folder=folder, cost=cost, kind=kind):
                        offset = int(cost != "low")
                        primary, alternate = rows[offset + index], rows[offset + 1 - index]
                        votes = "".join(f"- {model} ({effort}): {vote}\n" for (model, effort), vote in
                                        zip(primary, ("his H2: A", "B", "out — unavailable")))
                        model, effort = alternate[0]
                        votes += f"- {model} ({effort}) for {primary[2][0]}: A\n"
                        question.write_text(card(options=str(index + 2), members=votes))
                        classified = run("classify")
                        code = 2 if cost == "invalid" else 0
                        self.assertEqual(classified.returncode, code, classified.stdout)
                        if not code:
                            lines = classified.stdout.splitlines()
                            self.assertEqual(lines[0], kind)
                            self.assertEqual([tuple(line.split()[1:]) for line in lines[1:]], [(*seat, 'auto') for seat in primary])
                        for action in ("tally", "guard"):
                            result = run(action)
                            self.assertEqual(result.returncode, code, result.stdout + result.stderr)
                        if cost == "low":
                            question.write_text(card(options=str(index + 2), members=votes.replace(model, TOP[0])))
                            for action in ("tally", "guard"):
                                self.assertEqual(run(action).returncode, 2)

    def test_state_card_wins_over_a_stale_one_beside_the_page(self):
        state = self.root / "docs/council/.spacedock-state"
        state.mkdir()
        (state / "q-his.md").write_text(card(members=members("A", "A", "B"), verdict="ruled"))
        self.assertEqual(self.code(self.mcp("Council: docs/council/q-his.md")), 2)

    def test_fenced_members_heading_in_the_question_is_ignored(self):
        text = card(members=members("A", "A", "B")).replace("## Question\n", "## Question\n\n```\n## Members\n- x\n```\n")
        self.assertEqual(council.tally(text)[0], "ruled A")

    def test_unavailable_council_with_a_reason_passes(self):
        self.assertEqual(self.code(self.mcp("Council: docs/council/q-unavailable.md")), 0)

    def test_references_must_be_exact(self):
        self.assertEqual(self.code(self.mcp("NotHis: H2")), 2)
        self.assertEqual(self.code(self.mcp("Council: docs/council/q-his.md.bak")), 2)

    def test_protocol_items(self):
        for item in ("His: H2", "His: PROTOCOL 5", "His: 11", "His: 4", "His:\tH1", "His: PROTOCOL5"):
            self.assertEqual(self.code(self.mcp(item)), 0, item)
        self.assertEqual(self.code(self.mcp("His: 9")), 2)

    def test_project_without_council_is_not_touched(self):
        (self.root / "docs/council/README.md").unlink()
        self.assertEqual(council.guard(self.mcp("none")), (0, ""))

    def test_other_calls_pass(self):
        for command in ("paseo-progress show", "git status", None, 'git commit -m "feat: guard paseo-progress question ask"',
                        'grep -rn "question ask" workflows/', "paseo-progress question ask --help"):
            self.assertEqual(council.guard(self.bash(command)), (0, ""), command)

    def test_hook_entry_point_refuses_with_exit_2(self):
        out = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "guard"],
                             input=json.dumps(self.mcp("none")), capture_output=True, text=True)
        self.assertEqual(out.returncode, 2)
        self.assertIn("council", out.stderr)


class CloseGuardTest(unittest.TestCase):
    """A close of a task is refused through the hook's own entry point when its handoff check does not print ok."""
    OWED = "---\ntitle: t\nbuilder: build-agent-1\n---\n## Scope\n\nOutcome: x\nHandoff: outcome -> last-task\n"
    RAN = "\n## Notes\n\nRan: outcome | stand-in-2 | task/walk/1.md\n"
    DEV = "---\nstages:\n  states:\n    - name: scope\n    - name: learn\n---\n"

    def setUp(self):
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        self.wd = self.root / "docs/dev"
        (self.wd / ".spacedock-state/_archive").mkdir(parents=True)
        (self.wd / "README.md").write_text(self.DEV)

    def card(self, slug, text, archived=False):
        folder = self.wd / ".spacedock-state" / ("_archive" if archived else "")
        (folder / f"{slug}.md").write_text(text)

    def close(self, command):
        call = {"tool_name": "Bash", "cwd": str(self.root), "tool_input": {"command": command}}
        out = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "guard"], input=json.dumps(call),
                             capture_output=True, text=True)
        return out.returncode, out.stderr

    def close_cmd(self, slug="task-a", extra=""):
        return f"spacedock merge guard {slug} --verdict passed --workflow-dir docs/dev{extra}"

    def test_owed_handoff_without_ran_is_refused_and_names_it(self):
        self.card("task-a", self.OWED)
        code, err = self.close(self.close_cmd())
        self.assertEqual(code, 2)
        self.assertIn("Handoff: outcome -> last-task", err)
        self.assertIn("Next step", err)

    def test_owed_handoff_answered_by_another_worker_passes(self):
        self.card("task-a", self.OWED + self.RAN)
        self.assertEqual(self.close(self.close_cmd()), (0, ""))

    def test_card_with_no_handoff_line_passes(self):
        self.card("task-a", "---\ntitle: t\n---\n## Scope\n\nOutcome: x\n")
        self.assertEqual(self.close(self.close_cmd()), (0, ""))

    def test_archived_card_is_checked(self):
        self.card("task-a", self.OWED, archived=True)
        self.assertEqual(self.close(self.close_cmd())[0], 2)
        self.card("task-a", self.OWED + self.RAN, archived=True)
        self.assertEqual(self.close(self.close_cmd())[0], 0)

    def test_rejection_and_rework_are_not_the_checked_close(self):
        self.card("task-a", self.OWED)
        self.assertEqual(self.close("spacedock merge guard task-a --verdict rejected --workflow-dir docs/dev")[0], 0)
        self.assertEqual(self.close("spacedock merge guard task-a --rework --workflow-dir docs/dev")[0], 0)

    def test_workflow_without_a_learn_stage_is_not_checked(self):
        (self.wd / "README.md").write_text("---\nstages:\n  states:\n    - name: scope\n---\n")
        self.card("task-a", self.OWED)
        self.assertEqual(self.close(self.close_cmd())[0], 0)

    def test_absolute_path_spacedock_and_a_chained_close_are_checked(self):
        self.card("task-a", self.OWED + self.RAN)
        code, err = self.close("/opt/bin/spacedock merge guard task-a --verdict passed --workflow-dir docs/dev")
        self.assertEqual((code, err), (0, ""))
        self.card("task-a", self.OWED)
        self.assertEqual(self.close(f"true && /opt/bin/spacedock merge guard task-a --verdict passed "
                                    "--workflow-dir docs/dev")[0], 2)

    def test_directory_change_before_a_close_is_refused_even_when_the_card_passes(self):
        self.card("task-a", self.OWED + self.RAN)
        code, err = self.close(f"cd {self.root} && " + self.close_cmd())
        self.assertEqual(code, 2)
        self.assertIn("changes directory", err)

    def test_quoted_mention_and_wrappers_are_refused_and_no_close_passes(self):
        self.card("task-a", self.OWED + self.RAN)
        for command in ('echo "spacedock merge guard task-a --verdict passed"',
                        'bash -c "spacedock merge guard task-a --verdict passed"',
                        "S=spacedock; $S merge guard task-a --verdict passed"):
            with self.subTest(command=command):
                self.assertEqual(self.close(command)[0], 2)
        self.assertEqual(self.close("cat <<'EOF'\nit's the notes\nEOF\n"), (0, ""))

    def test_workflow_page_without_a_stage_list_is_refused(self):
        (self.wd / "README.md").write_text("---\ntitle: dev\n---\n")
        self.card("task-a", self.OWED + self.RAN)
        self.assertEqual(self.close(self.close_cmd())[0], 2)

    def test_worktree_shadow_card_does_not_stand_in_for_the_state_checkout(self):
        env = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
               "GIT_COMMITTER_EMAIL": "t@t", "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"}
        git = lambda *a: subprocess.run(["git", "-C", str(self.root), *a], check=True, capture_output=True, env=env)
        git("init", "-q")
        git("commit", "-q", "--allow-empty", "-m", "x")
        self.card("task-a", self.OWED)  # the state checkout's card, in the main checkout
        tree = self.root / "wt"
        git("worktree", "add", "-q", str(tree))
        (tree / "docs/dev/.spacedock-state").mkdir(parents=True)
        (tree / "docs/dev/README.md").write_text(self.DEV)
        (tree / "docs/dev/.spacedock-state/task-a.md").write_text(self.OWED + self.RAN)  # the agent's shadow copy
        call = {"tool_name": "Bash", "cwd": str(tree), "tool_input": {"command": self.close_cmd()}}
        out = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "guard"], input=json.dumps(call),
                             capture_output=True, text=True)
        self.assertEqual(out.returncode, 2, out.stderr)
        self.assertIn("owes a handoff", out.stderr)  # refused for the main checkout's card, not another reason

    def test_redirect_suffix_is_not_an_argument(self):
        self.card("task-a", self.OWED + self.RAN)
        self.assertEqual(self.close(self.close_cmd(extra=" 2>&1"))[0], 0)

    def test_forms_that_cannot_be_read_are_refused(self):
        self.card("task-a", self.OWED + self.RAN)
        for command in ("spacedock merge guard task-a --verdict=passed",
                        "spacedock merge guard task-a --verdict passed --force",
                        "spacedock merge guard ../task-a --verdict passed",
                        "spacedock merge guard --verdict passed",
                        'spacedock merge guard task-a --verdict "passed'):
            with self.subTest(command=command):
                self.assertEqual(self.close(command)[0], 2)

    def test_missing_card_is_refused(self):
        self.assertEqual(self.close(self.close_cmd("nope"))[0], 2)

    def test_unfindable_workflow_page_is_refused(self):
        self.card("task-a", self.OWED + self.RAN)
        code, err = self.close("spacedock merge guard task-a --verdict passed --workflow-dir docs/missing")
        self.assertEqual(code, 2)
        self.assertIn("cannot be checked", err)


if __name__ == "__main__":
    unittest.main()

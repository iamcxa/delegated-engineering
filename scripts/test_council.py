import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import council  # noqa: E402

TOP = ["claude-opus-5-5", "gpt-6.2-sol", "gemini-4-neon"]
QUESTION = "**Options:**\n- A. one\n- B. two\n- C. three\n"


def card(risk="no", places="1", undo="easy", options="3", members="", status="done", verdict="his", ruling=""):
    return (f"---\ntitle: q\nstatus: {status}\nverdict: {verdict}\nrisk: {risk}\nplaces: {places}\nundo: {undo}\noptions: {options}\n---\n\n"
            f"## Question\n\n{QUESTION}\n## Members\n\n{members}\n## Ruling\n{ruling}")


def members(*answers, models=TOP, reasoning="medium"):
    return "".join(f"- {m} ({reasoning}): {a}\n" for m, a in zip(models, answers))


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
        with tempfile.NamedTemporaryFile("w", suffix=".md") as f:
            f.write(card())
            f.flush()
            out = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "classify", f.name],
                                 capture_output=True, text=True)
        lines = out.stdout.splitlines()
        self.assertEqual((out.returncode, lines[0]), (0, "complex"))
        self.assertEqual([line.split()[0] for line in lines[1:]], ["claude", "codex", "antigravity"])
        self.assertTrue(all(line.endswith(" medium") for line in lines[1:]))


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

    def test_refused_shapes(self):
        cases = {
            "the same model three times": members("A", "A", "A", models=[TOP[0]] * 3),
            "a fourth vote": members("A", "B", "B") + f"- {TOP[0]} (medium): A\n",
            "two members": members("A", "A"),
            "his without an item": members("A", "A", "his — c"),
            "his with an unknown item": members("A", "A", "his 99: A — c"),
            "an option not on the card": members("Z", "Z", "A"),
            "the wrong tier": members("A", "A", "A", models=["claude-sonnet-5-5", "gpt-6-luna", "gemini-4-carbon"],
                                      reasoning="high"),
            "the wrong reasoning": members("A", "A", "A", reasoning="high"),
            "votes in a fenced block": "```\n" + members("A", "A", "B") + "```\n",
        }
        for name, text in cases.items():
            result, why = council.tally(card(members=text))
            self.assertIsNone(result, name)
            self.assertTrue(why, name)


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
                             .replace("## Members", "## Premises tried\n\n- PREMISE-ONE\n\n```text\n## FENCED-EVIDENCE\n```\n\n## Members"))

    def test_the_brief_holds_what_a_member_decides_from_and_nothing_it_must_not_see(self):
        text = council.brief(self.card)
        for needed in ("Answer from it in one turn", "- A. one", "PREMISE-ONE", "## OUTCOMES.md", "## PROTOCOL.md",
                       "**12**", "KEPT-RULE", "## FENCED-EVIDENCE"):
            self.assertIn(needed, text)
        for hidden in ("SECRET-VOTE", "SECRET-RULING", "DRAFT-RULE", "Protocol: @"):
            self.assertNotIn(hidden, text)

    def test_a_card_without_a_question_has_no_brief(self):
        self.card.write_text("---\ntitle: q\n---\n")
        out = subprocess.run([sys.executable, "-B", str(HERE / "council.py"), "brief", str(self.card)],
                             capture_output=True, text=True)
        self.assertEqual(out.returncode, 2)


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

    def test_card_in_the_main_checkout_state_from_a_worktree(self):
        subprocess.run(["git", "-C", str(self.root), "commit", "-q", "--allow-empty", "-m", "x"], check=True,
                       env={"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t",
                            "GIT_COMMITTER_EMAIL": "t@t", "PATH": "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin"})
        state = self.root / "docs/council/.spacedock-state"
        state.mkdir()
        (self.root / "docs/council/q-his.md").rename(state / "q-his.md")
        tree = self.root / "wt"
        subprocess.run(["git", "-C", str(self.root), "worktree", "add", "-q", str(tree)], check=True)
        (tree / "docs/council").mkdir(parents=True)
        (tree / "docs/council/README.md").write_text("x\n")
        call = self.mcp("Council: docs/council/q-his.md")
        call["cwd"] = str(tree)
        self.assertEqual(self.code(call), 0)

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


if __name__ == "__main__":
    unittest.main()

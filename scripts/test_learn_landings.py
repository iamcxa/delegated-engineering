import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = ROOT / "workflows" / "learn" / "workflow" / "README.md"
SKILL = ROOT / "workflows" / "learn" / "skills" / "learn" / "SKILL.md"
TEST_COMMAND = "python3 -B -m unittest discover -s scripts -p 'test_*.py'"


def section(text, heading):
    match = re.search(rf"^## {re.escape(heading)}\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    return match.group(1) if match else None


def one_proposed_change():
    text = SKILL.read_text(encoding="utf-8")
    body = section(text, "One proposed change (first officer)")
    assert body is not None, "the skill has no 'One proposed change' section"
    return body


class SkillFollowsThePageLandings(unittest.TestCase):
    def test_page_names_the_landings_the_skill_must_follow(self):
        page = section(PAGE.read_text(encoding="utf-8"), "Where a change lands")
        self.assertIsNotNone(page, "the page has no 'Where a change lands' section")
        for needle in ("AGENTS.md", "CLAUDE.md", "plugin.json", "delegated-engineering", "Question",
                       "pull request", "fork", TEST_COMMAND, "issue"):
            self.assertIn(needle, page)

    def test_skill_follows_both_landings(self):
        body = one_proposed_change()
        self.assertIn("Where a change lands", body, "the skill must point at the page's section")
        for needle, why in (
            ("AGENTS.md", "own-files landing"),
            ("CLAUDE.md", "own-files landing"),
            (".claude-plugin/plugin.json", "the plugin-repository test"),
            ("Question", "the Captain's word before anything is opened"),
            ("pull request", "upstream landing"),
            ("fork", "upstream landing from a fork"),
            (TEST_COMMAND, "the standard test command"),
            ("issue", "the issue fallback"),
        ):
            with self.subTest(why=why, needle=needle):
                self.assertIn(needle, body)

    def test_skill_does_not_forbid_the_upstream_landing(self):
        body = one_proposed_change()
        self.assertNotRegex(body, r"(?i)never open a pull request|never open an issue")


if __name__ == "__main__":
    unittest.main()

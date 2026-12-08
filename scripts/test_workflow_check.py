import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import workflow_check  # noqa: E402

REPO = HERE.parent
HANDOFF = "First officer: hand the orchestration of the project's `docs/demo` workflow to `spacedock:first-officer`."

PAGE = """---
entity-type: thing
stages:
  defaults:
    concurrency: 1
    worktree: {default}
  states:
    - name: open
      initial: true
    - name: work
      fresh: true
    - name: close
      terminal: true
---

# Page
"""


class Fixture:
    def __init__(self, default="false", line="Stage skills: work delegated-engineering:worker", listed=True):
        self.root = Path(tempfile.mkdtemp())
        (self.root / ".claude-plugin").mkdir()
        skills = ["./workflows/demo/skills/"] if listed else []
        (self.root / ".claude-plugin/plugin.json").write_text(json.dumps({"skills": skills}))
        page = self.root / "workflows/demo/workflow/README.md"
        page.parent.mkdir(parents=True)
        page.write_text(PAGE.format(default=default))
        for skill, text in (("demo", f"Invocation: `delegated-engineering:demo`\n\n{line}\n\n{HANDOFF}\n"), ("worker", "x\n")):
            path = self.root / f"workflows/demo/skills/{skill}/SKILL.md"
            path.parent.mkdir(parents=True)
            path.write_text(text)

    def problems(self):
        return workflow_check.check(self.root)

    def close(self):
        shutil.rmtree(self.root)


class WorkflowCheckTest(unittest.TestCase):
    def run_fixture(self, **kwargs):
        fixture = Fixture(**kwargs)
        self.addCleanup(fixture.close)
        return fixture

    def test_this_repository_passes(self):
        result = subprocess.run([sys.executable, "-B", str(HERE / "workflow_check.py")], capture_output=True, text=True)
        self.assertEqual((result.returncode, result.stdout), (0, "ok\n"))

    def test_complete_workflow_passes(self):
        self.assertEqual(self.run_fixture().problems(), [])

    def test_missing_engage_skill(self):
        fixture = self.run_fixture()
        shutil.rmtree(fixture.root / "workflows/demo/skills/demo")
        self.assertEqual(fixture.problems(), ["demo: no engage skill workflows/demo/skills/demo/SKILL.md"])

    def test_missing_stage_skills_line(self):
        self.assertEqual(self.run_fixture(line="").problems(), ["demo: the engage skill has no `Stage skills:` line"])

    def test_dispatched_stage_not_mapped(self):
        self.assertEqual(self.run_fixture(line="Stage skills: other delegated-engineering:worker").problems(),
                         ["demo: dispatched stage `work` has no skill on the `Stage skills:` line"])

    def test_named_skill_missing(self):
        self.assertEqual(self.run_fixture(line="Stage skills: work delegated-engineering:ghost").problems(),
                         ["demo: stage `work` names delegated-engineering:ghost, which is in no skills folder the plugin manifest lists"])

    def test_none_with_dispatched_stage(self):
        self.assertEqual(self.run_fixture(line="Stage skills: none").problems(),
                         ["demo: `Stage skills: none` but these stages are dispatched: work"])

    def test_default_worktree_dispatches_every_live_stage(self):
        self.assertEqual(self.run_fixture(default="true").problems(),
                         ["demo: dispatched stage `open` has no skill on the `Stage skills:` line"])

    def test_skills_folder_not_in_manifest(self):
        self.assertEqual(self.run_fixture(listed=False).problems(),
                         ["demo: workflows/demo/skills/ is not listed in .claude-plugin/plugin.json",
                          "demo: stage `work` names delegated-engineering:worker, which is in no skills folder the plugin manifest lists"])

    def test_mapping_keys_in_any_order(self):
        fixture = self.run_fixture(line="Stage skills: none")
        page = fixture.root / "workflows/demo/workflow/README.md"
        page.write_text(page.read_text().replace("    - name: work\n      fresh: true", "    - fresh: true\n      name: work"))
        self.assertEqual(fixture.problems(), ["demo: `Stage skills: none` but these stages are dispatched: work"])

    def test_quoted_name_with_comment(self):
        fixture = self.run_fixture(line="Stage skills: none")
        page = fixture.root / "workflows/demo/workflow/README.md"
        page.write_text(page.read_text().replace("- name: work", '- name: "work" # dispatched'))
        self.assertEqual(fixture.problems(), ["demo: `Stage skills: none` but these stages are dispatched: work"])

    def test_skill_outside_listed_folders_does_not_count(self):
        fixture = self.run_fixture()
        moved = fixture.root / "unlisted/skills/worker"
        moved.parent.mkdir(parents=True)
        (fixture.root / "workflows/demo/skills/worker").rename(moved)
        self.assertEqual(fixture.problems(), [
            "demo: stage `work` names delegated-engineering:worker, which is in no skills folder the plugin manifest lists"])

    def test_engage_skill_without_handoff(self):
        fixture = self.run_fixture()
        skill = fixture.root / "workflows/demo/skills/demo/SKILL.md"
        skill.write_text(skill.read_text().replace(HANDOFF, ""))
        self.assertEqual(fixture.problems(), [
            "demo: the engage skill has no `First officer:` line handing `docs/demo` to `spacedock:first-officer`"])
        skill.write_text(skill.read_text() + HANDOFF.replace("docs/demo", "docs/dev"))
        self.assertEqual(len(fixture.problems()), 1)

    def test_unreadable_stages(self):
        fixture = self.run_fixture()
        page = fixture.root / "workflows/demo/workflow/README.md"
        for broken in ("stages: [", "stages: wrong"):
            page.write_text(PAGE.format(default="false").replace("stages:", broken, 1).split("  defaults")[0] + "\n---\n")
            self.assertEqual(fixture.problems(), [
                "demo: the workflow page's frontmatter has no readable `stages:` with `states:`"], broken)
        page.write_text("# no frontmatter\n")
        self.assertEqual(fixture.problems(), [
            "demo: the workflow page's frontmatter has no readable `stages:` with `states:`"])

    def test_stage_skills_line_with_no_dispatched_stage(self):
        fixture = self.run_fixture(line="Stage skills: bogus delegated-engineering:ghost")
        page = fixture.root / "workflows/demo/workflow/README.md"
        page.write_text(page.read_text().replace("      fresh: true\n", ""))
        self.assertEqual(fixture.problems(), [
            "demo: stage `bogus` names delegated-engineering:ghost, which is in no skills folder the plugin manifest lists"])
        fixture = self.run_fixture(line="Stage skills: whatever")
        page = fixture.root / "workflows/demo/workflow/README.md"
        page.write_text(page.read_text().replace("      fresh: true\n", ""))
        self.assertEqual(fixture.problems(), ["demo: the `Stage skills:` line maps no stage and is not `none`"])

    def test_stage_pointing_at_the_engage_skill(self):
        self.assertEqual(self.run_fixture(line="Stage skills: work delegated-engineering:demo").problems(),
                         ["demo: stage `work` names the engage skill itself, not a stage skill"])


if __name__ == "__main__":
    unittest.main()

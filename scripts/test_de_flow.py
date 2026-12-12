import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DE = ROOT / "bin" / "de"

DEV = """---
entity-type: task
stages:
  defaults:
    concurrency: 2
    worktree: false
  states:
    - name: scope
      initial: true
      gate: true
    - name: build
      worktree: true
    - name: verify
      fresh: true
      feedback-to: build
      rounds: 2
      on-limit: ask
      models: [a, 'b c']
    - name: done
      terminal: true
---
# dev
"""

REVIEW = """---
stages:
  defaults:
    concurrency: 1
  states:
    - name: intake
    - name: review
    - name: repair
  transitions:
    - from: review
      to: repair
      label: findings to fix
    - from: repair
      to: review
---
"""


def run(cwd, *args):
    return subprocess.run([sys.executable, "-B", str(DE), *args], cwd=cwd,
                          capture_output=True, text=True, timeout=30)


class FlowShow(unittest.TestCase):
    def project(self, **pages):
        scratch = tempfile.TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        root = Path(scratch.name)
        for name, text in pages.items():
            (root / "docs" / name).mkdir(parents=True)
            (root / "docs" / name / "README.md").write_text(text)
        return root

    def test_empty_folder(self):
        root = self.project()
        text = run(root, "flow", "show")
        self.assertEqual((text.returncode, text.stdout, text.stderr), (0, "no workflow under docs/\n", ""))
        data = run(root, "flow", "show", "--json")
        self.assertEqual(data.returncode, 0)
        self.assertEqual(json.loads(data.stdout), {"workflows": []})

    def test_page_without_stages_is_skipped(self):
        root = self.project(notes="---\ntitle: x\n---\n")
        self.assertEqual(run(root, "flow", "show").stdout, "no workflow under docs/\n")

    def test_text_blocks(self):
        root = self.project(dev=DEV, review=REVIEW)
        result = run(root, "flow", "show")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.count("\n\n"), 1)
        self.assertEqual(result.stdout.count(" -> "), 3 + 1 + 2 + 2)
        self.assertEqual(result.stdout.count("feedback-to\n"), 1)
        self.assertEqual(result.stdout.count("transition"), 2)
        self.assertIn("dev (docs/dev/README.md)", result.stdout)
        self.assertIn("verify  fresh=true feedback-to=build", result.stdout)
        self.assertIn('review -> repair  transition  "findings to fix"', result.stdout)
        self.assertLess(result.stdout.index("dev ("), result.stdout.index("review ("))

    def test_json_shape(self):
        root = self.project(dev=DEV, review=REVIEW)
        data = json.loads(run(root, "flow", "show", "--json").stdout)
        dev, review = data["workflows"]
        self.assertEqual((dev["name"], dev["path"]), ("dev", "docs/dev/README.md"))
        self.assertEqual([s["name"] for s in dev["stages"]], ["scope", "build", "verify", "done"])
        self.assertEqual(dev["stages"][0], {"name": "scope", "initial": True, "gate": True})
        self.assertEqual(dev["lines"], [
            {"from": "scope", "to": "build", "kind": "order"},
            {"from": "build", "to": "verify", "kind": "order"},
            {"from": "verify", "to": "done", "kind": "order"},
            {"from": "verify", "to": "build", "kind": "feedback-to"}])
        self.assertEqual(review["lines"][-2:], [
            {"from": "review", "to": "repair", "kind": "transition", "label": "findings to fix"},
            {"from": "repair", "to": "review", "kind": "transition"}])

    def test_unknown_fields_are_carried(self):
        root = self.project(dev=DEV)
        verify = json.loads(run(root, "flow", "show", "--json").stdout)["workflows"][0]["stages"][2]
        self.assertEqual((verify["rounds"], verify["on-limit"], verify["models"]), (2, "ask", ["a", "b c"]))
        text = run(root, "flow", "show").stdout
        self.assertIn("rounds=2", text)
        self.assertIn("on-limit=ask", text)

    def test_unknown_line_refuses_without_partial_output(self):
        bad = DEV.replace("    - name: build\n", "    - name: build\n      note: {a: b}\n")
        root = self.project(dev=bad, review=REVIEW)
        for args in (("flow", "show"), ("flow", "show", "--json")):
            result = run(root, *args)
            self.assertEqual((result.returncode, result.stdout), (2, ""))
            self.assertEqual(result.stderr, "docs/dev/README.md:12:       note: {a: b}\n")

    def test_structure_errors_refuse(self):
        for old, new in (("  states:\n", "  stats:\n"),
                         ("    - name: build\n", "    - nam: build\n"),
                         ("      gate: true\n", "      gate true\n")):
            with self.subTest(new=new):
                root = self.project(dev=DEV.replace(old, new, 1))
                result = run(root, "flow", "show")
                self.assertEqual((result.returncode, result.stdout), (2, ""))
                self.assertIn("docs/dev/README.md:", result.stderr)

    def test_root_argument(self):
        root = self.project(dev=DEV)
        self.assertEqual(run(ROOT, "flow", "show", str(root)).stdout, run(root, "flow", "show").stdout)

    def test_help(self):
        for args in (("flow", "--help"), ("flow",)):
            result = run(ROOT, *args)
            self.assertEqual(result.returncode, 0)
            for word in ("docs/*/README.md", "--json", "Exit codes", "feedback-to", "2 a page"):
                self.assertIn(word, result.stdout)
        self.assertIn("flow show", run(ROOT, "--help").stdout)

    def test_unknown_flow_subcommand(self):
        self.assertEqual(run(ROOT, "flow", "nope").returncode, 1)

    def refused(self, text, line, **kw):
        root = self.project(p=text)
        for args in (("flow", "show"), ("flow", "show", "--json")):
            result = run(root, *args)
            self.assertEqual((result.returncode, result.stdout), (2, ""), text)
            self.assertTrue(result.stderr.startswith(f"docs/p/README.md:{line}:"), result.stderr)

    def page(self, body, tail="---\n"):
        return "---\nstages:\n  defaults:\n    concurrency: 1\n  states:\n" + body + tail

    def only(self, text):
        root = self.project(p=text)
        result = run(root, "flow", "show", "--json")
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)["workflows"]

    def test_tab_before_entry_or_property_is_refused(self):
        self.refused(self.page("    - name: a\n\t- name: b\n"), 7)
        self.refused(self.page("    - name: a\n    - name: b\n\tfeedback-to: a\n"), 8)

    def test_stray_unindented_line_in_block_is_refused(self):
        self.refused(self.page("    - name: a\nstray\n    - name: b\n"), 7)

    def test_block_ends_at_a_top_level_key(self):
        flows = self.only(self.page("    - name: a\n", "other: 1\n---\n"))
        self.assertEqual([s["name"] for s in flows[0]["stages"]], ["a"])

    def test_stages_block_is_validated(self):
        self.assertEqual(self.only(self.page("").replace("  states:\n", "  states: []\n"))[0]["stages"], [])
        self.refused("---\nstages:\n  defaults:\n    concurrency: 1\n---\n", 2)
        self.refused(self.page(""), 5)
        self.refused("---\nstages: false\n---\n", 2)
        self.refused(self.page("    - name: a\n", "  states:\n    - name: b\n---\n"), 7)
        self.refused(self.page("    - name: a\n", "  defaults:\n    x: 1\n---\n"), 7)
        self.refused(self.page("    - name: a\n      gate: true\n      gate: false\n"), 8)
        self.refused(self.page("    - name: a\n    - gate: true\n"), 7)

    def test_scalars_are_parsed_or_refused(self):
        stage = self.only(self.page("    - name: a\n      n: 1.5\n      q: \"x\\\"y\\nz\"\n      r: 'it''s'\n"
                                    "      l: [\"a,b\", c]\n"))[0]["stages"][0]
        self.assertEqual((stage["n"], stage["q"], stage["r"], stage["l"]), (1.5, 'x"y\nz', "it's", ["a,b", "c"]))
        for value in ("[a,, b]", "[a,]", '"bad\\q"', '"open'):
            with self.subTest(value=value):
                self.refused(self.page(f"    - name: a\n      k: {value}\n"), 7)

    def test_closing_line_at_end_of_file_and_crlf(self):
        flows = self.only(self.page("    - name: a\n", "---"))
        self.assertEqual(len(flows), 1)
        crlf = self.page("    - name: a\n    - name: b\n      feedback-to: a\n").replace("\n", "\r\n")
        root = self.project(p=crlf)
        (root / "docs/p/README.md").write_bytes(crlf.encode())
        flows = json.loads(run(root, "flow", "show", "--json").stdout)["workflows"]
        self.assertEqual(flows[0]["lines"][-1], {"from": "b", "to": "a", "kind": "feedback-to"})

    def test_help_names_unquoted_text(self):
        self.assertIn("head is pinned", run(ROOT, "flow", "--help").stdout)


if __name__ == "__main__":
    unittest.main()

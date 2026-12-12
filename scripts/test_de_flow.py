import contextlib
import importlib.util
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
DE = ROOT / "bin" / "de"
spec = importlib.util.spec_from_file_location("de_flow", ROOT / "bin" / "de_flow.py")
de_flow = importlib.util.module_from_spec(spec)
spec.loader.exec_module(de_flow)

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
        self.assertEqual(run(root, "flow", "show").stdout.split(), ["no", "workflow", "under", "docs/"])

    def test_text_blocks(self):
        root = self.project(dev=DEV, review=REVIEW)
        result = run(root, "flow", "show")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.count("\n\n"), 1)
        self.assertEqual(result.stdout.count(" -> "), 3 + 1 + 2 + 2)
        self.assertEqual(result.stdout.count("feedback-to\n"), 1)
        self.assertEqual(result.stdout.count("transition"), 2)
        rows = [row.split() for row in result.stdout.splitlines()]
        self.assertIn(["dev", "(docs/dev/README.md)"], rows)
        self.assertIn(["verify", "fresh=true", "feedback-to=build"], [row[:3] for row in rows])
        self.assertIn(["review", "->", "repair", "transition", '"findings', "to", 'fix"'], rows)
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
            self.assertEqual(len(result.stderr.splitlines()), 1)
            location, number, text = result.stderr.rstrip("\n").split(":", 2)
            self.assertEqual((location, number), ("docs/dev/README.md", "12"))
            self.assertEqual(text.strip(), " ".join(["note:", "{a:", "b}"]))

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
        there = run(ROOT, "flow", "show", str(root))
        here = run(root, "flow", "show")
        self.assertEqual((there.returncode, here.returncode), (0, 0))
        self.assertEqual(there.stdout.split()[:2], ["dev", "(docs/dev/README.md)"])
        self.assertEqual(there.stdout, here.stdout)

    def test_help(self):
        for args in (("flow", "--help"), ("flow",)):
            result = run(ROOT, *args)
            self.assertEqual(result.returncode, 0)
            for word in ("docs/*/README.md", "--json", "Exit codes", "feedback-to", "2 a page"):
                self.assertIn(word, result.stdout)
        self.assertIn(["flow", "show"], [row.split() for row in run(ROOT, "--help").stdout.splitlines()])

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
        self.refused(self.page("    - name: aa\n\t- name: bb\n"), 7)
        self.refused(self.page("    - name: aa\n    - name: bb\n\tfeedback-to: aa\n"), 8)

    def test_stray_unindented_line_in_block_is_refused(self):
        self.refused(self.page("    - name: aa\nstray\n    - name: bb\n"), 7)

    def test_block_ends_at_a_top_level_key(self):
        flows = self.only(self.page("    - name: aa\n", "other: 1\n---\n"))
        self.assertEqual([s["name"] for s in flows[0]["stages"]], ["aa"])

    def test_stages_block_is_validated(self):
        self.assertEqual(self.only(self.page("").replace("  states:\n", "  states: []\n"))[0]["stages"], [])
        self.refused("---\nstages:\n  defaults:\n    concurrency: 1\n---\n", 2)
        self.refused(self.page(""), 5)
        self.refused("---\nstages: false\n---\n", 2)
        self.refused(self.page("    - name: aa\n", "  states:\n    - name: bb\n---\n"), 7)
        self.refused(self.page("    - name: aa\n", "  defaults:\n    x: 1\n---\n"), 7)
        self.refused(self.page("    - name: aa\n      gate: true\n      gate: false\n"), 8)
        self.refused(self.page("    - name: aa\n    - gate: true\n"), 7)

    def test_scalars_are_parsed_or_refused(self):
        stage = self.only(self.page("    - name: aa\n      n: 1.5\n      q: \"x\\\"y\\nz\"\n      r: 'it''s'\n"
                                    "      l: [\"a,b\", c]\n"))[0]["stages"][0]
        self.assertEqual((stage["n"], stage["q"], stage["r"], stage["l"]), (1.5, 'x"y\nz', "it's", ["a,b", "c"]))
        for value in ("[a,, b]", "[a,]", '"bad\\q"', '"open'):
            with self.subTest(value=value):
                self.refused(self.page(f"    - name: aa\n      k: {value}\n"), 7)

    def test_closing_line_at_end_of_file_and_crlf(self):
        flows = self.only(self.page("    - name: aa\n", "---"))
        self.assertEqual(len(flows), 1)
        crlf = self.page("    - name: aa\n    - name: bb\n      feedback-to: aa\n").replace("\n", "\r\n")
        root = self.project(p=crlf)
        (root / "docs/p/README.md").write_bytes(crlf.encode())
        flows = json.loads(run(root, "flow", "show", "--json").stdout)["workflows"]
        self.assertEqual(flows[0]["lines"][-1], {"from": "bb", "to": "aa", "kind": "feedback-to"})

    def test_help_names_unquoted_text(self):
        words = run(ROOT, "flow", "--help").stdout.split()
        phrase = ["(label:", "the", "head", "is", "pinned);"]
        self.assertIn(phrase, [words[i:i + len(phrase)] for i in range(len(words))])

    ODD = ["+1.5", "1.0e+3", "1e3", "-1e-3", "0x1F", "0o17", "017", "00", ".5", "5.", ".inf", "-.inf", ".nan",
           "2026-12-12", "12:30", "a: b", "x # y", "&anchor", "*alias", "!tag", "|", ">", "{a: b}", "null", "~",
           "Yes", "NO", "on", "Off", "y", "N", "True", "NaN", "inf", "1" + "0" * 400 + ".5", "-", "1_000", "a,b",
           "[a, [b]]", "[a, ]", "9x", "é"]

    def test_odd_scalars_are_refused(self):
        for value in self.ODD:
            with self.subTest(value=value):
                self.refused(self.page(f"    - name: aa\n      k: {value}\n"), 7)

    def test_accepted_unquoted_values(self):
        stage = self.only(self.page("    - name: aa\n      a: 0\n      b: -12\n      c: 0.5\n      d: -3.25\n"
                                    "      e: the head is pinned\n      f: x_1.y/z-w\n      g: [a b, 2, 'q']\n"))[0]["stages"][0]
        self.assertEqual([stage[k] for k in "abcdefg"], [0, -12, 0.5, -3.25, "the head is pinned", "x_1.y/z-w", ["a b", 2, "q"]])

    def test_text_form_is_unambiguous(self):
        page = self.page('    - name: aa\n      k: ["a, b"]\n      m: [a, b]\n      n: "x\\ny"\n      t: "true"\n      u: "12"\n'
                         '      v: the head\n  transitions:\n    - from: aa\n      to: aa\n      label: "two\\nlines"\n')
        out = run(self.project(p=page), "flow", "show").stdout
        for expect in ('k=["a, b"]', 'm=["a", "b"]', 'n="x\\ny"', 't="true"', 'u="12"', 'v="the head"',
                       'transition  "two\\nlines"'):
            self.assertIn(expect, out)
        self.assertEqual(len([l for l in out.splitlines() if l.startswith("    aa  ")]), 1)

    def test_json_is_strict(self):
        text = self.project(p=self.page("    - name: aa\n      k: 1.5\n"))
        out = run(text, "flow", "show", "--json").stdout
        json.loads(out, parse_constant=lambda c: self.fail(c))

    def test_stage_names_are_constrained(self):
        for name in ("A", "a", "-a", "a-", "a b", "1.5", "a_b", "true"):
            with self.subTest(name=name):
                self.refused(self.page(f"    - name: {name}\n"), 6)
        self.assertTrue(self.only(self.page("    - name: a1-b2\n")))

    def test_defaults_are_optional_and_missing_states_is_reported_at_stages(self):
        flows = self.only("---\nstages:\n  states:\n    - name: aa\n---\n")
        self.assertEqual(flows[0]["stages"], [{"name": "aa"}])
        self.refused("---\ntitle: x\nstages:\n  defaults:\n    concurrency: 1\n---\n", 3)
        result = run(self.project(p="---\ntitle: x\nstages:\n  defaults:\n    concurrency: 1\n---\n"), "flow", "show")
        self.assertEqual(result.stderr.split(), ["docs/p/README.md:3:", "stages:"])

    def test_decimal_that_changes_value_is_refused(self):
        for value in ("9007199254740993.0", "0." + "0" * 400 + "1", "0.1000000000000000055511151231257827"):
            with self.subTest(value=value):
                self.refused(self.page(f"    - name: aa\n      k: {value}\n"), 7)
        self.assertEqual(self.only(self.page("    - name: aa\n      k: 0.1\n"))[0]["stages"][0]["k"], 0.1)

    def test_key_needs_a_space_after_the_colon(self):
        self.refused(self.page("    - name:aa\n"), 6)
        self.refused(self.page("    - name: aa\n      initial:true\n"), 7)
        self.refused("---\nstages:\n  defaults:\n    concurrency:1\n  states:\n    - name: aa\n---\n", 4)

    def test_adjacent_fences_end_the_frontmatter(self):
        root = self.project(p="---\n---\nbody\nstages:\n  states:\n    - name: aa\n---\n")
        self.assertEqual(json.loads(run(root, "flow", "show", "--json").stdout), {"workflows": []})

    @unittest.skipIf(hasattr(os, "geteuid") and os.geteuid() == 0, "root reads everything")
    def test_unreadable_folder_refuses_without_partial_output(self):
        root = self.project(dev=DEV, review=REVIEW)
        folder = root / "docs" / "review"
        folder.chmod(0)
        self.addCleanup(folder.chmod, 0o755)
        for args in (("flow", "show"), ("flow", "show", "--json")):
            result = run(root, *args)
            self.assertEqual((result.returncode, result.stdout), (2, ""))
            self.assertEqual(result.stderr.split()[:2], ["cannot", "read"])

    def test_folder_without_readme_is_skipped(self):
        root = self.project(dev=DEV)
        (root / "docs" / "empty").mkdir()
        (root / "docs" / "file.txt").write_text("x")
        self.assertEqual(len(json.loads(run(root, "flow", "show", "--json").stdout)["workflows"]), 1)

    def test_line_endpoints_are_quoted_in_text(self):
        page = self.page('    - name: aa\n      feedback-to: "x\\ny"\n  transitions:\n    - from: "p\\nq"\n      to: aa\n')
        root = self.project(p=page)
        out = run(root, "flow", "show").stdout
        rows = [row.split() for row in out.splitlines()]
        self.assertIn(["aa", "->", '"x\\ny"', "feedback-to"], rows)
        self.assertIn(['"p\\nq"', "->", "aa", "transition"], rows)
        data = json.loads(run(root, "flow", "show", "--json").stdout)["workflows"][0]["lines"]
        self.assertEqual([l["to"] for l in data][0], "x\ny")

    def test_line_number_ignores_unicode_line_separators(self):
        self.refused(self.page("    - name: aa\n      note: \"a\u2028b\"\n    - name: bb\n      k: +1\n"), 9)

    def refuses_in_process(self, root):
        for args in ([str(root)], ["--json", str(root)]):
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = de_flow.flow_show(ROOT, args)
            self.assertEqual((code, out.getvalue()), (2, ""))

    def test_unreadable_docs_refuses_whatever_the_python_version(self):
        root = self.project(dev=DEV)
        with patch("os.scandir", side_effect=PermissionError("denied")):
            self.refuses_in_process(root)

    def test_unreadable_readme_refuses_whatever_the_python_version(self):
        root = self.project(dev=DEV, review=REVIEW)
        real = Path.read_text

        def read_text(path, *args, **kwargs):
            if path.parent.name == "review":
                raise PermissionError("denied")
            return real(path, *args, **kwargs)

        with patch.object(Path, "read_text", read_text):
            self.refuses_in_process(root)


if __name__ == "__main__":
    unittest.main()

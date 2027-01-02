import contextlib
import difflib
import hashlib
import importlib.util
import io
import json
import os
import re
import shlex
import shutil
import signal
import stat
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

    def test_keep_going_lists_the_readable_pages_and_names_the_refused_one(self):
        bad = DEV.replace("    - name: build\n", "    - name: build\n      note: {a: b}\n")
        root = self.project(dev=DEV, learn=bad, review=REVIEW)
        clean = self.project(dev=DEV, review=REVIEW)
        stopped = run(root, "flow", "show", "--json")
        self.assertEqual((stopped.returncode, stopped.stdout), (2, ""))
        kept = run(root, "flow", "show", "--json", "--keep-going")
        self.assertEqual((kept.returncode, kept.stderr), (0, ""))
        listed = json.loads(kept.stdout)
        self.assertEqual(json.dumps(listed["workflows"]), json.dumps(json.loads(run(clean, "flow", "show", "--json").stdout)["workflows"]))
        self.assertEqual(listed["unreadable"], [{"path": "docs/learn/README.md", "line": stopped.stderr.rstrip("\n")}])
        text = run(root, "flow", "show", "--keep-going")
        self.assertEqual((text.returncode, text.stdout, text.stderr), (0, run(clean, "flow", "show").stdout, stopped.stderr))
        self.assertEqual(json.loads(run(clean, "flow", "show", "--json", "--keep-going").stdout)["unreadable"], [])

    def test_a_wrong_option_names_keep_going_only_when_it_was_given(self):
        root = self.project(dev=DEV)
        plain = run(root, "flow", "show", "--bad")
        flagged = run(root, "flow", "show", "--keep-going", "--bad")
        self.assertEqual((plain.returncode, plain.stdout, flagged.returncode, flagged.stdout), (2, "", 2, ""))
        self.assertEqual(plain.stderr, flagged.stderr.replace("[--keep-going] ", ""))
        self.assertEqual(["--keep-going" in text for text in (plain.stderr, flagged.stderr)], [False, True])

    def test_keep_going_lists_a_page_that_cannot_be_opened_or_decoded(self):
        clean = self.project(dev=DEV, review=REVIEW)
        wanted = json.loads(run(clean, "flow", "show", "--json").stdout)["workflows"]

        def locked(page):
            page.chmod(0)
            self.addCleanup(page.chmod, 0o644)

        def undecodable(page):
            page.write_bytes(b"---\nstages:\n  states:\n    - name: \xff\n---\n")

        for label, spoil in (("locked", locked), ("undecodable", undecodable)):
            with self.subTest(label):
                root = self.project(dev=DEV, learn=DEV, review=REVIEW)
                spoil(root / "docs" / "learn" / "README.md")
                if label == "locked" and os.access(root / "docs" / "learn" / "README.md", os.R_OK):
                    self.skipTest("this user reads a page with no permission bits")
                stopped = run(root, "flow", "show", "--json")
                self.assertEqual((stopped.returncode, stopped.stdout), (2, ""))
                reason = stopped.stderr.rstrip("\n")
                self.assertTrue(reason)
                kept = run(root, "flow", "show", "--json", "--keep-going")
                self.assertEqual((kept.returncode, kept.stderr), (0, ""))
                listed = json.loads(kept.stdout)
                self.assertEqual(listed["workflows"], wanted)
                self.assertEqual(listed["unreadable"], [{"path": "docs/learn/README.md", "line": reason}])
                text = run(root, "flow", "show", "--keep-going")
                self.assertEqual((text.returncode, text.stdout, text.stderr),
                                 (0, run(clean, "flow", "show").stdout, stopped.stderr))

    def test_text_keeps_a_stored_tell_field_and_json_carries_the_message(self):
        stored = DEV.replace("      feedback-to: build\n", "      feedback-to: build\n      tell: original\n")
        root = self.project(dev=stored + "\n### `verify`\n\n- **feedback-to:** `build`: written\n")
        plain = self.project(dev=stored)
        rows = [row.split() for row in run(root, "flow", "show").stdout.splitlines()]
        self.assertIn("tell=original", next(row for row in rows if row[:1] == ["verify"]))
        self.assertEqual(run(root, "flow", "show").stdout, run(plain, "flow", "show").stdout)
        shown = lambda where, *flag: json.loads(run(where, "flow", "show", "--json", *flag).stdout)["workflows"][0]["stages"][2].get("tell")
        self.assertEqual((shown(root), shown(plain)), ("original", "original"))
        self.assertEqual((shown(root, "--keep-going"), shown(plain, "--keep-going")), ("written", None))

    def test_keep_going_json_carries_tell_only_from_a_written_bullet(self):
        section = "\n### `verify`\n\n- **feedback-to:** "
        default = "`build`: work rejected at `verify` goes back here."
        for stored in ("original", "2"):
            field = DEV.replace("      feedback-to: build\n", f"      feedback-to: build\n      tell: {stored}\n")
            pages = {"none": field, "default": field + section + default + "\n", "written": field + section + "`build`: written\n"}
            root = self.project(review=REVIEW, **pages)
            kept = run(root, "flow", "show", "--json", "--keep-going")
            self.assertEqual((kept.returncode, kept.stderr), (0, ""))
            listed = json.loads(kept.stdout)
            self.assertEqual([flow["name"] for flow in listed["workflows"]], ["default", "none", "review", "written"])
            tells = {flow["name"]: flow["stages"][2].get("tell") for flow in listed["workflows"] if flow["name"] != "review"}
            self.assertEqual(tells, {"none": None, "default": None, "written": "written"}, stored)
            legacy = json.loads(run(root, "flow", "show", "--json").stdout)["workflows"]
            raw = int(stored) if stored.isdigit() else stored
            self.assertEqual([flow["stages"][2]["tell"] for flow in legacy if flow["name"] != "review"], [raw, raw, raw])
            self.assertEqual(run(root, "flow", "show").stdout.count(f"tell={stored}"), 3)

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


NODE_BIN = tempfile.TemporaryDirectory()
Path(NODE_BIN.name, "node").symlink_to(shutil.which("node"))
NO_SPACEDOCK = {**os.environ, "PATH": NODE_BIN.name}
IS_ROOT = hasattr(os, "geteuid") and os.geteuid() == 0


def run_bare(cwd, *args):
    return subprocess.run([sys.executable, "-B", str(DE), *args], cwd=cwd, env=NO_SPACEDOCK,
                          capture_output=True, text=True, timeout=30)


def tree(root):
    out = []
    for folder, dirs, files in os.walk(root):
        for name in sorted(dirs + files):
            path = os.path.join(folder, name)
            info = os.lstat(path)
            digest = None
            if stat.S_ISREG(info.st_mode):
                try:
                    digest = hashlib.sha256(Path(path).read_bytes()).hexdigest()
                except OSError:
                    digest = "unreadable"
            out.append((os.path.relpath(path, root), info.st_mode, digest))
    return sorted(out)


def stages(root, name="release"):
    flows = json.loads(run(root, "flow", "show", "--json").stdout)["workflows"]
    return next(flow for flow in flows if flow["name"] == name)


class FlowWrite(unittest.TestCase):
    def scratch(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        return Path(folder.name)

    def ok(self, root, *args, runner=run_bare):
        result = runner(root, *args)
        self.assertEqual((result.returncode, result.stderr), (0, ""), args)
        return result

    def built(self, runner=run_bare):
        root = self.scratch()
        self.ok(root, "flow", "add", "release", runner=runner)
        self.ok(root, "flow", "stage", "add", "release", "check", runner=runner)
        self.ok(root, "flow", "loop", "release", "check", "--back-to", "start", "--rounds", "2",
                "--on-limit", "ask", "--tell", "fix the failed checks and send it back", runner=runner)
        return root

    def page(self, root, name="release"):
        return root / "docs" / name / "README.md"

    def refused(self, root, *args):
        before = tree(root)
        result = run_bare(root, *args)
        self.assertEqual((result.returncode, result.stdout), (2, ""), args)
        self.assertEqual(len(result.stderr.splitlines()), 1, args)
        self.assertEqual(tree(root), before, args)

    def test_build_by_commands_alone(self):
        root = self.built()
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, result.stdout, result.stderr), (0, "ok\n", ""))
        flow = stages(root)
        self.assertEqual([s["name"] for s in flow["stages"]], ["start", "check", "done"])
        self.assertEqual(flow["stages"][1], {"name": "check", "feedback-to": "start", "rounds": 2, "on-limit": "ask",
                                             "tell": "fix the failed checks and send it back"})
        self.assertEqual([l for l in flow["lines"] if l["kind"] == "feedback-to"],
                         [{"from": "check", "to": "start", "kind": "feedback-to"}])

    @unittest.skipUnless(shutil.which("spacedock"), "spacedock is not installed")
    def test_spacedock_validates_the_built_page(self):
        root = self.built()
        done = subprocess.run(["spacedock", "status", "--validate", "--workflow-dir", "docs/release"],
                              cwd=root, capture_output=True, text=True, timeout=60)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "VALID"))
        self.assertEqual(run(root, "flow", "check", "release").stdout, "ok\n")

    def test_two_projects_give_the_same_bytes_and_a_rerun_changes_nothing(self):
        first, second = self.built(), self.built()
        self.assertEqual(self.page(first).read_bytes(), self.page(second).read_bytes())
        before = tree(first)
        again = ["flow", "loop", "release", "check", "--back-to", "start", "--rounds", "2",
                 "--on-limit", "ask", "--tell", "fix the failed checks and send it back"]
        self.ok(first, *again)
        self.ok(first, "flow", "loop", "release", "check", "--rounds", "2")
        self.assertEqual(tree(first), before)
        for args in (("flow", "add", "release"), ("flow", "stage", "add", "release", "check")):
            self.refused(first, *args)

    def test_loop_changes_a_value_and_keeps_a_hand_written_clause(self):
        root = self.built()
        page = self.page(root)
        text = page.read_text().replace("`ask`: when the returns are used up, stop and ask before any further return.",
                                        "`ask`: hand written")
        page.write_text(text)
        self.ok(root, "flow", "loop", "release", "check", "--on-limit", "ask")
        self.assertEqual(page.read_text(), text)
        self.ok(root, "flow", "loop", "release", "check", "--rounds", "3", "--on-limit", "close-rejected")
        self.assertEqual(stages(root)["stages"][1]["rounds"], 3)
        self.assertEqual(stages(root)["stages"][1]["on-limit"], "close-rejected")
        self.assertEqual(run_bare(root, "flow", "check", "release").stdout, "ok\n")
        self.assertEqual(len(page.read_text().splitlines()), len(text.splitlines()))

    def test_tell_rewrites_only_the_feedback_clause(self):
        root = self.built()
        before = self.page(root).read_text().splitlines()
        self.ok(root, "flow", "loop", "release", "check", "--tell", "send it back")
        after = self.page(root).read_text().splitlines()
        changed = [i for i, (a, b) in enumerate(zip(before, after)) if a != b]
        self.assertEqual((len(before), len(changed)), (len(after), 1))
        self.assertEqual(run_bare(root, "flow", "check", "release").stdout, "ok\n")

    def test_show_carries_the_message_of_the_feedback_clause(self):
        root = self.scratch()
        self.ok(root, "flow", "add", "release")
        for stage in ("build", "check"):
            self.ok(root, "flow", "stage", "add", "release", stage)

        def tells():
            shown = run_bare(root, "flow", "show", "--json")
            self.assertEqual((shown.returncode, shown.stderr), (0, ""))
            return {s["name"]: s.get("tell") for s in json.loads(shown.stdout)["workflows"][0]["stages"]}

        self.assertEqual(set(tells().values()), {None})
        first, second = 'fix what "check" found: all of it', "ask the builder first"
        self.ok(root, "flow", "loop", "release", "check", "--back-to", "build")
        self.assertEqual(set(tells().values()), {None})
        self.ok(root, "flow", "loop", "release", "check", "--tell", first)
        self.assertEqual(tells(), {"start": None, "build": None, "check": first, "done": None})
        text = run_bare(root, "flow", "show").stdout
        self.ok(root, "flow", "loop", "release", "check", "--tell", second)
        self.assertEqual(tells()["check"], second)
        self.assertEqual(run_bare(root, "flow", "show").stdout, text)
        page = self.page(root)
        whole = page.read_text()
        damaged = "by hand, no value"
        page.write_text(whole.replace("- **feedback-to:** `build`: " + second, "- **feedback-to:** " + damaged))
        self.assertEqual(tells()["check"], damaged)
        page.write_text(whole.replace("- **feedback-to:** `build`: " + second + "\n", ""))
        self.assertEqual(tells()["check"], None)

    def test_stage_add_places_stage_and_section(self):
        root = self.built()
        self.ok(root, "flow", "stage", "add", "release", "ship", "--after", "start")
        self.ok(root, "flow", "stage", "add", "release", "last")
        flow = stages(root)
        self.assertEqual([s["name"] for s in flow["stages"]], ["start", "ship", "check", "last", "done"])
        lines = self.page(root).read_text().splitlines()
        heads = [l for l in lines if l.startswith("### ")]
        self.assertEqual([h.strip("#` ") for h in heads], ["start", "ship", "check", "last", "done"])
        self.assertEqual(run_bare(root, "flow", "check", "release").stdout, "ok\n")

    def test_patch_on_a_copy_of_the_adopted_page_adds_lines_inside_one_stage(self):
        root = self.scratch()
        for name in ("dev", "review", "learn"):
            (root / "docs" / name).mkdir(parents=True)
            self.page(root, name).write_bytes((ROOT / "docs" / name / "README.md").read_bytes())
        adopted = self.page(root, "dev").read_bytes()
        original = adopted.replace(b"      rounds: 2\n      on-limit: rethink\n", b"")
        self.assertNotEqual(original, adopted)
        self.page(root, "dev").write_bytes(original)
        self.ok(root, "flow", "loop", "dev", "verify", "--rounds", "2", "--on-limit", "rethink")
        old = original.decode().split("\n")
        new = self.page(root, "dev").read_bytes().decode().split("\n")
        ops = [op for op in difflib.SequenceMatcher(None, old, new, autojunk=False).get_opcodes() if op[0] != "equal"]
        self.assertTrue(ops)
        self.assertEqual({op[0] for op in ops}, {"insert"})
        entry = next(i for i, l in enumerate(new) if l == "    - name: verify")
        entry_end = next(i for i in range(entry + 1, len(new)) if new[i].startswith("    - "))
        head = next(i for i, l in enumerate(new) if l == "### `verify`")
        head_end = next(i for i in range(head + 1, len(new)) if new[i].startswith("### "))
        for _, _, _, start, end in ops:
            self.assertTrue(entry < start and end <= entry_end or head < start and end <= head_end, (start, end))
        fields = stages(root, "dev")["stages"][2]
        self.assertEqual((fields["feedback-to"], fields["rounds"], fields["on-limit"]), ("build", 2, "rethink"))
        self.assertEqual(len(run_bare(root, "flow", "check", "dev").stdout.splitlines()), 1)

    @unittest.skipUnless(shutil.which("spacedock") and shutil.which("git"), "spacedock or git is absent")
    def test_spacedock_validates_the_patched_adopted_page(self):
        root = self.scratch()
        (root / "docs" / "dev").mkdir(parents=True)
        self.page(root, "dev").write_bytes((ROOT / "docs" / "dev" / "README.md").read_bytes())
        subprocess.run(["git", "init", "-q", "-b", "spacedock-state/dev", "docs/dev/.spacedock-state"],
                       cwd=root, check=True)
        self.ok(root, "flow", "loop", "dev", "verify", "--rounds", "2", "--on-limit", "ask")
        done = subprocess.run(["spacedock", "status", "--validate", "--workflow-dir", "docs/dev"],
                              cwd=root, capture_output=True, text=True, timeout=60)
        self.assertEqual((done.returncode, done.stdout.strip()), (0, "VALID"))

    def test_rethink_is_read_back_and_a_rerun_changes_nothing(self):
        root = self.built()
        args = ("flow", "loop", "release", "check", "--on-limit", "rethink")
        self.ok(root, *args)
        self.assertEqual(stages(root)["stages"][1]["on-limit"], "rethink")
        self.assertEqual(run_bare(root, "flow", "check", "release").returncode, 0)
        before = self.page(root).read_bytes()
        self.ok(root, *args)
        self.assertEqual(self.page(root).read_bytes(), before)

    @unittest.skipUnless(shutil.which("git"), "git is absent")
    def test_check_passes_every_freshly_written_page(self):
        root = self.scratch()
        (root / ".delegated-engineering.yaml").write_text("state: .spacedock-state\n", encoding="utf-8")
        written = run(root, "pages", "write", ".")
        self.assertEqual(written.returncode, 0, written.stderr)
        workflows = sorted(path.parent.name for path in root.glob("docs/*/README.md"))
        self.assertEqual(workflows, ["council", "dev", "learn", "plan", "review"])
        for name in workflows:
            subprocess.run(["git", "init", "-q", "-b", f"spacedock-state/{name}", f"docs/{name}/.spacedock-state"],
                           cwd=root, check=True)
        for name in workflows:
            with self.subTest(workflow=name):
                result = run(root, "flow", "check", name)
                self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_crlf_page_keeps_its_line_ends(self):
        root = self.built()
        page = self.page(root)
        page.write_bytes(page.read_bytes().replace(b"\n", b"\r\n"))
        self.ok(root, "flow", "stage", "add", "release", "ship", "--after", "start")
        self.ok(root, "flow", "loop", "release", "ship", "--back-to", "start", "--rounds", "1")
        raw = page.read_bytes()
        self.assertEqual((raw.count(b"\n"), raw.count(b"\r")), (raw.count(b"\r\n"), raw.count(b"\r\n")))
        self.assertEqual([s["name"] for s in stages(root)["stages"]], ["start", "ship", "check", "done"])

    def test_mixed_line_ends_are_refused(self):
        root = self.built()
        page = self.page(root)
        page.write_bytes(page.read_bytes().replace(b"\n", b"\r\n", 3))
        self.refused(root, "flow", "stage", "add", "release", "ship")

    def test_headings_inside_a_code_fence_are_not_sections(self):
        root = self.built()
        page = self.page(root)
        raw = page.read_bytes().decode()
        page.write_bytes(raw.replace("### `check`", "```\n### `check`\n```\n\n### `check`", 1).encode())
        self.ok(root, "flow", "loop", "release", "check", "--rounds", "5")
        self.assertEqual(stages(root)["stages"][1]["rounds"], 5)
        self.assertEqual(run_bare(root, "flow", "check", "release").stdout, "ok\n")

    def test_last_section_without_a_final_line_end(self):
        root = self.built()
        page = self.page(root)
        page.write_bytes(page.read_bytes().rstrip(b"\n"))
        self.ok(root, "flow", "stage", "add", "release", "ship")
        self.assertEqual([s["name"] for s in stages(root)["stages"]], ["start", "check", "ship", "done"])

    def test_refusals_write_nothing(self):
        root = self.built()
        cases = [("add", "Release"), ("add", "a"), ("add", "-x"), ("add", "a_b"), ("add", "release"),
                 ("add", "x", str(root / "nope")), ("stage", "add", "release", "Bad"), ("stage", "add", "release", "check"),
                 ("stage", "add", "release", "on"), ("stage", "add", "release", "1a"), ("stage", "add", "nope", "x"),
                 ("stage", "add", "release", "x", "--after", "done"), ("stage", "add", "release", "x", "--after", "nope"),
                 ("stage", "add", "release", "x", "--after"), ("stage", "add", "release", "x", "--bogus", "y"),
                 ("stage", "add", "release", "x", "--after", "start", "--after", "start"),
                 ("loop", "release", "check"), ("loop", "nope", "check", "--rounds", "1"),
                 ("loop", "release", "nope", "--rounds", "1"),
                 ("loop", "release", "check", "--back-to", "check"), ("loop", "release", "check", "--back-to", "done"),
                 ("loop", "release", "check", "--back-to", "nope"), ("loop", "release", "start", "--rounds", "1"),
                 ("loop", "release", "start", "--tell", "x"), ("loop", "release", "start", "--on-limit", "rethink"),
                 ("loop", "release", "start", "--back-to", "start"),
                 ("loop", "release", "check", "--tell", "two\nlines"), ("loop", "release", "check", "--tell", "a\u2028b"),
                 ("loop", "release", "check", "--tell", "  "), ("loop", "release", "check", "--on-limit", "stop"),
                 ("loop", "release", "check", "--on-limit", "Ask"), ("check", "nope"), ("check", "release", "a", "b")]
        for rounds in ("0", "-1", "1.5", "x", "", "\u0663", "01", " 2", "2 "):
            cases.append(("loop", "release", "check", "--rounds", rounds))
        for args in cases:
            with self.subTest(args=args):
                self.refused(root, "flow", *args)

    def test_refusals_on_a_page_that_does_not_fit(self):
        root = self.built()
        page = self.page(root)
        good = page.read_bytes()
        damaged = {
            "unknown line": good.replace(b"  states:\n", b"  states:\n    - name: aa\n      note: {a: b}\n", 1),
            "no section": good.replace(b"### `check`", b"### `chec`"),
            "two sections": good + b"\n### `check`\n\nagain\n",
        }
        for label, data in damaged.items():
            with self.subTest(label=label):
                page.write_bytes(data)
                self.refused(root, "flow", "loop", "release", "check", "--rounds", "9")
        page.write_bytes(good.replace(b"### `check`", b"### `chec`").replace(b"### `done`", b"### `don`"))
        self.refused(root, "flow", "stage", "add", "release", "ship")
        page.write_bytes(good + b"\n### `done`\n\nagain\n")
        self.refused(root, "flow", "stage", "add", "release", "ship")
        page.write_bytes(b"\xff\xfe")
        self.refused(root, "flow", "loop", "release", "check", "--rounds", "9")
        page.write_bytes(b"---\ntitle: x\n---\n")
        self.refused(root, "flow", "stage", "add", "release", "ship")
        self.refused(root, "flow", "check", "release")

    def test_stage_add_needs_a_neighbour_with_a_section(self):
        root = self.built()
        page = self.page(root)
        page.write_bytes(page.read_bytes().split(b"## Stages")[0])
        self.refused(root, "flow", "stage", "add", "release", "ship")

    @unittest.skipIf(IS_ROOT, "root reads and writes everything")
    def test_unreadable_or_unwritable_pages_are_refused(self):
        root = self.built()
        page = self.page(root)
        for mode in (0o444, 0):
            with self.subTest(mode=mode):
                page.chmod(mode)
                self.addCleanup(page.chmod, 0o644)
                self.refused(root, "flow", "loop", "release", "check", "--rounds", "9")
                self.refused(root, "flow", "stage", "add", "release", "ship")
                page.chmod(0o644)
        folder = page.parent
        folder.chmod(0o555)
        self.addCleanup(folder.chmod, 0o755)
        self.refused(root, "flow", "loop", "release", "check", "--rounds", "9")
        folder.chmod(0o755)
        docs = root / "docs"
        docs.chmod(0o555)
        self.addCleanup(docs.chmod, 0o755)
        self.refused(root, "flow", "add", "other")

    def test_add_into_a_file_named_docs_is_refused_and_leaves_no_folder(self):
        root = self.scratch()
        (root / "docs").write_text("x")
        self.refused(root, "flow", "add", "release")

    def test_a_killed_write_leaves_the_old_page(self):
        root = self.built()
        before = tree(root)
        code = ("import sys, os, importlib.util\n"
                "spec = importlib.util.spec_from_file_location('de_flow', sys.argv[1])\n"
                "m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)\n"
                "os.replace = lambda *a: os.kill(os.getpid(), 9)\n"
                "sys.exit(m.flow_loop(None, ['release', 'check', '--rounds', '7']))\n")
        done = subprocess.run([sys.executable, "-B", "-c", code, str(ROOT / "bin" / "de_flow.py")], cwd=root,
                              capture_output=True, timeout=30)
        self.assertEqual(done.returncode, -signal.SIGKILL)
        after = tree(root)
        page = os.path.join("docs", "release", "README.md")
        self.assertEqual([r for r in after if r[0] == page], [r for r in before if r[0] == page])
        self.assertEqual(stages(root)["stages"][1]["rounds"], 2)

    def test_a_failed_write_cleans_up(self):
        root = self.built()
        before = tree(root)
        with patch("os.replace", side_effect=OSError("boom")):
            code = de_flow.flow_loop(ROOT, ["release", "check", "--rounds", "7", str(root)])
        self.assertEqual(code, 2)
        self.assertEqual(tree(root), before)
        fresh = self.scratch()
        before = tree(fresh)
        with patch("os.replace", side_effect=OSError("boom")):
            code = de_flow.flow_add(ROOT, ["release", str(fresh)])
        self.assertEqual((code, tree(fresh)), (2, before))

    def damaged(self, edit):
        root = self.built()
        page = self.page(root)
        page.write_text(edit(page.read_text()))
        return root

    def test_check_prints_one_line_per_problem(self):
        no_field = lambda t: t.replace("      on-limit: ask\n", "")
        other_number = lambda t: t.replace("`2`: at most 2 returns", "`3`: at most 3 returns")
        every = lambda t: other_number(no_field(t))
        for edit, lines in ((no_field, 1), (other_number, 1), (every, 2)):
            with self.subTest(edit=edit):
                root = self.damaged(edit)
                result = run_bare(root, "flow", "check", "release")
                self.assertEqual(result.returncode, 1)
                self.assertEqual((len(result.stdout.splitlines()), result.stderr), (lines, ""))
        root = self.damaged(no_field)
        self.assertIn("on-limit", run_bare(root, "flow", "check", "release").stdout)

    def test_check_passes_loop_fields_that_have_no_clause(self):
        root = self.damaged(lambda t: "\n".join(l for l in t.split("\n") if not l.startswith("- **")))
        self.assertEqual((stages(root)["stages"][1]["rounds"], stages(root)["stages"][1]["on-limit"]), (2, "ask"))
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, result.stdout, result.stderr), (0, "ok\n", ""))

    def test_check_passes_a_feedback_field_with_no_clause_rounds_or_on_limit(self):
        def bare(text):
            kept = [line for line in text.split("\n")
                    if not line.startswith(("- **", "      rounds:", "      on-limit:"))]
            return "\n".join(kept)
        root = self.damaged(bare)
        self.assertEqual(stages(root)["stages"][1], {"name": "check", "feedback-to": "start"})
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, result.stdout, result.stderr), (0, "ok\n", ""))

    def test_check_finds_loop_that_does_not_hold(self):
        page = lambda t: t.replace("feedback-to: start", "feedback-to: done")
        later = run_bare(self.damaged(page), "flow", "check", "release")
        self.assertEqual(later.returncode, 1)
        self.assertIn("earlier", later.stdout)
        missing = run_bare(self.damaged(lambda t: t.replace("feedback-to: start", "feedback-to: nope")), "flow", "check", "release")
        self.assertEqual((missing.returncode, len(missing.stdout.splitlines())), (1, 2))
        orphan = run_bare(self.damaged(lambda t: t.replace("      rounds: 2\n", "      rounds: 0\n")), "flow", "check", "release")
        self.assertEqual(orphan.returncode, 1)
        orphan = run_bare(self.damaged(lambda t: t.replace("on-limit: ask", "on-limit: stop")), "flow", "check", "release")
        self.assertEqual(orphan.returncode, 1)

    def test_check_reports_a_page_the_reader_refuses(self):
        root = self.damaged(lambda t: t.replace("  states:\n", "  states:\n    - name: aa\n      note: {a: b}\n", 1))
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, len(result.stdout.splitlines()), result.stderr), (1, 1, ""))
        self.assertTrue(result.stdout.startswith("docs/release/README.md:"))

    def test_check_asks_spacedock_when_it_is_on_the_path(self):
        root = self.built()
        fake = self.scratch()
        tool = fake / "spacedock"
        tool.write_text("#!/bin/sh\necho 'Error: it is wrong'\nexit 1\n")
        tool.chmod(0o755)
        env = {**os.environ, "PATH": f"{fake}:/usr/bin:/bin"}
        result = subprocess.run([sys.executable, "-B", str(DE), "flow", "check", "release"], cwd=root, env=env,
                                capture_output=True, text=True, timeout=30)
        self.assertEqual((result.returncode, len(result.stdout.splitlines())), (1, 1))
        self.assertTrue(result.stdout.startswith("spacedock:"))
        tool.write_text("#!/bin/sh\necho VALID\n")
        result = subprocess.run([sys.executable, "-B", str(DE), "flow", "check", "release"], cwd=root, env=env,
                                capture_output=True, text=True, timeout=30)
        self.assertEqual((result.returncode, result.stdout), (0, "ok\n"))

    def test_help_lists_the_commands_and_exit_codes(self):
        flow = run(ROOT, "flow", "--help")
        self.assertEqual(flow.returncode, 0)
        rows = [row.split() for row in flow.stdout.splitlines()]
        for command in (["add", "<name>"], ["stage", "add"], ["loop", "<workflow>"], ["check", "<workflow>"]):
            self.assertIn(command, [row[:2] for row in rows])
        self.assertIn("Exit", flow.stdout)
        top = [row.split() for row in run(ROOT, "--help").stdout.splitlines()]
        for command in (["flow", "add"], ["flow", "stage", "add"], ["flow", "loop"], ["flow", "check"]):
            self.assertIn(command, top)

    def test_usage_errors_exit_2(self):
        for args in (("flow", "stage"), ("flow", "stage", "nope")):
            self.assertEqual(run(ROOT, *args).returncode, 1)
        for args in (("flow", "add"), ("flow", "add", "a", "b", "c"), ("flow", "loop", "x"), ("flow", "check")):
            result = run(ROOT, *args)
            self.assertEqual((result.returncode, len(result.stderr.splitlines())), (2, 1))

    def lines(self, root):
        return self.page(root).read_bytes().decode().split("\n")

    def test_clauses_stay_before_an_indented_next_heading(self):
        root = self.built()
        self.ok(root, "flow", "stage", "add", "release", "last")
        page = self.page(root)
        page.write_bytes(page.read_bytes().replace(b"### `done`", b"  ### `done`"))
        self.ok(root, "flow", "loop", "release", "last", "--back-to", "start", "--rounds", "1", "--on-limit", "ask")
        lines = self.lines(root)
        last = lines.index("### `last`")
        done = lines.index("  ### `done`")
        clauses = [i for i, line in enumerate(lines) if line.startswith("- **") and i > last]
        self.assertEqual(len(clauses), 3)
        self.assertTrue(all(last < i < done for i in clauses))
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, len(result.stdout.splitlines())), (1, 1))
        self.assertIn("done", result.stdout)

    def test_an_open_code_fence_in_the_section_refuses_the_write(self):
        root = self.built()
        self.ok(root, "flow", "stage", "add", "release", "ship", "--after", "start")
        page = self.page(root)
        text = page.read_bytes().decode()
        head = "### `ship`\n\n"
        page.write_bytes(text.replace(head, head + "```\nopen\n\n", 1).encode())
        self.refused(root, "flow", "loop", "release", "ship", "--back-to", "start", "--rounds", "1")

    def test_rounds_sentence_does_not_name_the_target(self):
        root = self.built()
        self.ok(root, "flow", "stage", "add", "release", "mid", "--after", "start")
        self.ok(root, "flow", "loop", "release", "check", "--back-to", "mid")
        rounds = [l for l in self.lines(root) if l.startswith("- **rounds:**")][0]
        self.assertEqual([w for w in ("start", "mid") if w in rounds], [])
        self.assertEqual(stages(root)["stages"][2]["feedback-to"], "mid")
        self.assertEqual(run_bare(root, "flow", "check", "release").stdout, "ok\n")

    def test_tell_with_a_newline_at_either_end_is_refused(self):
        root = self.built()
        for tell in ("\nfix", "fix\n", "\n", "fix\r", "\rfix"):
            with self.subTest(tell=tell):
                self.refused(root, "flow", "loop", "release", "check", "--tell", tell)

    def test_check_reads_the_page_as_the_reader_does(self):
        root = self.built()
        page = self.page(root)
        good = page.read_bytes()
        page.write_bytes(good.replace(b"\n", b"\r"))
        self.assertEqual(run_bare(root, "flow", "show").returncode, 0)
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, result.stdout), (0, "ok\n"))
        page.write_bytes(good + b"\xff\xfe")
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, len(result.stdout.splitlines()), result.stderr), (1, 1, ""))
        self.assertEqual(run_bare(root, "flow", "show").returncode, 2)

    def test_help_has_one_line_per_command_and_names_root(self):
        rows = [row.split() for row in run(ROOT, "flow", "--help").stdout.splitlines()]
        for command in (["show"], ["add"], ["stage", "add"], ["loop"], ["check"]):
            self.assertEqual(len([r for r in rows if r[:len(command)] == command]), 1, command)
        self.assertIn(["[root]", "is"], [row[:2] for row in rows])

    def rounds_line(self, text):
        return next(i for i, line in enumerate(text.split("\n")) if line.startswith("- **rounds:**"))

    def test_a_clause_leading_with_another_value_is_a_problem_and_is_replaced(self):
        root = self.built()
        page = self.page(root)
        good = page.read_text()
        lines = good.split("\n")
        at = self.rounds_line(good)
        lines[at] = lines[at].replace("`2`", "`9`", 1)
        page.write_text("\n".join(lines))
        self.assertNotEqual(page.read_text(), good)
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, len(result.stdout.splitlines())), (1, 1))
        self.ok(root, "flow", "loop", "release", "check", "--rounds", "2")
        self.assertEqual(page.read_text(), good)
        self.assertEqual(run_bare(root, "flow", "check", "release").stdout, "ok\n")

    def test_a_hand_written_clause_without_a_leading_value_still_passes(self):
        root = self.built()
        page = self.page(root)
        lines = page.read_text().split("\n")
        lines[self.rounds_line("\n".join(lines))] = "- **rounds:** at most 2 returns"
        text = "\n".join(lines)
        page.write_text(text)
        self.assertEqual(run_bare(root, "flow", "check", "release").stdout, "ok\n")
        self.ok(root, "flow", "loop", "release", "check", "--rounds", "2")
        self.assertEqual(page.read_text(), text)

    def test_a_heading_followed_by_a_tab_ends_the_section(self):
        root = self.built()
        self.ok(root, "flow", "stage", "add", "release", "last")
        page = self.page(root)
        page.write_bytes(page.read_bytes().replace(b"### `done`", b"###\t`done`"))
        self.ok(root, "flow", "loop", "release", "last", "--back-to", "start", "--rounds", "1", "--on-limit", "ask")
        lines = self.lines(root)
        last = lines.index("### `last`")
        done = lines.index("###\t`done`")
        clauses = [i for i, line in enumerate(lines) if line.startswith("- **") and i > last]
        self.assertEqual(len(clauses), 3)
        self.assertTrue(all(last < i < done for i in clauses))
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, len(result.stdout.splitlines())), (1, 1))
        self.assertIn("done", result.stdout)

    def test_a_stage_heading_with_a_tab_is_no_stage_section(self):
        root = self.built()
        page = self.page(root)
        page.write_bytes(page.read_bytes().replace(b"### `check`", b"###\t`check`"))
        for args in (("loop", "release", "check", "--rounds", "3"), ("stage", "add", "release", "check")):
            self.refused(root, "flow", *args)
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, len(result.stdout.splitlines()), result.stderr), (1, 1, ""))
        self.assertIn("section", result.stdout)

    def test_check_reports_any_stage_without_a_section_and_after_needs_one(self):
        root = self.scratch()
        self.ok(root, "flow", "add", "release")
        self.ok(root, "flow", "stage", "add", "release", "check")
        page = self.page(root)
        page.write_bytes(page.read_bytes().replace(b"### `check`", b"###\t`check`"))
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, len(result.stdout.splitlines()), result.stderr), (1, 1, ""))
        self.assertIn("section", result.stdout)
        self.refused(root, "flow", "stage", "add", "release", "ship", "--after", "check")
        self.ok(root, "flow", "stage", "add", "release", "ship", "--after", "start")

    def test_check_reports_loop_clauses_under_a_heading_with_no_stage(self):
        root = self.built()
        page = self.page(root)
        page.write_bytes(page.read_bytes() + b"\n### `ghost`\n\n- **rounds:** `2`: at most 2 returns.\n")
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, len(result.stdout.splitlines()), result.stderr), (1, 1, ""))
        self.assertIn("ghost", result.stdout)

    @unittest.skipIf(IS_ROOT, "root reads everything")
    def test_check_reports_an_unreadable_page_as_a_problem(self):
        root = self.built()
        page = self.page(root)
        page.chmod(0)
        self.addCleanup(page.chmod, 0o644)
        result = run_bare(root, "flow", "check", "release")
        self.assertEqual((result.returncode, len(result.stdout.splitlines()), result.stderr), (1, 1, ""))
        self.assertEqual(run_bare(root, "flow", "check", "nope").returncode, 2)

    def test_a_stage_name_the_reader_cannot_take_is_refused_with_a_reason(self):
        root = self.built()
        for name in ("true", "no", "off", "1a"):
            with self.subTest(name=name):
                before = tree(root)
                result = run_bare(root, "flow", "stage", "add", "release", name)
                self.assertEqual((result.returncode, len(result.stderr.splitlines()), tree(root)), (2, 1, before))
                self.assertIn("unquoted", result.stderr)


def replay(source, target):
    for flow in json.loads(run_bare(source, "flow", "show", "--json").stdout)["workflows"]:
        name = flow["name"]
        yield run_bare(target, "flow", "add", name)
        previous = "start"
        for stage in flow["stages"][1:-1]:
            yield run_bare(target, "flow", "stage", "add", name, stage["name"], "--after", previous)
            previous = stage["name"]
        io = []
        for key, option in (("input-carries", "--carries"), ("output-results", "--results")):
            if key in flow:
                io += [option, ",".join(flow[key])]
        for who in flow.get("input-from", []):
            io += ["--from", who]
        if "output-hands-back" in flow:
            io += ["--hands-back", flow["output-hands-back"]]
        if io:
            yield run_bare(target, "flow", "io", name, *io)
        for stage in flow["stages"]:
            for key in stage:
                if key == "feedback-to":
                    tell = ["--tell", stage["tell"]] if "tell" in stage else []
                    yield run_bare(target, "flow", "loop", name, stage["name"], "--back-to", stage[key], *tell)
                elif key in ("rounds", "on-limit"):
                    yield run_bare(target, "flow", "loop", name, stage["name"], f"--{key}", str(stage[key]))
                elif key == "calls":
                    answers = [word for pair in stage.get("on-result", []) for word in ("--on", pair)]
                    yield run_bare(target, "flow", "call", name, stage["name"], "--to", stage[key],
                                   "--wait" if stage["wait"] else "--no-wait", *answers)


CALL = ("flow", "call", "release", "check", "--to", "inspect", "--wait")
ANSWERED = (*CALL, "--on", "PASSED=next", "--on", "REJECTED=build")
ADMITS = ("flow", "io", "inspect", "--from", "release/check", "--from", "person")


class FlowLinks(unittest.TestCase):
    scratch = FlowWrite.scratch
    ok = FlowWrite.ok
    page = FlowWrite.page
    refused = FlowWrite.refused

    def linked(self):
        root = self.scratch()
        for args in (("flow", "add", "release"), ("flow", "stage", "add", "release", "build"),
                     ("flow", "stage", "add", "release", "check"), ("flow", "add", "inspect"),
                     (*ADMITS, "--results", "PASSED,REJECTED"), ANSWERED):
            self.ok(root, *args)
        return root

    def check(self, root, name="release"):
        result = run_bare(root, "flow", "check", name)
        self.assertEqual(result.stderr, "")
        return result.returncode, len(result.stdout.splitlines())

    def test_a_page_with_every_field_replays_to_the_same_bytes(self):
        root = self.linked()
        for args in (
                ("flow", "io", "release", "--hands-back", "outside: a \"tagged\" version"),
                ("flow", "io", "release", "--results", "shipped,dropped"),
                ("flow", "io", "release", "--from", "any", "--from", "outside: mail", "--from", "person"),
                ("flow", "io", "release", "--carries", "title,captain_tried"),
                ("flow", "io", "inspect", "--carries", "", "--hands-back", "a report"),
                ("flow", "loop", "release", "check", "--back-to", "build", "--rounds", "2", "--on-limit", "ask"),
                ("flow", "call", "release", "build", "--to", "inspect", "--no-wait"),
                ("flow", "loop", "release", "build", "--back-to", "start", "--rounds", "1", "--on-limit", "ask",
                 "--tell", "mend it")):
            self.ok(root, *args)
        release, inspect = stages(root), stages(root, "inspect")
        self.assertEqual({key: release[key] for key in release if key.startswith(("input-", "output-"))}, {
            "input-carries": ["title", "captain_tried"], "input-from": ["any", "outside: mail", "person"],
            "output-results": ["shipped", "dropped"], "output-hands-back": "outside: a \"tagged\" version"})
        self.assertEqual((inspect["input-carries"], inspect["output-hands-back"]), ([], "a report"))
        check = next(s for s in release["stages"] if s["name"] == "check")
        self.assertEqual((check["calls"], check["wait"], check["on-result"]),
                         ("inspect", True, ["PASSED=next", "REJECTED=build"]))
        again = self.scratch()
        for result in replay(root, again):
            self.assertEqual((result.returncode, result.stderr), (0, ""), result.args)
        self.assertEqual(tree(again), tree(root))

    def test_loop_fields_set_around_a_call_replay_to_the_same_bytes(self):
        root = self.scratch()
        for args in (
                ("flow", "add", "release"),
                ("flow", "stage", "add", "release", "check"),
                ("flow", "add", "inspect"),
                ("flow", "io", "inspect", "--from", "release/check", "--results", "PASSED"),
                ("flow", "io", "release", "--carries", "title", "--from", "person", "--results", "SHIPPED",
                 "--hands-back", "a report"),
                ("flow", "loop", "release", "check", "--back-to", "start"),
                ("flow", "call", "release", "check", "--to", "inspect", "--wait", "--on", "PASSED=next"),
                ("flow", "loop", "release", "check", "--rounds", "2", "--on-limit", "ask")):
            self.ok(root, *args)
        self.ok(root, "flow", "check", "release")
        again = self.scratch()
        for result in replay(root, again):
            self.assertEqual((result.returncode, result.stderr), (0, ""), result.args)
        self.assertEqual(tree(again), tree(root))

    def test_a_rerun_changes_nothing_and_none_takes_the_call_back_out(self):
        root = self.scratch()
        self.ok(root, "flow", "add", "release")
        self.ok(root, "flow", "stage", "add", "release", "check")
        before = self.page(root).read_bytes()
        self.ok(root, "flow", "call", "release", "check", "--none")
        self.assertEqual(self.page(root).read_bytes(), before)
        call = ("flow", "call", "release", "check", "--to", "inspect", "--wait", "--on", "PASSED=next")
        self.ok(root, *call)
        written = tree(root)
        self.ok(root, *call)
        self.assertEqual(tree(root), written)
        self.ok(root, "flow", "call", "release", "check", "--to", "council", "--no-wait")
        check = stages(root)["stages"][1]
        self.assertEqual(check, {"name": "check", "calls": "council", "wait": False})
        self.ok(root, "flow", "call", "release", "check", "--none")
        self.assertEqual(self.page(root).read_bytes(), before)

    def test_none_keeps_a_stage_readable_when_its_hand_off_opens_the_entry(self):
        for note in ("", "      # hand-off note\n"):
            root = self.scratch()
            self.ok(root, "flow", "add", "release")
            self.ok(root, "flow", "add", "inspect")
            self.ok(root, "flow", "stage", "add", "release", "check")
            page = self.page(root)
            before = page.read_bytes()
            self.ok(root, "flow", "call", "release", "check", "--to", "inspect", "--wait", "--on", "PASSED=next")
            original = page.read_text(encoding="utf-8")
            moved = original.replace(
                '    - name: check\n      calls: "inspect"\n', '    - calls: "inspect"\n' + note + '      name: check\n', 1)
            self.assertNotEqual(moved, original)
            page.write_text(moved, encoding="utf-8")
            self.assertEqual(next(s for s in stages(root)["stages"] if s["name"] == "check")["calls"], "inspect")
            self.ok(root, "flow", "call", "release", "check", "--none")
            kept = before if not note else before.replace(b"    - name: check\n", note.encode() + b"    - name: check\n")
            self.assertEqual(page.read_bytes(), kept)
            self.ok(root, "flow", "check", "release")
            check = next(s for s in stages(root)["stages"] if s["name"] == "check")
            self.assertEqual(check, {"name": "check"})

    def test_io_patches_only_the_field_it_is_given(self):
        root = self.linked()
        page = self.page(root, "inspect")
        page.write_bytes(page.read_bytes().replace(b"stages:\n", b"# kept\nstages:\n").replace(b"\n", b"\r\n"))
        before = page.read_bytes()
        self.ok(root, "flow", "io", "inspect", "--results", "ruled")
        self.assertEqual(page.read_bytes(), before.replace(b'["PASSED", "REJECTED"]', b'["ruled"]'))

    def test_check_prints_one_line_for_each_bad_hand_off(self):
        cases = {
            "no such workflow": (("flow", "call", "release", "check", "--to", "absent", "--wait"), ANSWERED),
            "not admitted": (("flow", "io", "inspect", "--from", "release/build"), ADMITS),
            "unknown result": ((*ANSWERED, "--on", "OTHER=next"), ANSWERED),
            "unanswered result": ((*CALL, "--on", "PASSED=next"), ANSWERED),
        }
        root = self.linked()
        self.assertEqual(self.check(root), (0, 1))
        for case, (broken, mended) in cases.items():
            with self.subTest(case=case):
                self.ok(root, *broken)
                self.assertEqual(self.check(root), (1, 1))
                self.ok(root, *mended)
                self.assertEqual(self.check(root), (0, 1))

    def test_check_admits_any_and_asks_no_answer_of_a_call_that_does_not_wait(self):
        root = self.linked()
        self.ok(root, "flow", "io", "inspect", "--from", "any")
        self.ok(root, "flow", "call", "release", "check", "--to", "inspect", "--no-wait")
        self.assertEqual(self.check(root), (0, 1))

    def test_check_reports_a_target_that_admits_nobody_or_does_not_read(self):
        root = self.linked()
        self.ok(root, "flow", "add", "silent")
        self.ok(root, "flow", "call", "release", "check", "--to", "silent", "--wait")
        self.assertEqual(self.check(root), (1, 1))
        page = self.page(root, "silent")
        for broken in (page.read_bytes().replace(b"stages:\n", b"input-from:\n  - any\nstages:\n"), b"\xff"):
            page.write_bytes(broken)
            self.assertEqual(self.check(root), (1, 1))

    def test_fields_that_are_not_flat_are_refused(self):
        root = self.linked()
        good = self.page(root).read_text()
        for old, new in (("stages:\n", "input-from:\n  - any\nstages:\n"), ("stages:\n", "input-from: any\nstages:\n"),
                         ("stages:\n", "output-hands-back: [a]\nstages:\n"),
                         ("stages:\n", "output-results: [a]\noutput-results: [b]\nstages:\n"),
                         ("      wait: true\n", "      wait: maybe\n"),
                         ('      calls: "inspect"\n', "      calls: [inspect]\n"),
                         ('"PASSED=next"', '"PASSED"')):
            with self.subTest(new=new):
                self.assertIn(old, good)
                self.page(root).write_text(good.replace(old, new, 1))
                result = run_bare(root, "flow", "show", "--json")
                self.assertEqual((result.returncode, result.stdout, len(result.stderr.splitlines())), (2, "", 1))

    def test_refused_io_and_calls_write_nothing(self):
        root = self.linked()
        for args in (
                ("flow", "io", "release"), ("flow", "io", "absent", "--from", "any"),
                ("flow", "io", "release", "--from", "nobody"), ("flow", "io", "release", "--from", ""),
                ("flow", "io", "release", "--carries", "a,,b"), ("flow", "io", "release", "--results", "a=b"),
                ("flow", "io", "release", "--results", "a,a"), ("flow", "io", "release", "--hands-back", " "),
                ("flow", "io", "release", "--hands-back", "a\nb"), ("flow", "io", "release", "--hands-back", "a\rb"),
                ("flow", "io", "release", "--hands-back", "a\x01b"),
                ("flow", "io", "release", "--results", "a", "--results", "b"),
                ("flow", "call", "release", "check"), ("flow", "call", "release", "absent", "--to", "inspect"),
                ("flow", "call", "release", "check", "--to", "Bad"), ("flow", "call", "release", "check", "--wait"),
                ("flow", "call", "release", "check", "--none", "--to", "inspect"),
                ("flow", "call", "release", "check", "--to", "inspect", "--wait", "--no-wait"),
                ("flow", "call", "release", "check", "--to", "inspect", "--on", "PASSED=next"),
                (*CALL, "--on", "PASSED"), (*CALL, "--on", "PASSED=absent"), (*CALL, "--on", "PASSED=done"),
                (*CALL, "--on", "PASSED=check"), (*CALL, "--on", "PASSED=next", "--on", "PASSED=build")):
            with self.subTest(args=args):
                self.refused(root, *args)

    def test_show_refuses_a_root_that_is_not_a_folder(self):
        root = self.scratch()
        (root / "file").write_text("")
        for extra in ((), ("--json",), ("--json", "--keep-going")):
            for name in ("file", "release"):
                result = run_bare(root, "flow", "show", *extra, name)
                self.assertEqual((result.returncode, result.stdout, len(result.stderr.splitlines())), (2, "", 1), (extra, name))
        self.assertEqual(run_bare(root, "flow", "show", ".").returncode, 0)


ROUTED = """---
stages:
  states:
    - name: draft
    - name: build
    - name: check
      results: ["PASSED"]
    - name: judge
      feedback-to: draft
      results: ["REJECTED"]
    - name: limited
      feedback-to: build
      rounds: 3
      on-limit: council
      results: ["REJECTED"]
    - name: handoff
      calls: inspect
      wait: true
      on-result: ["ok=next", "bad=build"]
      results: ["ok", "bad"]
    - name: sorted
      results: ["findings to fix"]
    - name: quiet
      calls: inspect
      wait: false
      on-result: ["ok=next"]
    - name: unlisted
      feedback-to: check
    - name: done
      terminal: true
  transitions:
    - from: sorted
      to: check
      label: findings to fix
---
"""


class FlowRoute(unittest.TestCase):
    project = FlowShow.project

    def test_compaction_hook_routes_to_each_shipped_dev_stage(self):
        shipped = ROOT / "workflows" / "dev"
        root = self.project(dev=(shipped / "workflow" / "README.md").read_text())
        env = dict(os.environ, CLAUDE_PLUGIN_ROOT=str(ROOT))
        env["PATH"] = os.pathsep.join((str(DE.parent), env.get("PATH", os.defpath)))
        session_start = json.loads((ROOT / "hooks" / "hooks.json").read_text())["hooks"]["SessionStart"]
        compact = next(group for group in session_start if group.get("matcher") == "compact")
        commands = []
        for hook in compact["hooks"]:
            result = subprocess.run(
                ["sh", "-c", hook["command"]], cwd=root, env=env,
                capture_output=True, text=True, timeout=30,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            commands.extend(shlex.split(snippet) for snippet in re.findall(r"`([^`\n]+)`", result.stdout)
                            if snippet.startswith("de flow route "))
        self.assertEqual(len(commands), 1, commands)
        command, = commands
        stages = sorted((shipped / "stages").glob("*.md"))
        self.assertTrue(stages)
        for stage in stages:
            with self.subTest(stage=stage.stem):
                args = [arg.replace("<stage>", stage.stem) for arg in command]
                result = subprocess.run(args, cwd=root, env=env, capture_output=True, text=True, timeout=30)
                self.assertEqual(result.returncode, 0, result.stderr)
                expected = stage.read_text(encoding="utf-8").replace("${CLAUDE_PLUGIN_ROOT}", str(ROOT))
                self.assertEqual(result.stdout.partition("\n\n")[2], expected)

    def test_shipped_text_is_separate_from_the_project_notes(self):
        shipped_page = (ROOT / "workflows/dev/workflow/README.md").read_text()
        adopted = shipped_page.replace("delegated-engineering:build", "project:build")
        root = self.project(dev=adopted, custom=adopted)
        runner = root / "runner"
        runner.mkdir()
        legacy = run(runner, "flow", "route", "custom", "build", str(root))
        self.assertEqual(legacy.returncode, 0, legacy.stderr)
        self.assertIn("project:build", legacy.stdout)
        interactive = run(runner, "flow", "route", "dev", "build", str(root))
        split = run(runner, "flow", "route", "dev", "build", "--notes", "notes.txt", str(root))
        self.assertEqual((interactive.returncode, split.returncode), (0, 0), split.stderr)
        self.assertTrue(split.stdout)
        self.assertEqual(interactive.stdout, legacy.stdout + "\n" + split.stdout)
        self.assertEqual((runner / "notes.txt").read_bytes(), legacy.stdout.encode())

    def test_printed_plugin_commands_resolve_from_the_adopting_project(self):
        shipped = (ROOT / "workflows/dev/workflow/README.md").read_text()
        root = self.project(dev=shipped, custom=shipped)
        env = os.environ.copy()
        env.pop("CLAUDE_PLUGIN_ROOT", None)
        notes = root / "notes.txt"
        paths = []
        for stage in ("scope", "build", "verify", "review", "learn"):
            with self.subTest(stage=stage):
                baseline = run(root, "flow", "route", "custom", stage)
                printed = subprocess.run(
                    [sys.executable, "-B", str(DE), "flow", "route", "dev", stage, "--notes", str(notes)],
                    cwd=root, env=env, capture_output=True, text=True, timeout=30,
                )
                self.assertEqual((baseline.returncode, printed.returncode), (0, 0), printed.stderr)
                self.assertEqual(notes.read_bytes(), baseline.stdout.encode())
                for snippet in re.findall(r"`([^`\n]+)`", printed.stdout):
                    if snippet.startswith("python3 "):
                        path = Path(shlex.split(snippet)[1])
                    elif re.match(r'(?:"[^"]+/bin/de"|\S+/bin/de) ', snippet):
                        path = Path(shlex.split(snippet)[0])
                    else:
                        continue
                    paths.append(path)
                    self.assertTrue(path.is_absolute() and path.is_file(), path)
        self.assertTrue(paths)

    def test_missing_shipped_text_keeps_the_notes_and_leaves_stdout_empty(self):
        root = self.project(release=ROUTED, dev=ROUTED)
        for workflow, stage in (("release", "judge"), ("dev", "judge"), ("dev", "done")):
            with self.subTest(workflow=workflow, stage=stage):
                legacy = run(root, "flow", "route", "release", stage)
                self.assertEqual(legacy.returncode, 0, legacy.stderr)
                notes = root / "notes.txt"
                notes.write_text("prior")
                result = run(root, "flow", "route", workflow, stage, "--notes", str(notes))
                self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)
                self.assertEqual(notes.read_bytes(), legacy.stdout.encode())
                self.assertEqual(run(root, "flow", "route", workflow, stage).stdout, legacy.stdout)

    def test_route_failure_leaves_notes_unpublished(self):
        root = self.project(dev=DEV)
        output = root / "notes.txt"
        output.write_bytes(b"prior")
        for args, path in ((("unknown", "--notes", str(output)), output),
                           (("build", "--notes", "missing/notes.txt"), root / "missing/notes.txt"),
                           (("build", "--notes", "."), root)):
            with self.subTest(args=args):
                result = run(root, "flow", "route", "dev", *args)
                self.assertEqual((result.returncode, result.stdout), (2, ""))
                if path != output:
                    self.assertIn(args[-1], result.stderr)
                self.assertEqual(output.read_bytes(), b"prior")
        self.assertFalse((root / "missing").exists())

    def test_unreadable_text_keeps_previous_notes(self):
        root = self.project(dev=DEV)
        notes = root / "notes.txt"
        notes.write_bytes(b"prior")
        file = root / "workflows/dev/stages/build.md"
        file.parent.mkdir(parents=True)
        file.write_bytes(b"\xff")
        args = ["dev", "build", "--notes", str(notes), str(root)]
        stdout, stderr = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            self.assertEqual(de_flow.flow_route(root, args), 2)
        self.assertEqual(stdout.getvalue(), "")
        self.assertIn(str(file), stderr.getvalue())
        self.assertEqual(notes.read_bytes(), b"prior")

    @unittest.skipIf(os.geteuid() == 0, "root can open a read-only file for writing")
    def test_read_only_notes_are_refused_without_changing_the_file(self):
        root = self.project(dev=DEV)
        notes = root / "notes.txt"
        notes.write_bytes(b"prior")
        notes.chmod(0o444)
        result = run(root, "flow", "route", "dev", "scope", "--notes", str(notes))
        self.assertEqual((result.returncode, result.stdout), (2, ""))
        self.assertIn(str(notes), result.stderr)
        self.assertEqual(notes.read_bytes(), b"prior")
        self.assertEqual(stat.S_IMODE(notes.stat().st_mode), 0o444)

    def test_notes_follow_symlinks_and_keep_target_permissions(self):
        root = self.project(release=ROUTED)
        target = root / "target"
        target.write_bytes(b"prior")
        target.chmod(0o640)
        notes = root / "notes.txt"
        notes.symlink_to(target.name)
        expected = run(root, "flow", "route", "release", "judge")
        result = run(root, "flow", "route", "release", "judge", "--notes", str(notes))
        self.assertEqual((result.returncode, result.stdout), (0, ""), result.stderr)
        self.assertTrue(notes.is_symlink())
        self.assertEqual(target.read_bytes(), expected.stdout.encode())
        self.assertEqual(stat.S_IMODE(target.stat().st_mode), 0o640)

    def test_incomplete_notes_write_removes_the_regular_file(self):
        root = self.project(dev=DEV)
        limit_child = (
            "import os, resource, signal, sys\n"
            "size = int(sys.argv[1])\n"
            "resource.setrlimit(resource.RLIMIT_FSIZE, (size, size))\n"
            "signal.signal(signal.SIGXFSZ, signal.SIG_IGN)\n"
            "os.execv(sys.executable, [sys.executable, '-B', *sys.argv[2:]])\n"
        )
        for size in (0, 64):
            for linked in (False, True):
                with self.subTest(size=size, linked=linked):
                    target = root / f"notes-{size}-{linked}"
                    target.write_bytes(b"prior")
                    path = target
                    if linked:
                        path = root / f"link-{size}"
                        path.symlink_to(target.name)
                    result = subprocess.run(
                        [sys.executable, "-B", "-c", limit_child, str(size), str(DE),
                         "flow", "route", "dev", "build", "--notes", str(path)],
                        cwd=root, capture_output=True, text=True, timeout=30,
                    )
                    self.assertEqual((result.returncode, result.stdout), (2, ""))
                    self.assertIn(str(path), result.stderr)
                    self.assertFalse(target.exists())
                    if linked:
                        self.assertEqual(path.readlink(), Path(target.name))

    def test_route_accepts_closed_stdout(self):
        root = self.project(release=ROUTED)
        result = subprocess.run(
            ["sh", "-c", 'exec "$@" >&-', "route", sys.executable, "-B", str(DE),
             "flow", "route", "release", "judge"],
            cwd=root, capture_output=True, text=True, timeout=30,
        )
        self.assertEqual(result.returncode, 0, result.stderr)

    def derived(self, root, stage):
        page = de_flow.parse_page((root / "docs/release/README.md").read_text(), "docs/release/README.md")[1]
        return de_flow.routes_of(page["states"], page.get("transitions", []), stage)

    def routes(self, stage, page=ROUTED):
        root = self.project(release=page)
        expected = self.derived(root, stage)
        result = run(root, "flow", "route", "release", stage)
        self.assertEqual((result.returncode, result.stderr), (0, ""))
        body = result.stdout.splitlines()[1:]
        lines = [line for line in body if line.startswith("- ")]
        self.assertEqual(len(lines), len(expected), result.stdout)
        if not expected:
            self.assertEqual(len(body), 1, result.stdout)
            return []
        found = [re.fullmatch(r"- (.+?) -> [^`]*`([^`]+)`(.*)", line) for line in lines]
        return [(line[1], line[2], line[3]) for line in found]

    def test_route_carries_the_skills_set_for_this_stage_in_order(self):
        root = self.project(release=ROUTED)
        def route():
            result = run(root, "flow", "route", "release", "check")
            self.assertEqual(result.returncode, 0, result.stderr)
            return result.stdout.splitlines()

        original = route()
        first, second, condition = "team:draw", "team:read", "the page has icons"
        changed = run(root, "flow", "set", "release", "check", "--skill", first,
                      "--skill", f"{second}={condition}")
        self.assertEqual(changed.returncode, 0, changed.stderr)
        lines = route()
        self.assertEqual(lines[:len(original)], original)
        self.assertEqual([re.findall(r"team:\w+", line) for line in lines[len(original):]],
                         [[first], [second]])
        self.assertTrue(lines[-1].endswith(condition))
        cleared = run(root, "flow", "set", "release", "check", "--no-skills")
        self.assertEqual(cleared.returncode, 0, cleared.stderr)
        self.assertEqual(route(), original)

    def test_passed_goes_to_the_next_stage(self):
        self.assertEqual(self.routes("check"), [("PASSED", "judge", "")])

    def test_rejected_goes_to_feedback_to(self):
        self.assertEqual(self.routes("judge"), [("REJECTED", "draft", "")])

    def test_a_labelled_transition_routes_its_label(self):
        self.assertEqual(self.routes("sorted"), [("findings to fix", "check", "")])

    def test_on_result_of_a_call_that_waits_routes_each_result(self):
        self.assertEqual(self.routes("handoff"), [("ok", "sorted", ""), ("bad", "build", "")])

    def test_on_result_beats_feedback_to(self):
        page = ROUTED.replace("      calls: inspect\n      wait: true\n",
                              "      calls: inspect\n      wait: true\n      feedback-to: draft\n")
        page = page.replace('["ok=next", "bad=build"]', '["REJECTED=build"]').replace('["ok", "bad"]', '["REJECTED"]')
        self.assertEqual(self.routes("handoff", page), [("REJECTED", "build", "")])

    def test_on_limit_and_rounds_follow_the_route_back(self):
        [(result, target, after)] = self.routes("limited")
        self.assertEqual((result, target), ("REJECTED", "build"))
        self.assertRegex(after, r"\b3\b.*`council`")

    def test_a_stage_no_field_routes_from_prints_none(self):
        self.assertEqual(self.routes("draft"), [])

    def test_a_call_that_does_not_wait_routes_nothing(self):
        self.assertEqual(self.routes("quiet"), [])

    def test_an_on_result_with_no_waiting_call_routes_nothing_and_is_refused(self):
        page = ('---\nstages:\n  states:\n    - name: review\n      wait: true\n'
                '      on-result: ["MAYBE=done"]\n      results: ["MAYBE"]\n    - name: done\n---\n'
                '### `review`\n\n### `done`\n')
        root = self.project(release=page)
        checked = run_bare(root, "flow", "check", "release")
        self.assertEqual(checked.returncode, 1, checked.stdout)
        self.assertIn("on-result", checked.stdout)
        route = run(root, "flow", "route", "release", "review")
        self.assertEqual(route.returncode, 0, route.stderr)
        self.assertNotIn("`done`", route.stdout)

    def test_an_on_result_with_no_call_at_all_routes_nothing_and_is_refused(self):
        page = ('---\nstages:\n  states:\n    - name: review\n      wait: true\n'
                '      on-result: ["ok=done"]\n    - name: done\n---\n'
                '### `review`\n\n### `done`\n')
        root = self.project(release=page)
        checked = run_bare(root, "flow", "check", "release")
        self.assertEqual(checked.returncode, 1, checked.stdout)
        self.assertIn("on-result", checked.stdout)
        self.assertEqual(self.derived(root, "review"), [])

    def test_an_escaped_line_break_stays_on_one_route_line(self):
        page = ROUTED.replace("findings to fix", r"needs\nwork")
        page = page.replace(r"label: needs\nwork", r'label: "needs\nwork"')
        route = run(self.project(release=page), "flow", "route", "release", "sorted")
        self.assertEqual(route.returncode, 0, route.stderr)
        body = route.stdout.splitlines()[1:]
        self.assertEqual(len(body), 1, route.stdout)
        self.assertIn(r"needs\nwork", body[0])

    def test_check_refuses_a_line_break_in_a_result_or_label(self):
        def page(result, label):
            return ('---\nstages:\n  states:\n    - name: check\n      results: ["%s"]\n    - name: done\n'
                    '  transitions:\n    - from: check\n      to: done\n      label: %s\n---\n'
                    '### `check`\n\n### `done`\n' % (result, label))
        cases = ((r"needs work", "needs work", 0), (r"needs\nwork", "needs work", 1),
                 (r"needs work", r'"needs\nwork"', 1))
        for result, label, expected in cases:
            checked = run_bare(self.project(release=page(result, label)), "flow", "check", "release")
            self.assertEqual(checked.returncode, expected, (result, label, checked.stdout))
            self.assertEqual("line break" in checked.stdout, expected == 1, checked.stdout)

    def test_a_stage_without_results_lists_what_its_fields_route(self):
        self.assertEqual(self.routes("unlisted"), [("PASSED", "done", ""), ("REJECTED", "check", "")])

    def test_an_unknown_workflow_or_stage_exits_2(self):
        root = self.project(release=ROUTED)
        for args in (("release", "nowhere"), ("nowhere", "check"), ("release",)):
            result = run(root, "flow", "route", *args)
            self.assertEqual((result.returncode, result.stdout), (2, ""), args)

    def test_check_refuses_a_result_no_field_routes(self):
        for word, expected in (("PASSED", 0), ("MAYBE", 1)):
            page = f'---\nstages:\n  states:\n    - name: check\n      results: ["{word}"]\n    - name: done\n---\n'
            page += "### `check`\n\n### `done`\n"
            result = run_bare(self.project(release=page), "flow", "check", "release")
            self.assertEqual((result.returncode, result.stdout.count(word)), (expected, expected), result.stdout)

    def test_results_that_are_not_a_list_of_words_are_refused(self):
        root = self.project(release="---\nstages:\n  states:\n    - name: check\n      results: PASSED\n---\n")
        self.assertEqual(run(root, "flow", "route", "release", "check").returncode, 2)


CALLER = """---
stages:
  states:
    - name: build
      initial: true
    - name: review
      calls: "inspect"
      wait: false
%s    - name: done
      terminal: true
---

### `build`

### `review`

### `done`
"""

CALLEE = """---
input-carries: ["title", "pr"]
input-from: ["release/review", "person"]
output-results: ["PASSED"]
output-hands-back: "a report"
description: "a, b."
load:
  - file: "${{ plugin }}/PROTOCOL.md"
on:
  workflow_call:
    from:
      - flow: release
        step: review
  workflow_dispatch: {}
inputs:
  title:
    description: "c, d."
  pr:
    description: "e: f"
outputs:
  results: ["PASSED"]
  description: "a report"
stages:
  states:
    - name: start
      description: "Read it."
      skills: ["delegated-engineering:review-diff"]
      steps:
        - uses: roborev
          if: "extensions.roborev"
          at: before-report
    - name: done
      terminal: true
---

### `start`

### `done`
"""


def passing(*names):
    return "      with:\n" + "".join(f'        {name}: "card {name}"\n' for name in names)


class FlowPageKeys(unittest.TestCase):
    scratch = FlowWrite.scratch
    ok = FlowWrite.ok
    page = FlowWrite.page

    def project(self, caller_with="", callee=CALLEE):
        root = self.scratch()
        for name, text in (("release", CALLER % caller_with), ("inspect", callee)):
            (root / "docs" / name).mkdir(parents=True)
            self.page(root, name).write_text(text)
        return root

    def check(self, root, name):
        result = run_bare(root, "flow", "check", name)
        self.assertEqual(result.stderr, "")
        return result.returncode, len(result.stdout.splitlines())

    def test_nested_blocks_are_read_as_data(self):
        root = self.project(passing("title", "pr"))
        shown = run(root, "flow", "show", "--json", "inspect")
        flow = json.loads(shown.stdout)["workflows"][0]
        self.assertEqual(flow["description"], "a, b.")
        self.assertEqual(flow["load"], [{"file": "${{ plugin }}/PROTOCOL.md"}])
        self.assertEqual(flow["on"], {"workflow_call": {"from": [{"flow": "release", "step": "review"}]},
                                      "workflow_dispatch": {}})
        self.assertEqual(flow["inputs"], {"title": {"description": "c, d."},
                                          "pr": {"description": "e: f"}})
        self.assertEqual(flow["outputs"], {"results": ["PASSED"], "description": "a report"})
        self.assertEqual((flow["stages"][0]["description"], flow["stages"][0]["skills"]),
                         ("Read it.", ["delegated-engineering:review-diff"]))
        self.assertEqual(flow["stages"][0]["steps"],
                         [{"uses": "roborev", "if": "extensions.roborev", "at": "before-report"}])
        self.assertEqual(stages(root)["stages"][1]["with"], {"title": "card title", "pr": "card pr"})

    def test_show_takes_a_workflow_name(self):
        root = self.project()
        result = run(root, "flow", "show", "--json", "inspect")
        self.assertEqual((result.returncode, result.stderr), (0, ""))
        self.assertEqual([flow["name"] for flow in json.loads(result.stdout)["workflows"]], ["inspect"])

    def test_a_block_that_does_not_read_refuses_the_page(self):
        for broken in (CALLEE.replace("        step: review", "        step: review:x"),
                       CALLEE.replace("  workflow_dispatch: {}", "   workflow_dispatch: {}"),
                       CALLEE.replace("on:\n", "on: person\n"),
                       CALLEE.replace("inputs:\n", "inputs:\n  - title\n")):
            root = self.project(callee=broken)
            result = run(root, "flow", "show", "--json", "inspect")
            self.assertEqual((result.returncode, result.stdout), (2, ""), broken)

    def test_with_names_exactly_the_callees_inputs(self):
        for names, problems in ((("title", "pr"), 0), (("title",), 1), (("title", "pr", "head"), 1),
                                (("head",), 3)):
            root = self.project(passing(*names))
            self.assertEqual(self.check(root, "release"), (1, problems) if problems else (0, 1), names)
        self.assertEqual(self.check(self.project(), "release"), (0, 1))

    def test_a_page_that_states_one_thing_two_ways_is_reported(self):
        self.assertEqual(self.check(self.project(), "inspect"), (0, 1))
        for key, other in (('input-from: ["release/review", "person"]', 'input-from: ["release/review"]'),
                           ('input-carries: ["title", "pr"]', 'input-carries: ["title"]'),
                           ('output-results: ["PASSED"]', 'output-results: ["REJECTED"]'),
                           ('output-hands-back: "a report"', 'output-hands-back: "a note"')):
            root = self.project(callee=CALLEE.replace(key, other))
            self.assertEqual(self.check(root, "inspect"), (1, 1), other)

    def test_a_schedule_entry_with_only_a_cron_is_named_by_it(self):
        callee = (CALLEE.replace("  workflow_dispatch: {}\n",
                                 '  workflow_dispatch: {}\n  schedule:\n    - cron: "0 9 * * 1"\n')
                  .replace('"person"]', '"person", "outside: 0 9 * * 1"]'))
        self.assertEqual(self.check(self.project(callee=callee), "inspect"), (0, 1))

    def test_openers_quotes_a_name_that_would_not_read_as_text(self):
        root = self.project()
        self.ok(root, "flow", "openers", "inspect", "--from", "true/scope", "--from", "2fa/scope")
        self.assertEqual(stages(root, "inspect")["on"]["workflow_call"]["from"],
                         [{"flow": "true", "step": "scope"}, {"flow": "2fa", "step": "scope"}])
        self.assertEqual(run_bare(root, "flow", "check", "inspect").stdout.count("disagree"), 0)

    def test_the_write_commands_keep_the_blocks_and_io_updates_them(self):
        root = self.project(passing("title", "pr"))
        self.ok(root, "flow", "stage", "add", "release", "check", "--after", "build")
        self.ok(root, "flow", "loop", "release", "review", "--back-to", "build", "--rounds", "2")
        self.ok(root, "flow", "call", "release", "review", "--to", "inspect", "--wait", "--on", "PASSED=next")
        self.ok(root, "flow", "io", "inspect", "--hands-back", "a note")
        review = next(s for s in stages(root)["stages"] if s["name"] == "review")
        self.assertEqual((review["with"], review["rounds"], review["wait"]),
                         ({"title": "card title", "pr": "card pr"}, 2, True))
        flow = stages(root, "inspect")
        self.assertEqual((flow["output-hands-back"], flow["outputs"]["description"]), ("a note", "a note"))

    def test_io_and_openers_on_shipped_pages_leave_check_clean(self):
        root = self.scratch()
        for page in ROOT.glob("docs/*/README.md"):
            (root / "docs" / page.parent.name).mkdir(parents=True)
            shutil.copy(page, self.page(root, page.parent.name))
        for args in (("flow", "io", "plan", "--results", "PASSED,DROPPED"),
                     ("flow", "openers", "plan", "--from", "person"),
                     ("flow", "io", "learn", "--carries", "title,rests_on")):
            self.ok(root, *args)
            result = run_bare(root, "flow", "check", args[2])
            self.assertEqual((result.returncode, result.stdout), (0, "ok\n"), args)


class FlowStageFields(unittest.TestCase):
    scratch = FlowWrite.scratch
    ok = FlowWrite.ok
    page = FlowWrite.page
    refused = FlowWrite.refused

    def shipped(self):
        root = self.scratch()
        for name in ("dev", "review"):
            (root / "docs" / name).mkdir(parents=True)
            self.page(root, name).write_text((ROOT / "scripts/fixtures/flow-editor" / (name + ".md")).read_text() +
                                            (ROOT / "docs" / name / "README.md").read_text().split("---\n", 2)[2])
        return root

    def stage(self, root, name, flow="dev"):
        return next(s for s in stages(root, flow)["stages"] if s["name"] == name)

    def twice(self, root, *args):
        self.ok(root, *args)
        written = tree(root)
        self.ok(root, *args)
        self.assertEqual(tree(root), written, args)

    def test_set_writes_description_skills_and_gate_and_a_rerun_changes_nothing(self):
        root = self.shipped()
        before = self.stage(root, "build")
        self.twice(root, "flow", "set", "dev", "build", "--description", 'Build "it": then open a pull request.',
                   "--skill", "delegated-engineering:build", "--skill", "wave", "--gate")
        build = self.stage(root, "build")
        self.assertEqual(build, {**before, "description": 'Build "it": then open a pull request.',
                                 "skills": ["delegated-engineering:build", "wave"], "gate": True})
        self.assertLess(list(build).index("skills"), list(build).index("worktree"))
        self.twice(root, "flow", "set", "dev", "build", "--skill", "wave=the direction is open", "--skill", "arc")
        self.assertEqual(self.stage(root, "build")["skills"], [{"skill": "wave", "if": "the direction is open"}, "arc"])
        build = self.stage(root, "build")
        self.assertLess(list(build).index("skills"), list(build).index("worktree"))
        self.twice(root, "flow", "set", "dev", "build", "--no-skills", "--no-gate")
        self.assertEqual(self.stage(root, "build"), {key: value for key, value in build.items()
                                                     if key not in ("skills", "gate")})
        self.assertEqual(run_bare(root, "flow", "check", "dev").returncode, 0)

    def test_set_writes_and_removes_a_stage_condition(self):
        root = self.shipped()
        before = self.stage(root, "build")
        self.twice(root, "flow", "set", "dev", "build", "--if", "the direction is not settled")
        self.assertEqual(self.stage(root, "build"), {**before, "if": "the direction is not settled"})
        condition = "the direction is open"
        self.twice(root, "flow", "set", "dev", "build", "--if", condition)
        self.assertEqual(self.stage(root, "build"), {**before, "if": condition})
        self.twice(root, "flow", "set", "dev", "build", "--no-if")
        self.assertEqual(self.stage(root, "build"), before)
        self.assertEqual(run_bare(root, "flow", "check", "dev").returncode, 0)

    def test_set_restores_the_shipped_bytes(self):
        root = self.shipped()
        original = self.page(root, "dev").read_bytes()
        self.ok(root, "flow", "set", "dev", "scope", "--no-gate", "--skill", "one")
        self.assertNotIn("gate", self.stage(root, "scope"))
        self.ok(root, "flow", "set", "dev", "scope", "--skill", "delegated-engineering:decision-records",
                "--skill", "delegated-engineering:design-align=a ui task with no design he said yes to")
        self.ok(root, "flow", "set", "dev", "scope", "--gate")
        self.ok(root, "flow", "set", "dev", "build", "--skill", "delegated-engineering:build",
                "--skill", "delegated-engineering:number-guards=the task adds a migration or an ADR")
        self.ok(root, "flow", "set", "dev", "scope", "--description",
                "The first officer states the task and its proof, and he confirms it.")
        self.assertEqual(self.page(root, "dev").read_bytes(), original)

    def test_set_on_a_stage_of_one_line_and_on_its_first_line(self):
        root = self.scratch()
        self.ok(root, "flow", "add", "release")
        self.ok(root, "flow", "stage", "add", "release", "check")
        self.twice(root, "flow", "set", "release", "check", "--gate", "--skill", "a=b", "--description", "Check it.")
        self.assertEqual(stages(root)["stages"][1], {"name": "check", "description": "Check it.",
                                                     "skills": [{"skill": "a", "if": "b"}], "gate": True})
        page = self.page(root)
        page.write_text(page.read_text().replace("    - name: check\n      description", "    - description").replace(
            "      gate: true\n", "      gate: true\n      name: check\n"))
        self.assertEqual(stages(root)["stages"][1]["name"], "check")
        updated = "Check it twice."
        self.ok(root, "flow", "set", "release", "check", "--description", updated)
        self.assertEqual(next(iter(stages(root)["stages"][1])), "description")
        self.assertEqual(stages(root)["stages"][1]["description"], updated)
        self.assertEqual(run_bare(root, "flow", "check", "release").returncode, 0)

    def test_set_refusals_write_nothing(self):
        root = self.shipped()
        for args in (("dev", "build"), ("dev", "build", "--gate", "--no-gate"),
                     ("dev", "build", "--skill", "a", "--no-skills"), ("dev", "build", "--skill", "a", "--skill", "a=x"),
                     ("dev", "build", "--skill", "a b"), ("dev", "build", "--skill", "a="),
                     ("dev", "build", "--description", " "), ("dev", "build", "--description", "a\nb"),
                     ("dev", "nowhere", "--gate"), ("nowhere", "build", "--gate")):
            self.refused(root, "flow", "set", *args)

    def test_loop_none_takes_the_loop_back_out(self):
        root = self.scratch()
        self.ok(root, "flow", "add", "release")
        self.ok(root, "flow", "stage", "add", "release", "check")
        before = self.page(root).read_bytes()
        self.ok(root, "flow", "loop", "release", "check", "--none")
        self.assertEqual(self.page(root).read_bytes(), before)
        self.ok(root, "flow", "loop", "release", "check", "--back-to", "start", "--rounds", "2", "--on-limit", "ask",
                "--tell", "fix it")
        self.twice(root, "flow", "loop", "release", "check", "--none")
        self.assertEqual(self.page(root).read_bytes(), before)
        self.refused(root, "flow", "loop", "release", "check", "--none", "--rounds", "2")
        self.refused(root, "flow", "loop", "release", "nowhere", "--none")

    def test_loop_none_on_a_shipped_page(self):
        root = self.shipped()
        verify = self.stage(root, "verify")
        self.twice(root, "flow", "loop", "dev", "verify", "--none")
        self.assertEqual(self.stage(root, "verify"),
                         {key: value for key, value in verify.items() if key not in de_flow.LOOP_KEYS + ("tell",)})
        text = self.page(root, "dev").read_text()
        self.assertEqual([line for line in text.splitlines() if re.match(r"- \*\*(feedback-to|rounds|on-limit):", line)], [])
        self.assertEqual(run_bare(root, "flow", "check", "dev").returncode, 0)

    def test_call_states_what_it_passes(self):
        root = self.shipped()
        review = self.stage(root, "review")
        call = ("flow", "call", "dev", "review", "--to", "review", "--wait", "--on", "PASSED=next", "--on", "REJECTED=build")
        original = self.page(root, "dev").read_bytes()
        self.ok(root, *call)
        self.ok(root, *call, "--with", "title=the task's title", "--with", "pr=the task's pull request")
        self.assertEqual(self.page(root, "dev").read_bytes(), original)
        self.twice(root, *call, "--with", "pr=the pull request", "--with", "title=its title")
        self.assertEqual(self.stage(root, "review"), {**review, "with": {"pr": "the pull request", "title": "its title"}})
        self.assertEqual(list(self.stage(root, "review")["with"]), ["pr", "title"])
        self.twice(root, *call, "--no-with")
        self.assertEqual(self.stage(root, "review"), {key: value for key, value in review.items() if key != "with"})
        self.twice(root, *call, "--with", "title=a title")
        self.assertEqual(self.stage(root, "review")["with"], {"title": "a title"})
        self.twice(root, "flow", "call", "dev", "review", "--none")
        self.assertEqual(self.stage(root, "review"), {key: value for key, value in review.items()
                                                      if key not in ("with", "calls", "wait", "on-result")})
        for extra in (("--with", "title"), ("--with", "a b=c"), ("--with", "a=b", "--with", "a=c"),
                      ("--with", "a= "), ("--with", "a=b", "--no-with")):
            self.refused(root, *call, *extra)
        self.refused(root, "flow", "call", "dev", "review", "--none", "--no-with")

    def test_branch_writes_the_label_of_a_line_the_page_holds(self):
        root = self.shipped()
        before = stages(root, "review")
        self.twice(root, "flow", "branch", "review", "review", "--to", "closed", "--if", 'nothing "left": to fix')
        after = stages(root, "review")
        label = {"from": "review", "to": "closed", "kind": "transition", "label": 'nothing "left": to fix'}
        self.assertEqual(after["lines"], [label if line["to"] == "closed" and line["kind"] == "transition" else line
                                          for line in before["lines"]])
        self.assertEqual(after["stages"], before["stages"])
        reopened = de_flow.parse_page((root / "docs/review/README.md").read_text(), "docs/review/README.md")[1]
        self.assertIn({key: label[key] for key in ("from", "to", "label")}, reopened["transitions"])
        for args in (("review", "review", "--to", "intake", "--if", "x"), ("review", "review", "--to", "closed"),
                     ("review", "review", "--to", "closed", "--if", " "), ("dev", "build", "--to", "verify", "--if", "x")):
            self.refused(root, "flow", "branch", *args)

    def test_branch_adds_a_label_where_the_line_has_none(self):
        root = self.scratch()
        (root / "docs" / "review").mkdir(parents=True)
        self.page(root, "review").write_text(REVIEW)
        self.twice(root, "flow", "branch", "review", "repair", "--to", "review", "--if", "a new head")
        self.assertTrue(self.page(root, "review").read_text().endswith(
            '    - from: repair\n      to: review\n      label: "a new head"\n---\n'))

    def test_show_json_carries_the_defaults(self):
        root = self.shipped()
        self.assertEqual(stages(root, "dev")["defaults"], {"concurrency": 2, "worktree": False})
        self.ok(root, "flow", "add", "release")
        self.assertNotIn("defaults", stages(root))


class ShippedPagesDeclareTheirHandOffs(unittest.TestCase):
    def shipped(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            (root / ".delegated-engineering.yaml").write_text("state: .spacedock-state\n")
            written = run(root, "pages", "write", str(root))
            self.assertEqual(written.returncode, 0, written.stderr)
            result = run(root, "flow", "show", "--json")
            self.assertEqual((result.returncode, result.stderr), (0, ""))
            return {w["name"]: w for w in json.loads(result.stdout)["workflows"]}

    def test_fixture_page_keys_agree_with_their_lines_and_callers(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            for page in (ROOT / "scripts/fixtures/flow-editor").glob("*.md"):
                folder = root / "docs" / page.stem
                folder.mkdir(parents=True)
                shutil.copy(page, folder / "README.md")
            result = run(root, "flow", "show", "--json")
            self.assertEqual(result.returncode, 0, result.stderr)
            flows = {w["name"]: w for w in json.loads(result.stdout)["workflows"]}
            self.assertEqual(set(flows), {"dev", "review", "plan", "learn", "council"})
        for name, flow in flows.items():
            with self.subTest(workflow=name):
                self.assertEqual(list(flow["inputs"]), flow["input-carries"])
                self.assertEqual(sorted(de_flow.openers_of(flow["on"])), sorted(flow["input-from"]))
                self.assertEqual(flow["outputs"], {"results": flow["output-results"],
                                                   "description": flow["output-hands-back"]})
                for stage in flow["stages"]:
                    if "calls" in stage:
                        self.assertEqual(list(stage["with"]), list(flows[stage["calls"]]["inputs"]), stage["name"])

    def test_dev_review_results_go_on_and_back_to_the_build(self):
        dev = self.shipped()["dev"]
        self.assertEqual(de_flow.routes_of(dev["stages"], [], "review"),
                         [("PASSED", "learn"), ("REJECTED", "build")])
        self.assertEqual(next(s for s in dev["stages"] if s["name"] == "review")["results"], ["PASSED", "REJECTED"])

    def test_show_reads_the_hand_offs_and_the_councils_any(self):
        flows = self.shipped()
        calls = {}
        for name, flow in flows.items():
            for stage in flow["stages"]:
                if "calls" in stage:
                    calls[(name, stage["name"])] = (stage["calls"], stage["wait"], stage.get("on-result"))
        self.assertEqual(calls, {
            ("plan", "filed"): ("dev", False, None),
            ("dev", "review"): ("review", True, ["PASSED=next", "REJECTED=build"]),
            ("learn", "proposed"): ("council", True, ["ruled=next", "his=next", "unavailable=next"]),
            ("learn", "closed"): ("dev", False, None),
            ("review", "repair"): ("dev", False, None),
        })
        self.assertEqual(flows["council"]["input-from"], ["any"])
        self.assertEqual(flows["plan"]["output-results"], ["PASSED"])
        self.assertIn("review/repair", flows["dev"]["input-from"])
        self.assertIn("person", flows["dev"]["input-from"])
        self.assertIn("learn/proposed", flows["dev"]["input-from"])
        self.assertIn("learn/proposed", flows["plan"]["input-from"])
        self.assertEqual(flows["council"]["output-results"], ["ruled", "his", "unavailable"])


class FlowViewTests(unittest.TestCase):
    def test_view_writes_one_self_contained_page(self):
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder, "dev.html")
            done = run(ROOT, "flow", "view", "dev", "--no-open", "--out", str(target))
            self.assertEqual((done.returncode, done.stdout.strip()), (0, str(target.resolve())), done.stderr)
            page = target.read_text(encoding="utf-8")
            holder = re.search(r'id="flow-data" data-workflow="([^"]+)"', page)
            self.assertEqual(holder.group(1), target.stem)
            self.assertNotRegex(page, r"""(src|href)=["']https?:""")
            data = json.loads(re.search(r'id="flow-data"[^>]*>(.*?)</script>', page, re.S).group(1))
            self.assertEqual(data["schema"], 1)
            self.assertIn("dev", [flow["name"] for flow in data["workflows"]])
            self.assertEqual(page.count("</script>"), 2)

    def test_view_refuses_what_it_cannot_show(self):
        self.assertEqual(run(ROOT, "flow", "view", "nosuch", "--no-open").returncode, 2)
        self.assertEqual(run(ROOT, "flow", "view").returncode, 2)


class FlowRebuild(unittest.TestCase):
    # see docs/adr/0027-a-command-may-write-any-field-of-a-workflow-page.md

    EXCLUDED = {"commissioned-by", "generated-from", "extensions", "adr-path", "migrations-path"}

    def fields(self, path):
        text = path.read_text(encoding="utf-8").replace("\r\n", "\n")
        found, data = de_flow.parse_page(text, path.name)
        fields = dict(data.get("header", {}))
        # Neither reader keeps the project's own top-level keys, so they are read here.
        for line in found[1].split("\n"):
            pair = re.fullmatch(r"([a-z-]+):(?: (.+))?", line)
            if not pair or pair[1] in fields or pair[1] in self.EXCLUDED or pair[1] == "stages":
                continue
            value = pair[2]
            fields[pair[1]] = json.loads(value) if value.startswith('"') else value
        for key in self.EXCLUDED:
            fields.pop(key, None)
        return fields, data.get("defaults", {}), data["states"], data.get("transitions", [])

    def commands(self, name, fields, defaults, states, moves):
        first, *middle, last = states
        yield ["make", name, first["name"], "--title", name, "--first-title", first["name"],
               "--last-stage", last["name"]]
        page = ["page", name]
        for key in ("description", "entity-type", "entity-label", "entity-label-plural", "trunk", "state"):
            if key in fields:
                page += [f"--{key}", fields[key]]
        for entry in fields.get("load", []):
            (kind, value), = entry.items()
            page += ["--load", f"{kind}:{value}"]
        if "concurrency" in defaults:
            page += ["--default-concurrency", str(defaults["concurrency"])]
        if "worktree" in defaults:
            page += ["--default-worktree" if defaults["worktree"] else "--no-default-worktree"]
        yield page
        for state in middle:
            yield ["stage", "add", name, state["name"]]
        for state in states:
            edit = []
            if "description" in state:
                edit += ["--description", state["description"]]
            for skill in state.get("skills", []):
                edit += ["--skill", skill if isinstance(skill, str) else f"{skill['skill']}={skill['if']}"]
            edit += [f"--{key}" for key in ("gate", "fresh", "worktree") if state.get(key)]
            if "results" in state:
                edit += ["--results", ",".join(state["results"])]
            for step in state.get("steps", []):
                edit += ["--join", f"{step['uses']}@{step['at']}"]
            if edit:
                yield ["set", name, state["name"], *edit]
            loop = [word for key, flag in (("feedback-to", "--back-to"), ("rounds", "--rounds"),
                                           ("on-limit", "--on-limit"), ("tell", "--tell"))
                    if key in state for word in (flag, str(state[key]))]
            if loop:
                yield ["loop", name, state["name"], *loop]
            if "calls" in state:
                call = ["call", name, state["name"], "--to", state["calls"]]
                if "wait" in state:
                    call.append("--wait" if state["wait"] else "--no-wait")
                for answer in state.get("on-result", []):
                    call += ["--on", answer]
                for key, text in state.get("with", {}).items():
                    call += ["--with", f"{key}={text}"]
                yield call
        for move in moves:
            yield ["result", name, move["from"], "--label", move["label"], "--to", move["to"]]
        # `result` keeps the move to the next stage as PASSED beside some first named lines.
        names = [state["name"] for state in states]
        for source in dict.fromkeys(move["from"] for move in moves):
            named = [move for move in moves if move["from"] == source]
            state = states[names.index(source)]
            listed = state.get("results", "feedback-to" in state)
            if ((named[0]["to"] != names[names.index(source) + 1] or listed)
                    and not state.get("wait") and "PASSED" not in [move["label"] for move in named]):
                yield ["result", name, source, "--label", "PASSED", "--none"]
        io = []
        if "input-carries" in fields:
            io += ["--carries", ",".join(fields["input-carries"])]
        for who in fields.get("input-from", []):
            io += ["--from", who]
        if "output-results" in fields:
            io += ["--results", ",".join(fields["output-results"])]
        if "output-hands-back" in fields:
            io += ["--hands-back", fields["output-hands-back"]]
        for key, stated in fields.get("inputs", {}).items():
            io += ["--input", f"{key}={stated['description']}"]
        if io:
            yield ["io", name, *io]

    def test_the_shipped_pages_are_rebuilt_by_commands_alone(self):
        originals = sorted(path for path in ROOT.glob("docs/*/README.md")
                           if re.search(r"^stages:", path.read_text(encoding="utf-8"), re.M))
        self.assertTrue(originals)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        for original in originals:
            for command in self.commands(original.parent.name, *self.fields(original)):
                result = run_bare(root, "flow", *command)
                self.assertEqual((result.returncode, result.stderr), (0, ""), command)
        for original in originals:
            name = original.parent.name
            with self.subTest(name):
                checked = run_bare(root, "flow", "check", name)
                self.assertEqual((checked.returncode, checked.stdout), (0, "ok\n"), checked.stderr)
                fields, defaults, states, moves = self.fields(original)
                built, built_defaults, built_states, built_moves = self.fields(root / "docs" / name / "README.md")
                # `make` gives every new page a title, its first stage one, and these blocks, filled or not.
                if "title" not in fields:
                    built.pop("title", None)
                if "title" not in states[0]:
                    built_states[0].pop("title", None)
                for key in ("on", "inputs", "outputs"):
                    if key not in fields and built.get(key) == {}:
                        del built[key]
                self.assertEqual(built, fields)
                self.assertEqual(built_defaults, defaults)
                self.assertEqual(built_states, states)
                self.assertEqual(built_moves, moves)

    def test_odd_texts_are_read_back_as_given(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)

        def ok(*args):
            result = run_bare(root, "flow", *args)
            self.assertEqual((result.returncode, result.stderr), (0, ""), args)
            return result.stdout

        ok("make", "odd", "first", "--title", "Odd", "--first-title", "First", "--last-stage", "closed")
        ok("io", "odd", "--carries", "task")
        for value in ("true", "2fa", "null", ".github/x.md", ".inf", "a: b", 'say "hi"', "it's", "$HOME",
                      "# not a comment", "back\\slash", "a\tb"):
            with self.subTest(value):
                ok("page", "odd", "--description", value, "--load", f"file:{value}")
                ok("io", "odd", "--input", f"task={value}")
                flow = json.loads(ok("show", "--json", "odd"))["workflows"][0]
                self.assertEqual((flow["description"], flow["load"], flow["inputs"]["task"]["description"]),
                                 (value, [{"file": value}], value))
        self.assertEqual([stage["name"] for stage in flow["stages"]], ["first", "closed"])


if __name__ == "__main__":
    unittest.main()

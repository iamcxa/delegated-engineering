"""The deferred-fault lookup, run against a throwaway folder of cards."""
import shutil
import subprocess
import sys
import tempfile
import unittest
import io
import os
from contextlib import redirect_stdout
from unittest import mock
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import deferred  # noqa: E402

LINE = "src/parser.py | rv-one/f1 | drops the last row"


def card(deferred_lines, before="", after=""):
    return f"---\nstatus: closed\n---\n\n{before}## Deferred\n\n{deferred_lines}\n{after}"


class Lookup(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.dir, True)

    def put(self, name, text):
        path = self.dir / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def find(self, *paths):
        return deferred.lookup(self.dir, paths)

    def test_closed_card_line_is_printed(self):
        self.put("rv-one.md", card(f"- {LINE}"))
        self.assertEqual(self.find("src/parser.py"), [LINE])

    def test_archived_card_line_is_printed(self):
        self.put("_archive/rv-old.md", card(f"- {LINE}"))
        self.assertEqual(self.find("src/parser.py"), [LINE])

    def test_other_file_is_not_printed(self):
        self.put("rv-one.md", card(f"- {LINE}"))
        self.assertEqual(self.find("src/other.py"), [])

    def test_none_is_never_matched(self):
        self.put("rv-one.md", card("- none | rv-one/f2 | a fault with no file"))
        self.assertEqual(self.find("none", "src"), [])

    def test_directory_matches_files_under_it_but_not_a_name_prefix(self):
        self.put("rv-one.md", card(f"- {LINE}"))
        self.assertEqual(self.find("src/"), [LINE])
        self.assertEqual(self.find("./src"), [LINE])
        self.assertEqual(self.find("src/par"), [])

    def test_summary_containing_the_separator_is_printed_whole(self):
        line = "src/a.py | pr-1/F1 | A | B"
        self.put("rv-one.md", card(f"- {line}"))
        self.assertEqual(self.find("src/a.py"), [line])

    def test_bullet_under_a_later_top_heading_is_ignored(self):
        self.put("rv-one.md", card("There are none.", after="\n# Appendix\n\n- src/parser.py | rv-one/f7 | under a top heading\n"))
        self.assertEqual(self.find("src/parser.py"), [])

    def test_third_level_heading_does_not_end_the_section(self):
        self.put("rv-one.md", card(f"### Parser\n\n- {LINE}"))
        self.assertEqual(self.find("src/parser.py"), [LINE])

    def test_text_outside_the_section_is_ignored(self):
        before = "## Findings\n\n- src/parser.py | rv-one/f9 | a bullet under findings\n\n"
        after = "\n## Notes\n\n- src/parser.py | rv-one/f8 | a bullet after the section\n"
        self.put("rv-one.md", card("There are none.", before, after))
        self.assertEqual(self.find("src/parser.py"), [])

    def test_fenced_example_under_another_heading_is_ignored(self):
        before = "## Proof\n\n```\n## Deferred\n\n- src/parser.py | rv-one/f5 | inside a fence\n```\n\n"
        self.put("rv-one.md", card("There are none.", before))
        self.assertEqual(self.find("src/parser.py"), [])

    def test_fence_inside_the_section_is_skipped_and_real_lines_around_it_print(self):
        other = "src/parser.py | rv-one/f2 | after the fence"
        fenced = "```\n- src/parser.py | rv-one/f5 | inside a fence\n```"
        self.put("rv-one.md", card(f"- {LINE}\n\n{fenced}\n\n- {other}"))
        self.assertEqual(self.find("src/parser.py"), [LINE, other])

    def test_tilde_fence_is_skipped(self):
        fenced = "  ~~~\n- src/parser.py | rv-one/f5 | inside a fence\n  ~~~"
        self.put("rv-one.md", card(f"{fenced}\n- {LINE}"))
        self.assertEqual(self.find("src/parser.py"), [LINE])

    def test_malformed_line_is_ignored(self):
        self.put("rv-one.md", card("- src/parser.py | rv-one/f1\n* src/parser.py | rv-one/f3 | not a dash bullet"))
        self.assertEqual(self.find("src/parser.py"), [])

    def test_card_without_section_and_empty_folder_give_nothing(self):
        self.assertEqual(self.find("src/parser.py"), [])
        self.put("rv-one.md", "---\nstatus: closed\n---\n\n## Findings\n")
        self.assertEqual(self.find("src/parser.py"), [])

    def test_line_number_suffix_matches_and_is_kept(self):
        self.put("rv-one.md", card("- src/parser.py:42 | rv-one/f1 | drops the last row"))
        self.assertEqual(self.find("src/parser.py"), ["src/parser.py:42 | rv-one/f1 | drops the last row"])

    def test_dot_matches_every_recorded_file_except_none(self):
        self.put("rv-one.md", card(f"- {LINE}\n- none | rv-one/f2 | no file"))
        self.assertEqual(self.find("."), [LINE])

    def test_path_is_normalised_on_both_sides(self):
        self.put("rv-one.md", card("- src//./parser.py | rv-one/f1 | drops the last row"))
        self.assertEqual(len(self.find("src/./parser.py")), 1)
        self.assertEqual(len(self.find("./src/../src/")), 1)

    def test_escaping_or_absolute_path_matches_nothing(self):
        self.put("rv-one.md", card(f"- {LINE}"))
        for path in ("..", "../src", "src/../..", "/src/parser.py"):
            self.assertEqual(self.find(path), [])

    def test_only_cards_are_read(self):
        self.put("pr-1/index.md", card(f"- {LINE}"))
        self.put("pr-1/proof.md", card("- src/a.py | pr-1/f2 | from an attachment"))
        self.put("_archive/rv-two.md", card("- src/b.py | rv-two/f1 | archived"))
        self.put("_archive/pr-2/index.md", card("- src/c.py | pr-2/f1 | archived folder card"))
        self.put("_archive/pr-2/proof.md", card("- src/d.py | pr-2/f2 | attachment"))
        self.put("pr-1/deeper/index.md", card("- src/e.py | pr-1/f3 | too deep"))
        self.put("_archive/old/rv-three.md", card("- src/f.py | rv-three/f1 | too deep"))
        self.assertEqual([l.split(" | ")[0] for l in self.find(".")], ["src/parser.py", "src/b.py", "src/c.py"])

    def test_cards_in_a_separate_state_folder_are_all_read(self):
        state = self.dir / deferred.STATE
        stub = self.dir / "stub"
        stub.write_text(f"#!/bin/sh\nprintf '%s\\n' '{{\"entity_dir\":\"{state}\",\"state_backend\":\"split-root\"}}'\n")
        stub.chmod(0o755)
        self.put("README.md", "# workflow\n")
        self.put(f"{deferred.STATE}/README.md", card("- src/x.py | readme/f1 | not a card"))
        self.put(f"{deferred.STATE}/rv-one.md", card("- src/a.py | rv-one/f1 | flat"))
        self.put(f"{deferred.STATE}/pr-1/index.md", card("- src/b.py | pr-1/f1 | folder"))
        self.put(f"{deferred.STATE}/_archive/rv-two.md", card("- src/c.py | rv-two/f1 | archived"))
        self.put(f"{deferred.STATE}/{deferred.STATE}/index.md", card("- src/d.py | nested/f1 | nested state"))
        out = io.StringIO()
        with mock.patch.dict(os.environ, {"SPACEDOCK_BIN": str(stub)}), redirect_stdout(out):
            self.assertEqual(deferred.main(["deferred.py", str(self.dir), "."]), 0)
        self.assertEqual([l.split(" | ")[0] for l in out.getvalue().splitlines()], ["src/a.py", "src/b.py", "src/c.py"])


class Command(unittest.TestCase):
    def run_cli(self, *args):
        return subprocess.run([sys.executable, "-B", str(ROOT / "scripts" / "deferred.py"), *args], capture_output=True, text=True)

    def test_without_paths_prints_usage_and_exits_1(self):
        done = self.run_cli("somewhere")
        self.assertEqual(done.returncode, 1)
        self.assertIn("deferred.py <review workflow dir>", done.stdout)

    def test_prints_only_matched_lines(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "rv-one.md").write_text(card(f"- {LINE}"))
            hit, miss = self.run_cli(tmp, "src"), self.run_cli(tmp, "docs")
        self.assertEqual((hit.returncode, hit.stdout), (0, LINE + "\n"))
        self.assertEqual((miss.returncode, miss.stdout), (0, ""))

    def test_missing_or_non_folder_exits_2_naming_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            (Path(tmp) / "plain").write_text("x")
            for name in ("absent", "plain"):
                done = self.run_cli(str(Path(tmp) / name), "src")
                self.assertEqual((done.returncode, done.stdout), (2, ""))
                self.assertIn(name, done.stderr)


if __name__ == "__main__":
    unittest.main()

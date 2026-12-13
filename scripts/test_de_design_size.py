import importlib.util
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('de_design_size', ROOT / 'bin/de_design_size.py')
design_size = importlib.util.module_from_spec(spec)
spec.loader.exec_module(design_size)


class DesignSizeTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def add(self, path, size):
        file = self.root / 'design' / path
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(b'x' * size)

    def index(self, text):
        (self.root / 'design').mkdir(exist_ok=True)
        (self.root / 'design/INDEX.md').write_text(text, encoding='utf-8')

    def exit_status(self, *args):
        return subprocess.run([sys.executable, str(ROOT / 'bin/de'), 'check', 'design-size', *args],
                              capture_output=True).returncode

    def test_folder_over_the_limit_is_held_with_its_three_largest_files(self):
        self.add('big/a.html', 100)
        self.add('big/shots/one.png', 600_000)
        self.add('big/shots/two.png', 500_000)
        self.add('big/b.css', 200)
        self.assertEqual(design_size.held(self.root), [
            ('big', 1_100_300, [('shots/one.png', 600_000), ('shots/two.png', 500_000), ('b.css', 200)])])
        self.assertEqual(self.exit_status(str(self.root)), 1)

    def test_a_reason_in_the_index_releases_the_folder(self):
        self.add('big/a.png', 1_000_001)
        self.index('# Designs\n\n| Folder | Reason |\n| --- | --- |\n| design/big | screenshots are the record |\n')
        self.assertEqual(design_size.held(self.root), [])
        self.assertEqual(self.exit_status(str(self.root)), 0)

    def test_a_row_without_a_reason_or_for_another_folder_does_not_release(self):
        self.add('big-board/a.png', 1_000_001)
        for line in ('| design/big-board | |', '| design/big-board |  |', '| design/big | a reason |'):
            with self.subTest(line=line):
                self.index(line + '\n')
                self.assertEqual([slug for slug, _, _ in design_size.held(self.root)], ['big-board'])
                self.assertEqual(self.exit_status(str(self.root)), 1)

    def test_anything_but_plain_table_rows_exits_two(self):
        self.add('big/a.png', 1_000_001)
        for name, text in (
            ('fenced example', '```text\n| design/big | Example only |\n```\n'),
            ('tilde fence', '~~~\n| design/big | Example only |\n~~~\n'),
            ('pseudo-closer', '```text\n```<!-- literal code -->\n| design/big | Example only |\n```\n\n| design/big | |\n'),
            ('comment opener in a fence', '```text\n<!-- example\n```\n\n| design/big | Screenshots preserve states |\n\n<!-- note -->\n'),
            ('comment placeholder', '| design/big | <!-- add a reason here --> |\n<!-- note -->\n'),
            ('prose line', 'Designs we keep.\n| design/big | Screenshots preserve states |\n'),
            ('bullet row', '- design/big | the board | Screenshots preserve states\n'),
            ('three cells', '| design/big | the board | Screenshots preserve states |\n'),
            ('old line format', 'big | the board | Screenshots preserve states\n'),
        ):
            with self.subTest(name=name):
                self.index(text)
                with self.assertRaises(ValueError):
                    design_size.held(self.root)
                self.assertEqual(self.exit_status(str(self.root)), 2)

    def test_the_error_names_the_line_number(self):
        self.add('big/a.png', 1_000_001)
        self.index('# Designs\n\n| Folder | Reason |\n| --- | --- |\nprose\n')
        with self.assertRaises(ValueError) as raised:
            design_size.held(self.root)
        self.assertEqual(raised.exception.line, 5)
        self.assertEqual(self.exit_status(str(self.root)), 2)

    def test_an_html_comment_anywhere_in_the_index_exits_two_naming_its_line(self):
        self.add('big/a.png', 1_000_001)
        header = '# Designs\n\n| Folder | Reason |\n| --- | --- |\n'
        for name, rows in (
            ('only a placeholder', '| design/big | <!-- add a reason here --> |\n'),
            ('placeholder before a standalone comment', '| design/big | <!-- add a reason here --> |\n<!-- note -->\n'),
            ('a reason with a trailing comment', '| design/big | Screenshots preserve states <!-- why --> |\n'),
        ):
            with self.subTest(name=name):
                self.index(header + rows)
                with self.assertRaises(design_size.IndexLineError) as raised:
                    design_size.held(self.root)
                self.assertEqual(raised.exception.line, 5)
                self.assertEqual(self.exit_status(str(self.root)), 2)

    def test_a_folder_at_the_limit_passes(self):
        self.add('small/a.png', 1_000_000)
        self.assertEqual(design_size.held(self.root), [])

    def test_files_directly_in_design_are_not_a_folder(self):
        self.add('loose.png', 1_000_001)
        self.assertEqual(design_size.held(self.root), [])

    def test_no_design_folder_passes(self):
        self.assertEqual(self.exit_status(str(self.root)), 0)

    def test_what_cannot_be_read_exits_two(self):
        self.assertEqual(self.exit_status(str(self.root / 'missing')), 2)
        self.assertEqual(self.exit_status(), 2)
        (self.root / 'design/INDEX.md').mkdir(parents=True)
        self.assertEqual(self.exit_status(str(self.root)), 2)

    def test_a_root_that_cannot_be_searched_exits_two(self):
        self.add('big/a.html', 1_000_001)
        self.addCleanup(self.root.chmod, 0o700)
        self.root.chmod(0)
        if os.access(self.root, os.X_OK):
            self.skipTest('test user can search the directory despite mode 000')
        self.assertEqual(self.exit_status(str(self.root)), 2)

    def test_a_design_folder_that_can_be_listed_but_not_searched_exits_two(self):
        self.add('board/screen.html', 1_000_001)
        self.index('board | Release preview |\n')
        design = self.root / 'design'
        self.addCleanup(design.chmod, 0o700)
        design.chmod(0o644)
        if os.access(design, os.X_OK):
            self.skipTest('test user can search the directory despite its mode')
        self.assertEqual(self.exit_status(str(self.root)), 2)

    def test_an_index_entry_that_cannot_be_read_exits_two(self):
        self.add('big/a.html', 1_000_001)
        (self.root / 'design/INDEX.md').symlink_to('missing.md')
        self.assertEqual(self.exit_status(str(self.root)), 2)


if __name__ == '__main__':
    unittest.main()

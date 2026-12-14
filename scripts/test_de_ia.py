import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('de_ia', ROOT / 'bin/de_ia.py')
ia = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ia)

INDEX = 'docs/ia/README.md'
CARD = 'docs/dev/.spacedock-state/card.md'
BOARD = 'design/list/board.html'
STYLE = 'design/list/board.css'
TABLE = '| Pattern | Screens | Breakpoints |\n| --- | --- | --- |\n'
FULL = TABLE + '| list | `design/list` | 600px 1099px |\n'
ORDERS = '| Order summary | `design/orders` | 960px |\n'
SHARED = '| Order summary | `design/orders`, `design/shipping` | 960px, 680px |\n'
CSS = 'design/shipping/layout.css'
RULE = '@media (max-width: 680px) { main { display: block; } }\n'
PRODUCT = {
    CARD: 'Design: `design/list/board.html`\n',
    BOARD: '<style>@media (max-width: 600px) { a {} }</style>',
    STYLE: '@media screen and (min-width:1099px) and (min-height: 500px) { a {} }\na { max-width: 320px }\n',
}


class IaTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)

    def write(self, files):
        for name, text in files.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding='utf-8')

    def found(self):
        return ia.findings(self.root)

    def run_de(self, *args):
        return subprocess.run([str(ROOT / 'bin/de'), 'check', 'ia', *args], capture_output=True, text=True)

    def test_indexed_product_passes(self):
        self.write({**PRODUCT, INDEX: FULL})
        self.assertEqual(self.found(), [])
        self.assertEqual(self.run_de(str(self.root)).returncode, 0)

    def test_screen_without_entry(self):
        self.write({**PRODUCT, INDEX: TABLE + '| list | `design/list-two` | 600px 1099px |\n'})
        self.assertEqual(self.found(), [('screen', 'design/list')])
        self.assertEqual(self.run_de(str(self.root)).returncode, 1)

    def test_unlisted_breakpoints_in_html_and_css(self):
        self.write({**PRODUCT, INDEX: TABLE + '| list | `design/list` | 1600px 11099px |\n'})
        self.assertEqual(self.found(), [('breakpoint', STYLE, '1099'),
                                        ('breakpoint', BOARD, '600')])

    def test_range_syntax(self):
        self.write({INDEX: '', STYLE: '@media (600px <= width < 900px) { a {} }'})
        self.assertEqual(self.found(), [('breakpoint', STYLE, '600'),
                                        ('breakpoint', STYLE, '900')])

    def test_anything_but_plain_table_rows_exits_two_naming_the_line(self):
        self.write(PRODUCT)
        row = '| Search | `design/search` | 680px |\n'
        for name, text, line in (
            ('prose after the table', FULL + '\nTODO: add `design/search` and 650px.\n', 5),
            ('fenced example', TABLE + '```md\n' + row + '```\n', 3),
            ('tilde fence', TABLE + '~~~\n' + row + '~~~\n', 3),
            ('fence inside a fence', TABLE + '~~~md\n```\n' + row + '```\n~~~\n', 3),
            ('fence in a list item', '1. Example:\n\n   ```md\n   ' + row + '   ```\n', 1),
            ('indented code row', TABLE + '    ' + row, 3),
            ('list item', TABLE + '- Search | `design/search` | 680px\n', 3),
            ('comment row', TABLE + '<!--\n' + row + '-->\n', 3),
            ('comment inside a row', TABLE + '| Search | `design/search` | 680px <!-- why --> |\n', 3),
            ('comment in a heading', '# Index <!-- draft -->\n' + TABLE, 1),
            ('row without its opening pipe', TABLE + 'Search | `design/search` | 680px |\n', 3),
            ('row without its closing pipe', TABLE + '| Search | `design/search` | 680px\n', 3),
            ('line after a blank line', TABLE + '\n\n    \nnotes\n', 6),
        ):
            with self.subTest(name=name):
                self.write({INDEX: text})
                with self.assertRaises(ia.IndexLineError) as raised:
                    self.found()
                self.assertEqual(raised.exception.line, line)
                self.assertEqual(self.run_de(str(self.root)).returncode, 2)

    def test_a_screens_cell_holds_only_backticked_design_folders(self):
        self.write(PRODUCT)
        for name, cell, line in (
            ('a sub-path', '`design/list/board.html`', 3),
            ('a sub-path of an example folder', '`design/library/examples/a.html`', 3),
            ('a bare name', 'design/list', 3),
            ('prose around an entry', 'see `design/list`', 3),
            ('a trailing word', '`design/list` too', 3),
            ('a separator that is not a comma', '`design/list` `design/other`', 3),
            ('an empty cell', '', 3),
            ('no folder', '`design/`', 3),
        ):
            with self.subTest(name=name):
                self.write({INDEX: TABLE + f'| list | {cell} | 600px |\n'})
                with self.assertRaises(ia.IndexLineError) as raised:
                    self.found()
                self.assertEqual(raised.exception.line, line)
                self.assertEqual(self.run_de(str(self.root)).returncode, 2)

    def test_screens_entries_are_compared_as_a_set_of_folders(self):
        self.write({INDEX: TABLE + '| Search | `design/search-filters`,`design/results` | 680px |\n'
                                   '| Other | `design/list`  ,  `design/other` | |\n',
                    'docs/dev/.spacedock-state/a.md': 'Design: `design/search/board.css`\n'
                                                       'Design: `design/results/b.html`\n'
                                                       'Design: `design/list/b.html`\n'})
        self.assertEqual(self.found(), [('screen', 'design/search')])

    def test_an_index_entry_with_a_space_exits_two(self):
        self.write(PRODUCT)
        self.write({INDEX: TABLE + '| Search | `design/search filters` | 680px |\n'})
        with self.assertRaises(ia.IndexLineError) as raised:
            self.found()
        self.assertEqual(raised.exception.line, 3)
        self.assertEqual(self.run_de(str(self.root)).returncode, 2)

    def test_folder_with_trailing_period_is_its_own_screen(self):
        self.write({INDEX: TABLE + '| Search | `design/search.` | 680px |\n',
                    'docs/dev/.spacedock-state/search.md': 'Design: `design/search./board.css`\n',
                    'design/search./board.css': RULE})
        self.assertEqual(self.found(), [])
        self.write({INDEX: TABLE + '| Search | `design/search` | 680px |\n'})
        self.assertEqual(self.found(), [('screen', 'design/search.')])

    def test_a_design_value_not_in_the_form_exits_two(self):
        self.write(PRODUCT)
        for name, value, line in (
            ('a placeholder', 'none', 1),
            ('an approved-path placeholder', '<approved path>', 1),
            ('a comma after the folder', '`design/search, filters/board.css`', 1),
            ('no folder', '`design/`', 1),
            ('no value', '', 1),
        ):
            with self.subTest(name=name):
                self.write({CARD: f'Design: `design/list/board.html`\nDesign: {value}\n'})
                with self.assertRaises(ia.CardLineError) as raised:
                    self.found()
                self.assertEqual(raised.exception.line, 2)
                self.assertEqual(self.run_de(str(self.root)).returncode, 2)

    def test_a_table_without_a_screens_column_exits_two(self):
        self.write(PRODUCT)
        for name, text, line in (
            ('no Screens header', '| Pattern | Breakpoints |\n| --- | --- |\n| list | 600px |\n', 1),
            ('Screens only as a longer name', '| Pattern | Screens shown |\n| --- | --- |\n', 1),
            ('rows with no header', '| list | `design/list` | 600px |\n', 1),
            ('second table without Screens', FULL + '\n| Pattern | Notes |\n| --- | --- |\n', 5),
            ('header without a separator', '| Pattern | Screens |\n| list | `design/list` |\n', 2),
            ('header ending the file', '| Pattern | Screens |\n', 2),
        ):
            with self.subTest(name=name):
                self.write({INDEX: text})
                with self.assertRaises(ia.IndexLineError) as raised:
                    self.found()
                self.assertEqual(raised.exception.line, line)
                self.assertEqual(self.run_de(str(self.root)).returncode, 2)

    def test_an_escaped_pipe_anywhere_in_the_index_exits_two(self):
        self.write(PRODUCT)
        for name, text, line in (
            ('in a Pattern cell', TABLE + r'| Search \| Filters | `design/search` | 680px |' + '\n', 3),
            ('in a heading', '# Index \\| draft\n' + FULL, 1),
            ('in prose after the table', FULL + '\nnote \\| x\n', 5),
        ):
            with self.subTest(name=name):
                self.write({INDEX: text})
                with self.assertRaises(ia.IndexLineError) as raised:
                    self.found()
                self.assertEqual(raised.exception.line, line)
                self.assertEqual(self.run_de(str(self.root)).returncode, 2)

    def test_a_header_naming_two_screens_columns_exits_two(self):
        self.write(PRODUCT)
        text = '| Pattern | Screens | Screens |\n| --- | --- | --- |\n| list | `design/list` | `design/other` |\n'
        self.write({INDEX: text})
        with self.assertRaises(ia.IndexLineError) as raised:
            self.found()
        self.assertEqual(raised.exception.line, 1)
        self.assertEqual(self.run_de(str(self.root)).returncode, 2)

    def test_every_row_and_separator_has_as_many_cells_as_its_header(self):
        self.write(PRODUCT)
        for name, text, line in (
            ('separator with fewer cells', '| Pattern | Screens | Breakpoints |\n| --- |\n'
                                           '| list | `design/list` | 600px |\n', 2),
            ('separator with more cells', '| Pattern | Screens |\n| --- | --- | --- |\n'
                                          '| list | `design/list` |\n', 2),
            ('row with fewer cells', TABLE + '| list | `design/list` |\n', 3),
            ('row with more cells', TABLE + '| list | `design/list` | 600px | extra |\n', 3),
        ):
            with self.subTest(name=name):
                self.write({INDEX: text})
                with self.assertRaises(ia.IndexLineError) as raised:
                    self.found()
                self.assertEqual(raised.exception.line, line)
                self.assertEqual(self.run_de(str(self.root)).returncode, 2)

    def test_headings_and_blank_lines_are_allowed_in_the_index(self):
        self.write({**PRODUCT, INDEX: '# Product IA\n\n## Screens\n\n' + FULL + '\n'})
        self.assertEqual(self.found(), [])

    def test_a_css_string_is_not_a_media_rule(self):
        self.write({**PRODUCT, INDEX: FULL,
                    STYLE: 'pre::before { content: "@media (max-width: 770px) {"; }\n'
                           "pre::after { content: '@media (max-width: 880px) {'; }\n"
                           '@media (min-width: 1099px) { a {} }\n'})
        self.assertEqual(self.found(), [])

    def test_css_tokens_are_case_insensitive_and_equals_is_a_range(self):
        self.write({INDEX: '', STYLE: '@MEDIA (MAX-WIDTH: 770PX) { a {} }\n@media (width = 880px) { a {} }\n'
                                      '@media (900px = width) { a {} }\n'})
        self.assertEqual(self.found(), [('breakpoint', STYLE, '770'), ('breakpoint', STYLE, '880'),
                                        ('breakpoint', STYLE, '900')])

    def test_widths_are_compared_as_numbers(self):
        self.write({**PRODUCT, INDEX: TABLE + '| list | `design/list` | 600.0px 1099.50px |\n',
                    STYLE: '@media (min-width: 1099.5px) { a {} }\n'})
        self.assertEqual(self.found(), [])
        self.write({INDEX: TABLE + '| list | `design/list` | 600px 1099px |\n',
                    STYLE: '@media (min-width: 1099.0px) { a {} }\n@media (min-width: 1099.5px) { a {} }\n'})
        self.assertEqual(self.found(), [('breakpoint', STYLE, '1099.5')])

    def test_a_design_value_ends_its_folder_at_a_delimiter(self):
        self.write({INDEX: TABLE + '| Search | `design/search` | 680px |\n',
                    CARD: 'Design: `design/search filters/board.css`\n'
                          'Design: design/results page/mock.html#v1 (draft)\n'
                          'Design: `design/search/board.css` and `design/other/b.css`\n'
                          'Design: `design/unclosed folder/board.css\n'})
        self.assertEqual(self.found(), [('screen', 'design/results'),
                                        ('screen', 'design/unclosed')])

    def test_commented_out_media_rule_does_not_create_breakpoint(self):
        self.write({**PRODUCT, INDEX: FULL,
                    BOARD: '<!-- <style>@media (max-width: 1500px) { a {} }</style> -->'
                           '<style>@media (max-width: 600px) { a {} }</style>',
                    STYLE: '/* @media (max-width: 780px) { a {} } */\n'
                           '@media (min-width: 1099px) { a {} }\n'})
        self.assertEqual(self.found(), [])
        self.assertEqual(self.run_de(str(self.root)).returncode, 0)

    def test_quoted_comment_markers_preserve_active_width(self):
        self.write(self.round_two_product(TABLE + SHARED.replace(', 680px', '')))
        self.assertEqual(self.found(), [('breakpoint', CSS, '680')])
        self.write({CSS: 'main::before { content: "/*"; }\n' + RULE + 'main::after { content: "*/"; }\n'})
        self.assertEqual(self.found(), [('breakpoint', CSS, '680')])

    def round_two_product(self, index):
        return {
            'docs/dev/.spacedock-state/orders.md': 'Design: design/orders/board.html\n',
            'docs/dev/.spacedock-state/shipping.md': 'Design: design/shipping/board.html\n',
            'design/orders/board.html': '<style>@media (max-width: 960px) { main {} }</style>\n',
            'design/shipping/board.html': '<link rel="stylesheet" href="layout.css">\n',
            CSS: RULE,
            INDEX: index,
        }

    def test_no_index_still_lists_what_to_index(self):
        self.write(PRODUCT)
        self.assertEqual(self.found(), [('no-index',),
                                        ('screen', 'design/list'),
                                        ('breakpoint', STYLE, '1099'),
                                        ('breakpoint', BOARD, '600')])
        self.assertEqual(self.run_de(str(self.root)).returncode, 1)

    def test_which_lines_name_a_screen(self):
        self.write({
            INDEX: '',
            CARD: '  Design: design/indented/mock.html#v1 (yes)\n- Design: design/bulleted.\n'
                  'The `Design:` line names design/prose/\n',
            'docs/plan/.spacedock-state/_archive/old.md': 'Design: design/archived\n',
            'docs/dev/.spacedock-state/grouped/index.md': 'Design: design/folder-card\n',
            'docs/dev/.spacedock-state/card/walk/1.md': 'Design: design/example.html\n',
        })
        self.assertEqual(self.found(), [('screen', 'design/archived'),
                                        ('screen', 'design/bulleted.'),
                                        ('screen', 'design/folder-card'),
                                        ('screen', 'design/indented')])

    def round_three_product(self, board_head):
        search = 'design/search/board.html'
        self.write({
            'docs/dev/.spacedock-state/search.md': f'Design: {search}\n',
            search: board_head + f'<style>{RULE}</style>\n',
            INDEX: TABLE + '| Navigation | `design/orders` | 800px |\n',
        })
        return search

    def test_html_text_and_comments_never_reach_the_css_scan(self):
        search = self.round_three_product('<title>Search: design/*</title>\n<p>see /* here</p>\n')
        self.write({INDEX: TABLE + '| Board search | `design/search` | |\n'})
        self.assertEqual(self.found(), [('breakpoint', search, '680')])
        self.write({search: '<!-- /* --><style>/* a */' + RULE + '</style><div style="width: 700px"></div>\n'})
        self.assertEqual(self.found(), [('breakpoint', search, '680')])
        self.write({search: '<!-- <style>@media (max-width: 1500px) { a {} }</style> --><p>@media (max-width: 1400px) {</p>\n'})
        self.assertEqual(self.found(), [])

    def test_unreadable_root_or_usage_exits_two(self):
        self.write({'file': ''})
        for args in ((), (str(self.root / 'missing'),), (str(self.root / 'file'),), ('a', 'b')):
            with self.subTest(args=args):
                self.assertEqual(self.run_de(*args).returncode, 2)


class IaScreenNames(unittest.TestCase):
    TABLE = '| Pattern | Screens | Breakpoints |\n| --- | --- | --- |\n'

    def check_missing(self, designs, indexed, missing):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)
            for name, design in zip(('search', 'filters'), designs):
                path = root / f'docs/dev/.spacedock-state/{name}.md'
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(f'Design: `{design}`\n', encoding='utf-8')
            for screen in ('design/search', 'design/search filters'):
                path = root / screen / 'board.css'
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text('@media (max-width: 680px) { main {} }\n', encoding='utf-8')
            index = root / INDEX
            index.parent.mkdir(parents=True, exist_ok=True)
            index.write_text(self.TABLE + f'| Search | `{indexed}` | 680px |\n', encoding='utf-8')
            run = subprocess.run([str(ROOT / 'bin/de'), 'check', 'ia', str(root)],
                                 capture_output=True, text=True)
            missing_screens = {finding[1] for finding in ia.findings(root) if finding[0] == 'screen'}
            self.assertEqual(missing_screens, set() if missing is None else {missing})
            self.assertEqual(run.returncode, 0 if missing is None else 1)

    def test_index_entry_for_longer_name_does_not_cover_shorter_screen(self):
        self.check_missing(('design/search/board.css', 'design/search-filters/board.css'),
                           indexed='design/search-filters', missing='design/search')

    def test_a_card_folder_ends_at_its_first_space(self):
        self.check_missing(('design/search/board.css', 'design/search filters'),
                           indexed='design/search', missing=None)


if __name__ == '__main__':
    unittest.main()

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
FULL = '| list | design/list/board.html | 600px 1099px |\n'
TABLE = '| Pattern | Screens | Breakpoints |\n| --- | --- | --- |\n'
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
        self.write({**PRODUCT, INDEX: '| list | design/list-two/ design/list.html | 600px 1099px |\n'})
        self.assertEqual(self.found(), [('screen', 'design/list')])
        self.assertEqual(self.run_de(str(self.root)).returncode, 1)

    def test_unlisted_breakpoints_in_html_and_css(self):
        self.write({**PRODUCT, INDEX: '| list | ../../design/list/ | 1600px 11099px |\n'})
        self.assertEqual(self.found(), [('breakpoint', STYLE, '1099'),
                                        ('breakpoint', BOARD, '600')])

    def test_range_syntax(self):
        self.write({INDEX: '', STYLE: '@media (600px <= width < 900px) { a {} }'})
        self.assertEqual(self.found(), [('breakpoint', STYLE, '600'),
                                        ('breakpoint', STYLE, '900')])

    def test_mentions_outside_table_do_not_index_screens_or_breakpoints(self):
        self.write({**PRODUCT, INDEX: FULL + '\nTODO: Add `design/search` and its 650px breakpoint to the table.\n',
                    'docs/dev/.spacedock-state/search.md': 'Design: design/search/board.html\n',
                    'design/search/board.css': '@media (max-width: 650px) { main {} }\n'})
        self.assertEqual(self.found(), [('screen', 'design/search'),
                                        ('breakpoint', 'design/search/board.css', '650')])

    def test_commented_out_media_rule_does_not_create_breakpoint(self):
        self.write({**PRODUCT, INDEX: FULL,
                    BOARD: '<!-- <style>@media (max-width: 1500px) { a {} }</style> -->'
                           '<style>@media (max-width: 600px) { a {} }</style>',
                    STYLE: '/* @media (max-width: 780px) { a {} } */\n'
                           '@media (min-width: 1099px) { a {} }\n'})
        self.assertEqual(self.found(), [])
        self.assertEqual(self.run_de(str(self.root)).returncode, 0)

    def test_fenced_example_does_not_index_screen_or_width(self):
        self.write(self.round_two_product(TABLE + ORDERS))
        expected = [('screen', 'design/shipping'), ('breakpoint', CSS, '680')]
        self.assertEqual(self.found(), expected)
        self.write({INDEX: TABLE + ORDERS + '\nExample for later:\n\n```md\n' + TABLE + SHARED + '```\n'})
        self.assertEqual(self.found(), expected)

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
                  'Design: none\nDesign: <approved path>\nThe `Design:` line names design/prose/\n',
            'docs/plan/.spacedock-state/_archive/old.md': 'Design: design/archived\n',
            'docs/dev/.spacedock-state/grouped/index.md': 'Design: design/folder-card\n',
            'docs/dev/.spacedock-state/card/walk/1.md': 'Design: design/example.html\n',
        })
        self.assertEqual(self.found(), [('screen', 'design/archived'),
                                        ('screen', 'design/bulleted'),
                                        ('screen', 'design/folder-card'),
                                        ('screen', 'design/indented')])

    def round_three_product(self, board_head):
        search = 'design/search/board.html'
        self.write({
            'docs/dev/.spacedock-state/search.md': f'Design: {search}\n',
            search: board_head + f'<style>{RULE}</style>\n',
            INDEX: TABLE + '| Navigation | design/orders | 800px |\n',
        })
        return search

    def test_tilde_fence_is_not_closed_by_backtick_line(self):
        search = self.round_three_product('<title>Search</title>\n')
        expected = [('screen', 'design/search'), ('breakpoint', search, '680')]
        self.assertEqual(self.found(), expected)
        self.write({INDEX: TABLE + '| Navigation | design/orders | 800px |\n'
                    '\n~~~markdown\n```\n' + TABLE + '| Navigation | design/search | 680px |\n```\n~~~\n'})
        self.assertEqual(self.found(), expected)

    def test_fence_closes_only_on_same_char_and_at_least_as_long(self):
        search = self.round_three_product('')
        expected = [('screen', 'design/search'), ('breakpoint', search, '680')]
        row = '| Navigation | design/search | 680px |\n'
        for opener, wrong_closers, closer in (('````', '```\n~~~~\n', '`````'), ('~~~', '```\n', '~~~~')):
            with self.subTest(opener=opener):
                self.write({INDEX: TABLE + f'{opener}\n{wrong_closers}{row}{closer}\n| Other | design/orders | 800px |\n'})
                self.assertEqual(self.found(), expected)
        self.write({INDEX: TABLE + '```\nx\n```\n' + row})
        self.assertEqual(self.found(), [])

    def test_html_text_and_comments_never_reach_the_css_scan(self):
        search = self.round_three_product('<title>Search: design/*</title>\n<p>see /* here</p>\n')
        self.write({INDEX: TABLE + '| Board search | design/search | |\n'})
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


if __name__ == '__main__':
    unittest.main()

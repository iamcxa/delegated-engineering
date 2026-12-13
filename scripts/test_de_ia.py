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
        # reader: skills/design-align/SKILL.md
        return ia.findings(self.root)

    def run_de(self, *args):
        return subprocess.run([str(ROOT / 'bin/de'), 'check', 'ia', *args], capture_output=True, text=True)

    def test_indexed_product_passes(self):
        self.write({**PRODUCT, INDEX: FULL})
        self.assertEqual(self.found(), [])
        self.assertEqual(self.run_de(str(self.root)).returncode, 0)

    def test_screen_without_entry(self):
        self.write({**PRODUCT, INDEX: '| list | design/list-two/ design/list.html | 600px 1099px |\n'})
        self.assertEqual(self.found(), ['screen no entry: design/list'])
        self.assertEqual(self.run_de(str(self.root)).returncode, 1)

    def test_unlisted_breakpoints_in_html_and_css(self):
        self.write({**PRODUCT, INDEX: '| list | ../../design/list/ | 1600px 11099px |\n'})
        self.assertEqual(self.found(), [f'breakpoint unindexed: {STYLE} 1099px',
                                        f'breakpoint unindexed: {BOARD} 600px'])

    def test_range_syntax(self):
        self.write({INDEX: '', STYLE: '@media (600px <= width < 900px) { a {} }'})
        self.assertEqual(self.found(), [f'breakpoint unindexed: {STYLE} 600px',
                                        f'breakpoint unindexed: {STYLE} 900px'])

    def test_no_index_still_lists_what_to_index(self):
        self.write(PRODUCT)
        self.assertEqual(self.found(), [f'no index: {INDEX}',
                                        'screen no entry: design/list',
                                        f'breakpoint unindexed: {STYLE} 1099px',
                                        f'breakpoint unindexed: {BOARD} 600px'])
        self.assertEqual(self.run_de(str(self.root)).returncode, 1)

    def test_which_lines_name_a_screen(self):
        self.write({
            INDEX: '',
            CARD: '  Design: design/indented/mock.html#v1 (yes)\n- Design: design/bulleted.\n'
                  'Design: none\nDesign: <approved path>\nThe `Design:` line names design/prose/\n',
            'docs/plan/.spacedock-state/_archive/old.md': 'Design: design/archived\n',
            'docs/dev/.spacedock-state/card/walk/1.md': 'Design: design/example.html\n',
        })
        self.assertEqual(self.found(), ['screen no entry: design/archived',
                                        'screen no entry: design/bulleted',
                                        'screen no entry: design/indented'])

    def test_unreadable_root_or_usage_exits_two(self):
        self.write({'file': ''})
        for args in ((), (str(self.root / 'missing'),), (str(self.root / 'file'),), ('a', 'b')):
            with self.subTest(args=args):
                self.assertEqual(self.run_de(*args).returncode, 2)


if __name__ == '__main__':
    unittest.main()

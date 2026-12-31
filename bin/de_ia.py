import os
import re
import sys
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path
from typing import Literal, NoReturn, Optional, Union, cast

INDEX = 'docs/ia/README.md'
NoIndex = tuple[Literal['no-index']]
Screen = tuple[Literal['screen'], str]
Breakpoint = tuple[Literal['breakpoint'], str, str]
Finding = Union[NoIndex, Screen, Breakpoint]
DESIGN_LINE = re.compile(r'(?m)^[ \t]*(?:[-*][ \t]+)?Design:[ \t]*([^\n]*)')
DESIGN_VALUE = re.compile(r'`?design/([A-Za-z0-9._-]+)(?=[/`\s]|$)')
HEADING = re.compile(r'#{1,6}[ \t].*')
TABLE_ROW = re.compile(r'\|.*\|[ \t]*')
MEDIA = re.compile(r'@media[^{};]*\{', re.I)
WIDTH = re.compile(r'(?<![\w-])(?:(?:min|max)-)?width\s*(?::|[<>]=?|=)\s*(\d+(?:\.\d+)?)px'
                   r'|(?<![\w.])(\d+(?:\.\d+)?)px(?=\s*(?:[<>]=?|=)\s*width)', re.I)
INDEX_WIDTH = re.compile(r'(?<![\d.])(\d+(?:\.\d+)?)px(?!\w)', re.I)


class IndexLineError(ValueError):
    def __init__(self, line: int, reason: str = 'the index must be plain table rows') -> None:
        self.line = line
        super().__init__(f'{INDEX} line {line}: {reason}')


class CardLineError(ValueError):
    def __init__(self, path: str, line: int) -> None:
        self.line = line
        super().__init__(f'{path} line {line}: a Design: value must start with design/<folder>')


def read(path: Path) -> str:
    return path.read_text(encoding='utf-8', errors='replace')


class CssCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=False)
        self.css: list[str] = []
        self.in_style = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
        self.in_style = tag == 'style'
        self.css.extend(value for name, value in attrs if name == 'style' and value)

    def handle_endtag(self, tag: str) -> None:
        self.in_style = False

    def handle_data(self, data: str) -> None:
        if self.in_style:
            self.css.append(data)


def mask_css(css: str) -> str:
    out = []
    quote: Optional[str] = None
    i = 0
    while i < len(css):
        ch = css[i]
        if quote:
            if ch == '\\' and i + 1 < len(css):
                i += 2
                continue
            if ch in (quote, '\n'):
                out.append(ch)
                quote = None
            i += 1
        elif css.startswith('/*', i):
            end = css.find('*/', i + 2)
            i = len(css) if end < 0 else end + 2
            out.append(' ')
        else:
            if ch in '"\'':
                quote = ch
            out.append(ch)
            i += 1
    return ''.join(out)


def board_css(path: Path) -> str:
    text = read(path)
    if path.suffix == '.css':
        return mask_css(text)
    collector = CssCollector()
    collector.feed(text)
    collector.close()
    return mask_css('\n'.join(collector.css))


SEPARATOR_CELL = re.compile(r'[ \t]*:?-+:?[ \t]*')
SCREEN_ENTRIES = re.compile(r'[ \t]*`design/[A-Za-z0-9._-]+`(?:[ \t]*,[ \t]*`design/[A-Za-z0-9._-]+`)*[ \t]*')
SCREEN_ENTRY = re.compile(r'`design/([A-Za-z0-9._-]+)`')


def cells_of(row: str) -> list[str]:
    return row.strip().split('|')[1:-1]


def read_index(text: str) -> tuple[str, set[str]]:
    """Returns (rows text, set of `design/<folder>` read from every Screens cell). It holds only headings, blank lines and tables."""
    rows = []
    listed: set[str] = set()
    column: Optional[int] = None
    width: Optional[int] = None
    separator_due = False
    for number, line in enumerate(text.split('\n'), 1):
        line = line.rstrip('\r')
        if '<!--' in line:
            raise IndexLineError(number)
        if '\\|' in line:
            raise IndexLineError(number, 'an escaped pipe is not allowed in the index')
        if not line.strip() or HEADING.fullmatch(line):
            if separator_due:
                raise IndexLineError(number, 'a table header must be followed by its separator row')
            column = None
            continue
        if not TABLE_ROW.fullmatch(line):
            raise IndexLineError(number)
        rows.append(line)
        cells = cells_of(line)
        if column is None:
            names = [cell.strip() for cell in cells]
            if names.count('Screens') != 1:
                raise IndexLineError(number, 'the table header must name exactly one Screens column')
            column = names.index('Screens')
            width = len(cells)
            separator_due = True
            continue
        if separator_due:
            if len(cells) != width:
                raise IndexLineError(number, 'the separator row must have as many cells as its header')
            if not all(SEPARATOR_CELL.fullmatch(cell) for cell in cells):
                raise IndexLineError(number, 'a table header must be followed by its separator row')
            separator_due = False
            continue
        if len(cells) != width:
            raise IndexLineError(number, 'a table row must have as many cells as its header')
        if not SCREEN_ENTRIES.fullmatch(cells[column]):
            raise IndexLineError(number, 'a Screens cell holds only entries written as `design/<folder>`, '
                                         'separated by commas')
        listed.update('design/' + name for name in SCREEN_ENTRY.findall(cells[column]))
    if separator_due:
        raise IndexLineError(len(text.split('\n')), 'a table header must be followed by its separator row')
    return '\n'.join(rows), listed


def screens(root: Path) -> list[str]:
    found: set[str] = set()
    for pattern in ('*.md', '*/index.md', '_archive/*.md', '_archive/*/index.md'):
        for card in root.glob('docs/*/.spacedock-state/' + pattern):
            text = read(card)
            for match in DESIGN_LINE.finditer(text):
                value = DESIGN_VALUE.match(cast(str, match.group(1)))
                if not value:
                    raise CardLineError(card.relative_to(root).as_posix(), text.count('\n', 0, match.start()) + 1)
                found.add('design/' + cast(str, value.group(1)))
    return sorted(found)


def breakpoints(root: Path) -> list[tuple[str, str]]:
    def unreadable(error: OSError) -> NoReturn:
        raise error

    found: list[tuple[str, str]] = []
    if not (root / 'design').exists():
        return found
    for folder, _, names in os.walk(root / 'design', onerror=unreadable):
        for name in names:
            if not name.endswith(('.html', '.css')):
                continue
            path = Path(folder) / name
            widths: dict[Decimal, str] = {}
            for prelude in MEDIA.findall(board_css(path)):
                for before, after in WIDTH.findall(prelude):
                    widths.setdefault(Decimal(before or after), before or after)
            found.extend((path.relative_to(root).as_posix(), width) for width in widths.values())
    return sorted(found, key=lambda item: (item[0], Decimal(item[1])))


def findings(root: Union[str, Path]) -> list[Finding]:
    root = Path(root)
    os.listdir(root)
    try:
        index = read(root / INDEX)
    except FileNotFoundError:
        index = None
    out: list[Finding] = [('no-index',)] if index is None else []
    rows, entries = read_index(index or '')
    listed = {Decimal(width) for width in INDEX_WIDTH.findall(rows)}
    out.extend(('screen', screen) for screen in screens(root) if screen not in entries)
    out.extend(('breakpoint', board, width) for board, width in breakpoints(root)
               if Decimal(width) not in listed)
    return out


def line(finding: Finding) -> str:
    if finding[0] == 'screen':
        return f'screen no entry: {finding[1]}'
    if finding[0] == 'breakpoint':
        return f'breakpoint unindexed: {finding[1]} {finding[2]}px'
    return f'no index: {INDEX}'


def check_ia(plugin_root: Path, rest_args: list[str]) -> int:
    if len(rest_args) != 1:
        print('expected one product root', file=sys.stderr)
        return 2
    out = findings(rest_args[0])
    print('\n'.join(map(line, out)) if out else 'ok')
    return 1 if out else 0

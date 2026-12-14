import os
import re
import sys
from decimal import Decimal
from html.parser import HTMLParser
from pathlib import Path

INDEX = 'docs/ia/README.md'
DESIGN_LINE = re.compile(r'(?m)^[ \t]*(?:[-*][ \t]+)?Design:[ \t]*(`[^`\n]*|[^`\n]*)')
SCREEN = re.compile(r'design/([^/]+)')
HEADING = re.compile(r'#{1,6}[ \t].*')
TABLE_ROW = re.compile(r'\|.*\|[ \t]*')
MEDIA = re.compile(r'@media[^{};]*\{', re.I)
WIDTH = re.compile(r'(?<![\w-])(?:(?:min|max)-)?width\s*(?::|[<>]=?|=)\s*(\d+(?:\.\d+)?)px'
                   r'|(?<![\w.])(\d+(?:\.\d+)?)px(?=\s*(?:[<>]=?|=)\s*width)', re.I)
INDEX_WIDTH = re.compile(r'(?<![\d.])(\d+(?:\.\d+)?)px(?!\w)', re.I)


class IndexLineError(ValueError):
    def __init__(self, line):
        self.line = line
        super().__init__(f'{INDEX} line {line}: the index must be plain table rows')


def read(path):
    return path.read_text(encoding='utf-8', errors='replace')


class CssCollector(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.css = []
        self.in_style = False

    def handle_starttag(self, tag, attrs):
        self.in_style = tag == 'style'
        self.css.extend(value for name, value in attrs if name == 'style' and value)

    def handle_endtag(self, tag):
        self.in_style = False

    def handle_data(self, data):
        if self.in_style:
            self.css.append(data)


def mask_css(css):
    out = []
    quote = None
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


def board_css(path):
    text = read(path)
    if path.suffix == '.css':
        return mask_css(text)
    collector = CssCollector()
    collector.feed(text)
    collector.close()
    return mask_css('\n'.join(collector.css))


def table_rows(text):
    """The index's table rows. It holds only headings, blank lines and `|...|` rows; any other line raises."""
    rows = []
    for number, line in enumerate(text.split('\n'), 1):
        line = line.rstrip('\r')
        if '<!--' in line:
            raise IndexLineError(number)
        if not line.strip() or HEADING.fullmatch(line):
            continue
        if not TABLE_ROW.fullmatch(line):
            raise IndexLineError(number)
        rows.append(line)
    return '\n'.join(rows)


def row_tokens(rows):
    """Each cell's comma-separated parts, backticks and spaces trimmed. Folder names may hold spaces, so no split on spaces."""
    return [part.strip().strip('`').strip()
            for row in rows.split('\n') for cell in row.split('|') for part in cell.split(',')]


def holds(token, screen):
    """True when `screen` (`design/<folder>`) is the token or a path under it: the match ends at `/` or the end."""
    start = token.find(screen)
    while start != -1:
        end = start + len(screen)
        if (start == 0 or token[start - 1] == '/') and (end == len(token) or token[end] == '/'):
            return True
        start = token.find(screen, start + 1)
    return False


def screens(root):
    found = set()
    for pattern in ('*.md', '*/index.md', '_archive/*.md', '_archive/*/index.md'):
        for card in root.glob('docs/*/.spacedock-state/' + pattern):
            for written in DESIGN_LINE.findall(read(card)):
                screen = SCREEN.match(written.lstrip('`'))
                if screen:
                    found.add('design/' + screen.group(1).strip().rstrip('.'))
    return sorted(found)


def breakpoints(root):
    def unreadable(error):
        raise error

    found = []
    if not (root / 'design').exists():
        return found
    for folder, _, names in os.walk(root / 'design', onerror=unreadable):
        for name in names:
            if not name.endswith(('.html', '.css')):
                continue
            path = Path(folder) / name
            widths = {}
            for prelude in MEDIA.findall(board_css(path)):
                for before, after in WIDTH.findall(prelude):
                    widths.setdefault(Decimal(before or after), before or after)
            found.extend((path.relative_to(root).as_posix(), width) for width in widths.values())
    return sorted(found, key=lambda item: (item[0], Decimal(item[1])))


def findings(root):
    root = Path(root)
    os.listdir(root)
    try:
        index = read(root / INDEX)
    except FileNotFoundError:
        index = None
    out = [('no-index',)] if index is None else []
    rows = table_rows(index or '')
    listed = {Decimal(width) for width in INDEX_WIDTH.findall(rows)}
    tokens = row_tokens(rows)
    out.extend(('screen', screen) for screen in screens(root)
               if not any(holds(token, screen) for token in tokens))
    out.extend(('breakpoint', board, width) for board, width in breakpoints(root)
               if Decimal(width) not in listed)
    return out


def line(finding):
    if finding[0] == 'screen':
        return f'screen no entry: {finding[1]}'
    if finding[0] == 'breakpoint':
        return f'breakpoint unindexed: {finding[1]} {finding[2]}px'
    return f'no index: {INDEX}'


def check_ia(plugin_root, rest_args):
    if len(rest_args) != 1:
        print('expected one product root', file=sys.stderr)
        return 2
    out = findings(rest_args[0])
    print('\n'.join(map(line, out)) if out else 'ok')
    return 1 if out else 0

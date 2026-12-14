import os
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

INDEX = 'docs/ia/README.md'
DESIGN_LINE = re.compile(r'(?m)^[ \t]*(?:[-*][ \t]+)?Design:[ \t]*`?(design/[\w.-]+)')
FENCE_OPEN = re.compile(r'^ {0,3}(`{3,}|~{3,})(.*)$')
FENCE_CLOSE = re.compile(r'^ {0,3}(`{3,}|~{3,})[ \t]*$')
MEDIA = re.compile(r'@media[^{};]*\{')
WIDTH = re.compile(r'(?<![\w-])(?:(?:min|max)-)?width\s*(?::|[<>]=?)\s*(\d+(?:\.\d+)?)px'
                   r'|(?<![\w.])(\d+(?:\.\d+)?)px(?=\s*[<>]=?\s*width)')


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


def strip_css_comments(css):
    out = []
    quote = None
    i = 0
    while i < len(css):
        ch = css[i]
        if quote:
            out.append(ch)
            if ch == '\\' and i + 1 < len(css):
                out.append(css[i + 1])
                i += 2
                continue
            if ch in (quote, '\n'):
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
        return strip_css_comments(text)
    collector = CssCollector()
    collector.feed(text)
    collector.close()
    return strip_css_comments('\n'.join(collector.css))


def table_rows(text):
    rows = []
    fence = None
    for line in text.splitlines():
        if fence is None:
            opener = FENCE_OPEN.match(line)
            if opener and not (opener.group(1)[0] == '`' and '`' in opener.group(2)):
                fence = opener.group(1)
            elif line.strip().startswith('|'):
                rows.append(line)
        else:
            closer = FENCE_CLOSE.match(line)
            if closer and closer.group(1)[0] == fence[0] and len(closer.group(1)) >= len(fence):
                fence = None
    return '\n'.join(rows)


def screens(root):
    found = set()
    for pattern in ('*.md', '*/index.md', '_archive/*.md', '_archive/*/index.md'):
        for card in root.glob('docs/*/.spacedock-state/' + pattern):
            found.update(name.rstrip('.') for name in DESIGN_LINE.findall(read(card)))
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
            widths = {before or after for prelude in MEDIA.findall(board_css(path))
                      for before, after in WIDTH.findall(prelude)}
            found.extend((path.relative_to(root).as_posix(), width) for width in widths)
    return sorted(found, key=lambda item: (item[0], float(item[1])))


def findings(root):
    root = Path(root)
    os.listdir(root)
    try:
        index = read(root / INDEX)
    except FileNotFoundError:
        index = None
    out = [('no-index',)] if index is None else []
    rows = table_rows(index or '')
    out.extend(('screen', screen) for screen in screens(root)
               if not re.search(rf'(?<![\w-]){re.escape(screen)}(?![\w-]|\.\w)', rows))
    out.extend(('breakpoint', board, width) for board, width in breakpoints(root)
               if not re.search(rf'(?<![\d.]){re.escape(width)}px(?!\w)', rows))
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

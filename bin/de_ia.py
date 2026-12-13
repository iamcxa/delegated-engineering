import os
import re
import sys
from pathlib import Path

INDEX = 'docs/ia/README.md'
DESIGN_LINE = re.compile(r'(?m)^[ \t]*(?:[-*][ \t]+)?Design:[ \t]*`?(design/[\w.-]+)')
MEDIA = re.compile(r'@media[^{};]*\{')
WIDTH = re.compile(r'(?<![\w-])(?:(?:min|max)-)?width\s*(?::|[<>]=?)\s*(\d+(?:\.\d+)?)px'
                   r'|(?<![\w.])(\d+(?:\.\d+)?)px(?=\s*[<>]=?\s*width)')


def read(path):
    return path.read_text(encoding='utf-8', errors='replace')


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
            widths = {before or after for prelude in MEDIA.findall(read(path))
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
    out = [f'no index: {INDEX}'] if index is None else []
    index = index or ''
    out.extend(f'screen no entry: {screen}' for screen in screens(root)
               if not re.search(rf'(?<![\w-]){re.escape(screen)}(?![\w-]|\.\w)', index))
    out.extend(f'breakpoint unindexed: {board} {width}px' for board, width in breakpoints(root)
               if not re.search(rf'(?<![\d.]){re.escape(width)}px(?!\w)', index))
    return out


def check_ia(plugin_root, rest_args):
    if len(rest_args) != 1:
        print('expected one product root', file=sys.stderr)
        return 2
    out = findings(rest_args[0])
    print('\n'.join(out or ['ok']))
    return 1 if out else 0

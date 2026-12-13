"""`de check design-size <root>`: hold each design folder over 1 MB until design/INDEX.md names its reason."""
import os
import re
import stat
from pathlib import Path

LIMIT = 1_000_000
SHOWN = 3


def is_folder(path):
    try:
        return stat.S_ISDIR(os.stat(path).st_mode)
    except FileNotFoundError:
        return False


def files_under(folder):
    def fail(error):
        raise error

    for directory, _, names in os.walk(folder, onerror=fail):
        for name in names:
            path = Path(directory) / name
            if not path.is_symlink():
                yield path.relative_to(folder).as_posix(), path.stat().st_size


COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")


def live_lines(text):
    """Lines outside fenced code blocks, with HTML comments removed first; an unclosed fence runs to the end."""
    fence = None
    for line in COMMENT.sub("", text).splitlines():
        match = FENCE.match(line)
        if fence:
            if match and match.group(1)[0] == fence[0] and len(match.group(1)) >= len(fence) and not match.group(2).strip():
                fence = None
            continue
        if match:
            fence = match.group(1)
            continue
        yield line


def reasoned(design):
    index = design / "INDEX.md"
    try:
        os.lstat(index)
    except FileNotFoundError:
        return set()
    rows = (line.split("|", 2) for line in live_lines(index.read_text(encoding="utf-8")))
    return {row[0].strip() for row in rows if len(row) == 3 and row[2].strip()}


def held(root):
    """(slug, bytes, largest (path, bytes) pairs) for each folder over the limit with no reason."""
    if not root.is_dir():
        raise ValueError(f"not a directory: {root}")
    design = root / "design"
    try:
        entries = sorted(design.iterdir())
    except FileNotFoundError:
        return []
    named = reasoned(design)
    found = []
    for folder in entries:
        if not is_folder(folder) or folder.name in named:
            continue
        files = sorted(files_under(folder), key=lambda item: (-item[1], item[0]))
        total = sum(size for _, size in files)
        if total > LIMIT:
            found.append((folder.name, total, files[:SHOWN]))
    return found


def check_design_size(plugin_root, args):
    if len(args) != 1:
        raise ValueError("usage: de check design-size <root>")
    found = held(Path(args[0]))
    for slug, total, largest in found:
        print(f"design/{slug}: {total:,} bytes; no reason in design/INDEX.md")
        for path, size in largest:
            print(f"  {path}: {size:,} bytes")
    if found:
        return 1
    print("ok")
    return 0

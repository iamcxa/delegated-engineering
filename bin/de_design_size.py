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


class IndexLineError(ValueError):
    def __init__(self, line):
        self.line = line
        super().__init__(f"design/INDEX.md line {line}: the index must be plain table rows")


ROW = re.compile(r"^\|([^|]*)\|([^|]*)\|$")
SEPARATOR = re.compile(r"^\|\s*:?-+:?\s*\|\s*:?-+:?\s*\|$")
ENTRY = re.compile(r"^design/([^/\s]+)$")


def reasoned(design):
    """Slugs with a non-empty reason in design/INDEX.md. The index holds only headings, blank lines and
    `| design/<slug> | <reason> |` rows (plus a header and separator row); any other line raises ValueError."""
    index = design / "INDEX.md"
    try:
        os.lstat(index)
    except FileNotFoundError:
        return set()
    lines = index.read_text(encoding="utf-8").splitlines()
    named = set()
    for number, line in enumerate(lines, 1):
        text = line.strip()
        if "<!--" in text:
            raise IndexLineError(number)
        if not text or text.startswith("#"):
            continue
        row = ROW.match(text)
        if row is None:
            raise IndexLineError(number)
        entry = ENTRY.match(row.group(1).strip())
        if entry:
            if row.group(2).strip():
                named.add(entry.group(1))
            continue
        later = [item.strip() for item in lines[number:] if item.strip()]
        if not (SEPARATOR.match(text) or (later and SEPARATOR.match(later[0]))):
            raise IndexLineError(number)
    return named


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

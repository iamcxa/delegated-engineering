#!/usr/bin/env python3
"""List the faults a review card left under `## Deferred` for the given files or folders.

  deferred.py <review workflow dir> <path> [<path> ...]

Prints, for every review card (open, closed and archived), each `## Deferred` line whose file is one of the
paths or lies under a path that is a folder, as `<file> | <review slug>/<finding id> | <summary>`. Paths are
repository-relative. Prints nothing and exits 0 when none match; exits 1 with fewer than two arguments, 2 when the folder does not exist and 3 when its state checkout is not checked out.
It reads the `## Deferred` section of a review card and skips fenced blocks; other Markdown constructs
(indented code, block quotes, comments) are not interpreted.
"""
import posixpath
import re
import sys
from pathlib import Path
from typing import Iterable, Iterator, Union

sys.path.insert(0, str(Path(__file__).resolve().parent))
import state_root  # noqa: E402

STATE = ".spacedock-state"


def norm(path: str) -> str:
    path = path.strip()
    return posixpath.normpath(path) if path else ""


def matches(target: str, wanted: Iterable[str]) -> bool:
    if target == "none":
        return False
    for p in wanted:
        if p == "." or target == p or target.startswith(p + "/"):
            return True
    return False


def cards(cards_dir: Union[Path, str]) -> Iterator[Path]:
    root = Path(cards_dir)
    for base in (root, root / "_archive"):
        found = sorted(base.glob("*.md")) + sorted(base.glob("*/index.md"))
        for card in found:
            if card.name != "README.md" and (card.parent.name != STATE or card.parent in (root, base)):
                yield card


def deferred_lines(text: str) -> Iterator[list[str]]:
    """The `<file> | <id> | <summary>` lines of the card's `## Deferred` section, malformed ones left out."""
    inside = False
    fence = None
    for line in text.splitlines():
        marker = re.match(r"\s*(```|~~~)", line)
        if fence:
            if marker and marker.group(1) == fence:
                fence = None
            continue
        if marker:
            fence = marker.group(1)
            continue
        heading = re.match(r"(#{1,6}) ", line)
        if heading and len(heading.group(1)) <= 2:
            inside = line.rstrip() == "## Deferred"
        elif inside and line.startswith("- "):
            fields = line[2:].split(" | ", 2)
            if len(fields) == 3:
                yield [field.strip() for field in fields]


def lookup(cards_dir: Union[Path, str], paths: Iterable[str]) -> list[str]:
    wanted = [p for p in map(norm, paths) if p and not p.startswith("/") and p != ".." and not p.startswith("../")]
    found = []
    for card in cards(cards_dir):
        for file, finding, summary in deferred_lines(card.read_text(errors="replace")):
            target = norm(re.sub(r":\d+$", "", file))
            if matches(target, wanted):
                found.append(f"{file} | {finding} | {summary}")
    return found


def main(argv: list[str]) -> int:
    if len(argv) < 3:
        print(__doc__)
        return 1
    folder = Path(argv[1])
    if not folder.is_dir():
        print(f"deferred.py: not a folder: {folder}", file=sys.stderr)
        return 2
    cards_dir = state_root.resolve(Path("."), folder, "deferred")[0] if (folder / "README.md").is_file() else folder
    for line in lookup(cards_dir, argv[2:]):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

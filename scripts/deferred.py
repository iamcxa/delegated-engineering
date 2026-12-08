#!/usr/bin/env python3
"""List the faults a review card left under `## Deferred` for the given files or folders.

  deferred.py <review workflow dir> <path> [<path> ...]

Prints, for every review card (open, closed and archived), each `## Deferred` line whose file is one of the
paths or lies under a path that is a folder, as `<file> | <review slug>/<finding id> | <summary>`. Paths are
repository-relative. Prints nothing and exits 0 when none match; exits 1 without arguments.
It reads the `## Deferred` section of a review card and skips fenced blocks; other Markdown constructs
(indented code, block quotes, comments) are not interpreted.
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import state_root  # noqa: E402

STATE = ".spacedock-state"


def norm(path):
    path = path.strip()
    while path.startswith("./"):
        path = path[2:]
    return path.rstrip("/")


def deferred_lines(text):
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


def lookup(cards_dir, paths):
    wanted = [p for p in map(norm, paths) if p]
    found = []
    for card in sorted(Path(cards_dir).rglob("*.md")):
        if card.name == "README.md" or STATE in card.relative_to(cards_dir).parts:
            continue
        for file, finding, summary in deferred_lines(card.read_text(errors="replace")):
            target = norm(re.sub(r":\d+$", "", file))
            if target != "none" and any(target == p or target.startswith(p + "/") for p in wanted):
                found.append(f"{file} | {finding} | {summary}")
    return found


def main(argv):
    if len(argv) < 3:
        print(__doc__)
        return 1
    folder = Path(argv[1])
    cards_dir = state_root.resolve(Path("."), folder, "deferred")[0] if (folder / "README.md").is_file() else folder
    for line in lookup(cards_dir, argv[2:]):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

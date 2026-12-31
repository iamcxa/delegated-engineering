"""Order stable releases and edge versions, and pick a previous release tag."""
import re
import sys
from typing import Iterable, Optional, cast

VersionKey = tuple[int, int, int, bool, int]


def version_key(text: str) -> Optional[VersionKey]:
    found = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)(?:-edge\.(\d+))?", text)
    if not found:
        return None
    major, minor, patch, edge = found.groups()
    return int(cast(str, major)), int(cast(str, minor)), int(cast(str, patch)), edge is None, int(cast(Optional[str], edge) or 0)


def stable_tag_key(tag: str) -> Optional[VersionKey]:
    key = version_key(tag)
    return key if key and key[3] else None


def previous_release(version: str, tags: Iterable[str]) -> str:
    target = version_key(version)
    if target is None:
        raise ValueError(f"Invalid target version: {version}")
    candidates = (tag for tag in tags if (key := stable_tag_key(tag)) and key < target)
    return max(candidates, key=lambda tag: cast(VersionKey, stable_tag_key(tag)), default="")


if __name__ == "__main__":
    print(previous_release(sys.argv[1], (line.strip() for line in sys.stdin)))

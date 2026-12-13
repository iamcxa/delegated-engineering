"""Order stable releases and edge versions, and pick a previous release tag."""
import re
import sys


def version_key(text):
    found = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)(?:-edge\.(\d+))?", text)
    if not found:
        return None
    major, minor, patch, edge = found.groups()
    return int(major), int(minor), int(patch), edge is None, int(edge or 0)


def stable_tag_key(tag):
    key = version_key(tag)
    return key if key and key[3] else None


def previous_release(version, tags):
    target = version_key(version)
    if target is None:
        raise ValueError(f"Invalid target version: {version}")
    candidates = (tag for tag in tags if (key := stable_tag_key(tag)) and key < target)
    return max(candidates, key=stable_tag_key, default="")


if __name__ == "__main__":
    print(previous_release(sys.argv[1], (line.strip() for line in sys.stdin)))

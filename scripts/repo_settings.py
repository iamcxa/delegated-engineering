#!/usr/bin/env python3
"""Compare the repository's GitHub settings with the recommended list and record what was seen.

  repo_settings.py            check; run from the project root
  repo_settings.py decline K  record that item K is declined

One read-only `gh api repos/<owner>/<repo>` call; no setting is ever changed. Prints one line per item:
`<key> ok`, `<key> off (recommended X, seen Y)`, `<key> declined` (off and declined) or `<key> not checked`
(no gh, not signed in, a remote whose host is not exactly github.com, a failed call, an answer for another
repository, or the key missing or not a JSON boolean). A value that differs
from the recorded one also prints `<key> changed A -> B`. docs/dev/_settings/github.md is written only when the
seen values or declines differ from it, under a lock, after the output is printed. Exit 0 whatever is seen, 2 on bad usage.
"""
import contextlib
import datetime
import fcntl
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Iterator, Optional, TypedDict, cast

Recommendation = TypedDict("Recommendation", {"key": str, "recommended": bool, "reason": str})

LIST = Path(__file__).resolve().parents[1] / "workflows" / "dev" / "repo-settings.json"
RECORD = Path("docs/dev/_settings/github.md")
REMOTE = re.compile(
    r"^(?:(?:https?|ssh|git)://(?:[^/@\s]+@)?(?P<h1>[^/:@\s]+)(?::\d+)?/|(?:[^/@\s]+@)?(?P<h2>[^/:@\s]+):)"
    r"(?P<owner>[^/\s]+)/(?P<repo>[^/\s]+?)(?:\.git)?/?$")


def load_record() -> tuple[dict[str, str], set[str]]:
    seen: dict[str, str] = {}
    declined: set[str] = set()
    if not RECORD.exists():
        return seen, declined
    section: Optional[str] = None
    for line in RECORD.read_text().splitlines():
        if line.startswith("## "):
            section = line[3:].strip()
        elif line.startswith("- ") and section == "Seen" and ": " in line:
            key, value = line[2:].split(": ", 1)
            seen[key.strip()] = value.strip()
        elif line.startswith("- ") and section == "Declined":
            declined.add(line[2:].strip())
    return seen, declined


def write_record(seen: dict[str, str], declined: set[str]) -> None:
    RECORD.parent.mkdir(parents=True, exist_ok=True)
    text = f"# GitHub settings\n\nChanged: {datetime.date.today()}\n\n## Seen\n"
    text += "".join(f"- {k}: {v}\n" for k, v in sorted(seen.items()))
    text += "\n## Declined\n" + "".join(f"- {k}\n" for k in sorted(declined))
    RECORD.write_text(text)


def fetch() -> Optional[dict[str, object]]:
    """The repository's settings as a dict, or None when they could not be read."""
    try:
        remote = subprocess.run(["git", "remote", "get-url", "origin"], capture_output=True, text=True)
        match = REMOTE.match(remote.stdout.strip()) if remote.returncode == 0 else None
        if not match or (cast(str, match["h1"] or match["h2"])).lower() != "github.com":
            return None
        name = f"{match['owner']}/{match['repo']}"
        done = subprocess.run(["gh", "api", f"repos/{name}"], capture_output=True, text=True)
        data: object = json.loads(done.stdout) if done.returncode == 0 else None
        if not isinstance(data, dict) or str(data.get("full_name", "")).lower() != name.lower():
            return None
        return data
    except (OSError, ValueError):
        return None


def shown(value: object) -> str:
    return json.dumps(value)


@contextlib.contextmanager
def locked() -> Iterator[None]:
    RECORD.parent.mkdir(parents=True, exist_ok=True)
    with open(RECORD.parent / ".github.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def main(argv: list[str]) -> int:
    items: list[Recommendation] = json.loads(LIST.read_text())["items"]
    if argv[1:2] == ["decline"] and len(argv) == 3 and argv[2] in {i["key"] for i in items}:
        with locked():
            seen, declined = load_record()
            if argv[2] not in declined:
                write_record(seen, declined | {argv[2]})
        return 0
    if len(argv) != 1:
        print(__doc__, file=sys.stderr)
        return 2
    data = fetch()
    if data is None:
        print("\n".join(f"{i['key']} not checked" for i in items))
        return 0
    with locked():
        seen, declined = load_record()
        new_seen, lines = dict(seen), []
        for item in items:
            key, want = item["key"], item["recommended"]
            value = data.get(key)
            if not isinstance(value, bool):
                lines.append(f"{key} not checked")
                continue
            if key in seen and seen[key] != shown(value):
                lines.append(f"{key} changed {seen[key]} -> {shown(value)}")
            new_seen[key] = shown(value)
            if value == want:
                lines.append(f"{key} ok")
            elif key in declined:
                lines.append(f"{key} declined")
            else:
                lines.append(f"{key} off (recommended {shown(want)}, seen {shown(value)}): {item['reason']}")
        print("\n".join(lines), flush=True)
        if new_seen != seen:
            write_record(new_seen, declined)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

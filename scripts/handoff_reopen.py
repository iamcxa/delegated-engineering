#!/usr/bin/env python3
"""Reopen a development task that reached the last stage while its handoff is still owed.

  handoff_reopen.py    host hook, after a Bash call (its JSON on stdin); exit 2 reports

It reads cards, never the command that ran, so any way of closing is caught. A development workflow is a task
workflow whose page names a `learn` stage. A card that newly reached the last stage in a commit, and was not rejected,
is checked with `de check handoff`; one that fails goes back to `learn`, out of `_archive/`, in a path-scoped commit.
A card that cannot be judged is left where it is and reported after every call. Cards closed before the first run
are the baseline and are never checked, also when they arrive later by a pull: `completed` predates the first run.
"""
import fcntl
import hashlib
import io
import json
import os
import re
import subprocess
import sys
from contextlib import redirect_stderr
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import learn  # noqa: E402

DE = Path(__file__).resolve().parents[1] / "bin/de"
CHECK_TIMEOUT = 60
PUSH_TIMEOUT = 30


def run_git(base, *args, **kwargs):
    done = subprocess.run(["git", "-C", str(base), *args], capture_output=True, text=True, errors="replace", **kwargs)
    if done.returncode:
        raise ValueError(f"git {args[0]} failed: {(done.stderr or done.stdout).strip()}")
    return done.stdout


def card_name(base, slug):
    """The path of the committed card, as `learn.terminal_at` looks for it."""
    for name in (f"_archive/{slug}.md", f"_archive/{slug}/index.md", f"{slug}.md", f"{slug}/index.md"):
        if learn.git(base, "cat-file", "-t", f"HEAD:./{name}") == "blob":
            return name
    raise ValueError("no committed card")


def plain(block, name):
    return re.sub(r"\s+#.*$", "", learn.field(block, name)).strip().strip("'\"")


def owed(path, last, since):
    """None when the card may stay closed; otherwise the lines `de check handoff` printed. Raises when unjudged."""
    path.read_text(encoding="utf-8")
    block = learn.front(path)
    status = plain(block, "status")
    if not status:
        raise ValueError("its frontmatter cannot be read")
    if status != last or plain(block, "verdict").upper() == "REJECTED":
        return None
    completed = learn.stamp(plain(block, "completed"))
    if since and completed and completed < since:
        return None
    run = subprocess.run([sys.executable, "-B", str(DE), "check", "handoff", str(path)],
                         capture_output=True, text=True, errors="replace", timeout=CHECK_TIMEOUT)
    lines = run.stdout.strip().splitlines()
    if run.returncode == 0 and lines == ["ok"]:
        return None
    if run.returncode == 1 and lines and all(line.startswith("Handoff: ") for line in lines):
        return lines
    raise ValueError(f"`de check handoff` exit {run.returncode}: {(run.stderr or run.stdout).strip()}")


def reopen(base, slug, name):
    """Move the card (and its folder) out of `_archive/`, set `status: learn` and commit those paths only."""
    gitdir = Path(run_git(base, "rev-parse", "--absolute-git-dir").strip())
    if any((gitdir / busy).exists() for busy in ("MERGE_HEAD", "rebase-merge", "rebase-apply")):
        raise ValueError("its checkout is in the middle of a merge or rebase")
    moves, new = [], name
    if name.startswith("_archive/"):
        new = name.removeprefix("_archive/")
        if new != f"{slug}/index.md":
            moves.append((name, new))
        if (base / "_archive" / slug).is_dir():
            moves.append((f"_archive/{slug}", slug))
    for _, target in moves:
        if (base / target).exists():
            raise ValueError(f"{target} already exists")
    original = (base / name).read_text(encoding="utf-8")
    start, block, body = original.split("---", 2)
    block = re.sub(r"(?m)^status:.*$", "status: learn", block)
    block = re.sub(r"(?m)^(verdict|completed):.*$", r"\1:", block)
    block = re.sub(r"(?m)^archived:.*\n", "", block)
    paths = [path for move in moves for path in move] or [name]
    done = []
    try:
        for source, target in moves:
            run_git(base, "mv", source, target)
            done.append((source, target))
        (base / new).write_text("---".join((start, block, body)), encoding="utf-8")
        run_git(base, "add", "--", new)
        run_git(base, "commit", "-q", "-m", f"reopen: {slug} back to learn (handoff not run)", "--", *paths)
    except (OSError, ValueError):
        for source, target in reversed(done):
            run_git(base, "mv", target, source)
        (base / name).write_text(original, encoding="utf-8")
        learn.git(base, "reset", "-q", "--", *paths)
        raise


def push(base):
    """'' once a split-root state checkout's commit is on its remote, or has none; otherwise what to say."""
    if "origin" not in learn.git(base, "remote").split():
        return ""
    try:
        run_git(base, "push", "-q", "origin", "HEAD", timeout=PUSH_TIMEOUT,
                env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    except (ValueError, subprocess.SubprocessError) as error:
        return f" The reopen is committed but not pushed ({error}); pull with rebase and push the state checkout."
    return ""


def scan(base, marker, last):
    """(pending slugs, note): `learn.scan_state` on this step's own marker. A marker that cannot be trusted would
    list every closed card, so it is replaced by a new baseline instead."""
    note = ""
    try:
        saved = learn.saved_state(marker)
        if saved.get("last") != last or learn.git(base, "cat-file", "-t", saved["head"]) != "commit":
            raise ValueError("stale")
    except FileNotFoundError:
        pass
    except (OSError, ValueError):
        marker.unlink(missing_ok=True)
        note = f"{base}: the baseline could not be read and was reset; cards closed before this call are not checked"
    if not marker.exists():
        marker.with_suffix(".since").write_text(datetime.now(timezone.utc).replace(microsecond=0).isoformat())
    return learn.scan_state(base, marker, last)["pending"], note


def judge(base, key, last, split, marker):
    """The messages for one workflow; the caller holds the lock."""
    pending, note = scan(base, marker, last)
    messages, resolved = [note] if note else [], set()
    stamped = marker.with_suffix(".since")
    since = learn.stamp(stamped.read_text()) if stamped.is_file() else None
    for slug in pending:
        try:
            name = card_name(base, slug)
            lines = owed(base / name, last, since)
            if lines is not None:
                reopen(base, slug, name)
                unpushed = push(base) if split else ""
                messages.append(
                    f"{key}/{slug}: reopened to `learn`. `de check handoff` says:\n" + "\n".join(lines) +
                    "\nNext step: record `Ran: direction|outcome | <who ran it, not its builder> | <path>` on the card, "
                    "outside `## Scope` (the card also needs `builder:`), commit it, then close again with "
                    f"`spacedock merge guard {slug} --verdict passed --workflow-dir {key}`." + unpushed)
            resolved.add(slug)
        except Exception as error:
            messages.append(f"{key}/{slug}: closed, but its handoff cannot be checked "
                            f"({type(error).__name__}: {error})")
    if resolved:
        saved = learn.scan_state(base, marker, last)
        learn.write_json(marker, {**saved, "pending": [s for s in saved["pending"] if s not in resolved]})
    return messages


def after(root):
    root, pages = learn.task_project(root)
    pages = [page for page in pages if "learn" in learn.stages(page)]
    if not pages:
        return []
    common = run_git(root, "rev-parse", "--path-format=absolute", "--git-common-dir").strip()
    cache = Path(common) / "de-handoff-workflows.json"
    try:
        cached = learn.read_json(cache)
    except (OSError, ValueError):
        cached = {}
    updated, messages = {}, []
    for page in pages:
        key = page.parent.relative_to(root).as_posix()
        previous = cached.get(key) if isinstance(cached.get(key), dict) else {}
        stderr = io.StringIO()
        try:
            with redirect_stderr(stderr):
                base, row = learn.state_checkout(root, page, previous.get("location"))
            updated[key] = {"location": row}
            token = hashlib.sha256(key.encode()).hexdigest()[:16]
            marker = Path(run_git(base, "rev-parse", "--absolute-git-dir").strip()) / f"de-handoff-{token}.json"
            with marker.with_suffix(".lock").open("a") as handle:
                fcntl.flock(handle, fcntl.LOCK_EX)
                messages += judge(base, key, row[3], row[2] is not None, marker)
        except (Exception, SystemExit) as error:
            reason = stderr.getvalue().strip() or f"{key}: closed tasks cannot be checked ({error})"
            updated[key] = {"location": previous.get("location"), "reason": reason}
            if reason != previous.get("reason"):
                messages.append(reason)
    if updated != cached:
        learn.write_json(cache, updated)
    return messages


def main():
    try:
        try:
            root = json.load(sys.stdin).get("cwd") or "."
        except (ValueError, AttributeError):
            root = "."
        messages = after(root)
    except (Exception, SystemExit) as error:
        messages = [f"closed tasks could not be checked for their handoff ({type(error).__name__}: {error})"]
    if messages:
        print("\n".join(messages), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

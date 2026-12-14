#!/usr/bin/env python3
"""Reopen a development task that reached the last stage while its handoff is still owed.

  handoff_reopen.py start    host hook, at session start: records each state checkout's baseline, once
  handoff_reopen.py          host hook, after a Bash call (its JSON on stdin); exit 2 reports

It reads cards, never the command that ran, so any way of closing is caught. A development workflow is a task
workflow whose page names a `learn` stage. A card that newly reached the last stage in a commit, and was not rejected,
is checked, as committed, with `de check handoff`; one that fails goes back to `learn`, out of `_archive/`, in a
path-scoped commit. A card that cannot be judged is left where it is and reported after every call. A commit that is
reachable from the baseline closes nothing. A card whose `completed` predates this file's arrival on the machine is
never checked, also when it arrives later by a pull.
"""
import fcntl
import hashlib
import io
import json
import os
import re
import subprocess
import sys
import tempfile
from contextlib import contextmanager, redirect_stderr
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import learn  # noqa: E402

DE = Path(__file__).resolve().parents[1] / "bin/de"
CHECK_TIMEOUT = 60
PUSH_TIMEOUT = 30
FRONT = re.compile(r"\A(---[ \t]*\r?\n)(.*?)(^---[ \t]*\r?$.*)", re.M | re.S)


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


def committed(base, name):
    done = subprocess.run(["git", "-C", str(base), "show", f"HEAD:./{name}"], capture_output=True)
    if done.returncode:
        raise ValueError(f"git show failed: {done.stderr.decode(errors='replace').strip()}")
    return done.stdout


def repeated_keys(node, path=""):
    """The key path of each mapping key that repeats in its own mapping, at any depth of a composed YAML node."""
    import yaml  # here, so a host without PyYAML reports each closed card instead of crashing the hook
    found = []
    if isinstance(node, yaml.MappingNode):
        keys = [key.value for key, _ in node.value if isinstance(key, yaml.ScalarNode)]
        found += [f"{path}.{key}" if path else key for key in sorted({k for k in keys if keys.count(k) > 1})]
        for key, value in node.value:
            name = key.value if isinstance(key, yaml.ScalarNode) else "?"
            found += repeated_keys(value, f"{path}.{name}" if path else name)
    elif isinstance(node, yaml.SequenceNode):
        for index, item in enumerate(node.value):
            found += repeated_keys(item, f"{path}[{index}]")
    return found


def frontmatter(text):
    import yaml  # here, so a host without PyYAML reports each closed card instead of crashing the hook
    found = FRONT.match(text)
    if found and (repeated := repeated_keys(yaml.compose(found[2], Loader=yaml.BaseLoader))):
        raise ValueError(f"its frontmatter repeats the key {repeated[0]!r}")
    block = yaml.load(found[2], Loader=yaml.BaseLoader) if found else None
    if not isinstance(block, dict) or not block.get("status"):
        raise ValueError("its frontmatter cannot be read")
    if re.findall(r"(?m)^status: (\S+)$", found[2]) != [block["status"]]:
        raise ValueError(f"its status line is not the exact `status: {block['status']}` that spacedock writes")
    return block


def owed(card, last, since):
    """None when the card may stay closed; otherwise the lines `de check handoff` printed. Raises when unjudged."""
    block = frontmatter(card.decode("utf-8"))
    if block["status"] != last or str(block.get("verdict", "")).upper() == "REJECTED":
        return None
    completed = learn.stamp(str(block.get("completed", "")))
    if completed and completed < since:
        return None
    with tempfile.NamedTemporaryFile(suffix=".md") as copy:
        copy.write(card)
        copy.flush()
        run = subprocess.run([sys.executable, "-B", str(DE), "check", "handoff", copy.name],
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
    held = [name, *(folder for folder in (f"_archive/{slug}", slug) if (base / folder).is_dir())]
    if run_git(base, "status", "--porcelain", "--untracked-files=no", "--", *held).strip():
        raise ValueError("it has uncommitted changes; commit or discard them")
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
    start, block, body = FRONT.match(original).groups()
    block = re.sub(r"(?m)^status:.*$", "status: learn", block)
    block = re.sub(r"(?m)^(verdict|completed):.*$", r"\1:", block)
    block = re.sub(r"(?m)^archived:.*\n", "", block)
    rewritten = start + block + body
    left = frontmatter(rewritten)
    if left["status"] != "learn" or left.get("verdict") or left.get("completed") or "archived" in left:
        raise ValueError("its closing fields are not in the form spacedock writes, so they cannot be rewritten")
    paths = [path for move in moves for path in move] or [name]
    done = []
    try:
        for source, target in moves:
            run_git(base, "mv", source, target)
            done.append((source, target))
        (base / new).write_text(rewritten, encoding="utf-8")
        run_git(base, "add", "--", new)
        run_git(base, "commit", "-q", "-m", f"reopen: {slug} back to learn (handoff not run)", "--", *paths)
    except (OSError, ValueError):
        for source, target in reversed(done):
            run_git(base, "mv", target, source)
        (base / name).write_text(original, encoding="utf-8")
        learn.git(base, "reset", "-q", "--", *paths)
        raise


def push(base, owing):
    """Push what a reopen committed; `owing` stays, and every later call tries again, until the push lands."""
    if "origin" not in learn.git(base, "remote").split():
        return f"{base}: a reopened task is committed but not pushed (no origin remote); add origin and the next call pushes."
    try:
        run_git(base, "push", "-q", "origin", "HEAD", timeout=PUSH_TIMEOUT,
                env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
    except (ValueError, subprocess.SubprocessError) as error:
        return (f"{base}: a reopened task is committed but not pushed ({error}); pull with rebase and push "
                "the state checkout.")
    owing.unlink(missing_ok=True)
    return ""


def installed():
    """When this step reached the machine: the change time of this file, which copying it cannot set back."""
    return datetime.fromtimestamp(Path(__file__).stat().st_ctime, timezone.utc)


def baseline(base, marker):
    """(HEAD when this checkout was first seen, when this step arrived), recorded once; HEAD is empty when the
    checkout had no commit."""
    path = marker.with_suffix(".baseline")
    try:
        record = learn.read_json(path)
    except FileNotFoundError:
        record = {"head": learn.git(base, "rev-parse", "--verify", "-q", "HEAD"),
                  "since": installed().replace(microsecond=0).isoformat()}
        learn.write_json(path, record)
    head, since = record.get("head"), learn.stamp(str(record.get("since", "")))
    if since is None or not isinstance(head, str) or (head and learn.git(base, "cat-file", "-t", head) != "commit"):
        raise ValueError("invalid baseline")
    return head, since


def closes_between(base, seen, last):
    """The slugs that a commit reachable from HEAD, and from none of `seen`, took to the last stage: done at that
    commit and not done in at least one parent. So a card that was closed, put back and closed again counts, and so
    does a close written by a merge commit."""
    found = set()
    for line in run_git(base, "rev-list", "--parents", "HEAD", *(f"^{rev}" for rev in seen if rev)).splitlines():
        commit, *parents = line.split()
        names = run_git(base, "diff-tree", "--root", "-m", "--no-commit-id", "--name-only", "-r", "-z",
                        "--no-renames", "--relative", commit, "--", ".").split("\0")
        for slug in {slug for name in names if (slug := learn.card_slug(name))} - found:
            if learn.terminal_at(base, commit, slug, last) and not (
                    parents and all(learn.terminal_at(base, parent, slug, last) for parent in parents)):
                found.add(slug)
    return found


def scan(base, marker, last):
    """(pending slugs, baseline time, note): `learn.scan_state` on this step's own marker, plus every close since the
    last call. A marker or baseline that cannot be trusted would list every closed card, so both start again."""
    note, old, reset = "", None, False
    try:
        saved = learn.saved_state(marker)
        if saved.get("last") != last or learn.git(base, "cat-file", "-t", saved["head"]) != "commit":
            raise ValueError("stale")
        old = saved["head"]
    except FileNotFoundError:
        pass
    except (OSError, ValueError):
        reset = True
    if not reset:
        try:
            first, since = baseline(base, marker)
        except (OSError, ValueError):
            reset = True
    if reset:
        marker.with_suffix(".baseline").unlink(missing_ok=True)
        marker.unlink(missing_ok=True)
        old = None
        first, since = baseline(base, marker)
        note = f"{base}: the baseline could not be read and was reset; cards closed before this call are not checked"
    known = sorted(closes_between(base, [first], last)) if old is None else []
    state = learn.scan_state(base, marker, last, known)
    pending = state["pending"]
    head = learn.git(base, "rev-parse", "--verify", "HEAD")
    if old and old != head:
        again = {slug for slug in closes_between(base, [old, first], last)
                 if learn.terminal_at(base, "HEAD", slug, last)}
        pending = sorted({*pending, *again})
    if first and head:
        behind = subprocess.run(["git", "-C", str(base), "merge-base", "--is-ancestor", head, first]).returncode == 0
        fresh = closes_between(base, [first], last)
        pending = [] if behind else [
            slug for slug in pending if slug in fresh or not learn.terminal_at(base, first, slug, last)]
    if pending != state["pending"]:
        learn.write_json(marker, {**state, "pending": pending})
    return pending, since, note


def judge(base, key, last, split, marker):
    """The messages for one workflow; the caller holds the lock."""
    pending, since, note = scan(base, marker, last)
    messages, resolved = [note] if note else [], set()
    owing = marker.with_suffix(".push")
    for slug in pending:
        try:
            name = card_name(base, slug)
            lines = owed(committed(base, name), last, since)
            if lines is not None:
                reopen(base, slug, name)
                if split:
                    owing.touch()
                messages.append(
                    f"{key}/{slug}: reopened to `learn`. `de check handoff` says:\n" + "\n".join(lines) +
                    "\nNext step: record `Ran: direction|outcome | <who ran it, not its builder> | <path>` on the card, "
                    "outside `## Scope` (the card also needs `builder:`), commit it, then close again with "
                    f"`spacedock merge guard {slug} --verdict passed --workflow-dir {key}`.")
            resolved.add(slug)
        except Exception as error:
            messages.append(f"{key}/{slug}: closed, but its handoff cannot be checked "
                            f"({type(error).__name__}: {error})")
    if owing.exists() and (unpushed := push(base, owing)):
        messages.append(unpushed)
    if resolved:
        saved = learn.scan_state(base, marker, last)
        learn.write_json(marker, {**saved, "pending": [s for s in saved["pending"] if s not in resolved]})
    return messages


@contextmanager
def locked(base, key):
    """This step's marker path in the checkout's git directory, held exclusively."""
    token = hashlib.sha256(key.encode()).hexdigest()[:16]
    marker = Path(run_git(base, "rev-parse", "--absolute-git-dir").strip()) / f"de-handoff-{token}.json"
    with marker.with_suffix(".lock").open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        yield marker


def development_pages(root):
    root, pages = learn.task_project(root)
    return root, [page for page in pages if "learn" in learn.stages(page)]


def start(root):
    """Record the baselines. What cannot be read is left to the after-Bash step, which reports it."""
    root, pages = development_pages(root)
    for page in pages:
        try:
            with redirect_stderr(io.StringIO()):
                base, _ = learn.state_checkout(root, page, None)
            with locked(base, page.parent.relative_to(root).as_posix()) as marker:
                baseline(base, marker)
        except (Exception, SystemExit):
            pass


def after(root):
    root, pages = development_pages(root)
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
            with locked(base, key) as marker:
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
        messages = (start(root) if sys.argv[1:] == ["start"] else after(root)) or []
    except (Exception, SystemExit) as error:
        messages = [f"closed tasks could not be checked for their handoff ({type(error).__name__}: {error})"]
    if messages:
        print("\n".join(messages), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())

#!/usr/bin/env python3
"""Mirror this project's Spacedock cards after Bash, without inspecting the command."""
import fcntl
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import state_root  # noqa: E402

LABEL = {"plan": "Plan", "task": "Task", "change": "Change", "review": "Review"}


def front(path):
    text = path.read_text()
    pieces = re.split(r"^---[ \t]*$", text, maxsplit=2, flags=re.M) if text.startswith("---\n") else []
    return pieces[1] if len(pieces) == 3 else ""


def field(block, name):
    found = re.search(rf"^{name}:[ \t]*([^\n]*)$", block, re.M)
    return found.group(1).strip() if found else ""


def scalar(value):
    quoted = re.fullmatch(r"""(['"])(.*?)\1(?:[ \t]+#.*)?""", value)
    return quoted[2] if quoted else re.split(r"\s+#", value, maxsplit=1)[0].rstrip()


def progress(cwd, *args):
    try:
        done = subprocess.run(["paseo-progress", *args], cwd=cwd, capture_output=True, text=True, timeout=20)
        return done.returncode, done.stdout
    except (OSError, subprocess.SubprocessError):
        return 1, ""


def git(cwd, *args):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, check=True, timeout=5).stdout


def workflows(root):
    docs = root / "docs"
    if docs.is_symlink():
        return
    for page in sorted(docs.glob("*/README.md")):
        if page.is_symlink() or page.parent.is_symlink() or not page.is_file():
            continue
        head = front(page)
        inline = field(head, "extensions")
        if inline.startswith("["):
            entries = inline[1:inline.index("]")].split(",") if "]" in inline else []
        else:
            block = re.search(r"^extensions:[ \t]*(?:#[^\n]*)?\n((?:[ \t]*-[ \t]+[^\n]+\n)*)", head, re.M)
            entries = re.findall(r"^[ \t]*-[ \t]+([^\n]+)", block[1], re.M) if block else []
        if any(scalar(entry.strip()) == "progress" for entry in entries):
            yield page.parent, head


def cards(directory):
    archive = directory / "_archive"
    seen = set()
    for folder, archived in ((directory, False), (archive, True)):
        if folder.is_symlink() or not folder.is_dir():
            continue
        for path in sorted(folder.iterdir()):
            flat = path.suffix == ".md"
            slug = path.stem if flat else path.name
            if path.name == "README.md" or path.is_symlink() or not re.fullmatch(r"[a-z0-9][a-z0-9-]*", slug):
                continue
            card = path if flat else path / "index.md"
            if slug not in seen and not card.is_symlink() and card.is_file():
                seen.add(slug)
                yield slug, card, archived


def read_map(store):
    if not store.is_file():
        return {"entity_dirs": {}, "cards": {}}
    data = json.loads(store.read_text())
    if "cards" in data:
        return data
    return {"entity_dirs": {}, "cards": {key: {"ticket": value} for key, value in data.items()
                                         if isinstance(value, str) and re.fullmatch(r"T\d+", value)}}


def save(store, data):
    temp = store.with_suffix(".tmp")
    temp.write_text(json.dumps(data, indent=1) + "\n")
    temp.replace(store)


def sync(call):
    if not shutil.which("paseo-progress"):
        return 0
    cwd = Path(call.get("cwd") or ".").resolve()
    common = Path(git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir").rstrip("\n"))
    # The map and the folder-keyed panel must agree across linked Git worktrees.
    primary = git(cwd, "worktree", "list", "--porcelain", "-z").split("\0", 1)[0]
    root = Path(primary.removeprefix("worktree "))
    enabled = list(workflows(root))
    if not enabled:
        return 0
    store = common / "de-progress.json"
    with store.with_suffix(".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        return mirror(root, enabled, store)


def mirror(root, enabled, store):
    data = read_map(store)
    entity_dirs, known = data["entity_dirs"], data["cards"]
    dirty, error = False, 0
    panel_ready = bool(known)
    for folder, head in enabled:
        workflow = str(folder.relative_to(root))
        cached = entity_dirs.get(workflow)
        directory = Path(cached) if cached else None
        if directory is None or not directory.is_dir():
            try:
                directory, _ = state_root.resolve(root, workflow, "progress/sync.py")
            except SystemExit as failure:
                error = failure.code
                continue
            directory = (root / directory).resolve()
            if not directory.is_dir():
                continue
            entity_dirs[workflow] = str(directory)
            dirty = True
        states = re.findall(r"^[ \t]*- name:[ \t]*([^\n]+)", head, re.M)
        terminal = scalar(states[-1]) if states else None
        for slug, card, archived in cards(directory):
            try:
                body = front(card)
            except (OSError, UnicodeError):
                continue
            stage = scalar(field(body, "status"))
            if not stage:
                continue
            archived = archived or bool(scalar(field(body, "archived")))
            key = f"{workflow}/{slug}"
            record = known.get(key, {})
            if record.get("status") == stage and record.get("archived") == archived:
                continue
            source = str(card.relative_to(root)) if card.is_relative_to(root) else str(card)
            estimate = scalar(field(body, "estimate"))
            detail = ["--estimate", estimate if estimate.isascii() and estimate.isdigit() else "30", "--source", source]
            if not record:
                if not panel_ready:
                    _, shown = progress(root, "show")
                    if "No run yet" in shown:
                        progress(root, "start", root.name)
                    panel_ready = True
                kind = LABEL.get(scalar(field(head, "entity-type")), "Item")
                title = scalar(field(body, "title")) or slug
                code, out = progress(root, "ticket", "add", f"{kind} {slug}: {title}", *detail)
                added = re.search(r"Added (T\d+)\b", out)
                if code or not added:
                    continue
                record = known[key] = {"ticket": added.group(1)}
                save(store, data)
            status = "done" if archived or stage == terminal else "working"
            code, _ = progress(root, "ticket", "update", record["ticket"], "--status", status, "--stage", stage, *detail)
            if not code:
                record.update(status=stage, archived=archived)
                dirty = True
    if dirty:
        save(store, data)
    return error


if __name__ == "__main__":
    try:
        sys.exit(sync(json.load(sys.stdin)))
    except Exception:  # A mirror must never stop the work it mirrors.
        pass

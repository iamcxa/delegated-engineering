#!/usr/bin/env python3
"""Mirror this project's Spacedock cards after Bash, without inspecting the command."""
import fcntl
import json
import os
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


def waiting_on_gate(block, stage):
    gates = re.search(r"^gates:[^\S\n]*\n((?:[ \t][^\n]*\n)+)", block, re.M)
    if not gates:
        return False
    for gate in re.split(r"^ +-[ \t]+id: gate:", gates[1], flags=re.M)[1:]:
        name = re.search(r"^ +stage:[ \t]*(.+)$", gate, re.M)
        if not name or scalar(name[1]) != stage:
            continue
        attempts = re.split(r"^ +-[ \t]+id: gate-attempt:", gate, flags=re.M)
        if len(attempts) > 1:
            latest = attempts[-1]
            if re.search(r"^ +briefing:", latest, re.M) and not re.search(r"^ +(resolution|withdrawal):", latest, re.M):
                return True
    return False


class NoAnswer(Exception):
    """The panel cannot take anything now, whatever the card; asking it for the next card would only wait again."""


def progress(cwd, *args):
    try:
        done = subprocess.run(["paseo-progress", *args], cwd=cwd, capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.SubprocessError) as error:
        raise NoAnswer from error
    if done.returncode and (not done.stdout or re.match(r'The run ".*" is finished', done.stdout)):
        raise NoAnswer
    return done.returncode, done.stdout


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
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return 0  # another call is mirroring; the next command picks up what it missed
        data = read_map(store)
        before = json.dumps(data)
        try:
            return mirror(root, enabled, store, data)
        except NoAnswer:
            return 0
        finally:
            if json.dumps(data) != before:
                save(store, data)


def mirror(root, enabled, store, data):
    entity_dirs, known = data["entity_dirs"], data["cards"]
    # Each workspace has its own board, so a ticket one of them lacks may still be on another's.
    refused = data.setdefault("refused", {}).setdefault(os.environ.get("PASEO_WORKSPACE_ID", ""), {})
    on_board = None
    error = 0
    panel_ready = bool(known)
    for folder, head in enabled:
        workflow = str(folder.relative_to(root))
        cached = entity_dirs.get(workflow)
        directory = Path(cached) if cached else None
        if directory is None or not directory.is_dir():
            try:
                directory, _ = state_root.resolve(root, workflow, "progress/sync.py")
            except SystemExit:
                error = 2
                continue
            directory = (root / directory).resolve()
            if not directory.is_dir():
                continue
            entity_dirs[workflow] = str(directory)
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
            hand_ticket = scalar(field(body, "ticket"))
            ticket = hand_ticket if re.fullmatch(r"T[0-9]+", hand_ticket) else record.get("ticket")
            owner = scalar(field(body, "owner"))
            owner_label = f"Owner: {owner}" if owner else ""
            if archived or stage == terminal:
                status = "done"
            elif waiting_on_gate(body, stage):
                status = "blocked"
            else:
                status = "working" if scalar(field(body, "worktree")) else "not_started"
            snapshot = dict(ticket=ticket, status=status, stage=stage, owner=owner)
            if snapshot in (record, refused.get(key)):
                continue
            if ticket and on_board is not None and ticket not in on_board:
                refused[key] = snapshot
                continue
            source = str(card.relative_to(root)) if card.is_relative_to(root) else str(card)
            estimate = scalar(field(body, "estimate"))
            detail = ["--estimate", estimate if estimate.isascii() and estimate.isdigit() else "30", "--source", source]
            if not ticket:
                if not panel_ready:
                    _, shown = progress(root, "show")
                    if "No run yet" in shown:
                        progress(root, "start", root.name)
                    panel_ready = True
                kind = LABEL.get(scalar(field(head, "entity-type")), "Item")
                title = scalar(field(body, "title")) or slug
                if owner_label:
                    title = f"{title} ({owner_label})"
                code, out = progress(root, "ticket", "add", f"{kind} {slug}: {title}", *detail)
                added = re.search(r"Added (T\d+)\b", out)
                if code or not added:
                    continue
                ticket = snapshot["ticket"] = added.group(1)
                known[key] = {"ticket": ticket}
                if on_board is not None:
                    on_board.add(ticket)
                save(store, data)
            note = ["--note", owner_label] if owner_label else []
            code, out = progress(root, "ticket", "update", ticket, "--status", status, "--stage", stage, *detail, *note)
            if not code:
                known[key] = snapshot
                for board in data["refused"].values():
                    board.pop(key, None)
                panel_ready = True
            elif out.startswith(f"No ticket {ticket} "):
                refused[key] = snapshot
                listed = re.search(r"Tickets: (.*)", out)
                on_board = set(re.findall(r"T\d+", listed[1])) if listed else None
    return error


if __name__ == "__main__":
    try:
        sys.exit(sync(json.load(sys.stdin)))
    except Exception:  # A mirror must never stop the work it mirrors.
        pass

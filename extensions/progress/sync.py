#!/usr/bin/env python3
"""Mirror Spacedock card changes onto the Paseo Progress panel. A host hook runs it after each shell command.

Reads one tool call as JSON on stdin. When the command created a card (`spacedock new SLUG`) or moved one
(`spacedock status ... --set SLUG status=STAGE`) in a workflow whose page lists `progress` under `extensions:`,
it adds or updates that card's ticket with `paseo-progress`. The card is read where Spacedock says the workflow
keeps its cards; when Spacedock cannot say (a missing state checkout names the clone command) it adds no ticket and
exits 2 with the reason. Any other failure exits 0: the mirror never stops the work it mirrors.
"""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
import state_root  # noqa: E402

NEW = re.compile(r"spacedock\s+new\s+(?:--folder\s+)?([a-z0-9][a-z0-9-]*)")
SET = re.compile(r"spacedock\s+status\b.*?--set\s+(\S+)\s+status=([a-z0-9-]+)")
DIR = re.compile(r"--workflow-dir[= ](\S+)")
LABEL = {"plan": "Plan", "task": "Task", "change": "Change", "review": "Review"}


def front(path):
    text = path.read_text()
    block = text.split("---", 2)[1] if text.startswith("---") else ""
    return block


def field(block, name):
    found = re.search(rf"^{name}:[ \t]*(.*)$", block, re.M)
    return found.group(1).strip() if found else ""


def progress(cwd, *args):
    done = subprocess.run(["paseo-progress", *args], cwd=cwd, capture_output=True, text=True, timeout=20)
    return done.returncode, done.stdout + done.stderr


def sync(call):
    command, cwd = (call.get("tool_input") or {}).get("command", ""), Path(call.get("cwd") or ".")
    where = DIR.search(command)
    made, moved = NEW.search(command), SET.search(command)
    if not where or not (made or moved) or not shutil.which("paseo-progress"):
        return
    folder = cwd / where.group(1)
    page = folder / "README.md"
    if not page.is_file():
        return
    head = front(page)
    if "progress" not in field(head, "extensions"):
        return
    slug = made.group(1) if made else moved.group(1)
    stage = "" if made else moved.group(2)
    entity = state_root.resolve(cwd, where.group(1), "progress/sync.py")[0]
    card = next((p for p in (entity / f"{slug}.md", entity / slug / "index.md") if p.is_file()), None)
    body = front(card) if card else ""
    kind = LABEL.get(field(head, "entity-type"), "Item")
    title = f"{kind} {slug}: {field(body, 'title') or slug}"
    estimate = field(body, "estimate") if field(body, "estimate").isdigit() else "30"
    states = re.findall(r"^\s+- name: ([a-z0-9-]+)", head, re.M)
    terminal = bool(stage) and bool(states) and stage == states[-1]
    common = subprocess.run(["git", "-C", str(cwd), "rev-parse", "--git-common-dir"], capture_output=True, text=True)
    store = (cwd / common.stdout.strip() / "de-progress.json") if common.returncode == 0 else cwd / ".de-progress.json"
    known = json.loads(store.read_text()) if store.is_file() else {}
    key = f"{where.group(1)}/{slug}"
    if "No run yet" in progress(cwd, "show")[1] or "Finished" in progress(cwd, "show")[1].split("\n\n")[0]:
        progress(cwd, "start", cwd.resolve().name)
        known = {}
    source = ["--source", str(card.relative_to(cwd.resolve()) if card.is_relative_to(cwd.resolve()) else card)] if card else []
    if key not in known:
        code, out = progress(cwd, "ticket", "add", title, "--estimate", estimate, *source)
        found = re.search(r"Added (T\d+)", out)
        if code or not found:
            return
        known[key] = found.group(1)
        store.write_text(json.dumps(known, indent=1))
    if stage:
        progress(cwd, "ticket", "update", known[key], "--status", "done" if terminal else "working",
                 *([] if terminal else ["--stage", stage]), "--estimate", estimate, *source)


if __name__ == "__main__":
    try:
        sync(json.load(sys.stdin))
    except Exception:  # a mirror must never stop the work it mirrors
        pass
    sys.exit(0)

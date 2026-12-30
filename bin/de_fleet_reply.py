"""Leave one answer for Watch to collect. See ADR 0035."""
import json
import os
import re
import stat
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from de_fleet_discussion import holds

MAX_BYTES = 64 * 1024


def bounded(data):
    if len(data) > MAX_BYTES:
        raise ValueError("reply exceeds 64 KiB including its record, send a shorter answer with the same command")
    return data


def check_press(watcher, pane, press):
    rows = []
    for name in ("work-talks.json", "answers.json"):
        try:
            talks = json.loads((pane / name).read_bytes())
        except FileNotFoundError:
            continue
        if talks.get("version", 1) != 1:
            raise ValueError(f"unknown version of {name}")
        rows.extend(row for row in talks["given"] if row.get("press") == press)
    # The agent can run before Paseo returns from send.
    if len(rows) != 1 or rows[0]["state"] not in ("sending", "sent"):
        raise ValueError("no outstanding question for this press")
    target = rows[0]["target"]
    agent = os.environ.get("PASEO_AGENT_ID")
    if not agent or target["agent"] != agent:
        raise ValueError("the question was sent to another agent")
    project = str(Path(target["project"]).resolve(strict=True))
    if not holds(watcher, watcher.registered_worktrees(project) or [project], os.getcwd()):
        raise ValueError("run this in the project that asked")
    return target


def recorded(path, answer):
    try:
        with path.open("rb") as stream:
            kept = json.loads(bounded(stream.read(MAX_BYTES + 1)))
    except FileNotFoundError:
        return False
    if kept["answer"] != answer:
        raise ValueError("a different answer is already recorded")
    return True


def publish(pane, press, target, answer):
    final = pane / "replies" / (press + ".json")
    if recorded(final, answer):
        return
    drop = Path(target["drop"])
    try:
        info = drop.lstat()
        if not drop.is_absolute() or drop.name != "de-reply-" + press or info.st_uid != os.getuid() or info.st_mode != stat.S_IFDIR | 0o700:
            raise ValueError("the reply folder is not private or does not match the press")
        path = drop / "answer.json"
        data = {"press": press, "agent": target["agent"], "project": target["project"],
                "answer": answer, "at": datetime.now(timezone.utc).isoformat()}
        # A hard link publishes a complete answer only while the name is still free.
        payload = bounded(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        with tempfile.NamedTemporaryFile(dir=drop) as draft:
            draft.write(payload)
            draft.flush()
            os.fsync(draft.fileno())
            try:
                os.link(draft.name, path)
                recorded(final, answer)
            except FileExistsError:
                if not recorded(path, answer):
                    raise FileNotFoundError
    except FileNotFoundError:
        # Collection may have finished between the first read and the link.
        if not recorded(final, answer):
            raise ValueError("the reply folder is gone, answer in chat")


def reply(watcher, args):
    if len(args) != 1 or not re.fullmatch("[a-f0-9]{32}", args[0]):
        print("usage: de fleet reply <press> (answer on stdin)", file=sys.stderr)
        return 2
    scratch = os.environ.get("DE_TEST_PANE_DIR")
    pane = Path(scratch) if scratch else Path.home() / ".local/state/delegated-engineering/pane"
    try:
        target = check_press(watcher, pane, args[0])
        answer = bounded(sys.stdin.buffer.read(MAX_BYTES + 1)).decode("utf-8")
        if not answer.strip():
            raise ValueError("the answer is empty")
        publish(pane, args[0], target, answer)
    except (KeyError, TypeError, ValueError, OSError) as error:
        print("de fleet reply refused:", " ".join(str(error).splitlines()), file=sys.stderr)
        return 2 if isinstance(error, OSError) else 1
    print("Answer recorded.")
    return 0

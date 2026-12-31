"""`de fleet discussion`: what he asked the agents of one project and what they answered, as the Follow-up plugin keeps it.

Follow-up's file is its own and promises no format, so this is the one place that knows it. One entry that cannot be used
is left out and named. A file that is missing, of another version, or without one usable entry among those it holds is
refused with the reason, and never read as "nothing was asked". It reads only."""
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

from de_fleet_boards import check, each, kinds, left_out, read_agents, when

USAGE = "usage: de fleet discussion [--json] [--root <absolute repo path>]"
FILE = Path("plugin-data/follow-up/context.json")
VERSION = 2
STATES = ("asking", "answered", "chat", "failed", "withdrawn")
# Follow-up keeps this many for each workspace and drops the oldest beyond it.
KEPT = 200


# Its name for each part of an entry; all have to be there, and those of NEEDED may not be empty.
PARTS = {"id": "id", "agent": "askedOf", "workspace": "workspaceId", "asked": "askedAt", "sent": "deliveredAt", "settled": "settledAt", "by": "by", "said": "ask",
         "answer": "answer", "state": "state", "via": "via", "about": "card", "before": "parentId", "error": "error"}
FIELDS = kinds({str: PARTS.values()})
NEEDED = ("id", "askedAt", "by", "ask", "state", "via", "card")


def entry(row):
    check(row, FIELDS, *NEEDED)
    found = {ours: row[theirs] for ours, theirs in PARTS.items()}
    if found["state"] not in STATES:
        raise ValueError("an unknown state")
    if any(found[name] is not None and when(found[name]).tzinfo is None for name in ("asked", "sent", "settled")):
        raise ValueError("a time without a zone")
    return {**found, "about": found["about"] or None}


def read_entries(path, failed):
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict) or data.get("version") != VERSION:
        raise ValueError("the file is version %s, not %d" % (data.get("version") if isinstance(data, dict) else "unknown", VERSION))
    if not isinstance(data.get("requests"), list):
        raise ValueError("the file has no list of entries")
    wrong = []
    entries = each((("entry %d" % at, row) for at, row in enumerate(data["requests"], 1)), entry, wrong)
    failed += left_out(path, "entries", wrong)
    if wrong and not entries:
        raise ValueError("no entry can be used, " + wrong[0])
    return entries


def holds(w, folders, place):
    """Whether the innermost git project around `place` is the one whose checkouts are `folders`. A checkout may be gone by now."""
    while place and place not in folders:
        checkouts = os.path.exists(os.path.join(place, ".git")) and w.registered_worktrees(place)
        if checkouts:
            return checkouts[0] == folders[0]
        place = os.path.dirname(place) if place != os.path.dirname(place) else None
    return bool(place)


def collect(w, root, now):
    folders = w.registered_worktrees(str(root)) or [os.path.realpath(root)]
    failed = []
    data = {"root": folders[0], "at": now.isoformat(timespec="seconds"), "entries": None, "agents": {}, "unplaced": 0, "older_dropped": False, "why": None, "failed": failed}
    try:
        kept = read_entries(Path(os.environ.get("PASEO_HOME", "").strip() or Path.home() / ".paseo") / FILE, failed)
        # The archived ones too: most old answers came from those.
        agents = read_agents(w, ["-a"], failed) if kept else {}
        if kept and not agents:
            raise ValueError("paseo ls names no agent, so no entry can be placed")
    except Exception as error:  # whatever is wrong with the record, it was not read
        return {**data, "why": str(error)}
    his = [row for row in kept if row["by"] == "developer"]
    mine = [row for row in his if row["agent"] in agents and holds(w, folders, agents[row["agent"]]["cwd"])]
    spaces = [row["workspace"] for row in kept]
    full = {space for space in spaces if space and spaces.count(space) >= KEPT}
    return {**data, "entries": sorted(mine, key=lambda row: when(row["asked"]), reverse=True), "unplaced": sum(row["agent"] not in agents for row in his),
            "agents": {row["agent"]: {"name": agents[row["agent"]].get("name"), "closed": bool(agents[row["agent"]].get("archivedAt"))} for row in mine},
            "older_dropped": any(row["workspace"] in full for row in mine)}


def render(data):
    if data["entries"] is None:
        return "Follow-up's record cannot be read: " + data["why"]
    lines = ["%s at %s: %d asked" % (Path(data["root"]).name, data["at"], len(data["entries"]))]
    lines += ["%s  %-9s %s: %s" % (row["asked"][:16], row["state"], data["agents"][row["agent"]]["name"] or row["agent"], (row["said"].splitlines() or [""])[0]) for row in data["entries"]]
    if data["unplaced"]:
        lines.append("asked of an agent Paseo no longer knows: %d" % data["unplaced"])
    return "\n".join(lines + ["FAILED " + why for why in data.get("failed", ())])


def discussion(w, args):
    as_json, root, rest = False, None, list(args)
    while rest:
        flag = rest.pop(0)
        if flag == "--json" and not as_json:
            as_json = True
        elif flag == "--root" and root is None and rest and os.path.isabs(rest[0]) and os.path.isdir(rest[0]):
            root = Path(rest.pop(0))
        else:
            print(USAGE, file=sys.stderr)
            return 2
    data = collect(w, root or Path.cwd(), datetime.now(timezone.utc).astimezone())
    print(json.dumps(data) if as_json else render(data).encode(errors="replace").decode())
    return 0

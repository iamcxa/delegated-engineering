"""`de fleet discussion`: what he asked the agents of one project and what they answered, as the Follow-up plugin keeps it,
and as Blueprint keeps what he asked on its board.

Follow-up's file is its own and promises no format, so this is the one place that knows it. One entry that cannot be used
is left out and named. A file that is missing, of another version, or without one usable entry among those it holds is
refused with the reason, and never read as "nothing was asked". Only entries of the other record stand without it, and
then the reason is among what failed. It reads only."""
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

from de_fleet_boards import check, each, left_out, read_agents, when

USAGE = "usage: de fleet discussion [--json] [--root <absolute repo path>]"
FILE = Path("plugin-data/follow-up/context.json")
# One file for each map, written by product-map/lib/questions.mjs with our own names for the parts.
# see docs/adr/0032-a-board-question-is-kept-on-this-computer.md
BOARDS = Path(".local/state/blueprint/questions")
VERSION, BOARD_VERSION = 2, 1
STATES = ("asking", "answered", "chat", "failed", "withdrawn")
# Follow-up keeps this many for each workspace and drops the oldest beyond it.
KEPT = 200
# The Bridge panel takes 16 MiB of print at most, and refuses all of it beyond that.
ROOM = 16 * 1024 * 1024


# Its name for each part of an entry; all have to be there, and those of NEEDED may not be empty.
PARTS = {"id": "id", "agent": "askedOf", "workspace": "workspaceId", "asked": "askedAt", "sent": "deliveredAt", "settled": "settledAt", "by": "by", "said": "ask",
         "answer": "answer", "state": "state", "via": "via", "about": "card", "before": "parentId", "error": "error"}
NEEDED = ("id", "askedAt", "by", "ask", "state", "via", "card")
BOARD_PARTS = {name: name for name in PARTS if name not in ("workspace", "by")}
BOARD_NEEDED = ("id", "agent", "asked", "said", "state", "via")


def entry(row, parts=PARTS, needed=NEEDED):
    check(row, {str: parts.values()}, *needed)
    found = {ours: row[theirs] for ours, theirs in parts.items()}
    if found["state"] not in STATES:
        raise ValueError("an unknown state")
    if any(found[name] is not None and when(found[name]).tzinfo is None for name in ("asked", "sent", "settled")):
        raise ValueError("a time without a zone")
    return {**found, "about": found["about"] or None}


def board_entry(row):
    found = entry(row, BOARD_PARTS, BOARD_NEEDED)
    # The one form that Blueprint writes and takes; `time` of product-map/lib/questions.mjs is the same rule.
    if any(found[name] is not None and when(found[name]).astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z") != found[name] for name in ("asked", "sent", "settled")):
        raise ValueError("a time in another form than Blueprint writes")
    # Only he asks there, and it knows no workspace.
    return {**found, "workspace": None, "by": "developer"}


def read_entries(data, path, failed, version=VERSION, rows="requests", make=entry):
    if not isinstance(data, dict) or data.get("version") != version:
        raise ValueError("the file is version %s, not %d" % (data.get("version") if isinstance(data, dict) else "unknown", version))
    if not isinstance(data.get(rows), list):
        raise ValueError("the file has no list of entries")
    wrong = []
    entries = each((("entry %d" % at, row) for at, row in enumerate(data[rows], 1)), make, wrong)
    failed += left_out(path, "entries", wrong)
    if wrong and not entries:
        raise ValueError("no entry can be used, " + wrong[0])
    return entries


def read_board(w, folders, common, path, failed):
    """Its questions; none when the map lies in another project, or when the file is not kept for the map it names, as a copy is."""
    # A link could show here what is kept somewhere else.
    with open(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), encoding="utf-8") as file:
        data = json.load(file)
    place = data.get("map") if isinstance(data, dict) else None
    if not isinstance(place, str):
        raise ValueError("the file names no map")
    # The checkout may be moved or gone by now: the file names the repositories the map lay in when he asked.
    lay_in = data.get("repositories")
    if path.stem != hashlib.sha256(place.encode()).hexdigest()[:16] or not (surrounds(w, folders, os.path.dirname(place)) or isinstance(lay_in, list) and common in lay_in):
        return []
    return read_entries(data, path, failed, BOARD_VERSION, "entries", board_entry)


def read_boards(w, folders, failed):
    """What was asked on the boards of this project: that goes by where the map lies, not by who was asked."""
    asked, folder = [], Path.home() / BOARDS
    exit, out, _ = w.run(["git", "-C", folders[0], "rev-parse", "--path-format=absolute", "--git-common-dir"])
    common = os.path.realpath(out.strip()) if exit == 0 else ""
    if folder.is_symlink():
        failed.append("%s is a symbolic link, and is not read" % folder)
        return asked
    for path in sorted(folder.glob("*.json")):
        wrong = []
        try:
            asked += [{**row, "file": str(path)} for row in read_board(w, folders, common, path, wrong)]
        except Exception as error:
            wrong = ["%s: %s" % (path, error)]
        failed += wrong
    return asked


def surrounds(w, folders, place):
    """Whether `place` lies in a checkout of this project, also when a repository of its own lies between, as the records of a project often do."""
    while place:
        if place in folders or os.path.exists(os.path.join(place, ".git")) and (w.registered_worktrees(place) or [None])[0] == folders[0]:
            return True
        place = os.path.dirname(place) if place != os.path.dirname(place) else None
    return False


def within_room(data):
    """The print as Bridge can take it. What is too much for it goes out of the rows of the boards; Follow-up bounds its own."""
    size, bare = lambda part: len(json.dumps(part)) + 2, lambda row: {name: part for name, part in row.items() if name != "file"}
    rows = data["entries"]
    whole = [bare(row) for row in rows]
    if size({**data, "entries": whole}) <= ROOM:
        return {**data, "entries": whole}

    def told(gone, cut):
        parts = ["%d questions from boards are left out" % len(gone)] * bool(gone) + ["%d answers from boards are shortened to a note" % len(cut)] * bool(cut)
        return ["the list is too long for one print: %s. They are whole in %s" % (" and ".join(parts), ", ".join(sorted({row["file"] for row in gone + cut})))] * bool(parts)

    board = [row for row in rows if "file" in row]
    kept = [min(row, {**row, "answer": "This answer is left out here, because the list is too long for one print. It is whole in %s, at `%s`." % (new["file"], new["id"])}, key=size)
            if "file" in new and new["answer"] is not None else row for new, row in zip(rows, whole)]
    room = ROOM - size({**data, "entries": [], "failed": data["failed"] + told(board, board)}) - sum(map(size, kept))
    for at in reversed(range(len(rows))):
        if room < 0 and "file" in rows[at]:
            room, kept[at] = room + size(kept[at]), None
    for at, row in enumerate(whole):
        if kept[at] and size(row) - size(kept[at]) <= room:
            room, kept[at] = room - size(row) + size(kept[at]), row
    gone, cut = [row for row, less in zip(rows, kept) if not less], [row for row, full, less in zip(rows, whole, kept) if less and less is not full]
    asked = {row["agent"] for row in kept if row}
    return {**data, "entries": [row for row in kept if row], "failed": data["failed"] + told(gone, cut), "agents": {name: agent for name, agent in data["agents"].items() if name in asked}}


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
    kept, lost = [], None
    boards = read_boards(w, folders, failed)
    try:
        path = Path(os.environ.get("PASEO_HOME", "").strip() or Path.home() / ".paseo") / FILE
        kept = read_entries(json.loads(path.read_text(encoding="utf-8")), path, failed)
    except Exception as error:  # whatever is wrong with the record, it was not read
        lost = "Follow-up's record cannot be read: %s" % error
    try:
        # The archived ones too: most old answers came from those.
        agents = read_agents(w, ["-a"], failed) if kept or boards else {}
        if kept and not agents:
            raise ValueError("paseo ls names no agent, so no entry can be placed")
    except Exception as error:
        agents, lost = {}, lost or str(error)
    his = [row for row in kept if row["by"] == "developer"]
    mine = boards + [row for row in his if row["agent"] in agents and holds(w, folders, agents[row["agent"]]["cwd"])]
    if lost and not mine:
        return {**data, "why": lost}
    if lost:
        failed.append(lost)
    spaces = [row["workspace"] for row in kept]
    full = {space for space in spaces if space and spaces.count(space) >= KEPT}
    mine.sort(key=lambda row: when(row["asked"]), reverse=True)
    return within_room({**data, "entries": mine, "unplaced": sum(row["agent"] not in agents for row in his),
            "agents": {row["agent"]: {"name": agents[row["agent"]].get("name"), "closed": bool(agents[row["agent"]].get("archivedAt"))} for row in mine if row["agent"] in agents},
            "older_dropped": any(row["workspace"] in full for row in mine)})


def render(data):
    if data["entries"] is None:
        return data["why"]
    lines = ["%s at %s: %d asked" % (Path(data["root"]).name, data["at"], len(data["entries"]))]
    lines += ["%s  %-9s %s: %s" % (row["asked"][:16], row["state"], data["agents"].get(row["agent"], {}).get("name") or row["agent"], (row["said"].splitlines() or [""])[0]) for row in data["entries"]]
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

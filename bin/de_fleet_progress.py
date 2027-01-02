"""`de fleet progress`: where the work of one project stands, read from its Progress boards, its cards and its map.

Each purpose's steps come from the Progress boards (de_fleet_boards.py). The outcomes, bets and pieces come from the
map and the cards. It reads only."""
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from functools import cache
from pathlib import Path

from de_fleet_boards import agent_rows, board_file, each, read_agents, read_boards, read_events, when
from de_fleet_says import read_says, tell
from de_piece_progress import lineage
from de_piece_record import snapshot
from de_walk import read_walks

USAGE = "usage: de fleet progress [--json] [--only <boards|work>] [--root <absolute repo path>]"
WORKFLOWS = ("plan", "dev", "review")
RECENT = timedelta(days=3)


def header(text):
    match = re.match(r"---\n(.*?)\n---", text, re.S)
    return dict(re.findall(r"^([\w-]+):[ \t]*(.*?)[ \t]*$", match[1], re.M)) if match else {}


def pr_number(text):
    match = re.search(r"([0-9]+)$", text or "")
    return match[1] if match else None


def read_cards(root, failed):
    """(workflow, slug) -> card, from the files alone; a file with no header is a page of its own, not a card."""
    cards = {}
    for workflow in WORKFLOWS:
        state = root / "docs" / workflow / ".spacedock-state"

        def take(path):
            slug = path.parent.name if path.name == "index.md" else path.stem
            text = path.read_text(encoding="utf-8")
            head = header(text)
            if head and (workflow, slug) not in cards:
                cards[workflow, slug] = {"head": head, "text": text, "archived": state / "_archive" in path.parents,
                                         "title": head.get("title", "").strip("\"'") or slug}

        each(((path, path) for base in (state, state / "_archive") for path in [*base.glob("*.md"), *base.glob("*/index.md")]), take, failed)
    return cards


def read_history(root, plugin_root):
    """(workflow, slug) -> the steps git holds for the card, and each workflow's stages."""
    script = plugin_root / "bin" / "timeline.py"
    done = subprocess.run([sys.executable, "-I", script, root, "--cards", "--json"], capture_output=True, text=True, timeout=80)
    if done.returncode:
        raise ValueError("timeline.py: " + (done.stderr.strip().splitlines() or ["no reason given"])[-1])
    data = json.loads(done.stdout)
    return {(c["workflow"], c["slug"]): c["steps"] for c in data["cards"] if not c.get("removed")}, data["workflows"]


def text(row, name):
    if not isinstance(row[name], str) or not row[name].strip():
        raise ValueError("no usable `%s`" % name)
    return row[name]


def map_path(root):
    return root / "docs" / "plan" / ".spacedock-state" / "blueprint" / "map.json"


def read_map(root, failed):
    """The map's cards, and the board and the rank of each."""
    path = map_path(root)
    cells, parent, rank = {}, {}, {}

    def card(row):
        cells[text(row, "id")] = {"type": text(row, "type"), "text": text(row, "text"), "state": row.get("state")}

    def placement(row):
        if type(row["rank"]) not in (int, float, str):
            raise ValueError("no usable `rank`")
        parent[text(row, "card")], rank[row["card"]] = text(row, "board"), (isinstance(row["rank"], str), row["rank"])

    def whole(path):
        data = json.loads(path.read_text(encoding="utf-8"))
        for kind, make in (("cards", card), ("placements", placement)):
            each((("%s: %s %d" % (path, kind, at), row) for at, row in enumerate(data[kind], 1)), make, failed)

    each([(path, path)] if path.is_file() else [], whole, failed)
    return cells, parent, rank


def plan_of_task(cards):
    """Task slug -> plan slug, from the plan cards: a `## Tasks` section or a `Filed` line names each filed task."""
    dev = {slug for workflow, slug in cards if workflow == "dev"}
    found = {}
    for (workflow, slug), card in cards.items():
        if workflow != "plan":
            continue
        for part in re.split(r"^(?=## )", card["text"], flags=re.M):
            named = part if re.match(r"## (Tasks|Filed)", part) else "\n".join(re.findall(r"^Filed .*$", part, re.M))
            for name in set(re.findall(r"[a-z0-9]+(?:-[a-z0-9]+)+", named)) & dev:
                found.setdefault(name, set()).add(slug)
    return {task: plans.pop() for task, plans in found.items() if len(plans) == 1}


def link(cards):
    """Sets each card's `cells` (the map cells it serves) and `parent` (its plan or task)."""
    listed = plan_of_task(cards)
    task_of_pr = {pr_number(c["head"].get("pr")): slug for (workflow, slug), c in cards.items() if workflow == "dev" and pr_number(c["head"].get("pr"))}
    for (workflow, slug), card in cards.items():
        head = card["head"]
        card.update(cells=[], parent=None)
        if workflow == "plan":
            named = re.search(r"^Blueprint: *(\S+)", card["text"], re.M)
            card["cells"] = [named[1]] if named else []
        elif workflow == "dev":
            plan = head.get("plan") or listed.get(slug)
            card.update(cells=re.findall(r"card-[\w-]+", head.get("map", "")), parent=("plan", plan) if ("plan", plan) in cards else None)
        else:
            number = pr_number(head.get("pr")) or pr_number(slug)
            card["parent"] = ("dev", task_of_pr[number]) if number in task_of_pr else None
    for card in cards.values():
        seen, up = set(), card
        while not card["cells"] and up["parent"] and up["parent"] not in seen:
            seen.add(up["parent"])
            up = cards[up["parent"]]
            card["cells"] = list(up["cells"])


def top_of(cards, key):
    """The plan a card belongs to, or its task, or the card itself."""
    seen = set()
    while cards[key]["parent"] and key not in seen:
        seen.add(key)
        key = cards[key]["parent"]
    return key


def untried(card):
    """Merged, with something a person can meet, and no try on record (ADR 0019)."""
    return "pr-merge" in card["head"].get("pr", "") and card["head"].get("captain_tried") == "no" and \
        any(reader == "user" for reader, _ in read_walks(card["text"])[0])


def piece(key, card, steps, stages, now):
    """One piece of work: done, untried, moving (a step within three days), stopped or todo."""
    kinds = {s["name"]: s for s in stages}
    stage = card["head"].get("status") or ""
    moves = [s for s in steps if s["event"] in ("opened", "stage", "closed")]
    moved = moves[-1]["time"] if moves else None
    if card["archived"] or kinds.get(stage, {}).get("terminal") or card["head"].get("completed"):
        state = "untried" if untried(card) else "done"
    elif stage not in kinds or kinds[stage].get("initial") and not any(s.get("to") not in (None, stage) for s in moves):
        state = "todo"
    else:
        state = "moving" if moved and now - when(moved) <= RECENT else "stopped"
    return {"key": "/".join(key), "title": card["title"], "state": state, "stage": stage or None, "stages": list(kinds), "moved": moved,
            "owner": card["head"].get("owner") or None, "pr": pr_number(card["head"].get("pr"))}


def roll_up(pieces, now):
    states = {p["state"] for p in pieces}
    moved = max((p["moved"] for p in pieces if p["moved"]), key=when, default=None)
    if states and states <= {"done", "untried"}:
        return "untried" if "untried" in states else "done", moved
    if not moved:
        return "moving" if states - {"todo"} else "todo", None
    return "moving" if now - when(moved) <= RECENT else "stopped", moved


def slice_state(state):
    if state in ("done", "evidence-observed", "person-observed"):
        return "done"
    if state in ("in-progress", "waiting", "agent-observed"):
        return "moving"
    return "todo"


def read_outcomes(on_map, rows, cards, now, failed):
    """The map's outcomes, each with its bets and their pieces. Task cards take precedence over the slice's state."""
    cells, parent, rank = on_map
    under = {}
    for key, row in rows.items():
        for cell in cards[key]["cells"]:
            if key[0] == "dev":
                under.setdefault(cell, []).append(row)
    children = {}
    for cell in sorted((c for c in parent if c in cells), key=lambda c: rank[c]):
        children.setdefault(parent[cell], []).append(cell)

    def pieces(cell):
        own = under.get(cell, []) + [p for child in children.get(cell, []) for p in pieces(child)]
        if own or cells[cell]["type"] != "slice":
            return own
        return [{"key": cell, "title": cells[cell]["text"], "state": slice_state(cells[cell].get("state")),
                 "stage": None, "stages": [], "moved": None, "owner": None, "pr": None}]

    def node(cell):
        found = list({p["key"]: p for p in pieces(cell)}.values())
        state, moved = roll_up(found, now)
        return {"id": cell, "title": cells[cell]["text"].splitlines()[0], "state": state, "moved": moved, "pieces": found}

    tops = sorted((c for c in cells if parent.get(c) not in cells and cells[c]["type"] == "outcome"), key=lambda c: rank.get(c, ()))
    return each(((top, top) for top in tops), lambda top: {**node(top), "bets": [node(bet) for bet in children.get(top, [])]}, failed)


def place(of, cells, parent):
    """The outcome and the bet that the first of these map cards with one serves, by map ID."""
    for cell in of:
        found = {}
        for _ in cells:  # two cards may name each other as their board
            found.setdefault(cells.get(cell, {}).get("type"), cell)
            cell = parent.get(cell)
        if "outcome" in found:
            return {"outcome": found["outcome"], "bet": found.get("bet")}
    return {"outcome": None, "bet": None}


def all_agents(w, failed):
    """Archived agents can still identify the owner of a signed step."""
    wrong = []
    try:
        agents = read_agents(w, ["--background", "-a"], wrong)
    except Exception:
        return {}, False
    failed += wrong
    return agents, not wrong


def people_of(agents, ids):
    """By agent ID: (those in `ids`, with name, seat and workspace; every one, also with its labels that name work and the agent that made it)."""
    told = {key: {"name": a.get("name"), "seat": a["labels"].get("seat"), "workspaceId": a.get("workspaceId")} for key, a in agents.items()}
    made = {key: {**told[key], "created": a.get("createdAt"), "parent": a["labels"].get("paseo.parent-agent-id"),
                  "task": a["labels"].get("task"), "ticket": a["labels"].get("ticket")} for key, a in agents.items()}
    return {key: row for key, row in told.items() if key in ids}, made


def identify(boards, pieces):
    """Join only the exact run. A ticket number by itself can belong to an earlier run."""
    links = {}
    for row in pieces:
        link = row["link"]
        if link and not row["legacy"] and boards["starts"].get(link["board"]) == link["run"]:
            links[link["board"], link["ticket"]] = row["id"]
    for purpose in boards["purposes"] + boards["tickets"]:
        board = purpose["board"]
        whole = links.get((board, None))
        if whole:
            purpose["piece_id"] = whole
        for step in purpose.get("steps", [purpose]):
            key = links.get((board, step["id"]), whole)
            if key:
                step["piece_id"] = key


def watch_roster(progress, folders):
    """Only the Watch child exchanges IDs on stderr and stdin. The host list starts while the boards replay."""
    projects = {board_file(Path.home(), folder).parent.name for folder in folders}
    ids = set(progress.owners)
    for name, told in progress.boards.items():
        if name.partition(":")[0] in projects:
            ids.update(q.get("by") for q in told.questions.values())
            if told.runs:
                ids.update(told.runs[-1].signers)
    if progress.owners:
        for _, _, signers in progress.old:
            ids.update(signers)
    print("watch-agents " + json.dumps(sorted(filter(None, ids))), file=sys.stderr, flush=True)
    wrong = []
    rows = json.loads(sys.stdin.readline())
    if not isinstance(rows, list):
        return None
    roster = agent_rows(rows, wrong)
    return None if wrong else roster


def records(w, folders, events, now, failed, watch):
    roster = {}
    histories = {}
    whole = False

    def prepare(progress):
        nonlocal whole, histories
        histories = progress.boards
        result = None
        if watch:
            try:
                result = watch_roster(progress, folders)
            except (ValueError, OSError):
                pass
        if result is None:
            result, whole = all_agents(w, failed)
        else:
            whole = True
        roster.update(result)

    register, paths = snapshot(roster, now, events, prepare)
    return roster, whole, register, paths, histories


def only_starter(told, starter, officers, linked):
    sharing = {by for run in told.runs for by in run.signers if by in officers}
    return sharing.union(linked) == {starter}


def archived_page(signer, roster, agents, fallback):
    if not roster.get(signer, {}).get("labels", {}).get("paseo.parent-agent-id"):
        return fallback
    return next((who for who in lineage(signer, roster) if who in agents), None)


def pages_for_missing(boards, histories, roster, pieces):
    """Keep the signer on the row. Only the timeline needs the archived parent chain."""
    agents = boards["agents"]
    officers = set(boards["starters"]) | {p["owner"] for p in pieces if not p["legacy"]}
    linked = {}
    for piece in pieces:
        if piece["link"] and piece["owner"]:
            linked.setdefault(piece["link"]["board"], set()).add(piece["owner"])
    for group in boards.get("unattached", []):
        board, starter = group["board"], group["starter"]
        told = histories.get(board)
        fallback = None
        if told and starter in agents and only_starter(told, starter, officers, linked.get(board, ())):
            fallback = starter
        signers = {row["by"] for row in group["activity"] + group["outputs"] if row["by"]}
        for signer in sorted(signers - agents.keys()):
            parent = archived_page(signer, roster, agents, fallback)
            if parent:
                group.setdefault("pages", {})[signer] = parent


def collect(w, root, plugin_root, only, now):
    """`only`: "boards" skips the cards' history, which is most of the time a full read takes."""
    failed = []
    folders = w.registered_worktrees(str(root)) or [os.path.realpath(root)]
    root = Path(folders[0])  # only the main checkout has the state folders
    cards = read_cards(root, failed)
    link(cards)
    map_errors = []
    on_map = cells, parent, _ = read_map(root, map_errors)
    failed.extend(map_errors)
    boards = outcomes = loose = None

    def place_of(thing):
        card = cards.get(tuple(thing.split("/", 1)))
        return place(card["cells"] if card else [thing], cells, parent)

    if only != "work":
        # The register also visits the project boards. Share their replay only within this collection.
        events = cache(read_events)
        watch = only == "boards" and os.getenv("DE_WATCH_ROSTER") == "1"
        roster, whole, register, paths, histories = records(w, folders, events, now, failed, watch)
        agents = {key: a for key, a in roster.items() if not a.get("archivedAt")}
        boards = read_boards(Path.home(), folders, cards, lambda key: top_of(cards, key), now, agents, events)
        failed += boards.pop("failed")
        for row in boards["purposes"] + boards["tickets"] + boards["questions"]:
            named = row.get("card") or row.get("root") or ""
            row.update(place_of(named))
        steps = [step for row in boards["purposes"] for step in row["steps"]]
        ids = {row["by"] for row in boards["purposes"] + steps + boards["tickets"] + boards["questions"] if row["by"]}
        boards["people"], boards["agents"] = people_of(agents, ids)
        boards["agents_read"] = whole
        if whole:
            pages_for_missing(boards, histories, roster, register["pieces"])
    if only != "boards":
        history, stages = read_history(root, plugin_root)
        rows = dict(each(((key, key) for key in cards), lambda key: (key, piece(key, cards[key], history.get(key, []), stages.get(key[0], []), now)), failed))
        outcomes = read_outcomes(on_map, rows, cards, now, failed)
        loose = [row for key, row in rows.items() if not cards[key]["cells"] and not cards[key]["parent"] and row["state"] not in ("done", "untried")]
        loose.sort(key=lambda row: row["moved"] or "", reverse=True)
    data = {"root": str(root), "at": now.isoformat(timespec="seconds"), "outcomes": outcomes, "loose": loose, "boards": boards, "failed": failed,
            "sources": sources(root, folders, only)}
    if boards is not None:
        if only == "boards" and os.getenv("DE_WATCH_BETS") == "1":
            from de_bet import location, overview
            data["goals"] = overview(root.name, *on_map)
            if map_errors:
                data["goals"]["failed"] = True
            paths.append(str(location()))
        identify(boards, register["pieces"])
        data["register"] = register
        data["issues"] = boards.pop("issues")
        if register["failed"]:
            data["issues"].append(dict(kind="register"))
        data["sources"] = list(dict.fromkeys(data["sources"] + paths))
        failed.extend(register["failed"])
    tell(data, *read_says(root, failed), place_of)
    return data


def git_log(place):
    """Where git notes each move of HEAD in a checkout; `.git` is a file in a linked one."""
    git = place / ".git"
    return (place / git.read_text(encoding="utf-8").partition(":")[2].strip() if git.is_file() else git) / "logs" / "HEAD"


def sources(root, folders, only):
    """The files and folders whose change can change what was read, whether they are there or not. Agents, attached files
    and the passing of time are not among them."""
    states = [root / "docs" / workflow / ".spacedock-state" for workflow in WORKFLOWS]
    said = states[0] / "purposes"
    paths = [root / ".git" / "worktrees", said, *said.glob("*.md"), states[0] / "blueprint" / "map.json"]
    for base in [*states, *(state / "_archive" for state in states)]:
        paths += [base, *base.glob("*.md"), *base.glob("[!.]*/"), *base.glob("*/index.md")]
    if only != "work":
        paths += [board_file(Path.home(), folder) for folder in folders]
    if only != "boards":
        paths += [git_log(place) for place in (root, *states)] + [state.parent / "README.md" for state in states]
    return [str(path) for path in paths]


def count(steps):
    kept = [s for s in steps if s["state"] != "skipped"]
    return "%d/%d" % (sum(s["state"] == "done" for s in kept), len(kept))


def render(data):
    lines = ["%s at %s" % (Path(data["root"]).name, data["at"])]
    if data["boards"]:
        for p in data["boards"]["purposes"]:
            of = [p["folder"], p["workspace"], None if p["own_board"] else p["card"] or p["source"]]
            lines.append("%s steps  %s  (%s)" % (count(p["steps"]), p["name"] or p["title"], ", ".join(part for part in of if part)))
            why, *told = [p["why"][part] for part in ("why", "said", "where") if p["why"][part]] if p["why"] else ["not recorded"]
            lines.append("    why: " + why + (" (%s)" % ", ".join(told) if told else ""))
            lines += ["    %-8s %s %s%s" % (s["state"], s["id"], s["title"], "  [%s]" % s["stage"] if s["stage"] else "")
                      for s in p["steps"] if s["state"] not in ("done", "skipped")]
        lines += ["steps not recorded  %-8s %s %s%s" % (t["state"], t["id"], t["title"], "  [%s]" % t["stage"] if t["stage"] else "")
                  for t in data["boards"]["tickets"] if t["state"] not in ("done", "skipped")]
        asked = data["boards"]["questions"]
        lines.append("questions: %d asked, %d wait" % (len(asked), sum(q["waits"] for q in asked)))
    for o in data["outcomes"] or []:
        lines.append("%-8s %d/%d  %s" % (o["state"], sum(p["state"] == "done" for p in o["pieces"]), len(o["pieces"]), o["name"] or o["title"]))
    if data["loose"] is not None:
        lines.append("on no outcome: %d" % len(data["loose"]))
    return "\n".join(lines + ["FAILED " + why for why in data["failed"]])


def progress(w, plugin_root, args):
    as_json, only, root, rest = False, None, None, list(args)
    while rest:
        flag = rest.pop(0)
        if flag == "--json" and not as_json:
            as_json = True
        elif flag == "--only" and only is None and rest and rest[0] in ("boards", "work"):
            only = rest.pop(0)
        elif flag == "--root" and root is None and rest and os.path.isabs(rest[0]) and os.path.isdir(rest[0]):
            root = Path(rest.pop(0))
        else:
            print(USAGE, file=sys.stderr)
            return 2
    data = collect(w, root or Path.cwd(), Path(plugin_root), only, datetime.now(timezone.utc).astimezone())
    for warning in data.get("register", {}).get("warnings", []):
        print("Warning: " + warning, file=sys.stderr)
    print(json.dumps(data) if as_json else render(data).encode(errors="replace").decode())
    return 0

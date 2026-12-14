# see docs/adr/0010-fleet-tabs-show-what-de-fleet-prints.md
import glob
import importlib.machinery
import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path

FIXED_CONFIG = ".config/delegated-engineering/watcher"
FIXED_STATE = ".local/state/delegated-engineering/watcher"
CLOSED_FIELDS = "slug,title,owner,completed,pr,verdict"


def fixed_env(env):
    """The environment with the two fixed watcher folders named, when neither folder variable is set."""
    env = dict(env)
    if not env.get("WATCHER_CONFIG_DIR") and not env.get("WATCHER_INSTALL_STATE"):
        home = env.get("HOME") or os.path.expanduser("~")
        env["WATCHER_CONFIG_DIR"] = os.path.join(home, FIXED_CONFIG)
        env["WATCHER_INSTALL_STATE"] = os.path.join(home, FIXED_STATE)
    return env


def load_watcher(plugin_root):
    """A fresh copy of the watcher program; it reads its folders from the environment as it loads."""
    path = str(Path(plugin_root) / "watcher" / "watcher")
    loader = importlib.machinery.SourceFileLoader("watcher_program", path)
    spec = importlib.util.spec_from_loader("watcher_program", loader)
    module = importlib.util.module_from_spec(spec)
    sys.path.insert(0, os.path.dirname(path))
    try:
        loader.exec_module(module)
    finally:
        sys.path.remove(os.path.dirname(path))
    return module


def as_text(value):
    return value if isinstance(value, str) else ""


def read_projects(w, fail):
    """The registered projects, each checked the way the tick reads them and more strictly: an entry the tick would
    drop, or a field it would quietly replace, is a failure with its position."""
    try:
        with open(w.PROJECTS) as handle:
            raw = json.load(handle)
    except FileNotFoundError:
        fail(w.PROJECTS, "no projects.json: the watcher has no project registered here")
        return []
    except (OSError, ValueError) as error:
        fail(w.PROJECTS, "cannot read projects.json: %s" % error)
        return []
    try:
        valid = w.load_projects()
    except w.StepFailed as error:
        fail(w.PROJECTS, str(error))
        return []
    kept = []
    for index, entry in enumerate(raw):
        where = "%s entry %d" % (w.PROJECTS, index)
        if entry not in valid:
            fail(where, "needs an absolute `root` and a `notify` agent id")
            continue
        listed = entry.get("workflows")
        if "workflows" in entry and not (isinstance(listed, list) and all(
                isinstance(d, str) and os.path.isabs(d) for d in listed)):
            fail(where, "`workflows` must be a list of absolute paths")
            continue
        if stopped_limit(w, entry) != entry.get("stopped_minutes", w.STOPPED_DEFAULT_MIN):
            fail(where, "project %s: `stopped_minutes` must be a positive number; the tick judges its cards at %d minutes"
                 % (entry["root"], w.STOPPED_DEFAULT_MIN))
        kept.append(entry)
    return kept


def stopped_limit(w, project):
    """The threshold the tick applies to a project: its `stopped_minutes` when that is a positive number, else the watcher's default."""
    minutes = project.get("stopped_minutes", w.STOPPED_DEFAULT_MIN)
    if isinstance(minutes, bool) or not isinstance(minutes, (int, float)) or minutes <= 0:
        return w.STOPPED_DEFAULT_MIN
    return minutes


def terminal_stages(w, folder):
    """Stage names the workflow page flags terminal; a card there is closed, whether or not it carries a completion time."""
    import re
    with open(os.path.join(folder, "README.md")) as handle:
        head = re.match(r"---\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)", handle.read(), re.S)
    states = w.yaml.load(head.group(1), Loader=w.yaml.BaseLoader)["stages"]["states"]
    return {s["name"] for s in states if str(s.get("terminal", "")).lower() == "true"}


def is_workflow_page(page):
    """A workflow definition is a README whose front matter has a top-level `stages:` key, the key the watcher
    and spacedock read; a plain README index under docs/ has none and is not queried."""
    import re
    try:
        with open(page) as handle:
            head = re.match(r"---\r?\n(.*?)\r?\n---", handle.read(), re.S)
    except OSError:
        return False
    return bool(head and re.search(r"^stages:", head.group(1), re.M))


def workflow_folders(root, judged):
    pages = glob.glob(os.path.join(root, "docs", "*", "README.md"))
    found = sorted(os.path.dirname(page) for page in pages if is_workflow_page(page))
    return found + [d for d in judged if d not in found]


def card_rows(w, root, folder):
    """The card rows spacedock prints, unfiltered: the tick's card_listing drops a non-object row before it returns,
    and status must report it instead."""
    listing = w.tool_json([w.SPACEDOCK, "status", "--json", "--all-fields", "--workflow-dir", folder], root)
    if not isinstance(listing, dict) or not isinstance(listing.get("entities"), list):
        raise w.StepFailed("spacedock printed no list of cards")
    return listing["entities"]


def read_project(w, project, t):
    root = os.path.realpath(project["root"])
    failed, open_cards, closed_cards = [], [], []

    def fail(where, why):
        failed.append({"where": where, "why": why})

    w.log = lambda line: fail("watcher", line)
    limit = stopped_limit(w, project)
    try:
        judged = [os.path.normpath(d) for d in w.workflow_dirs(root, project)]
    except w.StepFailed as error:
        fail(root, str(error))
        judged = []
    for folder in workflow_folders(root, judged):
        name = os.path.basename(folder.rstrip("/"))
        where = folder
        verdicts = {}
        if os.path.normpath(folder) in judged:
            try:
                for slug, stage, rel, fields in w.working_cards(root, folder, t):
                    worktree = os.path.realpath(os.path.join(root, rel)) if rel else None
                    try:
                        verdicts[slug] = w.judge_card(root, folder, slug, worktree, fields, limit, t)
                    except w.StepFailed as error:
                        fail("%s:%s" % (where, slug), str(error))
            except w.StepFailed as error:
                fail(where, str(error))
        try:
            listing = card_rows(w, root, folder)
        except w.StepFailed as error:
            fail(where, str(error))
            listing = []
        base = w.state_folder(folder) or folder
        try:
            terminal = terminal_stages(w, folder)
        except Exception as error:
            fail(where, "no terminal stages from the workflow page (%s: %s)" % (type(error).__name__, error))
            terminal = set()
        for card in listing:
            if not isinstance(card, dict):
                fail(where, "a card entry is not an object")
                continue
            slug, stage = card.get("slug"), card.get("status")
            if not (isinstance(slug, str) and slug and isinstance(stage, str)):
                fail(where, "a card entry has no slug or no stage")
                continue
            if card.get("archived") or as_text(card.get("completed")) or stage in terminal:
                continue
            owner = as_text(card.get("owner")) or None
            if owner is not None and not w.OWNER_RE.fullmatch(owner):
                fail("%s:%s" % (where, slug), "owner %r is not a seat name" % owner[:64])
            decision = w.card_waiting_decision(root, folder, slug, t, base)
            state = decision.get("state") if decision else None
            if state in ("malformed", "unreadable"):
                fail("%s:%s" % (where, slug), "waiting field %s: %s" % (
                    state, (decision.get("problem") or {}).get("cause") or decision.get("reason")))
            verdict = verdicts.get(slug)
            open_cards.append({
                "workflow": name, "slug": slug, "stage": stage, "owner": owner,
                "quiet_minutes": verdict[2] if verdict else None,
                "stopped": (verdict[0] == "stopped") if verdict else None,
                "waiting": state == "waiting"})
        try:
            archived = w.tool_json([w.SPACEDOCK, "status", "--workflow-dir", folder, "--archived", "--where",
                                    "completed!=", "--fields", CLOSED_FIELDS, "--json"], root)
            rows = archived.get("entities") if isinstance(archived, dict) else None
            if not isinstance(rows, list):
                raise w.StepFailed("spacedock printed no list of closed cards")
        except w.StepFailed as error:
            fail(where, "closed cards: %s" % error)
            rows = []
        for row in rows:
            if not isinstance(row, dict):
                fail(where, "a closed card entry is not an object")
                continue
            slug, completed = row.get("slug"), row.get("completed")
            if not (isinstance(slug, str) and slug and isinstance(completed, str) and completed.strip()):
                if isinstance(slug, str) and slug:
                    fail(where, "closed card %r has no completion time" % slug[:64])
                else:
                    fail(where, "a closed card entry has no slug")
                continue
            closed_cards.append({"workflow": name, "slug": row["slug"], "title": as_text(row.get("title")),
                                 "owner": as_text(row.get("owner")) or None, "completed": row["completed"],
                                 "pr": as_text(row.get("pr")), "verdict": as_text(row.get("verdict"))})
    return {"root": root, "open": open_cards, "closed": closed_cards,
            "no_seat": [{"workflow": c["workflow"], "slug": c["slug"]} for c in closed_cards if c["owner"] is None],
            "failed": failed}


def read_tick(w, fail):
    try:
        with open(w.HEARTBEAT) as handle:
            beat = json.load(handle)
        return {"finished": beat["finished"], "result": beat["result"]}
    except FileNotFoundError:
        return {"finished": None, "result": None}
    except (OSError, ValueError, KeyError, TypeError) as error:
        fail(w.HEARTBEAT, "cannot read the heartbeat: %s" % error)
        return {"finished": None, "result": None}


def read_fleet(w, t=None):
    """The fleet as the tick judges it. Reads only: the watcher's log is collected, not written."""
    t = t or w.now()
    fleet_failed = []
    fleet_fail = lambda where, why: fleet_failed.append({"where": where, "why": why})
    projects = [read_project(w, project, t) for project in read_projects(w, fleet_fail)]
    tick = read_tick(w, fleet_fail)
    return {"projects": projects, "tick": tick, "failed": fleet_failed}


def render(fleet):
    lines = ["tick: finished %s, result %s" % (fleet["tick"]["finished"], fleet["tick"]["result"])]
    for item in fleet["failed"]:
        lines.append("FAILED %s: %s" % (item["where"], item["why"]))
    for project in fleet["projects"]:
        stopped = [c for c in project["open"] if c["stopped"]]
        lines.append("%s: %d open, %d stopped, %d closed, %d closed with no seat" % (
            project["root"], len(project["open"]), len(stopped), len(project["closed"]), len(project["no_seat"])))
        for c in project["open"]:
            lines.append("  %s/%s  %s  %s%s%s" % (
                c["workflow"], c["slug"], c["stage"], c["owner"] or "no seat",
                "  STOPPED %d min" % c["quiet_minutes"] if c["stopped"] else "",
                "  waiting" if c["waiting"] else ""))
        for c in project["no_seat"]:
            lines.append("  closed, no seat: %s/%s" % (c["workflow"], c["slug"]))
        for item in project["failed"]:
            lines.append("  FAILED %s: %s" % (item["where"], item["why"]))
    return "\n".join(lines)


def status(plugin_root, args):
    if args not in ([], ["--json"]):
        print("usage: de fleet status [--json]", file=sys.stderr)
        return 2
    os.environ.update(fixed_env(os.environ))
    fleet = read_fleet(load_watcher(plugin_root))
    print(json.dumps(fleet, ensure_ascii=False) if args else render(fleet))
    return 0


def command(plugin_root, args):
    """`de fleet status` reads the fleet; any other `de fleet ...` runs the watcher with the same arguments."""
    if args[:1] == ["status"]:
        return status(plugin_root, args[1:])
    program = Path(plugin_root) / "watcher" / "watcher"
    return subprocess.run([sys.executable, "-B", str(program), *args], env=fixed_env(os.environ)).returncode

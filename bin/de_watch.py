# see docs/adr/0010-fleet-tabs-show-what-de-fleet-prints.md
import glob
import importlib.machinery
import importlib.util
import json
import os
import re
import stat
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from de_fleet_discussion import discussion
from de_fleet_progress import progress
from de_fleet_reply import reply

FIXED_CONFIG = ".config/delegated-engineering/watcher"
FIXED_STATE = ".local/state/delegated-engineering/watcher"
CLOSED_FIELDS = "slug,title,owner,completed,pr,verdict"
SECTIONS = ("open", "closed", "schedules", "health", "council")
USAGE = "usage: de fleet status [--json] [--only <%s>] [--root <absolute repo path>]" % "|".join(SECTIONS)

# The formats this command reads, each named whole: a key outside its set is refused, never skipped.
PROJECT_KEYS = {"root", "notify", "notify_host", "workflows", "stopped_minutes", "unacted_minutes", "progress_workspace"}
HEARTBEAT_KEYS = {"started", "finished", "result", "program"}
GAP_KEYS = {"from", "to", "minutes", "sent_at", "retired_at", "send_failures"}
STEP_TEXT = {"id", "time", "workflow", "card", "event", "from", "to", "gate", "decision", "verdict", "choice", "ref", "detail"}
STEP_EVENTS = {"opened", "stage", "asked", "answered", "council-ruled", "closed", "removed", "pass-ran"}
CARD_TEXT = {"slug", "title", "askedBy", "status", "verdict", "choice", "appliedTo", "workflow", "updated", "started", "pr", "worktree", "owner", "completed", "committedStatus",
             "fileUpdated", "treeUpdated"}
CARD_FLAGS = {"removed", "hasWaiting", "archived"}
PR_RE = re.compile(r"(?:#|pr-merge:)?([0-9]+)")
STEP_AND_FILE_TIMES = {"time", "fileUpdated", "treeUpdated"}
# The form the plugin's cardEvent schema (paseo-plugin/shared/timeline.ts, z.iso.datetime({offset: true})) accepts:
# seconds required, optional fraction, then Z or a +/-HH:MM offset with hours 00-23 and minutes 00-59.
INSTANT_RE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\.[0-9]+)?"
                        r"(?:Z|[+-](?:[01][0-9]|2[0-3]):[0-5][0-9])")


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


def read_projects(w, fail, asked_root=False):
    """The registered projects, each checked the way the tick reads them and more strictly: an entry the tick would
    drop, or a field it would quietly replace, is a failure with its position. With one root asked for, no
    projects.json only means that root is not watched."""
    try:
        with open(w.PROJECTS) as handle:
            raw = json.load(handle)
    except FileNotFoundError:
        if not asked_root:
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
        if w.stopped_limit(entry) != entry.get("stopped_minutes", w.STOPPED_DEFAULT_MIN):
            fail(where, "project %s: `stopped_minutes` must be a positive number; the tick judges its cards at %d minutes"
                 % (entry["root"], w.STOPPED_DEFAULT_MIN))
        unknown = sorted(set(entry) - PROJECT_KEYS)
        if unknown:
            fail(where, "project %s: keys this command does not know: %s" % (entry["root"], ", ".join(unknown)[:160]))
        kept.append(entry)
    return kept


def front_matter(w, page):
    """The README's YAML front matter parsed with the watcher's own loader, or None when it is absent, unreadable or not a mapping."""
    import re
    try:
        with open(page) as handle:
            head = re.match(r"---\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)", handle.read(), re.S)
        data = w.yaml.load(head.group(1), Loader=w.yaml.BaseLoader) if head else None
    except (OSError, UnicodeDecodeError, w.yaml.YAMLError):
        return None
    return data if isinstance(data, dict) else None


def terminal_stages(w, folder):
    """Stage names the workflow page flags terminal; a card there is closed, whether or not it carries a completion time."""
    states = front_matter(w, os.path.join(folder, "README.md"))["stages"]["states"]
    return {s["name"] for s in states if str(s.get("terminal", "")).lower() == "true"}


def is_workflow_page(w, page):
    """A workflow definition is a README whose parsed front matter is a mapping with a `stages` key, the key the
    watcher and spacedock read; a plain README index under docs/ is not queried."""
    data = front_matter(w, page)
    return data is not None and "stages" in data


def workflow_folders(w, root, judged):
    pages = glob.glob(os.path.join(root, "docs", "*", "README.md"))
    found = sorted(os.path.dirname(page) for page in pages if is_workflow_page(w, page))
    return found + [d for d in judged if d not in found]


def card_rows(w, root, folder):
    """The card rows spacedock prints, unfiltered: the tick's card_listing drops a non-object row before it returns,
    and status must report it instead."""
    listing = w.tool_json([w.SPACEDOCK, "status", "--json", "--all-fields", "--workflow-dir", folder], root)
    if not isinstance(listing, dict) or not isinstance(listing.get("entities"), list):
        raise w.StepFailed("spacedock printed no list of cards")
    return listing["entities"]


def instant(w, value):
    """The time an ISO text with an offset names, or None."""
    if not isinstance(value, str) or not INSTANT_RE.fullmatch(value):
        return None
    try:
        return w.parse(value)
    except ValueError:
        return None


def card_problem(w, record, text_keys):
    """Why a card row of timeline.py is outside the keys its mode prints, or None."""
    if not isinstance(record, dict):
        return "not an object"
    for key, value in record.items():
        if key in text_keys:
            good = isinstance(value, str)
        elif key in CARD_FLAGS:
            good = value is True
        elif key == "options":
            good = isinstance(value, list) and all(
                isinstance(o, list) and len(o) == 2 and all(isinstance(part, str) for part in o) for o in value)
        elif key == "steps":
            good = isinstance(value, list) and all(
                isinstance(step, dict) and isinstance(step.get("event"), str) and step["event"] in STEP_EVENTS
                and all(k in STEP_TEXT and isinstance(v, str) or k == "returned" and v is True for k, v in step.items())
                and all(k in step for k in ("id", "time", "workflow", "card")) for step in value)
        else:
            return "key %r is not one timeline.py prints" % str(key)[:40]
        if not good:
            return "key %r has an unexpected value" % key
    times = [pair for step in record.get("steps", []) for pair in step.items()]
    for key, value in times + list(record.items()):
        if key in STEP_AND_FILE_TIMES and instant(w, value) is None:
            return "%r is not a time with an offset" % key
    missing = [key for key in ("slug", "options", "steps") if key not in record]
    return "no %s" % missing[0] if missing else None


def read_timeline(w, root, mode, text_keys, top_keys):
    """What `timeline.py <root> --cards|--council --json` prints, its top keys checked; StepFailed otherwise."""
    script = os.path.join(os.path.dirname(w.HERE), "paseo-plugin", "scripts", "timeline.py")
    rc, out, err = w.run_in(None, [sys.executable, "-I", script, root, mode, "--json"], timeout=80)
    if rc != 0:
        raise w.StepFailed("exit %s: %s" % (rc, (err.strip().splitlines() or [""])[-1][:160]))
    try:
        data = json.loads(out)
    except ValueError:
        raise w.StepFailed("printed no JSON")
    if not isinstance(data, dict) or set(data) != top_keys or not isinstance(data["cards"], list) \
            or not isinstance(data["adopted"], bool) or not isinstance(data["unreadable"], int):
        raise w.StepFailed("printed keys other than %s" % ", ".join(sorted(top_keys)))
    good, bad = [], []
    for record in data["cards"]:
        problem = card_problem(w, record, text_keys)
        if problem:
            slug = record.get("slug") if isinstance(record, dict) else None
            bad.append((record.get("workflow") if isinstance(record, dict) else None, slug if isinstance(slug, str) else "?", problem))
        else:
            good.append(record)
    return data, good, bad


def stage_since(record):
    """When the card entered its stage: its last `opened` or `stage` step, or the file's time when its stage is not committed yet."""
    committed = record.get("committedStatus")
    if committed is not None and record.get("status") and committed != record["status"] and record.get("fileUpdated"):
        return record["fileUpdated"]
    steps = [step["time"] for step in record["steps"] if step["event"] in ("opened", "stage")]
    return steps[-1] if steps else None


def read_agents(w, fail):
    """The agents as the tick lists them, and each one's name and last update, from one `paseo ls`; (None, {}) when
    it cannot be read."""
    try:
        raw = w.tool_json(["paseo", "ls", "-g", "--background", "--json"])
        tool_json = w.tool_json
        w.tool_json = lambda cmd, cwd=None: raw if cmd[:2] == ["paseo", "ls"] else tool_json(cmd, cwd)
        try:
            agents = w.listed_agents()
        finally:
            w.tool_json = tool_json
    except w.StepFailed as error:
        fail("paseo ls", str(error))
        return None, {}
    rows = raw if isinstance(raw, list) else raw["agents"]
    if not all(isinstance(row, dict) for row in rows):
        fail("paseo ls", "an agent row is not an object")
    text = lambda row, key: row[key] if isinstance(row.get(key), str) else None
    return agents, {row["id"]: {"name": text(row, "name"), "updated": text(row, "updatedAt") or ""}
                    for row in rows if isinstance(row, dict) and isinstance(row.get("id"), str)}


def agent_ref(shown, agent_id, agent):
    return {"id": agent_id, "name": shown.get(agent_id, {}).get("name"), "status": (agent or {}).get("status") or None}


def card_people(w, project, root, roots, slug, stage, worktree, owner, agents, shown):
    """The worker and the first officer of a judged card. The worker is the agent working in the card's worktree, or
    one inside the project labelled `task=<slug>` whose `stage` label, when it has one, is the card's stage; of
    several, the one in the worktree, then at this stage, then not closed, then the newest. The first officer is the
    agent the tick would wake beside the worktree's own (`wake_targets`)."""
    in_tree = lambda a: bool(worktree) and a["cwd"] == worktree
    related = [a for a in agents if in_tree(a) or a["labels"].get("task") == slug and w.in_project(a, root, roots)]
    current = [a for a in related if a["labels"].get("stage") in (None, "", stage)]
    rank = lambda a: (in_tree(a) * 4 + (a["labels"].get("stage") == stage) * 2 + (a["status"] != "closed"),
                      shown.get(a["id"], {}).get("updated", ""))
    worker = max(current, key=rank) if current else None
    targets = w.wake_targets(project["notify"], worktree, slug, agents, project.get("notify_host", "local"), owner, root, roots)
    officers = sorted(((i, a) for i, a in targets.items() if not (a and in_tree(a))),
                      key=lambda item: ((item[1] or {}).get("status") in ("closed", "error"), item[0]))
    return (agent_ref(shown, worker["id"], worker) if worker else None, agent_ref(shown, *officers[0]) if officers else None)


def read_pull_request(w, root, number):
    """({number, state, draft}, None, None), or (None, pr_missing, why) when gh cannot say."""
    rc, out, err = w.run_in(root, ["gh", "pr", "view", str(number), "--json", "number,state,isDraft"], timeout=20)
    if rc != 0:
        return None, "prReadFailed", "exit %s: %s" % (rc, (err.strip().splitlines() or [""])[0][:160])
    try:
        value = json.loads(out)
    except ValueError:
        return None, "prNoState", "printed no JSON"
    if not isinstance(value, dict) or set(value) != {"number", "state", "isDraft"} or value["number"] != number \
            or not isinstance(value["state"], str) or not isinstance(value["isDraft"], bool):
        return None, "prNoState", "printed keys other than number, state, isDraft for this pull request"
    return {"number": number, "state": value["state"].lower(), "draft": value["isDraft"]}, None, None


def read_project(w, project, t, want=lambda section: True, agents=None, names=None, roots=()):
    """One project. `project` without `notify` is a root the tick does not watch: its cards are read and none is judged."""
    root = os.path.realpath(project["root"])
    watched = "notify" in project
    failed, open_cards, closed_cards = [], [], []

    def fail(where, why, code=None):
        failed.append({"where": where, "why": why, **({"code": code} if code else {})})

    w.log = lambda line: fail("watcher", line)
    limit = w.stopped_limit(project) if watched else None
    judged = []
    if watched and (want("open") or want("closed")):
        try:
            judged = [os.path.normpath(d) for d in w.workflow_dirs(root, project)]
        except w.StepFailed as error:
            fail(root, str(error))
    folders = workflow_folders(w, root, judged)
    result = {"root": root, "stopped_minutes": limit, "workflows": [os.path.basename(f.rstrip("/")) for f in folders],
              "open": None, "closed": None, "no_seat": None, "council": None, "failed": failed}
    timeline = {}
    if want("open"):
        try:
            data, good, bad = read_timeline(w, root, "--cards", CARD_TEXT, {"adopted", "cards", "unreadable", "workflows", "unreadableCards"})
            for record in good:
                if "workflow" not in record:
                    bad.append((None, record["slug"], "no workflow"))
                elif not record.get("archived") and not record.get("removed"):
                    timeline[(record["workflow"], record["slug"])] = record
            for workflow, slug, problem in bad:
                fail("%s:%s" % (workflow or "?", slug), "timeline.py --cards: %s" % problem)
            for entry in data["unreadableCards"]:
                if not (isinstance(entry, dict) and set(entry) == {"workflow", "slug", "reason"}
                        and all(isinstance(v, str) for v in entry.values())):
                    raise w.StepFailed("printed an unreadable card with keys other than workflow, slug, reason")
                fail("%s:%s" % (entry["workflow"], entry["slug"]), "timeline.py --cards could not read the card", entry["reason"])
        except w.StepFailed as error:
            fail("timeline.py --cards", str(error))
    pulls = {}
    for folder in folders if want("open") or want("closed") else []:
        name = os.path.basename(folder.rstrip("/"))
        where = folder
        verdicts = {}
        if want("open") and os.path.normpath(folder) in judged:
            try:
                for slug, stage, rel, fields in w.working_cards(root, folder, t):
                    worktree = os.path.realpath(os.path.join(root, rel)) if rel else None
                    try:
                        verdicts[slug] = (w.judge_card(root, folder, slug, worktree, fields, limit, t), worktree)
                    except w.StepFailed as error:
                        fail("%s:%s" % (where, slug), str(error))
            except w.StepFailed as error:
                fail(where, str(error))
        listing = []
        if want("open"):
            try:
                listing = card_rows(w, root, folder)
            except w.StepFailed as error:
                fail(where, str(error))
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
            seat = owner
            if owner is not None and not w.OWNER_RE.fullmatch(owner):
                fail("%s:%s" % (where, slug), "owner %r is not a seat name" % owner[:64])
                seat = None
            decision = w.card_waiting_decision(root, folder, slug, t, base)
            state = decision.get("state") if decision else None
            if state in ("malformed", "unreadable"):
                fail("%s:%s" % (where, slug), "waiting field %s: %s" % (
                    state, (decision.get("problem") or {}).get("cause") or decision.get("reason")), "waiting")
            verdict, worktree = verdicts.get(slug, (None, None))
            record = timeline.get((name, slug))
            row = {
                "workflow": name, "slug": slug, "stage": stage, "owner": owner,
                "quiet_minutes": max(0, verdict[2]) if verdict and verdict[2] is not None else None,
                "stopped": (verdict[0] == "stopped") if verdict else None,
                "waiting": state == "waiting",
                "title": record.get("title") if record else None,
                "stage_since": stage_since(record) if record else None,
                "worker": None, "first_officer": None, "pr": None, "pr_missing": None,
                "waiting_problem": decision["problem"] if state == "malformed" else None,
                "waiting_unreadable": {"cause": decision["cause"], "detail": decision.get("reason")} if state == "unreadable" else None}
            if verdict and agents is not None:
                row["worker"], row["first_officer"] = card_people(w, project, root, roots, slug, stage, worktree, seat, agents, names)
            text = record.get("pr") if record else None
            if text is not None:
                number = PR_RE.fullmatch(text)
                if number:
                    pulls.setdefault(int(number[1]), []).append(row)
                else:
                    row["pr_missing"] = "prUnparsed"
                    fail("%s:%s" % (where, slug), "pr %r is not <n>, #<n> or pr-merge:<n>" % text[:64])
            open_cards.append(row)
        if not want("closed"):
            continue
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
    if pulls:
        with ThreadPoolExecutor(max_workers=8) as pool:
            for number, (pull, missing, why) in zip(pulls, pool.map(lambda n: read_pull_request(w, root, n), pulls)):
                if missing:
                    fail("gh pr view %d" % number, why)
                for row in pulls[number]:
                    row["pr"], row["pr_missing"] = pull, missing
    if want("open"):
        result["open"] = open_cards
    if want("closed"):
        result["closed"] = closed_cards
        result["no_seat"] = [{"workflow": c["workflow"], "slug": c["slug"]} for c in closed_cards if c["owner"] is None]
    if want("council"):
        result["council"] = {"adopted": False, "unreadable": 0, "cards": []}
        try:
            data, good, bad = read_timeline(w, root, "--council", CARD_TEXT, {"adopted", "cards", "unreadable"})
            for workflow, slug, problem in bad:
                fail("council:%s" % slug, "timeline.py --council: %s" % problem)
            result["council"] = {"adopted": data["adopted"], "unreadable": data["unreadable"], "cards": good}
        except w.StepFailed as error:
            fail("timeline.py --council", str(error))
    return result


def read_state_file(path):
    """The JSON in one file of the watcher's state folder; a link in its place is refused, not followed."""
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd) as handle:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError("not a regular file")
        return json.load(handle)


def read_tick(w, fail, t):
    """The tick's heartbeat and the gap it recorded. `state` is complete only for a finished time that is not in the future and a result."""
    tick = {"finished": None, "result": None, "state": "unreadable", "gap": None}
    try:
        beat = read_state_file(w.HEARTBEAT)
        if not isinstance(beat, dict) or set(beat) - HEARTBEAT_KEYS:
            raise ValueError("keys other than %s" % ", ".join(sorted(HEARTBEAT_KEYS)))
        if not isinstance(beat["finished"], str) or not isinstance(beat["result"], str):
            raise TypeError("`finished` and `result` must be text")
        tick.update(finished=beat["finished"], result=beat["result"])
        finished = instant(w, beat["finished"])
        if finished and finished <= t and beat["result"].strip():
            tick["state"] = "complete"
    except FileNotFoundError:
        tick["state"] = "missing"
    except (OSError, ValueError, KeyError, TypeError) as error:
        fail(w.HEARTBEAT, "cannot read the heartbeat: %s" % error)
    try:
        gap = read_state_file(w.GAP)
    except FileNotFoundError:
        return tick
    except (OSError, ValueError) as error:
        fail(w.GAP, "cannot read the gap: %s" % error)
        return tick
    if not isinstance(gap, dict) or set(gap) - GAP_KEYS:
        fail(w.GAP, "keys other than %s" % ", ".join(sorted(GAP_KEYS)))
        return tick
    start, end, minutes = instant(w, gap.get("from")), instant(w, gap.get("to")), gap.get("minutes")
    if not (start and end and isinstance(minutes, int) and not isinstance(minutes, bool)
            and start <= end <= t and int((end - start).total_seconds() // 60) == minutes):
        fail(w.GAP, "`minutes` is not the span from `from` to `to`, or the span is not in the past")
        return tick
    tick["gap"] = {"from": gap["from"], "to": gap["to"], "minutes": minutes}
    return tick


def local_zone():
    """The host's IANA time zone name, or None when it cannot be told."""
    import zoneinfo
    name = os.environ.get("TZ", "").lstrip(":")
    if not name:
        try:
            name = os.readlink("/etc/localtime").partition("zoneinfo/")[2]
        except OSError:
            return None
    try:
        zoneinfo.ZoneInfo(name)
    except Exception:
        return None
    return name


def text_or_none(record, key):
    value = record.get(key)
    if value is not None and not isinstance(value, str):
        raise ValueError(key)
    return value


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def schedule_run(w, value):
    """One run of a schedule in the keys Paseo writes, or None when it is outside them."""
    try:
        run = {key: text_or_none(value, key) for key in ("scheduledFor", "startedAt", "endedAt")}
        if value["status"] not in ("succeeded", "failed", "running"):
            return None
        if "id" in value:
            if not isinstance(value["id"], str):
                return None
            run["id"] = value["id"]
        date = run["scheduledFor"] if run["scheduledFor"] is not None else run["startedAt"]
        w.parse(date)
        return {**run, "status": value["status"]}
    except (AttributeError, KeyError, TypeError, ValueError):
        return None


def schedule_item(w, record):
    """A Paseo schedule file as the panel shows it; ValueError, KeyError or TypeError when it is outside the keys read."""
    if not isinstance(record, dict) or not isinstance(record["id"], str) or not record["id"] or not isinstance(record["prompt"], str):
        raise ValueError("id or prompt")
    target = record["target"]
    if target["type"] == "agent":
        if not isinstance(target["agentId"], str) or not target["agentId"]:
            raise ValueError("target")
        target = {"type": "agent", "agentId": target["agentId"]}
    elif target["type"] == "new-agent":
        config = target.get("config")
        if config is not None and (not isinstance(config, dict) or not isinstance(config.get("provider", ""), str)):
            raise ValueError("target")
        target = {"type": "new-agent", **({"config": {k: config[k] for k in ("provider",) if k in config}} if config is not None else {})}
    else:
        raise ValueError("target")
    source = record["cadence"]
    cadence = {"type": source["type"]}
    if not isinstance(source["type"], str) or not source["type"]:
        raise ValueError("cadence")
    for key in ("expression", "timezone"):
        if key in source:
            if not isinstance(source[key], str):
                raise ValueError("cadence")
            cadence[key] = source[key]
    if "everyMs" in source:
        if not number(source["everyMs"]) or source["everyMs"] <= 0:
            raise ValueError("cadence")
        cadence["everyMs"] = source["everyMs"]
    if not (cadence.get("expression", "").strip() if cadence["type"] == "cron" else cadence.get("everyMs")):
        raise ValueError("cadence")
    if record["status"] not in ("active", "paused", "completed") or not isinstance(record["runs"], list):
        raise ValueError("status or runs")
    item = {"id": record["id"], "prompt": record["prompt"], "target": target, "cadence": cadence, "status": record["status"]}
    for key in ("name", "nextRunAt", "lastRunAt"):
        if key in record:
            item[key] = text_or_none(record, key)
    if record.get("maxRuns") is not None:
        if not isinstance(record["maxRuns"], int) or isinstance(record["maxRuns"], bool) or record["maxRuns"] <= 0:
            raise ValueError("maxRuns")
    if "maxRuns" in record:
        item["maxRuns"] = record["maxRuns"]
    runs = [schedule_run(w, value) for value in record["runs"]]
    return {**item, "runs": [run for run in runs if run], "incompleteRuns": any(run is None for run in runs)}


def read_schedules(w):
    """Paseo's schedule files under $PASEO_HOME or ~/.paseo. A file outside the keys read sets `incomplete`."""
    configured = bool(os.environ.get("PASEO_HOME", "").strip())
    zone = local_zone()
    result = {"state": "complete", "source": "configured" if configured else "default", "zone": zone or "", "incomplete": False, "items": []}
    home = os.environ["PASEO_HOME"].strip() if configured else w.PASEO_HOME
    if not zone or not os.path.isabs(home):
        return {**result, "state": "unreadable"}
    folder = os.path.join(home, "schedules")
    try:
        names = sorted(os.listdir(folder))
    except FileNotFoundError:
        return {**result, "state": "missing"}
    except OSError:
        return {**result, "state": "unreadable"}
    for name in names:
        path = os.path.join(folder, name)
        if not name.endswith(".json"):
            continue
        try:
            if not stat.S_ISREG(os.lstat(path).st_mode):
                continue
            fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd) as handle:
                if not stat.S_ISREG(os.fstat(fd).st_mode):
                    raise ValueError("not a regular file")
                result["items"].append(schedule_item(w, json.load(handle)))
        except FileNotFoundError:
            continue
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            result["incomplete"] = True
    if result["incomplete"] and not result["items"]:
        result["state"] = "unreadable"
    return result


def read_fleet(w, t=None, only=None, root=None):
    """The fleet as the tick judges it. Reads only: the watcher's log is collected, not written. `only` names the one
    section to read, every other section being None; `root` names the one project to read, watched or not."""
    t = t or w.now()
    want = lambda section: only in (None, section)
    fleet_failed = []
    fleet_fail = lambda where, why: fleet_failed.append({"where": where, "why": why})
    entries = read_projects(w, fleet_fail, root is not None)
    roots = [os.path.realpath(p["root"]) for p in entries]
    if root is not None:
        real = os.path.realpath(root)
        entries = [p for p in entries if os.path.realpath(p["root"]) == real] or [{"root": real}]
    agents, names = (None, {})
    if want("open") and any("notify" in p for p in entries):
        agents, names = read_agents(w, fleet_fail)
    projects = [read_project(w, project, t, want, agents, names, roots) for project in entries]
    return {"projects": projects, "tick": read_tick(w, fleet_fail, t) if want("health") else None,
            "schedules": read_schedules(w) if want("schedules") else None, "failed": fleet_failed}


def render(fleet):
    lines = []
    if fleet["tick"]:
        lines.append("tick: finished %s, result %s" % (fleet["tick"]["finished"], fleet["tick"]["result"]))
    if fleet["schedules"]:
        lines.append("schedules: %s, %d read" % (fleet["schedules"]["state"], len(fleet["schedules"]["items"])))
    for item in fleet["failed"]:
        lines.append("FAILED %s: %s" % (item["where"], item["why"]))
    for project in fleet["projects"]:
        count = lambda rows: "-" if rows is None else "%d" % len(rows)
        stopped = None if project["open"] is None else [c for c in project["open"] if c["stopped"]]
        lines.append("%s: %s open, %s stopped, %s closed, %s closed with no seat" % (
            project["root"], count(project["open"]), count(stopped), count(project["closed"]), count(project["no_seat"])))
        for c in project["open"] or []:
            lines.append("  %s/%s  %s  %s%s%s" % (
                c["workflow"], c["slug"], c["stage"], c["owner"] or "no seat",
                "  STOPPED %d min" % c["quiet_minutes"] if c["stopped"] else "  not judged" if c["stopped"] is None else "",
                "  waiting" if c["waiting"] else ""))
        for c in project["no_seat"] or []:
            lines.append("  closed, no seat: %s/%s" % (c["workflow"], c["slug"]))
        if project["council"]:
            lines.append("  council: %d cards" % len(project["council"]["cards"]))
        for item in project["failed"]:
            lines.append("  FAILED %s: %s" % (item["where"], item["why"]))
    return "\n".join(lines)


def status(plugin_root, args):
    as_json, only, root = False, None, None
    rest = list(args)
    while rest:
        flag = rest.pop(0)
        if flag == "--json" and not as_json:
            as_json = True
        elif flag == "--only" and only is None and rest and rest[0] in SECTIONS:
            only = rest.pop(0)
        elif flag == "--root" and root is None and rest and os.path.isabs(rest[0]) and os.path.isdir(rest[0]):
            root = rest.pop(0)
        else:
            print(USAGE, file=sys.stderr)
            return 2
    os.environ.update(fixed_env(os.environ))
    fleet = read_fleet(load_watcher(plugin_root), only=only, root=root)
    print(json.dumps(fleet, ensure_ascii=False) if as_json else render(fleet))
    return 0


def command(plugin_root, args):
    """`de fleet status` reads the fleet, `de fleet progress` one project's work and `de fleet discussion` what he asked
    its agents. `de fleet reply` records an answer for Bridge. Any other `de fleet ...` runs the watcher with the same arguments."""
    if args[:1] == ["status"]:
        return status(plugin_root, args[1:])
    if args[:1] == ["progress"]:
        os.environ.update(fixed_env(os.environ))
        return progress(load_watcher(plugin_root), plugin_root, args[1:])
    if args[:1] == ["reply"]:
        return reply(load_watcher(plugin_root), args[1:])
    if args[:1] == ["discussion"]:
        os.environ.update(fixed_env(os.environ))
        return discussion(load_watcher(plugin_root), args[1:])
    program = Path(plugin_root) / "watcher" / "watcher"
    return subprocess.run([sys.executable, "-B", str(program), *args], env=fixed_env(os.environ)).returncode

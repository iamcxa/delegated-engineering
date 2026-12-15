"""`de flow runs`: every open card of a project, which step it sits in and why it is stuck.

The cards, their verdicts, people and pull requests are de fleet status's own open section; this adds what that
section does not print: whether a gate waits on the Captain, and whether a stopped-work notice was sent or acted on.
It reads only."""
import json
import os
import sys

from de_watch import card_people, fixed_env, front_matter, instant, load_watcher, read_agents, read_project, read_projects

USAGE = "usage: de flow runs [<workflow>] [--json] [--root <absolute repo path>]"
# spacedock's word for a gate that is prepared and waits for the Captain's decision; its other words do not.
AWAITING = "awaiting-captain"


def page_stages(w, folder):
    """(every stage the page names, those flagged initial); both empty for a page that cannot be read."""
    data = front_matter(w, os.path.join(folder, "README.md")) or {}
    stages = data.get("stages")
    states = stages.get("states") if isinstance(stages, dict) else None
    states = [s for s in states if isinstance(s, dict)] if isinstance(states, list) else []
    return ({s.get("name") for s in states},
            {s.get("name") for s in states if str(s.get("initial", "")).lower() == "true"})


def read_notices(w, fail):
    try:
        with w.service_journal() as stream:
            return list(w.journal_read(stream).values())
    except FileNotFoundError:
        return []
    except (OSError, ValueError) as error:
        fail(w.SERVICE_JOURNAL, "cannot read the notice journal: %s" % error)
        return []


def notice_reason(w, notices, project, root, folder, row, t):
    """The one notice fault of a stopped card: sent and not acted on past the watcher's limit, or not sent at all."""
    mine = {}
    for event in notices:
        if (event.get("kind") == w.STOPPED_KIND and event.get("slug") == row["slug"] and event.get("stage") == row["stage"]
                and event.get("root") == root and os.path.normpath(str(event.get("workflow"))) == folder):
            mine[event["id"]] = {**event, "workflow": folder}
    if not mine:
        return None
    if w.unacted_since(mine, root, folder, row["slug"], row["stage"], t, project.get("unacted_minutes")):
        sent = max((e["notified_at"] for e in mine.values()
                    if e.get("notified_at") and not e.get("acted_at") and not e.get("closed_at")), key=w.parse)
        return {"code": "notice-unacted", "minutes": max(0, int(w.minutes_since(sent, t)))}
    queued = lambda e: w.parse(e.get("queued_at") or e.get("time"))
    newest = max(mine.values(), key=queued)
    if newest.get("notified_at") or newest.get("acknowledged_at") or newest.get("closed_at"):
        return None
    # The backoff queues the same activity's notice again and again; the wait counts from the first one.
    first = min(queued(e) for e in mine.values() if e.get("activity") == newest.get("activity")
                and not (e.get("notified_at") or e.get("acknowledged_at") or e.get("closed_at")))
    return {"code": "notice-unsent", "minutes": max(0, int((t - first).total_seconds() // 60))}


def project_root(w, entries, asked):
    """A registered root as it is; otherwise the repository's main checkout, which holds the cards' state."""
    real = os.path.realpath(asked)
    if any(os.path.realpath(entry["root"]) == real for entry in entries):
        return real
    return os.path.realpath(w.main_checkout(real))


def read_runs(w, root, t=None):
    t = t or w.now()
    failed = []
    fail = lambda where, why: failed.append("%s: %s" % (where, why))
    entries = read_projects(w, fail, True)
    root = project_root(w, entries, root)
    registered = [os.path.realpath(p["root"]) for p in entries]
    project = next((p for p in entries if os.path.realpath(p["root"]) == root), {"root": root})
    agents, names = read_agents(w, fail)
    seen = []
    read = read_project(w, project, t, lambda section: section == "open", agents, names, registered,
                        note=lambda folder, card, row: seen.append((os.path.normpath(folder), card, row)))
    failed.extend("%s: %s" % (item["where"], item["why"]) for item in read["failed"])
    notices = read_notices(w, fail)
    pages = {}
    runs = []
    for folder, card, row in seen:
        stages, initial = pages.setdefault(folder, page_stages(w, folder))
        worker, officer = row["worker"], row["first_officer"]
        tree = card.get("worktree") if isinstance(card.get("worktree"), str) else ""
        # The tick names people only for the cards it judges; the others are asked for here the same way.
        if row["stopped"] is None and agents is not None and "notify" in project:
            owner = row["owner"] if row["owner"] and w.OWNER_RE.fullmatch(row["owner"]) else None
            worker, officer = card_people(w, project, root, registered, row["slug"], row["stage"],
                                          os.path.realpath(os.path.join(root, tree)) if tree else None, owner, agents, names)
        awaiting = card.get("gate-readiness") == AWAITING
        reasons = []
        if awaiting:
            reasons.append({"code": "gate"})
        if row["stopped"]:
            reasons.append({"code": "quiet", "minutes": row["quiet_minutes"]})
            notice = notice_reason(w, notices, project, root, folder, row, t)
            if notice:
                reasons.append(notice)
        since = instant(w, row["stage_since"])
        runs.append({
            "workflow": row["workflow"], "slug": row["slug"], "title": row["title"] or row["slug"], "stage": row["stage"],
            "started": bool(card.get("started") or tree or awaiting or worker
                            or row["stage"] in stages and row["stage"] not in initial),
            "stage_since": row["stage_since"],
            "stage_minutes": max(0, int((t - since).total_seconds() // 60)) if since else None,
            "judged": row["stopped"] is not None, "waiting": row["waiting"],
            "worker": worker, "first_officer": officer, "pr": row["pr"], "pr_missing": row["pr_missing"],
            "stuck": bool(reasons), "reasons": reasons})
    runs.sort(key=lambda r: (not r["stuck"], not r["started"], -(r["stage_minutes"] or 0), r["workflow"], r["slug"]))
    return {"root": root, "watched": "notify" in project, "stopped_minutes": read["stopped_minutes"],
            "workflows": read["workflows"], "runs": runs, "failed": failed}


def span(minutes):
    if minutes is None:
        return "unknown"
    days, rest = divmod(minutes, 24 * 60)
    hours, mins = divmod(rest, 60)
    return "%dd%02dh" % (days, hours) if days else "%dh%02dm" % (hours, mins) if hours else "%dm" % mins


def why(reason, limit):
    if reason["code"] == "gate":
        return "a gate waits on the Captain"
    if reason["code"] == "quiet":
        return "quiet %s (limit %sm)" % (span(reason["minutes"]), "%g" % limit if limit else "?")
    if reason["code"] == "notice-unsent":
        return "notice not delivered for %s" % span(reason["minutes"])
    return "notice delivered %s ago, not acted on" % span(reason["minutes"])


def render(result):
    runs = result["runs"]
    lines = ["%s: %d open, %d stuck%s" % (
        result["root"], len(runs), sum(r["stuck"] for r in runs),
        "" if result["watched"] else " (the watcher does not watch this project: quiet cards are not judged)")]
    person = lambda agent: "-" if not agent else "%s [%s]" % (agent["name"] or agent["id"][:8], agent["status"] or "?")
    for r in runs:
        pr = r["pr"]
        lines.append("%s %s/%s  %s  in step %s  worker %s  first officer %s  %s%s" % (
            "STUCK" if r["stuck"] else "     " if r["started"] else "idle ",
            r["workflow"], r["slug"], r["stage"] or "(no stage)", span(r["stage_minutes"]),
            person(r["worker"]), person(r["first_officer"]),
            "PR #%d %s" % (pr["number"], "draft" if pr["draft"] else pr["state"] or "?") if pr else "no PR",
            "  | " + "; ".join(why(x, result["stopped_minutes"]) for x in r["reasons"]) if r["reasons"] else
            "  | waiting" if r["waiting"] else ""))
    lines.extend("FAILED %s" % item for item in result["failed"])
    return "\n".join(lines)


def flow_runs(plugin_root, args):
    as_json, root, workflow = False, None, None
    rest = list(args)
    while rest:
        word = rest.pop(0)
        if word == "--json" and not as_json:
            as_json = True
        elif word == "--root" and root is None and rest and os.path.isabs(rest[0]) and os.path.isdir(rest[0]):
            root = rest.pop(0)
        elif not word.startswith("-") and workflow is None:
            workflow = word
        else:
            print(USAGE, file=sys.stderr)
            return 2
    os.environ.update(fixed_env(os.environ))
    result = read_runs(load_watcher(plugin_root), root or os.getcwd())
    if workflow is not None:
        if workflow not in result["workflows"]:
            print("de flow runs: no workflow %s in %s" % (workflow, result["root"]), file=sys.stderr)
            return 2
        result["runs"] = [r for r in result["runs"] if r["workflow"] == workflow]
    print(json.dumps(result, ensure_ascii=False) if as_json else render(result))
    return 0

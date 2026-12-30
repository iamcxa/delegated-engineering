"""The owner changes a piece. The same lock covers reading the count, deciding and writing."""
import json
import os
import re
import subprocess
import sys
from datetime import date, datetime

from de_fleet_boards import read_agents
from de_piece_progress import Progress
from de_piece_record import Record, append, location, locked, snapshot

HELP = """Usage: de piece VERB ... [--json]
Run in your Paseo session with PASEO_AGENT_ID set to your own full agent ID.
  list [--all]                     your pieces, or everyone's (JSON always includes everyone)
  add "Paint shed" [--link BOARD[#TICKET]]   join the end of next, get a lasting P id
  start P3                         begin a queued piece (two per owner across all projects)
  start P3 --swap P1               return P1 to the head of next and begin P3
  start P3 --allow Qn              a third only with the person's recorded approval for P3
  wait P3 BOARD#Qn                 stop all work on P3 for an open question
  wait P3 P7                       wait for another owner's unfinished piece
  wait P3 YYYY-MM-DD               wait for a future local day
  pause P3 YYYY-MM-DD Qn           pause until that day with the person's recorded approval
  first P3 Qn                      put first with approval, returning the last of two to next
  request P3                       record the person's hand-over request once (Watch only)
  hand P3 AGENT                    transfer to an open agent (use all instead of P3 for the seat)
  done P3                          finish the piece
Use a P id from list. Replace Qn with the Progress question number. If repeated, use BOARD#Qn
from de fleet progress --json. Check that the answer actually approves this action.
Use the board or board#ticket shown by list --all to link existing work. Linking running work
keeps it running. Other new pieces never start automatically. A cleared wait or pause goes to
the head of next. Workers and background jobs count under the owner and never free a place.
Do not work on a piece until it runs. Exit 0 success, 1 refusal or usage, 2 incomplete read/write."""


class Paseo:
    @staticmethod
    def tool_json(command):
        data = subprocess.run(command, capture_output=True, check=True, timeout=15)
        return json.loads(data.stdout)


def people(errors):
    try:
        return read_agents(Paseo, ["--background"], errors)
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError) as error:
        errors.append(f"Cannot check owners. Check paseo ls -g --background --json and retry. {error}")
        return {}


def future(day, now):
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day) or day <= now.date().isoformat():
        raise ValueError("Give a future day as YYYY-MM-DD. A worker or job still counts.")
    return date.fromisoformat(day).isoformat()


def require(allowed, explanation):
    if not allowed:
        raise ValueError(explanation)


def room(running, key):
    names = ", ".join(f"{r['id']} ({r['title']})" for r in running)
    normal = next((r["id"] for r in running if not r["legacy"]), "RUNNING_ID")
    message = (f"Already running: {names}. Leave {key} queued, hand it over with de piece hand {key} AGENT, "
               f"or swap with de piece start {key} --swap {normal} when two run.")
    if len(running) > 2:
        message += " No new start while over the limit. Get below two before starting another."
    if any(r["legacy"] for r in running):
        message += ' Close old work in Progress or bring it in with de piece add "Title" --link BOARD[#TICKET] from de piece list --all.'
    return message


class Decision:
    def __init__(self, record, progress, agents, now, owner, person):
        self.record, self.progress, self.agents, self.now = record, progress, agents, now
        self.owner, self.person = owner, person
        self.rows = record.project(progress, now)
        self.mine = [r for r in self.rows if r["owner"] == owner]
        self.running = [r for r in self.mine if r["place"] == "doing"]

    def check_owner(self):
        if self.owner in self.record.owners:
            return
        parent = self.agents[self.owner]["labels"].get("paseo.parent-agent-id")
        seen = {self.owner}
        while parent:
            held = [r for r in self.rows if r["owner"] == parent and r["place"] != "done"]
            if held:
                row = held[0]
                raise ValueError(f"Work under {parent} on {row['id']} ({row['title']}). Ask that owner to run de piece hand "
                                 f"{row['id']} {self.owner} for independent ownership. Link old work first if needed.")
            require(parent not in seen and parent in self.agents, "Cannot trace the owner. Check parent labels in Paseo.")
            seen.add(parent)
            parent = self.agents[parent]["labels"].get("paseo.parent-agent-id")
        require(len(seen) == 1, "Ask your parent to add a piece and run de piece hand ID " + self.owner + " first.")

    def owned(self, key):
        row = self.record.rows.get(key)
        require(row, "Use a registered P id from de piece list. Bring old work in with add --link first.")
        require(row["owner"] == self.owner, f"Only {row['owner']} can change {key}. Ask that owner to run de piece hand {key} {self.owner}.")
        require(row["place"] != "done", f"{key} is done. Use de piece list to choose an unfinished piece.")
        return row

    def add(self, title, link=None):
        require(title.strip() and not title.startswith("--"), 'Give a title, for example de piece add "Paint shed".')
        target, active = self.progress.link(link, self.record.rows.values(), self.owner, len(self.running)) if link else (None, False)
        return dict(id=f"P{len(self.record.rows) + 1}", owner=self.owner, title=title, place="doing" if active else "next", link=target)

    def approval(self, number):
        require(number, "Give the number of the question the person answered for this act.")
        return self.progress.question(number, True)

    def begin(self, key, first=False, swap=None, allow=None):
        row = self.owned(key)
        require(row["place"] == "next", f"{key} must be next. Check de piece list for its place and any wait.")
        run = self.running
        if first and len(run) == 2:
            swap = run[-1]["id"]
        if len(run) > 2 or len(run) == 2 and not (allow or swap):
            raise ValueError(room(run, key))
        change = {}
        if swap:
            require(any(r["id"] == swap and not r["legacy"] for r in run), room(run, key) if run else "Choose your own running P id for --swap.")
            change["swap"] = swap
        if first and not self.person:
            answer = self.approval(allow)
            change.update(agreed=answer["question"], asked=answer["asked"])
        elif allow:
            require(len(run) == 2 and not any(r["allowed"] for r in run), "Use --allow only for a third piece without another active exception.")
            answer = self.approval(allow)
            require((answer["question"], answer["asked"]) not in self.record.used,
                    "This approval has already been used. A new third start needs a new answered question.")
            change.update(allowed=answer["question"], asked=answer["asked"])
        return change

    def wait(self, key, target):
        require(self.owned(key)["place"] == "doing", "Only a running piece can wait. Check de piece list.")
        if re.fullmatch(r"P[0-9]+", target):
            other = self.record.rows.get(target)
            require(other and other["owner"] != self.owner and other["place"] != "done",
                    "Use an unfinished P id of another owner from de piece list --all. Your own worker or job still counts.")
            return dict(piece=target)
        if re.match(r"^[0-9]+-", target):
            return dict(day=future(target, self.now))
        return self.progress.question(target, False)

    def hand(self, key, to):
        require(to != self.owner and to in self.agents and not self.agents[to].get("archivedAt"), "Choose a different open agent ID from paseo ls -g --background --json.")
        rows = [r for r in self.mine if r["place"] != "done" and not r["legacy"]] if key == "all" else [self.owned(key)]
        require(rows, "No open pieces to transfer. Check de piece list.")
        ids = [r["id"] for r in rows]
        incoming = [r for r in rows if r["place"] == "doing"]
        if incoming:
            total = incoming + [r for r in self.rows if r["owner"] == to and r["place"] == "doing"]
            require(len(total) <= 2, f"{to} would exceed two. Transfer fewer running pieces or choose another owner.")
        for row in self.record.rows.values():
            target = (row["wait"] or {}).get("piece")
            if target:
                require(not (row["id"] in ids and self.record.rows[target]["owner"] == to or
                             target in ids and row["owner"] == to), "This would leave an owner waiting on itself. Finish the dependency first.")
        return dict(ids=ids, to=to)

    def decide(self, args):
        verb, *rest = args
        require(self.owner in self.agents and not self.agents[self.owner].get("archivedAt"), "Check your full PASEO_AGENT_ID in paseo ls -g --background --json.")
        if self.person:
            require(verb in ("first", "request") and len(rest) == 1, "Watch can only put first or request hand-over for one queued piece.")
        if verb in ("add", "start", "first"):
            self.check_owner()
        if verb == "add" and len(rest) == 1:
            return self.add(rest[0])
        if len(rest) == 3 and rest[2]:
            return self.with_option(verb, *rest)
        if len(rest) == 2 and rest[1]:
            return self.with_target(verb, *rest)
        if len(rest) == 1:
            return self.single(verb, rest[0])
        raise ValueError(HELP)

    def with_option(self, verb, key, option, value):
        if (verb, option) == ("add", "--link"):
            return self.add(key, value)
        if (verb, option) == ("start", "--swap"):
            return self.begin(key, swap=value)
        if (verb, option) == ("start", "--allow"):
            return self.begin(key, allow=value)
        if verb == "pause":
            require(self.owned(key)["place"] in ("doing", "next"), "Pause a running or queued piece from de piece list.")
            answer = self.approval(value)
            return dict(until=future(option, self.now), agreed=answer["question"], asked=answer["asked"])
        raise ValueError(HELP)

    def with_target(self, verb, key, target):
        if verb == "hand":
            return self.hand(key, target)
        if verb == "wait":
            return dict(wait=self.wait(key, target))
        if verb == "first":
            return self.begin(key, first=True, allow=target)
        raise ValueError(HELP)

    def single(self, verb, key):
        if verb in ("start", "first"):
            return self.begin(key, first=verb == "first")
        if verb == "request":
            row = self.owned(key)
            require(self.person and row["place"] == "next" and not row["requested"],
                    "Only Watch can request hand-over once on a queued piece. Use de piece hand ID AGENT to transfer.")
            return {"owner": self.owner}
        if verb == "done":
            self.owned(key)
            return {}
        raise ValueError(HELP)


def write(stream, decision, args):
    owner = decision.owner
    key = args[1] if len(args) > 1 else ""
    act = dict(kind=args[0], id=key, by="person" if decision.person else owner, at=decision.now.isoformat(), v=1)
    if decision.person:
        act.update(owner=owner)
    try:
        act.update(decision.decide(args))
    except ValueError:
        if args[0] in ("start", "first") and key in decision.record.rows:
            append(stream, {**act, "kind": "refused"})
        raise
    decision.record.apply(act)
    append(stream, act)
    return act


def describe(row):
    target = row["wait"] or {}
    parts = [target.get(k) for k in ("question", "piece", "day")]
    parts += [row["until"], row["agreed"], row["allowed"], "hand-over requested" if row["requested"] else None]
    detail = " ".join(item for item in parts if item)
    return f"{row['id']}  {row['place']} {row['order']}  {row['owner'] or 'unassigned'}  {row['title']}  {detail}".strip()


def listing(agents, errors, owner, show_all, as_json):
    view, _ = snapshot(agents, datetime.now().astimezone())
    view["failed"].extend(errors)
    if as_json:
        print(json.dumps(view))
    else:
        for error in view["failed"]:
            print("Incomplete: " + error, file=sys.stderr)
        rows = [describe(r) for r in view["pieces"] if show_all or r["owner"] == owner]
        if rows or not view["failed"]:
            print("\n".join(rows) or 'No pieces. Use de piece add "Title".')
    return 2 if view["failed"] else 0


def execute(args, owner, person, as_json):
    record = Record()
    agents = people(record.errors)
    if args in (["list"], ["list", "--all"]):
        return listing(agents, record.errors, owner, len(args) > 1, as_json)
    with locked(True) as stream:
        record.read(stream)
        progress = Progress(agents, record.owners)
        now = datetime.now().astimezone()
        if record.errors or progress.errors:
            raise OSError((record.errors + progress.errors)[0])
        decision = Decision(record, progress, agents, now, owner, person)
        act = write(stream, decision, args)
        result = record.view(progress, now)
        ids = act.get("ids", [act["id"]])
        print(json.dumps(result) if as_json else "\n".join(describe(record.rows[k]) for k in ids))
        return 0


def command(plugin_root, args):
    if "--help" in args or "-h" in args:
        print(HELP)
        return 0
    as_json = "--json" in args
    if as_json:
        args.remove("--json")
    owner = os.environ.get("PASEO_AGENT_ID", "").strip()
    person = os.environ.get("DE_WATCH_ACT") == "person"
    try:
        require(owner and owner != "person", "Run in Paseo with PASEO_AGENT_ID set to your own full agent ID.")
        require(args, HELP)
        return execute(args, owner, person, as_json)
    except ValueError as error:
        code, why = 1, str(error)
    except OSError as error:
        code, why = 2, f"Incomplete: {error}"
        if args[0] != "list":
            why += f" Treat the piece change as NOT registered. Check de piece list before retrying. If sandboxed, ask the host to approve this exact command once to write {location()}."
    if args and args[0] in ("start", "first"):
        why += " Do not work on it until it runs."
    why += " See de piece --help."
    print(json.dumps({"error": why}) if as_json else why, file=sys.stdout if as_json else sys.stderr)
    return code

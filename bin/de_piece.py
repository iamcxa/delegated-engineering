"""The owner changes a piece. The same lock covers reading the count, deciding and writing."""
import json
import os
import re
import subprocess
import sys
from datetime import date, datetime

from de_fleet_boards import read_agents
from de_piece_progress import Progress, counts, related
from de_piece_record import RECOVERY, Record, append, location, locked, snapshot

HELP = """Usage: de piece VERB ... [--json]
Run in your Paseo session with PASEO_AGENT_ID set to your own full agent ID.
  list [--all]                     your pieces, or everyone's (JSON always includes everyone)
  add "Paint shed" [--link BOARD[#TICKET]]   join the end of next, get a lasting P id
  link P3 BOARD[#TICKET]           attach a current run to your existing unfinished piece
  start P3                         begin a queued piece (two per owner across all projects)
  start P3 --swap P1               return P1 to the head of next and begin P3
  start P3 --allow Qn              cite an answered question for a third start
  wait P3 BOARD#Qn                 stop all work on P3 for an open question
  wait P3 P7                       wait for another owner's unfinished piece
  wait P3 YYYY-MM-DD               wait for a future local day
  pause P3 YYYY-MM-DD Qn           cite an answer to pause until that day
  first P3 Qn                      cite an answer to put first, displacing the last of two
  request P3                       record the person's hand-over request once (Watch only)
  hand P3 AGENT                    transfer to an open agent (use all instead of P3 for the seat)
  take P3                          recover a closed owner's piece after a Watch request
  done P3                          finish the piece
Use a P id from list. POSITION counts from one in that owner's place. If another agent
started you, receive a piece by hand-over before adding work of your own.
Old runs count until quiet for 24 hours. Registered pieces count while running at any age.
Progress lines that cannot be read are skipped with warnings. A whole unreadable board
blocks starts and increases in load. Link using the board or board#ticket in list --all.
Linking or handing over active work keeps it running.
For a closed owner, ask the person to request a transfer
in Watch. Only an open ancestor or descendant of that owner may then take the piece.
Replace Qn with the number. If repeated, use BOARD#Qn from boards.questions[].key in
de fleet progress --json. For --allow, first and pause, ask a separate question each time.
The owner, its ancestor or its descendant must name the P id as a whole word in the title,
question or options when answered. A No is not detected. The agent must read the answer and proceed only
on consent. The number stays visible. Example: May I start P3 as a third piece?
New pieces never start automatically. A cleared wait or pause goes to
the head of next. Workers and background jobs count under the owner and never free a place.
Do not work on a piece until it runs. Exit 0 success, 1 refusal or usage, 2 incomplete read/write."""


class Paseo:
    @staticmethod
    def tool_json(command):
        data = subprocess.run(command, capture_output=True, check=True, timeout=15)
        return json.loads(data.stdout)


def failure_reason(error):
    text = error.stderr or error.stdout or ""
    if isinstance(text, bytes):
        text = text.decode(errors="replace")
    fallback = f"exit {error.returncode}"
    try:
        value = json.loads(text)
    except ValueError:
        value = text
    while isinstance(value, dict):
        value = value.get("message") or value.get("error") or value.get("reason") or value.get("code")
    if not isinstance(value, str) or value.lstrip().startswith(("{", "[")):
        return fallback
    return re.split(r"[.!?](?:\s+|$)", " ".join(value.split()), maxsplit=1)[0] or fallback


def people(errors):
    try:
        agents = read_agents(Paseo, ["--background", "-a"], errors)
        if errors:
            errors[:] = ["Some agents were unreadable. Check paseo ls -g --background -a --json before retrying."]
        return agents
    except subprocess.CalledProcessError as error:
        reason = failure_reason(error)
    except subprocess.TimeoutExpired:
        reason = "Paseo did not respond in 15 seconds"
    except OSError as error:
        reason = str(error)
    except (ValueError, TypeError, KeyError):
        reason = "expected JSON with agent IDs"
    errors.append(f"Cannot check owners. {reason}. Check paseo ls -g --background -a --json and retry.")
    return {}


def future(day, now):
    try:
        if re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day) and date.fromisoformat(day) > now.date():
            return day
    except ValueError:
        pass
    raise ValueError("Give a valid future day as YYYY-MM-DD. A worker or job still counts.")


def require(allowed, explanation):
    if not allowed:
        raise ValueError(explanation)


def room(running, key):
    names = ", ".join(f"{r['id']} ({r['title']})" for r in running)
    normal = next((r["id"] for r in running if not r["legacy"]), None)
    message = (f"Already running: {names}. Leave {key} queued, hand it over with de piece hand {key} AGENT, "
               "or swap a registered piece when two run.")
    if normal and len(running) <= 2:
        message += f" To swap, run de piece start {key} --swap {normal}."
    if len(running) > 2:
        message += " No new start while over the limit. Get below two before starting another."
    if any(r["legacy"] for r in running):
        message += (" If a listed run belongs to an existing piece, use de piece link ID BOARD[#TICKET] "
                    "with its P id and the run from de piece list --all. Close finished runs in Progress.")
        if not normal:
            message += ' For separate old work use de piece add "Title" --link BOARD[#TICKET].'
    return message


class Decision:
    def __init__(self, record, progress, agents, now, owner, person):
        self.record, self.progress, self.agents, self.now = record, progress, agents, now
        self.owner, self.person = owner, person
        self.rows = record.project(progress, now)
        self.mine = [r for r in self.rows if r["owner"] == owner]
        self.running = [r for r in self.mine if counts(r)]

    def check_owner(self):
        if self.owner in self.record.owners:
            return
        direct = parent = self.agents[self.owner]["labels"].get("paseo.parent-agent-id")
        seen = {self.owner}
        while parent:
            held = [r for r in self.rows if r["owner"] == parent and r["place"] != "done"]
            if held:
                row = held[0]
                if self.closed(parent):
                    raise ValueError(self.recovery(parent, row["id"]))
                raise ValueError(f"Work under {parent} on {row['id']} ({row['title']}). Ask that owner to run de piece hand "
                                 f"{row['id']} {self.owner} for independent ownership. Link old work first if needed.")
            require(parent in self.agents, f"Paseo no longer lists {parent}. Ask the person to restore the missing parent record.")
            require(parent not in seen, "Cannot trace the owner. Check parent labels in Paseo.")
            seen.add(parent)
            parent = self.agents[parent]["labels"].get("paseo.parent-agent-id")
        if direct and self.closed(direct):
            raise ValueError(f"Your parent {direct} is closed with no unfinished piece to take. "
                             f"Ask an open owner to run de piece hand ID {self.owner}.")
        require(not direct, "Ask your parent to add a piece and run de piece hand ID " + self.owner + " first.")

    def recovery(self, owner, key):
        if owner not in self.agents:
            return (f"Paseo no longer lists {owner}, so its parents cannot be verified. Ask the person to request "
                    f"a transfer in Watch and have a known descendant run de piece take {key}. "
                    "If none is available, restore the owner record in Paseo before retrying.")
        return (f"The owner {owner} is closed. Ask the person to request a transfer in Watch, "
                f"then an open ancestor or descendant can run de piece take {key}.")

    def owned(self, key):
        row = self.record.rows.get(key)
        require(row, "Use a registered P id from de piece list. Bring old work in with add --link first.")
        if row["owner"] != self.owner and self.closed(row["owner"]):
            raise ValueError(self.recovery(row["owner"], key))
        require(row["owner"] == self.owner, f"Only {row['owner']} can change {key}. Ask that owner to run de piece hand {key} {self.owner}.")
        require(row["place"] != "done", f"{key} is done. Use de piece list to choose an unfinished piece.")
        return row

    def add(self, title, link=None):
        require(title.strip() and not title.startswith("--"), 'Give a title, for example de piece add "Paint shed".')
        target, active = self.progress.link(link, self.record.rows.values(), self.owner, len(self.running)) if link else (None, False)
        return dict(id=f"P{len(self.record.rows) + 1}", owner=self.owner, title=title, place="doing" if active else "next", link=target)

    def link(self, key, name):
        row = self.owned(key)
        previous = row["link"]
        if previous:
            board = self.progress.boards.get(previous["board"])
            require(board and (board.runs[-1].started != previous["run"] or board.runs[-1].finished),
                    f"{key} already links a current run. Finish that run before changing the link.")
        target, active = self.progress.link(name, self.record.rows.values(), self.owner, len(self.running), counts(row))
        require(not active or row["place"] in ("doing", "next"), "Wait for the piece to return to next before linking running work.")
        return dict(link=target, place="doing" if active else row["place"])

    def approval(self, key, number, action):
        try:
            require(number, "Give the number of an answered question.")
            answer = self.progress.question(number, (self.owner, key))
            require((answer["question"], answer["asked"]) not in self.record.used, "This question was already used.")
            return answer
        except ValueError as error:
            raise ValueError(f"{error} Ask the person in Progress: May I {action}? Read the answer before citing it.")

    def begin(self, key, first=False, swap=None, allow=None):
        row = self.owned(key)
        if row["place"] == "doing":
            raise AlreadyRunning(f"{key} already runs under {self.owner}. No start is needed.")
        require(row["place"] == "next", f"{key} must be next. Check de piece list for its place and any wait.")
        run = self.running
        if not first or len(run) < 2:
            self.progress.check_load()
        if first and len(run) == 2:
            swap = run[-1]["id"]
        if len(run) > 2 or len(run) == 2 and not (allow or swap):
            raise ValueError(room(run, key))
        change = {}
        if swap:
            require(any(r["id"] == swap and not r["legacy"] for r in run), room(run, key) if run else "Choose your own running P id for --swap.")
            change["swap"] = swap
        if first and not self.person:
            answer = self.approval(key, allow, f"put {key} first now")
            change.update(agreed=answer["question"], asked=answer["asked"])
        elif allow:
            require(len(run) == 2 and not any(r["allowed"] for r in run), "Use --allow only for a third piece without another active exception.")
            answer = self.approval(key, allow, f"start {key} as a third running piece")
            change.update(allowed=answer["question"], asked=answer["asked"])
        return change

    def wait(self, key, target):
        require(self.owned(key)["place"] == "doing", "Only a running piece can wait. Check de piece list.")
        if re.fullmatch(r"P[0-9]+", target):
            other = self.record.rows.get(target)
            require(other and other["owner"] != self.owner and other["place"] != "done",
                    "Use an unfinished P id of another owner from de piece list --all. Your own worker or job still counts.")
            seen = {key}
            while other:
                require(other["id"] not in seen, "That wait would form a cycle. Finish a dependency or choose another target.")
                seen.add(other["id"])
                other = self.record.rows.get((other["wait"] or {}).get("piece"))
            return dict(piece=target)
        if re.match(r"^[0-9]+-", target):
            return dict(day=future(target, self.now))
        return self.progress.question(target)

    def closed(self, owner):
        return owner not in self.agents or bool(self.agents[owner].get("archivedAt"))

    def take(self, key):
        row = self.record.rows.get(key)
        require(row and row["place"] != "done", "Choose one unfinished registered P id.")
        require(self.closed(row["owner"]), "The owner is open. Ask that owner to use de piece hand.")
        if not row["requested"] or not related(row["owner"], self.owner, self.agents):
            raise ValueError(self.recovery(row["owner"], key))
        return self.transfer([row], self.owner)

    def hand(self, key, to):
        require(to != self.owner and not self.closed(to), "Choose a different open agent ID from paseo ls -g --background --json.")
        rows = [r for r in self.mine if r["place"] != "done" and not r["legacy"]] if key == "all" else [self.owned(key)]
        require(rows, "No open pieces to transfer. Check de piece list.")
        return self.transfer(rows, to)

    def transfer(self, rows, to):
        ids = [r["id"] for r in rows]
        current = self.record.rows.values()
        running = sum(counts(r) and (r["id"] in ids or r["owner"] == to) for r in current)
        running += sum(counts(r) and r["owner"] == to for r, _ in self.progress.unlinked(current, to))
        if running > sum(counts(r) and r["owner"] == to for r in self.rows):
            self.progress.check_load()
        require(running <= 2, f"{to} would exceed two. Transfer fewer running pieces or choose another owner.")
        for row in self.record.rows.values():
            target = (row["wait"] or {}).get("piece")
            if target:
                require(not (row["id"] in ids and self.record.rows[target]["owner"] == to or
                             target in ids and row["owner"] == to), "This would leave an owner waiting on itself. Finish the dependency first.")
        return dict(ids=ids, to=to)

    def decide(self, args):
        verb, *rest = args
        if self.person and verb == "request" and len(rest) == 1:
            return self.request(rest[0])
        require(not self.closed(self.owner), "Check your full PASEO_AGENT_ID in paseo ls -g --background --json.")
        if self.person:
            require(verb == "first" and len(rest) == 1, "Watch can only put first or request hand-over for one piece.")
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
        raise ValueError(f"Invalid arguments for {verb}: {' '.join(rest)}")

    def with_option(self, verb, key, option, value):
        if (verb, option) == ("add", "--link"):
            return self.add(key, value)
        if (verb, option) == ("start", "--swap"):
            return self.begin(key, swap=value)
        if (verb, option) == ("start", "--allow"):
            return self.begin(key, allow=value)
        if verb == "pause":
            require(self.owned(key)["place"] in ("doing", "next"), "Pause a running or queued piece from de piece list.")
            day = future(option, self.now)
            answer = self.approval(key, value, f"pause {key} until {day}")
            return dict(until=day, agreed=answer["question"], asked=answer["asked"])
        raise ValueError(f"Invalid arguments for {verb}: {key} {option} {value}")

    def with_target(self, verb, key, target):
        if verb == "hand":
            return self.hand(key, target)
        if verb == "link":
            return self.link(key, target)
        if verb == "wait":
            return dict(wait=self.wait(key, target))
        if verb == "first":
            return self.begin(key, first=True, allow=target)
        raise ValueError(f"Invalid arguments for {verb}: {key} {target}")

    def single(self, verb, key):
        if verb in ("start", "first"):
            return self.begin(key, first=verb == "first")
        if verb == "request":
            raise ValueError("Only Watch can request hand-over. Use de piece hand ID AGENT to transfer.")
        if verb == "take":
            return self.take(key)
        if verb == "done":
            self.owned(key)
            return {}
        raise ValueError(f"Unknown or incomplete command: {verb} {key}")

    def request(self, key):
        row = self.owned(key)
        require(row["place"] == "next" or self.closed(self.owner), "Request a queued piece or one whose owner is closed.")
        require(not row["requested"], "A request already stands. Use hand or take to complete it.")
        return {"owner": self.owner}


class AlreadyRunning(ValueError):
    pass


def write(stream, decision, args):
    owner = decision.owner
    key = args[1] if len(args) > 1 else ""
    pane = decision.person and args[0] in ("first", "request")
    act = dict(kind="hand" if args[0] == "take" else args[0], id=key, by="person" if pane else owner, at=decision.now.isoformat(), v=1)
    if pane:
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
    if row.get("quiet"):
        parts.append("quiet, not counted")
    if row["released"]:
        parts.extend([row["released"]["question"], row["released"]["reason"]])
    detail = " ".join(item for item in parts if item)
    return f"{row['id']}  {row['place']} {row['order']}  {row['owner'] or 'unassigned'}  {row['title']}  {detail}".strip()


def listing(agents, errors, owner, show_all, as_json):
    view, _ = snapshot(agents, datetime.now().astimezone())
    view["failed"].extend(errors)
    warn(view["warnings"])
    if as_json:
        print(json.dumps(view))
    else:
        for error in view["failed"]:
            print("Incomplete: " + error, file=sys.stderr)
        rows = [describe(r) for r in view["pieces"] if show_all or r["owner"] == owner]
        if rows:
            print("ID  PLACE POSITION  OWNER  TITLE  DETAILS")
        if rows or not view["failed"]:
            print("\n".join(rows) or 'No pieces. Use de piece add "Title".')
    return 2 if view["failed"] else 0


def warn(warnings):
    for warning in warnings:
        print("Warning: " + warning, file=sys.stderr)


def execute(args, owner, person, as_json):
    record = Record()
    agents = people(record.errors)
    if args in (["list"], ["list", "--all"]):
        return listing(agents, record.errors, owner, len(args) > 1, as_json)
    if record.errors:
        raise OSError(record.errors[0])
    with locked(True) as stream:
        record.read(stream)
        now = datetime.now().astimezone()
        progress = Progress(agents, record.owners, now)
        warn(progress.warnings)
        if record.errors:
            raise OSError(record.errors[0])
        decision = Decision(record, progress, agents, now, owner, person)
        act = write(stream, decision, args)
        result = record.view(progress, now)
        warn(result["warnings"][len(progress.warnings):])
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
        require(args, "Missing verb. Try de piece list.")
        require(not any(re.search(r"[\ud800-\udfff]", arg) for arg in args), "Use UTF-8 text for titles and arguments.")
        return execute(args, owner, person, as_json)
    except ValueError as error:
        code, why = 1, str(error)
        if args and args[0] in ("start", "first") and not isinstance(error, AlreadyRunning):
            why += " Do not work on it until it runs."
    except OSError as error:
        code, why = 2, f"Incomplete: {error}"
        if isinstance(error, PermissionError) and args[0] != "list":
            why += f" Treat the piece change as NOT registered. Check de piece list before retrying. If sandboxed, ask the host to approve this exact command once to write {location()}."
        elif isinstance(error, PermissionError):
            why += f" Check file ownership and mode 0600. {RECOVERY}"
    why += " See de piece --help."
    print(json.dumps({"error": why}) if as_json else why, file=sys.stdout if as_json else sys.stderr)
    return code

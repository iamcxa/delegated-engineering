"""The Progress boards of one project, read only: each purpose's steps, and every question its agents asked.

Progress keeps one `progress.jsonl` for each folder and marks each event with the workspace that wrote it, so one file
holds one board for each workspace. The format is Progress's own: an event of an unknown type is skipped, and a line that cannot
be read as this version knows it is left out and named."""
import copy
import hashlib
import json
import math
import os
import re
import string
from collections import Counter
from datetime import datetime, timedelta
from functools import partial
from pathlib import Path

STATE = Path(".local/state/paseo-progress")
# How long a step under way may be without a word before it is reported silent. No other place says so.
SILENT = timedelta(hours=1)
FINISHED = ("done", "skipped")
# What an agent may be busy with, by the state of the step.
UNDER_WAY = ("waiting", "stuck", "working", "announced", "silent")
CARD = re.compile(r"docs/(plan|dev|review)/\.spacedock-state/(?:_archive/)?(.+?)(?:/index)?\.md$")
# A stage that says what is needed of him: what follows is that. One that names a question says that it is asked.
NEEDS = re.compile(r"^(?:等你|要你[：:])[：:，,\s]*(.*)$", re.S)
# The number may touch Chinese text; only a Latin letter, a digit or an underscore makes it part of another word.
ASKED = re.compile(r"\bQ[0-9]+\b", re.A)
EARLIER = re.compile(r"^(?:Before|之前談過)[:：] *(Q[0-9]+)", re.M)
SHARED_PAGES = ("inbox", "rulings")
# 2 MiB, less room for the few lines Paseo adds to a page.
PAGE_LIMIT = 2 * 1024 * 1024 - 8192
PLAIN = (string.ascii_letters + string.digits + "-_.!~*'()").encode()


# A ticket the task workflow opened by itself carries its card's name and owner around its title.
MADE = re.compile(r"^(?:Task|Plan|Review|Change) [\w.-]+: (.*?)(?: \(Owner: [\w-]+\))?$")


OWNER_NOTE = re.compile(r"Owner: [\w.-]+")
MIRROR_TITLE = re.compile(r"(?:Task|Plan|Review|Change|Item) ([\w.-]+): ")


def owner_names(agents):
    names = {}
    for key, agent in agents.items():
        name = agent.get("name") or ""
        if agent.get("archivedAt"):
            continue
        match = re.search(r"(?:\(([\w.-]+)\)|（([\w.-]+)）)$", name)
        slug = (match[1] or match[2]) if match else name
        names[slug] = None if slug in names else key
    return names


def mirror(ticket, card, owners):
    source = CARD.search((ticket["source"] or {}).get("path") or "")
    if not source:
        return {}
    head = card["head"] if card else {}
    if head.get("ticket", "").strip("\"'") == ticket["id"]:
        return {"mirror_owner": ticket["line"][0]["by"]}
    if ticket["generated"] != source[2] and not ticket.get("owner_note"):
        return {}
    owner = head.get("owner", "").strip("\"'")
    return {"mirror_owner": owners.get(owner) if re.fullmatch(r"[\w.-]+", owner) else None}


def plain(title):
    return MADE.sub(r"\1", title).strip("\"'")


def when(text):
    return datetime.fromisoformat(text[:-1] + "+00:00" if isinstance(text, str) and text.endswith("Z") else text)


def zoned(text):
    value = when(text)
    if value.tzinfo is None:
        raise ValueError("a time without a zone")
    return value


def board_file(home, folder):
    real = os.path.realpath(folder)
    return Path(home) / STATE / ("%s-%s" % (os.path.basename(real), hashlib.sha1(real.encode()).hexdigest()[:8])) / "progress.jsonl"


# What is taken of an event, of an agent that `paseo ls` lists, and of their parts, by kind.
def kinds(spec):
    return {name: kind for kind, names in spec.items() for name in names}


EVENT = kinds({str: ("id", "ws", "by", "ts", "title", "stage", "status", "note", "text", "ticket", "waitsFor", "question", "background", "recommend", "big",
               "choice", "words", "path", "url", "letter", "label", "consequence", "eta", "detail", "reason"), (int, float): ("estimateMin",), dict: ("source",), list: ("options", "files")})
AGENT = kinds({str: ("id", "name", "cwd", "status", "createdAt", "archivedAt", "workspaceId", "seat", "task", "ticket", "paseo.parent-agent-id"), dict: ("labels",)})
KINDS = ("run.start", "run.finish", "ticker.set", "ticker.clear", "ticket.add", "ticket.update", "ticket.remove", "stuck.set", "stuck.clear",
         "activity.add", "activity.update", "activity.remove", "deliverable.add", "deliverable.remove", "question.ask", "question.update",
         "question.answer", "question.remove")


def each(records, make, failed):
    """What `make` makes of each (name, record). Whatever goes wrong with one names it in `failed`, and the rest goes on.
    Everything done with a record is done in here, so that one can neither stop the read nor reach the screen half usable."""
    made = []
    for name, record in records:
        try:
            made.append(make(record))
        except Exception as error:
            failed.append("%s: %s: %s" % (name, type(error).__name__, error))
    return made


def left_out(where, what, wrong):
    """One line for all that is wrong in one place: how many were left out, and why the first."""
    return ["%s: %d %s left out, %s" % (where, len(wrong), what, wrong[0])] if wrong else []


def check(part, takes, *needed):
    """Raises unless what is taken of a record is of its kind, in its parts too, and what is `needed` is there."""
    for name, kind in takes.items():
        value = part.get(name)
        if value is None and name not in needed:
            continue
        if value is True or value is False or not isinstance(value, kind):
            raise ValueError("no usable `%s`" % name)
        if kind is dict:
            check(value, takes)
        elif kind is list:
            for inner in value:
                check(inner, takes)
    if not all(math.isfinite(value) for value in part.values() if isinstance(value, (int, float))):
        raise ValueError("a number without an end")


def usable(line):
    """The event of one line, or None for a kind this reader does not know."""
    event = json.loads(line.decode())
    if event.get("v", 1) != 1:
        raise ValueError("version %s" % event["v"])
    if event["type"] not in KINDS:
        return None
    if event["type"] in ("ticket.add", "ticket.update"):
        for key in ("source", "stage", "waitsFor", "progress", "detail"):
            if event.get(key) == "":
                event[key] = None
    check(event, EVENT)
    if event["type"] == "stuck.set":
        event["text"] = event.get("text") or event.get("reason")
    if not event["type"].startswith(("run.", "ticker.")) and not event.get("id"):
        raise ValueError("no usable `id`")
    zoned(event["ts"])
    if event.get("eta"):
        zoned(event["eta"])
    return event


def asked_in(line):
    """(The ID of the question that a line asks, its workspace), of a line that cannot be used; None where it says neither."""
    try:
        event = json.loads(line.decode())
        asked, workspace = event.get("id"), event.get("ws")
        good = event.get("type") == "question.ask" and isinstance(asked, str) and isinstance(workspace, (str, type(None)))
        return (asked, workspace) if good else (None, None)
    except (ValueError, AttributeError):
        return None, None


def read_agents(w, flags, failed):
    """Agent ID -> its row of `paseo ls`. A listing that cannot be read raises."""
    return agent_rows(w.tool_json(["paseo", "ls", "-g", *flags, "--json"]), failed)


def agent_rows(rows, failed):
    wrong = []

    def take(row):
        check(row, AGENT, "id")
        # Paseo prints a dash for an agent without a title.
        name = None if row.get("name") == "-" else row.get("name")
        return row["id"], {**row, "name": name, "cwd": os.path.realpath(os.path.expanduser(row["cwd"])) if row.get("cwd") else None, "labels": row.get("labels") or {}}

    rows = rows["agents"] if isinstance(rows, dict) else rows
    agents = dict(each((("agent %d" % at, row) for at, row in enumerate(rows, 1)), take, wrong))
    failed += left_out("paseo ls", "agents", wrong)
    return agents


def read_events(path):
    """Workspace -> its board so far (`Told`), and what is wrong with the lines that were left out.

    A question whose own line was left out is named with its board (`Told.lost`), as long as nothing after it settles it.
    An event with no workspace is the folder's, and every workspace that began later has it. Lines end at LF alone: a
    text may hold other line separators. A last line without its end is still being written."""
    boards, folder, wrong = {}, Told(), []

    def place(event):
        workspace = event.get("ws")
        if workspace and workspace not in boards:
            boards[workspace] = copy.deepcopy(folder)
        board = boards.get(workspace, folder)
        board.settle(event)
        board.add(event)

    def take(record):
        at, line = record
        try:
            event = usable(line)
            if event:
                place(event)
        except Exception as error:
            asked, workspace = asked_in(line)
            if asked:
                boards.get(workspace, folder).lose(asked, "line %d: %s: %s" % (at, type(error).__name__, error))
            raise

    each((("line %d" % at, (at, line)) for at, line in enumerate(path.read_bytes().split(b"\n")[:-1], 1) if line.strip()), take, wrong)
    return boards or ({"": folder} if folder.runs else {}), wrong


def report_of(event, previous=None):
    report = dict(previous or {})
    for key in ("progress", "eta", "detail"):
        if key in event:
            if event[key] is None:
                report.pop(key, None)
            else:
                report[key] = event[key]
    return report or None


class Run:
    def __init__(self, event):
        self.by = event.get("by")
        self.moved = when(event["ts"])
        self.title, self.started, self.finished = event.get("title"), event["ts"], None
        self.tickets, self.stuck, self.activity, self.outputs, self.now, self.last = {}, {}, {}, {}, None, event["ts"]
        self.starter = event.get("by") if event["type"] == "run.start" else None
        self.words = {}  # ticket ID -> the last thing an agent said of it: when, who and what
        self.signers = {}  # every agent that signed an event -> whether one of them was about a step
        self.open_by_ticket = {}

    def add_ticket(self, event, still_open):
        status = event.get("status") or "not_started"
        generated = MIRROR_TITLE.match(event.get("title") or "")
        self.tickets[event["id"]] = {
            "generated": generated[1] if generated else None,
            "id": event["id"], "title": plain(event.get("title") or event["id"]), "estimate": event.get("estimateMin"), "status": status,
            "stage": event.get("stage"), "since": event["ts"], "added": event["ts"], "started": event["ts"] if status == "working" else None,
            "ended": None, "blocked": event["ts"] if status == "blocked" else None, "note": None, "waits_for": event.get("waitsFor"), "source": event.get("source") or None, "by": event.get("by"),
            # When its stage was entered (None once the step ended in it), and the questions that settle what that stage needs of him.
            "entered": None if status in FINISHED else event["ts"], "settled": still_open(),
            "report": report_of(event), "updated": event["ts"], "line": [{"at": event["ts"], "by": event.get("by"), "stage": event.get("stage") or status, "notes": []}]}

    def update_ticket(self, ticket, event, still_open):
        before, changed = (ticket["status"], ticket["stage"]), {**ticket}
        for key, name in (("title", "title"), ("estimateMin", "estimate"), ("status", "status"), ("stage", "stage"), ("note", "note"),
                          ("waitsFor", "waits_for"), ("source", "source"), ("by", "by")):
            if key in event:
                changed[name] = plain(event[key] or event["id"]) if key == "title" else event[key] or None
        check(changed, EVENT, "status")
        ticket.update(changed)
        ticket["report"] = report_of(event, ticket["report"])
        status = ticket["status"]
        if status == "working" and not ticket["started"]:
            ticket["started"] = event["ts"]
        if status != before[0]:
            ticket["blocked"] = event["ts"] if status == "blocked" else None
        if (status, ticket["stage"]) != before:
            ticket["since"] = event["ts"]
            ticket["line"].append({"at": event["ts"], "by": event.get("by"), "stage": status if status in FINISHED else ticket["stage"] or status, "notes": []})
            ticket["ended"] = event["ts"] if status in FINISHED else None
        if status in FINISHED:
            ticket["entered"] = None
        elif ticket["stage"] != before[1] or before[0] in FINISHED and "stage" in event:
            ticket["entered"], ticket["settled"] = event["ts"], still_open()
        if OWNER_NOTE.fullmatch(event.get("note") or ""):
            ticket["owner_note"] = True
            ticket["note"] = None
        elif event.get("note"):
            ticket["line"][-1]["notes"].append({"at": event["ts"], "text": event["note"]})
        if status in FINISHED:
            ticket["report"] = None
        ticket["updated"] = event["ts"]


def answer_in(event):
    return {"at": event["ts"], **{key: event.get(key) for key in ("choice", "words", "by")}}


def receipt(answer, since):
    return {**answer, "since": since} if answer and since else None


class Told:
    """What a board's events tell: its runs, oldest first, and all its questions by ID, each with the run it was asked in.

    `lost`: the questions of this run whose own line could not be used -> what is wrong with it. `closed`: those that were
    answered or taken back while no line that asks them is there -> the answer, or None. A number may be given again, so an
    answer says since when its question can have been asked (`since`); one without that is not kept. `freed`: when a
    number was given back in this run."""

    def __init__(self):
        self.releases = {}  # First event ending a wait, keyed by number and time asked.
        self.runs, self.questions, self.lost, self.closed, self.freed = [], {}, {}, {}, {}

    def lose(self, asked, why):
        if self.runs and self.questions.get(asked, {}).get("run") is not self.runs[-1]:
            self.close(asked)
            self.questions.pop(asked, None)  # one of an earlier run, whose number this one has now
            self.lost[asked] = why
            self.closed.pop(asked, None)

    def settle(self, event):
        """What an event says of the questions that are lost: it asks one anew or ends it, or a new run ends them all."""
        kind, asked = event["type"], event.get("id")
        if kind in ("run.start", "run.finish") and self.runs:
            reason = "run_replaced" if kind == "run.start" else "run_finished"
            for number, q in self.questions.items():
                if q["run"] is self.runs[-1]:
                    self.releases.setdefault((number, q["ts"]), (event["ts"], reason))
        if kind == "run.start":
            self.lost.clear()
            self.freed.clear()
        elif kind in ("question.ask", "question.answer", "question.remove"):
            self.lost.pop(asked, None)
            self.close(asked)
            known = self.questions.get(asked)
            if known:
                reason = {"question.ask": "replaced", "question.remove": "removed", "question.answer": "answered"}[kind]
                self.releases.setdefault((asked, known["ts"]), (event["ts"], reason))
            if kind == "question.ask":
                self.closed.pop(asked, None)
            elif kind == "question.remove":
                self.closed[asked] = receipt(known["answer"], known["ts"]) if known else self.closed.get(asked)
                self.freed[asked] = event["ts"]
            elif not known:
                self.closed[asked] = receipt(answer_in(event), self.freed.get(asked) or (self.runs[-1].started if self.runs else None))

    def close(self, number):
        previous = self.questions.get(number)
        if previous:
            previous["run"].open_by_ticket[previous.get("ticket")].discard(number)

    def open_about(self, run, ticket):
        # A step keeps the set as it was when it entered this stage.
        return set(run.open_by_ticket.get(ticket, ()))

    def add(self, event):
        kind, questions = event["type"], self.questions
        if kind == "run.start" or not self.runs:
            self.runs.append(Run(event if kind == "run.start" else {**event, "title": None}))
        run = self.runs[-1]
        thing, verb = kind.split(".")
        things = {"ticket": run.tickets, "question": questions, "stuck": run.stuck, "activity": run.activity, "deliverable": run.outputs}.get(thing)
        known = (things or {}).get(event.get("id"), {})
        if thing == "question" and known.get("run") is not run:
            known = {}  # asked in an earlier run, whose steps had the same numbers
        elsewhere = thing == "question" and verb != "ask" and not known
        about = event if thing == "ticket" else {**known, **event}
        about = about.get("id" if thing == "ticket" else "ticket")
        still_open = partial(self.open_about, run, about)
        if kind == "run.finish":
            run.finished = event["ts"]
        elif thing == "ticker":
            run.now = {"at": event["ts"], "text": event.get("text") or ""} if verb == "set" else None
        elif verb in ("remove", "clear"):
            things.pop(event["id"], None)
            # One he answered has settled its need for good. One taken back without his answer has not.
            if thing == "question" and about in run.tickets and known and known["answer"] is None:
                run.tickets[about]["settled"].discard(event["id"])
        elif kind == "ticket.add":
            run.add_ticket(event, still_open)
        elif kind in ("stuck.set", "activity.add", "deliverable.add"):
            things[event["id"]] = event
        elif kind == "question.ask":
            questions[event["id"]] = {**event, "run": run, "answer": None}
            run.open_by_ticket.setdefault(event.get("ticket"), set()).add(event["id"])
            if about in run.tickets:
                run.tickets[about]["settled"].add(event["id"])
        elif things and event["id"] in things:
            known = things[event["id"]]
            self.update(run, kind, things, known, event, still_open)
        if elsewhere:
            return
        # Only now: a line that was refused above is no sign of life.
        run.last = event["ts"]
        run.moved = max(run.moved, when(run.last))
        if about and event.get("by"):  # what nobody signs is an alarm, not a word about the work
            news = next((event.get(key) for key in ("note", "text", "detail", "stage", "title") if event.get(key)), None)
            run.words[about] = event["ts"], event["by"], news
        if event.get("by"):
            run.signers[event["by"]] = run.signers.get(event["by"]) or bool(about)

    def update(self, run, kind, things, known, event, still_open):
        if kind == "ticket.update":
            run.update_ticket(known, event, still_open)
        elif kind == "activity.update":
            things[event["id"]] = {**known, "text": event.get("text"), "by": event.get("by")}
        elif kind == "question.answer":
            known["answer"] = answer_in(event)
            # Later edits change the displayed question but cannot change what this answer addressed.
            known["at_answer"] = {key: known.get(key) for key in ("title", "question", "options")}
        else:
            known.update({key: event[key] for key in ("question", "background", "recommend") if key in event})
            known["files"] = [*(known.get("files") or []), *(event.get("files") or [])]


def card_of(ticket, cards):
    """The card a ticket names as its source, as (workflow, slug), or None. A page that serves many things ties nothing."""
    found = CARD.search((ticket["source"] or {}).get("path") or "")
    if not found or found[2] in SHARED_PAGES:
        return None
    key = (found[1], found[2])
    return key if key in cards else None


def source_of(ticket, cards):
    """What the ticket is written up in: its card, else the file itself."""
    card = card_of(ticket, cards)
    path = (ticket["source"] or {}).get("path")
    if card or not path or any(path.endswith("/%s.md" % page) for page in SHARED_PAGES):
        return card
    return path


def carried_by(boards, agents, failed):
    """(board, by its `key`, and ticket ID) of every step that an agent has who runs now. An agent whose `ticket` label names one step
    has that one and no other. Any other agent has the step it said the last word of, when it has no other under way.

    A ticket number begins again on each board and in each run, so a label counts only on a board where the agent's maker
    signed any event of the run, and only for a ticket that was there first. A board where the maker said something of a
    step comes before one where it did not."""
    signed, written, carried = {}, {}, set()

    def look(board):
        for signer, of_step in board.run.signers.items():
            signed.setdefault(signer, []).append((board, of_step))
        for ticket in board.tickets:
            if board.state(ticket)[0] in UNDER_WAY:
                written.setdefault(board.word(ticket)[1], []).append((board.key, ticket["id"]))

    def take(agent):
        name, maker, made = agent["labels"].get("ticket"), agent["labels"].get("paseo.parent-agent-id"), agent.get("createdAt")
        made = made and zoned(made)
        there = [(board.key, of_step) for board, of_step in signed.get(maker, []) if name in board.run.tickets and made and when(board.run.tickets[name]["added"]) <= made]
        named = [(key, name) for key, of_step in there if of_step or not any(close for _, close in there)]
        mine = named if len(named) == 1 else written.get(agent["id"], [])
        if len(mine) == 1:
            carried.update(mine)

    each(((board.where, board) for board in boards), look, failed)
    each((("paseo ls, agent %s" % key, agent) for key, agent in agents.items() if agent.get("status") == "running"), take, failed)
    return carried


class Board:
    """The latest run of one workspace, with the questions of all its runs."""

    def __init__(self, folder, workspace, told, cards, now):
        self.folder, self.workspace, self.cards, self.now = folder, workspace, cards, now
        self.starters = {run.starter for run in told.runs if run.starter}
        self.run, self.questions = told.runs[-1], told.questions
        # Group once in board order. Re-asking a number can change its ticket without changing its place.
        self.by_ticket = {}
        for question in self.questions.values():
            if question["run"] is self.run:
                self.by_ticket.setdefault(question.get("ticket"), []).append(question)
        # The one name of a board, in every ID built on it. Two projects can have folders of one name, so it is by the whole folder.
        self.key = "%s:%s" % (board_file("", folder).parent.name, workspace)
        self.where = "%s, %s" % (folder, workspace)  # for a person to read
        # No question asked before this can wait any more.
        self.since, self.closed = self.run.finished or self.run.started, {"%s#%s" % (self.key, asked): answer for asked, answer in sorted(told.closed.items())}
        tickets = [t for t in self.run.tickets.values()]
        self.shared = len({source_of(t, cards) for t in tickets if t["by"]} - {None}) > 1
        self.outputs, self.steps, self.carried = [], {}, set()
        # On a shared board the watcher's alarms stand between the work; no agent signs them.
        self.tickets = [t for t in tickets if t["by"]] if self.shared else tickets

    def asked(self, ticket):
        return self.by_ticket.get(ticket["id"], [])

    def word(self, ticket):
        """The last thing an agent said of a step: when, who and what."""
        return self.run.words.get(ticket["id"]) or (ticket["updated"], None, None)

    def over(self, ticket):
        """Whether a step is finished. A closed card ends its ticket, also when nobody closed the ticket."""
        card = self.cards.get(card_of(ticket, self.cards))
        return ticket["status"] in FINISHED or bool(card and (card["archived"] or card["head"].get("completed")))

    def ahead(self, ticket):
        """The unfinished step that this one waits for, or None."""
        ahead = self.run.tickets.get(ticket["waits_for"] or "")
        return None if not ahead or self.over(ahead) else ahead

    def marks(self, ticket):
        return [item for item in self.run.stuck.values() if item.get("ticket") == ticket["id"]]

    def state(self, ticket):
        """(the state of a step, since when; None for what began at no time): the one judge of what runs and what is stuck.

        `unfinished` is what a run left when it ended. A step that waits for another is `paused` when it began, whoever
        runs, else `queued`: who works on it clears the wait. `announced` is silent, and the time it gave is still ahead.
        Work that takes longer than its estimate is not stuck."""
        if self.over(ticket):
            return ticket["status"] if ticket["status"] in FINISHED else "done", ticket["ended"]
        if self.run.finished:
            return "unfinished", self.run.finished
        asked = [question["ts"] for question in self.asked(ticket) if question["answer"] is None]
        if asked:
            return "waiting", min(asked, key=when)
        marks = [item["ts"] for item in self.marks(ticket)] + [ticket["blocked"]] * bool(ticket["blocked"])
        if marks:
            return "stuck", min(marks, key=when)
        if ticket["status"] != "working":
            return "queued" if self.ahead(ticket) else "todo", None
        word, eta = self.word(ticket)[0], (ticket["report"] or {}).get("eta")
        if self.ahead(ticket):
            return "paused", word
        if (self.key, ticket["id"]) in self.carried or self.now - when(word) < SILENT:
            return "working", ticket["started"]
        return "announced" if eta and when(eta) > self.now else "silent", word

    def needs(self, ticket):
        """What a step needs of him while nobody asked him: what it is, and since when; else None. It begins when the stage is
        entered. It is over when the stage changes, when the step ends, and when a question on it is asked after that or was
        still open then."""
        found = NEEDS.match(ticket["stage"] or "")
        if not found or not ticket["entered"] or ticket["settled"] or ASKED.search(ticket["stage"]) or self.over(ticket) or self.run.finished:
            return None
        return {"what": found[1].strip() or None, "since": ticket["entered"]}

    def step(self, ticket, owners):
        asked = self.asked(ticket)
        state, since = self.state(ticket)
        card = card_of(ticket, self.cards)
        ahead = self.ahead(ticket)
        report = ticket["report"] or {}
        word, writer, news = self.word(ticket)
        mark = max(self.marks(ticket), key=lambda item: when(item["ts"]), default=None)
        return {
            **mirror(ticket, self.cards.get(card), owners),
            "mark": {key: mark.get(key) for key in ("text", "by")} if mark else None,
            **{key: ticket[key] for key in ("id", "title", "stage", "since", "started", "ended", "note", "estimate", "line")},
            # What an agent said of a step moves it too, as the judge of silence has it.
            "updated": max(ticket["updated"], word, key=when),
            "last_signed": {"at": word, "by": writer} if writer else None,
            "news": news if state == "silent" and not OWNER_NOTE.fullmatch(news or "") else None,
            "state": state, "state_since": since, "by": ticket["by"], "needs": self.needs(ticket),
            "waits_for": ahead["title"] if ahead else None, "waits_for_id": ahead["id"] if ahead else None,
            "waits_for_stuck": bool(ahead) and self.state(ahead)[0] == "stuck",
            "percent": report.get("progress") if type(report.get("progress")) in (int, float) else None,
            "eta": report.get("eta") or None, "detail": report.get("detail") or None,
            "card": "/".join(card) if card else None, "stage_of_card": self.cards[card]["head"].get("status") if card else None,
            "questions": ["%s#%s" % (self.key, q["id"]) for q in asked],
            "activity": [noted(a) for a in self.run.activity.values() if a.get("ticket") == ticket["id"]],
            "outputs": [d for d in self.outputs if d["ticket"] == ticket["id"]]}

    def purpose(self, key, title, tickets, root, whole):
        """`whole`: the board is this purpose's own, so its ticker, activity and outputs are too."""
        steps = [self.steps[t["id"]] for t in tickets]
        last = self.run.last if whole else max((s["updated"] for s in steps), key=when)
        writers = Counter(t["by"] for t in tickets if t["by"]).most_common(1)
        named = {source_of(t, self.cards) for t in tickets} if whole else {root}
        return {
            **({"starter": self.run.starter} if whole and self.run.starter else {}),
            "id": key, "title": title or steps[0]["title"], "own_board": whole, "board": self.key, "folder": self.folder, "workspace": self.workspace,
            "started": self.run.started if whole else min((t["added"] for t in tickets), key=when), "finished": self.run.finished,
            "card": "/".join(root) if isinstance(root, tuple) else None, "source": None if isinstance(root, tuple) else root,
            # The pieces of work these steps belong to as a whole. A plan has several pieces, and each of its steps names its own.
            "pieces": ["/".join(card) for card in named if isinstance(card, tuple) and card[0] != "plan"],
            "by": writers[0][0] if writers else None, "last": last, "now": self.run.now if whole else None,
            "steps": steps,
            "activity": [{**noted(a), "ticket": a.get("ticket")} for a in self.run.activity.values()] if whole
            else [{**a, "ticket": s["id"]} for s in steps for a in s["activity"]],
            "outputs": self.outputs if whole else [d for s in steps for d in s["outputs"]]}


def too_big(path):
    """Whether Paseo's preview of a web page stays blank. It hands the browser the whole page as one address, with every
    byte outside the plain ones written as three characters, and Chrome refuses an address over 2 MiB."""
    if not path.lower().endswith((".html", ".htm")):
        return False
    size = os.path.getsize(path)
    if size * 3 <= PAGE_LIMIT or size > PAGE_LIMIT:
        return size > PAGE_LIMIT
    with open(path, "rb") as page:
        return size + 2 * len(page.read().translate(None, PLAIN)) > PAGE_LIMIT


def attached(item, folder):
    """Where a recorded file is: `open` is its full path while it is a file, `gone` says nothing is at the path."""
    path, url = item.get("path"), item.get("url")
    full = os.path.join(folder, path) if path else None
    there = full if full and os.path.isfile(full) else None
    return {"path": path, "url": url, "open": there, "gone": bool(full) and not os.path.exists(full), "too_big": bool(there) and too_big(there)}


def noted(event):
    return {"id": event["id"], "at": event["ts"], "by": event.get("by"), "text": event.get("text")}


def output(event, board):
    ticket = event.get("ticket")
    return {"id": event["id"], "at": event["ts"], "by": event.get("by"), "title": event.get("title"), "ticket": ticket if ticket in board.run.tickets else None,
            **attached(event, board.folder)}


def question_row(board, question, root_of):
    ticket = question["run"].tickets.get(question.get("ticket") or "")
    options = [{"letter": o.get("letter"), "label": o.get("label"), "consequence": o.get("consequence")} for o in question.get("options") or []]
    held = [t for t in question["run"].tickets.values() if ticket and t["waits_for"] == ticket["id"] and t["status"] not in FINISHED]
    earlier = EARLIER.search(question.get("background") or "")
    earlier = earlier and earlier[1] in board.questions and earlier[1] != question["id"] and earlier[1]
    row = {"key": "%s#%s" % (board.key, question["id"]), "board": board.key, "id": question["id"], "folder": board.folder,
           "workspace": board.workspace, "asked": question["ts"], "by": question.get("by"), "title": question.get("title"),
           "question": question.get("question"), "options": options, "recommend": question.get("recommend"),
           "big": question.get("big") or None, "background": question.get("background"),
           "files": [{"label": f.get("label"), **attached(f, board.folder)} for f in question.get("files") or []],
           "ticket": ticket["id"] if ticket and question["run"] is board.run else None, "ticket_title": ticket["title"] if ticket else None,
           # The steps that wait for the question's own step; None when the question names no step.
           "holds": [{"id": t["id"], "title": t["title"]} for t in held] if ticket else None,
           "earlier": "%s#%s" % (board.key, earlier) if earlier else None, "answer": question["answer"],
           # A new run leaves the open questions of the one before it behind; Progress takes no answer to those.
           "waits": question["answer"] is None and question["run"] is board.run and not board.run.finished, "root": None}
    if ticket:
        root = root_of(ticket)
        row["root"] = "/".join(root) if isinstance(root, tuple) else root
    return row


def read_boards(home, folders, cards, top_of, now, agents, events=read_events):
    """`cards`: (workflow, slug) -> card with `head`; `top_of`: a card's key -> the card of its purpose; `agents`: every
    open agent by its ID.

    A board whose tickets name at most one card or file is one purpose's own, and its tickets are that purpose's steps.
    On a shared board the tickets that lead to the same card or file are the steps of one purpose; a ticket that is
    alone there is a purpose whose steps nobody recorded."""
    purposes, tickets, questions, failed, found, issues = [], [], [], [], [], []
    unattached = []

    def take(folder):
        path = board_file(home, folder)
        name = Path(folder).name
        try:
            boards, wrong = events(path)
        except FileNotFoundError:
            return
        except OSError:
            issues.append(dict(kind="board", name=name))
            raise
        if wrong:
            issues.append(dict(kind="lines", name=name, count=len(wrong)) if boards else dict(kind="board", name=name))
        failed.extend(left_out("Progress, %s" % folder, "lines", wrong))
        failed.extend("%s, %s, %s: %s" % (folder, workspace, asked, why) for workspace, told in boards.items() for asked, why in told.lost.items())
        each((("%s, %s" % (folder, workspace), (folder, workspace, told)) for workspace, told in boards.items()), lambda row: found.append(Board(*row, cards, now)), failed)

    owners = owner_names(agents)

    def tell(board):
        board.carried = carried

        def root_of(ticket):
            source = source_of(ticket, cards)
            return top_of(source) if isinstance(source, tuple) else source

        def rows(records, make):
            return each((("%s, %s" % (board.where, key), record) for key, record in records.items()), make, failed)

        board.outputs = rows(board.run.outputs, lambda event: output(event, board))
        board.steps = dict(rows({t["id"]: t for t in board.tickets}, lambda ticket: (ticket["id"], board.step(ticket, owners))))
        board.tickets = [t for t in board.tickets if t["id"] in board.steps]
        questions.extend(rows(board.questions, lambda question: question_row(board, question, root_of)))
        if not board.shared and board.tickets:
            root = next((root_of(t) for t in board.tickets if source_of(t, cards)), None)
            purposes.append(board.purpose(board.key, board.run.title, board.tickets, root, True))
            return
        # An alarm is still a ticket in the run even though it has no step on the page.
        activity = [noted(a) for a in board.run.activity.values() if a.get("ticket") not in board.run.tickets]
        outputs = [d for d in board.outputs if d["ticket"] is None]
        if activity or outputs:
            unattached.append(dict(board=board.key, starter=board.run.starter, activity=activity, outputs=outputs))
        groups = {}
        for ticket in board.tickets:
            groups.setdefault(root_of(ticket) or ticket["id"], []).append(ticket)

        def group(members):
            root = root_of(members[0]) or members[0]["id"]
            tied = root != members[0]["id"]
            if tied and len(members) > 1:
                label = "/".join(root) if isinstance(root, tuple) else root
                title = cards[root].get("title") or cards[root]["head"].get("title", "").strip("\"'") if isinstance(root, tuple) else members[0]["title"]
                purposes.append(board.purpose("%s/%s" % (board.key, label), title, members, root, False))
            else:
                tickets.append({**board.steps[members[0]["id"]], "board": board.key, "finished": board.run.finished, "root": ("/".join(root) if isinstance(root, tuple) else root) if tied else None})

        rows(groups, group)

    each((("Progress, %s" % folder, folder) for folder in folders), take, failed)
    carried = carried_by(found, agents, failed)
    each(((board.where, board) for board in found), tell, failed)
    return {"purposes": purposes, "tickets": tickets, "questions": questions, "failed": failed, "issues": issues,
            **({"unattached": unattached} if unattached else {}),
            "starters": sorted({agent for board in found for agent in board.starters}),
            "starts": {board.key: board.run.started for board in found},
            "runs": {board.key: board.since for board in found}, "closed": [key for board in found for key in board.closed],
            "answered": {key: answer for board in found for key, answer in board.closed.items() if answer}}

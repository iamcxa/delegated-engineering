"""Read-only adapter for Progress. Only board, run, ticket and question identities cross into the register."""
import re
from datetime import timedelta
from pathlib import Path

from de_fleet_boards import FINISHED, STATE, read_events, when


def groups(run):
    """As on Fleet, one purpose per board unless signed tickets name different sources."""
    sources = {}
    for ticket in run.tickets.values():
        if ticket["by"]:
            sources[ticket["id"]] = (ticket["source"] or {}).get("path")
    if len(set(sources.values()) - {None}) < 2:
        return [list(run.tickets.values())]
    grouped = {}
    for key, source in sources.items():
        grouped.setdefault(source or key, []).append(run.tickets[key])
    return list(grouped.values())


def standing(run, tickets, questions):
    live = [t for t in tickets if t["status"] not in FINISHED]
    if run.finished or tickets and not live:
        return "done", None
    waiting = {q.get("ticket"): q for q in questions if q["run"] is run and not q["answer"]}
    for ticket in live:
        if ticket["id"] not in waiting and (ticket["status"] in ("working", "blocked") or
                                            any(mark.get("ticket") == ticket["id"] for mark in run.stuck.values())):
            return "doing", None
    for key in [t["id"] for t in live] + [None]:
        if key in waiting:
            return "waiting", waiting[key]
    return ("next" if tickets else "doing"), None


def lineage(who, agents):
    seen = set()
    while who and who not in seen:
        yield who
        seen.add(who)
        who = agents.get(who, {}).get("labels", {}).get("paseo.parent-agent-id")


def related(a, b, agents):
    return bool(a and b and (a in lineage(b, agents) or b in lineage(a, agents)))


def legacy_owner(signer, agents, owners):
    for who in lineage(signer, agents):
        if who in owners and who in agents and not agents[who].get("archivedAt"):
            return who
    if signer in agents and not agents[signer].get("archivedAt"):
        return signer
    return None


def counts(row):
    return row["place"] == "doing" and not row.get("quiet")


def legacy(board, told, now):
    run = told.runs[-1]
    parts = groups(run)
    for tickets in parts:
        whole = len(parts) == 1
        if not tickets and not run.title:
            continue
        ticket = None if whole else tickets[0]["id"]
        title = (run.title if whole else None) or tickets[0]["title"]
        signers = {t["by"] for t in tickets if t["by"]} or {run.by}
        place, question = standing(run, tickets, told.questions.values())
        wait = {"question": board + "#" + question["id"], "asked": question["ts"]} if question else None
        link = dict(board=board, run=run.started, ticket=ticket)
        row = dict(id=board + ("#" + ticket if ticket else ""), title=title, link=link,
                   place=place, at=run.finished or run.last, wait=wait)
        if place == "doing" and now - run.moved >= timedelta(hours=24):
            row["quiet"] = True
        yield row, {t["id"] for t in tickets}, signers


class Progress:
    def __init__(self, agents, owners, now, events=read_events):
        self.now, self.unreadable = now, []
        self.old, self.boards, self.warnings = [], {}, []
        self.agents, self.owners = agents, owners
        root = Path.home() / STATE
        self.paths = [root]
        try:
            folders = sorted(root.iterdir())
        except FileNotFoundError:
            return
        except OSError as error:
            self.failed_read(root, error)
            return
        for folder in folders:
            try:
                if folder.is_dir():
                    self.read(folder / "progress.jsonl", events)
            except OSError as error:
                self.failed_read(folder, error)

    def failed_read(self, path, error):
        self.unreadable.append(path)
        self.warnings.append(f"Cannot read {path}: {error}")

    def check_load(self):
        if self.unreadable:
            raise ValueError(f"Cannot count running work because {self.unreadable[0]} is unreadable. "
                             "Restore read access to the Progress file and its folder, then retry.")

    def read(self, path, events):
        self.paths.append(path)
        try:
            boards, wrong = events(path)
            if wrong:
                first = wrong[0].partition(":")[0]
                self.warnings.append(f"{path}: skipped {len(wrong)} invalid Progress line(s), starting at {first}.")
            for workspace, told in boards.items():
                key = f"{path.parent.name}:{workspace}"
                self.boards[key] = told
                self.old.extend(legacy(key, told, self.now))
        except FileNotFoundError:
            return
        except (OSError, ValueError, IndexError, TypeError) as error:
            self.failed_read(path, error)

    def question(self, name, approval=None):
        board, _, number = name.rpartition("#")
        if not re.fullmatch(r"Q?[0-9]+", number):
            raise ValueError("Use a question number, BOARD#Qn, another owner's P id or YYYY-MM-DD. Workers and jobs still count.")
        number = "Q" + number.removeprefix("Q")
        matches = {key: told for key, told in self.boards.items() if (not board or key == board) and number in told.questions}
        if len(matches) != 1:
            choices = ", ".join(f"{key}#{number}" for key in matches)
            raise ValueError("Give board and number as BOARD#Qn. " + (choices or "Question not found. Check de fleet progress --json."))
        key, told = next(iter(matches.items()))
        q = told.questions[number]
        if approval:
            self.check_question(q, *approval)
        elif q["answer"] or q["run"] is not told.runs[-1] or q["run"].finished:
            raise ValueError("Use an open question from the current run. Check de fleet progress --json.")
        return dict(question=f"{key}#{number}", asked=q["ts"])

    def check_question(self, q, owner, piece):
        if not related(q.get("by"), owner, self.agents):
            raise ValueError("The asker must be the owner, an ancestor or a descendant.")
        if not q["answer"]:
            raise ValueError("The question has no recorded answer.")
        then = q["at_answer"]
        texts = [then["title"], then["question"]]
        texts.extend(option.get(k) for option in then["options"] or [] for k in ("label", "consequence", "text"))
        # Dots may end a sentence. A separator joining two tokens makes a different identifier.
        token = re.compile(r"(?<!\w[-./])\b" + re.escape(piece) + r"\b(?![-./]\w)", re.ASCII)
        if not any(token.search(text or "") for text in texts):
            raise ValueError(f"The question must name {piece} as a whole word when answered.")

    def settled(self, wait):
        board, _, number = wait["question"].rpartition("#")
        told = self.boards.get(board)
        return told and told.releases.get((number, wait["asked"]))

    def unlinked(self, rows, incoming=None, warnings=None):
        links = {}
        for row in rows:
            link = row["link"]
            if link:
                links[link["board"], link["run"], link["ticket"]] = row
        owners = self.owners | {incoming} if incoming else self.owners
        for row, ids, signers in self.old:
            link = row["link"]
            candidates = ((link["board"], link["run"], ticket) for ticket in [None, *ids])
            match = next((links[key] for key in candidates if key in links), None)
            if match:
                if warnings is not None and counts(row) and match["place"] != "doing":
                    warnings.append(f"Progress shows activity on {row['id']} while {match['id']} is {match['place']}. Check both records.")
                continue
            resolved = {legacy_owner(signer, self.agents, owners) for signer in signers} - {None}
            yield {**row, "owner": resolved.pop() if len(resolved) == 1 else None}, ids

    def link(self, name, rows, owner, count, running=False):
        board, _, ticket = name.partition("#")
        unlinked = list(self.unlinked(rows, owner))
        if owner not in self.owners:
            count = sum(row["owner"] == owner and counts(row) for row, _ in unlinked)
        for row, ids in unlinked:
            if row["link"]["board"] != board or ticket and ticket not in ids:
                continue
            if not ticket and row["link"]["ticket"]:
                raise ValueError("Shared board. Specify BOARD#TICKET from de piece list --all.")
            if row["owner"] and row["owner"] != owner:
                raise ValueError(f"Have {row['owner']} link this record and hand it over.")
            if not running and row["place"] == "doing" and (not row["owner"] or not counts(row)):
                self.check_load()
                if count >= 2:
                    raise ValueError("Counting this link would exceed two. Finish a running piece first.")
            if row["place"] == "done":
                raise ValueError("Link an unfinished run or ticket from de piece list --all.")
            return {**row["link"], "ticket": ticket or None}, row["place"] == "doing"
        raise ValueError("No unlinked record matches. Use BOARD or BOARD#TICKET from de piece list --all.")


def released_at(wait, rows, now):
    if "piece" in wait:
        other = rows[wait["piece"]]
        return other["at"] if other["place"] == "done" else None
    day = when(wait["day"]).astimezone()
    return day.isoformat() if day <= now else None

"""Read-only adapter for Progress. Only board, run, ticket and question identities cross into the register."""
import re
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


def legacy_owner(signer, agents, owners):
    """A worker with a single signature contributes to its nearest registered owner."""
    if not signer or signer not in agents or agents[signer].get("archivedAt"):
        return None
    who, seen = signer, set()
    while who in agents and who not in seen:
        if who in owners:
            return who
        seen.add(who)
        who = agents[who]["labels"].get("paseo.parent-agent-id")
    return signer


def legacy(board, told, agents, owners):
    run = told.runs[-1]
    parts = groups(run)
    for tickets in parts:
        whole = len(parts) == 1
        if not tickets and not run.title:
            continue
        ticket = None if whole else tickets[0]["id"]
        title = (run.title if whole else None) or tickets[0]["title"]
        signers = {t["by"] for t in tickets if t["by"]} or {run.by}
        signer = next(iter(signers)) if len(signers) == 1 else None
        owner = legacy_owner(signer, agents, owners)
        place, question = standing(run, tickets, told.questions.values())
        wait = {"question": board + "#" + question["id"], "asked": question["ts"]} if question else None
        link = dict(board=board, run=run.started, ticket=ticket)
        yield dict(id=board + ("#" + ticket if ticket else ""), title=title, owner=owner, link=link,
                   place=place, at=run.finished or run.last, wait=wait), {t["id"] for t in tickets}


class Progress:
    def __init__(self, agents, owners):
        self.old, self.boards, self.errors = [], {}, []
        root = Path.home() / STATE
        self.paths = [root]
        try:
            folders = sorted(root.iterdir())
        except FileNotFoundError:
            return
        except OSError as error:
            self.errors.append(str(error))
            return
        for folder in folders:
            if folder.is_dir():
                self.read(folder / "progress.jsonl", agents, owners)

    def read(self, path, agents, owners):
        self.paths.append(path)
        try:
            boards, wrong = read_events(path)
            if wrong:
                self.errors.append(f"{path}: {wrong[0]}")
            for workspace, told in boards.items():
                key = f"{path.parent.name}:{workspace}"
                self.boards[key] = told
                self.old.extend(legacy(key, told, agents, owners))
        except FileNotFoundError:
            return
        except (OSError, ValueError, IndexError, TypeError) as error:
            self.errors.append(f"{path}: {error}")

    def question(self, name, answered):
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
        if answered and not q["answer"]:
            raise ValueError("Use a question the person has answered. Have the answer recorded in Progress first.")
        if not answered and (q["answer"] or q["run"] is not told.runs[-1] or q["run"].finished):
            raise ValueError("Use an open question from the current run. Check de fleet progress --json.")
        return dict(question=f"{key}#{number}", asked=q["ts"])

    def answered_at(self, wait):
        board, _, number = wait["question"].rpartition("#")
        told = self.boards.get(board)
        return told and told.answers.get((number, wait["asked"]))

    def unlinked(self, rows):
        links = {}
        for row in rows:
            link = row["link"]
            if link:
                links.setdefault((link["board"], link["run"]), set()).add(link["ticket"])
        for row, ids in self.old:
            link = row["link"]
            taken = links.get((link["board"], link["run"]), set())
            if None not in taken and not taken.intersection(ids):
                yield row, ids

    def link(self, name, rows, owner, count):
        board, _, ticket = name.partition("#")
        for row, ids in self.unlinked(rows):
            if row["link"]["board"] != board or ticket and ticket not in ids:
                continue
            if not ticket and row["link"]["ticket"]:
                raise ValueError("Shared board. Specify BOARD#TICKET from de piece list --all.")
            if row["owner"] and row["owner"] != owner:
                raise ValueError(f"Have {row['owner']} link this record and hand it over.")
            if not row["owner"] and row["place"] == "doing" and count >= 2:
                raise ValueError("Claiming unsigned work would exceed two. Finish a running piece first.")
            if row["place"] == "done":
                raise ValueError("Link an unfinished run or ticket from de piece list --all.")
            return {**row["link"], "ticket": ticket or None}, row["place"] == "doing"
        raise ValueError("No unlinked record matches. Use BOARD or BOARD#TICKET from de piece list --all.")


def released_at(wait, rows, progress, now):
    if "question" in wait:
        return progress.answered_at(wait)
    if "piece" in wait:
        other = rows[wait["piece"]]
        return other["at"] if other["place"] == "done" else None
    day = when(wait["day"]).astimezone()
    return day.isoformat() if day <= now else None

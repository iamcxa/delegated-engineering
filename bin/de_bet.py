"""A conversation's bet. Only links live here, the project map owns the plan."""
import argparse
import json
import os
import sys
from datetime import date, datetime
from pathlib import Path
from io import BufferedReader

from de_fleet_boards import zoned
from de_fleet_progress import map_path, text
from de_piece_record import append, locked, replay
from de_watch import load_watcher


def identifier(value):
    return isinstance(value, str) and value.strip() and value.isprintable() and "/" not in value and "\\" not in value


def bet_on(root, card):
    try:
        cards = json.loads(map_path(root).read_text(encoding="utf-8"))["cards"]
        matches = [row for row in cards if row["id"] == card]
    except (OSError, ValueError, KeyError, TypeError, RecursionError):
        raise ValueError("Cannot read the project's map.")
    if len(matches) != 1:
        raise ValueError("No unique card with that id on the project's map.")
    if matches[0].get("type") != "bet":
        raise ValueError("That card is not a bet.")
    return matches[0]


def dates(card):
    """Match readRecord's readBet and startOf in product-map/lib/timeline.mjs."""
    plan = card["plan"]
    end = date.fromisoformat(plan["end"] if plan.get("target_day") is None else plan["target_day"])
    if plan.get("start") is None:
        taken = date.fromisoformat(card["bet"]["taken"]["day"])
        return min(taken, end), end
    return date.fromisoformat(plan["start"]), end


def describe(root, card):
    result = dict(card=card, name=None, day=None, days=None, end=None, line=None)
    if not card:
        return dict(result, message="No bet linked.")
    try:
        bet = bet_on(root, card)
        name = text(bet, "text").strip().splitlines()[0]
    except (ValueError, KeyError) as error:
        return dict(result, message=str(error))
    result["name"] = name
    try:
        start, end = dates(bet)
        if end < start:
            raise ValueError
    except (KeyError, ValueError, TypeError, AttributeError):
        return dict(result, message=f'Bet "{name}" has no usable dates.')
    today = date.today()
    result.update(days=(end - start).days + 1, end=end.isoformat())
    if today < start:
        return dict(result, message=f'Bet "{name}" starts {start}, ends {end}.')
    if today > end:
        past = (today - end).days
        timing = f"ended {end}, {past} day{'s' if past != 1 else ''} ago"
    else:
        result["day"] = (today - start).days + 1
        timing = f"day {result['day']} of {result['days']}, ends {end}"
    return dict(result, line=f'Bet "{name}": {timing}.')


def location():
    return Path.home() / ".local/state/delegated-engineering/bets.jsonl"


def read_links(stream, path, project):
    links, errors = {}, []

    def accept(act):
        zoned(act["at"])
        if act["kind"] not in ("work", "leave") or not all(identifier(act[k]) for k in ("project", "conversation", "card")):
            raise ValueError
        if act["project"] == project:
            links[act["conversation"]] = act["card"] if act["kind"] == "work" else None

    replay(stream, path, accept, errors, skip_damage=True)
    return links, errors


def overview(project, cells, parent, rank):
    path = location()
    try:
        with locked(False, path) as stream:
            if stream:
                with BufferedReader(stream) as buffered:
                    links, errors = read_links(buffered, path, project)
            else:
                links, errors = {}, []
    except OSError:
        links, errors = {}, ["unreadable"]
    bets = []
    for key in sorted(cells, key=lambda k: rank.get(k, ())):
        outcome = parent.get(key)
        if cells[key]["type"] == "bet" and cells.get(outcome, {}).get("type") == "outcome":
            title = cells[key]["text"].strip().splitlines()
            goal = cells[outcome]["text"].strip().splitlines()
            if title and goal:
                bets.append(dict(id=key, title=title[0], outcome=outcome, goal=goal[0]))
    return dict(links={who: card for who, card in links.items() if card}, bets=bets, failed=bool(errors))


def link(project, agents, kind, card):
    path = location()
    with locked(kind != "show", path) as stream:
        links, errors = read_links(stream, path, project)
        for error in errors:
            print(error, file=sys.stderr)
        if kind == "show":
            return next((links[agent] for agent in agents if links.get(agent)), None)
        if errors:
            raise ValueError("Cannot change a damaged bet register.")
        conversation = agents[0]
        current = links.get(conversation)
        if kind == "leave" and not current:
            return None
        act = dict(v=1, at=datetime.now().astimezone().isoformat(), kind=kind, project=project,
                   card=card or current, conversation=conversation)
        append(stream, act, "de bet show")
        return card


def command(plugin_root, args):
    parser = argparse.ArgumentParser(prog="de bet", description=__doc__)
    verbs = parser.add_subparsers(dest="verb", required=True)
    verbs.add_parser("work", help="link this conversation to a bet on the project map").add_argument("card")
    verbs.add_parser("leave", help="end this conversation's link")
    show = verbs.add_parser("show", help="read the current link and dates")
    show.add_argument("--agent", action="append", help="repeat in order of preference to find the first link")
    show.add_argument("--json", action="store_true")
    options = parser.parse_args(args)
    agents = getattr(options, "agent", None) or [os.environ.get("PASEO_AGENT_ID", "").strip()]
    if not all(map(identifier, agents)):
        raise ValueError("Set PASEO_AGENT_ID or use de bet show --agent ID.")
    cwd = Path.cwd()
    trees = load_watcher(plugin_root).registered_worktrees(str(cwd))
    root = Path(trees[0]) if trees else cwd
    if not identifier(root.name):
        raise ValueError("Expected a project folder name.")
    card = getattr(options, "card", None)
    if options.verb == "work":
        if not identifier(card):
            raise ValueError("Expected a card id.")
        bet_on(root, card)
    current = link(root.name, agents, options.verb, card)
    if options.verb != "show":
        print(f"Linked to {current}." if current else "No bet linked.")
        return 0
    result = describe(root, current)
    if options.json:
        print(json.dumps(result))
    else:
        print((f"{current} · " if current else "") + (result["line"] or result["message"]))
    return 0

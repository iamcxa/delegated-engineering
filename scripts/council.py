#!/usr/bin/env python3
"""The council's fixed rules: which members sit, and what their answers rule.

  council.py classify <card>   from the card's `risk`, `places`, `undo` and `options` fields: prints `simple` or
                               `complex`, then one line per member (provider, model, reasoning, mode); exit 2 when a field
                               is missing or unreadable
  council.py tally <card>      from the `## Members` lines: prints `ruled <option>` or `his <recommended option or
                               -> <reason>`; exit 2 when class seats or replacements are invalid (record an unavailable
                               seat as `out — <why>`; votes must come from at least two model families), or an
                               answer names no option of the card or no PROTOCOL item that keeps it his. A key seat
                               may hand a ruling back on dissent or by naming a PROTOCOL item, but does not vote
  council.py facts <card>      runs each `premise` block of `## Premises tried` again in the project root and writes
                               `## Facts`, one `holds` or `contradicted` line per premise; exit 1 when one is
                               contradicted, 2 when the card has no question or a premise block has no `$ ` command
  council.py brief <card>     the whole prompt one member answers from in one turn: the member skill's steps, the
                               card's `## Question`, `## Premises tried` and `## Facts`, every question he answered in
                               Progress in this repository, the plugin's OUTCOMES.md and PROTOCOL.md, and the project's
                               accepted ADRs; exit 2 when the card has no question
"""
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from typing import Iterator, Literal, Optional, cast

sys.path.insert(0, str(Path(__file__).resolve().parent))
from workflow_check import FrontmatterValue, frontmatter  # noqa: E402  (one reader for every page and card; no YAML library)

PLUGIN = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PLUGIN / "bin"))
from de_dispatch import Level, Models, PROVIDERS, Seat, effective_level  # noqa: E402
from de_pages import Cost, project_cost  # noqa: E402

TABLE = PLUGIN / "MODELS.md"
CouncilClass = Literal["simple", "complex"]
CLASS_LEVEL: dict[CouncilClass, Level] = {"simple": "simple", "complex": "complex"}


# see docs/adr/0005-per-project-cost-level.md
def seated(kind: CouncilClass, cost: Cost = "standard") -> list[Seat]:
    models = Models(TABLE)
    return [models.resolve(CLASS_LEVEL[kind], family, "council", cost=cost) for family in PROVIDERS]


ITEM = r"(?:PROTOCOL[ \t]*)?(H[1-5]|3|4|5|8|11)\b"
BULLET = re.compile(r"^[ \t]*[-*+](?:[ \t]|$)")
MEMBER = re.compile(r"^[ \t]*[-*][ \t]+`?([\w.-]+)`?[ \t]+\((\w+)\)"
                    r"(?:[ \t]+for[ \t]+`?([\w.-]+)`?)?:[ \t]*`?(.*?)`?[ \t]*$")
KEY_SEAT = re.compile(r"^[ \t]*[-*][ \t]+key[ \t]+([\w.-]+(?::[\w.-]+)*):[ \t]*"
                      rf"(?:(?:his[ \t]+{ITEM}[ \t]*:[ \t]*)?([A-Z])|out)"
                      r"[ \t]*(?:—|-)[ \t]*(\S.*?)[ \t]*$")
OUT = re.compile(r"^out\b[ \t]*(?:—|-)[ \t]*\S")
ANSWER = re.compile(rf"^(?:his[ \t]+{ITEM}[ \t]*:[ \t]*([A-Z])|([A-Z]))\b[ \t]*(?:—|-|$)")
OPTION = re.compile(r"^[ \t]*[-*][ \t]+(?:\*\*)?([A-Z])[.)]", re.M)


def fields(text: str) -> dict[str, FrontmatterValue]:
    return frontmatter(text) or {}


def classify(text: str) -> Optional[CouncilClass]:
    """`complex` when any holds: a risk surface or an ADR in force is touched; two or more places; hard to undo;
    three or more options. `simple` otherwise. None when a field is missing or unreadable."""
    f = fields(text)
    risk, undo = str(f.get("risk", "")).lower(), str(f.get("undo", "")).lower()
    places, options = f.get("places"), f.get("options")
    risk = {"true": "yes", "false": "no"}.get(risk, risk)
    if risk not in ("yes", "no") or undo not in ("easy", "hard"):
        return None
    risk = cast(Literal["yes", "no"], risk)
    undo = cast(Literal["easy", "hard"], undo)
    if type(places) is not int or type(options) is not int or places < 1 or options < 2:
        return None
    return "complex" if risk == "yes" or places >= 2 or undo == "hard" or options >= 3 else "simple"


# A closing fence is the opening one's character, at least as many times (CommonMark).
FENCE = r"^[ \t]*((`|~)\2{2,}).*?^[ \t]*\1\2*[ \t]*$"


def section(text: str, name: str, fences: bool = False) -> str:
    """A section's text; headings inside a fenced block never count. With `fences`, the fenced blocks are kept."""
    if not fences:
        match = re.search(rf"^## {name}\n(.*?)(?=^## |\Z)", unfenced(text), re.S | re.M)
        return match.group(1) if match else ""
    masked = re.sub(FENCE, lambda block: re.sub(r"[^\n]", " ", block.group(0)), text, flags=re.S | re.M)
    match = re.search(rf"^## {name}\n(.*?)(?=^## |\Z)", masked, re.S | re.M)
    return text[match.start(1):match.end(1)] if match else ""


def unfenced(text: str) -> str:
    return re.sub(FENCE, "", text, flags=re.S | re.M)


def tally(text: str, cost: Cost = "standard") -> tuple[Optional[str], str]:
    """(result, why it cannot be read). Each member answers an option of the card, or `his <item>: <option>`, the
    option it would recommend to him. An `out — <why>` seat does not vote; its replacement may vote instead.
    Votes must come from at least two model families. Any `his` hands the question to him with the
    most recommended option; two on one option rule it; all different options hand it to him."""
    kind = classify(text)
    if kind is None:
        return None, "the card's classifier fields are missing or unreadable"
    try:
        sitting = seated(kind, cost)
    except ValueError as error:
        return None, str(error)
    options = set(cast(list[str], OPTION.findall(section(text, "Question"))))
    want = {model: (family, reasoning) for family, model, reasoning in sitting}
    answers: list[tuple[str, str, str, str]] = []
    key_seat: Optional[tuple[str, Optional[str], Optional[str], str]] = None
    for line in section(text, "Members").splitlines():
        if not BULLET.match(line):
            continue
        key = KEY_SEAT.fullmatch(line)
        if key:
            if key_seat is not None:
                return None, "## Members may name only one key seat"
            agent_type, item, option, reason = cast(tuple[str, Optional[str], Optional[str], str], key.groups())
            if option is not None and option not in options:
                return None, f"key seat {agent_type}: option {option} is not on the card (it has {', '.join(sorted(options)) or 'none'})"
            key_seat = agent_type, item, option, reason
            continue
        member = MEMBER.fullmatch(line)
        if not member:
            return None, f"invalid ## Members line: {line.strip()}"
        answers.append(cast(tuple[str, str, str, str], member.groups(default="")))
    if sorted(m for m, _, replaced, _ in answers if not replaced) != sorted(want):
        return None, f"the members must be exactly {', '.join(sorted(want))}, once each"
    unfilled = {model for model, _, replaced, answer in answers if not replaced and OUT.match(answer)}
    used = set(want)
    if any(replaced for _, _, replaced, _ in answers):
        other: CouncilClass = "complex" if kind == "simple" else "simple"
        level = effective_level(CLASS_LEVEL[other], "council", cost)
        try:
            alternates = {model: (family, reasoning) for family, model, reasoning in seated(other, cost)}
        except ValueError as error:
            return None, str(error)
    choices, his = [], []
    voting_families = set()
    for model, reasoning, replaced, answer in answers:
        if replaced:
            if replaced not in unfilled:
                return None, f"{model} must replace an unfilled seat recorded out; {replaced} is not one"
            if model in used:
                return None, f"{model} is already sitting"
            if model not in alternates:
                return None, f"{model} is not in the {level} row of {TABLE.name}"
            family, expected = alternates[model]
            if family == want[replaced][0]:
                return None, f"{model} is of the same family as {replaced}"
            if reasoning != expected:
                return None, f"{model} sat at {reasoning}; the {level} row seats it at {expected}"
            used.add(model)
        else:
            family, expected = want[model]
            if reasoning != expected:
                return None, f"{model} sat at {reasoning}; the {kind} class seats it at {expected}"
        if OUT.match(answer):
            continue
        if replaced:
            unfilled.remove(replaced)
        parsed = ANSWER.match(answer)
        if not parsed:
            return None, f"{model}: an answer is an option letter, or `his <PROTOCOL item>: <option>`"
        item, recommended, choice = cast(tuple[Optional[str], Optional[str], Optional[str]], parsed.groups())
        option = recommended or choice
        if option not in options:
            return None, f"{model}: option {option} is not on the card (it has {', '.join(sorted(options)) or 'none'})"
        choices.append(option)
        voting_families.add(family)
        if item:
            his.append(f"{model} names PROTOCOL {item}")
    if len(choices) < 2:
        return None, "a council needs at least two votes; a seat not voting must be recorded `out — <why>`"
    if len(voting_families) < 2:
        return None, "a council needs votes from at least two model families"
    best = max(sorted(set(choices)), key=choices.count)
    verdict: Literal["his", "ruled"]
    if his:
        verdict, detail = "his", "; ".join(his)
    elif choices.count(best) >= 2:
        verdict, detail = "ruled", ""
    else:
        best = choices[0]
        verdict = "his"
        detail = ("the two members chose different options" if len(choices) == 2
                  else "the three members chose three different options")
    if key_seat:
        agent_type, item, option, reason = key_seat
        note = ""
        if option is None:
            note = f"key seat {agent_type} is out — {reason}"
        elif item:
            verdict, note = "his", f"key seat {agent_type} names PROTOCOL {item} and answers {option} — {reason}"
        elif option != best:
            verdict, note = "his", f"key seat {agent_type} answers {option} — {reason}"
        if note:
            detail = f"{detail}; {note}" if detail else note
    return f"{verdict} {best}" + (f": {detail}" if detail else ""), ""


PREMISE = re.compile(r"^[ \t]*((`|~)\2{2,})[ \t]*premise[ \t]*\n(.*?)^[ \t]*\1\2*[ \t]*$", re.S | re.M)


def project_root(card: Path) -> Path:
    root = card.resolve().parent
    while root != root.parent and not (root / "docs/council/README.md").is_file():
        root = root.parent
    return root


def premises(text: str) -> Optional[list[tuple[str, str]]]:
    """(command, output) per `premise` block: its first line is `$ <command>`, the rest what it printed."""
    found = []
    for match in PREMISE.finditer(section(text, "Premises tried", fences=True)):
        first, _, output = match.group(3).partition("\n")
        if not first.startswith("$ ") or not first[2:].strip():
            return None
        found.append((first[2:].strip(), output))
    return found


def printed(output: bytes) -> bytes:
    """A fenced block cannot hold a final newline, so only those are ignored; every other byte must match."""
    return output.rstrip(b"\n")


def facts(card: Path) -> Optional[tuple[str, int]]:
    """Runs every premise again; returns (the `## Facts` body, how many contradicted), or None when unreadable."""
    text = card.read_bytes().decode()  # not read_text: it would turn a recorded CRLF into LF
    found = premises(text)
    if not section(text, "Question").strip() or found is None:
        return None
    lines, contradicted = [], 0
    for command, output in found:
        try:
            now = subprocess.run(["bash", "-c", command], cwd=project_root(card), stdout=subprocess.PIPE,
                                 stderr=subprocess.STDOUT, timeout=120).stdout
        except subprocess.TimeoutExpired:
            now = b"(timed out after 120 seconds)"
        if printed(now) == printed(output.encode()):
            lines.append(f"- holds: `{command}`")
        else:
            contradicted += 1
            lines.append(f"- contradicted: `{command}` now prints:\n\n```text\n{printed(now).decode(errors='replace')}\n```")
    lines.append(f"\nfacts: {len(found) - contradicted} holds, {contradicted} contradicted")
    return "\n".join(lines) + "\n", contradicted


def write_facts(card: Path, body: str) -> None:
    text = card.read_text()
    masked = re.sub(FENCE, lambda block: re.sub(r"[^\n]", " ", block.group(0)), text, flags=re.S | re.M)
    match = re.search(r"^## Facts\n(.*?)(?=^## |\Z)", masked, re.S | re.M)
    if match:
        text = text[:match.start(1)] + "\n" + body + "\n" + text[match.end(1):]
    else:
        text = text.rstrip("\n") + "\n\n## Facts\n\n" + body
    card.write_text(text)


def progress_files(root: Path) -> Iterator[tuple[str, Path]]:
    """The Progress plugin's record of each worktree of this repository: one folder per worktree, named for the
    worktree's real path (`<name>-<first 8 of its sha1>`) under ~/.local/state/paseo-progress."""
    listed = subprocess.run(["git", "-C", str(root), "worktree", "list", "--porcelain"], capture_output=True, text=True)
    trees = [line[9:] for line in listed.stdout.splitlines() if line.startswith("worktree ")] or [str(root)]
    for tree in trees:
        real = str(Path(tree).resolve())
        folder = f"{Path(real).name}-{hashlib.sha1(real.encode()).hexdigest()[:8]}"
        yield Path(real).name, Path.home() / ".local/state/paseo-progress" / folder / "progress.jsonl"


def answered(root: Path) -> str:
    """Every question he answered in Progress in this repository, in his words, none selected out."""
    lines = []
    for name, path in progress_files(root):
        try:
            raw = path.read_text().splitlines()
        except OSError:
            continue
        events: list[dict[str, object]] = []
        for line in raw:
            try:
                decoded: object = json.loads(line)
            except ValueError:
                continue
            if isinstance(decoded, dict):
                events.append(cast(dict[str, object], decoded))
        asked: dict[tuple[Optional[str], str], dict[str, object]] = {}
        answers: dict[tuple[Optional[str], str], tuple[dict[str, object], dict[str, object]]] = {}
        for event in events:  # in order, so an answer pairs with the wording it was given to
            ws, qid = event.get("ws"), event.get("id")
            if not isinstance(qid, str):
                continue
            # Each workspace numbers its own questions; one asked with no workspace is shared by all of them.
            key = (ws if isinstance(ws, str) else None, qid)
            known = key if key in asked else (None, qid)
            kind = event.get("type")
            if kind == "question.ask":
                asked[key] = dict(event)
            elif kind == "question.update" and known in asked:
                asked[known].update({k: event[k] for k in ("title", "question") if k in event})
            elif kind == "question.answer":
                answers[key] = (event, dict(asked.get(known, {})))
        for (_, qid), (answer, ask) in answers.items():
            choice = str(answer.get("choice", ""))
            options = cast(list[object], value) if isinstance(value := ask.get("options"), list) else []
            option = cast(Optional[dict[str, object]],
                          next((o for o in options if isinstance(o, dict) and o.get("letter") == choice), None))
            picked = f"{choice} ({option.get('label')}: {option.get('consequence')})" if option else choice
            words = f' His words: "{answer["words"]}"' if answer.get("words") else ""
            lines.append(f"- {name} {qid} {ask.get('title', '')}: {ask.get('question', '')} He chose {picked}.{words}")
    return "\n".join(lines) or "(no answered question found)"


def brief(card: Path) -> Optional[str]:
    """The one prompt a member answers from, so it needs no file, command or tool."""
    text = card.read_text()
    question = section(text, "Question", fences=True).strip()
    if not question:
        return None
    root = project_root(card)
    member = (PLUGIN / "workflows/council/skills/council-member/SKILL.md").read_text().split("---", 2)[2]
    member = "\n".join(line for line in member.splitlines() if not line.startswith("Protocol:"))
    parts = [member.strip(), "This is analysis only. Do NOT edit, create, or delete any files. Do NOT write code. "
             "Do not open files, run commands or call tools: everything you need is below.",
             "## Question\n\n" + question, "## Premises tried\n\n" + (section(text, "Premises tried", fences=True).strip() or "(none)"),
             "## Facts\n\n" + (section(text, "Facts", fences=True).strip() or "(none)"),
             "## His answered questions\n\n" + answered(root)]
    for name in ("OUTCOMES.md", "PROTOCOL.md"):
        parts.append(f"## {name}\n\n" + (PLUGIN / name).read_text().strip())
    for adr in sorted((root / "docs/adr").glob("[0-9]*.md")):
        body = adr.read_text()
        status = section(body, "Status").strip().splitlines()
        if status and status[0].strip().lower().startswith("accepted"):
            parts.append(f"## ADR docs/adr/{adr.name}\n\n" + body.strip())
    return "\n\n".join(parts) + "\n"


def main(argv: list[str]) -> int:
    if argv[1:] == ["guard"]:  # hooks loaded from an older version still call this; exit 2 would refuse their call
        return 0
    if len(argv) != 3 or argv[1] not in ("classify", "tally", "brief", "facts"):
        print(__doc__.strip())
        return 2
    action = cast(Literal["classify", "tally", "brief", "facts"], argv[1])
    try:
        text = Path(argv[2]).read_text()
    except OSError as error:
        print(f"cannot read {argv[2]}: {error}")
        return 2
    if action == "facts":
        fact_result = facts(Path(argv[2]))
        if fact_result is None:
            print("the card has no `## Question`, or a `premise` block does not start with `$ <command>`")
            return 2
        write_facts(Path(argv[2]), fact_result[0])
        print(fact_result[0].splitlines()[-1])
        return 1 if fact_result[1] else 0
    if action == "brief":
        prompt = brief(Path(argv[2]))
        if prompt is None:
            print("the card has no `## Question`")
            return 2
        print(prompt, end="")
        return 0
    try:
        cost = project_cost(project_root(Path(argv[2])))
    except (OSError, ValueError) as error:
        print(error)
        return 2
    if action == "classify":
        kind = classify(text)
        if kind is None:
            print("missing or unreadable: risk (yes|no), places (1 or more), undo (easy|hard), options (2 or more)")
            return 2
        print(kind)
        try:
            sitting = seated(kind, cost)
        except ValueError as error:
            print(error)
            return 2
        for provider, model, reasoning in sitting:
            print(f"{provider} {model} {reasoning} auto")
        return 0
    result, why = tally(text, cost)
    print(result or why)
    return 0 if result else 2


if __name__ == "__main__":
    sys.exit(main(sys.argv))

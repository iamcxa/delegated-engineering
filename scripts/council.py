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
  council.py guard             a host hook: one tool call as JSON on stdin; in a project that adopted the council
                               workflow (`docs/council/README.md`), exit 2 refuses a question to him through
                               `paseo-progress question ask`, the Progress question tool or the Progress tool's
                               `question ask` arguments unless its background
                               carries `Council: docs/council/<slug>.md` (read from the split-root state checkout
                               `docs/council/.spacedock-state/` when not beside the page) naming a finished card whose `verdict:`
                               and tally both say `his`, or whose `verdict: unavailable` gives a reason under
                               `## Ruling`, or `His: <PROTOCOL item>` naming H1 to H5, 3, 4, 5 or 11.
                               Also refuses a Bash close `spacedock merge guard <slug> --verdict passed [--workflow-dir
                               <dir>]` of a dev task (its workflow page names stage `learn`) unless `de check handoff`
                               on its card prints `ok`; any other form of that command it cannot read is refused too
"""
import hashlib
import json
import re
import shlex
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from workflow_check import frontmatter  # noqa: E402  (one reader for every page and card; no YAML library)

PLUGIN = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PLUGIN / "bin"))
from de_dispatch import Models, PROVIDERS, effective_level  # noqa: E402
from de_pages import project_cost  # noqa: E402

TABLE = PLUGIN / "MODELS.md"
CLASS_LEVEL = {"simple": "medium", "complex": "complex"}


# see docs/adr/0005-per-project-cost-level.md
def seated(kind, cost="standard"):
    models = Models(TABLE)
    return [models.resolve(CLASS_LEVEL[kind], family, "council", cost=cost) for family in PROVIDERS]


ITEM = r"(?:PROTOCOL[ \t]*)?(H[1-5]|3|4|5|11)\b"
BULLET = re.compile(r"^[ \t]*[-*+](?:[ \t]|$)")
MEMBER = re.compile(r"^[ \t]*[-*][ \t]+`?([\w.-]+)`?[ \t]+\((\w+)\)"
                    r"(?:[ \t]+for[ \t]+`?([\w.-]+)`?)?:[ \t]*`?(.*?)`?[ \t]*$")
KEY_SEAT = re.compile(r"^[ \t]*[-*][ \t]+key[ \t]+([\w.-]+(?::[\w.-]+)*):[ \t]*"
                      rf"(?:(?:his[ \t]+{ITEM}[ \t]*:[ \t]*)?([A-Z])|out)"
                      r"[ \t]*(?:—|-)[ \t]*(\S.*?)[ \t]*$")
OUT = re.compile(r"^out\b[ \t]*(?:—|-)[ \t]*\S")
ANSWER = re.compile(rf"^(?:his[ \t]+{ITEM}[ \t]*:[ \t]*([A-Z])|([A-Z]))\b[ \t]*(?:—|-|$)")
OPTION = re.compile(r"^[ \t]*[-*][ \t]+(?:\*\*)?([A-Z])[.)]", re.M)


def fields(text):
    return frontmatter(text) or {}


def classify(text):
    """`complex` when any holds: a risk surface or an ADR in force is touched; two or more places; hard to undo;
    three or more options. `simple` otherwise. None when a field is missing or unreadable."""
    f = fields(text)
    risk, undo = str(f.get("risk", "")).lower(), str(f.get("undo", "")).lower()
    places, options = f.get("places"), f.get("options")
    risk = {"true": "yes", "false": "no"}.get(risk, risk)
    if risk not in ("yes", "no") or undo not in ("easy", "hard"):
        return None
    if any(isinstance(n, bool) or not isinstance(n, int) for n in (places, options)) or places < 1 or options < 2:
        return None
    return "complex" if risk == "yes" or places >= 2 or undo == "hard" or options >= 3 else "simple"


# A closing fence is the opening one's character, at least as many times (CommonMark).
FENCE = r"^[ \t]*((`|~)\2{2,}).*?^[ \t]*\1\2*[ \t]*$"


def section(text, name, fences=False):
    """A section's text; headings inside a fenced block never count. With `fences`, the fenced blocks are kept."""
    if not fences:
        match = re.search(rf"^## {name}\n(.*?)(?=^## |\Z)", unfenced(text), re.S | re.M)
        return match.group(1) if match else ""
    masked = re.sub(FENCE, lambda block: re.sub(r"[^\n]", " ", block.group(0)), text, flags=re.S | re.M)
    match = re.search(rf"^## {name}\n(.*?)(?=^## |\Z)", masked, re.S | re.M)
    return text[match.start(1):match.end(1)] if match else ""


def unfenced(text):
    return re.sub(FENCE, "", text, flags=re.S | re.M)


def tally(text, cost="standard"):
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
    options = set(OPTION.findall(section(text, "Question")))
    want = {model: (family, reasoning) for family, model, reasoning in sitting}
    answers, key_seat = [], None
    for line in section(text, "Members").splitlines():
        if not BULLET.match(line):
            continue
        key = KEY_SEAT.fullmatch(line)
        if key:
            if key_seat is not None:
                return None, "## Members may name only one key seat"
            agent_type, item, option, reason = key.groups()
            if option is not None and option not in options:
                return None, f"key seat {agent_type}: option {option} is not on the card (it has {', '.join(sorted(options)) or 'none'})"
            key_seat = agent_type, item, option, reason
            continue
        member = MEMBER.fullmatch(line)
        if not member:
            return None, f"invalid ## Members line: {line.strip()}"
        answers.append(member.groups(default=""))
    if sorted(m for m, _, replaced, _ in answers if not replaced) != sorted(want):
        return None, f"the members must be exactly {', '.join(sorted(want))}, once each"
    unfilled = {model for model, _, replaced, answer in answers if not replaced and OUT.match(answer)}
    used = set(want)
    if any(replaced for _, _, replaced, _ in answers):
        other = "complex" if kind == "simple" else "simple"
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
        item, recommended, choice = parsed.groups()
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


QUESTION_TOOL = "mcp__paseo__progress_question_ask"
PROGRESS_TOOL = "mcp__paseo__paseo_progress"
COUNCIL_REF = re.compile(r"(?<![\w-])Council:[ \t]*`?(docs/council/[\w-]+\.md)(?![\w.])`?")
HIS_REF = re.compile(rf"(?<![\w-])His:[ \t]*{ITEM}")
ASK = re.compile(r"(?:^|[;&|(\n])[ \t]*(?:[\w]+=\S*[ \t]+)*(?:\S*/)?(?:paseo-progress|\$\{?\w+\}?)[ \t]+question[ \t]+ask\b")


def background(call):
    """The background of a question to him in this tool call; None when the call asks him nothing."""
    tool, given = call.get("tool_name", ""), call.get("tool_input") or {}
    if tool == QUESTION_TOOL:
        return str(given.get("background") or "")
    if tool == PROGRESS_TOOL:
        args = given.get("args")
        if not isinstance(args, list) or [str(a) for a in args[:2]] != ["question", "ask"] or "--help" in args:
            return None
        return option_value([str(a) for a in args], "--background")
    command = given.get("command") if tool == "Bash" else None
    if not isinstance(command, str):
        return None
    flat = command.replace("\\\n", " ")
    if not ASK.search(re.sub(r"[\"']", "", flat)) or re.search(r"(?:^|\s)(?:--help|-h)(?:\s|$)", flat):
        return None
    try:
        words = shlex.split(flat, comments=True)
    except ValueError:
        return ""
    return option_value(words, "--background")


def option_value(words, flag):
    for i, word in enumerate(words):
        if word == flag and i + 1 < len(words):
            return words[i + 1]
        if word.startswith(flag + "="):
            return word.split("=", 1)[1]
    return ""


def card_hands_back(card):
    """'' when the card is a finished council that hands the question to him; otherwise why not."""
    try:
        body = card.read_text()
    except (OSError, UnicodeDecodeError) as error:
        return f"cannot read the card ({type(error).__name__})"
    try:
        cost = project_cost(project_root(card))
    except (OSError, ValueError) as error:
        return str(error)
    f = fields(body)
    if f.get("status") != "done":
        return "the council is not finished (`status: done`)"
    if f.get("verdict") == "unavailable":
        return "" if section(body, "Ruling").strip() else "`verdict: unavailable` with no reason under `## Ruling`"
    result, why = tally(body, cost)
    if not result:
        return why
    if f.get("verdict") != "his" or not result.startswith("his "):
        return f"its tally is `{result}` and its `verdict:` is `{f.get('verdict')}`; both must say his"
    return ""


PREMISE = re.compile(r"^[ \t]*((`|~)\2{2,})[ \t]*premise[ \t]*\n(.*?)^[ \t]*\1\2*[ \t]*$", re.S | re.M)


def project_root(card):
    root = card.resolve().parent
    while root != root.parent and not (root / "docs/council/README.md").is_file():
        root = root.parent
    return root


def premises(text):
    """(command, output) per `premise` block: its first line is `$ <command>`, the rest what it printed."""
    found = []
    for match in PREMISE.finditer(section(text, "Premises tried", fences=True)):
        first, _, output = match.group(3).partition("\n")
        if not first.startswith("$ ") or not first[2:].strip():
            return None
        found.append((first[2:].strip(), output))
    return found


def printed(output):
    """A fenced block cannot hold a final newline, so only those are ignored; every other byte must match."""
    return output.rstrip(b"\n")


def facts(card):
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


def write_facts(card, body):
    text = card.read_text()
    masked = re.sub(FENCE, lambda block: re.sub(r"[^\n]", " ", block.group(0)), text, flags=re.S | re.M)
    match = re.search(r"^## Facts\n(.*?)(?=^## |\Z)", masked, re.S | re.M)
    if match:
        text = text[:match.start(1)] + "\n" + body + "\n" + text[match.end(1):]
    else:
        text = text.rstrip("\n") + "\n\n## Facts\n\n" + body
    card.write_text(text)


def progress_files(root):
    """The Progress plugin's record of each worktree of this repository: one folder per worktree, named for the
    worktree's real path (`<name>-<first 8 of its sha1>`) under ~/.local/state/paseo-progress."""
    listed = subprocess.run(["git", "-C", str(root), "worktree", "list", "--porcelain"], capture_output=True, text=True)
    trees = [line[9:] for line in listed.stdout.splitlines() if line.startswith("worktree ")] or [str(root)]
    for tree in trees:
        real = str(Path(tree).resolve())
        folder = f"{Path(real).name}-{hashlib.sha1(real.encode()).hexdigest()[:8]}"
        yield Path(real).name, Path.home() / ".local/state/paseo-progress" / folder / "progress.jsonl"


def answered(root):
    """Every question he answered in Progress in this repository, in his words, none selected out."""
    lines = []
    for name, path in progress_files(root):
        try:
            raw = path.read_text().splitlines()
        except OSError:
            continue
        events = []
        for line in raw:
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if isinstance(event, dict):
                events.append(event)
        asked, answers = {}, {}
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
            options = ask.get("options") if isinstance(ask.get("options"), list) else []
            option = next((o for o in options if isinstance(o, dict) and o.get("letter") == choice), None)
            picked = f"{choice} ({option.get('label')}: {option.get('consequence')})" if option else choice
            words = f' His words: "{answer["words"]}"' if answer.get("words") else ""
            lines.append(f"- {name} {qid} {ask.get('title', '')}: {ask.get('question', '')} He chose {picked}.{words}")
    return "\n".join(lines) or "(no answered question found)"


def brief(card):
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


def find_card(cwd, root, ref):
    """The card a reference names: the split-root state checkout first, in this checkout and then in the main
    checkout (a linked worktree has no state clone of its own), then beside the page."""
    common = subprocess.run(["git", "-C", str(cwd), "rev-parse", "--path-format=absolute", "--git-common-dir"],
                            capture_output=True, text=True)
    main_root = Path(common.stdout.strip()).parent if common.returncode == 0 else root
    given = Path(ref)
    for base in (root, main_root):
        state = base / given.parent / ".spacedock-state" / given.name
        if state.is_file():
            return state
    return root / given


MERGE_GUARD = re.compile(r"\bmerge\s+guard\b")  # loose, on the command with quotes removed: any mention counts
SLUG = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*")
OPERATOR = re.compile(r"[;&|()<>]+")


def merge_guard_calls(command):
    """(calls, changes_dir): the words after `spacedock merge guard` of each call in plain command position (the line
    start or after a shell operator), and whether a `cd`, `pushd` or `popd` starts a segment. A redirect such as `2>&1`
    is not an argument."""
    flat = command.replace("\\\n", " ").replace("\n", " ; ")
    lexer = shlex.shlex(flat, posix=True, punctuation_chars=True)
    lexer.whitespace_split = True
    lexer.commenters = "#"
    words = list(lexer)
    calls, start, changes_dir = [], True, False
    for i, word in enumerate(words):
        if OPERATOR.fullmatch(word):
            start = True
            continue
        if start and word in ("cd", "pushd", "popd"):
            changes_dir = True
        if start and Path(word).name == "spacedock" and words[i + 1:i + 3] == ["merge", "guard"]:
            end = i + 3
            while end < len(words) and not OPERATOR.fullmatch(words[end]):
                end += 1
            args = words[i + 3:end]
            if end < len(words) and re.search(r"[<>]", words[end]) and args and args[-1].isdigit():
                args = args[:-1]  # the file descriptor of `2>&1`
            calls.append(args)
        start = False
    return calls, changes_dir


def close_form(args):
    """(slug, verdict, rework, workflow dir) of a `merge guard` call, or None for help. Raises ValueError for any
    form other than the one the contract names (`<slug> --verdict <v> [--workflow-dir <dir>]`, `--rework` too)."""
    if any(a in ("-h", "--help") for a in args):
        return None
    if not args or not SLUG.fullmatch(args[0]):
        raise ValueError(f"no plain task slug in `{' '.join(args)}`")
    verdict = wd = None
    rework, seen, i, rest = False, set(), 0, args[1:]
    while i < len(rest):
        flag = rest[i]
        if flag == "--rework":
            rework, i = True, i + 1
        elif flag in ("--verdict", "--workflow-dir") and i + 1 < len(rest) and flag not in seen:
            seen.add(flag)
            if flag == "--verdict":
                verdict = rest[i + 1]
            else:
                wd = rest[i + 1]
            i += 2
        else:
            raise ValueError(f"`{flag}` is not a form the close check reads")
    return args[0], verdict, rework, wd


def workflow_dirs(cwd, given):
    """The workflow folder as the hook's cwd names it, then the same folder in the main checkout, where the
    split-root state checkout lives."""
    top = subprocess.run(["git", "-C", str(cwd), "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    root = Path(top.stdout.strip()) if top.returncode == 0 else cwd
    wd = (cwd / given).resolve()
    dirs = [wd]
    common = subprocess.run(["git", "-C", str(cwd), "rev-parse", "--path-format=absolute", "--git-common-dir"],
                            capture_output=True, text=True)
    if common.returncode == 0:
        try:
            dirs.append(Path(common.stdout.strip()).parent / wd.relative_to(root.resolve()))
        except ValueError:
            pass
    return dirs


def close_card(cwd, given, slug):
    """(card, ''): the task's card to check; (None, ''): not the dev workflow, so not checked; (None, why): refused.
    The workflow folder is the main checkout's when it holds the state checkout, the one spacedock closes against, so
    a card or page a worktree copies cannot stand in for it."""
    dirs = workflow_dirs(cwd, given)
    state = [d for d in reversed(dirs) if (d / ".spacedock-state").is_dir()]
    wd = state[0] if state else dirs[0]
    page = wd / "README.md"
    if not page.is_file():
        return None, f"no workflow page at {page}, so the close cannot be checked"
    data = frontmatter(page.read_text(encoding="utf-8"))
    stages = data.get("stages") if isinstance(data, dict) else None
    names = stages.get("states") if isinstance(stages, dict) else None
    if not isinstance(names, list):
        return None, f"the workflow page at {page} has no readable stage list, so the close cannot be checked"
    if "learn" not in [s.get("name") for s in names if isinstance(s, dict)]:
        return None, ""
    base = wd / ".spacedock-state" if state else wd
    for card in (base / f"{slug}.md", base / "_archive" / f"{slug}.md"):
        if card.is_file():
            return card, ""
    return None, f"{slug}: no task card under {given}, so the close cannot be checked"


def close_refusal(args, call, changes_dir=False):
    """None when the call may pass; otherwise (2, why)."""
    form = close_form(args)
    if form is None:
        return None
    slug, verdict, rework, given = form
    if rework or verdict != "passed":
        return None  # a rejection or a rework is not the close this check holds
    if changes_dir:
        return 2, (f"closing {slug} is refused: the command changes directory before it, so the handoff check would read "
                   "another folder than spacedock closes. Run the close from its own command.")
    cwd = Path(call.get("cwd") or ".").resolve()
    card, why = close_card(cwd, given or "docs/dev", slug)
    if why:
        return 2, why
    if card is None:
        return None
    run = subprocess.run([sys.executable, "-B", str(PLUGIN / "bin/de"), "check", "handoff", str(card)],
                         capture_output=True, text=True, timeout=60)
    if run.returncode == 0 and run.stdout.strip() == "ok":
        return None
    said = run.stdout.strip() or run.stderr.strip() or f"exit {run.returncode}"
    return 2, (f"closing {slug} is refused: its scope owes a handoff that no one else has run. `de check handoff` says:\n"
               f"{said}\nNext step: record `Ran: direction|outcome | <who ran it, not its builder> | <path>` on the card, "
               "outside `## Scope`, then close again.")


def close_guard(call):
    """(2, why) when a Bash call closes a task whose handoff check does not print ok; (0, '') otherwise. Any failure
    to read such a close is a refusal, never a pass."""
    command = (call.get("tool_input") or {}).get("command") if call.get("tool_name") == "Bash" else None
    if not isinstance(command, str):
        return 0, ""
    bare = re.sub(r"[\"']", "", command.replace("\\\n", " "))
    mentions = len(MERGE_GUARD.findall(bare))
    if not mentions:
        return 0, ""
    try:
        calls, changes_dir = merge_guard_calls(command)
    except ValueError:
        return 2, "a `merge guard` in this command cannot be read (unbalanced quotes), so it was refused"
    if len(calls) != mentions:
        return 2, ("a `merge guard` in this command is not the plain `spacedock merge guard` form the close check reads "
                   "(a wrapper, a variable, a quoted or `-c` string); it was refused")
    for args in calls:
        try:
            refusal = close_refusal(args, call, changes_dir)
        except Exception as error:
            return 2, f"the close `spacedock merge guard {' '.join(args)}` cannot be checked ({type(error).__name__}: {error})"
        if refusal:
            return refusal
    return 0, ""


def guard(call):
    closing = close_guard(call)
    if closing[0]:
        return closing
    text = background(call)
    if text is None:
        return 0, ""
    cwd = Path(call.get("cwd") or ".").resolve()
    top = subprocess.run(["git", "-C", str(cwd), "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    root = Path(top.stdout.strip()) if top.returncode == 0 else cwd
    if not (root / "docs/council/README.md").is_file():
        return 0, ""
    if HIS_REF.search(text):
        return 0, ""
    ref = COUNCIL_REF.search(text)
    if ref:
        why = card_hands_back(find_card(cwd, root, ref.group(1)))
        if not why:
            return 0, ""
        return 2, f"{ref.group(1)}: {why}. A ruled question is not asked: act on its choice (delegated-engineering:council)."
    return 2, ("A question to him first goes through the council (delegated-engineering:council). Put "
               "`Council: docs/council/<slug>.md` (a finished card that tallies `his`) in its background, or "
               "`His: <PROTOCOL item>` (H1 to H5, 3, 4, 5 or 11) when PROTOCOL keeps it his.")


def main(argv):
    if argv[1:] == ["guard"]:
        try:
            code, why = guard(json.load(sys.stdin))
        except Exception as error:  # a guard that crashes shut would refuse every question, so it passes and says so
            print(f"council.py guard could not judge this call ({type(error).__name__}: {error}); it was let through",
                  file=sys.stderr)
            return 0
        if why:
            print(why, file=sys.stderr)
        return code
    if len(argv) != 3 or argv[1] not in ("classify", "tally", "brief", "facts"):
        print(__doc__.strip())
        return 2
    try:
        text = Path(argv[2]).read_text()
    except OSError as error:
        print(f"cannot read {argv[2]}: {error}")
        return 2
    if argv[1] == "facts":
        result = facts(Path(argv[2]))
        if result is None:
            print("the card has no `## Question`, or a `premise` block does not start with `$ <command>`")
            return 2
        write_facts(Path(argv[2]), result[0])
        print(result[0].splitlines()[-1])
        return 1 if result[1] else 0
    if argv[1] == "brief":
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
    if argv[1] == "classify":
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

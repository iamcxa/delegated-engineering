import decimal
import json
import math
import os
import re
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

HELP = """Usage: de flow <command>

  show [--json] [--keep-going] [workflow | root]  print every workflow's stages and lines, or one's
  add <name> [root]  write docs/<name>/README.md with stages start and done
  stage add <workflow> <stage> [--after <stage>] [root]  add a stage and its ### section
  set <workflow> <stage> [--description <text>] [--skill <name>[=<condition>]]... [--no-skills] [--gate | --no-gate] [root]  set a stage's description, skills and gate
  loop <workflow> <stage> ([--back-to <stage>] [--rounds <n>] [--on-limit ask|rethink|close-rejected] [--tell <text>] | --none) [root]  set a stage's loop fields and clauses, or remove them
  io <workflow> [--carries a,b] [--from who]... [--results A,B] [--hands-back text] [root]  set a workflow's input and output
  call <workflow> <stage> (--to <workflow> [--wait|--no-wait] [--on RESULT=stage|next]... [--with key=text]... [--no-with] | --none) [root]  set a stage's hand-off
  branch <workflow> <stage> --to <stage> --if <text> [root]  set the condition of the line from one stage to another
  check <workflow> [root]  print one line per problem, or ok
  route <workflow> <stage> [root]  print the results a stage may report and where each goes
  runs [<workflow>] [--json] [--root <path>]  print every open card: its stage, time in it, people, pull request and why it is stuck

[root] is the project folder that holds docs/ (default: the current folder). A workflow is the
page docs/<workflow>/README.md under it.

The show command reads docs/*/README.md under root and prints every
workflow that has a `stages:` block: its name and path, its stages in order with
their fields, and its lines (order, feedback-to, transition). It writes nothing.
An argument that is not a folder but names a page docs/<workflow>/README.md prints that
workflow alone.

  --json   print the same as data: {"workflows": [{"name", "path", "stages", "lines"}]}, with the
           input and output fields a page holds as further keys of its workflow; a stage
           with feedback-to whose section holds a `- **feedback-to:**` bullet also carries
           "tell", the sentence of that bullet, unless the bullet is the one `loop --back-to`
           writes when no --tell was given or the stage stores a `tell:` field of its own, which
           is then printed as it is
  --keep-going   a page the reader refuses, or cannot open or decode, does not stop the listing: the
           other workflows are printed, that page's line goes to stderr (with --json it is listed instead as
           "unreadable": [{"path", "line"}]) and the exit code is 0; with --json a stage's
           "tell" is then only that sentence, never a `tell:` field the stage stores itself

The set command sets each field it is given and leaves the others. --description: one line saying
what the stage does. --skill, once per skill and in order, states the stage's whole list of skills;
<name>=<condition> adds the condition under which that skill is used; --no-skills removes the list.
--gate makes the stage wait for an approval before the card goes on; --no-gate removes that.

The loop command with --none removes the stage's feedback-to, rounds and on-limit, a tell field the
stage stores, and their clauses in the stage's section.

The io command sets each field it is given and leaves the others. --carries: the card fields a new
card must have. --from, once per opener: <workflow>/<stage>, person, any, or "outside: <name>".
--results: the result values a card can end with. --hands-back: what a card leaves when it ends.
--carries and --results take a comma list, "" for none.

The call command states a stage's whole hand-off each time: the stage opens a card in the --to
workflow. With --wait it holds until that card ends and reads its result; without it, or with
--no-wait, it is done once the card is opened. --on, only with --wait, says what a result does: next
goes on, the name of an earlier stage returns there. --with, once per input of the --to workflow,
states the whole of what the stage passes as key=text; --no-with removes it; with neither, what the
stage passes is left as it is. --none removes the hand-off and what it passes.

The branch command writes the label of a line the page already holds under transitions: the condition
under which a card goes from the stage to --to. It refuses a line the page does not hold.

The check command also reports a hand-off whose --to workflow does not exist; whose --to workflow
has a --from holding neither <workflow>/<stage> of the caller nor any; whose --on names a result
that is not in the --to workflow's --results; and which waits but leaves one of those --results
without an --on. It also reports a word in a stage's `results:` list that no field routes; an on-result
on a stage with no call that waits; and a result word or transition label with a line break.
Where a stage states `with:` and the --to page states `inputs:`, it reports each name that only one
of the two holds; a stage with no `with:` is not checked for this. Where a page states one thing
twice (`on:` and input-from, `inputs:` and input-carries, `outputs:` and output-results or
output-hands-back), it reports a pair that disagrees. Where a page states `end:`, it wants a `good:` text
and a `bad:` list, each with `when:` (why it stops), `at:` (the stage it stops at), `exit:` (gate: that
stage waits for a person; limit: it has feedback-to, rounds and on-limit; line: a line goes from it to the
terminal stage) and `resume:` (the stage a new run starts from, `at` or one before it).

The route command prints one line per result of the stage, its destination taken from the fields
only, or one line saying none is defined. The results are the stage's `results:` list. A word goes
where the stage's on-result (a call that waits) says, else along the transition labelled with it,
else PASSED to the next stage (not when transitions leave the stage) and REJECTED to feedback-to.
A line back to feedback-to also gives on-limit, and rounds, when the stage has on-limit. A stage
without `results:` lists the words those fields route: its on-result words, its transition labels,
and PASSED and REJECTED when it has feedback-to. A line break in a word prints as an escape,
so each line stays one line. It writes nothing.

Unquoted values in a page: true, false; integers and decimals, negative ones too (no +, leading zero
or exponent); text of letters, digits, spaces and _ . / - starting with a letter
(label: the head is pinned); and a list in [ ] of these or of quoted texts, not nested
(tools: [alpha, 2]). Words such as null, yes, no, on, off, y, n, nan, inf, True and FALSE, and
dates and other symbols, must be quoted. Anything else is refused.

The page keys description, load, on, inputs, outputs and end, and a stage's skills, steps and with, also take
an indented block: a map of `key: value` lines, or a list of `- ` values or maps, nested by indentation. A value
there is read as above, or is the empty map {}. on, inputs, outputs, end and with must be maps. A line of
a block that does not read is refused like any other. Of these keys, set writes a stage's description
and skills and call writes a stage's with; no command writes load, on, inputs, outputs, end, steps or a
workflow's description.

The commands that edit a page do it as a line patch, after reading it with the same reader,
and write it whole (a temporary file renamed over it) or not at all. Each field loop sets is
written twice: as a field and as a bullet `- **<field>:** <sentence holding the value>` in the
stage's section. set, io, call and branch write fields only. Names are lower case letters, digits and hyphens.
A command given the same arguments again changes nothing, except the two that create something,
which refuse a name that exists.

Exit codes:
  0  done: a listing printed, a page written or already holding it, or check printed ok
  1  check found a problem: one line each, a page that does not read included
  2 a page holds a line the reader does not know (file, line number and line go to stderr,
    nothing else is printed) or cannot be read; also a bad name or option, a name that exists
    or does not, a stage with no section, a page that cannot be written, check of no such
    workflow, a root that is not a folder: one line on stderr and nothing written.
"""

SECTIONS = ("defaults", "states", "transitions")


class PageError(ValueError):
    pass


QUOTED = re.compile(r'"((?:[^"\\]|\\.)*)"|\'((?:[^\']|\'\')*)\'')
ESCAPES = {'"': '"', "\\": "\\", "n": "\n", "t": "\t"}
TOP_KEY = re.compile(r"[A-Za-z_][\w-]*:(\s.*)?")


def quoted(match):
    if match[1] is not None:
        out, text, i = [], match[1], 0
        while i < len(text):
            if text[i] == "\\":
                if text[i + 1] not in ESCAPES:
                    raise ValueError(text)
                out.append(ESCAPES[text[i + 1]])
                i += 2
            else:
                out.append(text[i])
                i += 1
        return "".join(out)
    return match[2].replace("''", "'")


NAME = re.compile(r"[a-z0-9][a-z0-9-]*[a-z0-9]")
SPECIAL = {"null", "~", "yes", "no", "on", "off", "y", "n", "true", "false", "nan", "inf"}
PLAIN_TEXT = re.compile(r"[A-Za-z][A-Za-z0-9 _./-]*")
IO_KEYS = ("input-carries", "input-from", "output-results", "output-hands-back")
CALL_KEYS = ("calls", "wait", "on-result")
BLOCK_KEYS = ("description", "load", "on", "inputs", "outputs", "end")
MAP_KEYS = ("on", "inputs", "outputs", "end")
KEY_LINE = re.compile(r"([\w-]+):(?: +(.*))?")
RESULT = re.compile(r"[A-Za-z][A-Za-z0-9_-]*")
ANSWER = re.compile(r"(%s)=([a-z0-9][a-z0-9-]*)" % RESULT.pattern)
LINE_BREAKS = re.compile(r"[\n\r\x0b\x0c\x1c-\x1e\x85\u2028\u2029]")


def scalar(text, nested=True):
    text = text.strip()
    if nested and text.startswith("[") and text.endswith("]"):
        return flow_list(text[1:-1])
    if text in ("true", "false"):
        return text == "true"
    if re.fullmatch(r"-?(0|[1-9][0-9]*)", text):
        return int(text)
    if re.fullmatch(r"-?(0|[1-9][0-9]*)\.[0-9]+", text):
        number = float(text)
        if math.isinf(number) or decimal.Decimal(text) != decimal.Decimal(repr(number)):
            raise ValueError(text)
        return number
    match = QUOTED.fullmatch(text)
    if match:
        return quoted(match)
    if PLAIN_TEXT.fullmatch(text) and text.lower() not in SPECIAL:
        return text
    raise ValueError(text)


def flow_list(inner):
    if not inner.strip():
        return []
    items, pos = [], 0
    while True:
        while pos < len(inner) and inner[pos] == " ":
            pos += 1
        match = QUOTED.match(inner, pos)
        if match:
            items.append(quoted(match))
            pos = match.end()
        else:
            end = inner.find(",", pos)
            end = len(inner) if end < 0 else end
            items.append(scalar(inner[pos:end], nested=False))
            pos = end
        while pos < len(inner) and inner[pos] == " ":
            pos += 1
        if pos == len(inner):
            return items
        if inner[pos] != ",":
            raise ValueError(inner)
        pos += 1


def inline(text):
    return {} if text.strip() == "{}" else scalar(text)


def indent_of(line):
    lead = line[:len(line) - len(line.lstrip())]
    if "\t" in lead:
        raise ValueError(line)
    return len(lead)


# see docs/adr/0012-workflow-pages-carry-github-actions-style-keys.md
def read_block(rows, at):
    """The map or list that starts at rows[at], and the first row after it."""
    indent, listed = rows[at][0], rows[at][1].startswith("- ")
    out = [] if listed else {}
    while at < len(rows) and rows[at][0] >= indent:
        depth, body, number, line = rows[at]
        try:
            if depth != indent or body.startswith("- ") != listed:
                raise ValueError(line)
            if listed and KEY_LINE.fullmatch(body[2:]):
                rows[at] = (indent + 2, body[2:], number, line)
                item, at = read_block(rows, at)
                out.append(item)
            elif listed:
                out.append(inline(body[2:]))
                at += 1
            else:
                pair = KEY_LINE.fullmatch(body)
                if not pair or pair[1] in out:
                    raise ValueError(line)
                at += 1
                if pair[2] is not None:
                    out[pair[1]] = inline(pair[2])
                elif at < len(rows) and rows[at][0] > indent:
                    out[pair[1]], at = read_block(rows, at)
                else:
                    raise ValueError(line)
        except PageError:
            raise
        except (ValueError, IndexError):
            raise PageError((number, line))
    return out, at


def close_block(block):
    """Put a key's value, written on its line or as the indented block under it, into its map."""
    target, key, number, line, _, text, held = block
    try:
        if text is not None:
            if held:
                raise PageError(held[0])
            value = inline(text)
        else:
            rows = [(indent_of(row), row.strip(), at, row) for at, row in held]
            value, used = read_block(rows, 0)
            if used < len(rows):
                raise PageError(rows[used][2:])
        if key in MAP_KEYS + ("with",) and not isinstance(value, dict) \
                or key in ("skills", "steps") and not isinstance(value, list):
            raise ValueError(line)
    except PageError:
        raise
    except (ValueError, IndexError):
        raise PageError((number, line))
    target[key] = value


def read_stages(lines, first_line, entries=None):
    out, section, item, inside, seen, stages_line = {}, None, None, False, False, None
    section_line, entry_lines = {}, {"states": [], "transitions": []}
    header_fields, block = {}, None
    for number, line in enumerate(lines, first_line):
        try:
            if not line.strip() or line.startswith(" ") and line.lstrip().startswith("#") or line.startswith("#"):
                continue
            if block:
                if len(line) - len(line.lstrip()) > block[4]:
                    block[6].append((number, line))
                    continue
                close_block(block)
                block = None
            if not line.startswith(" "):
                if line.startswith("\t") or not TOP_KEY.fullmatch(line):
                    if inside:
                        raise ValueError(line)
                    if line.partition(":")[0] in IO_KEYS + BLOCK_KEYS:
                        raise ValueError(line)
                    continue
                key = line.partition(":")[0]
                if key in IO_KEYS:
                    pair = re.fullmatch(r"[\w-]+:(?: (.*))?", line.rstrip())
                    if not pair or key in header_fields:
                        raise ValueError(line)
                    value = scalar(pair[1] or "")
                    if not (isinstance(value, str) if key == "output-hands-back" else texts(value)):
                        raise ValueError(line)
                    header_fields[key] = value
                if key in BLOCK_KEYS:
                    pair = KEY_LINE.fullmatch(line.rstrip())
                    if not pair or key in header_fields:
                        raise ValueError(line)
                    block = (header_fields, key, number, line, 0, pair[2], [])
                inside = line.startswith("stages:")
                if inside:
                    if line.rstrip() != "stages:" or seen:
                        raise ValueError(line)
                    seen = True
                    stages_line = (number, line)
                continue
            if not inside:
                continue
            body = line.strip()
            if "\t" in line[:len(line) - len(line.lstrip())]:
                raise ValueError(line)
            indent = len(line) - len(line.lstrip(" "))
            header = re.fullmatch(r"(defaults|states|transitions):(?: (\[\]))?", body)
            if indent == 2 and header:
                section = header[1]
                if section in out or (header[2] and section == "defaults"):
                    raise ValueError(line)
                out[section] = {} if section == "defaults" else []
                section_line[section] = (number, line, bool(header[2]))
                item = None
                continue
            if section == "defaults" and indent == 4:
                pair = re.fullmatch(r"([\w-]+):(?: (.*))?", body)
                if not pair or pair[1] in out[section]:
                    raise ValueError(line)
                out[section][pair[1]] = scalar(pair[2] or "")
                continue
            if section in ("states", "transitions") and indent in (4, 6) and not section_line[section][2]:
                if indent == 4:
                    if not body.startswith("- "):
                        raise ValueError(line)
                    item = {}
                    out[section].append(item)
                    entry_lines[section].append((number, line))
                    body = body[2:]
                elif item is None or body.startswith("- "):
                    raise ValueError(line)
                pair = re.fullmatch(r"([\w-]+):(?: (.*))?", body)
                if not pair or pair[1] in item:
                    raise ValueError(line)
                if section == "states" and (pair[1] == "with" or pair[1] in ("skills", "steps") and pair[2] is None):
                    block = (item, pair[1], number, line, 6, pair[2], [])
                    item[pair[1]] = None
                    continue
                item[pair[1]] = scalar(pair[2] or "")
                continue
            raise ValueError(line)
        except PageError:
            raise
        except (ValueError, IndexError):
            raise PageError((number, line))
    if block:
        close_block(block)
    if not seen:
        raise PageError((first_line, "stages:"))
    for name, (number, line, empty) in section_line.items():
        if not empty and not out[name]:
            raise PageError((number, line))
    if "states" not in out:
        raise PageError(stages_line)
    for state, (number, line) in zip(out["states"], entry_lines["states"]):
        if not (isinstance(state.get("name"), str) and NAME.fullmatch(state["name"])):
            raise PageError((number, line))
        if not (call_fields_read(state) and texts(state.get("results", []))):
            raise PageError((number, line))
    for move, (number, line) in zip(out.get("transitions", []), entry_lines["transitions"]):
        if "from" not in move or "to" not in move:
            raise PageError((number, line))
    if entries is not None:
        entries.update(entry_lines)
    if header_fields:
        out["header"] = header_fields
    return out


def texts(value):
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def call_fields_read(state):
    answers = state.get("on-result", [])
    return (("calls" not in state or isinstance(state["calls"], str) and bool(NAME.fullmatch(state["calls"])))
            and isinstance(state.get("wait", False), bool)
            and texts(answers) and all(ANSWER.fullmatch(answer) for answer in answers))


def parse_page(text, relative, entries=None):
    found = re.match(r"---\n((?:.*?\n)??)---[ \t]*(?:\n|\Z)", text, re.S)
    if found is None or not re.search(r"^stages:", found[1], re.M):
        return None
    try:
        return found, read_stages(found[1].split("\n"), 2, entries)
    except PageError as error:
        number, line = error.args[0]
        raise PageError(f"{relative}:{number}: {line}")


def tells_of(text, found, states):
    lines = re.findall(r"[^\n]*\n|[^\n]+", text)
    inside, heads = fenced_lines(lines, text[:found.end(1)].count("\n"))
    wanted = {state["name"]: state["feedback-to"] for state in states if "feedback-to" in state}
    tells = {}
    for k, i in enumerate(heads):
        head = STAGE_HEADING.fullmatch(lines[i].rstrip("\n"))
        if not head or head[1] not in wanted or head[1] in tells:
            continue
        tells[head[1]] = None
        for j in range(i + 1, (heads + [len(lines)])[k + 1]):
            clause = None if inside[j] else CLAUSE.fullmatch(lines[j].rstrip("\n"))
            if clause and clause[1] == "feedback-to":
                if lines[j].rstrip("\n") == clause_text("feedback-to", wanted[head[1]], head[1], None):
                    break
                lead = re.match(r"`[^`]*`:?[ \t]*", clause[2])
                tells[head[1]] = clause[2][lead.end():] if lead else clause[2]
                break
    return {name: tell for name, tell in tells.items() if tell is not None}


def read_workflows(root, refused=None):
    flows = []
    try:
        with os.scandir(root / "docs") as scan:
            folders = sorted(scan, key=lambda entry: entry.name)
    except (FileNotFoundError, NotADirectoryError):
        return []
    for page in (Path(folder.path) / "README.md" for folder in folders):
        relative = page.relative_to(root).as_posix()
        try:
            text = page.read_text(encoding="utf-8").replace("\r\n", "\n")
        except (FileNotFoundError, NotADirectoryError):
            continue
        except (OSError, UnicodeError) as error:
            if refused is None:
                raise
            refused.append({"path": relative, "line": cannot_read(error)})
            continue
        try:
            parsed = parse_page(text, relative)
        except PageError as error:
            if refused is None:
                raise
            refused.append({"path": relative, "line": str(error)})
            continue
        if parsed is None:
            continue
        data = parsed[1]
        states = data.get("states", [])
        names = [state["name"] for state in states]
        lines = [{"from": a, "to": b, "kind": "order"} for a, b in zip(names, names[1:])]
        lines += [{"from": s["name"], "to": s["feedback-to"], "kind": "feedback-to"}
                  for s in states if "feedback-to" in s]
        for move in data.get("transitions", []):
            entry = {"from": move["from"], "to": move["to"], "kind": "transition"}
            if "label" in move:
                entry["label"] = move["label"]
            lines.append(entry)
        flows.append({"name": page.parent.name, "path": relative, "stages": states, "lines": lines,
                      "tells": tells_of(text, parsed[0], states), "header": data.get("header", {}),
                      **({"defaults": data["defaults"]} if "defaults" in data else {})})
    return flows


def cannot_read(error):
    return f"cannot read a workflow page: {error}"


def with_tells(flow, only_written):
    stages = []
    for stage in flow["stages"]:
        if only_written:
            stage = {key: value for key, value in stage.items() if key != "tell"}
        if stage["name"] in flow["tells"] and "tell" not in stage:
            stage = dict(stage, tell=flow["tells"][stage["name"]])
        stages.append(stage)
    return {"name": flow["name"], "path": flow["path"], **flow["header"],
            **({"defaults": flow["defaults"]} if "defaults" in flow else {}), "stages": stages, "lines": flow["lines"]}


def show(value):
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_./-]+", value) and not isinstance(
            scalar_or_text(value), (bool, int, float)):
        return value
    return json.dumps(value, ensure_ascii=False)


def scalar_or_text(value):
    try:
        return scalar(value, nested=False)
    except ValueError:
        return value


def render(flows):
    if not flows:
        return "no workflow under docs/"
    blocks = []
    for flow in flows:
        out = [f"{flow['name']} ({flow['path']})"]
        out += [f"  {key}={show(value)}" for key, value in flow["header"].items()]
        out.append("  stages:")
        for state in flow["stages"]:
            fields = " ".join(f"{k}={show(v)}" for k, v in state.items() if k != "name")
            out.append(f"    {state['name']}" + (f"  {fields}" if fields else ""))
        out.append("  lines:")
        for line in flow["lines"]:
            label = f"  {show(line['label'])}" if "label" in line else ""
            out.append(f"    {show(line['from'])} -> {show(line['to'])}  {line['kind']}{label}")
        blocks.append("\n".join(out))
    return "\n\n".join(blocks)


def flow_help(plugin_root, args):
    if args in ([], ["--help"], ["-h"]):
        print(HELP, end="")
        return 0
    print("Unknown subcommand. Run de flow --help.", file=sys.stderr)
    return 1


def flow_show(plugin_root, args):
    as_json = "--json" in args
    refused = [] if "--keep-going" in args else None
    rest = [a for a in args if a not in ("--json", "--keep-going")]
    if len(rest) > 1 or any(a.startswith("-") for a in rest):
        print(f"usage: de flow show [--json] {'[--keep-going] ' if refused is not None else ''}[workflow | root]", file=sys.stderr)
        return 2
    given, selected = rest[0] if rest else ".", None
    if NAME.fullmatch(given) and not Path(given).is_dir() and Path("docs", given, "README.md").is_file():
        given, selected = ".", given
    try:
        flows = [flow for flow in read_workflows(root_folder(given), refused) if selected in (None, flow["name"])]
    except (FileNotFoundError, NotADirectoryError):
        print(f"{quote(given)} is not a folder", file=sys.stderr)
        return 2
    except (Refuse, PageError) as error:
        print(error, file=sys.stderr)
        return 2
    except (OSError, UnicodeError) as error:
        print(cannot_read(error), file=sys.stderr)
        return 2
    if as_json:
        listed = {"workflows": [with_tells(flow, refused is not None) for flow in flows]}
        if refused is not None:
            listed["unreadable"] = refused
        print(json.dumps(listed, ensure_ascii=False, allow_nan=False))
    else:
        print(render(flows))
        for page in refused or []:
            print(page["line"], file=sys.stderr)
    return 0


class Refuse(Exception):
    pass


LOOP_KEYS = ("feedback-to", "rounds", "on-limit")
LINK_KEYS = IO_KEYS + CALL_KEYS
ON_LIMIT = ("ask", "rethink", "close-rejected")
FIELD_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_-]*")
CLAUSE = re.compile(r"- \*\*([a-z-]+):\*\* (.*)")
STAGE_HEADING = re.compile(r"### `([^`]+)`[ \t]*")
START_DONE = [{"name": "start", "initial": True}, {"name": "done", "terminal": True}]
USAGE = {
    "add": "usage: de flow add <name> [root]",
    "stage add": "usage: de flow stage add <workflow> <stage> [--after <stage>] [root]",
    "set": "usage: de flow set <workflow> <stage> [--description <text>] [--skill <name>[=<condition>]]... "
           "[--no-skills] [--gate | --no-gate] [--if <text> | --no-if] [root]",
    "loop": "usage: de flow loop <workflow> <stage> ([--back-to <stage>] [--rounds <n>] "
            "[--on-limit ask|rethink|close-rejected] [--tell <text>] | --none) [root]",
    "io": "usage: de flow io <workflow> [--carries a,b] [--from who]... [--results A,B] [--hands-back text] [root]",
    "call": "usage: de flow call <workflow> <stage> (--to <workflow> [--wait|--no-wait] "
            "[--on RESULT=stage|next]... [--with key=text]... [--no-with] | --none) [root]",
    "branch": "usage: de flow branch <workflow> <stage> --to <stage> --if <text> [root]",
    "check": "usage: de flow check <workflow> [root]",
    "route": "usage: de flow route <workflow> <stage> [root]",
}


def quote(value):
    return json.dumps(value, ensure_ascii=False)


def parse_args(args, usage, options, low, high, repeated=(), flags=()):
    values, positional, i = {}, [], 0
    while i < len(args):
        arg = args[i]
        if arg in options:
            if arg in values or i + 1 >= len(args):
                raise Refuse(usage)
            values[arg] = args[i + 1]
            i += 2
        elif arg in repeated:
            if i + 1 >= len(args):
                raise Refuse(usage)
            values.setdefault(arg, []).append(args[i + 1])
            i += 2
        elif arg in flags:
            if arg in values:
                raise Refuse(usage)
            values[arg] = True
            i += 1
        elif arg.startswith("-") or not arg:
            raise Refuse(usage)
        else:
            positional.append(arg)
            i += 1
    if not low <= len(positional) <= high:
        raise Refuse(usage)
    return values, positional


def check_name(value, what):
    if not NAME.fullmatch(value):
        raise Refuse(f"{what} {quote(value)} does not match [a-z0-9][a-z0-9-]*[a-z0-9]")


def guarded(command):
    def run(plugin_root, args):
        try:
            return command(args)
        except Refuse as error:
            print(" ".join(str(error).split()), file=sys.stderr)
        except PageError as error:
            print(" ".join(str(error).split()), file=sys.stderr)
        except (OSError, UnicodeError, subprocess.SubprocessError) as error:
            print(" ".join(f"cannot do it: {error}".split()), file=sys.stderr)
        return 2
    return run


def root_folder(text):
    root = Path(text)
    if not stat.S_ISDIR(os.stat(root).st_mode):
        raise Refuse(f"{quote(text)} is not a folder")
    return root


def read_raw(root, name):
    relative = f"docs/{name}/README.md"
    try:
        return relative, (root / relative).read_bytes().decode("utf-8")
    except (FileNotFoundError, NotADirectoryError):
        raise Refuse(f"no workflow {name} under docs/")


def fenced_lines(lines, fence):
    inside, opened, heads = [False] * len(lines), None, []
    for i in range(fence + 1, len(lines)):
        text = lines[i].rstrip("\r\n")
        if opened:
            inside[i] = True
            if re.fullmatch(" {0,3}" + re.escape(opened[0]) + "{%d,}[ \t]*" % opened[1], text):
                opened = None
            continue
        marker = re.match(r" {0,3}(`{3,}|~{3,})", text)
        if marker:
            inside[i] = True
            opened = (marker[1][0], len(marker[1]))
        elif re.match(r" {0,3}#{1,3}[ \t]", text):
            heads.append(i)
    return inside, heads


class Page:
    def __init__(self, root, name, strict, raw=None):
        self.root, self.name = root, name
        self.relative = f"docs/{name}/README.md"
        self.raw = read_raw(root, name)[1] if raw is None else raw
        self.path = root / self.relative
        normal = self.raw.replace("\r\n", "\n")
        crlf = "\r\n" in self.raw
        if strict and ("\r" in normal or crlf and self.raw.count("\n") != self.raw.count("\r\n")):
            raise Refuse(f"{self.relative} mixes line ends or holds a lone carriage return")
        self.eol = "\r\n" if crlf else "\n"
        self.entries = {}
        parsed = parse_page(normal, self.relative, self.entries)
        if parsed is None:
            raise Refuse(f"{self.relative} is not a workflow page: no stages block")
        found, self.data = parsed
        self.states = self.data["states"]
        self.lines = re.findall(r"[^\n]*\n|[^\n]+", self.raw)
        self.fence = normal[:found.end(1)].count("\n")
        self.inside, heads = fenced_lines(self.lines, self.fence)
        bounds = heads + [len(self.lines)]
        self.sections = {}
        for k, i in enumerate(heads):
            match = STAGE_HEADING.fullmatch(self.lines[i].rstrip("\r\n"))
            if match:
                self.sections.setdefault(match[1], []).append((i, bounds[k + 1]))
        self.spans = []
        for number, _ in self.entries["states"]:
            start = last = number - 1
            for j in range(start + 1, self.fence):
                text = self.lines[j].rstrip("\r\n")
                if not text.strip() or text.lstrip().startswith("#"):
                    continue
                if len(text) - len(text.lstrip(" ")) < 6:
                    break
                last = j
            self.spans.append((start, last))

    def names(self):
        return [state["name"] for state in self.states]

    def section(self, stage):
        found = self.sections.get(stage, [])
        if len(found) != 1:
            raise Refuse(f"{self.relative}: stage {stage} has {'no' if not found else 'more than one'} ### section")
        return found[0]

    def clauses(self, span):
        found = {}
        for i in range(span[0] + 1, span[1]):
            match = None if self.inside[i] else CLAUSE.fullmatch(self.lines[i].rstrip("\r\n"))
            if match and match[1] in LOOP_KEYS:
                found.setdefault(match[1], []).append((i, match[2]))
        return found

    def content_end(self, span):
        last = span[0]
        for i in range(span[0] + 1, span[1]):
            if self.lines[i].strip():
                last = i
        return last + 1

    def blank_before(self, index):
        return index == 0 or not self.lines[index - 1].strip()

    def line(self, text):
        return text + self.eol

    def save(self, ops, expected, stage=None, written=None):
        lines = list(self.lines)
        seen = set()
        for index, drop, new in sorted(ops, key=lambda op: op[0], reverse=True):
            if index in seen:
                raise Refuse("internal: two edits at one line")
            seen.add(index)
            if drop == 0 and index > 0 and not lines[index - 1].endswith("\n"):
                lines[index - 1] += self.eol
            lines[index:index + drop] = new
        text = "".join(lines)
        if text == self.raw:
            return
        try:
            candidate = Page(self.root, self.name, False, raw=text)
        except (PageError, Refuse) as error:
            raise Refuse(f"the edited page would not read: {error}")
        if candidate.data != expected:
            raise Refuse(f"{self.relative}: the edited page would not read as the old page plus the change")
        if stage is not None:
            found = candidate.clauses(candidate.section(stage))
            for key, clause in (written or {}).items():
                if len(found.get(key, [])) != 1 or f"- **{key}:** {found[key][0][1]}" != clause:
                    raise Refuse(f"{self.relative}: the {key} clause for stage {stage} would not land in its own section")
        write_whole(self.path, text.encode("utf-8"), replace_mode=True)


def patch_ops(inserts, replaces):
    return [(i, int(i in replaces), inserts.get(i, []) + replaces.get(i, [])) for i in sorted({*inserts, *replaces})]


def one_line_text(text, option):
    if text.splitlines() != [text] or not text.strip() or any(ord(c) < 32 and c != "\t" for c in text):
        raise Refuse(f"{option} is empty or holds a line break")
    return text.strip()


def entry_op(page, at, removes=(), sets=None):
    """One edit that rewrites a stage's entry: the keys in removes go, each key in sets is written as its lines."""
    start, last = page.spans[at]
    rows, sets, i = [], dict(sets or {}), start
    while i <= last:
        match = re.match(r"( *(?:- )?)([\w-]+):", page.lines[i])
        key = match[2] if match and len(match[1]) == 6 else None
        if key is None or key not in sets and key not in removes:
            rows.append(page.lines[i])
            i += 1
            continue
        end = i + 1
        for j in range(i + 1, last + 1):
            text = page.lines[j].rstrip("\r\n")
            if text.strip() and not text.lstrip().startswith("#"):
                if len(text) - len(text.lstrip(" ")) <= 6:
                    break
                end = j + 1
        if key in sets:
            first, *rest = sets.pop(key)
            rows.append(page.line(match[1] + first))
            rows += [page.line(text) for text in rest]
        i = end
    for first, *rest in sets.values():
        rows.append(page.line("      " + first))
        rows += [page.line(text) for text in rest]
    if not rows or not re.match(r" *- ", rows[0]):
        for k, text in enumerate(rows):
            if text.strip() and not text.lstrip().startswith("#"):
                if len(text) - len(text.lstrip(" ")) != 6:
                    raise Refuse(f"{page.relative}: the stage's entry would not read")
                rows[k] = "    - " + text[6:]
                break
        else:
            raise Refuse(f"{page.relative}: stage {page.states[at]['name']} would have no field left")
    return (start, last + 1 - start, rows)


def with_stage(page, at, state):
    return dict(page.data, states=page.states[:at] + [state] + page.states[at + 1:])


def write_whole(path, data, replace_mode):
    if replace_mode:
        fd = os.open(path, os.O_RDWR)
        try:
            mode = stat.S_IMODE(os.fstat(fd).st_mode)
        finally:
            os.close(fd)
    else:
        umask = os.umask(0)
        os.umask(umask)
        mode = 0o666 & ~umask
    fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=".README.md.")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fchmod(handle.fileno(), mode)
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    except BaseException:
        try:
            os.unlink(temporary)
        except OSError:
            pass
        raise
    try:
        folder = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(folder)
        finally:
            os.close(folder)
    except OSError:
        pass


NEW_PAGE = """---
commissioned-by: de flow add
entity-type: task
id-style: slug
stages:
  states:
    - name: start
      initial: true
    - name: done
      terminal: true
---

# {name}

## Stages

### `start`

Write here what a worker does in this stage and what it hands on.

### `done`

The end of the workflow: nothing more is done here.
"""
NEW_SECTION = "Write here what a worker does in this stage and what it hands on."


@guarded
def flow_add(args):
    _, positional = parse_args(args, USAGE["add"], (), 1, 2)
    name = positional[0]
    check_name(name, "workflow name")
    root = root_folder(positional[1] if len(positional) > 1 else ".")
    page = root / "docs" / name / "README.md"
    try:
        page.read_bytes()
    except FileNotFoundError:
        pass
    else:
        raise Refuse(f"docs/{name}/README.md exists")
    text = NEW_PAGE.format(name=name)
    parsed = parse_page(text, "docs/%s/README.md" % name)
    if parsed is None or parsed[1] != {"states": START_DONE}:
        raise Refuse("internal: the new page does not read")
    created = []
    try:
        for folder in (root / "docs", root / "docs" / name):
            try:
                os.mkdir(folder)
                created.append(folder)
            except FileExistsError:
                pass
        write_whole(page, text.encode("utf-8"), replace_mode=False)
    except BaseException:
        for folder in reversed(created):
            try:
                os.rmdir(folder)
            except OSError:
                pass
        raise
    return 0


@guarded
def flow_stage_add(args):
    options, positional = parse_args(args, USAGE["stage add"], ("--after",), 2, 3)
    name, stage = positional[:2]
    check_name(name, "workflow name")
    check_name(stage, "stage name")
    after = options.get("--after")
    if after is not None:
        check_name(after, "stage name")
    try:
        reads_as_text = isinstance(scalar(stage, nested=False), str)
    except ValueError:
        reads_as_text = False
    if not reads_as_text:
        raise Refuse(f"stage name {stage} is not text the reader takes unquoted: start with a letter, "
                     "and not true, false, yes, no, on, off, null")
    page = Page(root_folder(positional[2] if len(positional) > 2 else "."), name, True)
    names = page.names()
    if not names:
        raise Refuse(f"{page.relative} has no stage to insert beside")
    if stage in names or stage in page.sections:
        raise Refuse(f"stage {stage} exists in {page.relative}")
    terminal = next((i for i, state in enumerate(page.states) if state.get("terminal") is True), None)
    if after is None:
        position = len(names) if terminal is None else terminal
    else:
        if after in names:
            page.section(after)
        if after not in names:
            raise Refuse(f"no stage {after} in {page.relative}")
        if names.index(after) == terminal:
            raise Refuse(f"--after {after}: it is the terminal stage")
        position = names.index(after) + 1
    if position < len(names) and names[position] in page.sections:
        page.section(names[position])
        anchor = page.sections[names[position]][0][0]
    elif position > 0 and names[position - 1] in page.sections:
        anchor = page.section(names[position - 1])[1]
    else:
        raise Refuse(f"{page.relative}: neither neighbour of the new stage has a ### section to place it by")
    block = [page.line(f"### `{stage}`"), page.line(""), page.line(NEW_SECTION)]
    if anchor < len(page.lines):
        block.append(page.line(""))
    if not page.blank_before(anchor):
        block.insert(0, page.line(""))
    entry = position == 0 and page.spans[0][0] or page.spans[position - 1][1] + 1
    ops = [(entry, 0, [page.line(f"    - name: {stage}")]), (anchor, 0, block)]
    expected = dict(page.data, states=page.states[:position] + [{"name": stage}] + page.states[position:])
    page.save(ops, expected, stage)
    return 0


def holds(text, value):
    return re.search(r"(?<![\w-])" + re.escape(str(value)) + r"(?![\w-])", text) is not None


def clause_holds(text, value):
    lead = re.match(r"`([^`]*)`", text)
    return lead[1] == str(value) if lead else holds(text, value)


def clause_text(key, value, stage, tell):
    if key == "feedback-to":
        sentence = tell or f"work rejected at `{stage}` goes back here."
    elif key == "rounds":
        sentence = f"at most {value} returns; after that `on-limit` applies."
    elif value == "ask":
        sentence = "when the returns are used up, stop and ask before any further return."
    elif value == "rethink":
        sentence = ("when the returns are used up, answer PROTOCOL 10's three questions on the card, then run one "
                    "last round on findings that each name their fix, re-align the scope, ask (the council first, "
                    "PROTOCOL 12) or close the card as rejected.")
    else:
        sentence = "when the returns are used up, close the card as rejected without asking."
    return f"- **{key}:** `{value}`: {sentence}"


SKILL_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.:-]*")


def skill_lines(skills):
    if all(isinstance(skill, str) for skill in skills):
        return ["skills: [%s]" % ", ".join(quote(skill) for skill in skills)]
    out = ["skills:"]
    for skill in skills:
        if isinstance(skill, str):
            out.append(f"        - {quote(skill)}")
        else:
            out += [f"        - skill: {quote(skill['skill'])}", f"          if: {quote(skill['if'])}"]
    return out


@guarded
def flow_set(args):
    options, positional = parse_args(args, USAGE["set"], ("--description", "--if"), 2, 3, repeated=("--skill",),
                                     flags=("--no-skills", "--gate", "--no-gate", "--no-if"))
    if (not options or "--skill" in options and "--no-skills" in options or "--gate" in options and "--no-gate" in options
            or "--if" in options and "--no-if" in options):
        raise Refuse(USAGE["set"])
    name, stage = positional[:2]
    check_name(name, "workflow name")
    check_name(stage, "stage name")
    sets, removes, values = {}, [], {}
    if "--description" in options:
        values["description"] = one_line_text(options["--description"], "--description")
        sets["description"] = [f"description: {quote(values['description'])}"]
    if "--skill" in options:
        skills = []
        for given in options["--skill"]:
            skill, equals, condition = given.partition("=")
            if not SKILL_NAME.fullmatch(skill):
                raise Refuse(f"--skill {quote(given)} is not <name> or <name>=<condition>")
            skills.append({"skill": skill, "if": one_line_text(condition, "--skill condition")} if equals else skill)
        named = [skill if isinstance(skill, str) else skill["skill"] for skill in skills]
        if len(set(named)) != len(named):
            raise Refuse("--skill names one skill twice")
        values["skills"] = skills
        sets["skills"] = skill_lines(skills)
    if "--gate" in options:
        values["gate"] = True
        sets["gate"] = ["gate: true"]
    if "--if" in options:
        values["if"] = one_line_text(options["--if"], "--if")
        sets["if"] = [f"if: {quote(values['if'])}"]
    page = Page(root_folder(positional[2] if len(positional) > 2 else "."), name, True)
    names = page.names()
    if stage not in names:
        raise Refuse(f"no stage {stage} in {page.relative}")
    at = names.index(stage)
    state = page.states[at]
    for key in ("skills", "gate", "if"):
        if f"--no-{key}" in options and key in state and (key != "gate" or state[key] is True):
            removes.append(key)
    for key in list(sets):
        if key in state and type(state[key]) is type(values[key]) and state[key] == values[key]:
            del sets[key], values[key]
    if sets or removes:
        changed = {**{key: value for key, value in state.items() if key not in removes}, **values}
        page.save([entry_op(page, at, removes, sets)], with_stage(page, at, changed))
    return 0


def loop_none(page, stage):
    names = page.names()
    if stage not in names:
        raise Refuse(f"no stage {stage} in {page.relative}")
    at = names.index(stage)
    state = page.states[at]
    removes = [key for key in LOOP_KEYS + ("tell",) if key in state]
    if "feedback-to" not in state and "tell" in removes:
        removes.remove("tell")
    ops = [entry_op(page, at, removes)] if removes else []
    gone = []
    if stage in page.sections:
        span = page.section(stage)
        gone = sorted(i for found in page.clauses(span).values() for i, _ in found)
        for i in list(gone):
            first = i - 1 not in gone and i - 1 > span[0] and not page.lines[i - 1].strip()
            run_end = i
            while run_end + 1 in gone:
                run_end += 1
            if first and (run_end + 1 >= span[1] or not page.lines[run_end + 1].strip()):
                gone.append(i - 1)
        ops += [(i, 1, []) for i in sorted(set(gone))]
    if ops:
        page.save(ops, with_stage(page, at, {key: value for key, value in state.items() if key not in removes}))
    return 0


@guarded
def flow_loop(args):
    options, positional = parse_args(args, USAGE["loop"], ("--back-to", "--rounds", "--on-limit", "--tell"), 2, 3,
                                     flags=("--none",))
    if not options or "--none" in options and len(options) > 1:
        raise Refuse(USAGE["loop"])
    name, stage = positional[:2]
    check_name(name, "workflow name")
    check_name(stage, "stage name")
    if "--none" in options:
        return loop_none(Page(root_folder(positional[2] if len(positional) > 2 else "."), name, True), stage)
    back_to, rounds = options.get("--back-to"), options.get("--rounds")
    on_limit, tell = options.get("--on-limit"), options.get("--tell")
    if back_to is not None:
        check_name(back_to, "stage name")
    if rounds is not None and not re.fullmatch("[1-9][0-9]*", rounds):
        raise Refuse(f"--rounds {quote(rounds)} is not a whole number of 1 or more")
    if on_limit is not None and on_limit not in ON_LIMIT:
        raise Refuse(f"--on-limit {quote(on_limit)} is not ask, rethink or close-rejected")
    if tell is not None:
        if tell.splitlines() != [tell] or not tell.strip():
            raise Refuse("--tell is empty or holds a line break")
        tell = tell.strip()
    page = Page(root_folder(positional[2] if len(positional) > 2 else "."), name, True)
    names = page.names()
    if stage not in names:
        raise Refuse(f"no stage {stage} in {page.relative}")
    at = names.index(stage)
    state = page.states[at]
    if back_to is not None:
        if back_to not in names:
            raise Refuse(f"no stage {back_to} in {page.relative}")
        if names.index(back_to) >= at:
            raise Refuse(f"--back-to {back_to} is not earlier than {stage}")
    target = back_to or state.get("feedback-to")
    if not isinstance(target, str):
        raise Refuse(f"stage {stage} has no feedback-to: give --back-to")
    values = {}
    if back_to is not None:
        values["feedback-to"] = back_to
    if rounds is not None:
        values["rounds"] = int(rounds)
    if on_limit is not None:
        values["on-limit"] = on_limit
    span = page.section(stage)
    found = page.clauses(span)
    entry_start, entry_last = page.spans[at]
    ops, fresh, expected_state = [], [], dict(state)
    for key, value in values.items():
        if key in state and type(state[key]) is type(value) and state[key] == value:
            continue
        expected_state[key] = value
        if key not in state:
            fresh.append(page.line(f"      {key}: {value}"))
            continue
        for j in range(entry_start, entry_last + 1):
            text = page.lines[j].rstrip("\r\n")
            match = re.fullmatch(r"( *(?:- )?)" + re.escape(key) + r":(?: .*)?", text)
            if match:
                ops.append((j, 1, [f"{match[1]}{key}: {value}" + page.lines[j][len(text):]]))
                break
    if fresh:
        ops.append((entry_last + 1, 0, fresh))
    wanted = {"feedback-to": back_to is not None or tell is not None}
    wanted["rounds"], wanted["on-limit"] = rounds is not None, on_limit is not None
    shown = {"feedback-to": target, "rounds": rounds, "on-limit": on_limit}
    new_clauses, written = [], {}
    for key in LOOP_KEYS:
        if not wanted[key]:
            continue
        if len(found.get(key, [])) > 1:
            raise Refuse(f"{page.relative}: stage {stage} has two clauses for {key}")
        text = clause_text(key, shown[key], stage, tell if key == "feedback-to" else None)
        if key not in found:
            new_clauses.append(page.line(text))
            written[key] = text
            continue
        index, old = found[key][0]
        stays = clause_holds(old, shown[key]) and (key != "feedback-to" or tell is None or f"- **{key}:** {old}" == text)
        if not stays:
            line = page.lines[index]
            ops.append((index, 1, [text + line[len(line.rstrip("\r\n")):]]))
            written[key] = text
    if new_clauses:
        end = page.content_end(span)
        if end > span[0] + 1 and not page.lines[end - 1].startswith("- ") or end == span[0] + 1:
            new_clauses.insert(0, page.line(""))
        ops.append((end, 0, new_clauses))
    expected = dict(page.data, states=page.states[:at] + [expected_state] + page.states[at + 1:])
    page.save(ops, expected, stage, written)
    return 0


def comma_list(text, option, pattern):
    items = [item.strip() for item in text.split(",")] if text.strip() else []
    if len(set(items)) != len(items) or not all(pattern.fullmatch(item) for item in items):
        raise Refuse(f"{option} {quote(text)} is not a comma list of different names")
    return items


def is_opener(who):
    workflow, slash, stage = who.partition("/")
    return (who in ("person", "any")
            or who.startswith("outside: ") and bool(who[len("outside: "):].strip()) and who.splitlines() == [who]
            or bool(slash and NAME.fullmatch(workflow) and NAME.fullmatch(stage)))


@guarded
def flow_io(args):
    options, positional = parse_args(args, USAGE["io"], ("--carries", "--results", "--hands-back"), 1, 2,
                                     repeated=("--from",))
    if not options:
        raise Refuse(USAGE["io"])
    name = positional[0]
    check_name(name, "workflow name")
    values = {}
    if "--carries" in options:
        values["input-carries"] = comma_list(options["--carries"], "--carries", FIELD_NAME)
    if "--from" in options:
        openers = options["--from"]
        for who in openers:
            if not is_opener(who):
                raise Refuse(f"--from {quote(who)} is not <workflow>/<stage>, person, any or outside: <name>")
        if len(set(openers)) != len(openers):
            raise Refuse("--from names one opener twice")
        values["input-from"] = openers
    if "--results" in options:
        values["output-results"] = comma_list(options["--results"], "--results", RESULT)
    if "--hands-back" in options:
        text = options["--hands-back"]
        if text.splitlines() != [text] or not text.strip():
            raise Refuse("--hands-back is empty or holds a line break")
        values["output-hands-back"] = text.strip()
    page = Page(root_folder(positional[1] if len(positional) > 1 else "."), name, True)
    present = {}
    for i in range(1, page.fence):
        text = page.lines[i].rstrip("\r\n")
        if text.partition(":")[0] in IO_KEYS:
            present[text.partition(":")[0]] = i
        elif text.rstrip() == "stages:":
            stages_at = i
    header = page.data.get("header", {})
    inserts, replaces = {}, {}
    for order, key in enumerate(IO_KEYS):
        if key not in values or key in header and header[key] == values[key]:
            continue
        text = f"{key}: {quote(values[key])}"
        if key in present:
            line = page.lines[present[key]]
            replaces[present[key]] = [text + line[len(line.rstrip("\r\n")):]]
            continue
        later = [present[k] for k in IO_KEYS[order + 1:] if k in present]
        earlier = [present[k] for k in IO_KEYS[:order] if k in present]
        at = later[0] if later else earlier[-1] + 1 if earlier else stages_at
        inserts.setdefault(at, []).append(page.line(text))
    if inserts or replaces:
        page.save(patch_ops(inserts, replaces), dict(page.data, header={**header, **values}))
    return 0


@guarded
def flow_call(args):
    options, positional = parse_args(args, USAGE["call"], ("--to",), 2, 3, repeated=("--on", "--with"),
                                     flags=("--wait", "--no-wait", "--none", "--no-with"))
    if "--none" in options and len(options) > 1 or "--none" not in options and "--to" not in options \
            or "--wait" in options and "--no-wait" in options or "--with" in options and "--no-with" in options:
        raise Refuse(USAGE["call"])
    name, stage = positional[:2]
    check_name(name, "workflow name")
    check_name(stage, "stage name")
    if "--to" in options:
        check_name(options["--to"], "workflow name")
    if "--on" in options and "--wait" not in options:
        raise Refuse("--on needs --wait")
    passed = None
    if "--with" in options:
        passed = {}
        for pair in options["--with"]:
            key, equals, text = pair.partition("=")
            if not equals or not FIELD_NAME.fullmatch(key):
                raise Refuse(f"--with {quote(pair)} is not key=text")
            if key in passed:
                raise Refuse(f"--with passes {key} twice")
            passed[key] = one_line_text(text, "--with text")
    page = Page(root_folder(positional[2] if len(positional) > 2 else "."), name, True)
    names = page.names()
    if stage not in names:
        raise Refuse(f"no stage {stage} in {page.relative}")
    at = names.index(stage)
    values = {}
    if "--to" in options:
        values = {"calls": options["--to"], "wait": "--wait" in options}
        answered = set()
        for pair in options.get("--on", []):
            match = ANSWER.fullmatch(pair)
            if not match:
                raise Refuse(f"--on {quote(pair)} is not RESULT=stage or RESULT=next")
            result, target = match.groups()
            if result in answered:
                raise Refuse(f"--on answers {result} twice")
            answered.add(result)
            if target != "next" and target not in names[:at]:
                raise Refuse(f"--on {pair}: {target} is not a stage earlier than {stage}")
        if "--on" in options:
            values["on-result"] = options["--on"]
    state = page.states[at]
    entry_start, entry_last = page.spans[at]
    present = {}
    for j in range(entry_start, entry_last + 1):
        match = re.match(r"( *(?:- )?)([\w-]+):", page.lines[j])
        if match and match[2] in CALL_KEYS:
            present[match[2]] = (j, match[1])
    kept = [present[key][0] for key in values if key in present]
    end = max(kept) + 1 if kept else entry_last + 1
    inserts, replaces = {}, {}
    for key in CALL_KEYS:
        if key not in values:
            if key in present:
                replaces[present[key][0]] = []
            continue
        if key in state and state[key] == values[key]:
            continue
        written = quote(values[key])
        if key in present:
            j, lead = present[key]
            line = page.lines[j]
            replaces[j] = [f"{lead}{key}: {written}" + line[len(line.rstrip("\r\n")):]]
        else:
            inserts.setdefault(end, []).append(page.line(f"      {key}: {written}"))
    drops_with = "with" in state and ("--none" in options or "--no-with" in options)
    if drops_with or passed is not None and state.get("with") != passed:
        block = [] if passed is None else ["with:"] + [f"        {key}: {quote(text)}" for key, text in passed.items()]
        held = None
        for j in range(entry_start, entry_last + 1):
            match = re.match(r"( *(?:- )?)with:", page.lines[j])
            if match and len(match[1]) == 6:
                held = (j, match[1])
                break
        if held is None:
            inserts.setdefault(entry_last + 1, []).extend(
                [page.line("      " + block[0])] + [page.line(text) for text in block[1:]])
        else:
            j, lead = held
            replaces[j] = [page.line(lead + block[0])] + [page.line(text) for text in block[1:]] if block else []
            for k in range(j + 1, entry_last + 1):
                text = page.lines[k].rstrip("\r\n")
                if not text.strip() or text.lstrip().startswith("#"):
                    continue
                if len(text) - len(text.lstrip(" ")) <= 6:
                    break
                replaces[k] = []
    marker = re.match(r" *- ", page.lines[entry_start])
    if marker and replaces.get(entry_start) == []:
        for k in range(entry_start + 1, entry_last + 1):
            text = replaces.get(k, [page.lines[k]])
            if text and text[0].strip() and not text[0].lstrip().startswith("#"):
                break
        else:
            raise Refuse(f"{page.relative}: stage {stage} would have no field left")
        replaces[k] = [marker[0] + text[0].lstrip(" ")] + text[1:]
    if inserts or replaces:
        changed = {**{k: v for k, v in state.items() if k not in CALL_KEYS}, **values}
        if drops_with:
            del changed["with"]
        elif passed is not None:
            changed["with"] = passed
        page.save(patch_ops(inserts, replaces),
                  dict(page.data, states=page.states[:at] + [changed] + page.states[at + 1:]))
    return 0


@guarded
def flow_branch(args):
    options, positional = parse_args(args, USAGE["branch"], ("--to", "--if"), 2, 3)
    if "--to" not in options or "--if" not in options:
        raise Refuse(USAGE["branch"])
    name, stage = positional[:2]
    check_name(name, "workflow name")
    check_name(stage, "stage name")
    check_name(options["--to"], "stage name")
    label = one_line_text(options["--if"], "--if")
    page = Page(root_folder(positional[2] if len(positional) > 2 else "."), name, True)
    moves = page.data.get("transitions", [])
    at = next((i for i, move in enumerate(moves) if move["from"] == stage and move["to"] == options["--to"]), None)
    if at is None:
        raise Refuse(f"{page.relative}: no line from {stage} to {options['--to']} under transitions")
    if moves[at].get("label") == label:
        return 0
    start = last = page.entries["transitions"][at][0] - 1
    held = None
    for j in range(start, page.fence):
        text = page.lines[j].rstrip("\r\n")
        if not text.strip() or text.lstrip().startswith("#"):
            continue
        if j > start and len(text) - len(text.lstrip(" ")) < 6:
            break
        last = j
        match = re.fullmatch(r"( *(?:- )?)label:(?: .*)?", text)
        if match and held is None:
            held = (j, match[1], len(text))
    if held is None:
        ops = [(last + 1, 0, [page.line(f"      label: {quote(label)}")])]
    else:
        j, lead, size = held
        ops = [(j, 1, [f"{lead}label: {quote(label)}" + page.lines[j][size:]])]
    changed = moves[:at] + [dict(moves[at], label=label)] + moves[at + 1:]
    page.save(ops, dict(page.data, transitions=changed))
    return 0


def called_page(root, target):
    relative = f"docs/{target}/README.md"
    try:
        parsed = parse_page((root / relative).read_text(encoding="utf-8").replace("\r\n", "\n"), relative)
    except (FileNotFoundError, NotADirectoryError):
        return None, "does not exist"
    except (OSError, UnicodeError, PageError):
        return None, "cannot be read"
    if parsed is None:
        return None, "does not exist"
    return parsed[1].get("header", {}), None


def call_problems(root, name, state):
    stage, target = state["name"], state["calls"]
    start = f"docs/{name}/README.md: stage {stage}:"
    header, missing = called_page(root, target)
    if missing:
        return [f"{start} called workflow {target} {missing}"]
    out = []
    wanted = header.get("inputs")
    if "with" in state and wanted is not None:
        passed = state["with"]
        out += [f"{start} with passes {key}, which is not an input of {target}" for key in passed if key not in wanted]
        out += [f"{start} input {key} of {target} is not passed by with" for key in wanted if key not in passed]
    if not {"any", f"{name}/{stage}"} & set(header.get("input-from", [])):
        out.append(f"{start} {target} does not admit {name}/{stage}")
    results = header.get("output-results", [])
    answered = [answer.partition("=")[0] for answer in state.get("on-result", [])]
    out += [f"{start} on-result {result} is not a result of {target}" for result in answered if result not in results]
    if state.get("wait") is True:
        out += [f"{start} result {result} of {target} is unanswered" for result in results if result not in answered]
    return out


def openers_of(on):
    """The openers `on:` states, spelled as input-from spells them."""
    call = on.get("workflow_call")
    listed = call.get("from") if isinstance(call, dict) else None
    out = [who if isinstance(who, str) else f"{who.get('flow')}/{who.get('step')}"
           for who in (listed if isinstance(listed, list) else []) if isinstance(who, (str, dict))]
    timed = on.get("schedule")
    out += [f"outside: {who.get('name')}" for who in (timed if isinstance(timed, list) else []) if isinstance(who, dict)]
    return out + (["person"] if "workflow_dispatch" in on else [])


def restated_problems(relative, header):
    said = {}
    if "on" in header:
        said["input-from"] = ("on", openers_of(header["on"]))
    if "inputs" in header:
        said["input-carries"] = ("inputs", list(header["inputs"]))
    outputs = header.get("outputs", {})
    for key, name in (("output-results", "results"), ("output-hands-back", "description")):
        if name in outputs:
            said[key] = (f"outputs.{name}", outputs[name])

    def plain(value):
        return sorted(map(str, value)) if isinstance(value, list) else value

    return [f"{relative}: {name} and {key} disagree" for key, (name, value) in said.items()
            if key in header and plain(header[key]) != plain(value)]


END_EXITS = {"gate": "has no gate", "limit": "has no feedback-to with rounds and on-limit",
             "line": "has no line to a terminal stage"}


def end_problems(relative, data):
    """What `end:` says stops the workflow short must be something one of its stages can do."""
    end = data.get("header", {}).get("end")
    if end is None:
        return []
    start = f"{relative}: end:"
    states, moves = data["states"], data.get("transitions", [])
    names = [state["name"] for state in states]
    terminal = [state["name"] for state in states if state.get("terminal") is True]
    stages = [name for name in names if name not in terminal]

    def said(value):
        return isinstance(value, str) and bool(value.strip())

    out = [f"{start} unknown key {key}" for key in end if key not in ("good", "bad")]
    if not said(end.get("good")):
        out.append(f"{start} good is not a text saying what reached means")
    bad = end.get("bad")
    if not isinstance(bad, list) or not bad:
        return out + [f"{start} bad is not a list of ways the workflow stops short"]
    for number, entry in enumerate(bad, 1):
        here = f"{start} bad {number}:"
        if not isinstance(entry, dict) or set(entry) != {"when", "at", "exit", "resume"} or not said(entry["when"]):
            out.append(f"{here} needs when, at, exit and resume, and no other key")
            continue
        at, kind, resume = entry["at"], entry["exit"], entry["resume"]
        if at not in stages:
            out.append(f"{here} at {quote(at)} is not a stage that can stop")
            continue
        state = states[names.index(at)]
        if kind not in ("gate", "limit", "line"):
            out.append(f"{here} exit {quote(kind)} is not gate, limit or line")
        elif not (state.get("gate") is True if kind == "gate"
                  else all(key in state for key in LOOP_KEYS) if kind == "limit"
                  else any(move["from"] == at and move["to"] in terminal for move in moves)):
            out.append(f"{here} stage {at} {END_EXITS[kind]}")
        if resume not in stages or names.index(resume) > names.index(at):
            out.append(f"{here} resume {quote(resume)} is not {at} or a stage before it")
    return out


ROUTE_HEAD = "Results you may report and where each goes:"
NO_ROUTES = "None. No result routes are defined for this stage."


def routes_of(states, moves, stage):
    """One (result, destination stage or None) per result the stage may report."""
    names = [state["name"] for state in states]
    at = names.index(stage)
    state = states[at]
    after = names[at + 1] if at + 1 < len(names) else None
    leaving = [move for move in moves if move["from"] == stage]
    answers = {}
    if "calls" in state and state.get("wait") is True:
        for answer in state.get("on-result", []):
            result, _, target = answer.partition("=")
            answers[result] = after if target == "next" else target
    labels = {move["label"]: move["to"] for move in leaving if isinstance(move.get("label"), str)}
    implied = {} if leaving else {"PASSED": after}
    if "feedback-to" in state:
        implied["REJECTED"] = state["feedback-to"]
    found = {word: target if target in names else None
             for word, target in {**implied, **labels, **answers}.items()}
    if "results" in state:
        return [(word, found.get(word)) for word in dict.fromkeys(state["results"])]
    words = [*(implied if "feedback-to" in state else ()), *labels, *answers]
    return [(word, found[word]) for word in dict.fromkeys(words) if found.get(word) is not None]


def one_line(text):
    return LINE_BREAKS.sub(lambda found: {"\n": "\\n", "\r": "\\r"}.get(found[0], f"\\u{ord(found[0]):04x}"), text)


def route_line(names, state, result, target):
    if target is None:
        return f"- {one_line(result)} -> no route is defined for this result"
    at, there = names.index(state["name"]), names.index(target)
    kind = "next stage" if there == at + 1 else "back to stage" if there < at else "stage"
    line = f"- {one_line(result)} -> {kind} `{target}`"
    if target == state.get("feedback-to") and "on-limit" in state:
        used = f"all {state['rounds']} returns" if "rounds" in state else "the returns"
        line += f"; when {used} are used up, on-limit is `{state['on-limit']}`"
    return line


@guarded
def flow_route(args):
    _, positional = parse_args(args, USAGE["route"], (), 2, 3)
    name, stage = positional[:2]
    check_name(name, "workflow name")
    check_name(stage, "stage name")
    page = Page(root_folder(positional[2] if len(positional) > 2 else "."), name, False)
    names = page.names()
    if stage not in names:
        raise Refuse(f"no stage {stage} in {page.relative}")
    state = page.states[names.index(stage)]
    found = routes_of(page.states, page.data.get("transitions", []), stage)
    print(ROUTE_HEAD)
    for result, target in found:
        print(route_line(names, state, result, target))
    if not found:
        print(NO_ROUTES)
    return 0


def problems_of(root, name):
    relative = f"docs/{name}/README.md"
    try:
        normal = (root / relative).read_text(encoding="utf-8").replace("\r\n", "\n")
    except (FileNotFoundError, NotADirectoryError):
        raise Refuse(f"no workflow {name} under docs/")
    except UnicodeError:
        return [f"{relative}: the page is not UTF-8 text"]
    except OSError as error:
        return [f"{relative}: the page cannot be read: {error.strerror or error}"]
    entries = {}
    try:
        parsed = parse_page(normal, relative, entries)
    except PageError as error:
        return [str(error)]
    if parsed is None:
        raise Refuse(f"{relative} is not a workflow page: no stages block")
    found, data = parsed
    out, states = restated_problems(relative, data.get("header", {})) + end_problems(relative, data), data["states"]
    names = [state["name"] for state in states]
    lines = re.findall(r"[^\n]*\n|[^\n]+", normal)
    fence = normal[:found.end(1)].count("\n")
    inside, heads = fenced_lines(lines, fence)
    bounds = heads + [len(lines)]
    sections = {}
    for k, i in enumerate(heads):
        match = STAGE_HEADING.fullmatch(lines[i].rstrip("\n"))
        if match:
            sections.setdefault(match[1], []).append((i, bounds[k + 1]))
    for at, state in enumerate(states):
        stage, found_clauses = state["name"], {}
        if len(sections.get(stage, [])) > 1:
            out.append(f"{relative}: stage {stage} has more than one ### section")
        for span in sections.get(stage, [])[:1]:
            for i in range(span[0] + 1, span[1]):
                match = None if inside[i] else CLAUSE.fullmatch(lines[i].rstrip("\n"))
                if match and match[1] in LOOP_KEYS:
                    found_clauses.setdefault(match[1], []).append(match[2])
        if not sections.get(stage):
            out.append(f"{relative}: stage {stage} has no ### section")
        if "feedback-to" in state:
            target = state["feedback-to"]
            if target not in names:
                out.append(f"{relative}: stage {stage}: feedback-to {quote(target)} is not a stage")
            elif names.index(target) >= at:
                out.append(f"{relative}: stage {stage}: feedback-to {quote(target)} is not earlier")
        if "rounds" in state and not (type(state["rounds"]) is int and state["rounds"] >= 1):
            out.append(f"{relative}: stage {stage}: rounds is not a whole number of 1 or more")
        if "on-limit" in state and state["on-limit"] not in ON_LIMIT:
            out.append(f"{relative}: stage {stage}: on-limit is not ask, rethink or close-rejected")
        if "calls" in state:
            out += call_problems(root, name, state)
        if "on-result" in state and not ("calls" in state and state.get("wait") is True):
            out.append(f"{relative}: stage {stage}: on-result has no waiting call to answer")
        if "results" in state:
            out += [f"{relative}: stage {stage}: result {quote(result)} has a line break"
                    for result in state["results"] if LINE_BREAKS.search(result)]
            out += [f"{relative}: stage {stage}: no field routes result {quote(result)}"
                    for result, target in routes_of(states, data.get("transitions", []), stage)
                    if target is None]
        for key in LOOP_KEYS:
            clauses = found_clauses.get(key, [])
            if len(clauses) > 1:
                out.append(f"{relative}: stage {stage}: two clauses for {key}")
            elif key not in state and clauses:
                out.append(f"{relative}: stage {stage}: clause {key} has no field")
            elif clauses and not clause_holds(clauses[0], state[key]):
                out.append(f"{relative}: stage {stage}: clause {key} does not hold the value {quote(state[key])}")
    for move in data.get("transitions", []):
        if isinstance(move.get("label"), str) and LINE_BREAKS.search(move["label"]):
            out.append(f"{relative}: transition {quote(move['from'])} -> {quote(move['to'])}: label has a line break")
    for heading, spans in sections.items():
        for span in ([] if heading in names else spans):
            for i in range(span[0] + 1, span[1]):
                match = None if inside[i] else CLAUSE.fullmatch(lines[i].rstrip("\n"))
                if match and match[1] in LOOP_KEYS:
                    out.append(f"{relative}: section {heading}: clause {match[1]} has no stage")
    return out


@guarded
def flow_check(args):
    _, positional = parse_args(args, USAGE["check"], (), 1, 2)
    name = positional[0]
    check_name(name, "workflow name")
    root = root_folder(positional[1] if len(positional) > 1 else ".")
    out = problems_of(root, name)
    try:
        done = subprocess.run(["spacedock", "status", "--validate", "--workflow-dir", f"docs/{name}"],
                              cwd=root, capture_output=True, text=True, timeout=60)
    except FileNotFoundError:
        done = None
    if done is not None:
        said = [line.strip() for line in (done.stdout + done.stderr).splitlines() if line.strip()]
        if done.returncode != 0 or said != ["VALID"]:
            out += [f"spacedock: {line}" for line in said] or [f"spacedock: exit {done.returncode}"]
    for line in out:
        print(line)
    if not out:
        print("ok")
    return 1 if out else 0

import decimal
import fcntl
import hashlib
import json
import math
import os
import re
import stat
import subprocess
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path

SHOW_SCHEMA = 1
HELP = """Usage: de flow <command>

  apply [root]  see de flow apply --help for actions and an example. Read {base, actions} on stdin; 0 saved, 3 stale base, 2 refused
  show [--json] [--keep-going] [workflow | root]  print every workflow's stages and lines, or one's
  view <workflow> [root] [--out <file>] [--no-open]  write one workflow as a page for a plain browser, and open it
  add <name> [root]  write docs/<name>/README.md with stages start and done
  stage add <workflow> <stage> [--after <stage>] [root]  add a stage and its ### section
  set <workflow> <stage> [--description <text>] [--skill <name>[=<condition>]]... [--no-skills] [--gate | --no-gate] [--if <text> | --no-if] [--fresh | --no-fresh] [--worktree | --no-worktree] [--results A,B | --no-results] [--join <extension>@<point>]... [--no-joins] [root]  set what a stage is and does
  loop <workflow> <stage> ([--back-to <stage>] [--rounds <n>] [--on-limit ask|rethink|close-rejected] [--tell <text>] | --none) [root]  set a stage's loop fields and clauses, or remove them
  io <workflow> [--carries a,b] [--from who]... [--results A,B] [--hands-back text] [--input name=text]... [root]  set a workflow's input and output
  call <workflow> <stage> (--to <workflow> [--wait|--no-wait] [--on RESULT=stage|next]... [--with key=text]... [--no-with] | --none) [root]  set a stage's hand-off
  branch <workflow> <stage> --to <stage> --if <text> [root]  set the condition of the line from one stage to another
  page <workflow> [--description <text>] [--entity-type <name>] [--entity-label <text>] [--entity-label-plural <text>] [--trunk <branch>] [--state <folder>] [--load file:<path>|skill:<name>]... [--default-concurrency <n>] [--default-worktree | --no-default-worktree] [root]  set the page's own fields
  make <workflow> <first-stage> --title <text> --first-title <text> [--last-stage <name>] [root]  write a new workflow of two stages
  workflow-title <workflow> --text <title> [root]
  purpose <workflow> --text <text> [root]
  openers <workflow> (--from <who> ... | --none) [root]
  result <workflow> <stage> --label <result> (--to <stage> | --end | --none) [root]
  return-to <workflow> <stage> --to <earlier-stage> [root]
  title <workflow> <stage> --text <title> [root]
  how <workflow> <stage> --text <instructions> [root]
  link <workflow> <stage> --to <workflow> [--wait|--no-wait] [--on RESULT=stage|next]... [--with key=text]... [root]
  unlink <workflow> <stage> [root]
  insert <workflow> <stage> --after <stage> --reach <source>=<result> ... [root]
  delete <workflow> <stage> --route <incoming>=<destination> ... --hand <replacement-stage|none> [root]
  check <workflow> [root]  print one line per problem, or ok
  route <workflow> <stage> [--notes <file>] [root]  print the stage's result routes, skills and packaged text

[root] is the project folder that holds docs/ (default: the current folder). A workflow is the
page docs/<workflow>/README.md under it.

To open the dev graph in your browser, run de flow view dev. Select a step to inspect its return destination.

A workflow built from nothing, no page edited by hand:
  de flow make notes draft --title Notes --first-title Draft --last-stage published
  de flow page notes --description "Write one note." --entity-type note --entity-label note \\
      --entity-label-plural notes --trunk main --load skill:team:write --default-concurrency 2 --no-default-worktree
  de flow stage add notes proof
  de flow set notes draft --description "Write the note." --skill team:write
  de flow set notes proof --description "Read it against the request." --fresh --results PASSED,REJECTED
  de flow loop notes proof --back-to draft --rounds 2 --on-limit ask
  de flow how notes proof --text "Read the note. Report PASSED, or REJECTED with what to change."
  de flow io notes --carries title --from person --input "title=The note, in one line." \\
      --results PASSED --hands-back "the published note"
  de flow check notes

The show command reads docs/*/README.md under root and prints every
workflow that has a `stages:` block: its name and path, its stages in order with
their fields, and its lines (order, feedback-to, transition). It writes nothing.
An argument that is not a folder but names a page docs/<workflow>/README.md prints that
workflow alone.

  --json   print the same as data: {"workflows": [{"name", "path", "stages", "lines"}]} (selecting one workflow adds "schema": 1), with the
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
--fresh gives the stage a worker of its own; --worktree a worktree of its own (--no-worktree writes
worktree: false where the page's default is true). --results, a comma list, states the words the stage
may report (none on the last stage: check reports them there); --no-results removes the list. --join, once per extension, states the stage's whole steps
list, each as uses: <extension>, if: extensions.<extension>, at: <point>; --no-joins removes it.
--fresh, --worktree, --results and --join, and their --no- forms, refuse to change a line or list with
a comment inside it or indented under it; --join also refuses steps with further settings or another
condition. --skill replaces the skills list as before, its comments included.

The make command ends the new workflow at --last-stage (default done) and starts it with empty on,
inputs and outputs blocks, which io and openers fill. The page command writes only the fields it is
given, adding one the page lacks where the shipped pages have it. --load, once per entry and in order,
states the whole list of what the first officer reads; a list with a comment or further settings is
refused, as is changing a line that ends in a comment. --default-concurrency and --default-worktree
are the stages' defaults. --state names the folder the cards are kept in.

The loop command with --none removes the stage's feedback-to, rounds and on-limit, a tell field the
stage stores, and their clauses in the stage's section.

The io command sets each field it is given and leaves the others. --carries: the card fields a new
card must have. --from, once per opener: <workflow>/<stage>, person, any, or "outside: <name>".
--results: the result values a card can end with. --hands-back: what a card leaves when it ends.
--carries and --results take a comma list, "" for none. --input, once per input, writes the
description of a card field in the inputs block; the card must carry that field. Where the page also states on, inputs or
outputs, io and openers write both forms: the line and the block. An opener or input that stays keeps
its lines; removing an opener that has further settings or a comment inside it, or an input that has
a comment inside it, is refused. Neither command adds a block the page does not have, or a
results or description line to an outputs block that states something; an empty one gets both.

The call command states a stage's whole hand-off each time: the stage opens a card in the --to
workflow. With --wait it holds until that card ends and reads its result; without it, or with
--no-wait, it is done once the card is opened. --on, only with --wait, says what a result does: next
goes on, the name of an earlier stage returns there. --with, once per input of the --to workflow,
states the whole of what the stage passes as key=text; --no-with removes it; with neither, what the
stage passes is left as it is. --none removes the hand-off and what it passes.

The branch command writes the label of a line the page already holds under transitions: the condition
under which a card goes from the stage to --to. It refuses a line the page does not hold.

Link sets the stage to open a card in the --to workflow and admits it on the receiving page.
It adds a hands-to sentence and defaults to no wait. Use unlink before changing targets.
Use --wait with --on for each answer and --with for each input, as for call.

Use workflow-title to change the heading and any existing title field. purpose replaces the
text beneath the heading (use --text "" to clear it). openers replaces the opener
list, in input-from and in the on block where the page has one.
Use result to add or redirect a label. --end sends that result to the last stage: <stage> is the
stage the result comes from, and the last stage takes no results. Use --none to remove a named line.
For a waiting call, use the receiver's result names. The first named line of a stage that does not
wait also keeps the move to the next stage as PASSED, where the line goes elsewhere, or where the
stage lists results or, listing none, has feedback-to; result --label PASSED --none removes it.
Use return-to to change a return destination while keeping its custom instructions.

Delete needs --hand even without a hand-off. Use --hand none to drop it or when
there is none. A surviving stage without a hand-off can take it and its inputs.
Keep the initial and terminal stages. Give --route KEY=STAGE for each incoming line.
  order:PREVIOUS is required even with named results. It must go to the stage
    immediately after the deleted one. To skip a stage, change a named line instead.
  return:SOURCE redirects feedback-to to an earlier stage.
  answer:SOURCE:RESULT redirects an on-result pair RESULT=deleted-stage to an
    earlier stage of the caller. RESULT=next follows order and needs no answer route.
  result:SOURCE:LABEL redirects a named transition.
Example with scope, build and verify in order, where verify returns to build:
  de flow delete demo build --route order:scope=verify --route return:verify=scope --hand none

The check command also reports a hand-off whose --to workflow does not exist; whose --to workflow
has a --from holding neither <workflow>/<stage> of the caller nor any; whose --on names a result
that is not in the --to workflow's --results; and which waits but leaves one of those --results
without an --on. It also reports a word in a stage's `results:` list that no field routes; an on-result
on a stage with no call that waits; and a result word or transition label with a line break.
Where a stage states `with:` and the --to page states `inputs:`, it reports each name that only one
of the two holds; a stage with no `with:` is not checked for this. Where a page states one thing
twice (`on:` and input-from, `inputs:` and input-carries, `outputs:` and output-results or
output-hands-back), it reports a pair that disagrees.

The view command writes one self-contained page that a plain browser opens (no Paseo needed): the workflow drawn as the
flow screen draws it, with the original workflow pages embedded. It prints the page's path and opens it; --no-open only
writes it, --out names the file. The viewer is read-only.

The route command prints one line per result of the stage, its destination taken from the fields
only, or one line saying none is defined. The results are the stage's `results:` list. A word goes
where the stage's on-result (a call that waits) says, else along the transition labelled with it,
else PASSED to the next stage (not when transitions leave the stage) and REJECTED to feedback-to.
A line back to feedback-to also gives on-limit, and rounds, when the stage has on-limit. A stage
without `results:` lists the words those fields route: its on-result words, its transition labels,
and PASSED and REJECTED when it has feedback-to. A line break in a word prints as an escape,
so each line stays one line. Then each skill in skills: gets one instruction in order, with its
if: condition when given. A stage without skills adds no lines. Packaged stage text follows
after a blank line when present, with ${CLAUDE_PLUGIN_ROOT} filled in from the installed plugin.
With --notes, the routes and skills are written in place
to the named file, relative to the working directory, and only the packaged text is printed.
If a write fails after opening a regular file, that file is removed, following any symlink.

Unquoted values in a page: true, false; integers and decimals, negative ones too (no +, leading zero
or exponent); text of letters, digits, spaces and _ . / - starting with a letter
(label: the head is pinned); and a list in [ ] of these or of quoted texts, not nested
(tools: [alpha, 2]). Words such as null, yes, no, on, off, y, n, nan, inf, True and FALSE, and
dates and other symbols, must be quoted. Anything else is refused.

The page keys description, load, on, inputs and outputs, and a stage's skills, steps and with, also take
an indented block: a map of `key: value` lines, or a list of `- ` values or maps, nested by indentation. A value
there is read as above, or is the empty map {}. on, inputs, outputs and with must be maps. A line of
a block that does not read is refused like any other. Of these keys, set writes a stage's description
skills and steps (--join) and call writes a stage's with; link, unlink and delete also update
on.workflow_call.from; io and openers update on, inputs, outputs.results and outputs.description;
page writes description and load.

The commands that edit a page send its original text to the shared writer and prepare every
changed page before replacing it. Writing needs Node.js 20.19.6 or later. The end field
can hold text or a map. Link replaces the caller first. Both unlink and delete
replace the called page first. If the process dies between renames, repeat the command
to finish the pair. A caller whose target admits any can still pass check between renames. Each field loop sets is
written twice: as a field and as a bullet `- **<field>:** <sentence holding the value>` in the
stage's section. set, page, io and branch write fields only. call updates a recognised hand-off opening or removes it with --none.
In a hands-to line, call and link correct the first whole wait sentence and remove repeats.
unlink and call --none remove those sentences.
After the opening, a wait sentence that follows a quote, bracket, backtick, `*`, `_`, `~`, `<` or `>` stays as written.
A wait sentence touching a mark also stays as written, except when the mark is `.`, `!`, `?`, `。`, `！` or `？` immediately before it.
Other wording stays in place.
Names are lower case letters, digits and hyphens.
Use a new workflow name for add or make and a new stage name for stage add or insert.
A second delete refuses the missing stage.

Exit codes:
  0  done: a listing printed, a page written or already holding it, or check printed ok
  1  check found a problem: one line each, a page that does not read included
  2 a page holds a line the reader does not know (file, line number and line go to stderr,
    nothing else is printed) or cannot be read; also a bad name or option, a name that exists
    or does not, a stage with no section, a page that cannot be written, check of no such
    workflow, a root that is not a folder: one line on stderr.
  3  apply found a changed base. Read the pages again before retrying.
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
BLOCK_KEYS = ("description", "load", "on", "inputs", "outputs")
MAP_KEYS = ("on", "inputs", "outputs")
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
                if clause[2] == f"`{wanted[head[1]]}`: work rejected at `{head[1]}` goes back here.":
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
        if selected is not None:
            listed["schema"] = SHOW_SCHEMA
        if refused is not None:
            listed["unreadable"] = refused
        print(json.dumps(listed, ensure_ascii=False, allow_nan=False))
    else:
        print(render(flows))
        for page in refused or []:
            print(page["line"], file=sys.stderr)
    return 0


class Refuse(Exception):
    def __init__(self, message, kind="other", index=None):
        super().__init__(message)
        self.kind = kind
        self.index = index


class Stale(Refuse):
    pass


LOOP_KEYS = ("feedback-to", "rounds", "on-limit")
LINK_KEYS = IO_KEYS + ("calls", "wait", "on-result")
ON_LIMIT = ("ask", "rethink", "close-rejected")
FIELD_NAME = re.compile(r"[A-Za-z_][A-Za-z0-9_-]*")
CLAUSE = re.compile(r"- \*\*([a-z-]+):\*\* (.*)")
STAGE_HEADING = re.compile(r"### `([^`]+)`[ \t]*")
USAGE = {
    "workflow-title": "usage: de flow workflow-title <workflow> --text <title> [root]",
    "purpose": "usage: de flow purpose <workflow> --text <text> [root]",
    "openers": "usage: de flow openers <workflow> (--from <who> ... | --none) [root]",
    "result": "usage: de flow result <workflow> <stage> --label <result> (--to <stage> | --end | --none) [root]",
    "return-to": "usage: de flow return-to <workflow> <stage> --to <earlier-stage> [root]",
    "make": "usage: de flow make <workflow> <first-stage> --title <text> --first-title <text> [--last-stage <name>] [root]",
    "page": "usage: de flow page <workflow> [--description <text>] [--entity-type <name>] [--entity-label <text>] "
            "[--entity-label-plural <text>] [--trunk <branch>] [--state <folder>] "
            "[--load file:<path>|skill:<name>]... [--default-concurrency <n>] "
            "[--default-worktree | --no-default-worktree] [root]",
    "title": "usage: de flow title <workflow> <stage> --text <title> [root]",
    "how": "usage: de flow how <workflow> <stage> --text <instructions> [root]",
    "link": "usage: de flow link <workflow> <stage> --to <workflow> [--wait|--no-wait] [--on RESULT=stage|next]... [--with key=text]... [root]",
    "unlink": "usage: de flow unlink <workflow> <stage> [root]",
    "insert": "usage: de flow insert <workflow> <stage> --after <stage> --reach <source>=<result> ... [root]",
    "delete": "usage: de flow delete <workflow> <stage> --route <incoming>=<destination> ... --hand <replacement-stage|none> [root]",
    "add": "usage: de flow add <name> [root]",
    "stage add": "usage: de flow stage add <workflow> <stage> [--after <stage>] [root]",
    "set": "usage: de flow set <workflow> <stage> [--description <text>] [--skill <name>[=<condition>]]... "
           "[--no-skills] [--gate | --no-gate] [--if <text> | --no-if] [--fresh | --no-fresh] "
           "[--worktree | --no-worktree] [--results A,B | --no-results] [--join <extension>@<point>]... "
           "[--no-joins] [root]",
    "loop": "usage: de flow loop <workflow> <stage> ([--back-to <stage>] [--rounds <n>] "
            "[--on-limit ask|rethink|close-rejected] [--tell <text>] | --none) [root]",
    "io": "usage: de flow io <workflow> [--carries a,b] [--from who]... [--results A,B] [--hands-back text] [--input name=text]... [root]",
    "call": "usage: de flow call <workflow> <stage> (--to <workflow> [--wait|--no-wait] "
            "[--on RESULT=stage|next]... [--with key=text]... [--no-with] | --none) [root]",
    "branch": "usage: de flow branch <workflow> <stage> --to <stage> --if <text> [root]",
    "check": "usage: de flow check <workflow> [root]",
    "route": "usage: de flow route <workflow> <stage> [--notes <file>] [root]",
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


def refusal(error, kind, index=None):
    message = " ".join(str(error).split())
    if os.environ.get("DE_FLOW_REFUSAL") == "json":
        print(json.dumps(dict(kind=kind, message=message, index=index)), file=sys.stderr)
    else:
        print(message, file=sys.stderr)


def guarded(command, *, needs_plugin=False):
    def run(plugin_root, args):
        try:
            return command(plugin_root, args) if needs_plugin else command(args)
        except Stale as error:
            print(str(error), file=sys.stderr)
            return 3
        except Refuse as error:
            refusal(error, error.kind, error.index)
        except PageError as error:
            print(" ".join(str(error).split()), file=sys.stderr)
        except (OSError, UnicodeError, subprocess.SubprocessError) as error:
            refusal(error, "locked" if isinstance(error, PermissionError) else "other")
        return 2
    return run


def root_folder(text):
    root = Path(text)
    if not stat.S_ISDIR(os.stat(root).st_mode):
        raise Refuse(f"{quote(text)} is not a folder")
    return root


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


def one_line_text(text, option):
    if text.splitlines() != [text] or not text.strip() or any(ord(c) < 32 and c != "\t" for c in text):
        raise Refuse(f"{option} is empty or holds a line break")
    return text.strip()


def holds(text, value):
    return re.search(r"(?<![\w-])" + re.escape(str(value)) + r"(?![\w-])", text) is not None


def clause_holds(text, value):
    lead = re.match(r"`([^`]*)`", text)
    return lead[1] == str(value) if lead else holds(text, value)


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


@contextmanager
def project_lock(root):
    fd = os.open(root, os.O_RDONLY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def flow_edit(kind, positional, options, actions, root_index=2):
    name = positional[0]
    check_name(name, "workflow name")
    root = root_folder(positional[root_index] if len(positional) > root_index else ".")
    with project_lock(root):
        return edit_locked(root, name, kind, positional, options, actions, root_index)


def edit_locked(root, name, kind, positional, options, actions, root_index):
    pages = {}
    def load(workflow):
        check_name(workflow, "workflow name")
        relative = f"docs/{workflow}/README.md"
        try:
            raw = (root / relative).read_bytes().decode("utf-8")
        except FileNotFoundError:
            raw = None
        if raw is not None and parse_page(raw.replace("\r\n", "\n"), relative) is None:
            raise Refuse(f"{relative} has no stages")
        pages[relative] = raw
        return raw

    raw = load(name)
    for action in actions:
        action["workflow"] = name
        if root_index == 2:
            check_name(positional[1], "stage name")
            action["stage"] = positional[1]
    if kind in ("link", "unlink", "delete", "result") and raw is not None:
        data = parse_page(raw.replace("\r\n", "\n"), f"docs/{name}/README.md")
        state = next((s for s in data[1]["states"] if s["name"] == positional[1]), {}) if data else {}
        old = state.get("calls")
        target = options.get("--to") if kind == "link" else None
        if kind == "result":
            if "--end" in options:
                end = next((s["name"] for s in data[1]["states"] if s.get("terminal")), None)
                if not end:
                    raise Refuse("no terminal stage")
                actions[0]["to"] = end
            if not state.get("wait"):
                old = None
        if old and target and old != target:
            raise Refuse("unlink the current hand-off before linking a different workflow")
        if old or target:
            load(old or target)
    changed = written_pages(pages, actions)
    caller = f"docs/{name}/README.md"
    ordered = sorted(changed, key=lambda key: key != caller if kind == "link" else key == caller)
    try:
        publish(root, pages, changed, ordered)
    except Stale as error:
        raise Refuse(str(error)) from error
    return 0


def written_pages(pages, actions):
    path = Path(__file__).resolve().parents[1] / "workflow-core/writer/cli.mjs"
    try:
        proc = subprocess.run(["node", str(path), "--json-errors"], input=json.dumps(dict(pages=pages, actions=actions)),
                              capture_output=True, text=True, encoding="utf-8")
    except FileNotFoundError:
        raise Refuse("writing workflow pages needs Node.js 20.19.6 or later", "node")
    if proc.returncode:
        try:
            error = json.loads(proc.stderr)
        except ValueError:
            raise Refuse("the workflow writer failed")
        raise Refuse(error["message"], error["kind"], error.get("index"))
    try:
        result = json.loads(proc.stdout)
    except ValueError:
        raise Refuse("invalid output from the workflow writer")
    if not isinstance(result, dict) or set(result) != {"pages"} or not isinstance(result["pages"], dict):
        raise Refuse("invalid output from the workflow writer")
    changed = result["pages"]
    for key, value in changed.items():
        if key not in pages or not isinstance(value, str) or not parse_page(value.replace("\r\n", "\n"), key):
            raise Refuse("invalid page from the workflow writer")
    return changed


def action_schema():
    schema = Path(__file__).resolve().parents[1] / "workflow-core/writer/actions.json"
    return json.loads(schema.read_text(encoding="utf-8"))


def apply_help():
    print("""Usage: de flow apply [root] < request.json
Send one JSON object on stdin. root defaults to the current project.
{"base":{"docs/sample/README.md":"<sha256>"},"actions":[{"kind":"title","workflow":"sample","stage":"start","text":"Begin"}]}
base maps every page read or changed, including receivers, to its current lowercase
SHA-256 hex digest (shasum -a 256 FILE), or null if absent. Actions run in order.
Use workflow and stage names as IDs. Each action needs "kind" plus the fields
below. ? marks an optional key. The command in parentheses performs that edit.
Use lowercase letters, digits and hyphens for IDs, at least two characters,
beginning and ending with a letter or digit. Use an earlier stage for returns.
""")
    for kind, spec in action_schema().items():
        fields = ", ".join(f"{key}: {value}" for key, value in spec["fields"].items())
        print(f"  {kind} ({spec['command']})  {fields}")
    print("""
Use a terminal stage name for the end. For call, set to or set none to true.
With wait true, on is a list like ["OK=next","RETRY=start"]. Use openers with
from [] to clear the list. How takes the full instructions, including any
- **Inputs:**, - **Outputs:**, - **Good:** and - **Bad:** lines.
For delete, give routes like {"order:plan":"verify","return:verify":"plan"}.
See de flow --help for the other route keys and hand-off rules.
Example in a project without a sample workflow:

  printf '%s\\n' '{"base":{"docs/sample/README.md":null},"actions":[{"kind":"add","workflow":"sample"}]}' | de flow apply

Exit 0 saved (no stdout), 2 refused, 3 stale base (read the pages again).
Set DE_FLOW_REFUSAL=json for structured writer errors on stderr with a zero-based
action index when available.""")


@guarded
def flow_apply(args):
    if args in (["--help"], ["-h"]):
        apply_help()
        return 0
    if len(args) > 1:
        raise Refuse("usage: de flow apply [root]")
    root = root_folder(args[0] if args else ".").resolve()
    try:
        request = json.load(sys.stdin)
    except ValueError as error:
        raise Refuse("invalid edit request") from error
    if not isinstance(request, dict) or not isinstance(request.get("base"), dict) or not isinstance(request.get("actions"), list):
        raise Refuse("expected base and actions")
    schema = action_schema()
    for index, action in enumerate(request["actions"]):
        kind = action.get("kind") if isinstance(action, dict) else None
        if not isinstance(kind, str) or kind not in schema:
            raise Refuse(f"{index}: unknown action", index=index)
        fields = {field.rstrip("?") for field in schema[kind]["fields"]}
        for key in action:
            if key != "kind" and key not in fields:
                raise Refuse(f"{index}: unknown field {key} for {kind}", index=index)
    with project_lock(root):
        pages = {}
        for key, digest in request["base"].items():
            if not re.fullmatch(r"docs/[a-z0-9][a-z0-9-]*[a-z0-9]/README\.md", key):
                raise Refuse("invalid workflow page path")
            path = root / key
            if path.resolve() != path:
                raise Refuse("workflow page path contains a symbolic link")
            if digest is not None and not (isinstance(digest, str) and re.fullmatch("[0-9a-f]{64}", digest)):
                raise Refuse("invalid base digest")
            try:
                raw = path.read_bytes()
            except FileNotFoundError:
                raw = None
            if (hashlib.sha256(raw).hexdigest() if raw is not None else None) != digest:
                raise Stale(f"{key} changed")
            pages[key] = raw.decode("utf-8") if raw is not None else None
        changed = written_pages(pages, request["actions"])
        # Respect each hand-off's publication order across the whole batch.
        prerequisites = {key: set() for key in changed}
        for key in changed:
            def calls(text):
                data = parse_page(text.replace("\r\n", "\n"), key) if text else None
                return {s["calls"] for s in data[1]["states"] if s.get("calls")} if data else set()
            before, after = calls(pages[key]), calls(changed[key])
            for flow in before ^ after:
                target = f"docs/{flow}/README.md"
                if target in changed:
                    first, last = (key, target) if flow in after else (target, key)
                    prerequisites[last].add(first)
        ordered = []
        while prerequisites:
            ready = [key for key, dependencies in prerequisites.items() if dependencies.issubset(ordered)]
            if not ready:
                # Follow outstanding dependencies until we enter a cycle.
                trail = []
                key = min(prerequisites)
                while key not in trail:
                    trail.append(key)
                    key = min(prerequisites[key].intersection(prerequisites))
                ready = [min(trail[trail.index(key):])]
            ordered.extend(ready)
            for key in ready:
                del prerequisites[key]
        publish(root, pages, changed, ordered)
    return 0


def publish(root, pages, changed, ordered):
    staged, backups, installed, folders = {}, {}, [], []
    def temporary(path, text, mode):
        with tempfile.NamedTemporaryFile(dir=path.parent, prefix=".README.md.", delete=False) as f:
            try:
                f.write(text.encode("utf-8"))
                f.flush()
                os.fchmod(f.fileno(), mode)
                os.fsync(f.fileno())
            except BaseException:
                os.unlink(f.name)
                raise
            return Path(f.name)
    def current(path):
        try:
            return path.read_bytes().decode("utf-8")
        except FileNotFoundError:
            return None
    try:
        for key in ordered:
            path = root / key
            for folder in (path.parent.parent, path.parent):
                if not folder.exists():
                    folder.mkdir()
                    folders.append(folder)
            if pages[key] is not None:
                with path.open("r+b") as f:
                    mode = stat.S_IMODE(os.fstat(f.fileno()).st_mode)
            else:
                mask = os.umask(0)
                os.umask(mask)
                mode = 0o666 & ~mask
            staged[key] = temporary(path, changed[key], mode)
            if len(ordered) > 1 and pages[key] is not None:
                backups[key] = temporary(path, pages[key], mode)
        if any(current(root / key) != before for key, before in pages.items()):
            raise Stale("a workflow page changed while preparing the edit")
        for key in ordered:
            os.replace(staged[key], root / key)
            installed.append(key)
    except OSError as error:
        for key in reversed(installed):
            path = root / key
            if current(path) != changed[key]:
                continue
            if key in backups:
                os.replace(backups[key], path)
            else:
                path.unlink()
        raise
    finally:
        for path in [*staged.values(), *backups.values()]:
            path.unlink(missing_ok=True)
        for folder in reversed(folders):
            try:
                folder.rmdir()
            except OSError:
                pass


@guarded
def flow_add(args):
    options, pos = parse_args(args, USAGE["add"], (), 1, 2)
    return flow_edit("add", pos, options, [{"kind": "add"}], 1)


@guarded
def flow_stage_add(args):
    options, pos = parse_args(args, USAGE["stage add"], ("--after",), 2, 3)
    action = {"kind": "stage"}
    if "--after" in options:
        action["after"] = options["--after"]
    return flow_edit("stage", pos, options, [action])


@guarded
def flow_set(args):
    options, positional = parse_args(args, USAGE["set"], ("--description", "--if", "--results"), 2, 3,
                                     repeated=("--skill", "--join"),
                                     flags=("--no-skills", "--gate", "--no-gate", "--no-if", "--fresh", "--no-fresh",
                                            "--worktree", "--no-worktree", "--no-results", "--no-joins"))
    pairs = (("--skill", "--no-skills"), ("--gate", "--no-gate"), ("--if", "--no-if"), ("--fresh", "--no-fresh"),
             ("--worktree", "--no-worktree"), ("--results", "--no-results"), ("--join", "--no-joins"))
    if not options or any(one in options and other in options for one, other in pairs):
        raise Refuse(USAGE["set"])
    name, stage = positional[:2]
    check_name(name, "workflow name")
    check_name(stage, "stage name")

    actions = []
    if "--description" in options:
        actions.append(dict(kind="describe", text=one_line_text(options["--description"], "--description")))
    if "--skill" in options or "--no-skills" in options:
        skills = []
        for given in options.get("--skill", []):
            name, sep, condition = given.partition("=")
            skills.append({"name": name, **({"if": one_line_text(condition, "--skill")} if sep else {})})
        actions.append(dict(kind="skills", skills=skills))
    if "--gate" in options or "--no-gate" in options:
        actions.append(dict(kind="gate", on="--gate" in options))
    if "--if" in options or "--no-if" in options:
        actions.append({"kind": "if", **({"text": one_line_text(options["--if"], "--if")} if "--if" in options else {})})
    for kind in ("fresh", "worktree"):
        if f"--{kind}" in options or f"--no-{kind}" in options:
            actions.append(dict(kind=kind, on=f"--{kind}" in options))
    if "--results" in options:
        actions.append(dict(kind="results", results=comma_list(options["--results"], "--results", RESULT)))
    elif "--no-results" in options:
        actions.append(dict(kind="results"))
    if "--join" in options or "--no-joins" in options:
        joins = []
        for given in options.get("--join", []):
            extension, at, point = given.partition("@")
            if not at:
                raise Refuse(f"--join {quote(given)} is not <extension>@<point>")
            joins.append(dict(extension=extension, point=point))
        actions.append(dict(kind="joins", joins=joins))
    return flow_edit("set", positional, options, actions)


@guarded
def flow_loop(args):
    options, positional = parse_args(args, USAGE["loop"], ("--back-to", "--rounds", "--on-limit", "--tell"), 2, 3,
                                     flags=("--none",))
    if not options or "--none" in options and len(options) > 1:
        raise Refuse(USAGE["loop"])
    name, stage = positional[:2]
    check_name(name, "workflow name")
    check_name(stage, "stage name")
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

    actions = []
    for kind, key, value in (("back-to", "to", back_to), ("rounds", "rounds", rounds),
                             ("on-limit", "value", on_limit), ("tell", "text", tell)):
        if value is not None:
            actions.append({"kind": kind, key: value})
    return flow_edit("loop", positional, options, actions or [{"kind": "no-loop"}])


@guarded
def flow_io(args):
    options, positional = parse_args(args, USAGE["io"], ("--carries", "--results", "--hands-back"), 1, 2,
                                     repeated=("--from", "--input"))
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
    keys = dict(zip(IO_KEYS, ("carries", "from", "results", "handsBack")))
    action = {"kind": "io", **{keys[k]: v for k, v in values.items()}}
    if "--input" in options:
        action["inputs"] = named_texts(options["--input"], "--input")
    return flow_edit("io", positional, options, [action], 1)


def named_texts(pairs, option):
    out = {}
    for pair in pairs:
        key, equals, text = pair.partition("=")
        if not equals or not FIELD_NAME.fullmatch(key):
            raise Refuse(f"{option} {quote(pair)} is not name=text")
        if key in out:
            raise Refuse(f"{option} names {key} twice")
        out[key] = one_line_text(text, f"{option} text")
    return out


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
    action = {"kind": "call", "wait": "--wait" in options}
    for flag, key in (("--none", "none"), ("--to", "to"), ("--on", "on"), ("--no-with", "noWith")):
        if flag in options:
            action[key] = options[flag]
    if passed is not None:
        action["with"] = passed
    return flow_edit("call", positional, options, [action])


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
    return flow_edit("branch", positional, options, [dict(kind="branch", to=options["--to"], text=label)])


PAGE_TEXT = (("--description", "description"), ("--entity-type", "entityType"), ("--entity-label", "entityLabel"),
              ("--entity-label-plural", "entityLabelPlural"), ("--trunk", "trunk"), ("--state", "state"))
EDIT_OPTIONS = {
    "make": (("--title", "--first-title", "--last-stage"), (), ()),
    "page": ((*(option for option, _ in PAGE_TEXT), "--default-concurrency"), ("--load",),
             ("--default-worktree", "--no-default-worktree")),
    "title": (("--text",), (), ()),
    "how": (("--text",), (), ()),
    "workflow-title": (("--text",), (), ()),
    "purpose": (("--text",), (), ()),
    "openers": ((), ("--from",), ("--none",)),
    "result": (("--label", "--to"), (), ("--end", "--none")),
    "return-to": (("--to",), (), ()),
    "link": (("--to",), ("--on", "--with"), ("--wait", "--no-wait")),
    "unlink": ((), (), ()),
    "insert": (("--after",), ("--reach",), ()),
    "delete": (("--hand",), ("--route",), ()),
}


def new_edit(kind):
    @guarded
    def run(args):
        opts, repeated, flags = EDIT_OPTIONS[kind]
        count = 1 if kind in ("workflow-title", "purpose", "openers", "page") else 2
        options, pos = parse_args(args, USAGE[kind], opts, count, count + 1, repeated=repeated, flags=flags)
        def required(key):
            if key not in options or not options[key].strip():
                raise Refuse(USAGE[kind])
            return options[key]
        action = {"kind": kind}
        if kind == "page":
            default = ("--default-worktree" in options, "--no-default-worktree" in options)
            if not options or all(default):
                raise Refuse(USAGE[kind])
            for option, key in PAGE_TEXT:
                if option in options:
                    action[key] = one_line_text(options[option], option)
            if "--load" in options:
                action["load"] = []
                for given in options["--load"]:
                    source, colon, value = given.partition(":")
                    if not colon or source not in ("file", "skill"):
                        raise Refuse(f"--load {quote(given)} is not file:<path> or skill:<name>")
                    action["load"].append({source: one_line_text(value, "--load")})
            if "--default-concurrency" in options:
                count_given = options["--default-concurrency"]
                if not re.fullmatch("[1-9][0-9]{0,8}", count_given):
                    raise Refuse(f"--default-concurrency {quote(count_given)} is not a whole number of 1 or more")
                action["concurrency"] = int(count_given)
            if any(default):
                action["worktree"] = default[0]
        elif kind == "openers":
            if ("--none" in options) == ("--from" in options):
                raise Refuse(USAGE[kind])
            action["from"] = options.get("--from", [])
        elif kind == "result":
            if sum(key in options for key in ("--to", "--end", "--none")) != 1:
                raise Refuse(USAGE[kind])
            action.update(label=required("--label"), to=options.get("--to"))
        elif kind == "return-to":
            action["to"] = required("--to")
        elif kind == "purpose":
            if "--text" not in options:
                raise Refuse(USAGE[kind])
            action["text"] = options["--text"]
        elif kind in ("how", "title", "workflow-title"):
            action["text"] = required("--text") if kind == "how" else one_line_text(required("--text"), "--text")
        elif kind == "make":
            action.update(title=one_line_text(required("--title"), "--title"),
                          firstTitle=one_line_text(required("--first-title"), "--first-title"))
            if "--last-stage" in options:
                check_name(required("--last-stage"), "stage name")
                action["lastStage"] = options["--last-stage"]
        elif kind == "link":
            if "--wait" in options and "--no-wait" in options:
                raise Refuse(USAGE[kind])
            action.update(to=required("--to"), wait="--wait" in options)
            if "--on" in options:
                action["on"] = options["--on"]
            if "--with" in options:
                passed = {}
                for pair in options["--with"]:
                    key, sep, value = pair.partition("=")
                    if not sep or not FIELD_NAME.fullmatch(key) or key in passed:
                        raise Refuse(USAGE[kind])
                    passed[key] = value
                action["with"] = passed
        elif kind == "insert":
            action.update(after=required("--after"), reach=[])
            for pair in options.get("--reach", []):
                source, sep, label = pair.partition("=")
                if not sep or not label:
                    raise Refuse(USAGE[kind])
                action["reach"].append({"from": source, "label": label})
        elif kind == "delete":
            hand = required("--hand")
            action.update(hand=None if hand == "none" else hand, routes={})
            for pair in options.get("--route", []):
                incoming, sep, destination = pair.rpartition("=")
                if not sep or incoming in action["routes"]:
                    raise Refuse(USAGE[kind])
                action["routes"][incoming] = destination
        return flow_edit(kind, pos, options, [action], count)
    return run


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
    out += [f"outside: {who.get('cron') if who.get('name') is None else who['name']}"
            for who in (timed if isinstance(timed, list) else []) if isinstance(who, dict)]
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


def skill_lines(skills):
    if not isinstance(skills, list):
        raise Refuse("expected a list of stage skills")
    for entry in skills:
        item = entry if isinstance(entry, dict) else {"skill": entry}
        name, condition = item.get("skill"), item.get("if")
        if not isinstance(name, str) or not name.strip() or ("if" in item and
                (not isinstance(condition, str) or not condition.strip())):
            raise Refuse("expected a skill name and optional text condition")
        when = f" if {one_line(condition)}" if condition else ""
        yield f"Use `{one_line(name)}`{when}"


def write_route_notes(path, data):
    with path.open("wb") as stream:
        opened = os.fstat(stream.fileno())
        target = path.resolve()
        try:
            stream.write(data)
            stream.close()
        except OSError:
            if stat.S_ISREG(opened.st_mode) and os.path.samestat(opened, target.lstat()):
                target.unlink()
            raise


def _flow_route(plugin_root, args):
    options, positional = parse_args(args, USAGE["route"], ("--notes",), 2, 3)
    name, stage = positional[:2]
    check_name(name, "workflow name")
    check_name(stage, "stage name")
    root = root_folder(positional[2] if len(positional) > 2 else ".")
    relative = f"docs/{name}/README.md"
    try:
        raw = (root / relative).read_bytes()
    except (FileNotFoundError, NotADirectoryError):
        raise Refuse(f"no workflow {name} under docs/")
    parsed = parse_page(raw.decode("utf-8").replace("\r\n", "\n"), relative)
    if parsed is None:
        raise Refuse(f"{relative} is not a workflow page: no stages block")
    states = parsed[1]["states"]
    names = [state["name"] for state in states]
    if stage not in names:
        raise Refuse(f"no stage {stage} in {relative}")
    state = states[names.index(stage)]
    found = routes_of(states, parsed[1].get("transitions", []), stage)
    routes = [route_line(names, state, result, target) for result, target in found]
    notes = "\n".join([ROUTE_HEAD, *(routes or [NO_ROUTES]), *skill_lines(state.get("skills", []))]) + "\n"

    # see docs/adr/0043-page-skeleton-stage-text.md
    stage_file = plugin_root / "workflows" / name / "stages" / f"{stage}.md"
    try:
        text = stage_file.read_bytes().decode("utf-8").replace("${CLAUDE_PLUGIN_ROOT}", str(plugin_root))
    except FileNotFoundError:
        text = ""
    except (OSError, UnicodeError) as error:
        raise Refuse(f"cannot read {stage_file}: {error}") from error

    if "--notes" in options:
        path = Path(options["--notes"])
        try:
            write_route_notes(path, notes.encode("utf-8"))
        except OSError as error:
            raise Refuse(f"cannot write {path}: {error}") from error
    else:
        print(notes, end="")
        if text:
            print()
    print(text, end="")
    return 0


flow_route = guarded(_flow_route, needs_plugin=True)


def wrong_hand_off(root, target, text):
    if not target or target not in re.split(r"[^A-Za-z0-9_-]+", text):
        return True
    for name in re.findall(r"`([^`]+)`", text):
        if name == target or not NAME.fullmatch(name):
            continue
        folder = root / "docs" / name
        if folder.is_symlink() or (folder / "README.md").is_symlink():
            continue
        if called_page(root, name)[1] is None:
            return True
    return False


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
    out, states = restated_problems(relative, data.get("header", {})), data["states"]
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
                if not inside[i] and lines[i].startswith("- **hands to:** "):
                    if wrong_hand_off(root, state.get("calls"), lines[i].partition(":** ")[2]):
                        out.append(f"{relative}: stage {stage}: check the hand-off text, it may name another workflow")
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

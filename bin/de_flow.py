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

  show [--json] [--keep-going] [root]  print every workflow's stages and lines
  add <name> [root]  write docs/<name>/README.md with stages start and done
  stage add <workflow> <stage> [--after <stage>] [root]  add a stage and its ### section
  loop <workflow> <stage> [--back-to <stage>] [--rounds <n>] [--on-limit ask|close-rejected] [--tell <text>] [root]  set a stage's loop fields and clauses
  check <workflow> [root]  print one line per problem, or ok

[root] is the project folder that holds docs/ (default: the current folder). A workflow is the
page docs/<workflow>/README.md under it.

The show command reads docs/*/README.md under root and prints every
workflow that has a `stages:` block: its name and path, its stages in order with
their fields, and its lines (order, feedback-to, transition). It writes nothing.

  --json   print the same as data: {"workflows": [{"name", "path", "stages", "lines"}]}; a stage
           with feedback-to whose section holds a `- **feedback-to:**` bullet also carries
           "tell", the sentence of that bullet, unless the bullet is the one `loop --back-to`
           writes when no --tell was given or the stage stores a `tell:` field of its own, which
           is then printed as it is
  --keep-going   a page the reader refuses, or cannot open or decode, does not stop the listing: the
           other workflows are printed, that page's line goes to stderr (with --json it is listed instead as
           "unreadable": [{"path", "line"}]) and the exit code is 0; with --json a stage's
           "tell" is then only that sentence, never a `tell:` field the stage stores itself

Unquoted values: true, false, integers, decimals, or text of letters, digits, spaces and _ . / -
starting with a letter (label: the head is pinned); other words such as null, yes, no, on and off,
signs, exponents, dates and symbols must be quoted. Anything else is refused.

The commands that edit a page do it as a line patch, after reading it with the same reader,
and write it whole (a temporary file renamed over it) or not at all. A rule a worker must follow is
written twice: as a field and as a bullet `- **<field>:** <sentence holding the value>` in the
stage's section. Names are lower case letters, digits and hyphens. A command given the same
arguments again changes nothing, except the two that create something, which refuse a name that exists.

Exit codes:
  0  done: a listing printed, a page written or already holding it, or check printed ok
  1  check found a problem: one line each, a page that does not read included
  2 a page holds a line the reader does not know (file, line number and line go to stderr,
    nothing else is printed) or cannot be read; also a bad name or option, a name that exists
    or does not, a stage with no section, a page that cannot be written, check of no such
    workflow: one line on stderr and nothing written.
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


def read_stages(lines, first_line, entries=None):
    out, section, item, inside, seen, stages_line = {}, None, None, False, False, None
    section_line, entry_lines = {}, {"states": [], "transitions": []}
    for number, line in enumerate(lines, first_line):
        try:
            if not line.strip() or line.startswith(" ") and line.lstrip().startswith("#") or line.startswith("#"):
                continue
            if not line.startswith(" "):
                if line.startswith("\t") or not TOP_KEY.fullmatch(line):
                    if inside:
                        raise ValueError(line)
                    continue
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
                item[pair[1]] = scalar(pair[2] or "")
                continue
            raise ValueError(line)
        except (ValueError, IndexError):
            raise PageError((number, line))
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
    for move, (number, line) in zip(out.get("transitions", []), entry_lines["transitions"]):
        if "from" not in move or "to" not in move:
            raise PageError((number, line))
    if entries is not None:
        entries.update(entry_lines)
    return out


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
                      "tells": tells_of(text, parsed[0], states)})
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
    return {"name": flow["name"], "path": flow["path"], "stages": stages, "lines": flow["lines"]}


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
        out = [f"{flow['name']} ({flow['path']})", "  stages:"]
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
        print(f"usage: de flow show [--json] {'[--keep-going] ' if refused is not None else ''}[root]", file=sys.stderr)
        return 2
    root = Path(rest[0] if rest else ".")
    try:
        flows = read_workflows(root, refused)
    except PageError as error:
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
ON_LIMIT = ("ask", "close-rejected")
CLAUSE = re.compile(r"- \*\*([a-z-]+):\*\* (.*)")
STAGE_HEADING = re.compile(r"### `([^`]+)`[ \t]*")
START_DONE = [{"name": "start", "initial": True}, {"name": "done", "terminal": True}]
USAGE = {
    "add": "usage: de flow add <name> [root]",
    "stage add": "usage: de flow stage add <workflow> <stage> [--after <stage>] [root]",
    "loop": "usage: de flow loop <workflow> <stage> [--back-to <stage>] [--rounds <n>] "
            "[--on-limit ask|close-rejected] [--tell <text>] [root]",
    "check": "usage: de flow check <workflow> [root]",
}


def quote(value):
    return json.dumps(value, ensure_ascii=False)


def parse_args(args, usage, options, low, high):
    values, positional, i = {}, [], 0
    while i < len(args):
        arg = args[i]
        if arg in options:
            if arg in values or i + 1 >= len(args):
                raise Refuse(usage)
            values[arg] = args[i + 1]
            i += 2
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
    else:
        sentence = "when the returns are used up, close the card as rejected without asking."
    return f"- **{key}:** `{value}`: {sentence}"


@guarded
def flow_loop(args):
    options, positional = parse_args(args, USAGE["loop"], ("--back-to", "--rounds", "--on-limit", "--tell"), 2, 3)
    if not options:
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
        raise Refuse(f"--on-limit {quote(on_limit)} is not ask or close-rejected")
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
    out, states = [], data["states"]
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
            for key in ("rounds", "on-limit"):
                if key not in state and key not in found_clauses:
                    out.append(f"{relative}: stage {stage}: feedback-to without {key}")
        if "rounds" in state and not (type(state["rounds"]) is int and state["rounds"] >= 1):
            out.append(f"{relative}: stage {stage}: rounds is not a whole number of 1 or more")
        if "on-limit" in state and state["on-limit"] not in ON_LIMIT:
            out.append(f"{relative}: stage {stage}: on-limit is not ask or close-rejected")
        for key in LOOP_KEYS:
            clauses = found_clauses.get(key, [])
            if len(clauses) > 1:
                out.append(f"{relative}: stage {stage}: two clauses for {key}")
            elif key in state and not clauses and sections.get(stage):
                out.append(f"{relative}: stage {stage}: field {key} has no clause")
            elif key not in state and clauses:
                out.append(f"{relative}: stage {stage}: clause {key} has no field")
            elif clauses and not clause_holds(clauses[0], state[key]):
                out.append(f"{relative}: stage {stage}: clause {key} does not hold the value {quote(state[key])}")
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

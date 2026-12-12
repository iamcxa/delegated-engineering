import decimal
import json
import math
import os
import re
import sys
from pathlib import Path

HELP = """Usage: de flow show [--json] [root]

Reads docs/*/README.md under root (default: the current folder) and prints every
workflow that has a `stages:` block: its name and path, its stages in order with
their fields, and its lines (order, feedback-to, transition). It writes nothing.

  --json   print the same as data: {"workflows": [{"name", "path", "stages", "lines"}]}

Unquoted values: true, false, integers, decimals, or text of letters, digits, spaces and _ . / -
starting with a letter (label: the head is pinned); other words such as null, yes, no, on and off,
signs, exponents, dates and symbols must be quoted. Anything else is refused.

Exit codes: 0 printed (no workflow prints `no workflow under docs/`), 2 a page
holds a line the reader does not know (file, line number and line go to stderr,
nothing else is printed) or cannot be read.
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


def read_stages(lines, first_line):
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
    return out


def read_workflows(root):
    flows = []
    try:
        with os.scandir(root / "docs") as scan:
            folders = sorted(scan, key=lambda entry: entry.name)
    except (FileNotFoundError, NotADirectoryError):
        return []
    for page in (Path(folder.path) / "README.md" for folder in folders):
        try:
            text = page.read_text(encoding="utf-8").replace("\r\n", "\n")
        except (FileNotFoundError, NotADirectoryError):
            continue
        found = re.match(r"---\n((?:.*?\n)??)---[ \t]*(?:\n|\Z)", text, re.S)
        if found is None or not re.search(r"^stages:", found[1], re.M):
            continue
        relative = page.relative_to(root).as_posix()
        try:
            data = read_stages(found[1].split("\n"), 2)
        except PageError as error:
            number, line = error.args[0]
            raise PageError(f"{relative}:{number}: {line}")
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
        flows.append({"name": page.parent.name, "path": relative, "stages": states, "lines": lines})
    return flows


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
    rest = [a for a in args if a != "--json"]
    if len(rest) > 1 or any(a.startswith("-") for a in rest):
        print("usage: de flow show [--json] [root]", file=sys.stderr)
        return 2
    root = Path(rest[0] if rest else ".")
    try:
        flows = read_workflows(root)
    except PageError as error:
        print(error, file=sys.stderr)
        return 2
    except (OSError, UnicodeError) as error:
        print(f"cannot read a workflow page: {error}", file=sys.stderr)
        return 2
    print(json.dumps({"workflows": flows}, ensure_ascii=False, allow_nan=False) if as_json else render(flows))
    return 0

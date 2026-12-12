import json
import re
import sys
from pathlib import Path

HELP = """Usage: de flow show [--json] [root]

Reads docs/*/README.md under root (default: the current folder) and prints every
workflow that has a `stages:` block: its name and path, its stages in order with
their fields, and its lines (order, feedback-to, transition). It writes nothing.

  --json   print the same as data: {"workflows": [{"name", "path", "stages", "lines"}]}

Exit codes: 0 printed (no workflow prints `no workflow under docs/`), 2 a page
holds a line the reader does not know (file, line number and line go to stderr,
nothing else is printed) or cannot be read.
"""

SECTIONS = ("defaults", "states", "transitions")


class PageError(ValueError):
    pass


def scalar(text):
    text = text.strip()
    if text.startswith("[") and text.endswith("]"):
        return [scalar(part) for part in text[1:-1].split(",") if part.strip()]
    if text in ("true", "false"):
        return text == "true"
    if re.fullmatch(r"-?\d+", text):
        return int(text)
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "'\"":
        return text[1:-1]
    if re.fullmatch(r"[^\s'\"\[\]{}#,:|>&*!%@`-][^'\"\[\]{}#,:]*", text):
        return text
    raise ValueError(text)


def read_stages(lines, first_line):
    out, section, item, inside = {}, None, None, False
    for number, line in enumerate(lines, first_line):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line.startswith(" "):
            inside = line.rstrip() == "stages:"
            continue
        if not inside:
            continue
        indent = len(line) - len(line.lstrip())
        body = line.strip()
        try:
            if indent == 2 and re.fullmatch(r"(defaults|states|transitions):", body):
                section = body[:-1]
                out[section] = {} if section == "defaults" else []
                item = None
                continue
            if section == "defaults" and indent == 4:
                key, sep, value = body.partition(":")
                if not sep or not re.fullmatch(r"[\w-]+", key):
                    raise ValueError(body)
                out[section][key] = scalar(value)
                continue
            if section in ("states", "transitions") and indent in (4, 6):
                if indent == 4:
                    if not body.startswith("- "):
                        raise ValueError(body)
                    item = {}
                    out[section].append(item)
                    body = body[2:]
                elif item is None or body.startswith("- "):
                    raise ValueError(body)
                key, sep, value = body.partition(":")
                if not sep or not re.fullmatch(r"[\w-]+", key.strip()) or key.strip() in item:
                    raise ValueError(body)
                item[key.strip()] = scalar(value)
                continue
            raise ValueError(body)
        except ValueError:
            raise PageError((number, line))
    for number, state in enumerate(out.get("states", [])):
        if "name" not in state:
            raise PageError((first_line, f"states entry {number + 1} has no name"))
    for number, move in enumerate(out.get("transitions", [])):
        if "from" not in move or "to" not in move:
            raise PageError((first_line, f"transitions entry {number + 1} has no from or to"))
    return out


def read_workflows(root):
    flows = []
    for page in sorted(root.glob("docs/*/README.md")):
        text = page.read_text(encoding="utf-8")
        found = re.match(r"---\n(.*?\n)---\n", text, re.S)
        if found is None or not re.search(r"^stages:", found[1], re.M):
            continue
        relative = page.relative_to(root).as_posix()
        try:
            data = read_stages(found[1].splitlines(), 2)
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


def show(flow):
    if isinstance(flow, bool):
        return "true" if flow else "false"
    if isinstance(flow, list):
        return "[" + ", ".join(show(part) for part in flow) + "]"
    return str(flow)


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
            label = f"  \"{line['label']}\"" if "label" in line else ""
            out.append(f"    {line['from']} -> {line['to']}  {line['kind']}{label}")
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
    print(json.dumps({"workflows": flows}, ensure_ascii=False) if as_json else render(flows))
    return 0

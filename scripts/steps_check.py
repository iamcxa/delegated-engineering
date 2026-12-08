#!/usr/bin/env python3
"""Hold a message that asks the owner to run or look at something whose steps nobody ran first.

  steps_check.py <record> --text-file <message>

The message asks something when it holds a non-blank line inside a ``` fence or a link (http:// or https://).
A message that asks nothing passes without reading the record. The record holds `### Step <N>` blocks, each
with `Asked:` and then `Ran:` with `Observed:`, or `Only he can: <what is left> — <why>`, or all three; lines
before the first block are ignored. A field runs to the next field or step. `Ran: none ...` counts as not run.
Prints one line per problem and exits 1; otherwise prints `steps complete: <N> steps, <M> left to him` and
exits 0. Exits 2 with one line on stderr when a file that is needed cannot be read.
"""
import re
import sys
from pathlib import Path

STEP = re.compile(r"^###\s+Step\s+(\d+)\b")
FIELD = re.compile(r"^(Asked|Ran|Observed|Only he can):[ \t]*(.*)$")
LINK = re.compile(r"https?://[^\s)>\]\"'`]+")
SEPARATOR = re.compile(r"\s(?:—|–|--|-)\s")


def squash(text):
    return " ".join(text.split())


def asked_items(message):
    """The fenced command lines and the links of the message, in order, without repeats."""
    items = []
    fenced = False
    for line in message.splitlines():
        if line.strip().startswith("```"):
            fenced = not fenced
        elif fenced and line.strip():
            items.append(squash(line))
    items += [m.group(0).rstrip(".,;:") for m in LINK.finditer(message)]
    return list(dict.fromkeys(items))


def steps(record):
    """`[(number, {field: text})]` for each step block of the record."""
    found = []
    field = None
    for line in record.splitlines():
        head = STEP.match(line)
        if head:
            found.append((int(head.group(1)), {}))
            field = None
            continue
        if not found:
            continue
        match = FIELD.match(line)
        if match:
            field = match.group(1)
            found[-1][1][field] = match.group(2)
        elif field:
            found[-1][1][field] += "\n" + line
    return [(n, {k: squash(v) for k, v in fields.items()}) for n, fields in found]


def only_he_can_reason(text):
    parts = SEPARATOR.split(text, maxsplit=1)
    return parts[-1]


def ran_and_observed(fields):
    ran = fields.get("Ran", "")
    return bool(ran) and not re.match(r"none\b", ran, re.I) and bool(fields.get("Observed"))


def problems(items, found, message):
    out = []
    left = 0
    asked = [f.get("Asked", "") for _, f in found]
    flat = squash(message)
    for n, fields in found:
        only = fields.get("Only he can")
        if "Asked" not in fields:
            out.append(f"step {n}: has no Asked:")
        if only is not None:
            if len(only_he_can_reason(only).split()) < 2:
                out.append(f"step {n}: Only he can: needs a reason of two or more words")
            else:
                left += 1
        elif not ran_and_observed(fields):
            out.append(f"step {n}: no observed run and no Only he can:")
        if fields.get("Asked") and fields["Asked"] not in flat:
            out.append(f"step {n}: Asked text is not in the message")
    for item in items:
        if not any(item in text for text in asked):
            out.append(f"not in any step: {item}")
    return out, left


def main(argv):
    if len(argv) != 4 or argv[2] != "--text-file":
        print("usage: steps_check.py <record> --text-file <message>", file=sys.stderr)
        return 2
    try:
        message = Path(argv[3]).read_text()
        items = asked_items(message)
        if not items:
            print("steps complete: 0 steps, 0 left to him")
            return 0
        found = steps(Path(argv[1]).read_text())
    except (OSError, UnicodeDecodeError) as err:
        print(f"cannot read {err.filename or 'a file'}: {err.strerror or err}", file=sys.stderr)
        return 2
    out, left = problems(items, found, message)
    if out:
        print("\n".join(out))
        return 1
    print(f"steps complete: {len(found)} steps, {left} left to him")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

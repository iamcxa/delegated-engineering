#!/usr/bin/env python3
"""Hold a message that asks the owner to run or look at something whose steps nobody ran first.

  steps_check.py <record> --text-file <message>

The message asks something when it holds a non-blank line inside a ``` or ~~~ fence or a link (http:// or https://).
A message that asks nothing passes without reading the record. The record holds `### Step <N>` blocks, each
with `Asked:` and then `Ran:` with `Observed:`, or `Only he can: <what is left> — <why>`, or all three; lines
before the first block are ignored. A field runs to the next field, heading or step; a command or link is covered only by an exact line or link of an `Asked:`. `Ran: none ...` counts as not run.
Prints one line per problem and exits 1; otherwise prints `steps complete: <N> steps, <M> left to him` and
exits 0. Exits 2 with one line on stderr when a file that is needed cannot be read.
"""
import re
import sys
from pathlib import Path

STEP = re.compile(r"^###\s+Step\s+(\d+)\b")
HEADING = re.compile(r"^#{1,6}\s")
FIELD = re.compile(r"^(Asked|Ran|Observed|Only he can):[ \t]*(.*)$")
FENCE = re.compile(r"^(`{3,}|~{3,})")
LINK_START = re.compile(r"https?://")
LINK_STOP = set(" \t\r\n<>\"'`]")
SEPARATOR = re.compile(r"\s*(?:—|–|--)\s*|\s+-\s+")


def squash(text):
    return " ".join(text.split())


def links(text):
    """The links of the text, parentheses kept when balanced, trailing `.,;:` stripped."""
    found = []
    for start in LINK_START.finditer(text):
        end = start.start()
        depth = 0
        while end < len(text) and text[end] not in LINK_STOP:
            if text[end] == "(":
                depth += 1
            elif text[end] == ")":
                if depth == 0:
                    break
                depth -= 1
            end += 1
        found.append(text[start.start():end].rstrip(".,;:"))
    return found


def asked_items(message):
    """The fenced command lines and the links of the message, in order, without repeats."""
    items = []
    fence = None
    for line in message.splitlines():
        stripped = line.strip()
        opening = FENCE.match(stripped)
        if fence:
            if opening and set(stripped) == {fence[0]} and len(stripped) >= len(fence):
                fence = None
            elif not opening and stripped:
                items.append(squash(line))
        elif opening:
            fence = opening.group(1)
    items += links(message)
    return list(dict.fromkeys(items))


def steps(record):
    """`[(number, {field: text})]` for each step block of the record, duplicates included."""
    found = []
    field = None
    for line in record.splitlines():
        head = STEP.match(line)
        if head:
            found.append((int(head.group(1)), {}))
            field = None
            continue
        if HEADING.match(line):
            found.append((None, {}))
            field = None
            continue
        if not found or found[-1][0] is None:
            continue
        match = FIELD.match(line)
        if match:
            field = match.group(1)
            found[-1][1][field] = match.group(2)
        elif field:
            found[-1][1][field] += "\n" + line
    return [(n, fields) for n, fields in found if n is not None]


def reason_after_separator(text):
    parts = SEPARATOR.split(text, maxsplit=1)
    return parts[1] if len(parts) == 2 else None


def ran_and_observed(fields):
    ran = squash(fields.get("Ran", ""))
    return bool(ran) and not re.match(r"none\b", ran, re.I) and bool(squash(fields.get("Observed", "")))


def problems(items, found, message):
    out = []
    left = 0
    seen = set()
    covered_lines = set()
    covered_links = set()
    flat = squash(message)
    for n, fields in found:
        asked = fields.get("Asked", "")
        covered_lines.add(squash(asked))
        covered_lines.update(squash(line) for line in asked.splitlines() if line.strip())
        covered_links.update(links(asked))
        if n in seen:
            out.append(f"step {n}: duplicate")
            continue
        seen.add(n)
        if not squash(asked):
            out.append(f"step {n}: Asked: is empty")
        elif squash(asked) not in flat:
            out.append(f"step {n}: Asked text is not in the message")
        only = fields.get("Only he can")
        if only is not None:
            reason = reason_after_separator(squash(only))
            if reason is None:
                out.append(f"step {n}: Only he can: needs a separator and a reason")
            elif len(reason.split()) < 2:
                out.append(f"step {n}: Only he can: needs a reason of two or more words")
            else:
                left += 1
        elif not ran_and_observed(fields):
            out.append(f"step {n}: no observed run and no Only he can:")
    for item in items:
        if item not in covered_lines and item not in covered_links:
            out.append(f"not in any step: {item}")
    return out, left, len(seen)


class Unreadable(Exception):
    pass


def read(path):
    try:
        return Path(path).read_text(encoding="utf-8")
    except (OSError, ValueError) as err:
        raise Unreadable(f"cannot read {path}: {getattr(err, 'strerror', None) or err}") from err


def main(argv):
    if len(argv) != 4 or argv[2] != "--text-file":
        print("usage: steps_check.py <record> --text-file <message>", file=sys.stderr)
        return 2
    try:
        message = read(argv[3])
        items = asked_items(message)
        if not items:
            print("steps complete: 0 steps, 0 left to him")
            return 0
        out, left, count = problems(items, steps(read(argv[1])), message)
    except Unreadable as err:
        print(err, file=sys.stderr)
        return 2
    if out:
        print("\n".join(out))
        return 1
    print(f"steps complete: {count} steps, {left} left to him")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

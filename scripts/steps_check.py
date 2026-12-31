#!/usr/bin/env python3
"""Hold a message that asks the owner to run or look at something whose steps nobody ran first.

  steps_check.py <record> --text-file <message>

The message asks something when it holds a non-blank line inside a ``` or ~~~ fence or a link (http:// or https://).
A message that asks nothing passes without reading the record. The record holds `### Step <N>` blocks, each
with `Asked:` and then `Ran:` with `Observed:`, or `Only he can: <what is left> — <why>`, or all three; lines
before the first block are ignored. `Ran:` and `Observed:` count only with text on the label's own line, and
`Ran: none ...` counts as not run. Every line inside a fence is a command and is covered only by an exact line of
an `Asked:`; a link only by an equal link of an `Asked:`.
Prints one line per problem and exits 1; otherwise prints `steps complete: <N> steps, <M> left to him` and
exits 0. Exits 2 with one line on stderr when a file that is needed cannot be read.
"""
import re
import sys
from pathlib import Path
from typing import Literal, Optional, cast

StepField = Literal["Asked", "Ran", "Observed", "Only he can"]
Step = tuple[int, dict[StepField, str]]
ASKED: Literal["Asked"] = "Asked"
RAN: Literal["Ran"] = "Ran"
OBSERVED: Literal["Observed"] = "Observed"
ONLY: Literal["Only he can"] = "Only he can"

STEP = re.compile(r"^###\s+Step\s+(\d+)\b")
FIELD = re.compile(r"^(Asked|Ran|Observed|Only he can):[ \t]*(.*)$")
FENCE = re.compile(r"^(`{3,}|~{3,})")
LINK_START = re.compile(r"https?://")
LINK_STOP = set("<>\"'`]")
SEPARATOR = re.compile(r"\s*(?:—|–|--)\s*|\s+-\s+")


def squash(text: str) -> str:
    return " ".join(text.split())


def links(text: str) -> list[str]:
    """The links of the text: each runs to whitespace, a closing quote, bracket or backtick, or an unmatched `)`."""
    found = []
    for start in LINK_START.finditer(text):
        end = start.start()
        depth = 0
        while end < len(text) and not text[end].isspace() and text[end] not in LINK_STOP:
            if text[end] == "(":
                depth += 1
            elif text[end] == ")":
                if depth == 0:
                    break
                depth -= 1
            end += 1
        found.append(text[start.start():end])
    return found


def asked_items(message: str) -> list[str]:
    """The fenced command lines and the links of the message, in order, without repeats."""
    items = []
    fence: Optional[str] = None
    for line in message.splitlines():
        stripped = line.strip()
        opening = FENCE.match(stripped)
        if fence:
            if opening and set(stripped) == {fence[0]} and len(stripped) >= len(fence):
                fence = None
            elif stripped:
                items.append(squash(line))
        elif opening:
            fence = cast(str, opening.group(1))
    items += links(message)
    return list(dict.fromkeys(items))


def steps(record: str) -> list[Step]:
    """`[(number, {field: text})]` for each step block; only `Asked:` and `Only he can:` continue on later lines."""
    found: list[Step] = []
    field: Optional[StepField] = None
    for line in record.splitlines():
        head = STEP.match(line)
        if head:
            found.append((int(cast(str, head.group(1))), {}))
            field = None
            continue
        if not found:
            continue
        match = FIELD.match(line)
        if match:
            field = cast(StepField, match.group(1))
            found[-1][1][field] = cast(str, match.group(2))
        elif field in (ASKED, ONLY):
            found[-1][1][field] += "\n" + line
    return found


def reason_after_separator(text: str) -> Optional[str]:
    parts = SEPARATOR.split(text, maxsplit=1)
    return parts[1] if len(parts) == 2 else None


def ran_and_observed(fields: dict[StepField, str]) -> bool:
    ran = squash(fields.get(RAN, ""))
    return bool(ran) and not re.match(r"none\b", ran, re.I) and bool(squash(fields.get(OBSERVED, "")))


def problems(items: list[str], found: list[Step], message: str) -> tuple[list[str], int, int]:
    out = []
    left = 0
    seen = set()
    covered_lines: set[str] = set()
    covered_links: set[str] = set()
    flat = squash(message)
    for n, fields in found:
        asked = fields.get(ASKED, "")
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
        only = fields.get(ONLY)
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


def read(path: str) -> str:
    try:
        return Path(path).read_text(encoding="utf-8")
    except (OSError, ValueError) as err:
        raise Unreadable(f"cannot read {path}: {getattr(err, 'strerror', None) or err}") from err


def main(argv: list[str]) -> int:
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

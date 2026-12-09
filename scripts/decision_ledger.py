#!/usr/bin/env python3
"""Read the gate decision ledger of a state checkout (docs/<w>/.spacedock-state); never writes.

  decision_ledger.py STATE                 one JSON line per gate resolution or withdrawal of every card, active and `_archive/`
  decision_ledger.py STATE --gaps TASK     one line per gap in TASK's Captain rulings; exit 1 when there is one
                                           (`--adr DIR` is the ADR folder; default the `adr-path:` of the workflow page next to STATE, else docs/adr)
  decision_ledger.py --reason FILE --task TASK
                                           check a Captain resolution reason before `gate record`: exit 0 when it carries
                                           exactly one `Override:` line (all fields filled) or `Recommendation: followed`, outside quoted text, and quotes the question open on
                                           TASK (`answering 「<question>」`), 1 when not, 2 on unreadable input

A card is `<slug>.md` or `<slug>/index.md`; its briefing rooms are under `<slug>/`.
"""
import argparse
import json
import re
import sys
from pathlib import Path

OVERRIDE = re.compile(
    r"Override:\s*recommended\s+(?P<rec>.+?);\s*Captain chose\s+(?P<chose>.+?);\s*area:\s*(?P<area>[^;.\n']+)")
KEY = re.compile(r"^(?P<indent> *)(?:- )?(?P<key>[a-z-]+):(?: (?P<value>.*))?$")
FOLLOWED = "Recommendation: followed"
PRECEDENT = re.compile(r"Precedent:[ \t]*(?P<text>[^\n]*)")
PRECEDENT_FORM = re.compile(r"^ADR[ \t]+(?P<n>\d+)[ \t]*(?P<nowords>\(no Words line\))?[ \t]*—[ \t]*「(?P<quote>.+)」")
WORDS = re.compile(r"^\*\*Words:\*\*[ \t]*「(?P<quote>.+?)」", re.M)
RECOMMENDED = re.compile(r"(?:\bRecommended option|建議選項|建議選擇)[ \t]*[:：]?[ \t]*(?P<opt>[A-Za-z0-9])(?![A-Za-z0-9])")
LEADING_CHOICE = re.compile(r"^\s*Q\d+[ \t]+(?P<opt>[A-Za-z0-9])(?![A-Za-z0-9])")
CHOSE = re.compile(r"Captain chose[ \t]+(?P<opt>[A-Za-z0-9])(?![A-Za-z0-9])")
LETTER = re.compile(r"^\s*(?:option[ \t]+)?(?P<opt>[A-Za-z0-9])\s*$", re.I)
QUOTED = re.compile(r"「[^」]*」|`[^`\n]*`|^[ \t]*>.*$", re.M)
COVERAGE = "covers gate records only; a ruling made outside a gate (feedback, notes, chat) is the reader's check"
RULING = re.compile(r"^[ \t]*(?:[-*][ \t]+)?Ruling:[ \t]*(?P<ref>[^|\n]+)\|[ \t]*ADR:[ \t]*(?P<adr>[^|\n]*\S)", re.M)


def quotes_bound_question(question, reason):
    return bool(question and norm("answering 「" + question + "」") in norm(reason))


def unquoted(text):
    return QUOTED.sub("", text)


def declaration(reason):
    """(kind, problem, override match): exactly one declaration outside quoted evidence, its fields filled."""
    text = unquoted(reason)
    over = list(OVERRIDE.finditer(text))
    followed = text.count(FOLLOWED)
    if len(over) + followed > 1:
        return None, "both declarations" if over and followed else "more than one declaration", None
    if not over and not followed:
        return None, "missing declaration", None
    if followed:
        return "followed", None, None
    m = over[0]
    if any(m.group(f).strip().startswith(("<", ".", "…")) or not m.group(f).strip("<>. …") for f in ("rec", "chose", "area")):
        return None, "placeholder in the Override fields", m
    return "override", None, m


def compare(question, reason, conn_quote=None):
    """True when the recorded choice differs from the recommendation, False when equal, None when not comparable."""
    rec = RECOMMENDED.search(question or "")
    found = LEADING_CHOICE.search(reason) or CHOSE.search(unquoted(reason))
    choice = found.group("opt") if found else None
    if choice is None and conn_quote:
        letter = LETTER.match(conn_quote)
        choice = letter.group("opt") if letter else None
    if not rec or not choice:
        return None
    return rec.group("opt").lower() != choice.lower()


def open_question(task):
    """The question of the one open gate attempt on the task card, and the path it was read from."""
    if task.is_dir():
        choices = (task / "index.md", task.parent / f"{task.name}.md")
        task = next((p for p in choices if p.is_file()), choices[0])
    fm, _ = split_task(task.read_text(encoding="utf-8"))
    task_dir = task.parent if task.name == "index.md" else task.parent / task.stem
    rooms, attempt, attempt_indent, in_gates = [], None, -1, False
    for line in fm or []:
        m = KEY.match(line)
        if not m:
            continue
        indent = len(m["indent"]) + (2 if line.lstrip().startswith("- ") else 0)
        key, value = m["key"], m["value"]
        if attempt is not None and (indent < attempt_indent or (key == "id" and indent == attempt_indent)):
            if attempt["room"] and not attempt["closed"]:
                rooms.append(attempt["room"])
            attempt = None
        if indent == 0:
            in_gates = key == "gates"
        elif in_gates:
            if key == "id" and (value or "").startswith("gate-attempt:"):
                attempt, attempt_indent = {"room": None, "closed": False}, indent
            elif attempt is not None:
                if key == "room-ref":
                    attempt["room"] = unquote(value or "")
                elif key in ("resolution", "withdrawal"):
                    attempt["closed"] = True
    if attempt is not None and attempt["room"] and not attempt["closed"]:
        rooms.append(attempt["room"])
    if len(rooms) != 1:
        raise ValueError(f"{task}: expected one open gate attempt with a room-ref, found {len(rooms)}")
    index = task_dir / rooms[0].lstrip("@") / "index.json"
    bound = question(task_dir, rooms[0])
    if not isinstance(bound, str) or not bound.strip():
        raise ValueError(f"{task}: cannot read a question from {index}")
    return bound, index


def check_reason(path, task, conn_quote=None):
    try:
        reason = path.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as exc:
        print(f"reason: cannot read {path}: {exc}", file=sys.stderr)
        return 2
    if not reason.strip():
        print("reason: empty file", file=sys.stderr)
        return 2
    kind, problem, over = declaration(reason)
    if kind:
        try:
            bound, index = open_question(task)
        except (OSError, UnicodeError, ValueError) as exc:
            print(f"reason: {exc}", file=sys.stderr)
            return 2
        if not quotes_bound_question(bound, reason):
            print("reason: does not quote the bound question")
            print(f"next: write answering 「{bound}」 with the bound question copied from {index}; "
                  "if he answered a different question, gate withdraw and prepare again with the question he answered, then ask him.")
            return 1
        differ = compare(bound, reason, conn_quote) if kind == "followed" else None
        if differ:
            print("reason: Recommendation: followed, but the choice recorded differs from the recommendation")
            print("next: write Override: recommended <option>; Captain chose <option>; area: <area>.")
            return 1
        if kind == "override":
            print(f"reason: override (area: {over.group('area').strip()})")
        else:
            print("reason: followed" + ("" if differ is False else " (not compared)"))
        return 0
    print(f"reason: {problem}")
    print("next: write exactly one of Override: recommended <option>; Captain chose <option>; area: <area> "
          "with every field filled, or Recommendation: followed, outside any quoted text.")
    return 1


def unquote(raw):
    raw = raw.strip()
    if raw.startswith("'") and raw.endswith("'") and len(raw) >= 2:
        return raw[1:-1].replace("''", "'")
    if raw.startswith('"') and raw.endswith('"') and len(raw) >= 2:
        return json.loads(raw)
    return raw


def split_task(text):
    if not text.startswith("---\n"):
        return None, text
    end = text.find("\n---\n", 4)
    if end < 0:
        return None, text
    return text[4:end].split("\n"), text[end + 5:]


def scalar(lines, i, indent):
    """Value of the key on line i; YAML folds continuation lines into one space."""
    parts = [KEY.match(lines[i]).group("value") or ""]
    j = i + 1
    while j < len(lines) and lines[j].strip() and len(lines[j]) - len(lines[j].lstrip(" ")) > indent:
        parts.append(lines[j].strip())
        j += 1
    return unquote(" ".join(p for p in parts if p))


def gate_entries(fm):
    stage = gate = attempt = room = None
    entry = None
    entry_indent = conn_indent = -1
    in_gates = False
    for i, line in enumerate(fm):
        m = KEY.match(line)
        if not m:
            continue
        indent = len(m.group("indent")) + (2 if line.lstrip().startswith("- ") else 0)
        key, value = m.group("key"), m.group("value")
        if indent == 0:
            in_gates = key == "gates"
            continue
        if not in_gates:
            continue
        if entry is not None and indent <= entry_indent:
            yield entry
            entry = None
        if key == "stage":
            stage = value
        elif key == "id" and (value or "").startswith("gate:"):
            gate = value
        elif key == "id" and (value or "").startswith("gate-attempt:"):
            attempt, room = value, None
        elif key == "room-ref":
            room = unquote(value or "")
        elif key in ("resolution", "withdrawal") and value is None:
            entry = {"stage": stage, "gate": gate, "attempt": attempt, "kind": key, "room": room}
            entry_indent = indent
        elif entry is not None:
            if key == "conn":
                conn_indent = indent
            elif conn_indent >= 0 and indent > conn_indent and key in ("quote", "source"):
                entry["conn_" + key] = scalar(fm, i, indent)
            elif key in ("by", "at", "decision", "reason"):
                conn_indent = -1
                entry[key] = scalar(fm, i, indent)
    if entry is not None:
        yield entry


def question(task_dir, room):
    if not room:
        return None
    try:
        return json.loads((task_dir / room.lstrip("@") / "index.json").read_text())["question"]
    except (OSError, ValueError, KeyError, TypeError):
        return None


def cards(state):
    for base, archived in ((state, False), (state / "_archive", True)):
        if not base.is_dir():
            continue
        for p in sorted(base.iterdir()):
            if p.is_file() and p.suffix == ".md" and p.name != "README.md":
                yield p.stem, p, archived
            elif p.is_dir() and not p.name.startswith(("_", ".")) and (p / "index.md").is_file():
                yield p.name, p / "index.md", archived


def task_rows(slug, path, archived):
    fm, _ = split_task(path.read_text())
    if fm is None:
        return []
    task_dir = path.parent if path.name == "index.md" else path.parent / slug
    rows = []
    for e in gate_entries(fm):
        reason = e.get("reason") or ""
        over = OVERRIDE.search(reason)
        rows.append({
            "task": slug,
            "archived": archived,
            "stage": e["stage"],
            "gate": e["gate"],
            "attempt": e["attempt"],
            "kind": e["kind"],
            "by": e.get("by"),
            "at": e.get("at"),
            "decision": e.get("decision") if e["kind"] == "resolution" else "withdraw",
            "reason": reason,
            "conn_quote": e.get("conn_quote"),
            "conn_source": e.get("conn_source"),
            "question": question(task_dir, e.get("room")),
            "override": over.groupdict() if over and declaration(reason)[0] == "override" else None,
            "followed": declaration(reason)[0] == "followed",
        })
    return rows


def ledger(state):
    rows = []
    for slug, path, archived in cards(state):
        rows.extend(task_rows(slug, path, archived))
    return rows


def norm(text):
    return "".join(text.split())


def words_line(adr_dir, number):
    """The Words quote of ADR `number`: a string, "" when it has none, None when no such record."""
    for p in sorted(adr_dir.glob(f"{int(number):04d}-*.md")) if adr_dir else []:
        found = WORDS.search(p.read_text(encoding="utf-8"))
        return found.group("quote") if found else ""
    return None


def section(text, heading):
    m = re.search(rf"^## {re.escape(heading)}[^\n]*\n(.*?)(?=^## |\Z)", text, re.M | re.S)
    return m.group(1) if m else ""


def added_adrs(text, adr_dir):
    """ADR numbers this task added or changed: those in its number guards or build report that exist in the ADR folder."""
    found = set()
    for body in (section(text, "Number guards"), section(text, "Stage Report: build")):
        found.update(int(n) for n in re.findall(r"^[ \t]*(?:[-*][ \t]+)?(?:DONE:[ \t]*)?ADR:[ \t]*(\d{1,4})\b", body, re.M))
    return {n for n in found if adr_dir and adr_dir.is_dir() and list(adr_dir.glob(f"{n:04d}-*.md"))}


def summaries(task_dir):
    out = []
    for index in sorted(task_dir.glob("review/*/briefing-*/index.json")):
        try:
            data = json.loads(index.read_text())
        except (OSError, ValueError):
            continue
        if isinstance(data, dict):
            out.append(str(data.get("summary") or ""))
            out.extend(str(a.get("summary") or "") for a in data.get("artifacts") or [] if isinstance(a, dict))
    return out


def gaps(state, slug, adr_dir):
    """(gaps, notes) for one task: notes are resolutions the choice check could not compare."""
    card = next(((p, a) for s, p, a in cards(state) if s == slug), None)
    if card is None:
        raise ValueError(f"no card for {slug} in {state}")
    text = card[0].read_text()
    task_dir = card[0].parent if card[0].name == "index.md" else card[0].parent / slug
    out, notes = [], []
    marks = RULING.findall(text)
    added = added_adrs(text, adr_dir)
    for r in task_rows(slug, card[0], card[1]):
        if r["kind"] != "resolution" or not (r["by"] == "person:captain" or r["conn_quote"]):
            continue
        where = f"{r['stage']} {r['attempt']}"
        reason = r["reason"]
        kind, problem, _ = declaration(reason)
        if not kind:
            out.append(f"{where}: reason has no usable declaration ({problem})")
        elif kind == "followed":
            differ = compare(r["question"], reason, r["conn_quote"])
            if differ:
                out.append(f"{where}: {FOLLOWED}, but the choice recorded differs from the question's recommendation")
            elif differ is None:
                notes.append(f"{where}: not compared")
        refs = {r["gate"], r["attempt"], *re.findall(r"\bQ\d+\b", reason)} - {None}
        marked = any(re.search(re.escape(ref) + r"(?!\w)", m_ref) for ref in refs for m_ref, _ in marks)
        cited = {int(n) for n in re.findall(r"\bADR[ \t]+(\d+)", unquoted(reason))} & added
        if not (marked or cited):
            out.append(f"{where}: ruling has no ADR this task added and no Ruling: mark")
    prose = re.sub(r"`[^`\n]*`", "", text) + "\n" + "\n".join(summaries(task_dir))
    for m in PRECEDENT.finditer(prose):
        form = PRECEDENT_FORM.match(m.group("text").strip())
        if not form:
            out.append(f"Precedent: does not follow `ADR <n> — 「<Words line>」`: {m.group('text').strip()[:80]}")
            continue
        recorded = words_line(adr_dir, form.group("n")) if adr_dir and adr_dir.is_dir() else None
        if recorded is None:
            out.append(f"Precedent: ADR {form.group('n')} is not in {adr_dir}")
            continue
        quote = form.group("quote")
        if form.group("nowords") and recorded:
            out.append(f"Precedent: ADR {form.group('n')} has a Words line but is quoted as having none")
        elif not form.group("nowords") and norm(quote) != norm(recorded):
            out.append(f"Precedent: ADR {form.group('n')} quote is not its Words line")
    return out, notes


def adr_folder(state):
    """The ADR folder of the workflow whose state checkout this is: `adr-path:` of its page, else docs/adr, from the repository root."""
    root = state.resolve().parents[2] if len(state.resolve().parents) > 2 else Path(".")
    page = state.resolve().parent / "README.md"
    found = re.search(r"^adr-path:[ \t]*(\S+)", page.read_text(), re.M) if page.is_file() else None
    return root / (found.group(1) if found else "docs/adr")


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("state", type=Path, nargs="?", help="state checkout holding the task cards")
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--reason", type=Path, help="check a Captain resolution reason before recording")
    mode.add_argument("--gaps", metavar="TASK", help="report the gaps in one task's Captain rulings")
    ap.add_argument("--task", type=Path, help="task card or folder (with --reason)")
    ap.add_argument("--adr", type=Path, help="ADR folder (with --gaps)")
    ap.add_argument("--conn-quote", help="the delegated record's --conn-quote, compared when it is just an option letter (with --reason)")
    args = ap.parse_args(argv)
    if args.reason is not None:
        if args.task is None:
            ap.error("--task is required with --reason")
        return check_reason(args.reason, args.task, args.conn_quote)
    if args.state is None:
        ap.error("state is required unless --reason is used")
    if not args.state.is_dir():
        print(f"not a directory: {args.state}", file=sys.stderr)
        return 2
    if args.gaps is not None:
        adr_dir = args.adr or adr_folder(args.state)
        try:
            found, notes = gaps(args.state, args.gaps, adr_dir)
        except (OSError, UnicodeError, ValueError) as exc:
            print(f"gaps: {exc}", file=sys.stderr)
            return 2
        for line in found:
            print(f"{args.gaps}  {line}")
        for line in notes:
            print(f"{args.gaps}  {line}")
        print(COVERAGE)
        return 1 if found else 0
    for r in ledger(args.state):
        print(json.dumps(r, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())

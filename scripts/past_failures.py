#!/usr/bin/env python3
"""What earlier work on the same files recorded, read before a task's scope is written.

  past_failures.py list <review workflow dir> <path> [<path> ...]
        one line per candidate, none cut: `<ref> | <matched files> | <card title> | <card path> | <text>`.
        Ruling lines come first, the card with the most joined answers first: a council card under `docs/council`
        (`status: done`, `verdict: ruled` or `his`, a `choice:`) that names a given path, with each `Q<n> <letter>`
        it cites that a closed development or review card records as answered (a `quote:` line or
        `his answer <letter> to ... Q<n>`, on a line not saying it was proposed, withdrawn or unanswered), and the
        cards recording it. Then, newest first: each `LEARNING.md` entry on the trunk whose
        merge commit changed a given file or a file under a given folder and whose `Hurt:` is not `nothing`
        (the first 200 characters of `Hurt:`), each anchor of a task (`<slug>/learning.md` or
        `_archive/<slug>/learning.md` committed in the task cards' folder) whose numbers line names such a merge
        commit, with the first 200 characters of its `## Friction` and of its `## Mistakes` unless `nothing`
        (an anchor whose key `LEARNING.md` already holds is left out), and each finding line `F<n> | <source> | <class> |
        <path[:line[-line]]> | <quote> | <disposition>` of a closed or archived review card whose path is one of
        them (the first 200 characters of the quote). stderr: `unread: <n> entries, <m> finding lines`, the
        entries and anchors whose head or merge commit cannot be read and the finding lines in another shape. Exit 0, also
        with no candidate.
  past_failures.py show <ref>
        the whole entry, the finding line, or the citing lines of the council card; exit 2 for an unknown ref
  past_failures.py section <card>
        the card's `## Past failures` section, unchanged; exit 1 when it has none

Paths are repository-relative, one per argument (`Searched:` shell-quotes a path with a space), and the project is the git root of the current directory. Exit 1 on bad usage,
2 when `LEARNING.md` or the review folder cannot be read, 3 (naming the clone command) when a state checkout is
not checked out.
"""
import re
import shlex
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Collection, Iterable, Iterator, NamedTuple, Optional, Pattern, Protocol, Sequence, TypedDict, Union, cast

sys.path.insert(0, str(Path(__file__).resolve().parent))
import deferred  # noqa: E402  (path matching and the cards of a folder, as the deferred lookup reads them)
import learn as _learn  # noqa: E402
import state_root  # noqa: E402

WHO = "past_failures.py"
COUNCIL = "docs/council"
HEADING = "## Past failures"
NONE = "Past failures: none relevant"
QUOTED = re.compile(r"[ \t]*quote:[ \t]*['\"]?Q(\d+) ([A-Z])\b")
UNGIVEN = re.compile(r"propos|withdr|unanswered|not answered|no answer", re.I)
CITED = re.compile(r"\bQ(\d+) ([A-Z])\b")
ANSWERED = re.compile(r"\b(?i:his) answer ([A-Z]) to\b(?:(?!\b(?i:answer)\b)[^.;])*?\bQ(\d+)\b")
FINDING = re.compile(r"^(F\d+) \|")
LOCATION = re.compile(r"([\w./ -]+?)(:\d+(?:-\d+)?)?")
FINDING_REF = re.compile(r"(.+)/([^/]+)/(F\d+)")


LearningEntry = NamedTuple("LearningEntry", [("key", str), ("time", str), ("merge", str), ("text", str)])
Finding = NamedTuple("Finding", [("id", str), ("file", Optional[str]), ("quote", str), ("line", str)])
Row = NamedTuple("Row", [("ref", str), ("files", str), ("title", str), ("path", str), ("text", str)])
Quote = NamedTuple("Quote", [("ref", str), ("text", str), ("guard", Optional[str])])
Anchor = TypedDict("Anchor", {"key": str, "when": str, "merge": str})
DatedRow = tuple[datetime, str, str, str, str, str]
RankedRow = tuple[int, datetime, str, str, str, str, str]


class Learn(Protocol):
    ENTRY: Pattern[str]
    def git(self, where: Union[Path, str], *args: str) -> str: ...
    def task_pages(self, root: Path, kind: str = "task") -> list[Path]: ...
    def stages(self, page: Path) -> list[str]: ...
    def trunk_of(self, folder: Path) -> str: ...
    def front(self, path: Path) -> str: ...
    def field(self, block: str, name: str) -> str: ...
    def stamp(self, text: str) -> Optional[datetime]: ...
    def blocks_of(self, text: str) -> Iterable[str]: ...
    def anchors_at(self, base: Path) -> dict[str, str]: ...
    def numbers_line(self, head: str) -> tuple[Optional[Anchor], list[str]]: ...
    def sections(self, lines: Sequence[str]) -> list[tuple[str, Sequence[str]]]: ...
    def prose_lines(self, text: str) -> list[str]: ...


learn = cast(Learn, _learn)


class Unreadable(Exception):
    pass


def project(start: Union[Path, str] = ".") -> Path:
    return Path(learn.git(start, "rev-parse", "--show-toplevel") or start).resolve()


def cards_dir(root: Path, folder: str) -> Path:
    """Where a workflow folder keeps its cards; the folder itself when it holds no workflow page."""
    return state_root.resolve(root, folder, WHO)[0] if (root / folder / "README.md").is_file() else root / folder


def find_card(root: Path, folder: str, slug: str) -> Optional[Path]:
    if not (root / folder).is_dir():
        return None
    base = cards_dir(root, folder)
    return next((c for c in (base / f"{slug}.md", base / slug / "index.md", base / "_archive" / f"{slug}.md",
                             base / "_archive" / slug / "index.md") if c.is_file()), None)


def slug_of(card: Path) -> str:
    return card.parent.name if card.name == "index.md" else card.stem


def shown(root: Path, card: Path) -> str:
    return card.relative_to(root).as_posix() if card.is_relative_to(root) else str(card)


def closed_cards(root: Path, folder: str) -> Iterator[Path]:
    """The cards of a workflow folder that are archived or stand at its last stage."""
    page = root / folder / "README.md"
    last = (learn.stages(page) or ["closed"])[-1] if page.is_file() else "closed"
    base = cards_dir(root, folder)
    for card in deferred.cards(base):
        if "_archive" in card.relative_to(base).parts or learn.field(learn.front(card), "status") == last:
            yield card


def when(text: str) -> datetime:
    at = learn.stamp(text) if text else None
    if at is None:
        return datetime.min.replace(tzinfo=timezone.utc)
    return at if at.tzinfo else at.replace(tzinfo=timezone.utc)


def entries(root: Path) -> tuple[list[LearningEntry], int]:
    """([(key, time, merge commit, block)], heads that are not an entry) of `LEARNING.md` on the trunk."""
    pages = learn.task_pages(root)
    trunk = learn.trunk_of(pages[0].parent) if pages else "HEAD"
    ref = next((r for r in (f"origin/{trunk}", trunk) if learn.git(root, "rev-parse", "--verify", "--quiet", f"{r}^{{commit}}")), None)
    if ref is None:
        raise Unreadable(f"no trunk commit ({trunk}) to read LEARNING.md from")
    listed = subprocess.run(["git", "-C", str(root), "ls-tree", ref, "--", "LEARNING.md"], capture_output=True, text=True)
    if listed.returncode == 0 and not listed.stdout:
        return [], 0
    got = subprocess.run(["git", "-C", str(root), "show", f"{ref}:LEARNING.md"], capture_output=True, text=True, errors="replace")
    if got.returncode or not listed.stdout.startswith(("100644 blob", "100755 blob")):
        raise Unreadable(f"{ref}:LEARNING.md cannot be read")
    found, unread = [], 0
    for block in learn.blocks_of(got.stdout):
        head = block.split("\n", 1)[0]
        if not head.startswith("## "):
            continue
        entry = learn.ENTRY.match(head.rstrip())
        if entry:
            found.append(LearningEntry(key=entry.group(1), time=entry.group(2), merge=cast(str, entry.groups()[-1]), text=block.strip("\n")))
        else:
            unread += 1
    return found, unread


def changed(root: Path, sha: str) -> Optional[list[str]]:
    """The files a merge commit brought to the trunk; None when the commit cannot be read."""
    if not re.fullmatch(r"[0-9a-f]{7,40}", sha):
        return None
    done = subprocess.run(["git", "-C", str(root), "diff", "--name-only", "-z", f"{sha}^1", sha], capture_output=True, encoding="utf-8", errors="replace")
    return None if done.returncode else [name for name in done.stdout.split("\0") if name]


def entry_rows(root: Path, wanted: Collection[str]) -> tuple[list[DatedRow], int]:
    found, unread = entries(root)
    rows = []
    for key, time, sha, block in found:
        hurt = learn.field(block, "Hurt")
        if not hurt or hurt.rstrip(".").lower() == "nothing":
            continue
        files = changed(root, sha)
        if files is None:
            unread += 1
            continue
        files = [f for f in files if deferred.matches(f, wanted)]
        if files:
            folder, _, slug = key.rpartition("/")
            card = find_card(root, folder, slug)
            rows.append((when(time), key, ",".join(files), learn.field(learn.front(card), "title") if card else "",
                         shown(root, card) if card else "", hurt[:200]))
    return rows, unread


def location(text: str, wanted: Collection[str]) -> Optional[str]:
    """The file of a finding's location, or None. With a space in it, it needs a line number or to be an asked path."""
    where = LOCATION.fullmatch(text)
    if not where:
        return None
    path = deferred.norm(where.group(1))
    line_number: Optional[str] = where.group(2)
    if " " in path and (re.search(r"\.\w+ ", path) or not (line_number or path in wanted)):
        return None
    return path


def finding_lines(card: Path, wanted: Collection[str] = ()) -> Iterator[Finding]:
    """[(id, file or None, quote, the line)] for each finding line of a card; no file when the line is in another shape."""
    for line in card.read_text(errors="replace").splitlines():
        if not FINDING.match(line):
            continue
        parts = [p.strip() for p in line.split(" | ")]
        file = location(parts[3], wanted) if len(parts) == 6 else None
        yield Finding(id=parts[0], file=file, quote=parts[4] if file else "", line=line)


def finding_rows(root: Path, review: str, wanted: Collection[str]) -> tuple[list[DatedRow], int]:
    rows, unread = [], 0
    for card in closed_cards(root, review):
        head = learn.front(card)
        for finding in finding_lines(card, wanted):
            if finding.file is None:
                unread += 1
            elif deferred.matches(finding.file, wanted):
                rows.append((when(learn.field(head, "completed") or learn.field(head, "archived")),
                             f"{review}/{slug_of(card)}/{finding.id}", finding.file, learn.field(head, "title"), shown(root, card), finding.quote[:200]))
    return rows, unread


def names(text: str, path: str) -> bool:
    return re.search(rf"(?<![\w./-]){re.escape(path)}(?![\w-]|\.\w)", text) is not None


def given(line: str) -> list[tuple[str, str]]:
    """The (question number, letter) pairs a line records as answered: a gate's `quote:`, or `his answer <letter> to ... Q<n>`."""
    if UNGIVEN.search(line):
        return []
    quoted = QUOTED.match(line)
    return ([(quoted.group(1), quoted.group(2))] if quoted else []) + [(n, a) for a, n in ANSWERED.findall(line)]


def settled(head: str) -> bool:
    return (learn.field(head, "status") == "done" and learn.field(head, "verdict") in ("ruled", "his")
            and bool(learn.field(head, "choice")))


def recorded(root: Path, reviews: Iterable[str]) -> dict[tuple[str, str], set[str]]:
    """{(question number, letter): the closed development and review cards with a line recording that answer}."""
    out: dict[tuple[str, str], set[str]] = {}
    folders = [p.parent.relative_to(root).as_posix() for p in learn.task_pages(root)] + list(reviews)
    for folder in folders:
        for card in closed_cards(root, folder):
            for line in card.read_text(errors="replace").splitlines():
                for number, letter in given(line):
                    out.setdefault((number, letter), set()).add(slug_of(card))
    return out


def ruling_rows(root: Path, reviews: Iterable[str], wanted: Iterable[str]) -> list[RankedRow]:
    if not (root / COUNCIL / "README.md").is_file():
        return []
    answers, rows = recorded(root, reviews), []
    for card in deferred.cards(cards_dir(root, COUNCIL)):
        head = learn.front(card)
        if not settled(head):
            continue
        text = card.read_text(errors="replace")
        named = [p for p in wanted if names(text, p)]
        joined = [c for c in dict.fromkeys(CITED.findall(text)) if c in answers] if named else []
        if joined:
            cited = "; ".join(f"Q{n} {a} ({', '.join(sorted(answers[(n, a)]))})" for n, a in joined)
            rows.append((len(joined), when(learn.field(head, "decided")), f"{COUNCIL}/{slug_of(card)}", ",".join(named),
                         learn.field(head, "title"), shown(root, card), cited))
    return rows


def anchors(root: Path, held: Collection[str] = ()) -> tuple[list[LearningEntry], int]:
    """([(key, time, merge commit, text)], anchors whose numbers line cannot be read) of the task workflows' committed
    anchors; one whose key is in `held` is left out."""
    found, unread = [], 0
    for page in learn.task_pages(root):
        base = cards_dir(root, page.parent.relative_to(root).as_posix())
        for name in learn.anchors_at(base).values():
            text = learn.git(base, "show", f"HEAD:./{name}")
            entry = learn.numbers_line(text.split("\n", 1)[0].rstrip())[0]
            if not entry:
                unread += 1
            elif entry["key"] not in held:
                found.append(LearningEntry(key=entry["key"], time=entry["when"], merge=entry["merge"], text=text.strip("\n")))
    return found, unread


def anchor_rows(root: Path, wanted: Collection[str], held: Collection[str]) -> tuple[list[DatedRow], int]:
    found, unread = anchors(root, held)
    rows = []
    for key, time, sha, text in found:
        told = {title: " ".join(" ".join(body).split()) for title, body in learn.sections(learn.prose_lines(text))}
        parts = [f"{title}: {told[title][:200]}" for title in ("Friction", "Mistakes")
                 if told.get(title) and told[title].lstrip("- ").rstrip(".").lower() != "nothing"]
        if not parts:
            continue
        files = changed(root, sha)
        if files is None:
            unread += 1
            continue
        files = [f for f in files if deferred.matches(f, wanted)]
        if files:
            folder, _, slug = key.rpartition("/")
            card = find_card(root, folder, slug)
            rows.append((when(time), key, ",".join(files), learn.field(learn.front(card), "title") if card else "",
                         shown(root, card) if card else "", "; ".join(parts)))
    return rows, unread


def candidates(root: Path, reviews: Collection[str], paths: Iterable[str]) -> tuple[list[Row], int, int]:
    """(the lines of `list`, in its order, each a tuple starting with the ref; unread entries; unread finding lines)."""
    wanted = [p for p in map(deferred.norm, paths) if p and not p.startswith("/") and p != ".." and not p.startswith("../")]
    for review in reviews:
        if not (root / review).is_dir():
            raise Unreadable(f"not a folder: {review}")
    rulings = sorted(ruling_rows(root, reviews, wanted), key=lambda r: (-r[0], -r[1].timestamp(), r[2]))
    rows, unread = entry_rows(root, wanted)
    more, missed = anchor_rows(root, wanted, {key for key, *_ in entries(root)[0]})
    rows, unread, bad = rows + more, unread + missed, 0
    for review in reviews:
        more, missed = finding_rows(root, review, wanted)
        rows, bad = rows + more, bad + missed
    rows.sort(key=lambda r: (-r[0].timestamp(), r[1]))
    return [Row(*r[2:]) for r in rulings] + [Row(*r[1:]) for r in rows], unread, bad


def record(root: Path, ref: str) -> Optional[tuple[str, list[str]]]:
    """(what `show` prints, every line a quote may be taken from) for a ref; None when nothing is recorded under it."""
    for key, _, _, block in entries(root)[0]:
        if key == ref:
            folder, _, slug = key.rpartition("/")
            card = find_card(root, folder, slug)
            return block, block.splitlines() + (card.read_text(errors="replace").splitlines() if card else [])
    for key, _, _, block in anchors(root)[0]:
        if key == ref:
            folder, _, slug = key.rpartition("/")
            card = find_card(root, folder, slug)
            return block, block.splitlines() + (card.read_text(errors="replace").splitlines() if card else [])
    if ref.startswith(COUNCIL + "/"):
        card = find_card(root, COUNCIL, ref[len(COUNCIL) + 1:])
        card = card if card and settled(learn.front(card)) else None
        lines = card.read_text(errors="replace").splitlines() if card else []
        return ("\n".join(line for line in lines if CITED.search(line)), lines) if card else None
    finding = FINDING_REF.fullmatch(ref)
    card = find_card(root, finding.group(1), finding.group(2)) if finding else None
    lines = [hit.line for hit in finding_lines(card) if hit.id == finding.group(3)] if finding and card else []
    return ("\n".join(lines), lines) if lines else None


def sections(text: str) -> list[list[str]]:
    """The lines of each `## Past failures` section of a card, heading first, as written; fenced examples are not sections."""
    from scope_check import unfenced
    raw, plain = text.splitlines(keepends=True), unfenced(text).splitlines()
    found = []
    for at, line in enumerate(plain):
        if line.rstrip() == HEADING:
            end = next((n for n in range(at + 1, len(plain)) if re.match(r"#{1,2}[ \t]", plain[n])), len(raw))
            found.append(raw[at:end])
    return found


def reviews_of(root: Path) -> list[str]:
    return sorted({page.parent.relative_to(root).as_posix() for task in learn.task_pages(root)
                   for page in task.parent.parent.glob("*/README.md") if learn.field(learn.front(page), "entity-type") == "review"})


def problems(card_text: str, project_root: Union[Path, str]) -> list[str]:
    """What keeps the card's `## Past failures` section from being valid, one line each; empty when it is valid."""
    found = sections(card_text)
    if len(found) != 1:
        return [f"{HEADING}: is " + ("stated more than once" if found else "missing (workflows/dev/workflow/README.md, `scope`)")]
    lines = [line.rstrip() for line in found[0][1:] if line.strip()]
    out, searched, none, items = [], [], False, list[Quote]()
    if lines and lines[0].startswith("Searched:"):
        try:
            searched = shlex.split(lines.pop(0)[len("Searched:"):])
        except ValueError:
            out.append("Searched: has an unclosed quote")
    if not searched and not out:
        out.append("Searched: is missing (the first line names the paths the lookup was run for)")
    for line in lines:
        item = re.fullmatch(r"- (\S+) \| (.+)", line)
        if line == NONE and not none:
            none = True
        elif item:
            items.append(Quote(ref=item.group(1), text=item.group(2), guard=None))
        elif re.fullmatch(r"[ \t]+Guards:.*", line) and items and items[-1].guard is None:
            items[-1] = Quote(items[-1].ref, items[-1].text, line.split(":", 1)[1].strip())
        else:
            out.append(f"extra line: {line.strip()[:80]}")
    if none == bool(items):
        out.append(f"`{NONE}` stands beside a quote" if none else f"neither a quote nor `{NONE}`")
    if len(items) > 3:
        out.append(f"{len(items)} quotes: three at most")
    root = Path(project_root).resolve()
    listed = {row.ref for row in candidates(root, reviews_of(root), searched)[0]} if items and searched else set()
    for ref, quote, guarded in items:
        if not guarded:
            out.append(f"{ref}: no `Guards:` line with text under its quote")
        if len(quote) < 40:
            out.append(f"{ref}: the quote is shorter than 40 characters")
        if not searched:
            continue
        if ref not in listed:
            out.append(f"{ref}: `list` does not return it for the Searched: paths")
        known = record(root, ref)
        if known and not any(quote in line for line in known[1]):
            out.append(f"{ref}: the quote is not a line, or part of one line, of its record")
    return out


def main(argv: list[str]) -> int:
    args = argv[1:]
    try:
        if args[:1] == ["list"] and len(args) > 2:
            lines, unread, bad = candidates(project(), [deferred.norm(args[1])], args[2:])
            for line in lines:
                print(" | ".join((line.ref, line.files, line.title, line.path, line.text)))
            print(f"unread: {unread} entries, {bad} finding lines", file=sys.stderr)
            return 0
        if args[:1] == ["show"] and len(args) == 2:
            known = record(project(), args[1])
            if not known:
                print(f"{WHO}: unknown ref: {args[1]}", file=sys.stderr)
                return 2
            print(known[0])
            return 0
        if args[:1] == ["section"] and len(args) == 2:
            card = Path(args[1])
            found = sections(card.read_bytes().decode("utf-8", "surrogateescape")) if card.is_file() else []
            sys.stdout.buffer.write(("".join(found[0]) if found else "").encode("utf-8", "surrogateescape"))
            return 0 if found else 1
    except Unreadable as error:
        print(f"{WHO}: {error}", file=sys.stderr)
        return 2
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))

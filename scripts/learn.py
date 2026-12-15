#!/usr/bin/env python3
"""The learning loop's measure: numbers derived from records nobody types, and the checks that a closed task learned.

  learn.py evidence <workflow dir> <slug>   the task's numbers, each with the record it was read from
  learn.py entry <workflow dir> <slug>      a LEARNING.md entry for the task, numbers filled in
  learn.py numbers <LEARNING.md> [--since <key>]
                                            every entry after <key> (a `<workflow dir>/<slug>`), the median of each
                                            number, and how many tasks came back; exit 1 on an entry after <key> that
                                            cannot be read, or on a <key> that is not there. The entries are the book's,
                                            then the numbers lines of the anchors of each task workflow with `anchor` on
  learn.py check [<project root>]           every closed task has its close proof; exit 1 lists the ones that do
                                            not. `--hook` prints the same for a session start and exits 0
  learn.py guard [--after]                  host hooks: before a direct edit or after a Bash call; exit 2 reports
                                            a close whose learning is missing

Numbers and where they come from, reading only commits that touch the task's workflow folder. minutes: from the
first commit `dispatch|advance: <slug> entering build` to the pull request's merge time (`gh`), else to the first
`dispatch: <slug> entering learn` commit. returns: the rejected rounds the records show (a `Verdict: REJECTED` line in a verify stage
report or verify-<N>.md, a `- Verifier REJECTED` line in a `## Verify` section, a REJECTED round of the task's review
card, found by `task:` or by its pull request's number); where they show none, entries into build after the first (a
reused worker's `advance` counts, as a fresh one's `dispatch` does). gate_attempts: gate attempts recorded on the card by the engine. findings,
fixed, declined: the `F<n> |` rows under `## Findings` of the closed review cards whose `task:` is this slug, each
finding once however many rows repeat its id, fixed or declined by the word after `disposition:` in a row, else by
the row's last cell; `unknown` when a card is open or its `findings:` disagrees with its findings; 0 only from a card
with no row, `verdict: PASSED` and `findings: 0`. pr: the card's `pr:`, else the `pr:` of a review card naming the task.
A number that cannot be read is `unknown`, never 0. Questions put to him in chat are in no record and are not counted.
came back: a commit on the trunk that reverts the task's merge commit. Close proof is a readable entry in the
trunk's LEARNING.md. The learn dispatch subject dates the stage for the measure, not the close proof.

Where the project's `.delegated-engineering.yaml` lists `anchor` under a workflow, that workflow's close proof is the
card's anchor instead: `<slug>/learning.md` (or `_archive/<slug>/learning.md`) committed in its state checkout, holding
the five sections of ANCHOR_SECTIONS, each with text, and for a task workflow the numbers line of `entry` as its first
line. A workflow that is not a task workflow (a plan) is judged only while `anchor` is on for it. `check` holds a card
to its anchor when it was completed after the trunk first listed `anchor` for its workflow; an older task keeps the
LEARNING.md proof and an older card of another workflow is not judged.
"""
import json
import fcntl
import hashlib
import io
import os
import re
import subprocess
import sys
import tempfile
from contextlib import redirect_stderr
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import state_root  # noqa: E402

FIELDS = ("minutes", "returns", "gate_attempts", "findings", "fixed", "declined")
ENTRY = re.compile(r"^## (\S+/\S+) (\S+) " + " ".join(rf"{f}=(\S+)" for f in FIELDS) + r" pr=(\S+) merge=(\S+)$")
ENTERING = "^({kinds}): {slug} entering {stage}( |$)"
SETTINGS = ".delegated-engineering.yaml"
ANCHOR_SECTIONS = ("Friction", "What solved what", "Learned", "Mistakes", "Next time")
MIN_N = 5
FETCH_TIMEOUT = 3


def git(where, *args):
    done = subprocess.run(["git", "-C", str(where), *args], capture_output=True, text=True, errors="replace")
    return done.stdout.strip() if done.returncode == 0 else ""


RULINGS_TIMEOUT = 20
BEHIND_TIMEOUT = 60


def main_root(start):
    """The first worktree of the repository holding `start`: a worker's worktree must read the trunk's records."""
    listing = git(start, "worktree", "list", "--porcelain")
    first = re.search(r"^worktree (.+)$", listing, re.M)
    return Path(first.group(1)) if first else Path(start)


def in_trunk(folder):
    """(the folder in the main checkout, its path from the repository root): the same from any checkout."""
    folder = Path(folder).resolve()
    top = git(folder, "rev-parse", "--show-toplevel")
    if not top:
        return folder, folder.name
    rel = folder.relative_to(Path(top).resolve()).as_posix()
    return (main_root(folder).resolve() / rel).resolve(), rel


def trunk_of(folder):
    page = Path(folder) / "README.md"
    return (field(front(page), "trunk") if page.is_file() else "") or "HEAD"


def front(path):
    text = Path(path).read_text(errors="replace")
    return text.split("---", 2)[1] if text.startswith("---") and text.count("---") >= 2 else ""


def field(block, name):
    found = re.search(rf"^{name}:[ \t]*(.*)$", block, re.M)
    return found.group(1).strip().strip("'\"") if found else ""


def stages(page):
    return re.findall(r"^\s+- name: ([a-z0-9-]+)", front(page), re.M)


def cards_folder(folder):
    """Where a workflow keeps its cards, as Spacedock reports it (exit 2 naming the clone command when unreadable); the folder itself outside a repository or with no page."""
    folder = Path(folder).resolve()
    top = git(folder, "rev-parse", "--show-toplevel")
    page = folder / "README.md"
    if not top or not page.is_file():
        return folder
    return state_root.resolve(Path(top), folder.relative_to(Path(top).resolve()).as_posix(), "learn.py")[0]


def find_card(folder, slug):
    cards = cards_folder(folder)
    for base in (cards, cards / "_archive"):
        for card in (base / f"{slug}.md", base / slug / "index.md"):
            if card.is_file():
                return card
    return None


def stamp(text):
    try:
        return datetime.fromisoformat(text.strip().replace("Z", "+00:00"))
    except ValueError:
        return None


def enterings(folder, slug, stage, kinds="dispatch|advance"):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", slug):
        return []
    base = cards_folder(folder)
    want = re.compile(ENTERING.format(kinds=kinds, slug=re.escape(slug), stage=stage))
    out = git(base, "log", "--reverse", "--format=%aI %s", "-E", "--grep",
              ENTERING.format(kinds=kinds, slug=slug, stage=stage), "--", ".")
    rows = [line.split(" ", 1) for line in out.splitlines() if " " in line]
    return [stamp(when) for when, subject in rows if want.match(subject)]  # the subject, not a line of the body


def pr_ref(text):
    """(number, repository) of a card's `pr:`; ('', '') when it names no pull request."""
    text = text.strip().removeprefix("pr-merge:")
    found = re.fullmatch(r"https?://[^/\s]+/([\w.-]+/[\w.-]+)/pull/(\d+)\S*", text) or \
        re.fullmatch(r"(?:([\w.-]+/[\w.-]+))?#?(\d+)", text)
    return (found.group(2), found.group(1) or "") if found else ("", "")


REJ = r"REJECTED(?=\s*$|\s*[,.;:(\u2014\u2013-]|\s+(?:at|on|head)\b)"  # the verdict word, not the word in a sentence
VERDICT_LINE = re.compile(rf"^(?:Verdict:\s*)?{REJ}")
VERIFIER_LINE = re.compile(rf"^[-*] Verifier(?: \([^)]*\))? {REJ}")
VERDICT_ROUND = re.compile(rf"^Verdict:\s*{REJ}.*?\bround (\d+)\b", re.I)  # `Verdict: REJECTED on head <sha>, round 1`
ROUND_LINE = re.compile(rf"^(?:[-*]\s+)?Round (\d+)\b[^.\n]*?[:,]\s*{REJ}")
HEADING = re.compile(r"^(#{1,6}) +(.*?)\s*$")
HEAD_SHA = re.compile(r"(?:\bhead:?\s+|\bat\s+|^Head:\s*)`?([0-9a-f]{7,40})\b", re.I | re.M)


def prose_lines(text):
    """The lines of a report outside fenced blocks and block quotes: what the writer asserts, not what is quoted."""
    out, fence = [], None
    for line in text.splitlines():
        mark = re.match(r"^\s*(`{3,}|~{3,})(.*)$", line)
        if fence:  # closed by a bare fence of the same character, at least as long
            fence = None if mark and not mark.group(2).strip() and mark.group(1)[0] == fence[0] and len(mark.group(1)) >= len(fence) else fence
        elif mark:
            fence = mark.group(1)
        elif not line.lstrip().startswith(">"):
            out.append(line)
    return out


def sections(lines):
    """(title, lines up to the next heading of the same or a higher level) of every heading."""
    found = []
    for i, line in enumerate(lines):
        here = HEADING.match(line)
        if here:
            end = next((j for j in range(i + 1, len(lines))
                        if (n := HEADING.match(lines[j])) and len(n.group(1)) <= len(here.group(1))), len(lines))
            found.append((here.group(2), lines[i + 1:end]))
    return found


def same_round(one, two):
    """Two records of a verify round are one round: the same head unless their numbers differ; with a head missing, the same number."""
    (n1, h1), (n2, h2) = one, two
    if h1 and h2:
        return h1 == h2 and not (n1 and n2 and n1 != n2)
    return bool(n1) and n1 == n2


def verify_rejections(card):
    """Rejected verify rounds, by verdict lines of the card's `Stage Report: verify` and `Verify` sections and of its
    verify-<N>.md files; one per round. Raises OSError when a report cannot be read."""
    rounds, plain = [], 0

    def add(number, text):
        head = HEAD_SHA.search(text)
        record = (number, head.group(1)[:7].lower() if head else "")
        if not any(same_round(record, seen) for seen in rounds):
            rounds.append(record)
    for title, body in sections(prose_lines(card.read_text(errors="replace"))):
        if re.match(r"(?:Stage Report: verify|Verify)\b", title, re.I) and (re.search(rf":\s*{REJ}", title) or any(
                VERDICT_LINE.match(x) or VERIFIER_LINE.match(x) for x in body)):
            number = re.search(r"\b(?:round|cycle) (\d+)", title, re.I)
            plain += not number
            add(int(number.group(1)) if number else 1 if plain == 1 else None, "\n".join([title, *body]))
    base = card.parent if card.name == "index.md" else card.parent / card.stem
    for report in sorted(base.glob("verify-*.md")):
        number = re.fullmatch(r"verify-(\d+)\.md", report.name)
        if not number:
            continue
        lines = prose_lines(report.read_text(errors="replace"))
        if any(VERDICT_LINE.match(x) or re.match(rf"^#{{1,3}} .*:\s*{REJ}", x) for x in lines):
            add(int(number.group(1)), "\n".join(lines))
    return len(rounds)


def review_rejections(card):
    """Rejected rounds of one review card, one per round: a round heading or a `Round <n>` line ending in the verdict, or a
    verdict line under a round heading. Verdicts in findings, quotes, fences or prose about a verifier are not rounds."""
    lines, keys = prose_lines(card.read_text(errors="replace")), set()
    for line in lines:
        found = ROUND_LINE.match(line) or VERDICT_ROUND.match(line)
        if found:
            keys.add(("n", int(found.group(1))))
    for title, body in sections(lines):
        number = re.search(r"\b(?:round|cycle) (\d+)", title, re.I)
        key = ("n", int(number.group(1))) if number else ("t", title.lower()) if re.match(r"(?:Closing read|Stage Report: review)", title, re.I) else None
        if key == ("t", "stage report: review"):
            key = ("n", 1)  # the first unnumbered review report is round 1
        if key and (re.search(rf":\s*{REJ}", title) or any(VERDICT_LINE.match(x) for x in body)):
            keys.add(key)
    return len(keys)


def review_cards(folder):
    """(the last stage of its page, card) of every card of the project's review workflows."""
    for page in sorted(folder.parent.glob("*/README.md")):
        if field(front(page), "entity-type") == "review":
            last = (stages(page) or ["closed"])[-1]
            for card in cards_folder(page.parent).rglob("*.md"):
                if card.name != "README.md":
                    yield last, card


def findings_of(text):
    """{finding id: `fixed`, `declined` or ``} of a review card: the `F<n> |` rows under `## Findings` (of the whole card
    when it has no such heading), a finding once however many rows repeat its id."""
    under = re.search(r"^## Findings[^\n]*\n(.*?)(?=^## |\Z)", text, re.M | re.S)
    found = {}
    for number, row in re.findall(r"^(F\d+) \|(.*)$", under.group(1) if under else text, re.M):
        named = re.findall(r"\bdisposition:\s*([A-Za-z]+)", row)
        word = (named[-1] if named else row.rsplit("|", 1)[-1].strip()).lower()
        found[number] = "fixed" if word.startswith("fix") else "declined" if word.startswith("declin") else found.get(number, "")
    return found


def reviewed_pr(folder, slug):
    """The `pr:` of a review card naming this task, a passed one first; '' when none names one or a card cannot be read."""
    named = []
    try:
        for _, card in review_cards(folder):
            head = front(card)
            if field(head, "task") == slug and pr_ref(field(head, "pr"))[0]:
                named.append((field(head, "verdict") == "PASSED", card.as_posix(), field(head, "pr")))
    except OSError:
        return ""
    return max(named)[2] if named else ""


def evidence(folder, slug):
    folder = in_trunk(folder)[0]
    card = find_card(folder, slug)
    if card is None:
        raise SystemExit(f"no card for {slug} under {folder}")
    body = card.read_text(errors="replace")
    out, src = {}, {}
    builds, learns = enterings(folder, slug, "build"), enterings(folder, slug, "learn", "dispatch")
    number, repository = pr_ref(field(front(card), "pr") or reviewed_pr(folder, slug))
    named_repo = lambda text: re.sub(r"\s*\(.*\)\s*$", "", text).strip()
    origin = re.search(r"github\.com[:/]([\w.-]+/[\w.-]+?)(?:\.git)?/?$", git(folder, "remote", "get-url", "origin"))
    linked_repo = repository or (origin.group(1) if origin else "")  # only to link review cards, never for the pull request lookup
    verify, review, unreadable = 0, 0, False
    try:
        verify = verify_rejections(card)
        for page in sorted(folder.parent.glob("*/README.md")):
            if field(front(page), "entity-type") != "review":
                continue
            for found in cards_folder(page.parent).rglob("*.md"):
                if found.name == "README.md":
                    continue
                head = front(found)
                task, other = field(head, "task"), named_repo(field(head, "repository"))
                card_number = pr_ref(field(head, "pr"))[0]
                if task:
                    mine = task == slug
                else:  # no task: its pull request (fields, or the filename for a legacy card with none) in the same repository
                    mine = bool(number) and (card_number == number if card_number else
                                             bool(re.fullmatch(rf"(?:public-)?pr-{number}", found.stem)))
                    mine = mine and (not other or not linked_repo or other == linked_repo)
                if mine:
                    review += review_rejections(found)
    except OSError:
        unreadable = True
    if unreadable:
        out["returns"], src["returns"] = "unknown", "a verify report or review card could not be read"
    elif verify + review:
        out["returns"] = str(verify + review)
        src["returns"] = f"{verify} rejected verify round(s) on the card, {review} rejected review round(s) on its review card(s)"
    else:
        out["returns"] = str(len(builds) - 1) if builds else "unknown"
        src["returns"] = f"{len(builds)} commit(s) entering build" if builds else "no commit entering build"
    pr = f"{repository}#{number}" if repository else number
    merged, sha = None, "unknown"
    if number:
        try:
            done = subprocess.run(["gh", "pr", "view", number, "--json", "mergedAt,mergeCommit",
                                   *(["--repo", repository] if repository else [])],
                                  cwd=folder, capture_output=True, text=True)  # the code repository: a state clone's origin is the records repository
            data = json.loads(done.stdout) if done.returncode == 0 else {}
        except (OSError, ValueError):
            data = {}
        merged = stamp(data.get("mergedAt") or "")
        sha = (data.get("mergeCommit") or {}).get("oid") or "unknown"
    end, how = (merged, f"pull request {pr} merged") if merged else ((learns[0], "first commit entering learn") if learns else (None, ""))
    if builds and end:
        out["minutes"] = str(round((end - builds[0]).total_seconds() / 60))
        src["minutes"] = f"first commit entering build to {how}"
    else:
        out["minutes"], src["minutes"] = "unknown", "no commit entering build, or no merge and no commit entering learn"
    out["gate_attempts"] = str(len(re.findall(r"^\s*- id: gate-attempt:", body, re.M)))
    src["gate_attempts"] = "gate attempts on the card"
    lines, named, doubt = [], False, ""
    for last, review in [*review_cards(folder)]:
        try:
            if field(front(review), "task") != slug:
                continue
            named, head = True, front(review)
            mine = list(findings_of(review.read_text(errors="replace")).values())
        except OSError:
            named, doubt = True, doubt or f"review {review.stem} could not be read"
            continue
        declared = field(head, "findings")
        if field(head, "status") != last and "_archive" not in review.parts:
            doubt = doubt or f"review {review.stem} is not {last}"
        elif declared and declared != str(len(mine)):
            doubt = doubt or f"review {review.stem} declares findings: {declared} but lists {len(mine)}"
        elif not mine and not (field(head, "verdict") == "PASSED" and declared == "0"):
            doubt = doubt or f"review {review.stem} lists no finding and does not declare `verdict: PASSED`, `findings: 0`"
        lines += mine
    if named and not doubt:
        out.update(findings=str(len(lines)), fixed=str(lines.count("fixed")), declined=str(lines.count("declined")))
        src["findings"] = f"{len(lines)} finding(s) on this task's review card(s)"
    else:
        out.update(findings="unknown", fixed="unknown", declined="unknown")
        src["findings"] = doubt or "no review card names this task"
    return out, src, pr or "none", sha


def key_of(folder, slug):
    return f"{in_trunk(folder)[1]}/{slug}"


def entry(folder, slug):
    out, src, pr, sha = evidence(folder, slug)
    head = f"## {key_of(folder, slug)} {datetime.now().astimezone().isoformat(timespec='minutes')} " + \
        " ".join(f"{f}={out[f]}" for f in FIELDS) + f" pr={pr} merge={sha}"
    sources = "; ".join(f"{k}: {v}" for k, v in src.items())
    return f"{head}\n\nSources: {sources}.\nHurt:\nSkipped:\n"


def blocks_of(text):
    body = re.sub(r"```.*?```", "", text.split("\n# Entries", 1)[1] if "\n# Entries" in text else "", flags=re.S)
    return re.split(r"(?m)^(?=## )", body)


def read_entries(text):
    """(entries, problems), each problem a (position, text). Every `## ` line after `# Entries` must be a whole entry
    with both prose lines filled."""
    entries, problems, seen = [], [], set()
    for at, block in enumerate(blocks_of(text)):
        head = block.split("\n", 1)[0]
        if not head.startswith("## "):
            continue
        found, wrong = numbers_line(head)
        if not found:
            problems.append((at, f"cannot read entry: {head[:90]}"))
            continue
        key = found["key"]
        if key in seen:
            problems.append((at, f"entered twice: {key}"))
            continue
        seen.add(key)
        for label in ("Hurt:", "Skipped:"):
            if not re.search(rf"^{label}[ \t]*\S", block, re.M):
                problems.append((at, f"{key}: `{label}` is empty; write what happened, or `nothing`"))
        problems += [(at, text) for text in wrong]
        entries.append({**found, "at": at})
    return entries, problems


def numbers_line(head):
    """(the entry a numbers line states, what is wrong with its values); (None, []) when it is not one."""
    found = ENTRY.match(head)
    if not found:
        return None, []
    key, values = found.group(1), dict(zip(FIELDS, found.groups()[2:2 + len(FIELDS)]))
    wrong = [f"{key}: {name}={value} is neither a count nor `unknown`" for name, value in values.items()
             if value != "unknown" and not re.fullmatch(r"\d+", value)]
    return {"key": key, "when": found.group(2), **values, "pr": found.group(9), "merge": found.group(10)}, wrong


def anchor_on(root, folder):
    """Whether the project's settings file lists `anchor` under this workflow; a missing or unreadable file lists nothing."""
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "bin"))
    import de_pages  # the one reader of the settings file; a copy of scripts/ alone has no bin/

    try:
        listed = de_pages.read_settings(Path(root) / SETTINGS, require_state=False)["extensions"]
    except (OSError, ValueError):
        return False
    return "anchor" in names_listed(listed.get(Path(folder).name, ""))


def names_listed(value):
    """The extension names a settings value lists; a trailing `# comment` lists nothing."""
    return re.findall(r"[\w-]+", re.sub(r"(^|\s)#.*", "", value))


def proof_pages(root):
    """[(page, whether its close proof is the anchor)]: every task workflow, and any other workflow with `anchor` on."""
    found = []
    for kind, pages in workflow_pages(root).items():
        for page in pages:
            on = anchor_on(root, page.parent)
            if kind == "task" or on:
                found.append((page, on))
    return sorted(found)


def anchors_at(base):
    """{slug: the path of its committed anchor} in a workflow's cards folder; an archived card's anchor moves with it."""
    names = git(base, "ls-tree", "-r", "--name-only", "HEAD", "--", ".").splitlines()
    found = {}
    for shape in (r"_archive/([^/]+)/learning\.md", r"([^/]+)/learning\.md"):
        found.update({here.group(1): name for name in names if (here := re.fullmatch(shape, name))})
    return found


def anchor_missing(key, base, slug, numbered):
    """Why this card has no anchor that proves its close; '' when it has one."""
    name = anchors_at(base).get(slug)
    if not name:
        return f"{key}: no anchor; write {slug}/learning.md beside its card and commit it"
    text = git(base, "show", f"HEAD:./{name}")
    lines = prose_lines(text)
    if numbered:
        first = text.splitlines()
        found, wrong = numbers_line(first[0] if first else "")
        if not found or found["key"] != key or wrong:
            return f"{key}: {name} does not start with the numbers line `learn.py entry` prints for it"
    filled = {title for title, body in sections(lines) if any(line.strip() for line in body)}
    lacking = [title for title in ANCHOR_SECTIONS if title not in filled]
    return f"{key}: {name} lacks " + ", ".join(f"`## {title}`" for title in lacking) + \
        "; write what happened under each, or `nothing`" if lacking else ""


def lists_anchor(text, name):
    """Whether this settings text lists `anchor` under `extensions:` for the workflow `name`."""
    section = None
    for line in text.splitlines():
        item = re.fullmatch(r"( *)([\w-]+):(?: +(.*?))? *", line)
        if not item:
            continue
        indent, key, value = item.groups()
        if not indent:
            section = key
        elif section == "extensions" and key == name:
            return "anchor" in names_listed(value or "")
    return False


def anchored_since(root, folder):
    """When the trunk first listed `anchor` for this workflow in the settings file (a merge counts at its own time);
    None when no trunk commit does."""
    trunk, name = trunk_of(folder), Path(folder).name
    for ref in ([f"origin/{trunk}"] if trunk != "HEAD" else []) + [trunk]:
        rows = git(root, "log", ref, "--first-parent", "--reverse", "--format=%H %cI", "--", SETTINGS)
        for row in rows.splitlines():
            sha, _, when = row.partition(" ")
            if lists_anchor(git(root, "show", f"{sha}:{SETTINGS}"), name):
                return stamp(when)
    return None


def judged_by(done, since, task):
    """`anchor`, `old` or `either`: which proof holds a card closed at `done` (the `completed:` text) to account;
    a date alone on the cutover's own day (UTC) is `either` for a task and `old` for any other card."""
    when = stamp(done)
    if since is None:
        return "either" if task else "old"
    if when is None:
        return "old"
    cutover = since.astimezone(timezone.utc)
    if re.fullmatch(r"\d{4}-\d\d-\d\d", done.strip()):
        if when.date() == cutover.date():
            return "either" if task else "old"
        return "anchor" if when.date() > cutover.date() else "old"
    when = when if when.tzinfo else when.replace(tzinfo=timezone.utc)
    return "anchor" if when > cutover else "old"


def completed_of(base, slug):
    """The `completed:` text of a card in a workflow's cards folder, live or archived; '' when it has none."""
    for name in (f"{slug}.md", f"{slug}/index.md", f"_archive/{slug}.md", f"_archive/{slug}/index.md"):
        if (card := base / name).is_file():
            return field(front(card), "completed")
    return ""


def anchor_entries(root, seen, at):
    """(entries, problems) of the numbers lines of the anchors of each task workflow with `anchor` on, oldest first,
    placed from position `at`; an anchor whose key the book already holds is left out."""
    found, problems = [], []
    for page, on in proof_pages(root):
        if not on or field(front(page), "entity-type") != "task":
            continue
        try:
            base = cards_folder(page.parent)
        except SystemExit:
            problems.append(f"{page.parent.relative_to(root).as_posix()}: its cards cannot be read, so its anchors were not read")
            continue
        for slug, name in anchors_at(base).items():
            lines = git(base, "show", f"HEAD:./{name}").splitlines()
            entry, wrong = numbers_line(lines[0] if lines else "")
            if not entry:
                problems.append(f"cannot read the numbers line of {page.parent.relative_to(root).as_posix()}/{name}")
            elif entry["key"] not in seen:
                found.append(entry)
                problems += wrong
    found.sort(key=lambda e: ((when := stamp(e["when"])) is None, when.timestamp() if when else 0, e["key"]))
    return [{**e, "at": at + i} for i, e in enumerate(found)], [(at + len(found), text) for text in problems]


def came_back(root, entry):
    sha = entry["merge"]
    return bool(re.fullmatch(r"[0-9a-f]{7,40}", sha)) and bool(git(
        root, "log", trunk_of(root / entry["key"].rsplit("/", 1)[0]), "--format=%h", "--grep", f"This reverts commit {sha}"))


def numbers(path, since=None):
    import statistics

    text = Path(path).read_text(errors="replace")
    entries, problems = read_entries(text)
    root = main_root(Path(path).resolve().parent)
    blocks = blocks_of(text)
    more, unread = anchor_entries(root, {e["key"] for e in entries}, len(blocks))
    entries, problems = entries + more, problems + unread
    if since:
        start = next((at for at, block in enumerate(blocks) if block.startswith(f"## {since} ")), None)
        if start is None:
            start = next((e["at"] for e in more if e["key"] == since), None)
        if start is None:
            return f"PROBLEM --since {since}: no entry has that key; nothing is read", 1
        entries = [e for e in entries if e["at"] > start]
        problems = [p for p in problems if p[0] > start]
    problems = [p[1] for p in problems]
    lines = [f"entries read: {len(entries)}" + (f" (after {since})" if since else "")]
    for e in entries:
        lines.append("  " + e["key"] + " " + " ".join(f"{f}={e[f]}" for f in FIELDS))
    for name in FIELDS:
        vals = [int(e[name]) for e in entries if e[name].isdigit()]
        note = "" if len(vals) >= MIN_N else f"; inconclusive, fewer than {MIN_N} values"
        lines.append(f"{name}: median {statistics.median(vals):g} over {len(vals)}{note}" if vals else f"{name}: no value")
    back = [e["key"] for e in entries if came_back(root, e)]
    known = sum(1 for e in entries if e["merge"] != "unknown")
    lines.append(f"came back: {len(back)} of {known} with a known merge commit" + (": " + ", ".join(back) if back else ""))
    return "\n".join(lines + [f"PROBLEM {p}" for p in problems]), 1 if problems else 0


@lru_cache(maxsize=None)
def workflow_pages(root):
    """{entity-type: [page]} of the project's workflow pages, listed with one `git ls-files` per process."""
    paths = git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard",
                "--", ":(glob)**/README.md").split("\0")
    found = {}
    for name in sorted(set(paths) - {""}):
        if not re.fullmatch(r"workflows/[^/]+/workflow/README\.md", name) and (page := root / name).is_file():
            found.setdefault(field(front(page), "entity-type"), []).append(page)
    return found


def task_pages(root, kind="task"):
    return workflow_pages(root).get(kind, [])


def waiting_changes(root):
    """Slugs of changes at `proposed` in the learning workflow that no council card names in `asked_by`."""
    slugs = []
    for page in task_pages(root, "change"):
        base = cards_folder(page.parent)
        for card in [*base.glob("*.md"), *base.glob("*/index.md")]:
            if card.name != "README.md" and re.sub(r"\s+#.*$", "", field(front(card), "status")).strip().strip("'\"") == "proposed":
                slugs.append(card.stem if card.name != "index.md" else card.parent.name)
    if not slugs:
        return []
    named = set()
    for page in task_pages(root, "council"):
        base = cards_folder(page.parent)
        for card in [*base.glob("*.md"), *base.glob("*/index.md"), *base.glob("_archive/*.md"), *base.glob("_archive/*/index.md")]:
            if card.name != "README.md":
                named.add(re.sub(r"\s+#.*$", "", field(front(card), "asked_by")).strip().strip("'\""))
    return [slug for slug in sorted(slugs) if f"learn/{slug}" not in named]


def warm(root):
    """Ask Spacedock for the task, learning and council card folders at once, so the lookups overlap; each answer is kept by `state_root.resolve`."""
    from concurrent.futures import ThreadPoolExecutor

    def look(page):
        try:
            cards_folder(page.parent)
        except SystemExit:
            pass
    pages = [p for kind in ("task", "change", "council") for p in task_pages(root, kind)]
    with ThreadPoolExecutor(max_workers=max(1, len(pages))) as pool:
        list(pool.map(look, pages))


def task_project(start, pages_of=task_pages):
    root = main_root(Path(start).resolve())
    for candidate in (root, *(p for p in root.parents if (p / ".git").exists())):
        pages = pages_of(candidate)
        if pages:
            return candidate, pages
    return root, []


def fetch_trunk(root, source):
    import signal
    import uuid

    ref = f"refs/worktree/de-learn/{uuid.uuid4().hex}"
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_ASKPASS": "", "SSH_ASKPASS": "",
           "SSH_ASKPASS_REQUIRE": "never"}
    args = ["git", "-C", str(root), "fetch", "--quiet", "--no-tags", "--no-write-fetch-head",
            "--refmap=", "--no-auto-maintenance", "--no-prune", "--no-recurse-submodules", "origin",
            f"{source}:{ref}"]
    try:
        with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                              text=True, errors="replace", env=env, start_new_session=True) as fetch:
            try:
                _, error = fetch.communicate(timeout=FETCH_TIMEOUT)
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(fetch.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                fetch.wait()
                return None, f"timed out after {FETCH_TIMEOUT}s"
            if fetch.returncode:
                return None, error.strip()
        return git(root, "rev-parse", "--verify", f"{ref}^{{commit}}"), ""
    finally:
        git(root, "update-ref", "-d", ref)


def trunk_proof(root, folder):
    trunk = trunk_of(folder)
    remotes = git(root, "remote").splitlines()
    if "origin" in remotes:
        ref = f"origin/{trunk}"
        source = "HEAD" if trunk == "HEAD" else f"refs/heads/{trunk}"
        sha, error = fetch_trunk(root, source)
        if sha is None:
            return None, f"fetch failed; trunk proof unavailable ({error})"
    elif not remotes:
        ref = trunk
        tree = "HEAD" if trunk == "HEAD" else f"refs/heads/{trunk}"
        print(f"no remote; using local {trunk}", file=sys.stderr)
        sha = git(root, "rev-parse", "--verify", f"{tree}^{{commit}}")
    else:
        return None, "no origin remote; trunk proof unavailable"
    if not sha:
        return None, f"{ref}: trunk proof unavailable"
    shown = subprocess.run(["git", "-C", str(root), "show", f"{sha}:LEARNING.md"],
                           capture_output=True, text=True, errors="replace")
    if shown.returncode:
        listed = subprocess.run(["git", "-C", str(root), "ls-tree", sha, "--", "LEARNING.md"],
                                capture_output=True, text=True)
        if listed.returncode == 0 and not listed.stdout:
            return set(), ref
        return None, f"{ref}:LEARNING.md unavailable"
    entries, problems = read_entries(shown.stdout)
    invalid = {p[1].split(":", 1)[0] for p in problems}
    return {e["key"] for e in entries if e["key"] not in invalid}, ref


def missing(root, folder, slug, proof):
    entries, ref = proof
    key = f"{folder.relative_to(root).as_posix()}/{slug}"
    return "" if key in entries else f"{key}: no readable entry in {ref}:LEARNING.md"


def check(root):
    root, pages = task_project(root, proof_pages)
    found, proofs = [], {}
    note = Path(git(root, "rev-parse", "--path-format=absolute", "--git-common-dir") or root) / "de-learn-errors.log"
    lines = note.read_text(errors="replace").splitlines() if note.is_file() else []
    if lines:
        found.append(f"the closing guard failed {len(lines)} time(s) and let the call through; last: {lines[-1][:160]} ({note})")
    for page, anchored in pages:
        names = stages(page)
        last = names[-1] if names else "done"
        folder = page.parent
        try:
            base = cards_folder(folder)
        except SystemExit:
            found.append(f"{folder.relative_to(root).as_posix()}: its cards cannot be read, so no closed task there was checked (the reason is on stderr)")
            continue
        cards = [c for c in [*base.glob("*.md"), *base.glob("*/index.md"), *base.glob("_archive/*.md"),
                 *base.glob("_archive/*/index.md")] if c.name != "README.md"]
        task = field(front(page), "entity-type") == "task"
        since = anchored_since(root, folder) if anchored else None
        trunk = trunk_of(folder)
        for card in cards:
            slug = card.stem if card.name != "index.md" else card.parent.name
            if "_archive" not in card.parts and field(front(card), "status") != last:
                continue
            by = judged_by(field(front(card), "completed"), since, task) if anchored else "old"
            why = ""
            if by in ("anchor", "either"):
                why = anchor_missing(f"{folder.relative_to(root).as_posix()}/{slug}", base, slug, task)
            if task and by != "anchor" and (by == "old" or why):
                if trunk not in proofs:
                    proofs[trunk] = trunk_proof(root, folder)
                proof = proofs[trunk]
                if proof[0] is None:
                    if proof[1] not in found:
                        found.append(proof[1])
                    continue
                gap = missing(root, folder, slug, proof)
                why = gap if by == "old" else why if gap else ""
            if why:
                found.append(why)
    return found


def state_of(folder):
    """The folder holding a workflow's cards (its state checkout), or None when it cannot be read."""
    try:
        return cards_folder(folder)
    except SystemExit:
        return None


def closing(call, root):
    """[(workflow folder, slug, whether its proof is the anchor)] for each card this tool call would close."""
    tool, data = call.get("tool_name", "Bash"), call.get("tool_input") or {}
    pages = proof_pages(root)
    hits = []
    if tool in ("Edit", "Write", "MultiEdit"):
        path = Path(data.get("file_path") or "")
        text = " ".join(str(v) for v in [data.get("new_string"), data.get("content"),
                                         *[e.get("new_string") for e in data.get("edits") or []]] if v)
        for page, anchored in pages:
            last = (stages(page) or ["done"])[-1]
            slug = None
            for place in (page.parent, state_of(page.parent)):
                inside = [p for p in path.parents if place and p.resolve() == place.resolve()]
                slug = slug or (card_slug(path.relative_to(inside[0]).as_posix()) if inside else None)
            if slug and re.search(rf"^status:[ \t]*{last}[ \t]*$", text, re.M):
                hits.append((page.parent, slug, anchored))
        return hits
    return hits


def guard(call):
    data = call.get("tool_input") or {}
    quick = str(data.get("new_string") or "") + str(data.get("content") or "") + \
        "".join(str(e.get("new_string") or "") for e in data.get("edits") or [])
    if call.get("tool_name", "Bash") not in ("Edit", "Write", "MultiEdit") or "status:" not in quick:
        return 0, ""
    root = main_root(call.get("cwd") or ".")
    why, skill = [], "learn"
    for folder, slug, anchored in closing(call, root):
        try:
            base = cards_folder(folder)
        except SystemExit:
            return 2, f"{folder}: its cards cannot be read"
        if anchored:
            task = field(front(folder / "README.md"), "entity-type") == "task"
            if reason := anchor_missing(f"{folder.relative_to(root).as_posix()}/{slug}", base, slug, task):
                why, skill = why + [reason], "anchor"
            continue
        proof = trunk_proof(root, folder)
        if proof[0] is None:
            return 0, proof[1]
        if reason := missing(root, folder, slug, proof):
            why.append(reason)
    return (2, "; ".join(why) + f". Run delegated-engineering:{skill}; do not close the card another way.") if why else (0, "")


def read_json(path):
    value = json.loads(path.read_text())
    if not isinstance(value, dict):
        raise ValueError("expected an object")
    return value


def write_json(path, value):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as handle:
        temp = Path(handle.name)
        try:
            json.dump(value, handle)
            handle.close()
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def file_stamp(path):
    stat = path.stat()
    return [stat.st_dev, stat.st_ino, stat.st_mtime_ns, stat.st_ctime_ns]


def checkout_stamp(base):
    anchor = base / ".git"
    stamp = file_stamp(anchor)
    return stamp[:2] if anchor.is_dir() else stamp


def state_checkout(root, page, cached):
    stamp = file_stamp(page)
    if isinstance(cached, list) and len(cached) == 4 and cached[0] == stamp and isinstance(cached[1], str):
        base = Path(cached[1])
        try:
            if base.is_absolute() and base.is_dir() and (cached[2] is None or checkout_stamp(base) == cached[2]):
                return base, cached
        except OSError:
            pass
    base, backend = state_root.resolve(root, page.parent.relative_to(root).as_posix(), "learn.py")
    anchor = checkout_stamp(base) if backend == "split-root" else None
    return base, [stamp, str(base), anchor, (stages(page) or ["done"])[-1]]


def card_slug(name):
    parts = name.split("/")
    if parts[0] == "_archive":
        parts = parts[1:]
    if len(parts) == 1 and parts[0].endswith(".md") and parts[0] not in ("README.md", "index.md"):
        return parts[0][:-3]
    if len(parts) == 2 and parts[1] == "index.md" and not parts[0].startswith("_"):
        return parts[0]
    return None


def terminal_at(base, rev, slug, last):
    for name in (f"{slug}.md", f"{slug}/index.md", f"_archive/{slug}.md", f"_archive/{slug}/index.md"):
        text = git(base, "show", f"{rev}:./{name}")
        if text and (name.startswith("_archive/") or (text.startswith("---") and
                      field(text.split("---", 2)[1], "status") == last)):
            return True
    return False


def saved_state(marker):
    saved = read_json(marker)
    head, pending, last = saved.get("head"), saved.get("pending"), saved.get("last", "")
    if not (isinstance(head, str) and re.fullmatch(r"[0-9a-f]{40}(?:[0-9a-f]{24})?", head)
            and isinstance(last, str) and isinstance(pending, list)
            and all(isinstance(slug, str) and slug for slug in pending)):
        raise ValueError("invalid state marker")
    return saved


def scan_state(base, marker, last, known_pending=()):
    head = git(base, "rev-parse", "--verify", "HEAD")
    if not head:
        raise ValueError("cannot read state HEAD")
    try:
        saved = saved_state(marker)
    except FileNotFoundError:
        saved = {"head": head, "pending": [slug for slug in known_pending if terminal_at(base, head, slug, last)],
                 "last": last}
        write_json(marker, saved)
        return saved
    except ValueError:
        saved = {}
    old = saved.get("head")
    same_stage = saved.get("last", last) == last
    if old == head and same_stage:
        return saved
    pending = set(saved.get("pending", []))
    changed = None
    if old and same_stage:
        changed = subprocess.run(["git", "-C", str(base), "diff", "--no-renames",
                                  "--relative", "--name-only", "-z", old, head, "--", "."],
                                 capture_output=True, text=True)
    compare = changed is not None and changed.returncode == 0
    if not compare:
        changed = subprocess.run(["git", "-C", str(base), "ls-tree", "-r", "--name-only", "-z",
                                  head, "--", "."], capture_output=True, text=True)
        if changed.returncode:
            raise ValueError("cannot read committed cards")
    pending.update(slug for name in changed.stdout.split("\0") if (slug := card_slug(name))
                   and (not compare or not terminal_at(base, old, slug, last)))
    saved = {"head": head, "pending": sorted(slug for slug in pending if terminal_at(base, head, slug, last)),
             "last": last}
    write_json(marker, saved)
    return saved


def cached_pending(row):
    pending = row.get("pending", []) if isinstance(row, dict) else []
    return [slug for slug in pending if isinstance(slug, str) and slug] if isinstance(pending, list) else []


def unreadable(key, token, previous, reason):
    row = previous if isinstance(previous, dict) else {"location": previous}
    marker, pending = row.get("marker"), cached_pending(row)
    location = row.get("location")
    if not marker and isinstance(location, list) and len(location) == 4:
        checkout = git(location[1], "rev-parse", "--absolute-git-dir")
        if checkout:
            marker = str(Path(checkout) / f"de-learn-after-{token}.json")
    if isinstance(marker, str):
        try:
            pending = saved_state(Path(marker))["pending"]
        except (OSError, ValueError):
            pass
    row = {"unavailable": reason, "marker": marker, "pending": pending}
    if pending:
        cards = ", ".join(f"{key}/{slug}" for slug in pending)
        return row, f"Pending closes for {cards}: its cards cannot be read ({reason})"
    return row, reason if row != previous else ""


def gap_after(root, folder, key, base, slug, task, anchored, since, proof):
    """Why a closed card still lacks its proof; '' when it has one. An anchored workflow holds a card closed before
    its cutover to the old proof only."""
    if not anchored:
        return missing(root, folder, slug, proof)
    done = completed_of(base, slug)
    by = judged_by(done, since, task) if stamp(done) else "either" if task else "anchor"
    if by == "old":
        return "" if not task else proof[1] if proof[0] is None else missing(root, folder, slug, proof)
    why = anchor_missing(f"{key}/{slug}", base, slug, task)
    if why and by == "either" and proof[0] is not None and not missing(root, folder, slug, proof):
        return ""
    return why


def after(root):
    root, pages = task_project(root, proof_pages)
    if not pages:
        return [], []
    common = git(root, "rev-parse", "--path-format=absolute", "--git-common-dir")
    if not common:
        return [], ["cannot locate the Git common directory; no closed task checked"]
    cache = Path(common) / "de-learn-workflows.json"
    try:
        cached = read_json(cache)
    except (OSError, ValueError):
        cached = {}
    updated, proofs, problems, unavailable, scans = {}, {}, [], [], []
    for page, anchored in pages:
        folder = page.parent
        key = folder.relative_to(root).as_posix()
        token = hashlib.sha256(key.encode()).hexdigest()[:16]
        previous = cached.get(key)
        stderr = io.StringIO()
        try:
            with redirect_stderr(stderr):
                location = previous.get("location") if isinstance(previous, dict) else previous
                base, row = state_checkout(root, page, location)
            checkout = git(base, "rev-parse", "--absolute-git-dir")
            if not checkout or (row[2] is not None and Path(checkout) == Path(common)):
                raise ValueError("cannot locate its state Git checkout")
            marker = Path(checkout) / f"de-learn-after-{token}.json"
            lock = marker.with_suffix(".lock")
            last = row[3]
            with lock.open("a") as handle:
                fcntl.flock(handle, fcntl.LOCK_EX)
                pending = scan_state(base, marker, last, cached_pending(previous))["pending"]
            updated[key] = {"location": row, "marker": str(marker), "pending": pending}
            if pending:
                scans.append((folder, key, base, marker, lock, last, set(pending), anchored))
        except (SystemExit, OSError, ValueError) as error:
            reason = stderr.getvalue().strip() or f"{key}: its cards cannot be read ({error})"
            updated[key], message = unreadable(key, token, previous, reason)
            if message:
                unavailable.append(message)
    for folder, key, base, marker, lock, last, first_pending, anchored in scans:
        try:
            trunk = trunk_of(folder)
            task = field(front(folder / "README.md"), "entity-type") == "task"
            since = anchored_since(root, folder) if anchored else None
            proof = None
            if task:
                if trunk not in proofs:
                    proofs[trunk] = trunk_proof(root, folder)
                proof = proofs[trunk]
                if proof[0] is None and not anchored:
                    unavailable.append(proof[1])
                    continue
            with lock.open("a") as handle:
                fcntl.flock(handle, fcntl.LOCK_EX)
                saved = scan_state(base, marker, last, updated[key]["pending"])
                resolved = set()
                for slug in saved["pending"]:
                    if slug in first_pending:
                        if why := gap_after(root, folder, key, base, slug, task, anchored, since, proof):
                            problems.append(why + "; reopen it")
                        else:
                            resolved.add(slug)
                pending = [slug for slug in saved["pending"] if slug not in resolved]
                if resolved:
                    write_json(marker, {**saved, "pending": pending})
                updated[key]["pending"] = pending
        except (OSError, ValueError) as error:
            reason = f"{key}: cannot check for closes ({error})"
            token = hashlib.sha256(key.encode()).hexdigest()[:16]
            updated[key], message = unreadable(key, token, updated[key], reason)
            if message:
                unavailable.append(message)
    if updated != cached:
        try:
            write_json(cache, updated)
        except OSError:
            pass
    return problems, list(dict.fromkeys(unavailable))


def guard_log(root, mode, error):
    detail = f"{type(error).__name__}: {error}"
    print(f"learn.py {mode} could not judge this call ({detail}); it was let through", file=sys.stderr)
    start = Path(root if isinstance(root, (str, Path)) else ".").resolve()
    try:
        common = git(start, "rev-parse", "--path-format=absolute", "--git-common-dir")
    except OSError:
        common = ""
    try:
        if not common:
            for folder in (start, *start.parents):
                anchor = folder / ".git"
                if anchor.is_dir():
                    common = anchor
                    break
                if anchor.is_file() and (pointer := anchor.read_text().strip()).startswith("gitdir: "):
                    gitdir = folder / pointer.removeprefix("gitdir: ")
                    ref = gitdir / "commondir"
                    common = (gitdir / ref.read_text().strip()).resolve() if ref.is_file() else gitdir
                    break
        note = Path(common or start) / "de-learn-errors.log"
        with note.open("a") as handle:
            handle.write(f"{datetime.now().astimezone().isoformat(timespec='seconds')} {mode}: {detail}\n")
    except OSError:
        pass


def main(argv):
    if argv[1:2] == ["evidence"] and len(argv) == 4:
        out, src, pr, sha = evidence(argv[2], argv[3])
        for name in FIELDS:
            print(f"{name}={out[name]}  ({src.get(name) or src.get('findings')})")
        print(f"pr={pr} merge={sha}")
    elif argv[1:2] == ["entry"] and len(argv) == 4:
        print(entry(argv[2], argv[3]))
    elif argv[1:2] == ["numbers"] and len(argv) in (3, 5):
        text, code = numbers(argv[2], argv[4] if len(argv) == 5 and argv[3] == "--since" else None)
        print(text)
        return code
    elif argv[1:2] == ["check"]:
        hook = "--hook" in argv
        rest = [a for a in argv[2:] if a != "--hook"]
        project = main_root(rest[0] if rest else ".")
        plan_state = project / "docs/plan/.spacedock-state"
        if (plan_state / "rulings.md").is_file():
            try:
                ran = subprocess.run([sys.executable, "-B", str(Path(__file__).resolve().parents[1] / "bin/de"), "check", "rulings"],
                                     cwd=project, capture_output=True, text=True, timeout=RULINGS_TIMEOUT)
            except subprocess.TimeoutExpired:
                print(f"Rulings check did not finish within {RULINGS_TIMEOUT}s and was skipped.")
            else:
                if ran.returncode == 1:
                    print("Rulings with no ADR mark (de check rulings):\n" + "\n".join("- " + l for l in ran.stdout.splitlines()))
                elif ran.returncode:
                    reason = ran.stderr.strip().splitlines()[-1] if ran.stderr.strip() else "no reason given"
                    print(f"Rulings check could not read Progress or its baseline: {reason}")
        elif plan_state.is_dir():
            print("Rulings check skipped: the baseline ledger docs/plan/.spacedock-state/rulings.md is missing.")
        elif (project / "docs/plan/README.md").is_file():
            try:
                found_state = re.search(r"(?m)^[\"']?state[\"']?\s*:\s*(.*?)\s*$", (project / "docs/plan/README.md").read_text())
                value = re.sub(r"\s+#.*$", "", found_state.group(1)).strip().strip("\"'") if found_state else ""
                if value and value != "$inline":
                    print("Rulings check skipped: the plan workflow's state checkout docs/plan/.spacedock-state is missing.")
            except (OSError, UnicodeDecodeError) as error:
                print(f"Rulings check skipped: cannot read docs/plan/README.md: {error}")
        if hook:
            warm(project)
        found = check(rest[0] if rest else ".")
        if found:
            print("Learning check (delegated-engineering:learn):\n" + "\n".join("- " + f for f in found))
        if hook:
            where = rest[0] if rest else "."
            session = Path(git(where, "rev-parse", "--show-toplevel") or where).resolve()
            try:
                for slug in waiting_changes(project):
                    print(f"First officer: put learn/{slug} to the council.")
            except SystemExit:
                pass
            try:
                print(subprocess.run([sys.executable, "-B", str(Path(__file__).resolve().parents[1] / "bin/de"), "check", "behind", str(session)],
                                     capture_output=True, text=True, timeout=BEHIND_TIMEOUT).stdout, end="")
            except (OSError, subprocess.SubprocessError):
                pass
        return 0 if hook or not found else 1
    elif argv[1:3] == ["guard", "--after"]:
        root = "."
        try:
            call = json.load(sys.stdin)
            root = call.get("cwd") or "."
            problems, unavailable = after(root)
            if problems or unavailable:
                print("\n".join(problems + unavailable), file=sys.stderr)
                return 2
        except Exception as error:
            guard_log(root, "guard --after", error)
        return 0
    elif argv[1:2] == ["guard"]:
        root = "."
        try:
            call = json.load(sys.stdin)
            root = call.get("cwd") or "."
            code, why = guard(call)
        except Exception as error:
            guard_log(root, "guard", error)
            return 0
        if why:
            print(why, file=sys.stderr)
        return code
    else:
        print(__doc__)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

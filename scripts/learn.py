#!/usr/bin/env python3
"""The learning loop's measure: numbers derived from records nobody types, and the checks that a closed task learned.

  learn.py evidence <workflow dir> <slug>   the task's numbers, each with the record it was read from
  learn.py entry <workflow dir> <slug>      a LEARNING.md entry for the task, numbers filled in
  learn.py numbers <LEARNING.md> [--since <key>]
                                            every entry after <key> (a `<workflow dir>/<slug>`), the median of each
                                            number, and how many tasks came back; exit 1 on an entry after <key> that
                                            cannot be read, or on a <key> that is not there
  learn.py check [<project root>]           every closed task has a learn dispatch and a readable entry; exit 1 lists
                                            the ones that do not. `--hook` prints the same for a session start and exits 0
  learn.py guard                            a host hook: one tool call as JSON on stdin; exit 2 refuses the call that
                                            closes a task whose learning is missing

Numbers and where they come from, reading only commits that touch the task's workflow folder. minutes: from the
first commit `dispatch|advance: <slug> entering build` to the pull request's merge time (`gh`), else to the first
`dispatch: <slug> entering learn` commit. returns: entries into build after the first; a reused worker's `advance`
counts, as a fresh one's `dispatch` does. gate_attempts: gate attempts recorded on the card by the engine. findings,
fixed, declined: the `F<n> |` lines of the closed review cards whose `task:` is this slug, `unknown` when a card is
open or its `findings:` disagrees with its lines; 0 only from a card with no line, `verdict: PASSED` and `findings: 0`.
A number that cannot be read is `unknown`, never 0. Questions put to him in chat are in no record and are not counted.
came back: a commit on the trunk that reverts the task's merge commit. A task closes only on an entry committed to
the trunk's LEARNING.md, and only after a `dispatch:` (a fresh worker, never `advance:`) entering learn.
"""
import json
import re
import shlex
import statistics
import subprocess
import sys
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import state_root  # noqa: E402

FIELDS = ("minutes", "returns", "gate_attempts", "findings", "fixed", "declined")
ENTRY = re.compile(r"^## (\S+/\S+) (\S+) " + " ".join(rf"{f}=(\S+)" for f in FIELDS) + r" pr=(\S+) merge=(\S+)$")
ENTERING = "^({kinds}): {slug} entering {stage}( |$)"
MIN_N = 5


def git(where, *args):
    done = subprocess.run(["git", "-C", str(where), *args], capture_output=True, text=True, errors="replace")
    return done.stdout.strip() if done.returncode == 0 else ""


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


def evidence(folder, slug):
    folder = in_trunk(folder)[0]
    card = find_card(folder, slug)
    if card is None:
        raise SystemExit(f"no card for {slug} under {folder}")
    body = card.read_text(errors="replace")
    out, src = {}, {}
    builds, learns = enterings(folder, slug, "build"), enterings(folder, slug, "learn", "dispatch")
    out["returns"] = str(len(builds) - 1) if builds else "unknown"
    src["returns"] = f"{len(builds)} commit(s) entering build" if builds else "no commit entering build"
    number, repository = pr_ref(field(front(card), "pr"))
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
    for page in sorted(folder.parent.glob("*/README.md")):
        if field(front(page), "entity-type") != "review":
            continue
        last = (stages(page) or ["closed"])[-1]
        for review in [*cards_folder(page.parent).rglob("*.md")]:
            if review.name == "README.md" or field(front(review), "task") != slug:
                continue
            named, head = True, front(review)
            mine = re.findall(r"^F\d+ \|.*$", review.read_text(errors="replace"), re.M)
            declared = field(head, "findings")
            if field(head, "status") != last and "_archive" not in review.parts:
                doubt = doubt or f"review {review.stem} is not {last}"
            elif declared and declared != str(len(mine)):
                doubt = doubt or f"review {review.stem} declares findings: {declared} but lists {len(mine)}"
            elif not mine and not (field(head, "verdict") == "PASSED" and declared == "0"):
                doubt = doubt or f"review {review.stem} lists no finding and does not declare `verdict: PASSED`, `findings: 0`"
            lines += mine
    if named and not doubt:
        last = [line.rsplit("|", 1)[-1].strip() for line in lines]
        out.update(findings=str(len(lines)), fixed=str(sum(x.startswith("fix") for x in last)),
                   declined=str(sum(x.startswith("declined") for x in last)))
        src["findings"] = f"{len(lines)} finding line(s) on this task's review card(s)"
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
        found = ENTRY.match(head)
        if not found:
            problems.append((at, f"cannot read entry: {head[:90]}"))
            continue
        key = found.group(1)
        if key in seen:
            problems.append((at, f"entered twice: {key}"))
            continue
        seen.add(key)
        for label in ("Hurt:", "Skipped:"):
            if not re.search(rf"^{label}[ \t]*\S", block, re.M):
                problems.append((at, f"{key}: `{label}` is empty; write what happened, or `nothing`"))
        values = dict(zip(FIELDS, found.groups()[2:2 + len(FIELDS)]))
        for name, value in values.items():
            if value != "unknown" and not re.fullmatch(r"\d+", value):
                problems.append((at, f"{key}: {name}={value} is neither a count nor `unknown`"))
        entries.append({"key": key, "at": at, "when": found.group(2), **values, "pr": found.group(9), "merge": found.group(10)})
    return entries, problems


def came_back(root, entry):
    sha = entry["merge"]
    return bool(re.fullmatch(r"[0-9a-f]{7,40}", sha)) and bool(git(
        root, "log", trunk_of(root / entry["key"].rsplit("/", 1)[0]), "--format=%h", "--grep", f"This reverts commit {sha}"))


def numbers(path, since=None):
    text = Path(path).read_text(errors="replace")
    entries, problems = read_entries(text)
    if since:
        start = next((at for at, block in enumerate(blocks_of(text)) if block.startswith(f"## {since} ")), None)
        if start is None:
            return f"PROBLEM --since {since}: no entry has that key; nothing is read", 1
        entries = [e for e in entries if e["at"] > start]
        problems = [p for p in problems if p[0] > start]
    problems = [p[1] for p in problems]
    root = main_root(Path(path).resolve().parent)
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


def task_pages(root):
    return [p for p in Path(root).glob("*/*/README.md") if field(front(p), "entity-type") == "task"] + \
           [p for p in Path(root).glob("*/README.md") if field(front(p), "entity-type") == "task"]


def learning_file(root):
    return Path(root) / "LEARNING.md"


def missing(root, folder, slug):
    """Why this task may not be closed yet, or ''."""
    if find_card(folder, slug) and not enterings(folder, slug, "learn", "dispatch"):
        return f"{slug}: no commit `dispatch: {slug} entering learn` (a fresh worker); dispatch the learn stage before closing it"
    book, trunk = learning_file(root), trunk_of(folder)
    shown = subprocess.run(["git", "-C", str(root), "show", f"{trunk}:{book.name}"], capture_output=True, text=True,
                           errors="replace")
    if shown.returncode != 0:
        return f"{slug}: no LEARNING.md committed on {trunk} at {root}; create it from the plugin's template and run the learn stage"
    entries, problems = read_entries(shown.stdout)
    problems = [p[1] for p in problems]
    key = key_of(folder, slug)
    if key not in [e["key"] for e in entries]:
        bad = [p for p in problems if p.startswith(f"cannot read entry: ## {key} ")]
        return f"{slug}: no readable entry `## {key} ...` in {book} as committed on {trunk}" + (f" ({bad[0]})" if bad else "")
    mine = [p for p in problems if p.startswith(key + ":")]
    return f"{slug}: {mine[0]}" if mine else ""


def check(root):
    root, found = main_root(root), []
    note = Path(git(root, "rev-parse", "--path-format=absolute", "--git-common-dir") or root) / "de-learn-errors.log"
    if note.is_file():
        lines = note.read_text(errors="replace").splitlines()
        found.append(f"the closing guard failed {len(lines)} time(s) and let the call through; last: {lines[-1][:160]} ({note})")
    for page in task_pages(root):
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
        for card in cards:
            slug = card.stem if card.name != "index.md" else card.parent.name
            if "_archive" in card.parts or field(front(card), "status") == last:
                why = missing(root, folder, slug)
                if why:
                    found.append(why)
    return found


def quote_set_name_substitutions(command):
    # shlex handles quoting but treats unquoted substitution bodies as outer command syntax.
    tokens = re.finditer(
        r"""\\[\s\S]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"|`(?:\\[\s\S]|[^`\\])*`|"""
        r"""(?P<set>(?<![^\s;&|])--set(?:=|[ \t]+)[\w./-]*)(?=\$\(|`)|\$\(|[()]""",
        command,
    )
    parts, bodies, pos, start, depth = [], [], 0, None, 0
    for token in tokens:
        word = token.group()
        if depth:
            depth += (word in ("$(", "(")) - (word == ")")
            if depth:
                continue
        elif token.lastgroup == "set":
            start = token.end()
            continue
        elif token.start() != start:
            continue
        elif word == "$(":
            depth = 1
            continue
        substitution = command[start:token.end()]
        # A substitution can itself run a literal close.
        bodies.append(substitution[2:-1] if substitution.startswith("$(") else substitution[1:-1])
        parts.extend((command[pos:start].replace("\n", " ; "), shlex.quote(substitution)))
        pos, start = token.end(), None
    parts.append(command[pos:].replace("\n", " ; "))
    return " ; ".join(["".join(parts), *(body.replace("\n", " ; ") for body in bodies)])


def closing(call, root):
    """(task card hits as (workflow folder, slug) pairs, refusal reason or '')."""
    tool, data = call.get("tool_name", "Bash"), call.get("tool_input") or {}
    pages = task_pages(root)
    hits = []
    if tool in ("Edit", "Write", "MultiEdit"):
        path = Path(data.get("file_path") or "")
        text = " ".join(str(v) for v in [data.get("new_string"), data.get("content"),
                                         *[e.get("new_string") for e in data.get("edits") or []]] if v)
        for page in pages:
            last = (stages(page) or ["done"])[-1]
            if page.parent.resolve() in [p.resolve() for p in path.parents] and path.name != "README.md" and \
                    re.search(rf"^status:[ \t]*{last}[ \t]*$", text, re.M):
                hits.append((page.parent, path.stem if path.name != "index.md" else path.parent.name))
        return hits, ""
    command = data.get("command", "")
    try:
        lexer = shlex.shlex(quote_set_name_substitutions(command), posix=True, punctuation_chars=";&|")
        lexer.whitespace_split = True
        words = list(lexer)
    except ValueError:
        words = command.split()
    words = [w for part in words for w in (part.split("=", 1) if re.match(r"--(set|archive|workflow-dir|verdict)=", part) else [part])]
    segments = [[]]
    for w in words:
        if re.fullmatch(r"[;&|]+", w):
            segments.append([])
        else:
            segments[-1].append(w)
    slugs = set()
    for words in segments:
        given = next((words[i + 1] for i, w in enumerate(words[:-1]) if w == "--workflow-dir"), None)
        for i, w in enumerate(words):
            if w == "guard" and i and words[i - 1] == "merge":
                part, rest = [], iter(words[i + 1:])
                for nxt in rest:
                    if nxt in ("--verdict", "--workflow-dir"):
                        next(rest, None)
                    part.append(nxt)
                named = [x for x in part if not x.startswith("-")]
                if named and "--rework" not in part:
                    slugs.add((given, named[0], None))
            if w == "--archive" and i + 1 < len(words):
                slugs.add((given, words[i + 1], None))
            if w == "--set" and i + 1 < len(words):
                rest = []
                for nxt in words[i + 2:]:
                    if nxt.startswith("-"):
                        break
                    rest.append(nxt)
                slugs.add((given, words[i + 1], tuple(rest)))
    for given, slug, sets in slugs:
        for page in pages:
            if given and in_trunk(Path(call.get("cwd") or ".") / given)[0] != page.parent.resolve():
                continue
            last = (stages(page) or ["done"])[-1]
            if sets is not None and f"status={last}" not in sets:
                continue
            if "$" in slug or "`" in slug:
                return [], f"Cannot read the card name {slug!r} in this closing command. Write out the card name."
            if find_card(page.parent, slug):
                hits.append((page.parent, slug))
    return hits, ""


def guard(call):
    data = call.get("tool_input") or {}
    quick = str(data.get("command") or "") + str(data.get("new_string") or "") + str(data.get("content") or "") + \
        "".join(str(e.get("new_string") or "") for e in data.get("edits") or [])
    if not re.search(r"guard|--set|--archive|status:", quick):
        return 0, ""
    root = main_root(call.get("cwd") or ".")
    hits, refusal = closing(call, root)
    if refusal:
        return 2, refusal
    why = [missing(root, folder, slug) for folder, slug in hits]
    why = [w for w in why if w]
    return (2, "; ".join(why) + ". Run delegated-engineering:learn; do not close the task another way.") if why else (0, "")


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
        found = check(rest[0] if rest else ".")
        if found:
            print("Closed tasks with no learning (delegated-engineering:learn):\n" + "\n".join("- " + f for f in found))
        return 0 if hook or not found else 1
    elif argv[1:2] == ["guard"]:
        try:
            code, why = guard(json.load(sys.stdin))
        except Exception as error:  # a guard that crashes shut would refuse every tool call, so it passes and says so
            print(f"learn.py guard could not judge this call ({type(error).__name__}: {error}); it was let through",
                  file=sys.stderr)
            try:
                note = Path(git(".", "rev-parse", "--git-common-dir") or ".") / "de-learn-errors.log"
                with note.open("a") as handle:
                    handle.write(f"{datetime.now().astimezone().isoformat(timespec='seconds')} guard: {type(error).__name__}: {error}\n")
            except OSError:
                pass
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

#!/usr/bin/env python3
"""The scope check: a task card states its contract before it is built.

  scope_check.py [check] <card>   exit 0 and `ok` when `## Scope` holds `Inputs:`, `Outputs:`, `Crosses:`, `Shortest path:`,
                                  `Does not touch:` and `Why not shorter:`, and a
                                  `Contract: <place> -> <place>: <text>` line for each pair of neighbouring places in
                                  `Crosses:` (anything but `none`), and no `Proved by:`, `Proofs:` or `Proof:` line names a search command
                                  (`grep`, `rg`, `ripgrep`), and the card holds a valid `## Past failures` section
                                  (`past_failures.problems`: `Searched: <paths>`, then `Past failures: none relevant` or one to
                                  three `- <ref> | <quote>` lines each followed by a `Guards:` line, each ref one that
                                  `past_failures.py list` returns for those paths and each quote 40 characters or more of
                                  one line of its record); exit 1 and one line per missing or refused item; exit 2 when
                                  the file or its `## Scope` is missing or the records cannot be read; exit 3, naming the
                                  clone command, when a quoted section needs a state checkout that is missing
  scope_check.py guard            a host hook: one tool call as JSON on stdin; exit 2 refuses `spacedock gate prepare
                                  <slug>` on a task of the development workflow while the check refuses its card; exit 2 as well,
                                  naming the clone command, when the state checkout is missing
  scope_check.py audit [<root>]   one line per scope gate attempt in the repository's history: the card, the attempt, the commit of the
                                  card as the gate room recorded it at prepare, and `ok`, what it lacked, or `unknown`
                                  when the room does not hold the card; a split-root workflow is read in its
                                  state checkout and log as Spacedock reports them, and exits 3 naming the clone command
                                  when that checkout is missing
"""
import hashlib
import json
import re
import shlex
import subprocess
import sys
from pathlib import Path
from datetime import datetime
from typing import Optional, TypedDict, Union, cast

sys.path.insert(0, str(Path(__file__).resolve().parent))
import learn as _learn  # noqa: E402  (the guard finds trunk, workflow pages and cards the way learn.py does)
import past_failures  # noqa: E402
import state_root  # noqa: E402

learn = cast(past_failures.Learn, _learn)
ToolInput = TypedDict("ToolInput", {"command": Optional[str]}, total=False)
ToolCall = TypedDict("ToolCall", {"tool_name": Optional[str], "tool_input": Optional[ToolInput], "cwd": Optional[str]}, total=False)
Artifact = TypedDict("Artifact", {"uri": str, "rev": str})
GateIndex = TypedDict("GateIndex", {"artifacts": list[Artifact]})

LINE = re.compile(r"^[ \t]*(?:[-*][ \t]+)?(?:\*\*)?(Inputs|Outputs|Crosses|Contract|Order|Shortest path|Does not touch|Why not shorter):(?:\*\*)?[ \t]*(.*)$", re.M)
PROOF = re.compile(r"^[ \t]*(?:[-*][ \t]+)?(?:\*\*)?(Proved by|Proofs|Proof):(?:\*\*)?[ \t]*(.*)$", re.M)
SEARCH = re.compile(r"(?<![A-Za-z0-9_-])(?:grep|rg|ripgrep)(?![A-Za-z0-9_-])")
CONTRACT = re.compile(r"(.+?)[ \t]*->[ \t]*(.+?):[ \t]*\S")


def place(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("`", "")).strip().lower()


def unfenced(text: str) -> str:
    """The text with the lines of fenced code blocks blanked: an example is not a field and its headings are not sections."""
    out, fence = [], None
    for line in text.splitlines():
        mark = re.match(r"[ \t]*(`{3,}|~{3,})", line)
        if fence is None and mark:
            fence = mark.group(1)
        elif fence and mark and mark.group(1)[0] == fence[0] and len(mark.group(1)) >= len(fence) and not line.strip(" \t`~"):
            fence = None
        else:
            out.append("" if fence else line)
            continue
        out.append("")
    return "\n".join(out)


def lacks(text: str) -> Optional[list[str]]:
    """None when the card has no `## Scope`; otherwise the list of what it does not state."""
    found = re.search(r"^## Scope[ \t]*$(.*?)(?=^#{1,2}[ \t]|\Z)", unfenced(text), re.M | re.S)
    if not found:
        return None
    lines: dict[str, list[str]] = {}
    stated: dict[str, int] = {}
    for name, value in LINE.findall(found.group(1)):
        stated[name] = stated.get(name, 0) + 1
        if value.strip():
            lines.setdefault(name, []).append(value.strip())
    out = []
    for name in ("Inputs", "Outputs", "Crosses", "Shortest path", "Does not touch", "Why not shorter"):
        if name not in lines:
            out.append(f"{name}: is missing")
        elif stated[name] > 1:
            out.append(f"{name}: is stated more than once")
    crosses = (lines.get("Crosses") or [""])[0]
    if crosses and stated["Crosses"] == 1 and crosses != "none":
        names = [p.replace("`", "").strip() for p in crosses.split(",")]
        if len({place(n) for n in names}) < 2 or not all(names) or ";" in crosses or any(place(n) == "none" for n in names):
            out.append("Crosses: must be `none` or `<place>, <place>[, ...]`, at least two places")
        else:
            contracts = [{place(m.group(1)), place(m.group(2))} for m in map(CONTRACT.match, lines.get("Contract", [])) if m]
            for x, y in zip(names, names[1:]):
                if {place(x), place(y)} not in contracts:
                    out.append(f"Contract: {x} -> {y}: is missing (a boundary named in Crosses:)")
    for name, value in PROOF.findall(found.group(1)):
        if SEARCH.search(value):
            out.append(f"{name}: names a search command; a proof is a program run or a walk")
    return out


def check(path: Union[Path, str], root: Union[Path, str] = ".") -> tuple[int, str]:
    path = Path(path)
    if not path.is_file():
        return 2, f"{path}: no such card"
    text = path.read_text(errors="replace")
    out = lacks(text)
    if out is None:
        return 2, f"{path}: no ## Scope section"
    try:
        out += past_failures.problems(text, past_failures.project(root))
    except past_failures.Unreadable as error:
        return 2, f"{path}: {error}"
    return (1, "\n".join(out)) if out else (0, "ok")


SPACEDOCK = re.compile(r"(?:.*/)?spacedock|\$\{?SPACEDOCK_BIN(?::-[^}]*)?\}?")


def prepares(call: ToolCall) -> list[tuple[Path, Optional[str], str]]:
    """[(directory it runs in, --workflow-dir or None, slug)] for each `spacedock gate prepare <slug>` in a Bash call."""
    tool_name: Optional[str] = call.get("tool_name")
    if (tool_name or "Bash") != "Bash":
        return []
    payload: ToolInput = call.get("tool_input") or {}
    raw_command: Optional[str] = payload.get("command")
    command = str(raw_command or "")
    try:
        lexer = shlex.shlex(command.replace("\n", " ; "), posix=True, punctuation_chars=";&|")
        lexer.whitespace_split = True
        words = list(lexer)
    except ValueError:
        words = command.split()
    words = [x for part in words for x in (part.split("=", 1) if part.startswith("--workflow-dir=") else [part])]
    segments: list[list[str]] = [[]]
    for w in words:
        if re.fullmatch(r"[;&|]+", w):
            segments.append([])
        else:
            segments[-1].append(w)
    cwd: Optional[str] = call.get("cwd")
    where, found = Path(cwd or ".").resolve(), []
    for seg in segments:
        env = False
        while seg and (re.fullmatch(r"[A-Za-z_]\w*=.*", seg[0]) or seg[0] == "env" or (env and seg[0].startswith("-"))):
            env = env or seg[0] == "env"
            seg = seg[2:] if seg[0] in ("-u", "--unset", "-C", "--chdir") else seg[1:]
        if seg[:1] == ["cd"] and len(seg) == 2 and seg[1] != "-":
            if (where / Path(seg[1]).expanduser()).is_dir():  # a cd that fails leaves the shell where it was
                where = (where / Path(seg[1]).expanduser()).resolve()
        elif len(seg) > 3 and SPACEDOCK.fullmatch(seg[0]) and seg[1:3] == ["gate", "prepare"]:
            named = next((x for x in seg[3:] if not x.startswith("-")), None)
            given = next((seg[i + 1] for i, w in enumerate(seg[:-1]) if w == "--workflow-dir"), None)
            if named:
                found.append((where, given, named))
    return found


def dev_pages(root: Path) -> list[Path]:
    return [p for p in learn.task_pages(root) if (learn.stages(p) or [""])[0] == "scope"]


def guard(call: ToolCall) -> tuple[int, str]:
    hits = prepares(call)
    if not hits:
        return 0, ""
    raw_cwd: Optional[str] = call.get("cwd")
    cwd = Path(raw_cwd or ".").resolve()
    root = Path(learn.git(cwd, "rev-parse", "--show-toplevel") or cwd)
    pages = [(p, p.parent.resolve()) for p in learn.task_pages(root)]
    why = []
    for where, given, slug in hits:
        folder = (where / given).resolve() if given else next((f for _, f in pages if f in [where, *where.parents]), None)
        for page, there in pages:
            if there != folder or (learn.stages(page) or [""])[0] != "scope":
                continue
            try:
                entity = cards_dir(root.resolve(), page)[0]
            except SystemExit:
                return 2, ""
            card = find_card(entity, slug)
            try:
                code, text = check(card, root) if card else (0, "")
            except SystemExit:
                return 2, ""
            if code:
                why.append(f"{slug}: " + text.replace("\n", "; "))
    return (2, "; ".join(why) + ". State them in the card's `## Scope` (workflows/dev/workflow/README.md, `scope`), "
            "commit it, then prepare the gate.") if why else (0, "")


def cards_dir(top: Path, page: Path) -> tuple[Path, bool]:
    """(the folder holding a workflow page's cards, whether that is a split-root state checkout), as Spacedock reports them."""
    entity, backend = state_root.resolve(top, page.parent.resolve().relative_to(top).as_posix(), "scope_check.py")
    return entity, backend == state_root.SPLIT_ROOT


def find_card(entity: Path, slug: str) -> Optional[Path]:
    for base in (entity, entity / "_archive"):
        for card in (base / f"{slug}.md", base / slug / "index.md"):
            if card.is_file():
                return card
    return None


def reviewed(top: Path, folder: str, slug: str, n: int, state: Optional[Path] = None) -> tuple[str, Optional[str], str]:
    """(commit, the card text, why not) for the artifact the gate room records for scope attempt n; no text when it cannot be proved to be this card."""
    roots = [(state, "")] if state else [(top, f"{folder}/")]
    for root, prefix in roots:
        for base in (f"{prefix}{slug}", f"{prefix}_archive/{slug}"):
            room = root / base / "review" / "scope" / f"briefing-{n}" / "index.json"
            if room.is_file():
                break
        else:
            continue
        break
    else:
        return "-", None, ""
    try:
        index: GateIndex = json.loads(room.read_text())
        items = index["artifacts"]
        uri, rev = items[0]["uri"], items[0]["rev"]
        matched = re.fullmatch(r"git-root://[^/]+/([0-9a-f]{7,40})/(.+)", uri)
        assert matched is not None
        sha, path = matched.group(1), matched.group(2)
    except (ValueError, KeyError, IndexError, AttributeError, TypeError, AssertionError):
        return "-", None, ""
    names = [f"{slug}.md", f"_archive/{slug}.md", f"{slug}/index.md", f"_archive/{slug}/index.md"]
    sources = ([(state, names)] if state else []) + [(top, [f"{folder}/{x}" for x in names])]  # a gate recorded before the move names the trunk's commit
    for where, allowed in sources:
        if path not in allowed:
            continue
        shown = subprocess.run(["git", "-C", str(where), "show", f"{sha}:{path}"], capture_output=True)
        if shown.returncode or "sha256:" + hashlib.sha256(shown.stdout).hexdigest() != rev:
            return sha[:7], None, ""
        return sha[:7], shown.stdout.decode(errors="replace"), ""
    return sha[:7], None, "the gate's artifact is not this card"


def audit(root: Union[Path, str]) -> list[str]:
    top = Path(learn.git(root, "rev-parse", "--show-toplevel") or root).resolve()
    rows = []
    for page in dev_pages(top):
        folder = page.parent.resolve().relative_to(top).as_posix()
        entity, split = cards_dir(top, page)
        state = entity if split else None
        bases = [(entity, entity, "."), (entity / "_archive", entity, ".")] if split else \
            [(page.parent, top, folder), (page.parent / "_archive", top, folder)]
        seen = set()
        for base, repo, where in bases:
            for card in [*base.glob("*.md"), *base.glob("*/index.md")]:
                slug = card.parent.name if card.name == "index.md" else card.stem
                if slug in ("README", "_archive") or slug in seen:
                    continue
                seen.add(slug)
                ids = re.findall(rf"gate-attempt:{re.escape(slug)}-scope-(\d+)\b", card.read_text(errors="replace"))
                for n in sorted(set(map(int, ids))):
                    log = learn.git(repo, "log", "--reverse", "--format=%aI", f"-Sgate-attempt:{slug}-scope-{n}", "--", where)
                    if not log:
                        continue
                    sha, text, why = reviewed(top, folder, slug, n, state)
                    out = lacks(text) if text is not None else None
                    what = f"unknown ({why or 'the gate room does not record the card as it was prepared'})" if text is None else \
                        "no ## Scope in the card at that commit" if out is None else "; ".join(out) or "ok"
                    rows.append((cast(datetime, learn.stamp(log.splitlines()[0])), f"{folder}/{slug}  attempt {n}  {sha}  {what}"))  # If the first log line is not a parseable date, stamp returns None and sorting raises TypeError if it compares that value.
    return [row for _, row in sorted(rows, key=lambda r: r[0])]


def main(argv: list[str]) -> int:
    args = argv[1:]
    if args[:1] == ["guard"]:
        try:
            code, why = guard(cast(ToolCall, json.load(sys.stdin)))
        except Exception as error:  # a guard that crashes shut would refuse every prepare, so it passes and says so
            print(f"scope_check.py guard could not judge this call ({type(error).__name__}: {error}); it was let through",
                  file=sys.stderr)
            return 0
        if why:
            print(why, file=sys.stderr)
        return code
    if args[:1] == ["audit"]:
        print("\n".join(audit(args[1] if len(args) > 1 else ".")))
        return 0
    if args[:1] == ["check"]:
        args = args[1:]
    if len(args) != 1:
        print(__doc__)
        return 1
    code, text = check(args[0])
    print(text)
    return code


if __name__ == "__main__":
    sys.exit(main(sys.argv))

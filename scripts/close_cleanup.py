#!/usr/bin/env python3
"""Give back what a closed task or review left on the machine, and name what stays and why.

  close_cleanup.py <slug> [--remove] [--repo DIR] [--tmp DIR] [--agents FILE] [--pr N ...]

Lists, for the task or review `<slug>`: the git worktrees on its branch, the local branch, the remote branch
if it is still there (only listed, never deleted), and the files and folders `de-<slug>` or `de-<slug>-*` (or `.`, `_` after the slug) under the
temporary directory. Without `--remove` it only lists. With it, an item is removed only when it is proved safe:
pushed (its commit is inside a branch tip or a `--pr` pull request head listed by `git ls-remote` now and present locally), clean (no uncommitted or untracked file),
used by no other open task, and not in use by this command's own directory. Anything else is printed as `kept`
with the reason. Nothing is removed while the card of `<slug>` is still before its `learn` stage.

Nothing is deleted, pushed or fetched on a remote: the remote is read only with `git ls-remote`.

Paseo agents are never touched: `--agents FILE` is a JSON list taken from the Paseo agent listing; those whose
`labels.task` is `<slug>` or whose `labels.pr` is one of the `--pr` numbers are printed as `archive`, for the first
officer to archive. Without `--agents` the line says the agents were not checked.

Exit 0 when every item was removed or named, 1 when a removal failed, 2 on a usage or repository error, 3 when a workflow's state checkout is not checked out.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from functools import partial
from pathlib import Path
from typing import Callable, Collection, Literal, NamedTuple, Optional, Sequence, TypedDict, Union, cast

sys.path.insert(0, str(Path(__file__).resolve().parent))
import state_root  # noqa: E402

OPEN_FROM = ("scope", "build", "verify", "review", "intake", "repair")
REBUILT = {"node_modules", "__pycache__", ".venv", "venv", ".pytest_cache", ".mypy_cache", ".ruff_cache"}
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]*$")
Card = NamedTuple("Card", [("status", str), ("text", str), ("frontmatter", str)])
WorktreeRow = TypedDict("WorktreeRow", {"worktree": str, "HEAD": str, "branch": str, "bare": str, "detached": str, "locked": str, "prunable": str}, total=False)
Tips = dict[Path, Union[dict[str, str], None]]
AgentLabels = TypedDict("AgentLabels", {"task": object, "pr": object}, total=False)
Agent = TypedDict("Agent", {"labels": Union[AgentLabels, None], "id": object, "title": object, "status": object}, total=False)
AgentListing = TypedDict("AgentListing", {"agents": list[Agent]}, total=False)
CleanupArgs = TypedDict("CleanupArgs", {"slug": str, "remove": bool, "repo": str, "tmp": str, "agents": Optional[str], "pr": list[str]})
TASK: Literal["task"] = "task"
PR: Literal["pr"] = "pr"
ID: Literal["id"] = "id"
TITLE: Literal["title"] = "title"
STATUS: Literal["status"] = "status"
BRANCH: Literal["branch"] = "branch"
LOCKED: Literal["locked"] = "locked"
PRUNABLE: Literal["prunable"] = "prunable"


def run(args: Sequence[str], cwd: Optional[Union[Path, str]] = None, timeout: int = 60) -> subprocess.CompletedProcess[str]:
    try:
        env = dict(os.environ, GIT_NO_REPLACE_OBJECTS="1", GIT_NO_LAZY_FETCH="1", GIT_GRAFT_FILE=os.devnull + "/grafts")
        return subprocess.run(args, cwd=cwd, capture_output=True, text=True, timeout=timeout, env=env)
    except (OSError, subprocess.TimeoutExpired) as err:
        return subprocess.CompletedProcess(args, 127, "", str(err))


def git(repo: Union[Path, str], *args: str) -> subprocess.CompletedProcess[str]:
    return run(["git", "-C", str(repo), *args])


def show(path: Union[Path, str], root: Path) -> str:
    path = Path(path)
    try:
        return str(path.relative_to(root))
    except ValueError:
        home = str(Path.home())
        return str(path).replace(home, "~", 1) if str(path).startswith(home) else str(path)


def frontmatter(path: Path) -> str:
    text = path.read_text(errors="replace")
    match = re.match(r"---\n(.*?)\n---", text, re.S)
    return cast(str, match.group(1)) if match else ""


STATE = ".spacedock-state"


def read_cards(root: Path) -> dict[str, Card]:
    """{slug: (status, text, frontmatter)} for the cards of the development and review workflows, read where Spacedock says they are kept."""
    cards = {}
    for folder in ("docs/dev", "docs/review"):
        base = root / folder
        entity = state_root.resolve(root, folder, "close_cleanup")[0] if (base / "README.md").is_file() else base
        for card in sorted(entity.rglob("*.md")):
            parts = card.relative_to(entity).parts
            if parts[0] == "_archive":
                parts = parts[1:]
            if not (len(parts) == 1 and card.name != "README.md" or len(parts) == 2 and parts[1] == "index.md") or parts[0] == STATE:
                continue
            fm = frontmatter(card)
            status = re.search(r"^status:\s*(\S+)", fm, re.M)
            cards[card.parent.name if card.name == "index.md" else card.stem] = Card(cast(str, status.group(1)) if status else "", card.read_text(errors="replace"), fm)
    return cards


def names(text: str, word: str) -> bool:
    return re.search(r"(?<![\w-])" + re.escape(word) + r"(?![\w-])", text) is not None


def claimed_by(cards: dict[str, Card], slug: str, *words: str) -> Optional[str]:
    for other, card in cards.items():
        if other == slug or card.status in ("done", "closed"):
            continue
        if any(names(card.text, word) for word in words if word):
            return other
    return None


def remote_tips(repo: Path, prs: Collection[str] = ()) -> Optional[dict[str, str]]:
    if "origin" not in git(repo, "remote").stdout.split():
        return None
    listing = (git(repo, "ls-remote", "origin", "refs/heads/*", *(f"refs/pull/{pr}/head" for pr in prs))
               if prs else git(repo, "ls-remote", "--heads", "origin"))
    if listing.returncode or listing.stderr.strip():
        return None
    return {line.partition("\t")[2]: line.partition("\t")[0] for line in listing.stdout.splitlines()}


def pushed(repo: Path, sha: str, fetched: Tips, prs: Collection[str] = ()) -> bool:
    if repo not in fetched:
        fetched[repo] = remote_tips(repo, prs)
    tips = fetched[repo]
    if not sha or not tips:
        return False
    return any(git(repo, "merge-base", "--is-ancestor", sha, tip).returncode == 0 for tip in set(tips.values()))


def rebuilt_folder(entry: Path) -> bool:
    return entry.name in REBUILT and entry.is_dir() and not entry.is_symlink()


def clean(path: Path) -> bool:
    out = git(path, "status", "--porcelain", "--ignored")
    if out.returncode:
        return False
    for line in out.stdout.splitlines():
        entry = line[3:].strip().strip('"')
        if line.startswith("!!") and entry.endswith("/") and rebuilt_folder(path / entry.rstrip("/")):
            continue
        return False
    return True


def head(path: Path) -> str:
    out = git(path, "rev-parse", "HEAD")
    return out.stdout.strip() if out.returncode == 0 else ""


class Report:
    def __init__(self, apply: bool) -> None:
        self.apply = apply
        self.removed = self.kept = self.failed = 0

    def kept_(self, kind: str, what: str, why: str) -> None:
        self.kept += 1
        print(f"kept     {kind} {what}: {why}")

    def remove(self, kind: str, what: str, action: Callable[[], str]) -> None:
        if not self.apply:
            self.removed += 1
            print(f"would remove {kind} {what}")
            return
        err = action()
        if err and err.startswith("moved:"):
            self.kept_(kind, what, err[6:].strip())
        elif err:
            self.failed += 1
            print(f"FAILED   {kind} {what}: {err}")
        else:
            self.removed += 1
            print(f"removed  {kind} {what}")


def worktrees(root: Path) -> list[WorktreeRow]:
    out = git(root, "worktree", "list", "--porcelain")
    items: list[WorktreeRow] = []
    cur: dict[str, str] = {}
    for line in out.stdout.splitlines() + [""]:
        if not line:
            if cur:
                items.append(cast(WorktreeRow, cur))
            cur = {}
        else:
            key, _, val = line.partition(" ")
            cur[key] = val
    return items


def do_worktrees_and_branch(root: Path, slug: str, cards: dict[str, Card], open_why: Optional[str], rep: Report, fetched: Tips, cwd: Path, prs: Collection[str]) -> None:
    items = worktrees(root)
    primary = items[0]["worktree"] if items else str(root)
    branch_ref = f"refs/heads/{slug}"
    still_checked_out = False
    named = card_worktrees(root, cards, slug)
    registered = set()
    for item in items[1:]:
        path = Path(item["worktree"])
        registered.add(path.resolve())
        if path.name == STATE:
            continue  # a workflow's state checkout is shared by every task; no task closes it
        if item.get(BRANCH) != branch_ref and path.resolve() not in named:
            continue
        label = show(path, root)
        checked = head(path)
        claim = claimed_by(cards, slug, slug, str(path), str(path.resolve()), path.name, label)
        if open_why:
            why = open_why
        elif PRUNABLE in item or not path.is_dir():
            why = "its folder is missing; `git worktree prune` clears it"
        elif LOCKED in item:
            why = "it is locked"
        elif BRANCH not in item:
            why = "not on a branch; a commit made in it could be lost"
        elif cwd == path or path in cwd.parents:
            why = "this command runs inside it"
        elif claim:
            why = f"open task {claim} names it"
        elif not clean(path):
            why = "uncommitted or untracked files"
        elif not pushed(root, checked, fetched, prs):
            why = "commits not pushed"
        else:
            why = None
        if why and item.get(BRANCH) == branch_ref:
            still_checked_out = True
        if why:
            rep.kept_("worktree", label, why)
        else:
            rep.remove("worktree", label, partial(remove_worktree, root, path, checked))
    for path in sorted(named - registered):
        if path != Path(primary).resolve():
            rep.kept_("folder", show(path, root), "the card names it but git does not list it as a worktree")
    tip = git(root, "rev-parse", "--verify", "-q", branch_ref).stdout.strip()
    if tip:
        claim = claimed_by(cards, slug, slug)
        trunk_names = ("main", "master", trunk_of(root))
        current = git(primary, "symbolic-ref", "-q", "--short", "HEAD").stdout.strip()
        if open_why:
            why = open_why
        elif slug in trunk_names or slug == current:
            why = "it is the trunk or the branch checked out in the main folder"
        elif still_checked_out:
            why = "a worktree still has it checked out"
        elif claim:
            why = f"open task {claim} names it"
        elif not pushed(root, tip, fetched, prs):
            why = "commits not pushed"
        else:
            why = None
        if why:
            rep.kept_("branch", slug, why)
        else:
            rep.remove("branch", slug, lambda: remove_branch(root, slug, tip))


def remove_worktree(root: Path, path: Path, sha: str) -> str:
    if head(path) != sha:
        return "moved: its commit changed while the remote was being read"
    return git(root, "worktree", "remove", str(path)).stderr.strip()


def remove_branch(root: Path, slug: str, tip: str) -> str:
    done = git(root, "update-ref", "-d", f"refs/heads/{slug}", tip)
    return "moved: its commit changed while the remote was being read" if done.returncode else ""


def card_worktrees(root: Path, cards: dict[str, Card], slug: str) -> set[Path]:
    fm = cards.get(slug, Card("", "", "")).frontmatter
    found = set()
    for value in cast(list[str], re.findall(r"^\s*worktree:\s*(\S+)", fm, re.M)):
        path = Path(value.strip("'\""))
        path = (path if path.is_absolute() else root / path).resolve()
        if path.is_dir() and path.name != STATE:
            found.add(path)
    return found


def trunk_of(root: Path) -> str:
    ref = git(root, "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD").stdout.strip()
    return ref.split("/", 1)[1] if "/" in ref else "main"


def do_remote(root: Path, slug: str, rep: Report, fetched: Tips, prs: Collection[str]) -> None:
    if not git(root, "remote").stdout.split():
        return
    fetched[root] = tips = remote_tips(root, prs)
    if tips is None:
        rep.kept_("remote branch", f"origin/{slug}", "cannot reach the remote to check it")
    elif f"refs/heads/{slug}" in tips:
        rep.kept_("remote branch", f"origin/{slug}",
                  "GitHub deletes a branch merged through a pull request; delete any other by hand")


def repos_inside(folder: Path) -> list[tuple[Path, bool]]:
    found = []
    for base, dirs, files in os.walk(folder, followlinks=False):
        if ".git" in dirs or ".git" in files:
            found.append((Path(base), ".git" in files))
            dirs[:] = [d for d in dirs if d != ".git"]
        dirs[:] = [d for d in dirs if d != "node_modules"]
    return found


def folder_problem(entry: Path, cwd: Path, prs: Collection[str]) -> Optional[str]:
    if entry.is_symlink():
        return "it is a symbolic link"
    if entry.stat().st_uid != os.getuid():
        return "it is not owned by this user"
    if cwd == entry or entry in cwd.parents:
        return "this command runs inside it"
    for repo, linked in repos_inside(entry) if entry.is_dir() else []:
        if linked:
            return f"{repo.name} is a linked worktree; remove it with git worktree remove"
        if not clean(repo):
            return f"clone {repo.name} has uncommitted, untracked or ignored files"
        listed = git(repo, "for-each-ref", "--format=%(objectname)", "refs/heads")
        if listed.returncode or listed.stderr.strip():
            return f"clone {repo.name} has a branch that cannot be read"
        sha = {head(repo)} | set(listed.stdout.split())
        fetched: Tips = {}
        if "" in sha or not all(pushed(repo, s, fetched, prs) for s in sha):
            return f"clone {repo.name} has commits not pushed, or no remote"
        if git(repo, "stash", "list").stdout.strip():
            return f"clone {repo.name} has a stash"
    return None


def do_folders(root: Path, slug: str, cards: dict[str, Card], open_why: Optional[str], rep: Report, tmp: Path, cwd: Path, prs: Collection[str]) -> None:
    args_tmp = str(tmp)
    tmp = tmp.resolve()
    prefix = f"de-{slug}"
    longer = [s for s in cards if s.startswith(slug + "-")]
    for entry in sorted(tmp.iterdir()):
        name = entry.name
        if not (name == prefix or (name.startswith(prefix) and name[len(prefix)] in "-._")):
            continue
        label = show(entry, root)
        owner = next((s for s in longer if name == f"de-{s}" or name.startswith(f"de-{s}") and name[len(s) + 3] in "-._"), None)
        claim = claimed_by(cards, slug, name, str(entry), str(entry.resolve()), str(Path(args_tmp) / name))
        why = open_why or (f"it belongs to task {owner}" if owner else None) or (f"open task {claim} names it" if claim else None) or folder_problem(entry, cwd, prs)
        if why:
            rep.kept_("folder", label, why)
        else:
            rep.remove("folder", label, partial(remove_path, entry))


def remove_path(entry: Path) -> str:
    try:
        if entry.is_dir() and not entry.is_symlink():
            shutil.rmtree(entry)
        else:
            entry.unlink()
    except OSError as err:
        return str(err)
    return ""


def do_agents(slug: str, prs: Collection[str], agents_file: Optional[str], rep: Report) -> None:
    if not agents_file:
        print("agents   not checked: pass --agents FILE with the Paseo agent listing")
        return
    try:
        data: Union[AgentListing, list[Agent]] = json.loads(Path(agents_file).read_text())
    except (OSError, ValueError) as err:
        print(f"close_cleanup: cannot read {agents_file}: {err}", file=sys.stderr)
        sys.exit(2)
    mine = [a for a in (data.get("agents", []) if isinstance(data, dict) else data)
            if (a.get("labels") or {}).get(TASK) == slug or str((a.get("labels") or {}).get(PR, "")) in prs]
    if not mine:
        print("agents   none labelled for this task")
    for agent in mine:
        rep.kept += 1
        labels = agent.get("labels") or {}
        who = f"agent {agent.get(ID)} {agent.get(TITLE) or ''} [{agent.get(STATUS, '?')}]"
        if labels.get(TASK) not in (None, slug):
            print(f"kept     {who}: labelled with task {labels.get(TASK)}")
        elif agent.get(STATUS) not in ("idle", "closed", "error"):
            print(f"kept     {who}: not idle; it is in use or its state is unknown")
        else:
            print(f"archive  {who}: the first officer archives it")


def main(argv: Sequence[str]) -> int:
    ap = argparse.ArgumentParser(description="Give back what a closed task left on the machine.")
    ap.add_argument("slug")
    ap.add_argument("--remove", action="store_true", help="remove what is proved safe; without it only list")
    ap.add_argument("--repo", default=".")
    ap.add_argument("--tmp", default="/tmp")
    ap.add_argument("--agents")
    ap.add_argument("--pr", action="append", default=[])
    args = cast(CleanupArgs, vars(ap.parse_args(argv[1:])))
    if not SLUG.match(args["slug"]):
        print("close_cleanup: the slug is lowercase letters, digits and dashes", file=sys.stderr)
        return 2
    top = git(Path(args["repo"]), "rev-parse", "--show-toplevel")
    if top.returncode:
        print("close_cleanup: not a git repository", file=sys.stderr)
        return 2
    listed = worktrees(Path(top.stdout.strip()))
    root = Path(listed[0]["worktree"]).resolve() if listed else Path(top.stdout.strip()).resolve()
    cwd = Path.cwd().resolve()
    tmp = Path(args["tmp"])
    if not tmp.is_dir():
        print("close_cleanup: the temporary directory is missing", file=sys.stderr)
        return 2
    cards = read_cards(root)
    status = cards.get(args["slug"], Card("", "", "")).status
    open_why = f"its card is at {status}, before learn" if status in OPEN_FROM else None
    rep = Report(args["remove"])
    fetched: Tips = {}
    print(f"close_cleanup {args['slug']} ({'remove' if args['remove'] else 'list only'})")
    do_worktrees_and_branch(root, args["slug"], cards, open_why, rep, fetched, cwd, args["pr"])
    do_remote(root, args["slug"], rep, fetched, args["pr"])
    do_folders(root, args["slug"], cards, open_why, rep, tmp, cwd, args["pr"])
    do_agents(args["slug"], set(args["pr"]), args["agents"], rep)
    if rep.removed + rep.kept + rep.failed == 0:
        print("nothing left on the machine by this task")
    verb = "removed" if args["remove"] else "to remove"
    print(f"summary  {rep.removed} {verb}, {rep.kept} kept or to archive, {rep.failed} failed")
    return 1 if rep.failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

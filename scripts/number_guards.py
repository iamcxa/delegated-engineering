#!/usr/bin/env python3
"""Refuse candidates that change an applied migration or take a number another task holds, and reserve numbers per task.

check   exit 0 clean, 1 findings, 2 misconfiguration. Rules: R1 a migration present at the merge-base is
        modified or deleted; R2 the same against every 'Applied at: <env> <sha>' commit; R3 an added migration
        number is not above the base tip's highest; R4 an added migration or ADR number is not in the task's
        'Migration:' / 'ADR:' lines; R5 an added ADR number exists on the base tip; R6 a task whose frontmatter says
        'profile: poc' differs from the merge-base anywhere under the migrations directory; R7 (only under
        'migrations-path: none') the candidate adds a file named NNNN_name.sql anywhere; R8 an added ADR
        number absent from the base tip is held by another live task.
        'migrations-path: none' declares that the repository has no migration files: R1 to R3 and R6 are skipped,
        the ADR rules R4, R5 and R8 still run, and a db task is no longer exit 2.
reserve prints 'Migration: NNNN' or 'ADR: NNNN' (one above the base tip and every other live task, never
        filling a gap); a task that already holds a line gets it back. One number per kind per task.
An unreachable records remote exits 2.
Holders: live cards in workflow state folders and spacedock-state/* refs from a records clone's origin.
        Exclude the checked task in both places.
Limits: only files named NNNN_name.sql count as migrations, so meta/_journal.json and snapshots are not checked (R6 does check them);
a deploy nobody recorded as 'Applied at:' is not detected; run 'git -C <repo> fetch' first, the base tip is what is local.
Task lines are read from the task's '## Number guards' section.
"""
import argparse
import posixpath
import re
import subprocess
import sys
from pathlib import Path
from typing import Callable, Literal, NamedTuple, Optional, Protocol, TypedDict, Union, cast

MIGRATION = re.compile(r"^(\d+)_.+\.sql$")
ADR = re.compile(r"^(\d{4})-.+\.md$")
NO_MIGRATIONS = "none"
Kind = Literal["migration", "adr"]
MIGRATION_KIND: Literal["migration"] = "migration"
ADR_KIND: Literal["adr"] = "adr"
KINDS: dict[Kind, tuple[str, re.Pattern[str]]] = {MIGRATION_KIND: ("Migration", MIGRATION), ADR_KIND: ("ADR", ADR)}
AppliedCommit = NamedTuple("AppliedCommit", [("environment", str), ("commit", str)])
TaskFacts = TypedDict("TaskFacts", {"migration": set[int], "adr": set[int], "applied": list[AppliedCommit], "poc": bool, "surfaces": set[str]})
Holders = TypedDict("Holders", {"migration": dict[int, str], "adr": dict[int, str]})
Settings = TypedDict("Settings", {"migrations": Optional[str], "adr": str, "base": str, "state": Optional[str], "state_branch": Optional[str]})


class CommonArgs(Protocol):
    repo: str
    workflow_dir: Optional[str]
    base: Optional[str]
    migrations_path: Optional[str]
    adr_path: Optional[str]
    command: Literal["check", "reserve"]


class ParsedArgs(CommonArgs, Protocol):
    task: Optional[str]


class CheckArgs(CommonArgs, Protocol):
    task: Optional[str]
    head: str
    applied_ref: list[str]


class ReserveArgs(CommonArgs, Protocol):
    task: str
    kind: Kind
    state_dir: Optional[str]


class Misconfigured(Exception):
    pass


def git(repo: Union[str, Path], *args: str) -> str:
    done = subprocess.run(["git", "-C", repo, *args], capture_output=True, text=True)
    if done.returncode:
        raise Misconfigured(f"git {' '.join(args)}: {done.stderr.strip()}")
    return done.stdout


def resolve(repo: str, ref: str, what: str = "ref") -> str:
    done = subprocess.run(["git", "-C", repo, "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}"],
                          capture_output=True, text=True)
    if done.returncode:
        raise Misconfigured(f"cannot resolve {what} '{ref}' in {repo}")
    return done.stdout.strip()


def frontmatter(readme: Path) -> dict[str, str]:
    if not readme.is_file():
        raise Misconfigured(f"no workflow README at {readme}")
    return frontmatter_text(readme.read_text())


def frontmatter_text(text: str) -> dict[str, str]:
    lines = text.split("\n")
    found = {}
    for line in lines[1:] if lines[0] == "---" else []:
        if line == "---":
            break
        match = re.match(r"^([\w-]+):[ \t]*(.*?)[ \t]*$", line)
        if match:
            found[match.group(1)] = match.group(2).strip("'\"")
    return found


def task_facts(path: str) -> TaskFacts:
    task = Path(path)
    if not task.is_file():
        raise Misconfigured(f"task file {task} does not exist")
    return task_facts_text(task.read_text(errors="replace"))


def task_facts_text(text: str) -> TaskFacts:
    section = re.search(r"^## Number guards[ \t]*\n(.*?)(?=^## |\Z)", text, re.M | re.S)
    body = section.group(1) if section else ""
    surfaces = re.search(r"^Surfaces:(.*)$", text, re.M)
    applied: list[tuple[str, str]] = re.findall(r"^Applied at:[ \t]*(\S+)[ \t]+([0-9a-f]{7,40})[ \t]*$", body, re.M)
    return {
        "migration": {int(n) for n in re.findall(r"^Migration:[ \t]*(\d+)[ \t]*$", body, re.M)},
        "adr": {int(n) for n in re.findall(r"^ADR:[ \t]*(\d+)[ \t]*$", body, re.M)},
        "applied": [AppliedCommit(environment=env, commit=sha) for env, sha in applied],
        "poc": frontmatter_text(text).get("profile") == "poc",
        "surfaces": set(re.split(r"[\s,]+", surfaces.group(1).strip())) if surfaces else set(),
    }


def numbered(repo: str, ref: str, directory: str, pattern: re.Pattern[str]) -> dict[int, list[str]]:
    found: dict[int, list[str]] = {}
    for path in git(repo, "ls-tree", "--name-only", ref, directory.rstrip("/") + "/").splitlines():
        match = pattern.match(posixpath.basename(path))
        if match:
            found.setdefault(int(match.group(1)), []).append(posixpath.basename(path))
    return found


def added_changed(repo: str, old: str, new: str, directory: str, pattern: re.Pattern[str]) -> tuple[list[tuple[str, str]], list[tuple[str, str]]]:
    """Return (added files, files present at old and modified or deleted at new) among numbered files in directory."""
    added: list[tuple[str, str]] = []
    touched: list[tuple[str, str]] = []
    out = git(repo, "diff", "--name-status", "--no-renames", old, new, "--", directory.rstrip("/") + "/")
    for line in out.splitlines():
        status, path = line.split("\t", 1)
        if posixpath.dirname(path) != directory.rstrip("/") or not pattern.match(posixpath.basename(path)):
            continue
        (added if status == "A" else touched).append((status, path))
    return added, touched


def settings(args: Union[CheckArgs, ReserveArgs]) -> Settings:
    cfg = frontmatter(Path(args.workflow_dir) / "README.md") if args.workflow_dir else {}
    base = args.base
    if not base and cfg.get("trunk"):
        remote = f"origin/{cfg['trunk']}"
        base = remote if subprocess.run(["git", "-C", args.repo, "rev-parse", "--verify", "--quiet", remote],
                                        capture_output=True).returncode == 0 else cfg["trunk"]
    if not base:
        raise Misconfigured("no base: pass --base, or --workflow-dir whose README declares trunk:")
    state = cfg.get("state")
    if state == "$inline":
        state = "."
    return {
        "migrations": args.migrations_path or cfg.get("migrations-path"),
        "adr": args.adr_path or cfg.get("adr-path") or "docs/adr",
        "base": base,
        "state": cast(Optional[str], getattr(args, "state_dir", None)) or (state and str(Path(cast(str, args.workflow_dir)) / state)),
        "state_branch": cfg.get("state-branch") or (
            f"spacedock-state/{Path(args.workflow_dir).resolve().name}" if args.workflow_dir else None),
    }


def reservation_holders(args: Union[CheckArgs, ReserveArgs], cfg: Settings) -> Holders:
    holders: Holders = {"migration": {}, "adr": {}}

    def add(text: str, source: str) -> None:
        facts = task_facts_text(text)
        for kind in KINDS:
            for number in facts[kind]:
                holders[kind].setdefault(number, source)

    state = Path(cfg["state"]).resolve() if cfg["state"] else None
    task = Path(args.task).resolve() if args.task else None
    folders: dict[Path, Optional[str]] = {}
    if args.workflow_dir:
        workflow = Path(args.workflow_dir).resolve()
        for folder in sorted(workflow.parent.glob("*/.spacedock-state")):
            if folder.is_dir():
                folders[folder.resolve()] = f"spacedock-state/{folder.parent.name}"
    if state:
        folders[state] = cfg["state_branch"]
    records = None
    own_remote = None
    for folder, branch in folders.items():
        for sibling in sorted([*folder.glob("*.md"), *folder.glob("*/index.md")]):
            relative = sibling.relative_to(folder)
            if relative.parts[0] == "_archive" or not sibling.is_file():
                continue
            if sibling.resolve() == task:
                own_remote = (branch, relative.as_posix())
            else:
                add(sibling.read_text(errors="replace"), str(sibling))
        # A plain folder inherits the enclosing code checkout's origin.
        if (folder / ".git").is_dir() and subprocess.run(
                ["git", "-C", folder, "remote", "get-url", "origin"], capture_output=True).returncode == 0:
            records = folder
    if records is None:
        if state and not state.is_dir():
            raise Misconfigured(f"missing state folder {state}; clone the records repository under the workflow")
        if args.command == "reserve":
            print("warning: no records clone with origin; checking local workflow cards only", file=sys.stderr)
        return holders
    git(records, "fetch", "--quiet", "--prune", "origin",
        "+refs/heads/spacedock-state/*:refs/remotes/origin/spacedock-state/*")
    for ref in git(records, "for-each-ref", "--format=%(refname:short)",
                   "refs/remotes/origin/spacedock-state/").splitlines():
        for path in git(records, "ls-tree", "-r", "--name-only", ref).splitlines():
            if path.startswith("_archive/") or (ref.removeprefix("origin/"), path) == own_remote:
                continue
            if (path.endswith(".md") and "/" not in path or
                    path.endswith("/index.md") and path.count("/") == 1):
                add(git(records, "show", f"{ref}:{path}"), f"{ref}:{path}")
    return holders


def require_migrations(repo: str, base: str, directory: str) -> dict[int, list[str]]:
    files = numbered(repo, base, directory, MIGRATION)
    if not files:
        raise Misconfigured(f"no migration file matching NNNN_name.sql under '{directory}' at {base} "
                            "(the path is absent there or holds none)")
    return files


def check(args: CheckArgs) -> int:
    repo, cfg = args.repo, settings(args)
    facts = task_facts(args.task) if args.task else None
    directory = cfg["migrations"]
    declared_none = directory == NO_MIGRATIONS
    if declared_none:
        directory = None
    if not directory and not declared_none and facts and "db" in facts["surfaces"]:
        raise Misconfigured("task has Surfaces: db but no migrations-path is declared "
                            "(set migrations-path: <directory> in the workflow README, or migrations-path: none "
                            "when the repository has no migration files)")
    base, head = resolve(repo, cfg["base"], "base"), resolve(repo, args.head, "head")
    merge_base = git(repo, "merge-base", base, head).strip()
    applied = [AppliedCommit(environment="cli", commit=ref) for ref in args.applied_ref] + (facts["applied"] if facts else [])
    resolved = [(env, ref, resolve(repo, ref, f"applied commit ({env})")) for env, ref in applied]
    out: list[str] = []

    def fail(rule: str, path: str, reason: str) -> None:
        out.append(f"FAIL {rule}: {path}: {reason}")

    if directory:
        base_numbers = require_migrations(repo, base, directory)
        added, touched = added_changed(repo, merge_base, head, directory, MIGRATION)
        for status, path in touched:
            fail("R1", path, f"{status} since the merge-base; a migration on the base branch must not change, "
                 "revert it and add a new migration")
        for env, ref, sha in resolved:
            for status, path in added_changed(repo, sha, head, directory, MIGRATION)[1]:
                fail("R2", path, f"{status} since {sha[:12]}, applied at {env}; revert it and add a new migration")
        top = max(base_numbers)
        for _, path in added:
            number = int(cast(re.Match[str], MIGRATION.match(posixpath.basename(path))).group(1))
            if number in base_numbers:
                fail("R3", path, f"base already has {number:04d} ({base_numbers[number][0]})")
            elif number < top:
                fail("R3", path, f"number {number:04d} is not above the base maximum {top:04d}")
            if facts is not None and number not in facts[MIGRATION_KIND]:
                fail("R4", path, f"number {number:04d} is not in the task's Migration: lines")
        if facts and facts["poc"]:
            for line in git(repo, "diff", "--name-status", "--no-renames", merge_base, head,
                            "--", directory.rstrip("/") + "/").splitlines():
                status, path = line.split("\t", 1)
                fail("R6", path, f"{status} under the migrations directory; a POC task changes none of it")
    else:
        out.append("migration guard skipped: README declares migrations-path: none" if declared_none
                   else "migration guard skipped: no migrations-path declared")
        if declared_none:
            for line in git(repo, "diff", "--name-status", "--no-renames", merge_base, head).splitlines():
                status, path = line.split("\t", 1)
                if status == "A" and MIGRATION.match(posixpath.basename(path)):
                    fail("R7", path, "added, but the README declares migrations-path: none")
    adr_base = numbered(repo, base, cfg["adr"], ADR)
    holders = reservation_holders(args, cfg)[ADR_KIND]
    if not args.workflow_dir:
        out.append("R8 skipped: no --workflow-dir")
    for _, path in added_changed(repo, merge_base, head, cfg["adr"], ADR)[0]:
        number = int(cast(re.Match[str], ADR.match(posixpath.basename(path))).group(1))
        if number in adr_base:
            fail("R5", path, f"base already has {number:04d} ({adr_base[number][0]})")
        elif number in holders:
            fail("R8", path, f"{number:04d} is held by {holders[number]}; "
                 "delete this task's ADR: line, run reserve again and renumber")
        if facts is not None and number not in facts[ADR_KIND]:
            fail("R4", path, f"number {number:04d} is not in the task's ADR: lines")
    if facts is None:
        out.append("R4 skipped: no --task given")
    failed = any(line.startswith("FAIL") for line in out)
    print("\n".join(out + ([] if failed else ["PASS: no findings"])))
    print(f"base {base[:12]} head {head[:12]} merge-base {merge_base[:12]}")
    return 1 if failed else 0


def reserve(args: ReserveArgs) -> int:
    repo, cfg = args.repo, settings(args)
    label, pattern = KINDS[args.kind]
    facts = task_facts(args.task)
    holders = reservation_holders(args, cfg)
    if facts[args.kind]:
        for number in sorted(facts[args.kind]):
            print(f"{label}: {number:04d}")
        return 0
    if not cfg["state"]:
        raise Misconfigured("no state directory: pass --state-dir, or --workflow-dir whose README declares state:")
    if args.kind == MIGRATION_KIND:
        if not cfg["migrations"] or cfg["migrations"] == NO_MIGRATIONS:
            raise Misconfigured("no migrations-path directory declared, so there is no migration number to reserve "
                                "(pass --migrations-path or set it in the workflow README)")
        files = require_migrations(repo, resolve(repo, cfg["base"], "base"), cfg["migrations"])
        width = max(4, *(len(name.split("_")[0]) for names in files.values() for name in names))
    else:
        files = numbered(repo, resolve(repo, cfg["base"], "base"), cfg["adr"], pattern)
        width = 4
    taken = set(files) | set(holders[args.kind])
    print(f"{label}: {max(taken, default=0) + 1:0{width}d}")
    return 0


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    for name, handler in (("check", check), ("reserve", reserve)):
        cmd = sub.add_parser(name)
        cmd.set_defaults(handler=handler)
        cmd.add_argument("--repo", default=".")
        cmd.add_argument("--workflow-dir", help="workflow directory whose README supplies trunk, migrations-path, adr-path, state")
        cmd.add_argument("--base", help="base ref; default origin/<trunk>, else <trunk>")
        cmd.add_argument("--migrations-path")
        cmd.add_argument("--adr-path")
        cmd.add_argument("--task", help="task file holding the '## Number guards' section")
    sub.choices["check"].add_argument("--head", default="HEAD")
    sub.choices["check"].add_argument("--applied-ref", action="append", default=[])
    sub.choices["reserve"].add_argument("--kind", choices=KINDS, required=True)
    sub.choices["reserve"].add_argument("--state-dir")
    args = parser.parse_args(argv)
    parsed = cast(ParsedArgs, args)
    if parsed.command == "reserve" and not parsed.task:
        parser.error("reserve needs --task")
    try:
        return cast(Callable[[argparse.Namespace], int], args.handler)(args)
    except Misconfigured as error:
        print(f"number_guards: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())

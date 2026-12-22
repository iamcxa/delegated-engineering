"""Close an anchored development task in the project's records."""
import argparse
import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path, PurePosixPath

from de_map_sync import map_sync
from de_spacedock import binary


def practice_fields(text):
    from learn import prose_lines, sections

    next_time = [body for title, body in sections(prose_lines(text)) if title == "Next time"]
    lines = next_time[0] if len(next_time) == 1 else []
    def declarations(name):
        return [line for line in lines if re.match(rf"^\s*(?:[-*]\s+)?{name}\s*:", line)]

    entries = declarations("Practice")
    again = declarations("Again")
    changes = declarations("Change")

    def sentence(value):
        return (value.isascii() and len(value) <= 300
                and re.fullmatch(r"[A-Za-z][^\r\n<>`\"]*\.", value)
                and not re.search(r"[.!?]\s+\S", value[:-1]))

    if len(entries) != 1 or not entries[0].startswith("Practice: "):
        raise ValueError("Under ## Next time write exactly one Practice: <English sentence> or Practice: none | <why>")
    line = entries[0][len("Practice: "):]
    if re.fullmatch(r"none \| \S.*", line):
        line = None
    elif not sentence(line):
        raise ValueError("Practice: must be one English sentence or none | <why>")
    if again and (len(again) != 1 or not again[0].startswith("Again: ") or not sentence(again[0][7:])):
        raise ValueError("Again: must name one earlier practice line exactly")
    change = None
    if again:
        if len(changes) != 1 or lines.index(changes[0]) < lines.index(again[0]):
            raise ValueError("After Again: write exactly one Change: <repository path> | <the exact edit>")
        match = re.fullmatch(r"Change: (.+?) \| (\S.*)", changes[0])
        if not match:
            raise ValueError("Change: must name the repository path | the exact edit")
        path, edit = match.groups()
        relative = PurePosixPath(path)
        if (relative.is_absolute() or ".." in relative.parts or not relative.parts
                or path != relative.as_posix() or path != path.strip() or "\\" in path):
            raise ValueError("Change: must use a repository-relative path")
        change = (path, edit)
    elif changes:
        raise ValueError("Change: requires Again: naming the earlier practice line")
    return line, again[0][7:] if again else None, change


def earlier_tasks(dev, slug, line):
    from learn import anchors_at, git

    found = []
    for other, name in anchors_at(dev).items():
        if other == slug:
            continue
        try:
            earlier, _, _ = practice_fields(git(dev, "show", f"HEAD:./{name}"))
        except ValueError:
            continue
        if earlier == line:
            found.append(other)
    if not found:
        raise ValueError("Again: has no earlier committed anchor with that exact Practice: line")
    return sorted(found)


def proposal_record(learn_dir, line, tasks, change):
    from learn import field, front

    slug = "practice-" + hashlib.sha256(line.encode()).hexdigest()[:16]
    path = learn_dir / f"{slug}.md"
    refs = {f"dev/{task}" for task in tasks}
    target, edit = change
    owner = target in ("PROTOCOL.md", "scripts/learn.py", "hooks", "workflows/learn") or target.startswith(("hooks/", "workflows/learn/"))
    specification = f"Path: {target}\nEdit: {edit}\nEarlier practice: {line}"
    if owner:
        specification += "\n\nPROTOCOL 11: goes to the owner in a Question. No council."
    archived = learn_dir / "_archive" / path.name
    if not path.exists() and archived.exists():
        raise ValueError(f"The proposal {archived} is archived. Remove Again: and Change: from the anchor, describe the repeat under ## Friction, commit the anchor and close again; the learning workflow can reopen the proposal.")
    if path.exists():
        text = path.read_text()
        if field(front(path), "status") != "proposed":
            raise ValueError(f"The proposal {path} is past proposed. Remove Again: and Change: from the anchor, describe the repeat under ## Friction, commit the anchor and close again; the learning workflow can reopen the proposal.")
        field_value = field(front(path), "rests_on")
        refs.update(json.loads(field_value))
        if not all(record in text.splitlines() for record in specification.splitlines() if record):
            records = dict(row.split(": ", 1) for row in text.splitlines()
                           if row.startswith(("Path: ", "Edit: ")))
            raise ValueError(f"The proposal {path} has a different edit. Copy this line into the anchor, commit it and close again: Change: {records['Path']} | {records['Edit']}")
        updated = re.sub(r"^rests_on:.*$", "rests_on: " + json.dumps(sorted(refs)), text, count=1, flags=re.M)
        return slug, path, updated
    else:
        text = f"""---
title: Repeated project practice
status: proposed
rests_on: {json.dumps(sorted(refs))}
expects:
after:
---
## Change

{specification}
"""
        return slug, path, text


def write_proposal(root, record):
    slug, path, text = record
    if path.exists():
        if path.read_text() != text:
            path.write_text(text)
    else:
        subprocess.run([binary(), "new", slug, "--workflow-dir", "docs/learn"],
                       input=text, text=True, cwd=root, check=True)
    subprocess.run([binary(), "state", "commit", slug, "--workflow-dir", "docs/learn"],
                   cwd=root, check=True)


def commit_map(plan, path):
    def run(*args):
        return subprocess.run(["git", "-C", str(plan), *args], check=True)

    relative = str(path.relative_to(plan))
    run("add", "--", relative)
    changed = subprocess.run(["git", "-C", str(plan), "diff", "--cached", "--quiet", "--", relative]).returncode
    if changed == 1:
        run("commit", "-m", "Record task slice state", "--", relative)
    elif changed:
        raise ValueError("Cannot read the map's staged changes")
    # Push even if the map was already committed: a prior push may have failed.
    remotes = subprocess.check_output(["git", "-C", str(plan), "remote"], text=True).splitlines()
    if "origin" in remotes:
        branch = subprocess.check_output(["git", "-C", str(plan), "branch", "--show-current"], text=True).strip()
        if not branch:
            raise ValueError("Plan records need a branch before pushing the map")
        run("push", "origin", branch)
    elif remotes:
        raise ValueError("Plan records need an origin remote to push the map")


def close(plugin_root, args):
    parser = argparse.ArgumentParser(prog="de close")
    parser.add_argument("slug")
    parser.add_argument("--service")
    options = parser.parse_args(args)
    slug = options.slug
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*", slug):
        raise ValueError("expected a task slug")
    sys.path.insert(0, str(plugin_root / "scripts"))
    from learn import anchor_missing, field, front, git, main_root
    from state_root import resolve
    import practice

    top = git(Path.cwd(), "rev-parse", "--show-toplevel")
    if not top:
        raise ValueError("Run de close from the project checkout")
    root = main_root(Path(top))
    dev, _ = resolve(root, "docs/dev", "de close")
    card = next((p for p in (dev / f"{slug}.md", dev / slug / "index.md") if p.is_file()), None)
    if not card:
        if any(p.is_file() for p in (dev / "_archive" / f"{slug}.md", dev / "_archive" / slug / "index.md")):
            print("Already archived.")
            return 0
        raise ValueError(f"Cannot find task {slug}")
    if field(front(card), "status") != "learn":
        raise ValueError("Task must be at learn")
    problem = anchor_missing(f"docs/dev/{slug}", dev, slug, True)
    if problem:
        raise ValueError(problem)
    anchor = dev / slug / "learning.md"
    committed = git(dev, "show", f"HEAD:./{slug}/learning.md")
    if not anchor.is_file() or anchor.read_text().strip() != committed:
        raise ValueError(f"Commit {anchor} before closing")
    line, again, change = practice_fields(committed)
    # Resolve the earlier task before any effects.
    if again:
        previous = earlier_tasks(dev, slug, again)
        learn_dir, _ = resolve(root, "docs/learn", "de close")
        record = proposal_record(learn_dir, again, [*previous, slug], change)
    if line:
        practice.append_line(practice.common_directory(root), f"close:{slug}", line)
    if again:
        write_proposal(root, record)
    if re.search(r"^map:", front(card), re.M):
        plan, _ = resolve(root, "docs/plan", "de close")
        map_path = plan / "blueprint/map.json"
        sync_args = ["--map", str(map_path), "--cards", str(dev),
                     "--task", slug, "--apply"]
        if options.service:
            sync_args += ["--service", options.service]
        code = map_sync(plugin_root, sync_args)
        if code:
            return code
        commit_map(plan, map_path)
    code = subprocess.run([binary(), "merge", "guard", slug, "--verdict", "passed",
                           "--workflow-dir", "docs/dev"], cwd=root).returncode
    archived = any(p.is_file() for p in (dev / "_archive" / f"{slug}.md",
                                         dev / "_archive" / slug / "index.md"))
    if not archived:
        print(f"After correcting the guard refusal, rerun de close {slug}.", file=sys.stderr)
    return code or (0 if archived else 1)

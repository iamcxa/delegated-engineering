#!/usr/bin/env python3
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import re
from shutil import which
import subprocess
import sys
from tempfile import TemporaryDirectory


def run(*args, cwd=None, env=None):
    return subprocess.run(args, cwd=cwd, env=env, capture_output=True, check=True).stdout


def git(folder, *args):
    return run("git", "-C", str(folder), *args)


def registered_tree(root, value):
    if not isinstance(value, str) or not value or os.path.isabs(value) or ".." in Path(value).parts:
        return None
    base = Path(root).resolve()
    tree = (base / value).resolve()
    if tree != base and base not in tree.parents:
        return None
    try:
        listing = run("git", "-c", "core.fsmonitor=false", "-C", str(base), "worktree", "list", "--porcelain").decode()
    except subprocess.CalledProcessError:
        return None
    for line in listing.splitlines():
        if line.startswith("worktree ") and Path(line[9:]).resolve() == tree:
            return tree if tree.is_dir() else None
    return None


def scalar(value):
    value = value.strip()
    quoted = re.match(r"""^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")""", value)
    if quoted:
        value = quoted[0]
        return (value[1:-1].replace("''", "'") if value.startswith("'")
                else value[1:-1].replace(r'\"', '"')) or None
    value = re.split(r'(^|\s)#', value, maxsplit=1)[0].strip()
    return value if value not in ("", "~", "null") else None


def split_frontmatter(text):
    """Frontmatter as Spacedock finds it: after an optional byte-order mark and empty lines a line of exactly three
    dashes opens it, and the first later line that starts with three dashes or three dots followed by a space, a tab
    or the line end closes it. None when there is no complete block. Given bytes, only the lines up to the close are
    decoded, so a damaged byte in the body does not matter."""
    block, opened = [], False
    pieces = re.findall(rb"[^\n]*\n|[^\n]+", text) if isinstance(text, bytes) else re.findall(r"[^\n]*\n|[^\n]+", text)
    for number, piece in enumerate(pieces):
        line = piece.decode("utf-8") if isinstance(piece, bytes) else piece
        bare = line.rstrip("\r\n")
        if number == 0 and bare.startswith("\ufeff"):
            bare = bare[1:]
        if not opened:
            if bare == "":
                continue
            if bare != "---":
                return None
            opened = True
        elif re.match(r"(?:---|\.\.\.)(?:[ \t]|$)", bare):
            return "".join(block).rstrip("\r\n")
        else:
            block.append(line)
    return None


def card(text):
    block = split_frontmatter(text)
    if block is None:
        return None
    fields = {}
    for name, value in re.findall(r"^([\w-]+):[ \t]*(.*)$", block, re.M):
        fields[name] = scalar(value)
    if re.search(r"^[\"']?waiting[\"']?[ \t]*:", block, re.M):
        fields["@waiting"] = "1"
    gates = re.search(r"^gates:[^\n]*\n((?:[ \t]+[^\n]*\n?)*)", block, re.M)
    attempts, decisions = [], []
    if gates:
        record, record_depth, attempt, attempt_row = [None], None, None, None
        for line in gates[1].splitlines():
            item = re.match(r"^( +)(- )?([\w-]+):\s*(.*)$", line)
            if not item:
                continue
            indent, dash, key, value = item.groups()
            depth = len(indent) + len(dash or "")
            value = scalar(value)
            if dash and key == "id" and value and value.startswith("gate:"):
                record, record_depth, attempt = [None], depth, None
            elif dash and key == "id" and value and value.startswith("gate-attempt:"):
                attempt, attempt_row = depth, [value, None, record]
                attempts.append(attempt_row)
            elif key == "stage" and attempt == depth:
                attempt_row[1] = value
            elif key == "stage" and record_depth == depth:
                record[0] = value
            elif key == "decision" and value:
                decisions.append((attempt_row[0] if attempt is not None else None, value))
    question = re.search(r"^## Question\s*\n(.*?)(?=^## |\Z)", text, re.M | re.S)
    body = re.sub(r"^[ \t]*(\x60{3,}|~{3,}).*?^[ \t]*\1[^\n]*", "", question[1], flags=re.M | re.S) if question else ""
    options = re.findall(r"^[ \t]*[-*][ \t]+(?:\*\*)?([A-Z])[.)](?:\*\*)?[ \t]*(.+)$", body, re.M)
    return fields, [(key, stage or record[0]) for key, stage, record in attempts], decisions, [
        [key, label.strip()] for key, label in options
    ]


def discover(page, spacedock, env, types_only):
    try:
        result = json.loads(run(spacedock, "status", "--boot", "--json", "--workflow-dir", str(page),
                                cwd=page, env=env))
        return Path(result["entity_dir"])
    except subprocess.CalledProcessError as error:
        if types_only:
            try:
                if json.loads(error.stdout).get("error") == "state-checkout-missing":
                    return page
            except (ValueError, AttributeError):
                pass
    except (OSError, ValueError, KeyError, TypeError):
        pass
    print(f"Timeline: {page.name} workflow unavailable", file=sys.stderr)
    return None


READ_DEFINITIONS = """
safe_load = Psych.method(:safe_load)
classes = [Date, Time, Symbol]
keywords = safe_load.parameters.include?([:key, :permitted_classes])
puts "[" + JSON.parse(STDIN.read).map { |yaml|
  begin
    page = if keywords
      safe_load.call(yaml, permitted_classes: classes, aliases: true)
    else
      safe_load.call(yaml, classes, [], true)
    end
    JSON.generate(page)
  rescue Psych::Exception, JSON::GeneratorError
    "null"
  end
}.join(",") + "]"
"""


def definition_id(raw):
    return sha256(b"blob %d\0" % len(raw) + raw).hexdigest() if raw is not None else None


def definitions(raw_pages, ruby, cached):
    parsed, missing = {}, {}
    for raw in raw_pages:
        key = definition_id(raw)
        if key is None:
            continue
        if key in cached:
            parsed[key] = cached[key]
        elif key not in missing:
            try:
                frontmatter = split_frontmatter(raw)
            except UnicodeDecodeError:
                frontmatter = None
            if frontmatter is not None:
                missing[key] = frontmatter
    if ruby and missing:
        try:
            output = subprocess.run([ruby, "-rpsych", "-rdate", "-rjson", "-e", READ_DEFINITIONS],
                                    input=json.dumps(list(missing.values())).encode(), capture_output=True,
                                    check=True).stdout
            for key, page in zip(missing, json.loads(output)):
                try:
                    states = page["stages"]["states"]
                    parsed[key] = ([{**{k: state[k] for k in ("name", "feedback-to") if isinstance(state.get(k), str)},
                                     **{k: True for k in ("initial", "gate", "terminal") if state.get(k) is True}}
                                    for state in states if isinstance(state.get("name"), str)], page.get("state"))
                except (KeyError, TypeError, AttributeError):
                    parsed[key] = None
        except (OSError, subprocess.CalledProcessError, ValueError):
            pass
    return parsed


def retired_definitions(root, docs):
    try:
        log = git(root, "log", "--first-parent", "--diff-merges=first-parent", "--no-renames", "--diff-filter=D",
                  "--format=%x1e%H", "--name-only", "--relative", "-z", "--", ":(glob)docs/*/README.md")
    except subprocess.CalledProcessError:
        return {}
    retired = {}
    for group in log.split(b"\x1e")[1:]:
        ref, *paths = group.split(b"\0")
        for raw in paths:
            path = Path(os.fsdecode(raw.lstrip(b"\n")))
            if path.name == "README.md" and not (docs / path.parent.name / path.name).is_file():
                retired.setdefault(path.parent.name, f"{ref.decode()}^:./{path}")
    objects = blobs(root, retired.values())
    return {name: objects[ref] for name, ref in retired.items() if ref in objects}


def blobs(folder, names):
    requests = list(dict.fromkeys(names))
    if not requests:
        return {}
    output = subprocess.run(["git", "-C", str(folder), "cat-file", "--batch"],
                            input=b"".join(os.fsencode(name) + b"\n" for name in requests),
                            capture_output=True, check=True).stdout
    offset, result = 0, {}
    for name in requests:
        end = output.index(b"\n", offset)
        head = output[offset:end].split()
        offset = end + 1
        if len(head) == 3 and head[1] == b"blob" and head[2].isdigit():
            size = int(head[2])
            result[name] = output[offset:offset + size]
            offset += size + 1
        elif len(head) == 3 and head[2].isdigit():
            offset += int(head[2]) + 1
    return result


def timestamp(value):
    return datetime.fromisoformat(value).timestamp()


def changed_slugs(paths, relative_dir, workflow):
    slugs = set()
    for index, raw in enumerate(paths.split(b"\0")):
        if index <= 1:
            raw = raw.lstrip(b"\n")
        relative = os.fsdecode(raw).removeprefix(relative_dir)
        if workflow == "learn" and re.fullmatch(r"daily/[0-9]{4}-[0-9]{2}-[0-9]{2}\.md", relative):
            slugs.add(relative.removesuffix(".md"))
            continue
        folder_card = re.fullmatch(r"(?:_archive/)?([^/\r\n]+)/index\.md", relative)
        if folder_card:
            slugs.add(folder_card[1])
            continue
        if not re.fullmatch(r"(?:_archive/)?[^/\r\n]+\.md", relative) or Path(relative).name == "README.md":
            continue
        slugs.add(Path(relative).stem)
    return sorted(slugs)


def changes_in(folder, workflow, day, path, relative_dir):
    bounds = []
    if day:
        start = datetime.combine(day, datetime.min.time()).astimezone()
        end = datetime.combine(day + timedelta(days=1), datetime.min.time()).astimezone()
        bounds = [f"--since={start.isoformat()}", f"--until={end.isoformat()}"]
    log = git(folder, "log", *bounds, "--reverse", "--full-history", "--name-only", "-z", "--no-renames",
              "--no-diff-merges", "--relative", "--format=%x1e%H %P %cI", "--", path)
    changes = []
    names = []
    for group in log.split(b"\x1e")[1:]:
        header, _, paths = group.partition(b"\0")
        ref, *parents, when = header.decode().split()
        parent = parents[0] if parents else None
        if day and not start.timestamp() <= timestamp(when) < end.timestamp():
            continue
        for slug in changed_slugs(paths, relative_dir, workflow):
            locations = ("",) if slug.startswith("daily/") else ("", "_archive/")
            paths = [f"./{relative_dir}{location}{slug}{suffix}" for location in locations for suffix in (".md", "/index.md")]
            before = [f"{parent}:{path}" for path in paths] if parent else []
            after = [f"{ref}:{path}" for path in paths]
            names.extend(before + after)
            changes.append((ref, when, slug, before, after))
    return changes, blobs(folder, names)


def gate_events(emit, old_attempts, old_decisions, attempts, decisions):
    previous = {identity for identity, _ in old_attempts}
    for identity, gate in attempts:
        if identity not in previous:
            emit("asked", gate=gate)
    previous_decisions = set(old_decisions)
    for identity, decision in decisions:
        if (identity, decision) not in previous_decisions:
            emit("answered", gate=dict(attempts).get(identity), decision=decision)


def card_events(workflow, relative_dir, ref, when, slug, oldname, newname, old, new, snapshots):
    events = []
    old_fields, old_attempts, old_decisions, _ = old or ({}, [], [], [])
    fields, attempts, decisions, options = new or ({}, [], [], [])
    key = f"{workflow}/{slug}/{ref}"
    emitted = 0

    def emit(kind, **extra):
        nonlocal emitted
        event = {"id": key if not emitted else f"{key}/{emitted}", "time": when,
                 "workflow": workflow, "card": slug, "event": kind, "ref": ref}
        detail = (fields if new else old_fields).get("title")
        if detail:
            event["detail"] = detail
        event.update({k: v for k, v in extra.items() if v is not None})
        events.append(event)
        emitted += 1

    if new:
        if snapshots is not None:
            snapshots[slug] = (fields, options)
        if not oldname:
            emit("opened")
        elif old and old_fields.get("status") != fields.get("status"):
            emit("stage", **{"from": old_fields.get("status"), "to": fields.get("status")})
        gate_events(emit, old_attempts, old_decisions, attempts, decisions)
        verdict = fields.get("verdict")
        if workflow == "council" and verdict and verdict != old_fields.get("verdict"):
            emit("council-ruled", verdict=verdict, choice=fields.get("choice"))
        def retired(name):
            return name is not None and name.split(":./", 1)[1].startswith(f"{relative_dir}_archive/")

        archived = retired(newname) and not retired(oldname)
        if workflow == "learn":
            if old_fields.get("status") != "closed" and (fields.get("status") == "closed" or archived):
                emit("closed", verdict=verdict)
        elif archived:
            emit("closed")
    elif old and not newname:
        emit("removed")
    return events


def history(folder, workflow, day=None, snapshots=None, path=".", touched=None):
    relative_dir = "" if path == "." else path + "/"
    changes, objects = changes_in(folder, workflow, day, path, relative_dir)
    events, unreadable = [], set()
    for ref, when, slug, before, after in changes:
        oldname = next((name for name in before if name in objects), None)
        newname = next((name for name in after if name in objects), None)
        if slug.startswith("daily/"):
            if newname and not oldname:
                events.append({"id": f"{workflow}/{slug}/{ref}", "time": when, "workflow": workflow,
                               "card": slug, "event": "pass-ran", "ref": ref})
            continue
        if touched is not None:
            touched[slug] = when
        old = card(objects[oldname].decode("utf-8", errors="replace")) if oldname else None
        new = card(objects[newname].decode("utf-8", errors="replace")) if newname else None
        if (oldname and old is None) or (newname and new is None):
            unreadable.add(slug)
        if not old and not new:
            continue
        events.extend(card_events(workflow, relative_dir, ref, when, slug, oldname, newname, old, new, snapshots))
    return sorted(events, key=lambda event: timestamp(event["time"])), len(unreadable)


def card_record(workflow, slug, fields, options, steps, updated):
    return dict(slug=slug, workflow=workflow, steps=steps, options=options, **({"updated": updated} if updated else {}),
                **({"hasWaiting": True} if fields.get("@waiting") else {}), **{
        output: fields[key] for key, output in [
            ("title", "title"), ("asked_by", "askedBy"), ("applied_to", "appliedTo"),
            ("status", "status"), ("verdict", "verdict"), ("choice", "choice"),
            ("pr", "pr"), ("worktree", "worktree"), ("started", "started"), ("completed", "completed"),
            ("owner", "owner")]
        if fields.get(key)
    })


def add_file_details(record, folder, path, committed, root, disk):
    if disk:
        before = committed.get(f"HEAD:./{path}")
        before = card(before.decode("utf-8", errors="replace")) if before is not None else None
        if before:
            record["committedStatus"] = before[0].get("status") or ""
        try:
            record["fileUpdated"] = datetime.fromtimestamp((Path(folder) / path).stat().st_mtime, timezone.utc).isoformat()
        except OSError:
            pass
    if path.startswith("_archive/"):
        record["archived"] = True
    elif disk and root and record.get("worktree"):
        tree = registered_tree(root, record["worktree"])
        if tree:
            try:
                stamp = run("git", "-c", "core.fsmonitor=false", "-C", str(tree), "log", "-1", "--format=%cI", "HEAD").decode().strip()
            except subprocess.CalledProcessError:
                stamp = ""
            if stamp:
                record["treeUpdated"] = stamp


def cards(folder, workflow, root=None, disk=False):
    snapshots, touched = {}, {}
    events, _ = history(folder, workflow, snapshots=snapshots, touched=touched)
    paths = os.fsdecode(git(folder, "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ".")).split("\0")
    paths = [path for path in sorted(set(paths), key=lambda path: (path.startswith("_archive/"), path)) if
             (re.fullmatch(r"(?:_archive/)?[^/\r\n]+\.md", path) and Path(path).name != "README.md"
              or re.fullmatch(r"(?:_archive/)?[^/\r\n]+/index\.md", path))
             and (Path(folder) / path).is_file()]
    committed = blobs(folder, [f"HEAD:./{path}" for path in paths])
    records, unreadable, unreadable_cards = [], 0, []
    by_card = {}
    for event in events:
        by_card.setdefault(event["card"], []).append(event)
    claimed = set()
    for path in paths:
        raw = None if disk else committed.get(f"HEAD:./{path}")
        if raw is None:
            try:
                raw = (Path(folder) / path).read_bytes()
            except OSError:
                unreadable += 1
                unreadable_cards.append({"slug": Path(path).parent.name if path.endswith("/index.md") else Path(path).stem, "reason": "unreadFile"})
                continue
        slug = Path(path).parent.name if path.endswith("/index.md") else Path(path).stem
        if slug in claimed:
            continue
        claimed.add(slug)
        parsed = card(raw.decode("utf-8", errors="replace"))
        if not parsed:
            unreadable += 1
            unreadable_cards.append({"slug": slug, "reason": "noFrontmatter"})
            continue
        fields, _, _, options = parsed
        record = card_record(workflow, slug, fields, options, by_card.get(slug, []), touched.get(slug))
        add_file_details(record, folder, path, committed, root, disk)
        records.append(record)
    for slug, (fields, options) in snapshots.items():
        if slug not in claimed and by_card.get(slug, []) and by_card[slug][-1]["event"] == "removed":
            records.append(dict(**card_record(workflow, slug, fields, options, by_card[slug], touched.get(slug)), removed=True))
    return {"adopted": True, "cards": records, "unreadable": unreadable, "unreadableCards": unreadable_cards}


def mark_returns(events, states):
    order = {state["name"]: index for index, state in enumerate(states)}
    feedback = {state["name"]: state["feedback-to"] for state in states if "feedback-to" in state}
    for event in events:
        if event["event"] == "stage":
            source, target = event.get("from"), event.get("to")
            if source in order and target in order and (order[target] < order[source] or feedback.get(source) == target):
                event["returned"] = True


CARD_WORKFLOWS = ("dev", "review", "plan", "council")


def retired_jobs(pool, retired, docs, parsed, read_history, root):
    retired_reads = []
    for name, raw in retired.items():
        page = docs / name
        definition = parsed.get(definition_id(raw))
        if definition is None:
            print(f"Timeline: {page.name} stage definition unavailable", file=sys.stderr)
            continue
        states, state = definition
        # Boot cannot resolve a removed page. Use its last committed state path, if still present.
        if state:
            if not isinstance(state, str):
                continue
            folder = (page / state).resolve()
            if not folder.is_relative_to(page) or not (folder / ".git").exists():
                continue
            future = pool.submit(read_history, page, folder)
        else:
            future = pool.submit(read_history, page, root, f"docs/{name}")
        retired_reads.append((future, states))
    return retired_reads


def collect(result, args, read, states, workflow_name, unavailable=False):
        result["adopted"] = True
        if args.cards or args.council:
            for card in read.get("cards", []):
                mark_returns(card["steps"], states)
            result["cards"].extend(read.get("cards", []))
            result["unreadable"] += read.get("unreadable", 0)
            if args.cards:
                result["unreadableCards"].extend({"workflow": workflow_name, **entry} for entry in read.get("unreadableCards", []))
            if args.cards and read:
                result["workflows"][workflow_name] = states
        else:
            events = read.get("events", [])
            mark_returns(events, states)
            result["events"].extend(events)
            result["unreadable"] += read.get("unreadable", 0) + int(unavailable and bool(read))


def collect_pages(pages, active, raw_pages, parsed, result, args, types):
    for page, read in zip(pages, active):
        if read is None:
            if args.cards:
                result["adopted"] = True
                result["unreadable"] += 1
                result["unreadableCards"].append({"workflow": page.name, "slug": "", "reason": "noStateCheckout"})
            continue
        definition = parsed.get(definition_id(raw_pages[page]))
        if definition is None:
            print(f"Timeline: {page.name} stage definition unavailable", file=sys.stderr)
        states = definition[0] if definition is not None else []
        if args.command == "types":
            if definition is not None:
                types.append({"workflow": page.name, "states": [
                    {k: v for k, v in state.items() if k in ("name", "feedback-to")} for state in states]})
        else:
            collect(result, args, read, states, page.name, unavailable=definition is None)


def print_result(args, types, result, parsed):
    if args.command == "types":
        if args.json:
            print(json.dumps(types, ensure_ascii=False))
        else:
            for entry in types:
                print(entry["workflow"] + ":", ", ".join(
                    state["name"] + (f' (feedback-to: {state["feedback-to"]})' if "feedback-to" in state else "")
                    for state in entry["states"]))
        return
    if not (args.council or args.cards):
        result["events"].sort(key=lambda event: timestamp(event["time"]))
    if args.definition_cache:
        print(json.dumps({"result": result, "definitions": parsed}, ensure_ascii=False))
    elif args.json or args.council or args.cards:
        print(json.dumps(result, ensure_ascii=False))
    else:
        for event in result["events"]:
            label = event["event"] + (" 退回" if event.get("returned") else "")
            print(event["time"], f'{event["workflow"]}/{event["card"]}', label, event.get("detail", ""))
        print("Only questions recorded on cards are shown.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("command", nargs="?", choices=["types"])
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--day", type=date.fromisoformat)
    mode.add_argument("--council", action="store_true")
    mode.add_argument("--cards", action="store_true")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--definition-cache", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    cached = json.load(sys.stdin) if args.definition_cache else {}
    types_only = args.command == "types"
    if types_only == bool(args.day or args.council or args.cards):
        parser.error("choose one of types, --day or --council")
    root = args.root.resolve()
    docs = root / "docs"
    pages = sorted(page for page in docs.iterdir() if (page / "README.md").is_file()
                   and (not args.council or page.name == "council")
                   and (not args.cards or page.name in CARD_WORKFLOWS)) if docs.is_dir() else []
    ruby = which("ruby")
    if types_only and not ruby:
        parser.exit(1, "Timeline: ruby with Psych is required for types\n")
    listing = args.council or args.cards
    result = {"adopted": False, ("cards" if listing else "events"): [], "unreadable": 0}
    if args.cards:
        result["workflows"] = {}
        result["unreadableCards"] = []
    types, parsed = [], {}

    def read_history(page, folder, path="."):
        try:
            if listing:
                return cards(folder, page.name, root, args.cards)
            events, unreadable = history(folder, page.name, args.day, path=path)
            return {"events": events, "unreadable": unreadable}
        except (subprocess.CalledProcessError, OSError):
            print(f"Timeline: {page.name} history unavailable", file=sys.stderr)
            return {}

    spacedock, git_bin = which("spacedock"), which("git")
    if spacedock and git_bin:
        spacedock = str(Path(spacedock).absolute())
        with TemporaryDirectory(prefix="timeline-boot-") as boot_path, ThreadPoolExecutor(max_workers=6) as pool:
            # Boot also looks up PRs via gh, which does not contribute to entity_dir.
            Path(boot_path, "git").symlink_to(Path(git_bin).absolute())
            env = {**os.environ, "PATH": boot_path}

            def read_live(page):
                folder = discover(page, spacedock, env, types_only)
                if folder is None:
                    return None
                return {} if types_only else read_history(page, folder)

            retired_read = pool.submit(retired_definitions, root, docs) if args.day and ruby else None
            active = pool.map(read_live, pages)
            raw_pages = {}
            for page in pages:
                try:
                    raw_pages[page] = (page / "README.md").read_bytes()
                except OSError:
                    raw_pages[page] = None
            retired = retired_read.result() if retired_read else {}
            parsed = definitions(list(raw_pages.values()) + list(retired.values()), ruby, cached)
            retired_reads = retired_jobs(pool, retired, docs, parsed, read_history, root)
            collect_pages(pages, active, raw_pages, parsed, result, args, types)
            for future, states in retired_reads:
                collect(result, args, future.result(), states, "")
    elif pages:
        print("Timeline: spacedock and git are required", file=sys.stderr)
    print_result(args, types, result, parsed)


if __name__ == "__main__":
    main()

export const timelineSource = String.raw`
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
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


def scalar(value):
    value = value.strip()
    quoted = re.match(r"""^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*")""", value)
    if quoted:
        value = quoted[0]
        return (value[1:-1].replace("''", "'") if value.startswith("'")
                else value[1:-1].replace(r'\"', '"')) or None
    value = re.split(r'(^|\s)#', value, maxsplit=1)[0].strip()
    return value if value not in ("", "~", "null") else None


def card(text):
    block = re.match(r"^---\r?\n(.*?)\r?\n---(?:\r?\n|$)", text, re.S)
    if not block:
        return None
    fields = {}
    for name, value in re.findall(r"^([\w-]+):[ \t]*(.*)$", block[1], re.M):
        fields[name] = scalar(value)
    gates = re.search(r"^gates:[^\n]*\n((?:[ \t]+[^\n]*\n?)*)", block[1], re.M)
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
        return Path(result["definition_dir"]), Path(result["entity_dir"])
    except subprocess.CalledProcessError as error:
        if types_only:
            try:
                if json.loads(error.stdout).get("error") == "state-checkout-missing":
                    return page, None
            except (ValueError, AttributeError):
                pass
    except (OSError, ValueError, KeyError, TypeError):
        pass
    print(f"Timeline: {page.name} workflow unavailable", file=sys.stderr)
    return None


def definition(raw, ruby):
    frontmatter = re.match(rb"^---\r?\n(.*?)\r?\n---(?:\r?\n|$)", raw, re.S)
    if not frontmatter:
        raise ValueError("Missing workflow frontmatter")
    output = subprocess.run([ruby, "-rpsych", "-rjson", "-e",
                             "puts JSON.generate(Psych.safe_load(STDIN.read))"],
                            input=frontmatter[1], capture_output=True, check=True).stdout
    page = json.loads(output)
    states = page["stages"]["states"]
    return ([{key: state[key] for key in ("name", "feedback-to") if isinstance(state.get(key), str)}
             for state in states if isinstance(state.get("name"), str)], page.get("state"))


def retired_definitions(root, docs):
    try:
        log = git(root, "log", "--first-parent", "--diff-merges=first-parent", "--no-renames", "--diff-filter=D",
                  "--format=%x1e%H", "--name-only", "--relative", "-z", "--", ":(glob)docs/*/README.md")
        prefix = os.fsdecode(git(root, "rev-parse", "--show-prefix")).rstrip("\n")
    except subprocess.CalledProcessError:
        return {}
    retired = {}
    for group in log.split(b"\x1e")[1:]:
        ref, *paths = group.split(b"\0")
        for raw in paths:
            path = Path(os.fsdecode(raw.lstrip(b"\n")))
            if path.name == "README.md" and not (docs / path.parent.name / path.name).is_file():
                retired.setdefault(path.parent.name, f"{ref.decode()}^:{prefix}{path}")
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


def history(folder, workflow, day=None, snapshots=None, states=(), path="."):
    prefix = os.fsdecode(git(folder, "rev-parse", "--show-prefix")).rstrip("\n")
    if path != ".":
        prefix += path + "/"
    order = {state["name"]: index for index, state in enumerate(states)}
    feedback = {state["name"]: state["feedback-to"] for state in states if "feedback-to" in state}
    bounds = []
    if day:
        start = datetime.combine(day, datetime.min.time()).astimezone()
        end = datetime.combine(day + timedelta(days=1), datetime.min.time()).astimezone()
        bounds = [f"--since={start.isoformat()}", f"--until={end.isoformat()}"]
    log = git(folder, "log", *bounds, "--reverse", "--full-history", "--name-only", "-z", "--no-renames",
              "--no-diff-merges", "--format=%x1e%H %P %cI", "--", path)
    changes = []
    names = []
    for group in log.split(b"\x1e")[1:]:
        header, _, paths = group.partition(b"\0")
        ref, *parents, when = header.decode().split()
        parent = parents[0] if parents else None
        if day and not start.timestamp() <= timestamp(when) < end.timestamp():
            continue
        slugs = set()
        for index, raw in enumerate(paths.split(b"\0")):
            if index <= 1:
                raw = raw.lstrip(b"\n")
            path = os.fsdecode(raw).removeprefix(prefix)
            if not re.fullmatch(r"(?:_archive/)?[^/\r\n]+\.md", path) or path.endswith("/README.md") or path == "README.md":
                continue
            slugs.add(Path(path).stem)
        for slug in sorted(slugs):
            paths = [prefix + slug + ".md", prefix + "_archive/" + slug + ".md"]
            before = [f"{parent}:{path}" for path in paths] if parent else []
            after = [f"{ref}:{path}" for path in paths]
            names.extend(before + after)
            changes.append((ref, when, slug, before, after))
    objects = blobs(folder, names)
    events, unreadable = [], set()
    for ref, when, slug, before, after in changes:
        oldname = next((name for name in before if name in objects), None)
        newname = next((name for name in after if name in objects), None)
        old = card(objects[oldname].decode("utf-8", errors="replace")) if oldname else None
        new = card(objects[newname].decode("utf-8", errors="replace")) if newname else None
        if (oldname and old is None) or (newname and new is None):
            unreadable.add(slug)
        if not old and not new:
            continue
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
                source, target = old_fields.get("status"), fields.get("status")
                returned = source in order and target in order and (order[target] < order[source] or feedback.get(source) == target)
                emit("stage", **{"from": source, "to": target, "returned": True if returned else None})
            previous = {identity for identity, _ in old_attempts}
            for identity, gate in attempts:
                if identity not in previous:
                    emit("asked", gate=gate)
            previous_decisions = set(old_decisions)
            for identity, decision in decisions:
                if (identity, decision) not in previous_decisions:
                    emit("answered", gate=dict(attempts).get(identity), decision=decision)
            verdict = fields.get("verdict")
            if workflow == "council" and verdict and verdict != old_fields.get("verdict"):
                emit("council-ruled", verdict=verdict, choice=fields.get("choice"))
            if newname == after[1] and (not before or oldname != before[1]):
                emit("closed")
        elif old and not newname:
            emit("removed")
    return sorted(events, key=lambda event: timestamp(event["time"])), len(unreadable)


def council_record(slug, fields, options, steps):
    return dict(slug=slug, steps=steps, options=options, **{
        output: fields[key] for key, output in [
            ("title", "title"), ("asked_by", "askedBy"), ("applied_to", "appliedTo"),
            ("status", "status"), ("verdict", "verdict"), ("choice", "choice")]
        if fields.get(key)
    })


def council(folder, states):
    snapshots = {}
    events, _ = history(folder, "council", snapshots=snapshots, states=states)
    paths = os.fsdecode(git(folder, "ls-tree", "-r", "-z", "--name-only", "HEAD", "--", ".")).split("\0")
    prefix = os.fsdecode(git(folder, "rev-parse", "--show-prefix")).rstrip("\n")
    paths = [path for path in sorted(paths, key=lambda path: path.startswith("_archive/")) if
             re.fullmatch(r"(?:_archive/)?[^/\r\n]+\.md", path) and Path(path).name != "README.md"]
    names = [f"HEAD:{prefix}{path}" for path in paths]
    records, unreadable = [], 0
    by_card = {}
    for event in events:
        by_card.setdefault(event["card"], []).append(event)
    claimed = set()
    for path, raw in blobs(folder, names).items():
        slug = Path(path.removeprefix("HEAD:")).stem
        if slug in claimed:
            continue
        claimed.add(slug)
        parsed = card(raw.decode("utf-8", errors="replace"))
        if not parsed:
            unreadable += 1
            continue
        fields, _, _, options = parsed
        records.append(council_record(slug, fields, options, by_card.get(slug, [])))
    for slug, (fields, options) in snapshots.items():
        if slug not in claimed and by_card.get(slug, []) and by_card[slug][-1]["event"] == "removed":
            records.append(dict(**council_record(slug, fields, options, by_card[slug]), removed=True))
    return {"adopted": True, "cards": records, "unreadable": unreadable}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("command", nargs="?", choices=["types"])
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--day", type=date.fromisoformat)
    mode.add_argument("--council", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    types_only = args.command == "types"
    if types_only == bool(args.day or args.council):
        parser.error("choose one of types, --day or --council")
    root = args.root.resolve()
    docs = root / "docs"
    pages = sorted(page for page in docs.iterdir() if (page / "README.md").is_file()
                   and (not args.council or page.name == "council")) if docs.is_dir() else []
    ruby = which("ruby")
    if types_only and not ruby:
        parser.exit(1, "Timeline: ruby with Psych is required for types\n")
    retired = retired_definitions(root, docs) if args.day and ruby else {}
    result = {"adopted": False, ("cards" if args.council else "events"): [], "unreadable": 0}
    types = []

    def read_page(page, spacedock, env):
        path = "."
        raw = retired.get(page.name)
        if raw is None:
            discovered = discover(page, spacedock, env, types_only)
            if discovered is None:
                return None
            definition_dir, folder = discovered
        states, state, unreadable = [], None, 0
        try:
            if ruby is None:
                raise OSError("Missing ruby")
            states, state = definition(raw if raw is not None else (definition_dir / "README.md").read_bytes(), ruby)
        except (subprocess.CalledProcessError, OSError, ValueError, KeyError, TypeError, AttributeError):
            print(f"Timeline: {page.name} stage definition unavailable", file=sys.stderr)
            if raw is not None or types_only:
                return None
            unreadable = 1
        if types_only:
            return {"workflow": page.name, "states": states}
        if raw is not None:
            # Boot cannot resolve a removed page. Use its last committed state path, if still present.
            if state:
                if not isinstance(state, str):
                    return None
                folder = (page / state).resolve()
                if not folder.is_relative_to(page) or not (folder / ".git").exists():
                    return None
            else:
                folder, path = root, f"docs/{page.name}"
        try:
            if args.council:
                return council(folder, states)
            events, unreadable_cards = history(folder, page.name, args.day, states=states, path=path)
            return {"events": events, "unreadable": unreadable + unreadable_cards}
        except (subprocess.CalledProcessError, OSError):
            print(f"Timeline: {page.name} history unavailable", file=sys.stderr)
            return {}

    if pages or retired:
        spacedock, git_bin = which("spacedock"), which("git")
        if not spacedock or not git_bin:
            print("Timeline: spacedock and git are required", file=sys.stderr)
        else:
            spacedock = str(Path(spacedock).absolute())
            with TemporaryDirectory(prefix="timeline-boot-") as boot_path, ThreadPoolExecutor(max_workers=5) as pool:
                # Boot also looks up PRs via gh, which does not contribute to entity_dir.
                Path(boot_path, "git").symlink_to(Path(git_bin).absolute())
                env = {**os.environ, "PATH": boot_path}
                for read in pool.map(lambda page: read_page(page, spacedock, env),
                                     pages + [docs / name for name in retired]):
                    if read is None:
                        continue
                    if types_only:
                        types.append(read)
                        continue
                    result["adopted"] = True
                    if args.council:
                        result.update(read)
                    else:
                        result["events"].extend(read.get("events", []))
                        result["unreadable"] += read.get("unreadable", 0)
    if types_only:
        if args.json:
            print(json.dumps(types, ensure_ascii=False))
        else:
            for entry in types:
                print(entry["workflow"] + ":", ", ".join(
                    state["name"] + (f' (feedback-to: {state["feedback-to"]})' if "feedback-to" in state else "")
                    for state in entry["states"]))
        return
    if not args.council:
        result["events"].sort(key=lambda event: timestamp(event["time"]))
    if args.json or args.council:
        print(json.dumps(result, ensure_ascii=False))
    else:
        for event in result["events"]:
            label = event["event"] + (" 退回" if event.get("returned") else "")
            print(event["time"], f'{event["workflow"]}/{event["card"]}', label, event.get("detail", ""))
        print("Only questions recorded on cards are shown.")


if __name__ == "__main__":
    main()
`;

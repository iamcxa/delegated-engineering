"""One host-wide sequence of acts. Replay never writes, including when a wait has ended."""
import fcntl
import json
import os
import stat
from collections import Counter, deque
from contextlib import contextmanager
from datetime import date
from pathlib import Path

from de_fleet_boards import read_events, zoned
from de_piece_progress import Progress, released_at

KINDS = {"add", "link", "start", "first", "request", "hand", "pause", "wait", "done", "refused"}
RECOVERY = "Stop writers, keep a private backup and restore a verified complete register or use a compatible de."
PLACES = ("doing", "next", "waiting", "paused", "done")


def location():
    return Path.home() / ".local/state/delegated-engineering/pieces.jsonl"


@contextmanager
def locked(write, path=None):
    path = path or location()
    if write:
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    flags = os.O_RDWR | os.O_APPEND | os.O_CREAT if write else os.O_RDONLY
    try:
        fd = os.open(path, flags | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    except FileNotFoundError:
        if write:
            raise
        yield ()
        return
    with os.fdopen(fd, "r+b" if write else "rb", buffering=0) as stream:
        fcntl.flock(fd, fcntl.LOCK_EX if write else fcntl.LOCK_SH)
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) != 0o600 or info.st_uid != os.getuid():
            raise OSError(f"Check ownership and mode 0600 of {path}")
        yield stream


def append(stream, act, check="de piece list"):
    line = (json.dumps(act, allow_nan=False) + "\n").encode()
    try:
        if stream.write(line) != len(line):
            raise OSError("incomplete write")
        os.fsync(stream.fileno())
    except OSError as error:
        raise OSError(f"Write uncertain ({error}). Check {check} before retrying to avoid a duplicate. {RECOVERY}")


def replay(stream, path, accept, errors, *, skip_damage=False):
    """Dependent acts must stop at damage. Independent links can still be read beyond it."""
    for index, line in enumerate(stream, 1):
        reason = "invalid record"
        try:
            if not line.endswith(b"\n"):
                reason = "cut-off last line"
                raise ValueError
            act = json.loads(line)
            if act["v"] != 1:
                reason = "unsupported version"
                raise ValueError
            accept(act)
        except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
            errors.append(f"{path} line {index}: {reason}. {RECOVERY}")
            if not skip_damage:
                break


def piece(**values):
    return dict(until=None, agreed=None, allowed=None, requested=None, legacy=False, released=None, wait=None, **values)


def move(row, place, at, **changes):
    row.update(place=place, at=at, released=None, wait=None, until=None, agreed=None, allowed=None)
    row.update(changes)


def validate_link(act):
    link = act["link"]
    if act["kind"] == "link" and (not link or act["place"] not in PLACES):
        raise ValueError("invalid link")
    if link is not None:
        zoned(link["run"])
        if not isinstance(link["board"], str) or not isinstance(link["ticket"], (str, type(None))):
            raise ValueError("invalid link")
    if act["kind"] == "add" and not all(isinstance(act[k], str) for k in ("owner", "title")):
        raise ValueError("invalid owner or title")


class Record:
    def __init__(self):
        self.rows, self.owners, self.errors = {}, set(), []
        self.events, self.cut = deque(maxlen=200), False
        self.front, self.used = {}, set()

    def read(self, stream):
        def accept(act):
            if act["kind"] in KINDS:
                self.validate(act)
                self.apply(act)

        replay(stream, location(), accept, self.errors)

    def validate(self, act):
        """Stop at damage before it can change a row or break a later read."""
        kind = act["kind"]
        if not all(isinstance(act[k], str) and act[k] for k in ("id", "at", "by")):
            raise ValueError("missing identity")
        if kind in ("add", "link"):
            validate_link(act)
        if kind == "wait":
            target = act["wait"]
            if "question" in target:
                zoned(target["asked"])
                target["question"].rpartition("#")
            elif "piece" in target:
                if target["piece"] not in self.rows:
                    raise ValueError("unknown dependency")
            else:
                date.fromisoformat(target["day"])
        if kind == "pause":
            date.fromisoformat(act["until"])
        if kind == "hand" and (not act["ids"] or not isinstance(act["to"], str)):
            raise ValueError("missing hand-over")

    def head(self, row, at):
        move(row, "next", at)
        self.front[row["id"]] = zoned(at)

    def apply(self, act):
        kind, at, key = act["kind"], act["at"], act["id"]
        zoned(at)
        if kind == "add":
            if key in self.rows or act["place"] not in ("doing", "next") or not act["owner"]:
                raise ValueError("invalid addition")
            self.owners.add(act["owner"])
            self.rows[key] = piece(id=key, title=act["title"], owner=act["owner"], place=act["place"], link=act["link"], at=at)
        elif kind == "hand":
            transferred = [self.rows[k] for k in act["ids"]]
            self.owners.add(act["to"])
            for row in transferred:
                row.update(owner=act["to"], requested=None, at=at)
        elif kind == "refused":
            row = self.rows[key]
            owner = row["owner"]
            running = sum(p["owner"] == owner and p["place"] == "doing" for p in self.rows.values())
            act = {**act, "owner": owner, "at_limit": act["by"] == owner and row["place"] == "next" and running == 2}
        else:
            self.change(self.rows[key], act)
        self.cut |= len(self.events) == self.events.maxlen
        self.events.append(act)

    def change(self, row, act):
        kind, at = act["kind"], act["at"]
        question = act.get("allowed") or act.get("agreed")
        if question:
            self.used.add((question, act["asked"]))
        if kind == "link":
            row["link"] = act["link"]
            if act["place"] == "doing" and row["place"] != "doing":
                move(row, "doing", at)
                self.front.pop(row["id"], None)
        elif kind in ("start", "first"):
            if act.get("swap"):
                self.head(self.rows[act["swap"]], at)
            move(row, "doing", at, allowed=act.get("allowed"), agreed=act.get("agreed"))
            self.front.pop(row["id"], None)
            if kind == "first":
                self.front[row["id"]] = zoned(at)
        elif kind == "wait":
            move(row, "waiting", at, wait=act["wait"])
        elif kind == "pause":
            move(row, "paused", at, until=act["until"], agreed=act["agreed"])
        elif kind == "done":
            move(row, "done", at)
        elif kind == "request":
            row["requested"] = dict(at=at, to=act["owner"])

    def project(self, progress, now, warnings=None):
        for row in self.rows.values():
            wait = {"day": row["until"]} if row["until"] else row["wait"]
            if wait and "question" in wait:
                release = progress.settled(wait)
                if release:
                    self.head(row, release[0])
                    row["released"] = {**wait, "reason": release[1]}
            elif wait:
                at = released_at(wait, self.rows, now)
                if at:
                    self.head(row, at)
        old = [{**piece(), **row, "legacy": True} for row, _ in progress.unlinked(self.rows.values(), warnings=warnings)]
        rows = list(self.rows.values()) + old

        def rank(row):
            front = self.front.get(row["id"])
            return (PLACES.index(row["place"]), row.get("quiet", False) or row["legacy"] and row["place"] == "next",
                    -front.timestamp() if front else zoned(row["at"]).timestamp())

        counts = Counter()
        rows.sort(key=rank)
        for row in rows:
            key = row["owner"], row["place"]
            counts[key] += 1
            row["order"] = counts[key]
        return rows

    def view(self, progress, now):
        warnings = list(progress.warnings)
        pieces = self.project(progress, now, warnings)
        return dict(pieces=pieces, events=list(self.events), cut=self.cut, failed=self.errors, warnings=warnings)


def snapshot(agents, now, events=read_events, prepare=None):
    record = Record()
    try:
        with locked(False) as stream:
            record.read(stream)
    except OSError as error:
        record.errors.append(f"{location()}: {error}. Check the file owner and mode 0600. {RECOVERY}")
    progress = Progress(agents, record.owners, now, events)
    if prepare:
        prepare(progress)
    return record.view(progress, now), [str(p) for p in [location(), *progress.paths]]

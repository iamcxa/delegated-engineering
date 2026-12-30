"""One host-wide sequence of acts. Replay never writes, including when a wait has ended."""
import fcntl
import json
import os
import stat
from collections import Counter, deque
from contextlib import contextmanager
from datetime import date
from pathlib import Path

from de_fleet_boards import zoned
from de_piece_progress import Progress, released_at

KINDS = {"add", "start", "first", "request", "hand", "pause", "wait", "done", "refused"}
PLACES = ("doing", "next", "waiting", "paused", "done")


def location():
    return Path.home() / ".local/state/delegated-engineering/pieces.jsonl"


@contextmanager
def locked(write):
    path = location()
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


def append(stream, act):
    line = (json.dumps(act, allow_nan=False) + "\n").encode()
    if stream.write(line) != len(line):
        raise OSError("Incomplete write. Check the last line before retrying.")
    os.fsync(stream.fileno())


def piece(**values):
    return dict(until=None, agreed=None, allowed=None, requested=None, legacy=False, wait=None, **values)


def move(row, place, at, **changes):
    row.update(place=place, at=at, wait=None, until=None, agreed=None, allowed=None)
    row.update(changes)


class Record:
    def __init__(self):
        self.rows, self.owners, self.errors = {}, set(), []
        self.events, self.cut = deque(maxlen=200), False
        self.front, self.used = {}, set()

    def read(self, stream):
        for index, line in enumerate(stream, 1):
            try:
                if not line.endswith(b"\n"):
                    raise ValueError("cut-off last line")
                act = json.loads(line)
                if act["v"] != 1:
                    raise ValueError(f"unsupported version {act['v']}. Use a compatible de")
                if act["kind"] in KINDS:
                    self.validate(act)
                    self.apply(act)
            except (ValueError, KeyError, TypeError, AttributeError, RecursionError) as error:
                self.errors.append(f"{location()} line {index}: {error}. Check the record before writing.")
                break

    def validate(self, act):
        """Stop at damage before it can change a row or break a later read."""
        kind = act["kind"]
        if not all(isinstance(act[k], str) and act[k] for k in ("id", "at", "by")):
            raise ValueError("missing identity")
        if kind == "add":
            link = act["link"]
            if link is not None:
                zoned(link["run"])
                if not isinstance(link["board"], str) or not isinstance(link["ticket"], (str, type(None))):
                    raise ValueError("invalid link")
            if not isinstance(act["owner"], str) or not isinstance(act["title"], str):
                raise ValueError("invalid owner or title")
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
        elif kind != "refused":
            self.change(self.rows[key], act)
        self.cut |= len(self.events) == self.events.maxlen
        self.events.append(act)

    def change(self, row, act):
        kind, at = act["kind"], act["at"]
        if kind in ("start", "first"):
            if act.get("allowed"):
                self.used.add((act["allowed"], act["asked"]))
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

    def project(self, progress, now):
        for row in self.rows.values():
            wait = {"day": row["until"]} if row["until"] else row["wait"]
            if wait:
                at = released_at(wait, self.rows, progress, now)
                if at:
                    self.head(row, at)
        old = [{**piece(), **row, "legacy": True} for row, _ in progress.unlinked(self.rows.values())]
        rows = list(self.rows.values()) + old

        def rank(row):
            front = self.front.get(row["id"])
            return (PLACES.index(row["place"]), row["legacy"] and row["place"] == "next",
                    -front.timestamp() if front else zoned(row["at"]).timestamp())

        counts = Counter()
        rows.sort(key=rank)
        for row in rows:
            key = row["owner"], row["place"]
            counts[key] += 1
            row["order"] = counts[key]
        return rows

    def view(self, progress, now):
        return dict(pieces=self.project(progress, now), events=list(self.events), cut=self.cut, failed=self.errors + progress.errors)


def snapshot(agents, now):
    record = Record()
    try:
        with locked(False) as stream:
            record.read(stream)
    except OSError as error:
        record.errors.append(f"{location()}: {error}")
    progress = Progress(agents, record.owners)
    return record.view(progress, now), [str(p) for p in [location(), *progress.paths]]

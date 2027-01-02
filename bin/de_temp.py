#!/usr/bin/env python3
"""Scratch folders DE makes, records and removes when their maker is done with them.

`de temp new <task>` and `de temp list` come in through `bin/de`; the
session-start hook runs this file with `sweep`, which starts `sweep-now` detached.
"""
import contextlib
import ctypes
import errno
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from typing import Callable, Dict, Iterator, List, NamedTuple, Optional, Set, Tuple, Union

DAY = 24 * 60 * 60
# For a folder whose Paseo agent is not archived, or that Paseo does not know.
UNARCHIVED = 14 * DAY
PASEO_TIMEOUT = 30.0
# The four variables exist for tests. The clock, the scan list and the stand-in
# for Paseo are read only when the root is not the real one.
ROOT_ENV = "DE_SCRATCH_ROOT"
NOW_ENV = "DE_SCRATCH_NOW"
SCAN_ENV = "DE_SCRATCH_SCAN"
PASEO_ENV = "DE_SCRATCH_PASEO"
# What a record keeps, under `temp`, of the shell that made the folder.
AGENT = "PASEO_AGENT_ID"
HOME = "PASEO_HOME"
DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
# What a system or filesystem answers when it cannot rename without replacing.
NO_EXCLUSIVE = (errno.ENOSYS, errno.EINVAL, errno.ENOTSUP, errno.EOPNOTSUPP)
NOTICE = ("de: this folder is removed, whole, after 24 hours with no change inside; "
          "push or move out what you need to keep.")
AGENT_NOTICE = ("de: this folder is removed, whole, a day after your Paseo agent is archived "
                "and nothing inside has changed for a day, or, while it is not archived, after "
                "14 days with no change inside; push or move out what you need to keep.")
Lstat = Callable[[str], os.stat_result]
# What a look through a folder saw, one entry for each thing in it.
Entries = Dict[str, Tuple[int, ...]]


class Settings(NamedTuple):
    root: Path
    uid: int
    now: float
    scan: List[Path]
    paseo: Optional[str]
    owner: Dict[str, str]
    timeout: float = PASEO_TIMEOUT


class Row(NamedTuple):
    code: str
    path: str
    detail: str = ""


class Keep(Exception):
    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(code)
        self.code = code
        self.detail = detail


def canonical(path: str) -> Path:
    """Resolve the parents only: a root that is itself a link must stay visible."""
    absolute = os.path.abspath(path)
    return Path(os.path.realpath(os.path.dirname(absolute))) / os.path.basename(absolute)


def settings_from(environment: Dict[str, str]) -> Settings:
    uid = os.getuid()
    default = canonical(f"/tmp/de_scratch-{uid}")
    root = canonical(environment.get(ROOT_ENV) or str(default))
    command = environment.get("PASEO_CLI") or shutil.which("paseo", path=environment.get("PATH", ""))
    if command and not os.path.isabs(command):
        command = None
    owner = {key: environment[key] for key in (AGENT, HOME) if environment.get(key)}
    if HOME in owner:
        owner[HOME] = os.path.abspath(owner[HOME])
    if root != default:
        command = environment.get(PASEO_ENV) or command
        now = float(environment.get(NOW_ENV) or time.time())
        scan = [Path(item) for item in environment.get(SCAN_ENV, "").split(os.pathsep) if item]
    else:
        now = time.time()
        scan = [Path("/tmp"), Path(tempfile.gettempdir())]
    return Settings(root, uid, now, scan, command, owner)


def check_private(path: Path, uid: int) -> None:
    found = os.lstat(path)
    if not stat.S_ISDIR(found.st_mode):
        raise ValueError(f"refusing {path}: it is a link or not a folder")
    if found.st_uid != uid:
        raise ValueError(f"refusing {path}: another user owns it")
    if found.st_mode & 0o077:
        raise ValueError(f"refusing {path}: it is open to other users")


def open_root(settings: Settings, create: bool) -> bool:
    for path in (settings.root, settings.root / "registry", settings.root / "work"):
        if create:
            with contextlib.suppress(FileExistsError):
                os.mkdir(path, 0o700)
        try:
            check_private(path, settings.uid)
        except FileNotFoundError:
            return False
    return True


def stamp(seconds: float) -> str:
    return datetime.fromtimestamp(seconds, timezone.utc).isoformat().replace("+00:00", "Z")


def seconds_of(text: object) -> float:
    if not isinstance(text, str):
        raise Keep("unreadable-record", "a time is missing")
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        raise Keep("unreadable-record", "a time cannot be read") from None
    if parsed.tzinfo is None:
        raise Keep("unreadable-record", "a time names no zone")
    return parsed.timestamp()


def read_nofollow(path: str) -> bytes:
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(descriptor, "rb") as handle:
        if not stat.S_ISREG(os.fstat(handle.fileno()).st_mode):
            raise OSError(errno.EINVAL, "not a plain file", path)
        return handle.read()


def claimed_worktrees(git_directory: str) -> List[Tuple[str, str]]:
    """Each worktree a repository records: its entry, and where its `.git` file is said to be."""
    listing = os.path.join(git_directory, "worktrees")
    try:
        found = os.lstat(listing)
    except FileNotFoundError:
        return []
    if not stat.S_ISDIR(found.st_mode):
        raise Keep("outside-worktree", f"{listing} is not a folder")
    claimed = []
    for name in os.listdir(listing):
        entry = os.path.join(listing, name)
        try:
            text = read_nofollow(os.path.join(entry, "gitdir")).decode().rstrip("\r\n")
        except (FileNotFoundError, NotADirectoryError):
            continue
        claimed.append((entry, os.path.normpath(os.path.join(entry, text))))
    return claimed


def place_in(path: str, folder: str, home: str) -> Optional[str]:
    """Where in `folder` a written path stands; `home` stands for it while nothing else is there."""
    for base in (folder,) if os.path.lexists(home) else (folder, home):
        if path.startswith(base + os.sep):
            return path[len(base) + 1:]
    return None


def check_worktree(entry: str, target: str, folder: str, home: str, seen: Entries) -> None:
    """Keep the folder unless the walk saw this worktree's own `.git` file in it."""
    place = place_in(target, folder, home)
    if place is not None and place in seen and stat.S_ISREG(seen[place][0]):
        dot_git = os.path.join(folder, place)
        try:
            text = read_nofollow(dot_git).decode()
        except (OSError, ValueError):
            text = ""
        if text.startswith("gitdir: "):
            back = os.path.normpath(os.path.join(os.path.dirname(dot_git), text[8:].rstrip("\r\n")))
            if place_in(back, folder, home) == os.path.relpath(entry, folder):
                return
    raise Keep("outside-worktree", os.path.dirname(target))


def aside_of(path: str) -> str:
    """Where a sweep moves a due folder before the last check of it."""
    return os.path.join(os.path.dirname(path), f".{os.path.basename(path)}.aside")


def whereabouts(path: str, device: int, inode: int, lstat: Lstat) -> str:
    """Where the recorded folder is: at its path, or where a sweep left it."""
    aside = aside_of(path)
    try:
        found = lstat(aside)
    except FileNotFoundError:
        return path
    ours = (found.st_dev, found.st_ino) == (device, inode)
    return aside if ours or not os.path.lexists(path) else path


def move(source: str, target: str) -> None:
    """Rename, and refuse to replace whatever is at `target`; a plain rename would."""
    libc = ctypes.CDLL(None, use_errno=True)
    paths = os.fsencode(source), os.fsencode(target)
    call = None
    if sys.platform == "darwin":
        call = getattr(libc, "renamex_np", None)
        types = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
        args: Tuple[object, ...] = (*paths, 0x4)  # RENAME_EXCL
    elif sys.platform.startswith("linux"):
        call = getattr(libc, "renameat2", None)
        types = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
        args = (-100, paths[0], -100, paths[1], 1)  # AT_FDCWD, RENAME_NOREPLACE
    number = errno.ENOSYS
    if call is not None:
        call.argtypes = types
        if call(*args) == 0:
            return
        number = ctypes.get_errno()
    reason = os.strerror(number)
    if number in NO_EXCLUSIVE:
        reason = "this system or filesystem cannot rename without replacing"
    raise OSError(number, reason, source, None, target)


def publish(source: str, target: str) -> None:
    """Give `source` the name `target` unless something has it. Nothing is replaced or deleted."""
    try:
        move(source, target)
    except OSError as error:
        if error.errno not in NO_EXCLUSIVE:
            raise
        os.link(source, target)


def move_only(source: str, target: str, identity: Tuple[int, int]) -> None:
    """Move what has `identity`; anything else that took its name meanwhile is sent back."""
    move(source, target)
    found = os.lstat(target)
    if (found.st_dev, found.st_ino) != identity:
        move(target, source)
        raise OSError(errno.ESTALE, "something else took its place", source)


def why_unmovable(settings: Settings) -> str:
    """The reason no folder can be moved here; empty when one can. Moves nothing."""
    nothing = str(settings.root / "work" / ".nothing")
    try:
        move(nothing, nothing)
    except FileNotFoundError:
        pass
    except OSError as error:
        return str(error.strerror)
    return ""


def held_up(row: Row, record: Dict[str, object], unmovable: str) -> Row:
    """Add to a listed row what is at its aside name, and what stops a move."""
    notes = [row.detail]
    aside = aside_of(row.path)
    try:
        found: Optional[os.stat_result] = os.lstat(aside)
    except (OSError, ValueError):
        # A record can name a place that cannot be looked at; the others are still listed.
        found = None
    kept = folder_of(record)
    if found and kept and kept[1:] == (found.st_dev, found.st_ino):
        notes.append(f"now at {aside}")
        notes.append("its path is taken" if os.path.lexists(row.path) else unmovable)
    else:
        if row.code == "due":
            notes.append(unmovable)
        if found:
            notes.append(f"something else is at {aside}")
    return row._replace(detail="; ".join(note for note in notes if note))


def look(folder: str, home: str, lstat: Lstat = os.lstat) -> Tuple[float, Entries]:
    """The newest change of anything inside, and what was seen; links are not followed."""
    top = lstat(folder)
    # Moving a folder aside changes its own ctime, so that is left out of what is
    # compared, and out of its age while it is away from `home`.
    seen: Entries = {"": (top.st_mode, top.st_ino, top.st_mtime_ns)}
    newest = max(top.st_mtime_ns, top.st_ctime_ns if folder == home else 0)
    pending = [folder]
    claimed: List[Tuple[str, str]] = []
    while pending:
        directory = pending.pop()
        names = os.listdir(directory)
        for name in names:
            path = os.path.join(directory, name)
            found = lstat(path)
            if found.st_dev != top.st_dev:
                raise Keep("other-device", path)
            newest = max(newest, found.st_mtime_ns, found.st_ctime_ns)
            seen[os.path.relpath(path, folder)] = (found.st_mode, found.st_ino, found.st_size,
                                                   found.st_mtime_ns, found.st_ctime_ns)
            if stat.S_ISDIR(found.st_mode):
                pending.append(path)
        if "HEAD" in names:
            claimed += claimed_worktrees(directory)
    for entry, target in claimed:
        check_worktree(entry, target, folder, home, seen)
    return newest / 1e9, seen


def read_record(file: Path) -> Tuple[bytes, Dict[str, object]]:
    """A record, and the bytes it was read from: only the same bytes are the same record."""
    try:
        data = read_nofollow(str(file))
        record = json.loads(data.decode())
    except (OSError, ValueError, RecursionError) as error:
        raise Keep("unreadable-record", type(error).__name__) from None
    if not isinstance(record, dict):
        raise Keep("unreadable-record", "not an object")
    return data, record


def folder_of(record: Dict[str, object]) -> Optional[Tuple[str, int, int]]:
    """The path, device and inode a record keeps, whatever else it says."""
    path, own = record.get("path"), record.get("temp")
    if not isinstance(path, str) or not isinstance(own, dict):
        return None
    device, inode = own.get("dev"), own.get("ino")
    if not isinstance(device, int) or not isinstance(inode, int):
        return None
    return path, device, inode


def identity_of(record: Dict[str, object]) -> Tuple[str, int, int]:
    """The recorded path, device and inode of a temp record this version understands."""
    if type(record.get("version")) is not int or record["version"] != 1:
        raise Keep("unknown-version")
    if record.get("kind") == "browser":
        raise Keep("browser", "de browser closes it")
    if record.get("kind") != "temp":
        raise Keep("unknown-kind")
    path, own = record.get("path"), record.get("temp")
    if not isinstance(path, str) or not isinstance(own, dict):
        raise Keep("unreadable-record", "a field is missing")
    device, inode = own.get("dev"), own.get("ino")
    if not isinstance(device, int) or not isinstance(inode, int):
        raise Keep("unreadable-record", "the folder's identity is missing")
    return path, device, inode


def unavailable(reason: str) -> Keep:
    return Keep("paseo-unavailable", reason)


def error_code(text: bytes) -> str:
    try:
        code = json.loads(text)["error"]["code"]
    except (ValueError, KeyError, TypeError, RecursionError):
        return ""
    return code if isinstance(code, str) and re.fullmatch(r"[A-Z_]{1,60}", code) else ""


def archive_times(answer: object) -> Dict[str, Optional[float]]:
    """Each agent's archive time, `None` while it is not archived."""
    if not isinstance(answer, list):
        raise unavailable("unexpected output")
    times: Dict[str, Optional[float]] = {}
    for agent in answer:
        if not (isinstance(agent, dict) and isinstance(agent.get("id"), str) and "archivedAt" in agent):
            raise unavailable("unexpected output")
        try:
            archived = None if agent["archivedAt"] is None else seconds_of(agent["archivedAt"])
        except Keep:
            raise unavailable("unexpected output") from None
        if times.setdefault(agent["id"], archived) != archived:
            raise unavailable("two answers for one agent")
    return times


def ask_paseo(settings: Settings, home: Optional[str]) -> Dict[str, Optional[float]]:
    """List the agents of the Paseo at `home`, or its default. It never starts one."""
    if not settings.paseo:
        raise unavailable("no paseo command")
    args = [settings.paseo, "ls", "-g", "-a", "--json"] + (["--home", home] if home else [])
    environment = {key: value for key, value in os.environ.items() if key not in (HOME, "PASEO_HOST")}
    try:
        # Files, not pipes: a child left behind by the command cannot hold the wait open.
        with tempfile.TemporaryFile() as output, tempfile.TemporaryFile() as errors:
            process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=output, stderr=errors,
                                       env=environment, start_new_session=True)
            try:
                status = process.wait(settings.timeout)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
                raise unavailable("no answer in time") from None
            if status:
                errors.seek(0)
                raise unavailable(error_code(errors.read()) or f"the command exited {status}")
            output.seek(0)
            return archive_times(json.loads(output.read()))
    except (OSError, ValueError, RecursionError) as error:
        raise unavailable(type(error).__name__) from None


class Paseo:
    """Asks once for each home, and only when a record needs the answer."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.answers: Dict[Optional[str], Union[Dict[str, Optional[float]], Keep]] = {}

    def agents(self, home: Optional[str]) -> Dict[str, Optional[float]]:
        if home not in self.answers:
            try:
                self.answers[home] = ask_paseo(self.settings, home)
            except Keep as kept:
                self.answers[home] = kept
        answer = self.answers[home]
        if isinstance(answer, Keep):
            raise unavailable(answer.detail)
        return answer


def maker_of(record: Dict[str, object]) -> Tuple[Optional[str], Optional[str]]:
    """The recorded agent and Paseo home; a folder made outside Paseo has no agent."""
    own = record["temp"]
    assert isinstance(own, dict)
    agent, home = own.get(AGENT), own.get(HOME)
    if AGENT in own and not (isinstance(agent, str) and agent):
        raise Keep("unreadable-record", "the agent id is not a name")
    if HOME in own and not (isinstance(home, str) and os.path.isabs(home)):
        raise Keep("unreadable-record", "the Paseo home is not an absolute path")
    return agent, home


# see docs/adr/0041-remove-only-recorded-scratch.md
def judge(record: Dict[str, object], name: str, settings: Settings, paseo: Paseo,
          lstat: Lstat = os.lstat, seen: Optional[Entries] = None) -> Row:
    """`due`, `gone`, or the reason the recorded folder is kept."""
    path, device, inode = identity_of(record)
    if "hold" in record:
        raise Keep("hold")
    work = str(settings.root / "work")
    if os.path.dirname(path) != work or os.path.basename(path) in ("", ".", ".."):
        raise Keep("outside-root")
    # `new` gives all three one name; a record that has drifted from it names nothing.
    if record.get("id") != name or os.path.basename(path) != name:
        raise Keep("unreadable-record", "its id, file and folder names differ")
    # A record that is not understood is kept, whether or not its folder is still there.
    agent, home = maker_of(record)
    used = seconds_of(record.get("last_used"))
    current = whereabouts(path, device, inode, lstat)
    try:
        found = lstat(current)
    except FileNotFoundError:
        return Row("gone", path)
    if stat.S_ISLNK(found.st_mode) or not stat.S_ISDIR(found.st_mode):
        raise Keep("replaced", "a link or a file is there now")
    if found.st_dev != lstat(work).st_dev:
        raise Keep("other-device", path)
    if (found.st_dev, found.st_ino) != (device, inode):
        raise Keep("another-folder", "not the folder that was recorded")
    changed, entries = look(current, path, lstat)
    agents: Dict[str, Optional[float]] = {}
    if agent and settings.now - max(changed, used) > DAY:
        agents = paseo.agents(home)
        # A change made while Paseo was answering counts.
        changed, entries = look(current, path, lstat)
    if seen is not None:
        seen.update(entries)
    idle = settings.now - max(changed, used)
    age = f"last change {max(idle, 0) / 3600:.0f}h ago"
    if idle <= DAY:
        return Row("changed", path, age)
    if not agent:
        return Row("due", path, age)
    archived = agents.get(agent)
    if archived is not None:
        since = settings.now - archived
        if since > DAY:
            return Row("due", path, age)
        return Row("agent-archived", path, f"archived {max(since, 0) / 3600:.0f}h ago, kept for a day")
    if idle > UNARCHIVED:
        return Row("due", path, age)
    return Row("agent-open" if agent in agents else "agent-unknown", path,
               f"{age}, kept until 14 days unchanged")


def judge_file(file: Path, settings: Settings, paseo: Paseo, lstat: Lstat = os.lstat,
               seen: Optional[Entries] = None) -> Tuple[Row, Dict[str, object], bytes]:
    record: Dict[str, object] = {}
    data = b""
    try:
        data, record = read_record(file)
        return judge(record, file.stem, settings, paseo, lstat, seen), record, data
    except Keep as kept:
        path = record.get("path")
        return Row(kept.code, path if isinstance(path, str) else str(file), kept.detail), record, data
    except (OSError, ValueError, OverflowError) as error:
        return Row("cannot-read", str(record.get("path", file)), type(error).__name__), record, data


def record_files(settings: Settings) -> List[Path]:
    registry = settings.root / "registry"
    return sorted(file for file in registry.iterdir()
                  if file.name.endswith(".json") and not file.name.startswith("."))


def remove_at(parent: int, name: str, device: int, inode: Optional[int] = None) -> None:
    """Remove a folder through descriptors, so that no link is followed on the way."""
    descriptor = os.open(name, DIRECTORY, dir_fd=parent)
    try:
        found = os.fstat(descriptor)
        if found.st_dev != device or inode not in (None, found.st_ino):
            raise OSError(errno.ESTALE, "the folder was replaced", name)
        os.fchmod(descriptor, stat.S_IMODE(found.st_mode) | stat.S_IRWXU)
        for child in os.listdir(descriptor):
            if stat.S_ISDIR(os.stat(child, dir_fd=descriptor, follow_symlinks=False).st_mode):
                remove_at(descriptor, child, device)
            else:
                os.unlink(child, dir_fd=descriptor)
        # Still open, so its inode cannot have gone to whatever has the name now.
        named = os.stat(name, dir_fd=parent, follow_symlinks=False)
        if (named.st_dev, named.st_ino) != (found.st_dev, found.st_ino):
            raise OSError(errno.ESTALE, "the folder was replaced", name)
        os.rmdir(name, dir_fd=parent)
    finally:
        os.close(descriptor)


def remove_folder(settings: Settings, record: Dict[str, object]) -> None:
    path, device, inode = identity_of(record)
    work = os.open(settings.root / "work", DIRECTORY)
    try:
        remove_at(work, os.path.basename(aside_of(path)), device, inode)
    finally:
        os.close(work)


@contextlib.contextmanager
def only_sweeper(settings: Settings) -> Iterator[bool]:
    descriptor = os.open(settings.root / "lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        try:
            fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            yield False
        else:
            yield True
    finally:
        os.close(descriptor)


def log_then(settings: Settings, action: str, row: Row, record: Dict[str, object],
             remove: Callable[[], None]) -> None:
    """Write the line, then remove: nothing goes without one. A failure takes that line back."""
    line = {"at": stamp(settings.now), "action": action, "path": row.path,
            "task": record.get("task"), "detail": row.detail}
    data = (json.dumps(line) + "\n").encode()
    written = 0
    descriptor = os.open(settings.root / "removed.log",
                         os.O_RDWR | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        size = os.fstat(descriptor).st_size
        try:
            written = os.write(descriptor, data)
            if written != len(data):
                raise OSError(errno.ENOSPC, "the removal line was cut short")
            remove()
        except (OSError, RecursionError, Keep):
            # Only this line is cut: anything else there now, or after it, would go with it.
            if written and os.pread(descriptor, written + 1, size) == data[:written]:
                os.ftruncate(descriptor, size)
            raise
    finally:
        os.close(descriptor)


def go_back(settings: Settings, file: Path, record: Dict[str, object]) -> str:
    """Return a folder found aside to its path; says where it is when it cannot."""
    try:
        path, device, inode = identity_of(record)
    except Keep:
        return ""
    if os.path.dirname(path) != str(settings.root / "work") or os.path.basename(path) != file.stem:
        return ""
    aside = aside_of(path)
    try:
        found = os.lstat(aside)
        if (found.st_dev, found.st_ino) != (device, inode):
            return ""
        move_only(aside, path, (device, inode))
    except FileNotFoundError:
        return ""
    except OSError as error:
        return f"left at {aside}: {error.strerror}"
    return ""


def check_again(file: Path, data: bytes, path: str, seen: Entries,
                lstat: Lstat) -> None:
    """The last check, of the folder where it was moved, and then of its record."""
    try:
        _, entries = look(aside_of(path), path, lstat)
        if entries != seen:
            raise Keep("changed", "changed while it was being removed")
        if read_record(file)[0] != data:
            raise Keep("changed", "the record changed while it was judged")
    except (ValueError, OverflowError) as error:
        raise Keep("cannot-read", type(error).__name__) from None


def move_back_another(path: str, device: int, inode: int, lstat: Lstat) -> None:
    """Undo a move that took something else, put at the path since it was judged."""
    aside = aside_of(path)
    found = lstat(aside)
    if (found.st_dev, found.st_ino) == (device, inode):
        return
    try:
        move_only(aside, path, (found.st_dev, found.st_ino))
    except OSError as error:
        raise Keep("another-folder", f"not the recorded folder, and left at {aside}: {error.strerror}") from None
    raise Keep("another-folder", "not the folder that was recorded")


def holds(file: Path, data: bytes) -> bool:
    try:
        return read_record(file)[0] == data
    except Keep:
        return False


# see docs/adr/0041-remove-only-recorded-scratch.md
def retire(file: Path, data: bytes) -> None:
    """Claim this record under a hidden name, and delete it there if it still has the bytes judged."""
    replaced = "its record was replaced, and that one stays"
    if not holds(file, data):
        raise Keep("changed", replaced)
    hidden = file.with_name(f".{file.name}.{secrets.token_hex(8)}.done")
    try:
        move(str(file), str(hidden))
    except OSError as error:
        if error.errno not in NO_EXCLUSIVE:
            raise
        os.rename(file, hidden)
    if holds(hidden, data):
        # Out of the registry already: a file that will not go stays hidden.
        with contextlib.suppress(OSError):
            os.unlink(hidden)
        return
    try:
        publish(str(hidden), str(file))
    except OSError as error:
        raise Keep("changed", f"{replaced}; it is at {hidden}: {error.strerror}") from None
    raise Keep("changed", replaced)


def remove_due(file: Path, settings: Settings, row: Row, record: Dict[str, object],
               data: bytes, seen: Entries, lstat: Lstat) -> Row:
    """Move the folder aside, check it there, and only then remove it."""
    path, device, inode = identity_of(record)
    aside = aside_of(path)
    try:
        if whereabouts(path, device, inode, lstat) != aside:
            move(path, aside)
            move_back_another(path, device, inode, lstat)
        check_again(file, data, path, seen, lstat)
        log_then(settings, "removed", row, record, lambda: remove_folder(settings, record))
        outcome = Row("removed", path, row.detail)
    except Keep as kept:
        outcome = Row(kept.code, path, kept.detail)
    except (OSError, RecursionError) as error:
        outcome = Row("cannot-remove", path, str(error))
    finally:
        # Nothing to do once the folder is gone.
        left = go_back(settings, file, record)
    if outcome.code == "removed":
        try:
            retire(file, data)
        except Keep as kept:
            outcome = outcome._replace(detail=kept.detail)
    return outcome._replace(detail=left or outcome.detail)


def drop_record(file: Path, settings: Settings, paseo: Paseo, row: Row,
                record: Dict[str, object], data: bytes, lstat: Lstat) -> Row:
    again, _, fresh = judge_file(file, settings, paseo, lstat)
    if fresh != data:
        return Row("changed", row.path, "the record changed while it was judged")
    if again.code != row.code:
        return again
    try:
        log_then(settings, "dropped", row, record, lambda: retire(file, data))
    except Keep as kept:
        return Row(kept.code, row.path, kept.detail)
    except (OSError, RecursionError) as error:
        return Row("cannot-remove", row.path, str(error))
    return Row("dropped", row.path, row.detail)


def sweep_record(file: Path, settings: Settings, paseo: Paseo, lstat: Lstat) -> Row:
    seen: Entries = {}
    row, record, data = judge_file(file, settings, paseo, lstat, seen)
    if row.code == "gone":
        return drop_record(file, settings, paseo, row, record, data, lstat)
    if row.code == "due":
        return remove_due(file, settings, row, record, data, seen, lstat)
    # What a sweep that was stopped left aside, and is not due, goes back.
    left = go_back(settings, file, record)
    return row._replace(detail=left or row.detail)


def sweep(settings: Settings, lstat: Lstat = os.lstat) -> List[Row]:
    if not open_root(settings, create=False):
        return []
    with only_sweeper(settings) as alone:
        if not alone:
            return []
        rows = []
        paseo = Paseo(settings)
        for file in record_files(settings):
            try:
                rows.append(sweep_record(file, settings, paseo, lstat))
            except OSError as error:
                rows.append(Row("cannot-remove", str(file), str(error)))
        return rows


def write_record(settings: Settings, folder: str, found: os.stat_result, task: str) -> None:
    name = os.path.basename(folder)
    record = {"version": 1, "kind": "temp", "id": name, "path": folder,
              "made": stamp(settings.now), "last_used": stamp(settings.now), "task": task,
              "temp": {"dev": found.st_dev, "ino": found.st_ino, **settings.owner}}
    registry = settings.root / "registry"
    staged = registry / f".{name}.{secrets.token_hex(8)}.tmp"
    descriptor = os.open(staged, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
        handle.write(json.dumps(record))
    # A record already at this name belongs to something else: FileExistsError.
    publish(str(staged), str(registry / f"{name}.json"))


def folder_opened(spelled: Path) -> str:
    """The folder the system opens at `spelled`.

    A link is followed before the `..` after it, which `canonical` collapses first.
    macOS gives an opened folder's names as the disk has them, so the spellings one
    folder takes on a volume that ignores case come to one.
    """
    path = os.path.realpath(spelled)
    if sys.platform == "darwin":
        # What cannot be opened as a folder keeps the spelling it came with.
        with contextlib.suppress(OSError):
            descriptor = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
            try:
                opened = fcntl.fcntl(descriptor, fcntl.F_GETPATH, bytes(1024))
                path = os.fsdecode(opened.split(b"\0", 1)[0])
            finally:
                os.close(descriptor)
    return path


def row_of(folder: Path) -> tuple[Settings, Path, str]:
    """The settings, registry file and path of the row for a `de browser` folder."""
    settings = settings_from(dict(os.environ))
    path = folder_opened(folder)
    name = "browser-" + hashlib.sha256(os.fsencode(path)).hexdigest()[:16]
    return settings, settings.root / "registry" / f"{name}.json", path


def publish_row(settings: Settings, file: Path, path: str) -> None:
    now = stamp(settings.now)
    record = {"version": 1, "kind": "browser", "id": file.stem, "path": path,
              "made": now, "last_used": now}
    staged = file.parent / f".{file.stem}.{secrets.token_hex(8)}.tmp"
    descriptor = os.open(staged, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    try:
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(json.dumps(record))
        # What is already at the name stays: FileExistsError.
        publish(str(staged), str(file))
    finally:
        # Still there when nothing was published, or a hard link did it.
        with contextlib.suppress(OSError):
            os.unlink(staged)


def browser_row(folder: Path, live: bool) -> None:
    """Keep a session folder's row while it is `live`, and take it away after.

    No exception comes out, whatever its type: the row is a note beside the browser
    command, which goes on without it. There is no lock here; the caller holds the
    session's lock.
    """
    with contextlib.suppress(Exception):
        settings, file, path = row_of(folder)
        if not open_root(settings, create=True):
            return
        if live:
            publish_row(settings, file, path)
        else:
            os.unlink(file)


def run_row(folder: Path) -> Callable[[], None]:
    """Publish a run folder's row and return what retires that same row.

    The retirement works nothing out again: the wrapped command can change what the
    folder's name leads to. It takes the row away only when nothing is seen at the
    row's path, since what was removed can be another name than that one. With no name
    and path established it does nothing. No exception comes out of either.
    """
    held: Optional[tuple[Settings, Path, str]] = None
    with contextlib.suppress(Exception):
        held = row_of(folder)
        if open_root(held[0], create=True):
            publish_row(*held)

    def retire() -> None:
        with contextlib.suppress(Exception):
            if held is None or not open_root(held[0], create=True):
                return
            _settings, file, path = held
            # Any other error leaves through the guard above, and the row stays.
            with contextlib.suppress(FileNotFoundError, NotADirectoryError):
                os.lstat(path)
                return
            os.unlink(file)

    return retire


def discard(folder: str, made: os.stat_result) -> None:
    """Remove the folder just made, if its name still holds it and it is empty."""
    with contextlib.suppress(OSError):
        found = os.lstat(folder)
        if (found.st_dev, found.st_ino) == (made.st_dev, made.st_ino):
            os.rmdir(folder)


def new(settings: Settings, task: str) -> str:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,79}", task):
        raise ValueError("a task name is letters, digits, '.', '_' and '-', 80 at most")
    open_root(settings, create=True)
    try:
        sweep(settings)
    except OSError as error:
        print(f"de: the sweep did not finish: {error}", file=sys.stderr)
    for _ in range(8):
        folder = tempfile.mkdtemp(prefix=f"{task}-", dir=settings.root / "work")
        made = os.lstat(folder)
        try:
            write_record(settings, folder, made, task)
        except FileExistsError:
            discard(folder, made)
            continue
        except OSError:
            discard(folder, made)
            raise
        return folder
    raise OSError(errno.EEXIST, "no free name for the record")


def holdings(folder: str) -> Set[str]:
    """What an unrecorded folder holds, at any depth; nothing is run, git included."""
    held: Set[str] = set()
    pending = [folder]
    while pending:
        directory = pending.pop()
        try:
            with os.scandir(directory) as entries:
                children = {entry.name: entry.is_dir(follow_symlinks=False) for entry in entries}
        except OSError:
            continue
        found = set()
        if ".git" in children or (children.get("objects") and children.get("refs") and "HEAD" in children):
            found.add("git clone")
        if children.get("node_modules") or children.get("site-packages") or "pyvenv.cfg" in children:
            found.add("installed packages")
        held |= found
        if not found:
            pending.extend(os.path.join(directory, name)
                           for name, is_directory in children.items() if is_directory)
    return held


def unrecorded(settings: Settings, named: Set[str], recorded: Set[Tuple[str, int, int]]) -> List[Row]:
    rows = []
    seen = {str(settings.root)} | named
    for parent in [*settings.scan, settings.root / "work"]:
        try:
            names = sorted(os.listdir(os.path.realpath(parent)))
        except OSError:
            continue
        for name in names:
            path = os.path.join(os.path.realpath(parent), name)
            if path in seen:
                continue
            seen.add(path)
            try:
                found = os.lstat(path)
            except OSError:
                continue
            if (path, found.st_dev, found.st_ino) in recorded:
                continue
            if stat.S_ISDIR(found.st_mode) and found.st_uid == settings.uid:
                held = holdings(path)
                if held:
                    rows.append(Row("unrecorded", path, ", ".join(sorted(held))))
    return rows


def mark_browser(row: Row, record: Dict[str, object]) -> Row:
    """Say what a browser row's path holds when it is not its folder.

    Only `list` does: a sweep drops what is `gone`. A record that names no folder
    is listed under its own file, which is not judged as one.
    """
    if row.code == "browser" and isinstance(record.get("path"), str):
        try:
            found = os.lstat(row.path)
        except (FileNotFoundError, NotADirectoryError):
            return row._replace(code="gone", detail="the browser folder")
        except (OSError, ValueError):
            return row
        if not stat.S_ISDIR(found.st_mode):
            return row._replace(code="replaced", detail="a link or a file, not the browser folder")
    return row


def listing(settings: Settings) -> List[Row]:
    rows = []
    judged: List[Tuple[Row, Dict[str, object]]] = []
    if open_root(settings, create=False):
        paseo = Paseo(settings)
        judged = [judge_file(file, settings, paseo)[:2] for file in record_files(settings)]
        unmovable = why_unmovable(settings)
        rows = [held_up(mark_browser(row, record), record, unmovable) for row, record in judged]
    # A recorded folder is left out by what it is, at its path or aside; a name alone is
    # enough only where the record does not say what the folder was.
    named: Set[str] = set()
    recorded: Set[Tuple[str, int, int]] = set()
    for row, record in judged:
        kept = folder_of(record)
        if kept:
            path, device, inode = kept
            recorded |= {(path, device, inode), (aside_of(path), device, inode)}
        else:
            named.add(row.path)
    return rows + unrecorded(settings, named, recorded)


def command_new(plugin_root: Path, args: List[str]) -> int:
    if len(args) != 1:
        print("Usage: de temp new <task>", file=sys.stderr)
        return 1
    settings = settings_from(dict(os.environ))
    print(new(settings, args[0]))
    print(AGENT_NOTICE if AGENT in settings.owner else NOTICE, file=sys.stderr)
    return 0


def command_list(plugin_root: Path, args: List[str]) -> int:
    if args:
        print("Usage: de temp list", file=sys.stderr)
        return 1
    for row in listing(settings_from(dict(os.environ))):
        line = f"{row.code}\t{row.path}\t{row.detail}"
        # A record can hold characters that cannot be written out.
        encoding = sys.stdout.encoding or "utf-8"
        print(line.encode(encoding, "backslashreplace").decode(encoding))
    return 0


def main(args: List[str]) -> int:
    """The hook's way in. It never fails a session start."""
    try:
        if args == ["sweep"]:
            subprocess.Popen([sys.executable, "-B", os.path.abspath(__file__), "sweep-now"],
                             stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                             stderr=subprocess.DEVNULL, start_new_session=True)
        elif args == ["sweep-now"]:
            sweep(settings_from(dict(os.environ)))
    except (OSError, ValueError) as error:
        print(f"de temp: {error}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

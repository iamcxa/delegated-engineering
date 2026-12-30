"""Run local test browsers with per-caller sockets and process ownership."""
from __future__ import annotations

import ctypes as c
from dataclasses import dataclass
import errno
import fcntl
import hashlib
import json
import math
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
from typing import Any, Optional


# See docs/adr/0040-test-browser-idle-close.md.
IDLE_MINUTES = 10
MARK = "DE_BROWSER_OWNER"
SOCKET_DIR = "AGENT_BROWSER_SOCKET_DIR"
IDLE_TIMEOUT = "AGENT_BROWSER_IDLE_TIMEOUT_MS"
SIGNALS = (signal.SIGHUP, signal.SIGINT, signal.SIGTERM)
U32 = c.c_uint32


def notice(message: str) -> None:
    print(f"de browser: {message}", file=sys.stderr, flush=True)


class BSDInfo(c.Structure):
    # Darwin's proc_bsdinfo, including its microsecond process start time.
    _fields_ = [
        ("flags", U32), ("status", U32), ("xstatus", U32), ("pid", U32), ("ppid", U32),
        ("uid", U32), ("gid", U32), ("ruid", U32), ("rgid", U32),
        ("svuid", U32), ("svgid", U32), ("reserved", U32),
        ("comm", c.c_char * 16), ("name", c.c_char * 32),
        ("nfiles", U32), ("pgid", U32), ("jobc", U32), ("tty", U32),
        ("tpgid", U32), ("nice", c.c_int32),
        ("start_sec", c.c_uint64), ("start_usec", c.c_uint64),
    ]


class Processes:
    """Read identity and the original exec environment, without searching argv."""

    def __init__(self) -> None:
        self.mac: Optional[Any] = None
        if sys.platform == "darwin":
            self.mac = c.CDLL("/usr/lib/libSystem.B.dylib", use_errno=True)
            self.pidinfo = c.CFUNCTYPE(c.c_int, U32, c.c_int, c.c_uint64, c.c_void_p, c.c_int,
                                      use_errno=True)(("proc_pidinfo", self.mac))
            self.listpids = c.CFUNCTYPE(c.c_int, U32, U32, c.c_void_p, c.c_int,
                                       use_errno=True)(("proc_listpids", self.mac))
            self.read_sysctl = c.CFUNCTYPE(c.c_int, c.POINTER(c.c_int), c.c_uint, c.c_void_p,
                                          c.POINTER(c.c_size_t), c.c_void_p, c.c_size_t,
                                          use_errno=True)(("sysctl", self.mac))
            size = c.c_int()
            self.sysctl((1, 8), size)  # CTL_KERN, KERN_ARGMAX
            self.buffer = c.create_string_buffer(size.value)
        elif sys.platform != "linux":
            raise OSError("process ownership is supported on macOS and Linux")

    def sysctl(self, keys: tuple[int, ...], output: Any) -> int:
        assert self.mac is not None
        mib = (c.c_int * len(keys))(*keys)
        size = c.c_size_t(c.sizeof(output))
        if self.read_sysctl(mib, len(keys), c.byref(output), c.byref(size), None, 0):
            raise OSError(c.get_errno(), os.strerror(c.get_errno()))
        return size.value

    def info(self, pid: int) -> Optional[tuple[int, int]]:
        if self.mac:
            row = BSDInfo()
            c.set_errno(0)
            n = self.pidinfo(pid, 3, 0, c.byref(row), c.sizeof(row))  # PROC_PIDTBSDINFO
            if n == c.sizeof(row) and row.pid == pid:
                if row.status == 5:
                    return None
                return row.start_sec * 1_000_000 + row.start_usec, row.ppid
            error = c.get_errno()
            if error in (errno.ESRCH, errno.ENOENT):
                return None
            raise OSError(error, f"process {pid} identity is unreadable")
        try:
            fields = Path(f"/proc/{pid}/stat").read_text(errors="replace").rsplit(")", 1)[1].split()
        except (FileNotFoundError, ProcessLookupError):
            return None
        return None if fields[0] == "Z" else (int(fields[19]), int(fields[1]))

    def start(self, pid: int) -> Optional[int]:
        info = self.info(pid)
        return info[0] if info is not None else None

    def pids(self) -> list[int]:
        if self.mac:
            uid = os.getuid()
            size = self.listpids(4, uid, None, 0)  # PROC_UID_ONLY
            while size > 0:
                buffer = (c.c_int * (size // c.sizeof(c.c_int) + 64))()
                size = self.listpids(4, uid, buffer, c.sizeof(buffer))
                if 0 < size < c.sizeof(buffer):
                    return [pid for pid in buffer[:size // c.sizeof(c.c_int)] if pid > 1]
            raise OSError("process list is unreadable")
        uid = os.getuid()
        with os.scandir("/proc") as entries:
            return [int(entry.name) for entry in entries
                    if entry.name.isdecimal() and owned_entry(entry, uid)]

    def marked(self, pid: int, token: str) -> bool:
        expected = os.fsencode(f"{MARK}={token}")
        if self.mac:
            size = self.sysctl((1, 49, pid), self.buffer)  # KERN_PROCARGS2
            argc = c.c_int.from_buffer(self.buffer).value
            data = self.buffer.raw[c.sizeof(c.c_int):size]
            _, separator, padded = data.partition(b"\0")
            fields = padded.lstrip(b"\0").split(b"\0")
            if not separator or argc < 1 or len(fields) <= argc:
                raise OSError(f"process {pid} environment is unreadable")
            return expected in fields[argc:]
        return expected in Path(f"/proc/{pid}/environ").read_bytes().split(b"\0")

    def matches(self, key: Identity, token: str) -> bool:
        pid, started = key
        return self.start(pid) == started and self.marked(pid, token) and self.start(pid) == started

    def find(self, token: str, since: int = 0) -> tuple[list[Identity], list[int]]:
        owned = []
        unknown = []
        for pid in self.pids():
            try:
                started = self.start(pid)
                if started is not None and started >= since and self.matches((pid, started), token):
                    owned.append((pid, started))
            except OSError:
                # Exiting processes can disappear while their environment is read.
                try:
                    started = self.start(pid)
                    if started is None or started < since:
                        continue
                except OSError:
                    pass
                unknown.append(pid)
        return owned, unknown


def owned_entry(entry: Any, uid: int) -> bool:
    try:
        owner = entry.stat(follow_symlinks=False).st_uid
        if owner == uid:
            return True
        # A non-dumpable process can change the owner of its /proc directory.
        if owner == 0:
            for line in Path(entry.path, "status").read_text().splitlines():
                if line.startswith("Uid:"):
                    return int(line.split()[2]) == uid
        return False
    except (FileNotFoundError, ProcessLookupError):
        return False


Identity = tuple[int, int]


def signal_marked(process: Processes, key: Identity, token: str, sig: signal.Signals) -> None:
    try:
        if process.matches(key, token):
            os.kill(key[0], sig)
    except (ProcessLookupError, FileNotFoundError):
        pass


def stop_marked(processes: Processes, token: str, since: int = 0) -> tuple[list[Identity], list[int]]:
    unknown: set[int] = set()
    for sig in (signal.SIGTERM, signal.SIGKILL):
        targets, unreadable = processes.find(token, since)
        unknown.update(unreadable)
        if not targets:
            return [], sorted(unknown)
        for key in targets:
            try:
                signal_marked(processes, key, token, sig)
            except OSError:
                unknown.add(key[0])
        time.sleep(0.2)
    targets, unreadable = processes.find(token, since)
    return targets, sorted(unknown.union(unreadable))


@dataclass
class Record:
    token: str
    idle_ms: int
    deadline: float
    created: int
    daemon: Optional[Identity] = None
    browser: Optional[Identity] = None
    client: Optional[Identity] = None
    guard: Optional[Identity] = None
    closed: bool = False
    uncertain: bool = False


def identity(value: Any) -> Optional[Identity]:
    if value is None:
        return None
    if (not isinstance(value, list) or len(value) != 2
            or any(type(part) is not int for part in value) or value[0] <= 1 or value[1] < 0):
        raise ValueError("bad process identity")
    return value[0], value[1]


def read_record(folder: Path) -> Optional[Record]:
    try:
        data = json.loads((folder / "record.json").read_text())
    except FileNotFoundError:
        return None
    if (not isinstance(data, dict) or type(data.get("version")) is not int
            or data["version"] != 1 or data.get("kind") != "browser"):
        raise ValueError("unknown browser record format")
    token = data["token"]
    if (not isinstance(token, str) or not re.fullmatch(r"[0-9a-f]{32}", token)
            or type(data["idle_ms"]) is not int or data["idle_ms"] < 0
            or type(data["deadline"]) not in (float, int) or not math.isfinite(data["deadline"])
            or type(data["created"]) is not int or data["created"] <= 0
            or type(data["closed"]) is not bool or type(data["uncertain"]) is not bool):
        raise ValueError("invalid browser record")
    return Record(token, data["idle_ms"], data["deadline"], data["created"], identity(data["daemon"]),
                  identity(data["browser"]), identity(data["client"]), identity(data["guard"]), data["closed"], data["uncertain"])


def write_record(folder: Path, record: Record) -> None:
    temporary = folder / "record.tmp"
    temporary.write_text(json.dumps({"version": 1, "kind": "browser", **vars(record)}) + "\n")
    temporary.replace(folder / "record.json")


def private_directory(folder: Path) -> None:
    folder.mkdir(mode=0o700, exist_ok=True)
    info = folder.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError(f"cannot use non-private directory {folder}")


def runtime_directory() -> Path:
    folder = Path(os.environ.get("XDG_RUNTIME_DIR") or "/tmp") / f"de-browser-{os.getuid()}"
    private_directory(folder)
    return folder


def caller() -> str:
    codex = os.environ.get("CODEX_THREAD_ID")
    if codex:
        return f"codex:{codex}"
    claude = os.environ.get("CLAUDE_CODE_SESSION_ID")
    if claude:
        return f"claude:{claude}"
    checkout = subprocess.run(["git", "rev-parse", "--show-toplevel"], text=True,
                              capture_output=True, check=False)
    return str(Path(checkout.stdout.strip()).resolve()) if checkout.returncode == 0 else str(Path.cwd())


def options(args: list[str], name: str) -> Optional[str]:
    for index in range(len(args) - 1, -1, -1):
        arg = args[index]
        if arg.startswith(f"{name}="):
            return arg.partition("=")[2]
        if arg == name:
            return args[index + 1] if index + 1 < len(args) else ""
    return None


def browser_settings(args: list[str]) -> tuple[str, str, bool]:
    explicit = options(args, "--config") or os.environ.get("AGENT_BROWSER_CONFIG")
    paths = [Path(explicit)] if explicit else [Path.home() / ".agent-browser/config.json",
                                               Path.cwd() / "agent-browser.json"]
    settings: dict[str, Any] = {}
    for path in paths:
        try:
            settings.update(json.loads(path.read_text()))
        except FileNotFoundError:
            if explicit:
                raise
    if (any(options(args, flag) is not None for flag in
            ("--cdp", "--auto-connect", "--provider", "-p", "--profile"))
            or "connect" in args
            or any(os.environ.get(f"AGENT_BROWSER_{key}") for key in
                   ("CDP", "AUTO_CONNECT", "PROVIDER", "PROFILE"))
            or any(settings.get(key) for key in ("cdp", "autoConnect", "provider", "profile"))):
        raise ValueError("use a locally launched browser without an existing profile or connection")
    browser_args = options(args, "--args") or os.environ.get("AGENT_BROWSER_ARGS") or settings.get("args", "")
    if "--user-data-dir" in str(browser_args):
        raise ValueError("use a temporary browser profile")
    session = (options(args, "--session") or os.environ.get("AGENT_BROWSER_SESSION")
               or settings.get("session") or "default")
    namespace = (options(args, "--namespace") or os.environ.get("AGENT_BROWSER_NAMESPACE")
                 or settings.get("namespace") or "")
    for name in (session, namespace):
        if not isinstance(name, str) or (name and not re.fullmatch(r"[A-Za-z0-9_-]+", name)):
            raise ValueError("invalid browser session or namespace")
    headed = options(args, "--headed")
    if headed is None:
        headed = os.environ.get("AGENT_BROWSER_HEADED", str(settings.get("headed", False)))
    return session, namespace, headed.lower() not in ("false", "0")


def child_environment(folder: Path, token: str, idle_ms: int) -> dict[str, str]:
    return {**os.environ, MARK: token, SOCKET_DIR: str(folder), IDLE_TIMEOUT: str(idle_ms)}


def read_daemon(folder: Path, process: Processes, token: str) -> Optional[Identity]:
    for path in (folder / "s").glob("*.pid"):
        try:
            pid = int(path.read_text().strip())
        except FileNotFoundError:
            continue
        if pid <= 1:
            continue
        started = process.start(pid)
        if started is not None and process.matches((pid, started), token):
            return pid, started
    return None


def status(process: Processes, key: Optional[Identity]) -> bool:
    return key is not None and process.start(key[0]) == key[1]


def record_browser(process: Processes, record: Record) -> None:
    if record.daemon is None or not status(process, record.daemon) or status(process, record.browser):
        return
    # The daemon launches the main browser as a child. Require the same mark
    # as well as its live parent so a stale daemon PID cannot confer ownership.
    for pid in process.pids():
        try:
            info = process.info(pid)
            if info is not None and info[1] == record.daemon[0]:
                candidate = (pid, info[0])
                if process.matches(candidate, record.token) and status(process, record.daemon):
                    record.browser = candidate
                    return
        except (FileNotFoundError, ProcessLookupError):
            continue


def finish_session(folder: Path, record: Record, process: Processes) -> None:
    if record.browser is not None and status(process, record.browser):
        signal_marked(process, record.browser, record.token, signal.SIGTERM)
        time.sleep(0.2)
    remaining, unknown = stop_marked(process, record.token, record.created)
    record.uncertain = bool(remaining or unknown)
    record.closed = not remaining
    if not record.uncertain:
        try:
            shutil.rmtree(folder / "s")
        except FileNotFoundError:
            pass
    write_record(folder, record)


def guard_session(folder: Path, token: str) -> int:
    process = Processes()
    with (folder / "lock").open("a") as lock:
        while True:
            fcntl.flock(lock, fcntl.LOCK_EX)
            record = read_record(folder)
            if record is None or record.closed or record.token != token:
                return 0
            try:
                done = check_session(folder, record, process)
            except (OSError, ValueError):
                record.uncertain = True
                write_record(folder, record)
                raise
            if done:
                return 0
            fcntl.flock(lock, fcntl.LOCK_UN)
            time.sleep(min(1.0, record.idle_ms / 4000) if record.idle_ms else 1.0)


def check_session(folder: Path, record: Record, process: Processes) -> bool:
    if status(process, record.client):
        # The wrapper holds the lock until it reaps its client. If the lock
        # became free with a live client, the wrapper died while it was running.
        finish_session(folder, record, process)
        return True
    if record.daemon is None:
        record.daemon = read_daemon(folder, process, record.token)
        record_browser(process, record)
        write_record(folder, record)
    if (not status(process, record.daemon)
            or (record.idle_ms and time.monotonic() >= record.deadline)):
        finish_session(folder, record, process)
        return True
    return False


class Interrupted(Exception):
    def __init__(self, signum: int) -> None:
        self.signum = signum


def interrupted(signum: int, _frame: Any) -> None:
    raise Interrupted(signum)


def exit_status(code: int) -> int:
    return 128 - code if code < 0 else code


def wait_child(child: subprocess.Popen[Any]) -> int:
    previous = {sig: signal.signal(sig, interrupted) for sig in SIGNALS}
    try:
        return exit_status(child.wait())
    except Interrupted as error:
        for sig in SIGNALS:
            signal.signal(sig, signal.SIG_IGN)
        child.terminate()
        try:
            child.wait(timeout=2)
        except subprocess.TimeoutExpired:
            child.kill()
            child.wait()
        return 128 + error.signum
    finally:
        for sig, handler in previous.items():
            signal.signal(sig, handler)


def process_start(process: Processes) -> int:
    started = process.start(os.getpid())
    if started is None:
        raise OSError("cannot read the browser wrapper start time")
    return started


def run_wrapped(args: list[str]) -> int:
    if args[:1] != ["--"] or len(args) < 2:
        raise ValueError("usage: de browser run -- <command> [args ...]")
    process = Processes()
    started = process_start(process)
    token = secrets.token_hex(16)
    folder = Path(tempfile.mkdtemp(prefix="run-", dir=runtime_directory()))
    try:
        env = child_environment(folder, token, 0)
        env["DE_BROWSER_RUN_DIR"] = str(folder)
        return wait_child(subprocess.Popen(args[1:], env=env))
    finally:
        remaining, unknown = stop_marked(process, token, started)
        if remaining or unknown:
            notice(f"cannot tell whether all wrapped browser processes ended in {folder}; left them alone")
        if not remaining and not unknown:
            shutil.rmtree(folder)


def direct(args: list[str], minutes: float) -> int:
    tool = shutil.which("agent-browser")
    if not tool:
        raise ValueError("agent-browser is missing; install it with npm install -g agent-browser")
    result = subprocess.run([tool, "--version"], text=True, capture_output=True, check=False)
    version = re.search(r"(\d+)\.(\d+)\.(\d+)", result.stdout)
    notes = []
    if version and tuple(map(int, version.groups())) < (0, 45, 1):
        notes.append(f"agent-browser {version[0]} is older than 0.45.1. Continuing.")

    if args == ["--version"] or not args or args == ["--help"]:
        if notes:
            notice(" ".join(notes))
        return exit_status(subprocess.call([tool, *args]))
    session, namespace, headed = browser_settings(args)
    run_folder = os.environ.get("DE_BROWSER_RUN_DIR")
    if run_folder and os.environ.get(MARK) and run_folder == os.environ.get(SOCKET_DIR):
        notes.append("Windowed browser has no idle limit." if headed
                     else "Browser closes when the wrapped command ends.")
        notice(" ".join(notes))
        return wait_child(subprocess.Popen([tool, *args], env={**os.environ, IDLE_TIMEOUT: "0"}))
    process = Processes()
    key = hashlib.sha256(json.dumps((caller(), namespace, session)).encode()).hexdigest()[:16]
    folder = runtime_directory() / key
    private_directory(folder)
    with (folder / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        record = read_record(folder)
        if record is not None and record.uncertain:
            raise ValueError(f"cannot tell which processes remained in {folder}; left them alone")
        if record is not None and status(process, record.client):
            raise ValueError("the previous browser command is still running")
        if record is not None and not record.closed:
            if record.daemon is not None and not status(process, record.daemon):
                finish_session(folder, record, process)
        if record is not None and record.uncertain:
            raise ValueError(f"cannot tell which processes remained in {folder}; left them alone")
        if record is None or record.closed:
            if record is not None:
                notes.append("The previous browser session ended.")
            private_directory(folder / "s")
            idle_ms = 0 if headed else max(1, round(minutes * 60_000))
            record = Record(secrets.token_hex(16), idle_ms, time.monotonic() + idle_ms / 1000,
                            process_start(process))
            write_record(folder, record)
        if not status(process, record.guard):
            guard = subprocess.Popen(
                [sys.executable, str(Path(__file__).resolve()), str(folder), record.token],
                stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
            started = process.start(guard.pid)
            if started is None:
                raise OSError("browser cleanup could not start")
            record.guard = (guard.pid, started)
            write_record(folder, record)
        notes.append(f"Headless browser closes after {record.idle_ms / 60_000:g} idle minutes."
                     if record.idle_ms else "Windowed browser has no idle limit.")
        notice(" ".join(notes))
        env = child_environment(folder / "s", record.token, record.idle_ms)
        env["TMPDIR"] = str(folder / "s")
        child = subprocess.Popen([tool, *args], env=env)
        started = process.start(child.pid)
        record.client = (child.pid, started) if started is not None else None
        write_record(folder, record)
        result_code = wait_child(child)
        record.client = None
        # Give the browser's own shutdown a chance to remove its sockets and profile.
        record.deadline = time.monotonic() + record.idle_ms / 1000 + 0.5
        record.daemon = read_daemon(folder, process, record.token) or record.daemon
        record_browser(process, record)
        write_record(folder, record)
        return result_code


def command(_plugin_root: Path, args: list[str]) -> int:
    try:
        if args[:1] == ["run"]:
            return run_wrapped(args[1:])
        minutes = float(IDLE_MINUTES)
        if args[:1] == ["--idle"]:
            if len(args) < 3:
                raise ValueError("usage: de browser [--idle <minutes>] <agent-browser arguments>")
            minutes = float(args[1])
            if not math.isfinite(minutes) or not 0 < minutes <= (2**32 - 1) / 60_000:
                raise ValueError("idle minutes must be positive and fit in milliseconds")
            args = args[2:]
        return direct(args, minutes)
    except (OSError, ValueError, KeyError, TypeError, IndexError, subprocess.SubprocessError) as error:
        notice(f"cannot tell or run: {error}")
        return 1


if __name__ == "__main__":
    try:
        sys.exit(guard_session(Path(sys.argv[1]), sys.argv[2]))
    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
        notice(f"cannot tell: {error}")
        sys.exit(1)

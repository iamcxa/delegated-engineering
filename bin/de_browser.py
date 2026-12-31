"""Run local test browsers with per-caller sockets and process ownership."""
from __future__ import annotations

import ctypes as c
from dataclasses import dataclass, field
import errno
import fcntl
import hashlib
import json
import math
import os
from pathlib import Path
import re
import secrets
import select
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from typing import Any, Callable, Optional


# See docs/adr/0040-test-browser-idle-close.md.
IDLE_MINUTES = 10
MARK = "DE_BROWSER_OWNER"
RUN_MARK = "DE_BROWSER_RUN_OWNER"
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

    def marked(self, pid: int, token: str, variable: str = MARK) -> bool:
        expected = os.fsencode(f"{variable}={token}")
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

    def matches(self, key: Identity, token: str, variable: str = MARK) -> bool:
        pid, started = key
        return self.start(pid) == started and self.marked(pid, token, variable) and self.start(pid) == started

    def find(self, token: str, since: int = 0, variable: str = MARK) -> tuple[list[Identity], list[int]]:
        owned = []
        unknown = []
        for pid in self.pids():
            try:
                started = self.start(pid)
                if started is not None and started >= since and self.matches((pid, started), token, variable):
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


def signal_marked(process: Processes, key: Identity, token: str, sig: signal.Signals,
                  variable: str = MARK) -> None:
    try:
        if process.matches(key, token, variable):
            os.kill(key[0], sig)
    except (ProcessLookupError, FileNotFoundError):
        pass


def stop_marked(processes: Processes, token: str, since: int = 0,
                variable: str = MARK) -> tuple[list[Identity], list[int]]:
    unknown: set[int] = set()
    seen: set[Identity] = set()
    for sig in (signal.SIGTERM, signal.SIGKILL):
        targets, unreadable = processes.find(token, since, variable)
        found = set(targets)
        for _ in range(5):
            if not unreadable:
                break
            time.sleep(0.1)
            targets, unreadable = processes.find(token, since, variable)
            found.update(targets)
        targets = list(found)
        unknown.update(unreadable)
        if not targets:
            break
        seen.update(targets)
        for key in targets:
            try:
                signal_marked(processes, key, token, sig, variable)
            except OSError:
                unknown.add(key[0])
        time.sleep(0.2)
    targets, unreadable = processes.find(token, since, variable)
    for key in seen:
        if key[0] in unreadable:
            try:
                if processes.start(key[0]) == key[1]:
                    targets.append(key)
            except OSError:
                targets.append(key)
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
    socket: str = "s"
    unmarked_children: list[Identity] = field(default_factory=list)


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
    socket = data.get("socket", "s")
    if (not isinstance(token, str) or not re.fullmatch(r"[0-9a-f]{32}", token)
            or type(data["idle_ms"]) is not int or data["idle_ms"] < 0
            or type(data["deadline"]) not in (float, int) or not math.isfinite(data["deadline"])
            or type(data["created"]) is not int or data["created"] <= 0
            or not isinstance(socket, str) or not re.fullmatch(r"s[0-9a-f]{0,6}", socket)
            or type(data["closed"]) is not bool or type(data["uncertain"]) is not bool):
        raise ValueError("invalid browser record")
    children = data.get("unmarked_children", [])
    if not isinstance(children, list) or any(child is None for child in children):
        raise ValueError("bad browser child identities")
    return Record(token, data["idle_ms"], data["deadline"], data["created"], identity(data["daemon"]),
                  identity(data["browser"]), identity(data["client"]), identity(data["guard"]),
                  data["closed"], data["uncertain"], socket,
                  [child for value in children if (child := identity(value)) is not None])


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


# Union of GLOBAL_FLAGS_WITH_VALUE in agent-browser v0.32.0 and v0.45.1
# cli/src/flags.rs, checked against the two releases' --help.
VALUE_FLAGS = frozenset("""
    --session --namespace --config --cdp --provider -p --profile --args
    --executable-path --extension --init-script --enable --user-agent --proxy
    --proxy-bypass --ca-cert --device --screenshot-dir --screenshot-quality
    --screenshot-format --input-mode --cdp-headers --capabilities --color-scheme
    --download-path --max-output --max-sessions --allowed-domains --capture
    --action-policy --confirm-actions --idle-timeout --engine --model --headers
    --restore-save --restore-check-url --restore-check-text --restore-check-fn
    --session-name --state
""".split())
# The two versions can disagree on whether the next option is a value for these flags.
NEWER_VALUE_FLAGS = frozenset((
    "--capture", "--input-mode", "--max-sessions", "--ca-cert", "--cdp-headers", "--capabilities",
))
# Union of GLOBAL_BOOL_FLAGS in agent-browser v0.32.0 and v0.45.1
# cli/src/flags.rs; checked against each release's --help.
BOOL_FLAGS = frozenset("""--json --headed --webgpu --smooth-scrolling --no-webmcp
    --debug --ignore-https-errors --allow-file-access --hide-scrollbars
    --auto-connect --no-auto-connect --pin-tab --no-pin-tab --no-ca-cert
    --use-system-ca --annotate --content-boundaries --observe --confirm-interactive
    --no-auto-dialog --relaunch -v --verbose -q --quiet --offline --quick --fix""".split())
BLOCKED_FLAGS = frozenset(("--cdp", "--provider", "-p", "--profile"))
# The optional restore name cannot consume a command.
COMMANDS = frozenset("""
    open goto navigate read click dblclick type fill press keydown keyup keyboard hover
    focus check uncheck select drag upload download scroll scrollintoview tap wait
    screenshot pdf snapshot eval connect close back forward reload pushstate get is find
    mouse set network cookies storage tab diff trace profiler record console errors
    highlight inspect clipboard stream frame state flow react vitals dialog auth webmcp
    session plugin skills install upgrade doctor profiles dashboard chat help batch
    key scrollinto quit exit confirm deny window swipe device web-vitals a11y
    removeinitscript mcp plugins poppy
""".split())


def value_option(args: list[str], index: int, tail: Any, name: str, separator: str,
                 value: str, command: Optional[str], plugin_subcommand: Optional[str],
                 flags: dict[str, str], configs: list[str]) -> None:
    # These options belong to the command in 0.45.1, so its parser can still
    # interpret the next token as a global option.
    if ((name == "--state" and command == "wait") or
            (name == "--capabilities" and command in ("plugin", "plugins")
             and plugin_subcommand in ("add", "install"))):
        return
    if not separator and index + 1 < len(args):
        value = args[index + 1]
        if name in NEWER_VALUE_FLAGS and value.startswith("-"):
            raise ValueError(f"{name} cannot take an option as its value ({value})")
        next(tail)
    if name == "--args" and "--user-data-dir" in value:
        raise ValueError("use a temporary browser profile")
    # A trailing "-p" in a text operand has no provider value.
    if value or command is None or index + 1 < len(args):
        flags[name] = value
    if name == "--config":
        configs.append(value)


def bool_option(args: list[str], tail: Any, name: str, separator: str,
                value: str, following: str, flags: dict[str, str]) -> None:
    if not separator and following in ("true", "false"):
        value = args[next(tail)]
    flags[name] = value if separator or value else "true"
    if name == "--auto-connect" and flags[name] != "false":
        raise ValueError("use a locally launched browser without an existing profile or connection")


def cli_options(args: list[str]) -> tuple[Optional[str], dict[str, str], list[str]]:
    command = None
    plugin_subcommand = None
    flags = {}
    configs = []
    tail = iter(range(len(args)))
    for index in tail:
        arg = args[index]
        if arg == "--":
            if command is None:
                raise ValueError("unrecognised browser option")
            # 0.32.0 still parses global flags after this marker.
            continue
        name, separator, value = arg.partition("=")
        following = args[index + 1] if index + 1 < len(args) else ""
        if separator and name not in ("--restore", "--cdp-headers", "--capabilities", "--observe"):
            if command is None:
                raise ValueError("unrecognised browser option")
            continue
        if name == "--restore" and not separator:
            if following and not following.startswith("-") and following not in COMMANDS:
                next(tail)
        elif name in VALUE_FLAGS:
            value_option(args, index, tail, name, separator, value, command,
                         plugin_subcommand, flags, configs)
        elif name in BOOL_FLAGS:
            bool_option(args, tail, name, separator, value, following, flags)
        elif not arg.startswith("-") and command is None:
            command = arg
        elif (not arg.startswith("-") and command in ("plugin", "plugins")
              and plugin_subcommand is None):
            plugin_subcommand = arg
        elif command is None:
            raise ValueError("unrecognised browser option")
    return command, flags, configs


def browser_settings(args: list[str]) -> tuple[str, str, Optional[bool]]:
    command, flags, configs = cli_options(args)
    if "--idle-timeout" in flags:
        raise ValueError("set the managed idle limit with de browser --idle")
    explicit = flags.get("--config") or os.environ.get("AGENT_BROWSER_CONFIG")
    paths = [Path(p) for p in configs] if configs else ([Path(explicit)] if explicit else [
        Path.home() / ".agent-browser/config.json", Path.cwd() / "agent-browser.json"])
    settings: dict[str, Any] = {}
    for path in paths:
        try:
            config = json.loads(path.read_text())
            if not isinstance(config, dict):
                raise ValueError("invalid browser configuration")
            if "--user-data-dir" in str(config.get("args", "")):
                raise ValueError("use a temporary browser profile")
            if (any(config.get(key) for key in ("cdp", "provider", "profile"))
                    or not is_off(config.get("autoConnect"))):
                raise ValueError("use a locally launched browser without an existing profile or connection")
            settings.update(config)
        except FileNotFoundError:
            if explicit:
                raise
    if (BLOCKED_FLAGS.intersection(flags) or flags.get("--auto-connect", "false") != "false"
            or not is_off(os.environ.get("AGENT_BROWSER_AUTO_CONNECT"))
            or not is_off(settings.get("autoConnect")) or command in ("connect", "batch")
            or any(os.environ.get(f"AGENT_BROWSER_{key}") for key in
                   ("CDP", "PROVIDER", "PROFILE"))
            or any(settings.get(key) for key in ("cdp", "provider", "profile"))):
        raise ValueError("use a locally launched browser without an existing profile or connection")
    if "--user-data-dir" in os.environ.get("AGENT_BROWSER_ARGS", ""):
        raise ValueError("use a temporary browser profile")
    session = (flags.get("--session") or os.environ.get("AGENT_BROWSER_SESSION")
               or settings.get("session") or "default")
    namespace = (flags.get("--namespace") or os.environ.get("AGENT_BROWSER_NAMESPACE")
                 or settings.get("namespace") or "")
    for name in (session, namespace):
        if not isinstance(name, str) or (name and not re.fullmatch(r"[A-Za-z0-9_-]+", name)):
            raise ValueError("invalid browser session or namespace")
    headed = flags.get("--headed", os.environ.get("AGENT_BROWSER_HEADED"))
    if headed is None and "headed" in settings:
        headed = "true" if settings["headed"] is True else "false"
    return session, namespace, enabled(headed) if headed is not None else None


def is_off(value: Any) -> bool:
    return value is None or value is False or value == 0 or (
        isinstance(value, str) and value.lower() in ("", "0", "false", "no"))


def enabled(value: str) -> bool:
    return value in ("1", "true")


def child_environment(folder: Path, token: str, idle_ms: int) -> dict[str, str]:
    return {**os.environ, MARK: token, SOCKET_DIR: str(folder), IDLE_TIMEOUT: str(idle_ms)}


def read_daemon(folder: Path, process: Processes, record: Record) -> Optional[Identity]:
    socket = folder / record.socket
    paths = [*socket.glob("*.pid"), *socket.glob("namespaces/*/run/*.pid")]
    for path in paths:
        try:
            pid = int(path.read_text().strip())
        except FileNotFoundError:
            continue
        if pid <= 1:
            continue
        started = process.start(pid)
        if started is not None and process.matches((pid, started), record.token):
            return pid, started
    return None


def status(process: Processes, key: Optional[Identity]) -> bool:
    return key is not None and process.start(key[0]) == key[1]


def stop_children(process: Processes, children: list[Identity]) -> list[Identity]:
    """Stop children whose identities were captured while their parent owned them."""
    remaining = children
    for sig, grace in ((signal.SIGTERM, 2.0), (signal.SIGKILL, 0.2)):
        for key in remaining:
            try:
                if status(process, key):
                    os.kill(key[0], sig)
            except (ProcessLookupError, FileNotFoundError):
                pass
            except OSError:
                # Keep the identity until we can confirm it has gone.
                continue
        deadline = time.monotonic() + grace
        while remaining:
            live = []
            for key in remaining:
                try:
                    if status(process, key):
                        live.append(key)
                except OSError:
                    live.append(key)
            remaining = live
            if not remaining or time.monotonic() >= deadline:
                break
            time.sleep(0.025)
    return remaining


def record_browser(process: Processes, record: Record) -> None:
    daemon = record.daemon
    if daemon is None or not status(process, daemon):
        return
    if sys.platform != "darwin" and status(process, record.browser):
        return
    children = []
    marked = None
    # read_daemon verified the daemon's mark. On macOS a child can hide its
    # environment, so save its identity while that same daemon is its parent.
    for pid in process.pids():
        try:
            info = process.info(pid)
            if info is not None and info[1] == daemon[0]:
                candidate = (pid, info[0])
                if process.matches(candidate, record.token):
                    marked = candidate
                    if sys.platform != "darwin":
                        break
                elif sys.platform == "darwin" and process.info(pid) == info:
                    children.append(candidate)
        except (FileNotFoundError, ProcessLookupError):
            continue
    if status(process, daemon):
        record.unmarked_children = list(dict.fromkeys(
            [key for key in record.unmarked_children if status(process, key)] + children))
        record.browser = marked or next(iter(record.unmarked_children), None) or record.browser


def finish_session(folder: Path, record: Record, process: Processes) -> None:
    if sys.platform == "darwin":
        try:
            record.daemon = record.daemon or read_daemon(folder, process, record)
            record_browser(process, record)
        except OSError:
            pass  # Cleanup can still use the previously recorded identities and the mark.
    children = stop_children(process, record.unmarked_children)
    unreadable = set()
    if record.browser is not None and record.browser not in record.unmarked_children:
        try:
            signal_marked(process, record.browser, record.token, signal.SIGTERM)
        except OSError:
            unreadable.add(record.browser[0])
    remaining, unknown = stop_marked(process, record.token, record.created)
    unreadable.update(unknown)
    known = (record.daemon, record.browser, record.client)
    record.uncertain = bool(remaining or unreadable or children)
    record.closed = not remaining and not children and not any(key and key[0] in unreadable for key in known)
    if not record.uncertain:
        try:
            shutil.rmtree(folder / record.socket)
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
        record.daemon = read_daemon(folder, process, record)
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


def wait_child(child: subprocess.Popen[Any], cleanup: Optional[Callable[[], None]] = None) -> int:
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
        try:
            if cleanup is not None:
                for sig in SIGNALS:
                    signal.signal(sig, signal.SIG_IGN)
                cleanup()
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
    env = {**os.environ, MARK: token, RUN_MARK: token, SOCKET_DIR: str(folder)}

    def cleanup() -> None:
        remaining, unknown = stop_marked(process, token, started, RUN_MARK)
        if remaining or unknown:
            notice(f"cannot tell whether all wrapped browser processes ended in {folder}; left them alone")
        if not remaining and not unknown:
            shutil.rmtree(folder)

    try:
        child = subprocess.Popen(args[1:], env=env)
    except OSError:
        shutil.rmtree(folder)
        raise
    return wait_child(child, cleanup)


def session_record(folder: Path, process: Processes, requested: Optional[bool],
                   minutes: float, notes: list[str]) -> Record:
    record = read_record(folder)
    if record is not None:
        ambiguous = record.uncertain
        if status(process, record.client) or record.uncertain or (
                not record.closed and record.daemon is not None and not status(process, record.daemon)):
            finish_session(folder, record, process)
        if record.uncertain and not record.closed:
            raise ValueError(f"cannot tell which processes remained in {folder}; left them alone")
        if not record.closed and requested is not None and requested != (record.idle_ms == 0):
            finish_session(folder, record, process)
            if not record.closed:
                raise ValueError(f"cannot tell whether the previous browser ended in {folder}")
        if not record.closed:
            return record
        notes.append("The previous browser session ended.")
        if ambiguous or record.uncertain:
            notes.append(f"Could not tell about unreadable processes in {folder}. Left them alone.")
    idle_ms = 0 if requested else max(1, round(minutes * 60_000))
    socket = f"s{secrets.token_hex(3)}" if (folder / "s").exists() else "s"
    private_directory(folder / socket)
    record = Record(secrets.token_hex(16), idle_ms, time.monotonic() + idle_ms / 1000,
                    process_start(process), socket=socket)
    write_record(folder, record)
    return record


def start_guard(folder: Path, record: Record, process: Processes) -> None:
    if status(process, record.guard):
        return
    guard = subprocess.Popen(
        [sys.executable, str(Path(__file__).resolve()), str(folder), record.token],
        stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        env={key: value for key, value in os.environ.items() if key not in (MARK, RUN_MARK)},
        start_new_session=True,
    )
    started = process.start(guard.pid)
    if started is None:
        raise OSError("browser cleanup could not start")
    record.guard = (guard.pid, started)
    write_record(folder, record)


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
    process = Processes()
    owner = os.environ.get(RUN_MARK) or caller()
    key = hashlib.sha256(json.dumps((owner, namespace, session)).encode()).hexdigest()[:16]
    folder = runtime_directory() / key
    private_directory(folder)
    with (folder / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        record = session_record(folder, process, headed, minutes, notes)
        start_guard(folder, record, process)
        notes.append(f"Headless browser closes after {record.idle_ms / 60_000:g} idle minutes."
                     if record.idle_ms else "Windowed browser has no idle limit.")
        notice(" ".join(notes))
        env = child_environment(folder / record.socket, record.token, record.idle_ms)
        env["TMPDIR"] = str(folder / record.socket)
        env["AGENT_BROWSER_HEADED"] = "1" if record.idle_ms == 0 else "0"
        child = subprocess.Popen([tool, *args], env=env)
        started = process.start(child.pid)
        record.client = (child.pid, started) if started is not None else None
        write_record(folder, record)
        result_code = wait_child(child)
        record.client = None
        # Give the browser's own shutdown a chance to remove its sockets and profile.
        record.deadline = time.monotonic() + record.idle_ms / 1000 + 0.5
        try:
            record.daemon = read_daemon(folder, process, record) or record.daemon
            record_browser(process, record)
        except OSError:
            # The client already completed. The guard can retry ownership discovery.
            pass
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


def watch_design(args: list[str]) -> int:
    """Own a screenshot browser until it exits or its caller closes the pipe."""
    process = Processes()
    started = process_start(process)
    token = secrets.token_hex(16)
    child = subprocess.Popen(args, env={**os.environ, MARK: token}, stdin=subprocess.DEVNULL,
                             start_new_session=True)
    child_start = process.start(child.pid)
    try:
        while child.poll() is None and not select.select([sys.stdin], [], [], 0.05)[0]:
            pass
    finally:
        children = stop_children(process, [(child.pid, child_start)]) if child_start is not None else []
        remaining, unknown = stop_marked(process, token, started)
        if children or remaining or unknown:
            notice("cannot tell whether every screenshot process ended. Left unreadable processes alone.")
    return exit_status(child.poll() or 0)


if __name__ == "__main__":
    try:
        if sys.argv[1:2] == ["--watch-design"]:
            sys.exit(watch_design(sys.argv[2:]))
        sys.exit(guard_session(Path(sys.argv[1]), sys.argv[2]))
    except (OSError, ValueError, KeyError, TypeError, IndexError) as error:
        notice(f"cannot tell: {error}")
        sys.exit(1)

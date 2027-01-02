"""Exercise the browser entry point with isolated, disposable processes."""
from contextlib import contextmanager
import fcntl
from concurrent.futures import ThreadPoolExecutor
from functools import partial
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

BIN = Path(__file__).resolve().parents[1] / "bin"
sys.path.insert(0, str(BIN))
import de_temp
from de_browser import MARK, Processes, finish_session, read_record, session_record, stop_marked
import de_browser

# The stand-in daemon has its own idle timeout and launches a detached browser
# substitute. Neither knows about the wrapper's record or cleanup procedure.
STAND_IN = r"""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import time

def spawn(*args, env=None):
    return subprocess.Popen([sys.executable, __file__, *args], start_new_session=True,
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL, env=env)

if sys.argv[1:] == ["--version"]:
    print("agent-browser " + os.getenv("TEST_BROWSER_VERSION", "0.45.1"))
    sys.exit(0)
if "install" in sys.argv[1:] and not {"plugin", "plugins"}.intersection(sys.argv[1:]):
    print(json.dumps({"installed": True}))
    sys.exit(0)
if sys.argv[1] == "browser":
    if len(sys.argv) > 2:
        Path(sys.argv[2]).write_text(str(os.getpid()))
    time.sleep(60)
    sys.exit(0)
if sys.argv[1:] == ["dashboard", "start"]:
    spawn("browser", os.environ["TEST_HELPER_PID_FILE"])
    while not Path(os.environ["TEST_HELPER_PID_FILE"]).exists():
        time.sleep(.02)
    sys.exit(0)
def option(flag):
    return sys.argv[sys.argv.index(flag) + 1] if flag in sys.argv else None

socket_root = Path(os.environ["AGENT_BROWSER_SOCKET_DIR"])
if sys.argv[1] != "daemon":
    namespace = option("--namespace") or os.environ.get("AGENT_BROWSER_NAMESPACE")
    session = option("--session") or os.environ.get("AGENT_BROWSER_SESSION") or "default"
    root = socket_root / "namespaces" / namespace / "run" if namespace else socket_root
    root.mkdir(parents=True, exist_ok=True)
else:
    root, session = Path(sys.argv[2]), sys.argv[3]
pid_file, socket = root / f"{session}.pid", root / f"{session}.sock"
activity = root / "activity"
if sys.argv[1] == "daemon":
    override = os.environ.get("TEST_BROWSER_EXECUTABLE")
    report = os.environ.get("TEST_UNMARKED_PID_FILE")
    if override:
        browser = subprocess.Popen([override], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   start_new_session=True)
    elif report:
        browser = spawn("browser", report, env={})
    else:
        browser = spawn("browser")
    pid_file.write_text(str(os.getpid()))
    socket.touch()
    limit = int(os.environ.get("AGENT_BROWSER_IDLE_TIMEOUT_MS", "3600000")) / 1000
    try:
        while not (root / "close").exists():
            if limit and time.time() - activity.stat().st_mtime >= limit:
                break
            time.sleep(.02)
    finally:
        browser.terminate()
        browser.wait()
        pid_file.unlink(missing_ok=True)
        socket.unlink(missing_ok=True)
    sys.exit(0)
if sys.argv[-1] == "close":
    (root / "close").touch()
else:
    activity.touch()
    if sys.argv[-2:-1] == ["screenshot"]:
        Path(sys.argv[-1]).write_bytes(b"shot")
    if not pid_file.exists():
        spawn("daemon", str(root), session)
        while not socket.exists():
            time.sleep(.02)
    if sys.argv[-1] == "busy":
        while not (root / "release").exists():
            activity.touch()
            time.sleep(.02)
print(json.dumps({"pid": int(pid_file.read_text()), "args": sys.argv[1:],
                  "headed": os.getenv("AGENT_BROWSER_HEADED"), "idle": os.getenv("AGENT_BROWSER_IDLE_TIMEOUT_MS"),
                  "executable": os.getenv("AGENT_BROWSER_EXECUTABLE_PATH")}
                 if pid_file.exists() else {"closed": True}))
if sys.argv[-1] == "failure":
    sys.exit(17)
"""

WRAPPED = r"""
import os
from pathlib import Path
import subprocess
import sys
import time
child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"],
                         start_new_session=True, stdout=subprocess.DEVNULL,
                         stderr=subprocess.DEVNULL, env={} if len(sys.argv) > 3 else None)
Path(sys.argv[1]).write_text(str(child.pid))
if len(sys.argv) > 3:
    Path(sys.argv[1] + ".script").write_text(str(os.getpid()))
    while not Path(sys.argv[1] + ".release").exists():
        time.sleep(.02)
if sys.argv[2] == "block":
    time.sleep(60)
elif sys.argv[2] == "long":
    time.sleep(.8)
    if child.poll() is not None:
        sys.exit(5)
sys.exit(17 if sys.argv[2] == "failure" else 0)
"""

RESTRICTED_BROWSER = r"""
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

int main(void) {
    FILE *report = fopen(getenv("TEST_BROWSER_PID_FILE"), "w");
    if (!report) return 1;
    fprintf(report, "%d\n", getpid());
    fclose(report);
    sleep(60);
    return 0;
}
"""

CALLER_JOB = r"""
import os
from pathlib import Path
import subprocess
import sys
import time

report, orphan, de, *args = sys.argv[1:]
leaf = "import os, sys, time; from pathlib import Path; Path(sys.argv[1]).write_text(str(os.getpid())); time.sleep(60)"
job = leaf
if orphan == "yes":
    job = (
        "import subprocess, sys, time; from pathlib import Path\n"
        "subprocess.Popen([sys.executable, '-c', sys.argv[2], sys.argv[1]])\n"
        "while not Path(sys.argv[1] + '.orphan').exists(): time.sleep(.02)\n"
    )
parent = subprocess.Popen([sys.executable, "-c", job, report, leaf], start_new_session=True,
                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
Path(report + ".parent").write_text(str(parent.pid))
while not Path(report).exists():
    time.sleep(.02)
os.execv(sys.executable, [sys.executable, de, "browser", *args])
"""

SEALED_CHILD = r"""
import ctypes
import os
from pathlib import Path
import sys
import time

# PR_SET_DUMPABLE = 0 denies same-user reads of /proc/<pid>/environ.
assert ctypes.CDLL(None).prctl(4, 0, 0, 0, 0) == 0
Path(sys.argv[1]).write_text(str(os.getpid()))
time.sleep(60)
"""

HOLD = r"""
from pathlib import Path
import sys
import time

report = Path(sys.argv[1])
report.touch()
while not report.with_suffix(".release").exists():
    time.sleep(.02)
"""

ADOPTED_EXIT = r"""
import os
from pathlib import Path
import signal
import sys
import time

report, mode = sys.argv[1:]
report = Path(report)
reader, writer = os.pipe()
parent = os.fork()
if parent == 0:
    os.close(reader)
    os.setsid()
    leaf = os.fork()
    if leaf == 0:
        os.close(writer)
        os.close(1)
        os.close(2)
        signal.alarm(12)
        signal.pause()
        os._exit(0)
    os.write(writer, str(leaf).encode())
    os._exit(0)
os.close(writer)
leaf = int(os.read(reader, 32))
os.close(reader)
os.waitpid(parent, 0)
report.with_suffix('.tmp').write_text(f'{os.getpid()} {leaf}')
report.with_suffix('.tmp').replace(report)

if mode == 'reap':
    os.kill(leaf, signal.SIGKILL)
    deadline = time.monotonic() + 1
    while time.monotonic() < deadline:
        try:
            os.kill(leaf, 0)
        except ProcessLookupError:
            sys.exit(0)
        time.sleep(.01)
    sys.exit(42)

deadline = time.monotonic() + 8
while time.monotonic() < deadline:
    if report.with_suffix('.release').exists():
        sys.exit(int(mode))
    time.sleep(.005)
sys.exit(43)
"""

TRAP_EXIT = r"""
import os, signal, subprocess, sys, time
from pathlib import Path
report = Path(sys.argv[1])
leaf = int(subprocess.check_output(["/bin/sh", "-c", "/usr/bin/setsid /bin/sleep 30 >/dev/null 2>&1 & echo $!"]))
def stop(*_):
    os.kill(leaf, signal.SIGKILL)
    deadline = time.monotonic() + 1
    while time.monotonic() < deadline:
        try:
            os.kill(leaf, 0)
        except ProcessLookupError:
            report.write_text("gone")
            sys.exit(0)
        time.sleep(.01)
    report.write_text("visible")
    sys.exit(42)
signal.signal(signal.SIGTERM, stop)
report.with_suffix(".ready").touch()
time.sleep(8)
"""

SIGNAL_DRIVER = r"""
import fcntl
import os
from pathlib import Path
import signal
import subprocess
import sys
import time
import de_browser

mode, ready, *args = sys.argv[1:]
if mode == "lock":
    flock = fcntl.flock
    def announce_lock(fd, operation):
        Path(ready).write_text(str(os.getpid()))
        return flock(fd, operation)
    fcntl.flock = announce_lock
elif mode == "double":
    set_handler = signal.signal
    def repeat_during_cleanup(sig, handler):
        if sig == signal.SIGHUP and handler == signal.SIG_IGN:
            os.kill(os.getpid(), signal.SIGTERM)
        return set_handler(sig, handler)
    signal.signal = repeat_during_cleanup
elif mode == "poll":
    poll = subprocess.Popen.poll
    report = Path(ready)
    paused = report.with_suffix(".polled")

    def pause_after_poll(child):
        code = poll(child)
        if code is None and report.exists() and not paused.exists():
            paused.touch()
            deadline = time.monotonic() + 5
            while not paused.with_suffix(".resume").exists() and time.monotonic() < deadline:
                time.sleep(.005)
        return code

    subprocess.Popen.poll = pause_after_poll
sys.exit(de_browser.command(Path.cwd(), args))
"""


def root_is_a_file(root, row, outside):
    root.write_text("in the way")


def root_is_a_link(root, row, outside):
    root.symlink_to(outside)


def parent_is_a_file(root, row, outside):
    root.parent.rmdir()
    root.parent.write_text("in the way")


def bad_folder(root, row, outside, name, kind):
    """Put `kind` (a file, a link or a mode) where the root (`.`) or a folder of it belongs."""
    root.mkdir(mode=0o700, exist_ok=True)
    for part in {"registry", "work"} - {name} if name != "." else ():
        (root / part).mkdir(mode=0o700)
    path = root / name
    if kind == "file":
        path.write_text("in the way")
    elif kind == "link":
        path.symlink_to(outside)
    else:
        path.mkdir(exist_ok=True)
        path.chmod(kind)


def bad_row(root, row, outside, kind):
    for folder in (root, root / "registry", root / "work"):
        folder.mkdir(mode=0o700)
    file = root / "registry" / row
    contents = {"garbage": "{", "deep": "[" * 100000, "list": "[]", "closed": "{}"}
    if kind == "folder":
        file.mkdir()
    elif kind == "link":
        file.symlink_to(outside / "file")
    elif kind == "fifo":
        os.mkfifo(file)
    else:
        file.write_text(contents[kind])
        file.chmod(0 if kind == "closed" else 0o600)


def unusable_registries():
    """Each plants one fault, given the scratch root, the row's file name and a folder outside."""
    folders = [(name, kind) for name in ("registry", "work") for kind in ("file", "link")]
    folders.append((".", 0o755))
    if os.getuid() != 0:
        folders += [(name, mode) for name in (".", "registry") for mode in (0o500, 0o000)]
    faults = {"the root is a file": root_is_a_file, "the root is a link": root_is_a_link,
              "the root's parent is a file": parent_is_a_file}
    faults.update({f"{name} is {kind}": partial(bad_folder, name=name, kind=kind)
                   for name, kind in folders})
    faults.update({f"the row is {kind}": partial(bad_row, kind=kind)
                   for kind in ("folder", "link", "fifo", "garbage", "deep", "list", "closed")})
    return faults


@unittest.skipUnless(sys.platform in ("darwin", "linux"), "requires a Unix process reader")
class BrowserTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory(prefix="db-", dir=os.environ.get("DE_BROWSER_TEST_TMP"))
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.home = self.root / "home"
        self.home.mkdir()
        if sys.platform == "darwin":
            self.downloaded = (self.home / ".agent-browser/browsers/chrome-100/chrome-mac-arm64"
                               / "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing")
            self.downloaded.parent.mkdir(parents=True)
            self.downloaded.write_text("#!/bin/sh\nexit 1\n")
            self.downloaded.chmod(0o700)
        tool = self.root / "agent-browser"
        tool.write_text(f"#!{sys.executable}\n" + STAND_IN)
        tool.chmod(0o700)
        self.process = Processes()
        self.env = {
            "PATH": str(self.root), "HOME": str(self.home), "XDG_RUNTIME_DIR": str(self.root),
            "CODEX_THREAD_ID": "caller-a", "DE_SCRATCH_ROOT": str(self.root / "scratch"),
        }
        # Some cases run the session functions in this process.
        stand_ins = patch.dict(os.environ, {key: self.env[key]
                                            for key in ("DE_SCRATCH_ROOT", "XDG_RUNTIME_DIR")})
        stand_ins.start()
        self.addCleanup(stand_ins.stop)
        self.addCleanup(self.clean_sessions)

    def clean_sessions(self):
        for record in self.records():
            if "token" in record:
                stop_marked(self.process, record["token"])

    def paths(self):
        return list(self.root.glob("de-browser-*/*/record.json"))

    def records(self):
        return [json.loads(path.read_text()) for path in self.paths()]

    def wait_until(self, condition, timeout=4):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            result = condition()
            if result:
                return result
            time.sleep(.025)
        self.fail("the expected process or file state did not arrive")

    def run_de(self, *args, caller="caller-a", cwd=None, **env):
        return subprocess.run([sys.executable, str(BIN / "de"), "browser", *args],
                              env={**self.env, "CODEX_THREAD_ID": caller, **env},
                              cwd=cwd, text=True, capture_output=True, timeout=8)

    def open_session(self, *args, caller="caller-a", minutes=".02", **env):
        result = self.run_de("--idle", minutes, *args, "open", caller=caller, **env)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(result.stderr)
        return result

    def daemon_gone(self, record):
        return not self.process.find(record["token"])[0]

    def signal_identity(self, key, sig):
        self.assertEqual(self.process.start(key[0]), key[1])
        os.kill(key[0], sig)

    def restricted_browser(self):
        source = self.root / "browser.c"
        source.write_text(RESTRICTED_BROWSER)
        browser = self.root / "browser"
        subprocess.run(["cc", "-o", str(browser), str(source)], check=True, capture_output=True)
        subprocess.run(["codesign", "--force", "-o", "restrict", "-s", "-", str(browser)],
                       check=True, capture_output=True)
        return browser

    def reported_browser(self, report):
        def identity():
            if report.exists() and (pid := report.read_text().strip()):
                start = self.process.start(int(pid))
                if start is not None:
                    return int(pid), start
            return None

        key = self.wait_until(identity)

        def cleanup():
            if de_browser.status(self.process, key):
                self.signal_identity(key, signal.SIGKILL)

        self.addCleanup(cleanup)
        return key

    def rows(self, scratch=None):
        registry = (scratch or self.root / "scratch") / "registry"
        return {file.name: json.loads(file.read_text()) for file in registry.glob("*.json")}

    def row_name(self, folder):
        return "browser-" + hashlib.sha256(os.fsencode(os.path.realpath(folder))).hexdigest()[:16]

    def session_folder(self, runtime, session="default", caller="caller-a"):
        key = hashlib.sha256(json.dumps((f"codex:{caller}", "", session)).encode()).hexdigest()[:16]
        return runtime / f"de-browser-{os.getuid()}" / key

    def closed(self, folder):
        self.wait_until(lambda: read_record(folder).closed, timeout=8)

    def temp(self, *args):
        return subprocess.run([sys.executable, str(BIN / "de"), "temp", *args], env=self.env,
                              text=True, capture_output=True, timeout=30)

    def listed(self):
        ran = self.temp("list")
        self.assertEqual(ran.returncode, 0, ran.stderr)
        return {path: code for code, path, _ in (line.split("\t") for line in ran.stdout.splitlines())}

    def contents(self, base):
        seen = {}
        for current, folders, files in os.walk(base):
            for name in folders + files:
                path = os.path.join(current, name)
                mode = os.lstat(path).st_mode
                seen[os.path.relpath(path, base)] = (
                    mode, Path(path).read_bytes() if stat.S_ISREG(mode) else None)
        return seen

    def run_wrapper(self, *command, incomplete=False, cwd=None, **env):
        """`de browser run` with its process check answering as told; a busy host cannot change it."""
        script = (
            "import sys\n"
            "import de_browser\n"
            "incomplete = sys.argv.pop(1) == 'incomplete'\n"
            "if sys.platform == 'linux':\n"
            "    de_browser.stop_adopted = lambda *args, **kwargs: incomplete\n"
            "else:\n"
            "    de_browser.stop_marked = lambda *args, **kwargs: ([], [1] if incomplete else [])\n"
            "sys.exit(de_browser.command(None, ['run', '--', *sys.argv[1:]]))\n"
        )
        return subprocess.run([sys.executable, "-B", "-c", script, "incomplete" if incomplete else "clean",
                               *command], env={**self.env, "PYTHONPATH": str(BIN), **env},
                              cwd=cwd, capture_output=True, text=True, timeout=12)

    def test_the_registry_shows_open_sessions_and_the_sweep_leaves_them(self):
        runtime = Path(os.path.realpath(self.root))
        made = self.temp("new", "used")
        self.assertEqual(made.returncode, 0, made.stderr)
        scratch = Path(made.stdout.rstrip("\n"))
        self.open_session("--session", "kept", "--headed", DE_SCRATCH_NOW="1000000")
        row_file, = (self.root / "scratch" / "registry").glob("browser-*.json")
        written = row_file.read_bytes()
        # A caller uses the scratch folder: `record.json` is written again.
        used = self.run_de("--session", "kept", "screenshot", str(scratch / "kept.png"),
                           DE_SCRATCH_NOW="2000000")
        self.assertEqual(used.returncode, 0, used.stderr)
        self.assertEqual((scratch / "kept.png").read_bytes(), b"shot")
        self.open_session("--session", "ended", "--headed")
        self.assertEqual(len([name for name in self.rows() if name.startswith("browser-")]), 2)
        self.assertEqual(self.run_de("--session", "ended", "close").returncode, 0)
        ended = self.session_folder(runtime, "ended")
        self.closed(ended)
        # The guard takes the row away after it has written the record.
        row = self.root / "scratch" / "registry" / f"{self.row_name(ended)}.json"
        self.wait_until(lambda: not row.exists(), timeout=8)

        folder = self.session_folder(runtime, "kept")
        name = self.row_name(folder)
        rows = {key: value for key, value in self.rows().items() if key.startswith("browser-")}
        self.assertEqual(list(rows), [f"{name}.json"])
        self.assertEqual(rows[f"{name}.json"], {
            "version": 1, "kind": "browser", "id": name, "path": str(folder),
            "made": de_temp.stamp(1000000), "last_used": de_temp.stamp(1000000)})
        self.assertEqual(row_file.read_bytes(), written)

        browser_root = folder.parent
        before = self.contents(browser_root), row_file.read_bytes()
        later = de_temp.settings_from({**self.env, "DE_SCRATCH_NOW": repr(time.time() + 48 * 3600)})
        swept = {row.path: row.code for row in de_temp.sweep(later)}
        self.assertEqual(swept, {str(Path(os.path.realpath(scratch))): "removed", str(folder): "browser"})
        self.assertFalse(scratch.exists())
        self.assertEqual({row.path: row.code for row in de_temp.sweep(later)}, {str(folder): "browser"})
        self.assertEqual((self.contents(browser_root), row_file.read_bytes()), before)
        self.assertEqual(self.listed(), {str(folder): "browser"})

    def test_a_run_folder_is_in_the_registry_while_it_exists(self):
        seen = self.root / "seen.json"
        script = ("import json, os, sys; from pathlib import Path; "
                  "registry = Path(os.environ['DE_SCRATCH_ROOT']) / 'registry'; "
                  "Path(sys.argv[1]).write_text(json.dumps([os.environ['AGENT_BROWSER_SOCKET_DIR'], "
                  "[json.loads(f.read_text()) for f in registry.glob('*.json')]]))")
        result = self.run_wrapper(sys.executable, "-c", script, str(seen))
        self.assertEqual(result.returncode, 0, result.stderr)
        folder, (row,) = json.loads(seen.read_text())
        self.assertEqual((row["kind"], row["path"], row["id"]),
                         ("browser", os.path.realpath(folder), self.row_name(folder)))
        self.assertFalse(os.path.exists(folder))
        self.assertEqual(self.rows(), {})
        self.assertEqual(self.run_de("run", "--", str(self.root / "no-such-command")).returncode, 1)
        self.assertEqual(self.rows(), {})

    def test_a_run_row_stays_while_the_folder_it_names_exists_whatever_cleanup_removed(self):
        # The name `de` got for its run folder is here another folder than the one made.
        script = (
            "import os, sys, tempfile\n"
            "import de_browser\n"
            "other = sys.argv.pop(1)\n"
            "made = tempfile.mkdtemp\n"
            "def apart(*args, **kwargs):\n"
            "    name = os.path.join(other, os.path.basename(made(*args, **kwargs)))\n"
            "    if sys.argv[1] == 'no-such-command':\n"
            "        os.mkdir(name)\n"
            "    return name\n"
            "tempfile.mkdtemp = apart\n"
            "if sys.platform == 'linux':\n"
            "    de_browser.stop_adopted = lambda *args, **kwargs: False\n"
            "else:\n"
            "    de_browser.stop_marked = lambda *args, **kwargs: ([], [])\n"
            "command = [sys.argv[1]] if sys.argv[1] == 'no-such-command' else "
            "[sys.executable, '-c', sys.argv[1]]\n"
            "sys.exit(de_browser.command(None, ['run', '--', *command]))\n"
        )
        runtime = Path(os.path.realpath(self.root))
        makes = "import os, sys; os.mkdir(os.environ['AGENT_BROWSER_SOCKET_DIR']); sys.exit(7)"
        kept = set()
        cases = (("the command makes the other folder", makes, 7),
                 ("nothing is at the other name", "pass", 1),
                 # The folder at the other name is there to be removed when the start fails.
                 ("the command cannot be started", "no-such-command", 1))
        for number, (case, command, code) in enumerate(cases):
            with self.subTest(case):
                other = self.root / f"other-{number}"
                other.mkdir()
                ran = subprocess.run([sys.executable, "-B", "-c", script, str(other), command],
                                     env={**self.env, "PYTHONPATH": str(BIN)},
                                     capture_output=True, text=True, timeout=12)
                self.assertEqual(ran.returncode, code, ran.stderr)
                self.assertEqual(list(other.iterdir()), [])
                folder, = set(map(str, runtime.glob("de-browser-*/run-*"))) - kept
                kept.add(folder)
                self.assertEqual({row["path"] for row in self.rows().values()}, kept)
                self.assertEqual(self.listed(), {path: "browser" for path in kept})

    def test_a_run_retires_no_row_but_the_one_under_its_fixed_name(self):
        # The folder removed is another than the one the row names, which is then
        # swapped for a link to a gone folder that has a row of its own.
        script = (
            "import glob, os, subprocess, sys, tempfile\n"
            "from pathlib import Path\n"
            "import de_browser, de_temp\n"
            "other, prior, root, program = sys.argv[1:]\n"
            "de_temp.browser_row(Path(prior), True)\n"
            "made = tempfile.mkdtemp\n"
            "def apart(*args, **kwargs):\n"
            "    return os.path.join(other, os.path.basename(made(*args, **kwargs)))\n"
            "tempfile.mkdtemp = apart\n"
            "start = subprocess.Popen\n"
            "def swapped(args, env=None, **kwargs):\n"
            "    if env is not None and env.get(de_browser.SOCKET_DIR, '').startswith(other):\n"
            "        os.mkdir(env[de_browser.SOCKET_DIR])\n"
            "        name = os.path.basename(env[de_browser.SOCKET_DIR])\n"
            "        named, = glob.glob(os.path.join(root, 'de-browser-*', name))\n"
            "        os.rmdir(named)\n"
            "        os.symlink(prior, named)\n"
            "    return start(args, env=env, **kwargs)\n"
            "subprocess.Popen = swapped\n"
            "if sys.platform == 'linux':\n"
            "    de_browser.stop_adopted = lambda *args, **kwargs: False\n"
            "else:\n"
            "    de_browser.stop_marked = lambda *args, **kwargs: ([], [])\n"
            "command = [program] if program == 'no-such-command' else [program, '-c', 'pass']\n"
            "sys.exit(de_browser.command(None, ['run', '--', *command]))\n"
        )
        runtime = Path(os.path.realpath(self.root))
        cases = (("the command runs", sys.executable, 0),
                 ("the command cannot be started", "no-such-command", 1))
        for number, (case, program, code) in enumerate(cases):
            with self.subTest(case):
                other, prior = runtime / f"other-{number}", runtime / f"prior-{number}"
                other.mkdir()
                ran = subprocess.run(
                    [sys.executable, "-B", "-c", script, str(other), str(prior), str(runtime), program],
                    env={**self.env, "PYTHONPATH": str(BIN)}, capture_output=True, text=True, timeout=12)
                self.assertEqual(ran.returncode, code, ran.stderr)
                named, = [link for link in runtime.glob("de-browser-*/run-*")
                          if os.readlink(link) == str(prior)]
                listed = self.listed()
                self.assertEqual({path: listed.get(path) for path in (str(prior), str(named))},
                                 {str(prior): "gone", str(named): "replaced"})

    def test_a_run_folder_whose_cleanup_is_incomplete_stays_listed(self):
        result = self.run_wrapper(sys.executable, "-c", "pass", incomplete=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        folder, = self.root.glob("de-browser-*/run-*")
        folder = os.path.realpath(folder)
        self.assertEqual([row["path"] for row in self.rows().values()], [folder])
        self.assertEqual(self.listed(), {folder: "browser"})

    def meet_registry_fault(self, case, plant):
        """One fault, in folders of its own, so that the faults can be met side by side."""
        runtime, outside = case / "run", case / "outside"
        root = case / "parent" / "scratch"
        for made in (runtime, outside, root.parent):
            made.mkdir(mode=0o700, parents=True)
        (outside / "file").write_text("not ours")
        folder = self.session_folder(runtime)
        plant(root, self.row_name(folder) + ".json", outside)
        untouched = self.contents(outside)
        env = {"XDG_RUNTIME_DIR": str(runtime), "DE_SCRATCH_ROOT": str(root)}
        try:
            opened = self.run_de("open", "--headed", **env)
            self.assertEqual(opened.returncode, 0, opened.stderr)
            self.assertIn("pid", json.loads(opened.stdout))
            self.assertEqual(self.run_de("close", **env).returncode, 0)
            # The guard marks the session closed on its next look, up to a second later.
            self.closed(folder)
            ran = self.run_wrapper(sys.executable, "-c", "pass", **env)
            self.assertEqual(ran.returncode, 0, ran.stderr)
            self.assertEqual(list(runtime.glob("de-browser-*/run-*")), [])
            self.assertEqual(self.contents(outside), untouched)
        finally:
            for sealed in (root, root / "registry"):
                if sealed.is_dir() and not sealed.is_symlink():
                    sealed.chmod(0o700)

    def test_an_unusable_registry_leaves_the_browser_commands_succeeding(self):
        faults = unusable_registries()
        with ThreadPoolExecutor(len(faults)) as pool:
            met = {fault: pool.submit(self.meet_registry_fault, self.root / str(number), plant)
                   for number, (fault, plant) in enumerate(faults.items())}
        # One at a time: each reads the whole process table, and threads only slow each other.
        for number in range(len(faults)):
            folder = self.session_folder(self.root / str(number) / "run")
            if (folder / "record.json").exists():
                stop_marked(self.process, read_record(folder).token)
        for fault, outcome in met.items():
            with self.subTest(fault):
                outcome.result()

    def test_a_root_behind_too_many_links_leaves_the_browser_commands_succeeding(self):
        (self.root / "chain").mkdir()
        target = "."
        for number in range(1060):
            (self.root / "chain" / str(number)).symlink_to(target)
            target = str(number)
        env = {"DE_SCRATCH_ROOT": str(self.root / "chain" / target / "scratch")}
        self.open_session("--headed", **env)
        self.assertEqual(self.run_de("close", **env).returncode, 0)
        self.closed(self.session_folder(Path(os.path.realpath(self.root))))
        ran = self.run_wrapper(sys.executable, "-c", "pass", **env)
        self.assertEqual(ran.returncode, 0, ran.stderr)
        self.assertEqual(list(self.root.glob("de-browser-*/run-*")), [])

    def test_an_exception_of_any_type_in_the_row_code_leaves_the_browser_commands_succeeding(self):
        script = (
            "import sys\n"
            "import de_browser, de_temp\n"
            "name = sys.argv.pop(1)\n"
            "class Unforeseen(Exception):\n"
            "    pass\n"
            "def fault(*args, **kwargs):\n"
            "    open(sys.argv[1], 'a').close()\n"
            "    raise Unforeseen(name)\n"
            "setattr(de_temp, name, fault)\n"
            "if sys.platform == 'darwin':\n"
            "    de_browser.stop_marked = lambda *args, **kwargs: ([], [])\n"
            "else:\n"
            "    de_browser.stop_adopted = lambda *args, **kwargs: False\n"
            "sys.exit(de_browser.command(None, sys.argv[2:]))\n"
        )
        runtime = Path(os.path.realpath(self.root))
        for name in ("settings_from", "folder_opened", "open_root", "stamp", "publish"):
            for args in (["--idle", ".02", "--headed", "open"], ["close"],
                         ["run", "--", sys.executable, "-c", "pass"]):
                with self.subTest(name=name, args=args[-1]):
                    reached = self.root / f"{name}-{len(args)}"
                    ran = subprocess.run(
                        [sys.executable, "-B", "-c", script, name, str(reached), *args],
                        env={**self.env, "PYTHONPATH": str(BIN)}, capture_output=True, text=True, timeout=12)
                    self.assertEqual(ran.returncode, 0, ran.stderr)
                    # A removal asks for neither a time nor a publication.
                    if args != ["close"] or name in ("settings_from", "folder_opened", "open_root"):
                        self.assertTrue(reached.exists())
            self.closed(self.session_folder(runtime))
        self.assertEqual(list(self.root.glob("de-browser-*/run-*")), [])

    def linked_runtime(self):
        """`link/../r` is `a/r` to the system and `r` to a reader of the words."""
        base = self.root / "base"
        (base / "a" / "b").mkdir(parents=True)
        (base / "a" / "r").mkdir()
        (base / "link").symlink_to("a/b")
        runtime = Path(os.path.realpath(base / "a" / "r"))
        # `clean_sessions` looks only at the top: a case that stops early stops its daemon here.
        self.addCleanup(self.stop_session, self.session_folder(runtime))
        return base, runtime

    def stop_session(self, folder):
        if (folder / "record.json").exists():
            stop_marked(self.process, read_record(folder).token)

    def test_a_session_row_names_the_folder_opened_through_a_link_and_dots(self):
        base, runtime = self.linked_runtime()
        folder = self.session_folder(runtime)
        for spelled, cwd in ((f"{base}/link/../r", None), ("link/../r", str(base))):
            with self.subTest(spelled=spelled):
                env = {"XDG_RUNTIME_DIR": spelled}
                self.open_session("--headed", cwd=cwd, **env)
                self.assertTrue(folder.is_dir())
                self.assertEqual([row["path"] for row in self.rows().values()], [str(folder)])
                self.assertEqual(self.listed(), {str(folder): "browser"})
                self.assertEqual(self.run_de("close", cwd=cwd, **env).returncode, 0)
                self.closed(folder)
                self.wait_until(lambda: not self.rows())

    def test_a_scratch_root_spelled_through_a_link_and_dots_is_one_registry_throughout(self):
        base, _ = self.linked_runtime()
        self.env["DE_SCRATCH_ROOT"] = f"{base}/link/../x"
        folder = self.session_folder(Path(os.path.realpath(self.root)))
        self.open_session("--headed")
        self.assertEqual(self.listed(), {str(folder): "browser"})
        self.assertEqual(self.run_de("close").returncode, 0)
        self.closed(folder)
        self.wait_until(lambda: self.listed() == {})

    def test_a_run_row_names_the_folder_opened_through_a_link_and_dots(self):
        base, runtime = self.linked_runtime()
        script = ("import json, os, sys; from pathlib import Path; "
                  "registry = Path(os.environ['DE_SCRATCH_ROOT']) / 'registry'; "
                  "Path(sys.argv[1]).write_text(json.dumps("
                  "[json.loads(f.read_text())['path'] for f in registry.glob('*.json')]))")
        for number, (spelled, cwd) in enumerate(((f"{base}/link/../r", None), ("link/../r", str(base)))):
            with self.subTest(spelled=spelled):
                seen = self.root / f"seen-{number}.json"
                before = set(runtime.glob("de-browser-*/run-*"))
                earlier = {row["path"] for row in self.rows().values()}
                ran = self.run_wrapper(sys.executable, "-c", script, str(seen), cwd=cwd,
                                       XDG_RUNTIME_DIR=spelled)
                made, = set(json.loads(seen.read_text())) - earlier
                self.assertEqual(os.path.dirname(made), str(runtime / f"de-browser-{os.getuid()}"))
                # Since Python 3.12 the run folder's name collapses `link/..`, with or without
                # a row, and the folder is then left behind. Its row has to stay with it.
                left = set(map(str, set(runtime.glob("de-browser-*/run-*")) - before))
                self.assertEqual(left, {made} if sys.version_info >= (3, 12) else set(), ran.stderr)
                self.assertEqual({row["path"] for row in self.rows().values()} - earlier, left)
                self.assertEqual(ran.returncode, 1 if left else 0, ran.stderr)

    def test_a_bad_stand_in_clock_leaves_the_browser_commands_succeeding(self):
        for clock in ("not a time", "1e400", "1e18", "nan"):
            with self.subTest(clock):
                self.open_session("--headed", DE_SCRATCH_NOW=clock)
                self.assertEqual(self.run_de("close", DE_SCRATCH_NOW=clock).returncode, 0)
                ran = self.run_wrapper(sys.executable, "-c", "pass", DE_SCRATCH_NOW=clock)
                self.assertEqual(ran.returncode, 0, ran.stderr)

    @unittest.skipUnless(sys.platform == "darwin", "macOS code signing")
    def test_design_look_stops_its_restricted_browser(self):
        browser = self.restricted_browser()
        page = self.root / "page.html"
        page.write_text("<p>Screenshot</p>")
        script = (
            "from pathlib import Path\n"
            "import sys, de_design\n"
            "chrome, page, picture = sys.argv[1:]\n"
            "result = de_design.take(chrome, Path(page), [(Path(picture), '#1', 100, 100)], "
            "Path(page).parent, [])\n"
            "sys.exit(result is not None)\n"
        )
        for kill in (False, True):
            with self.subTest(kill=kill):
                picture = self.root / f"picture-{kill}.png"
                report = self.root / f"browser-{kill}.pid"
                with subprocess.Popen([sys.executable, "-B", "-c", script, str(browser),
                                       str(page), str(picture)],
                                      env={**self.env, "PYTHONPATH": str(BIN),
                                           "TEST_BROWSER_PID_FILE": str(report)}) as owner:
                    owner_start = self.process.start(owner.pid)
                    try:
                        key = self.reported_browser(report)
                        if kill:
                            self.signal_identity((owner.pid, owner_start), signal.SIGKILL)
                        else:
                            picture.write_bytes(b"IEND\xaeB`\x82")
                        self.assertEqual(owner.wait(8), -signal.SIGKILL if kill else 0)
                        self.wait_until(lambda: not de_browser.status(self.process, key))
                    finally:
                        if owner.poll() is None:
                            self.signal_identity((owner.pid, owner_start), signal.SIGKILL)

    @unittest.skipUnless(sys.platform == "darwin", "macOS code signing")
    def test_session_ends_its_restricted_browser_after_daemon_dies(self):
        browser = self.restricted_browser()
        report = self.root / "session.pid"
        outsider_report = self.root / "outsider.pid"
        outsider = subprocess.Popen([str(browser)],
                                    env={**self.env, "TEST_BROWSER_PID_FILE": str(outsider_report)})
        self.addCleanup(self.stop_child, outsider)
        outside = self.reported_browser(outsider_report)
        result = self.run_de("open", TEST_BROWSER_EXECUTABLE=str(browser),
                             TEST_BROWSER_PID_FILE=str(report))
        self.assertEqual(result.returncode, 0, result.stderr)
        key = self.reported_browser(report)
        record, = self.records()
        self.assertFalse(self.process.marked(key[0], record["token"]))
        self.signal_identity(record["daemon"], signal.SIGKILL)
        result = self.run_de("close")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.wait_until(lambda: not de_browser.status(self.process, key))
        self.assertTrue(de_browser.status(self.process, outside))

    @unittest.skipUnless(sys.platform == "darwin", "macOS downloaded browser policy")
    def test_mac_direct_browser_requires_the_downloaded_executable(self):
        custom = str(self.root / "other-browser")
        config = self.root / "custom.json"
        config.write_text(json.dumps({"executablePath": custom}))
        overrides = [
            (["--executable-path", custom], {}),
            (["--executable-path", str(self.downloaded)], {}),
            (["--executable-path=" + custom], {}),
            ([], {"AGENT_BROWSER_EXECUTABLE_PATH": custom}),
            (["--config", str(config)], {}),
            ([], {"AGENT_BROWSER_CONFIG": str(config)}),
            (["--engine", "lightpanda"], {}),
        ]
        for args, env in overrides:
            with self.subTest(args=args, env=env):
                result = self.run_de("open", "about:blank", *args, **env)
                self.assertEqual(result.returncode, 1)
                self.assertFalse(self.paths())

        result = self.run_de("open", "about:blank")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["executable"], str(self.downloaded.resolve()))
        self.downloaded.unlink()
        for args, env in overrides:
            with self.subTest(close=args, env=env):
                self.assertEqual(self.run_de("close", *args, **env).returncode, 0)
                result = self.run_de("install", *args, **env)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertTrue(json.loads(result.stdout)["installed"])
        self.assertEqual(self.run_de("open", "about:blank").returncode, 1)

    @unittest.skipUnless(sys.platform == "darwin", "macOS process lineage cleanup")
    def test_mac_stopping_a_stuck_script_ends_its_descendants(self):
        browser = self.restricted_browser()
        report = self.root / "browser.pid"
        spare = self.root / "sleep.pid"
        script = (
            "from pathlib import Path\n"
            "import signal, subprocess, sys, time\n"
            "signal.signal(signal.SIGTERM, signal.SIG_IGN)\n"
            "child = subprocess.Popen([sys.executable, '-c', "
            "'import subprocess, sys, time; subprocess.Popen([sys.argv[1]]); time.sleep(60)', sys.argv[1]])\n"
            "sleeper = subprocess.Popen(['/bin/sleep', '60'])\n"
            "Path(sys.argv[2]).write_text(str(sleeper.pid))\n"
            "time.sleep(60)\n"
        )
        runner = subprocess.Popen([sys.executable, str(BIN / "de"), "browser", "run", "--",
                                  sys.executable, "-c", script, str(browser), str(spare)],
                                 env={**self.env, "TEST_BROWSER_PID_FILE": str(report)},
                                 stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.addCleanup(self.stop_child, runner)
        keys = [self.reported_browser(report), self.reported_browser(spare)]
        self.signal_identity((runner.pid, self.process.start(runner.pid)), signal.SIGTERM)
        self.assertEqual(runner.wait(10), 143)
        for key in keys:
            self.wait_until(lambda: not de_browser.status(self.process, key))

    @unittest.skipUnless(sys.platform == "darwin", "macOS external signal notice")
    def test_mac_wrapped_script_killed_externally_reports_on_stderr(self):
        ready = self.root / "script.pid"
        script = ("import os, sys, time; from pathlib import Path; "
                  "Path(sys.argv[1]).write_text(str(os.getpid())); time.sleep(60)")
        runner = self.start("run", "--", sys.executable, "-c", script, str(ready))
        self.addCleanup(self.stop_child, runner)
        self.signal_identity(self.reported_browser(ready), signal.SIGKILL)
        out, err = runner.communicate(timeout=8)
        self.assertEqual(runner.returncode, 137)
        self.assertFalse(out)
        self.assertTrue(err)

    def test_idle_lost_socket_and_pid_and_stdout(self):
        result = self.open_session(TEST_BROWSER_VERSION="0.32.0")
        record_path, = self.paths()
        record, = self.records()
        self.assertEqual(json.loads(result.stdout)["pid"], record["daemon"][0])
        self.assertIsNotNone(record["browser"])
        self.assertEqual((record["version"], record["kind"]), (1, "browser"))
        (record_path.parent / "s/default.sock").unlink()
        (record_path.parent / "s/default.pid").unlink()
        self.wait_until(lambda: self.daemon_gone(record))

    def test_killed_daemon_leaves_unrelated_session_running(self):
        self.open_session("--session", "same")
        first, = self.records()
        self.open_session("--session", "same", "--headed", caller="caller-b")
        second, = [item for item in self.records() if item["token"] != first["token"]]
        self.assertEqual(second["idle_ms"], 0)
        self.assertNotEqual(first["daemon"], second["daemon"])
        self.signal_identity(first["daemon"], signal.SIGKILL)
        self.wait_until(lambda: self.daemon_gone(first))
        self.assertEqual(self.process.start(second["browser"][0]), second["browser"][1])
        self.assertEqual(self.run_de("--session", "same", "close", caller="caller-b").returncode, 0)
        self.wait_until(lambda: self.daemon_gone(second))

    def test_repeated_calls_reuse_caller_daemon_and_long_command_completes(self):
        first = self.open_session()
        record_path, = self.paths()
        busy = self.start("--idle", ".02", "busy")
        try:
            self.wait_until(lambda: self.records()[0]["client"])
            time.sleep(1.35)
            (record_path.parent / "s/release").touch()
            out, err = busy.communicate(timeout=4)
            self.assertEqual(busy.returncode, 0, err)
            self.assertEqual(json.loads(first.stdout)["pid"], json.loads(out)["pid"])
        finally:
            self.stop_child(busy)
        record, = self.records()
        self.wait_until(lambda: self.daemon_gone(record))

    def test_killed_direct_owner_still_cleans(self):
        report = self.root / "owner-browser"
        linux = sys.platform == "linux"
        if linux:
            self.env["TEST_UNMARKED_PID_FILE"] = str(report)
        owner = self.start("--idle", ".01", "busy")
        try:
            client = self.wait_until(lambda: self.paths() and self.records()[0]["client"])
            record_path, = self.paths()
            record, = self.records()
            self.wait_until((record_path.parent / "s/default.sock").exists)
            self.wait_until(lambda: len(self.process.find(record["token"])[0]) >= (2 if linux else 3))
            browser = self.reported_browser(report) if linux else None
            key = (owner.pid, self.process.start(owner.pid))
            self.signal_identity(key, signal.SIGKILL)
            self.assertEqual(owner.wait(timeout=4), -signal.SIGKILL)
            record, = self.records()
            if not linux:
                self.assertEqual(record["client"], client)
            self.wait_until(lambda: self.daemon_gone(record), timeout=8)
            if browser is not None:
                # The worker can still be adopting the browser after the
                # daemon has gone. The closed record marks cleanup completion.
                self.wait_until(lambda: self.records()[0]["closed"], timeout=8)
                self.assertFalse(de_browser.status(self.process, browser))
        finally:
            self.stop_child(owner)

    def test_reused_pid_and_future_record_are_left_alone(self):
        self.open_session("--headed")
        record_path, = self.paths()
        first, = self.records()
        outsider = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"])
        try:
            key = [outsider.pid, self.process.start(outsider.pid)]
            replacement = record_path.with_name("test-record.json")
            replacement.write_text(json.dumps({**first, "version": 2, "daemon": key}))
            replacement.replace(record_path)
            result = self.run_de("open")
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(self.records()[0]["version"], 2)
            replacement.write_text(json.dumps({**first, "daemon": [key[0], key[1] - 1]}))
            replacement.replace(record_path)
            self.wait_until(lambda: self.daemon_gone(first))
            self.assertEqual(self.process.start(outsider.pid), key[1])
        finally:
            self.stop_child(outsider)

    def test_missing_tool_and_wrapped_exit_codes(self):
        missing = self.run_de("open", PATH="")
        self.assertEqual(missing.returncode, 1)
        self.assertFalse(self.paths())
        for mode, code in (("normal", 0), ("failure", 17), ("long", 0)):
            with self.subTest(mode=mode):
                file = self.root / mode
                result = self.run_de("run", "--", sys.executable, "-c", WRAPPED, str(file), mode)
                self.assertEqual(result.returncode, code, result.stderr)
                self.assertIsNone(self.process.start(int(file.read_text())))
        failure = self.run_de("--idle", ".01", "failure")
        self.assertEqual(failure.returncode, 17)
        record, = self.records()
        self.wait_until(lambda: self.daemon_gone(record))

    def start(self, *args):
        return subprocess.Popen([sys.executable, str(BIN / "de"), "browser", *args],
                                env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    def stop_child(self, child):
        if child.poll() is None:
            child.terminate()
        child.communicate(timeout=4)

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_run_reaps_killed_orphan_before_the_command_exits(self):
        report = self.root / "reap"
        result = self.run_de("run", "--", sys.executable, "-c", ADOPTED_EXIT, str(report), "reap")
        self.assertEqual(result.returncode, 0, "42 means kill -0 still saw the child after one second")

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_run_reaps_during_interrupt_cleanup(self):
        report = self.root / "trap"
        runner = self.start("run", "--", sys.executable, "-c", TRAP_EXIT, str(report))
        try:
            self.wait_until(report.with_suffix(".ready").exists)
            runner.terminate()
            _, err = runner.communicate(timeout=6)
            self.assertEqual(runner.returncode, 143, err)
            self.assertEqual(report.read_text(), "gone")
        finally:
            self.stop_child(runner)

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_run_reaps_during_interrupt_cleanup_on_sigint(self):
        report = self.root / "trap-int"
        runner = self.start("run", "--", sys.executable, "-c", TRAP_EXIT, str(report))
        try:
            self.wait_until(report.with_suffix(".ready").exists)
            runner.send_signal(signal.SIGINT)
            _, err = runner.communicate(timeout=6)
            self.assertEqual(runner.returncode, 130, err)
            self.assertEqual(report.read_text(), "gone")
        finally:
            self.stop_child(runner)

    def proc_state(self, pid):
        try:
            return Path(f"/proc/{pid}/stat").read_text().rsplit(")", 1)[1].split()[0]
        except FileNotFoundError:
            return None

    def adopted_exit_pids(self, report, runner):
        self.wait_until(report.exists)
        script, leaf = map(int, report.read_text().split())
        worker = self.process.info(script)[1]
        self.assertEqual(self.process.info(worker)[1], runner.pid)
        self.assertEqual(self.process.info(leaf)[1], worker)
        return script, leaf, worker

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_plain_browser_keeps_its_exited_orphan_until_client_exit(self):
        report = self.root / "direct-reap"
        tool = self.root / "agent-browser"
        tool.write_text(f"#!{sys.executable}\nimport sys\n"
                        "if sys.argv[1:] == ['--version']:\n"
                        "    print('agent-browser 0.45.1')\n    sys.exit(0)\n"
                        f"sys.argv[1:] = [{str(report)!r}, '17']\n" + ADOPTED_EXIT)
        runner = self.start("--idle", ".01", "open")
        try:
            script, leaf, _ = self.adopted_exit_pids(report, runner)
            self.signal_identity((leaf, self.process.start(leaf)), signal.SIGKILL)
            self.wait_until(lambda: self.proc_state(leaf) == "Z")
            time.sleep(.2)
            self.assertEqual(self.proc_state(leaf), "Z")
            self.assertIsNotNone(self.process.start(script))
            report.with_suffix(".release").touch()
            _, err = runner.communicate(timeout=6)
            self.assertEqual(runner.returncode, 17, err)
        finally:
            self.stop_child(runner)

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_run_preserves_status_when_an_adopted_child_exits(self):
        for trial in range(6):
            for ending, expected in ((None, 0), (None, 17), (signal.SIGKILL, 137),
                                     (signal.SIGTERM, 143), (signal.SIGINT, 130)):
                with self.subTest(trial=trial, ending=ending, expected=expected):
                    self.check_adopted_exit(trial, ending, expected)

    def check_adopted_exit(self, trial, ending, expected):
        report = self.root / f"race-{trial}-{expected}"
        check_signal = ending in (signal.SIGTERM, signal.SIGINT)
        driver = None if check_signal else ("poll", str(report))
        runner = self.start_signal_case("run", "--", sys.executable, "-c", ADOPTED_EXIT,
                                        str(report), str(expected), driver=driver)
        try:
            script, leaf, worker = self.adopted_exit_pids(report, runner)
            worker_key = (worker, self.process.start(worker))
            if check_signal:
                self.signal_identity(worker_key, signal.SIGSTOP)
            else:
                # The Popen poll has already seen a running command. Make both
                # exits available before any following collection can run.
                self.wait_until(report.with_suffix(".polled").exists)
            try:
                if check_signal:
                    self.wait_until(lambda: self.proc_state(worker) == "T")
                self.signal_identity((leaf, self.process.start(leaf)), signal.SIGKILL)
                if ending is None:
                    report.with_suffix(".release").touch()
                    self.wait_until(lambda: self.proc_state(script) == "Z")
                elif ending == signal.SIGKILL:
                    self.signal_identity((script, self.process.start(script)), ending)
                    self.wait_until(lambda: self.proc_state(script) == "Z")
                else:
                    runner.send_signal(ending)
                    self.wait_until(lambda: self.pending_signal(worker, ending))
                self.wait_until(lambda: self.proc_state(leaf) == "Z")
            finally:
                if check_signal:
                    self.signal_identity(worker_key, signal.SIGCONT)
                else:
                    report.with_suffix(".resume").touch()
            _, err = runner.communicate(timeout=6)
            self.assertEqual(runner.returncode, expected, err)
            self.assertIsNone(self.proc_state(leaf))
        finally:
            self.stop_child(runner)

    def pending_signal(self, pid, sig):
        for line in Path(f"/proc/{pid}/status").read_text().splitlines():
            if line.startswith("ShdPnd:"):
                return int(line.split()[1], 16) & (1 << (sig - 1))
        return 0

    def test_wrapped_interrupt_and_killed_script_clean_detached_browser(self):
        for sig, code in ((signal.SIGINT, 130), (signal.SIGKILL, 137)):
            with self.subTest(sig=sig):
                file = self.root / sig.name
                script_pid = file.with_suffix(".pid")
                script = f"from pathlib import Path; import os; Path({str(script_pid)!r}).write_text(str(os.getpid()));\n" + WRAPPED
                runner = self.start("run", "--", sys.executable, "-c", script, str(file), "block")
                try:
                    self.wait_until(file.exists)
                    pid = runner.pid if sig == signal.SIGINT else int(script_pid.read_text())
                    self.signal_identity((pid, self.process.start(pid)), sig)
                    out, err = runner.communicate(timeout=12)
                    self.assertEqual(runner.returncode, code, (out, err))
                    self.assertIsNone(self.process.start(int(file.read_text())))
                finally:
                    self.stop_child(runner)

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_wrapped_command_cleans_unmarked_orphans_on_every_exit(self):
        outsider = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)"],
                                    start_new_session=True, env={})
        self.addCleanup(self.stop_child, outsider)
        for name, mode, sig, code in (
                ("normal", "normal", None, 0), ("failure", "failure", None, 17),
                ("script", "normal", signal.SIGKILL, 137),
                ("term", "normal", signal.SIGTERM, 143),
                ("int", "normal", signal.SIGINT, 130),
                ("hup", "normal", signal.SIGHUP, 129)):
            with self.subTest(ending=name):
                report = self.root / name
                runner = self.start("run", "--", sys.executable, "-c", WRAPPED,
                                    str(report), mode, "empty-env")
                try:
                    browser = self.reported_browser(report)
                    script = self.reported_browser(report.with_suffix(".script"))
                    if sig is None:
                        report.with_suffix(".release").touch()
                    elif sig == signal.SIGKILL:
                        self.signal_identity(script, sig)
                    else:
                        self.signal_identity((runner.pid, self.process.start(runner.pid)), sig)
                    out, err = runner.communicate(timeout=12)
                    self.assertEqual(runner.returncode, code, (out, err))
                    self.assertFalse(de_browser.status(self.process, browser))
                    self.assertIsNone(outsider.poll())
                finally:
                    self.stop_child(runner)

    def start_with_caller_job(self, report, orphan, *args):
        return subprocess.Popen(
            [sys.executable, "-c", CALLER_JOB, str(report), orphan, str(BIN / "de"), *args],
            env=self.env, text=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )

    def caller_job_during_call(self, report, orphan):
        parent = self.reported_browser(Path(str(report) + ".parent"))
        job = self.reported_browser(report)
        if orphan == "yes":
            Path(str(report) + ".orphan").touch()
            self.wait_until(lambda: not de_browser.status(self.process, parent))
        return job

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_wrapped_run_leaves_inherited_jobs_and_their_orphans_running(self):
        for orphan in ("no", "yes"):
            with self.subTest(orphan=orphan):
                report = self.root / f"wrapped-job-{orphan}"
                ready = self.root / f"wrapped-ready-{orphan}"
                runner = self.start_with_caller_job(report, orphan, "run", "--",
                                                    sys.executable, "-c", HOLD, str(ready))
                try:
                    self.wait_until(ready.exists)
                    job = self.caller_job_during_call(report, orphan)
                    ready.with_suffix(".release").touch()
                    _, err = runner.communicate(timeout=12)
                    self.assertEqual(runner.returncode, 0, err)
                    self.assertTrue(de_browser.status(self.process, job))
                finally:
                    self.stop_child(runner)

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_direct_call_leaves_inherited_jobs_and_their_orphans_running(self):
        for orphan in ("no", "yes"):
            with self.subTest(orphan=orphan):
                report = self.root / f"direct-job-{orphan}"
                browser_report = self.root / f"direct-browser-{orphan}"
                previous = set(self.paths())
                self.env.update(TEST_UNMARKED_PID_FILE=str(browser_report), CODEX_THREAD_ID=orphan)
                owner = self.start_with_caller_job(report, orphan, "--idle", "1", "busy")
                try:
                    browser = self.reported_browser(browser_report)
                    folder = self.wait_until(lambda: next(
                        (path.parent for path in self.paths() if path not in previous
                         and (path.parent / "s/default.sock").exists()), None))
                    job = self.caller_job_during_call(report, orphan)
                    daemon_pid = int((folder / "s/default.pid").read_text())
                    self.signal_identity((daemon_pid, self.process.start(daemon_pid)), signal.SIGKILL)
                    (folder / "s/release").touch()
                    _, err = owner.communicate(timeout=12)
                    self.assertEqual(owner.returncode, 0, err)
                    self.assertFalse(de_browser.status(self.process, browser))
                    self.assertTrue(de_browser.status(self.process, job))
                finally:
                    self.stop_child(owner)

    @unittest.skipUnless(sys.platform == "linux", "Linux process environment")
    def test_wrapped_run_cleans_an_owned_child_with_an_unreadable_environment(self):
        report = self.root / "sealed"
        script = (
            "from pathlib import Path\n"
            "import subprocess, sys, time\n"
            "subprocess.Popen([sys.executable, '-c', sys.argv[1], sys.argv[2]], env={}, "
            "start_new_session=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)\n"
            "while not Path(sys.argv[2]).with_suffix('.release').exists(): time.sleep(.02)\n"
        )
        runner = self.start("run", "--", sys.executable, "-c", script, SEALED_CHILD, str(report))
        try:
            child = self.reported_browser(report)
            report.with_suffix(".release").touch()
            _, err = runner.communicate(timeout=12)
            self.assertEqual(runner.returncode, 0, err)
            self.assertFalse(de_browser.status(self.process, child), err)
            self.assertFalse(list(self.root.glob("de-browser-*/run-*")), err)
        finally:
            self.stop_child(runner)

    @unittest.skipUnless(sys.platform == "linux", "Linux process environment")
    def test_unreadable_unrelated_job_does_not_leave_a_run_folder(self):
        ready = self.root / "ready"
        report = self.root / "sealed-outsider"
        runner = self.start("run", "--", sys.executable, "-c", HOLD, str(ready))
        try:
            self.wait_until(ready.exists)
            outsider = subprocess.Popen([sys.executable, "-c", SEALED_CHILD, str(report)], env={})
            try:
                unrelated = self.reported_browser(report)
                ready.with_suffix(".release").touch()
                _, err = runner.communicate(timeout=12)
                self.assertEqual(runner.returncode, 0, err)
                self.assertTrue(de_browser.status(self.process, unrelated))
                self.assertFalse(list(self.root.glob("de-browser-*/run-*")), err)
            finally:
                self.stop_child(outsider)
        finally:
            self.stop_child(runner)

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_killed_daemon_cleans_unmarked_browser_during_or_after_open(self):
        for operation in ("open", "busy"):
            with self.subTest(operation=operation):
                report = self.root / operation
                previous = set(self.paths())
                self.env.update(TEST_UNMARKED_PID_FILE=str(report), CODEX_THREAD_ID=operation)
                owner = self.start("--idle", "1", operation)
                try:
                    browser = self.reported_browser(report)
                    folder = self.wait_until(lambda: next(
                        (path.parent for path in self.paths() if path not in previous
                         and (path.parent / "s/default.sock").exists()), None))
                    daemon_pid = int((folder / "s/default.pid").read_text())
                    daemon = (daemon_pid, self.process.start(daemon_pid))
                    if operation == "open":
                        _, err = owner.communicate(timeout=8)
                        self.assertEqual(owner.returncode, 0, err)
                    self.signal_identity(daemon, signal.SIGKILL)
                    (folder / "s/release").touch()
                    owner.communicate(timeout=8)
                    self.wait_until(lambda: read_record(folder).closed)
                    self.assertFalse(de_browser.status(self.process, browser))
                    self.env.pop("TEST_UNMARKED_PID_FILE")
                    self.open_session(caller=operation, minutes="1")
                finally:
                    self.stop_child(owner)

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_direct_dashboard_keeps_its_helper_without_a_session_daemon(self):
        # The stand-in writes no dashboard.pid, so this test does not cover the real dashboard.
        report = self.root / "dashboard"
        result = self.run_de("dashboard", "start", TEST_HELPER_PID_FILE=str(report))
        self.assertEqual(result.returncode, 0, result.stderr)
        browser = self.reported_browser(report)
        folder, = (path.parent for path in self.paths())
        self.wait_until(lambda: read_record(folder).closed)
        self.assertTrue(de_browser.status(self.process, browser))

    @unittest.skipUnless(sys.platform == "linux", "Linux orphan adoption")
    def test_wrapped_managed_session_cleans_unmarked_browser_and_closes_record(self):
        report = self.root / "managed-browser"
        release = self.root / "release"
        script = (
            "from pathlib import Path\n"
            "import subprocess, sys, time\n"
            "subprocess.run([sys.executable, sys.argv[1], 'browser', '--idle', '1', 'open'], check=True)\n"
            "while not Path(sys.argv[2]).exists(): time.sleep(.02)\n"
        )
        self.env["TEST_UNMARKED_PID_FILE"] = str(report)
        runner = self.start("run", "--", sys.executable, "-c", script, str(BIN / "de"), str(release))
        try:
            browser = self.reported_browser(report)
            release.touch()
            _, err = runner.communicate(timeout=12)
            self.assertEqual(runner.returncode, 0, err)
            self.assertFalse(de_browser.status(self.process, browser))
            folder, = (path.parent for path in self.paths())
            self.wait_until(lambda: read_record(folder).closed)
        finally:
            self.stop_child(runner)

    def start_signal_case(self, *args, driver=None, prefix=()):
        command = [sys.executable, str(BIN / "de"), "browser", *args]
        env = self.env
        if driver is not None:
            command = [sys.executable, "-B", "-c", SIGNAL_DRIVER, *driver, *args]
            env = {**self.env, "PYTHONPATH": str(BIN)}
        return subprocess.Popen([*prefix, *command], env=env, text=True, start_new_session=True,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    def send_test_signals(self, runner, worker, target, sig, count):
        self.assertEqual(os.getpgid(worker), runner.pid)
        pid = {"caller": runner.pid, "worker": worker, "group": -runner.pid}[target]
        os.kill(pid, sig)
        if count == 2:
            try:
                os.kill(pid, sig)
            except ProcessLookupError:
                pass

    def assert_signal_status(self, runner, sig, *, timeout=8):
        _, err = runner.communicate(timeout=timeout)
        self.assertEqual(runner.returncode, 128 + sig, err)

    @unittest.skipUnless(sys.platform == "linux", "Linux worker signals")
    def test_terminating_the_process_group_of_a_run_exits_with_the_signal_status(self):
        report = self.root / "group"
        runner = self.start_signal_case("run", "--", sys.executable, "-c", WRAPPED,
                                        str(report), "block", "empty-env", driver=("double", ""))
        try:
            child = self.reported_browser(report)
            script = self.reported_browser(report.with_suffix(".script"))
            self.assertEqual(os.getpgid(script[0]), runner.pid)
            os.killpg(runner.pid, signal.SIGTERM)
            self.assert_signal_status(runner, signal.SIGTERM)
            self.assertFalse(de_browser.status(self.process, child))
        finally:
            self.stop_child(runner)

    @unittest.skipUnless(sys.platform == "linux", "Linux worker signals")
    def test_a_call_waiting_for_the_session_can_be_terminated(self):
        owner = self.start("--idle", "1", "busy")
        try:
            release = self.wait_until(lambda: next(
                (path.parent / "s/release" for path in self.paths()
                 if (path.parent / "s/default.sock").exists()), None))
            for sig, target, count in self.signal_cases():
                waiting = self.root / "waiting"
                waiting.unlink(missing_ok=True)
                caller = self.start_signal_case("--idle", "1", "open", driver=("lock", str(waiting)))
                try:
                    worker, _ = self.reported_browser(waiting)
                    self.send_test_signals(caller, worker, target, sig, count)
                    self.assert_signal_status(caller, sig, timeout=2)
                    self.assertIsNone(owner.poll())
                except subprocess.TimeoutExpired:
                    release.touch()
                    raise
                finally:
                    self.stop_child(caller)
        finally:
            if self.paths():
                (self.paths()[0].parent / "s/release").touch()
            self.stop_child(owner)

    def signal_cases(self):
        for sig in (signal.SIGHUP, signal.SIGINT, signal.SIGTERM):
            for target in ("caller", "worker", "group"):
                for count in (1, 2):
                    yield sig, target, count

    @unittest.skipUnless(sys.platform == "linux", "Linux worker signals")
    def test_signals_stop_wrapped_and_direct_clients(self):
        for mode in ("run", "direct"):
            for index, (sig, target, count) in enumerate(self.signal_cases()):
                with self.subTest(mode=mode, sig=sig, target=target, count=count):
                    self.check_client_signal(mode, index, sig, target, count)

    def check_client_signal(self, mode, index, sig, target, count):
        if mode == "run":
            report = self.root / f"wrapped-{index}"
            runner = self.start_signal_case("run", "--", sys.executable, "-c", WRAPPED,
                                            str(report), "block", "empty-env")
        else:
            runner = self.start_signal_case("--idle", "1", "busy")
        try:
            if mode == "run":
                pid, _ = self.reported_browser(report.with_suffix(".script"))
                child = self.reported_browser(report)
            else:
                pid, started = self.wait_until(lambda: self.paths() and self.records()[0]["client"])
                child = (pid, started)
            self.assertEqual(os.getpgid(pid), runner.pid)
            worker = self.process.info(pid)[1]
            self.send_test_signals(runner, worker, target, sig, count)
            self.assert_signal_status(runner, sig)
            self.assertFalse(de_browser.status(self.process, child))
        finally:
            self.stop_child(runner)

    @unittest.skipUnless(sys.platform == "linux", "GNU timeout signal delivery")
    def test_gnu_timeout_signals_the_caller_and_process_group(self):
        timeout = shutil.which("timeout")
        if timeout is None:
            self.skipTest("GNU timeout is unavailable")
        report = self.root / "timeout"
        runner = self.start_signal_case("run", "--", sys.executable, "-c", WRAPPED,
                                        str(report), "normal", "empty-env",
                                        prefix=(timeout, "--preserve-status", "30"))
        try:
            child = self.reported_browser(report)
            script = self.reported_browser(report.with_suffix(".script"))
            self.assertEqual(os.getpgid(script[0]), runner.pid)
            # Deliver the timer's signal once the command is ready.
            runner.send_signal(signal.SIGALRM)
            self.assert_signal_status(runner, signal.SIGTERM)
            self.assertFalse(de_browser.status(self.process, child))
        finally:
            report.with_suffix(".release").touch()
            self.stop_child(runner)

    def test_managed_browser_in_a_killed_run_still_has_its_idle_limit(self):
        opened = self.root / "opened"
        script = (
            "import pathlib, subprocess, sys, time\n"
            "subprocess.run([sys.executable, sys.argv[1], 'browser', '--idle', '.03', 'open'], check=True)\n"
            "pathlib.Path(sys.argv[2]).write_text(str(__import__('os').getpid()))\n"
            "time.sleep(30)\n"
        )
        wrapper = self.start("run", "--", sys.executable, "-c", script, str(BIN / "de"), str(opened))
        try:
            self.wait_until(opened.exists)
            record, = self.records()
            self.assertEqual(record["idle_ms"], 1800)
            daemon = record["daemon"]
            self.assertEqual(self.process.start(daemon[0]), daemon[1])
            script_pid = int(opened.read_text())
            parent = self.process.info(script_pid)[1]
            if sys.platform == "linux":
                parent = self.process.info(parent)[1]
            self.assertEqual(parent, wrapper.pid)
            script_start = self.process.start(script_pid)
            self.signal_identity((wrapper.pid, self.process.start(wrapper.pid)), signal.SIGKILL)
            self.assertEqual(wrapper.wait(4), -signal.SIGKILL)
            self.signal_identity((script_pid, script_start), signal.SIGKILL)
            self.wait_until(lambda: self.daemon_gone(record), timeout=8)
        finally:
            self.stop_child(wrapper)

    @contextmanager
    def headed_record(self):
        self.open_session("--headed")
        folder = self.paths()[0].parent
        with (folder / "lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            yield folder, read_record(folder)

    def ambient_unreadable(self):
        find = self.process.find
        return patch.object(self.process, "find", side_effect=lambda *args: (find(*args)[0], [os.getpid()]))

    def test_one_unreadable_scan_does_not_lock_the_caller_out(self):
        with self.headed_record() as (folder, record), self.ambient_unreadable():
            finish_session(folder, record, self.process)
        self.assertTrue(self.records()[0]["uncertain"])
        self.assertFalse(self.process.find(record.token)[0])
        result = self.run_de("open")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertNotEqual(json.loads(result.stdout)["pid"], record.daemon[0])

    def test_unreadable_browser_is_left_untouched_and_retry_can_recover(self):
        with self.headed_record() as (folder, record):
            pid, started = record.browser
            marked = self.process.marked

            def unreadable(candidate, *args):
                if candidate == pid:
                    raise PermissionError
                return marked(candidate, *args)

            with patch.object(self.process, "marked", side_effect=unreadable):
                finish_session(folder, record, self.process)
            self.assertEqual(self.process.start(pid), started)
            self.assertFalse(record.closed)
            self.assertTrue(record.uncertain)
        self.assertEqual(self.run_de("open").returncode, 0)
        self.assertNotEqual(self.process.start(pid), started)

    def test_ambient_unreadable_process_does_not_reuse_its_ambiguous_socket_folder(self):
        with self.headed_record() as (folder, old), self.ambient_unreadable():
            finish_session(folder, old, self.process)
            latest = session_record(folder, self.process, False, .02, [])
            self.assertNotEqual(old.socket, latest.socket)
            self.assertTrue((folder / old.socket).exists())

    def test_namespace_and_session_are_read_from_real_sidecar_layout(self):
        for index, (flags, env) in enumerate((
                (("--namespace", "n1", "--session", "x"), {}),
                ((), {"AGENT_BROWSER_NAMESPACE": "n1", "AGENT_BROWSER_SESSION": "x"}),
        )):
            with self.subTest(flags=flags):
                caller = f"namespace-{index}"
                first = self.open_session(*flags, caller=caller, minutes="1", **env)
                second = self.open_session(*flags, caller=caller, minutes="1", **env)
                self.assertEqual(json.loads(first.stdout)["pid"], json.loads(second.stdout)["pid"])
                pid = json.loads(second.stdout)["pid"]
                record, = [record for record in self.records() if (record["daemon"] or [None])[0] == pid]
                self.assertFalse(record["closed"])

    def test_headless_values_keep_the_limit(self):
        config = self.home / ".agent-browser/config.json"
        config.parent.mkdir(exist_ok=True)
        for index, (contents, env, flags) in enumerate((
                ('{"headed": null}', {}, ()),
                ('{}', {"AGENT_BROWSER_HEADED": "no"}, ()),
                ('{}', {"AGENT_BROWSER_HEADED": ""}, ()),
                ('{"headed": true}', {}, ("--headed", "false")),
        )):
            with self.subTest(contents=contents, env=env, flags=flags):
                config.write_text(contents)
                result = self.open_session(*flags, caller=f"headless-{index}", **env)
                output = json.loads(result.stdout)
                self.assertEqual(output["headed"], "0")
                self.assertGreater(int(output["idle"]), 0)

    def test_window_mode_change_restarts_the_session_in_both_directions(self):
        first = json.loads(self.open_session().stdout)
        window = json.loads(self.open_session("--headed").stdout)
        reused = json.loads(self.open_session().stdout)
        headless = json.loads(self.open_session("--headed", "false").stdout)
        self.assertNotEqual(first["pid"], window["pid"])
        self.assertEqual(window["pid"], reused["pid"])
        self.assertEqual(window["idle"], "0")
        self.assertNotEqual(window["pid"], headless["pid"])
        self.assertGreater(int(headless["idle"]), 0)

    def test_ordinary_text_is_forwarded_and_connection_requests_are_refused(self):
        for args in (("fill", "@e1", "connect"), ("type", "@e1", "-p"),
                     ("fill", "@e1", "--profile=example"),
                     ("fill", "@e1", "--", "ordinary"),
                     ("wait", "@e1", "--state", "visible"),
                     ("plugin", "add", "example", "--capabilities", "read"),
                     ("--capture", "flow", "open", "--max-sessions", "2"),
                     ("--headers", "connect", "fill", "@e1", "--profile")):
            with self.subTest(args=args):
                result = self.run_de("--idle", ".02", *args)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(json.loads(result.stdout)["args"], list(args))
        for args in (("connect", "9222"), ("--cdp", "9222", "open"),
                     ("--unrecognised", "true", "connect", "9222"),
                     ("open", "--profile", "--json"),
                     ("open", "--", "--cdp", "9222"),
                     ("wait", "--state", "--cdp", "9222"),
                     ("plugin", "add", "--capabilities", "--cdp", "9222"),
                     ("open", "--auto-connect", "true", "--auto-connect", "false"),
                     ("batch", "connect 9222"), ("--restore", "batch", "connect 9222"),
                     ("--headers", "x", "connect", "9222"), ("--restore", "named", "--json", "connect", "9222"),
                     ("open", "--profile", "/existing"), ("--provider", "somewhere", "open")):
            with self.subTest(args=args):
                result = self.run_de(*args, caller="never-starts")
                self.assertEqual(result.returncode, 1)
                self.assertFalse(result.stdout)

    def test_newer_value_flags_do_not_hide_attachment_options(self):
        config = self.root / "connection.json"
        config.write_text(json.dumps({"cdp": "12345"}))
        attachments = (("--cdp", "12345"), ("--provider", "example"),
                       ("-p", "example"), ("--profile", "example"),
                       ("--auto-connect",), ("--config", str(config)))
        with patch.dict(os.environ, self.env, clear=True):
            for flag in ("--capture", "--input-mode", "--max-sessions", "--ca-cert",
                         "--cdp-headers", "--capabilities"):
                for attachment in attachments:
                    for args in ([flag, *attachment, "open"], ["open", flag, *attachment]):
                        with self.subTest(args=args):
                            with self.assertRaises(ValueError):
                                de_browser.browser_settings(args)

    def test_newer_value_flags_refuse_option_like_values(self):
        for flag in ("--capture", "--input-mode", "--max-sessions", "--ca-cert",
                     "--cdp-headers", "--capabilities"):
            for args in (
                    ["open", "about:blank", flag, "--user-agent", "--cdp", "9222"],
                    [flag, "--user-agent", "--cdp", "9222", "open", "about:blank"],
                    [flag, "--session", "connect", "9222"],
                    ["open", "about:blank", flag, "-"]):
                with self.subTest(args=args):
                    with self.assertRaises(ValueError):
                        de_browser.cli_options(args)

    def test_all_global_flags_cannot_hide_connect(self):
        for flag in de_browser.VALUE_FLAGS | de_browser.BOOL_FLAGS:
            for value in ("true", "false"):
                with self.subTest(flag=flag, value=value):
                    with self.assertRaises((ValueError, OSError)):
                        de_browser.browser_settings([flag, value, "connect", "9222"])

    def test_connection_settings_cannot_be_hidden(self):
        for name in ("CDP", "PROVIDER", "PROFILE", "AUTO_CONNECT"):
            for value in ("1", "true", "yes", "on", "TRUE", "off", " false "):
                with self.subTest(name=name, value=value):
                    with patch.dict(os.environ, {"AGENT_BROWSER_" + name: value}):
                        with self.assertRaises(ValueError):
                            de_browser.browser_settings(["open"])
        for key in ("cdp", "provider", "profile", "autoConnect"):
            for value in (True, 1, "true", "yes", "on"):
                with self.subTest(key=key, value=value):
                    config = self.root / "settings.json"
                    config.write_text(json.dumps({key: value}))
                    with self.assertRaises(ValueError):
                        de_browser.browser_settings(["--config", str(config), "open"])
        first, second = self.root / "first.json", self.root / "second.json"
        first.write_text('{"cdp":"9222"}')
        second.write_text('{}')
        with self.assertRaises(ValueError):
            de_browser.browser_settings(["--config", str(first), "--config", str(second), "open"])
        first.write_text('{"args":"--user-data-dir=/existing"}')
        second.write_text('{"args":"--incognito"}')
        with self.assertRaises(ValueError):
            de_browser.browser_settings(["--config", str(first), "--config", str(second), "open"])
        with patch.dict(os.environ, {"AGENT_BROWSER_ARGS": "--user-data-dir=/existing"}):
            with self.assertRaises(ValueError):
                de_browser.browser_settings(["--args", "--incognito", "open"])
        with self.assertRaises(ValueError):
            de_browser.browser_settings(["--args", "--user-data-dir=/existing",
                                         "--args", "--incognito", "open"])

    def test_unreadable_starting_process_is_rechecked(self):
        child = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"],
                                 env={MARK: "a" * 32})
        self.addCleanup(child.wait)
        self.addCleanup(lambda: child.kill() if child.poll() is None else None)
        marked, seen = self.process.marked, []

        def unreadable_once(pid, *args):
            if pid == child.pid and not seen:
                seen.append(pid)
                raise OSError(5, "injected")
            return marked(pid, *args)

        with patch.object(self.process, "marked", side_effect=unreadable_once):
            stop_marked(self.process, "a" * 32)
        self.assertEqual(child.wait(3), -signal.SIGTERM)

    def test_signals_during_wrapped_cleanup_do_not_interrupt_it(self):
        script = (
            "import os, signal, sys\n"
            "import de_browser\n"
            "name = 'stop_adopted' if sys.platform == 'linux' else 'stop_marked'\n"
            "stop = getattr(de_browser, name)\n"
            "def interrupt(*args, **kwargs):\n"
            "    os.kill(os.getpid(), signal.SIGTERM)\n"
            "    os.kill(os.getpid(), signal.SIGINT)\n"
            "    return stop(*args, **kwargs)\n"
            "setattr(de_browser, name, interrupt)\n"
            "sys.exit(de_browser.run_wrapped(sys.argv[1:]))\n"
        )
        file = self.root / "child"
        result = subprocess.run([sys.executable, "-B", "-c", script, "--", sys.executable, "-c",
                                 WRAPPED, str(file), "normal"], env={**self.env, "PYTHONPATH": str(BIN)},
                                capture_output=True, text=True, timeout=12)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIsNone(self.process.start(int(file.read_text())))

    @unittest.skipUnless(sys.platform == "linux", "Linux /proc environment")
    def test_linux_environ_uses_exact_mark_and_reports_permission_denied(self):
        script = "import time; time.sleep(30)"
        child = subprocess.Popen([sys.executable, "-c", script], env={MARK: "witness"},
                                 start_new_session=True)
        try:
            self.wait_until(lambda: self.process.marked(child.pid, "witness"))
            self.assertFalse(self.process.marked(child.pid, "wit"))
            original = Path.read_bytes

            def denied(path):
                if path == Path(f"/proc/{child.pid}/environ"):
                    raise PermissionError(path)
                return original(path)

            with patch.object(Path, "read_bytes", denied):
                targets, unknown = self.process.find("witness")
                self.assertNotIn(child.pid, [pid for pid, _ in targets])
                self.assertIn(child.pid, unknown)
        finally:
            self.stop_child(child)

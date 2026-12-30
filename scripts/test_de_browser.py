"""Exercise the browser entry point with isolated, disposable processes."""
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

BIN = Path(__file__).resolve().parents[1] / "bin"
sys.path.insert(0, str(BIN))
from de_browser import MARK, Processes, stop_marked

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

def spawn(*args):
    return subprocess.Popen([sys.executable, __file__, *args], start_new_session=True,
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL)

if sys.argv[1:] == ["--version"]:
    print("agent-browser " + os.getenv("TEST_BROWSER_VERSION", "0.45.1"))
    sys.exit(0)
if sys.argv[1] == "browser":
    time.sleep(60)
    sys.exit(0)
root = Path(os.environ["AGENT_BROWSER_SOCKET_DIR"])
pid_file, socket = root / "default.pid", root / "default.sock"
activity = root / "activity"
if sys.argv[1] == "daemon":
    browser = spawn("browser")
    pid_file.write_text(str(os.getpid()))
    socket.touch()
    limit = int(os.environ["AGENT_BROWSER_IDLE_TIMEOUT_MS"]) / 1000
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
    if not pid_file.exists():
        spawn("daemon")
        while not socket.exists():
            time.sleep(.02)
    if sys.argv[-1] == "busy":
        while not (root / "release").exists():
            activity.touch()
            time.sleep(.02)
print(json.dumps({"pid": int(pid_file.read_text())} if pid_file.exists() else {"closed": True}))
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
                         stderr=subprocess.DEVNULL)
Path(sys.argv[1]).write_text(str(child.pid))
if sys.argv[2] == "block":
    time.sleep(60)
elif sys.argv[2] == "long":
    time.sleep(.8)
    if child.poll() is not None:
        sys.exit(5)
sys.exit(17 if sys.argv[2] == "failure" else 0)
"""


@unittest.skipUnless(sys.platform in ("darwin", "linux"), "requires a Unix process reader")
class BrowserTests(unittest.TestCase):
    def setUp(self):
        scratch = tempfile.TemporaryDirectory(prefix="db-", dir=os.environ.get("DE_BROWSER_TEST_TMP"))
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.home = self.root / "home"
        self.home.mkdir()
        tool = self.root / "agent-browser"
        tool.write_text(f"#!{sys.executable}\n" + STAND_IN)
        tool.chmod(0o700)
        self.process = Processes()
        self.env = {
            "PATH": str(self.root), "HOME": str(self.home), "XDG_RUNTIME_DIR": str(self.root),
            "CODEX_THREAD_ID": "caller-a",
        }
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

    def run_de(self, *args, caller="caller-a", **env):
        return subprocess.run([sys.executable, str(BIN / "de"), "browser", *args],
                              env={**self.env, "CODEX_THREAD_ID": caller, **env},
                              text=True, capture_output=True, timeout=8)

    def open_session(self, *args, caller="caller-a", **env):
        result = self.run_de("--idle", ".02", *args, "open", caller=caller, **env)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertTrue(result.stderr)
        return result

    def daemon_gone(self, record):
        return not self.process.find(record["token"])[0]

    def signal_identity(self, key, sig):
        self.assertEqual(self.process.start(key[0]), key[1])
        os.kill(key[0], sig)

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
        owner = self.start("--idle", ".01", "busy")
        try:
            client = self.wait_until(lambda: self.paths() and self.records()[0]["client"])
            record_path, = self.paths()
            record, = self.records()
            self.wait_until((record_path.parent / "s/default.sock").exists)
            self.wait_until(lambda: len(self.process.find(record["token"])[0]) >= 3)
            key = (owner.pid, self.process.start(owner.pid))
            self.signal_identity(key, signal.SIGKILL)
            self.assertEqual(owner.wait(timeout=4), -signal.SIGKILL)
            record, = self.records()
            self.assertEqual(record["client"], client)
            self.wait_until(lambda: self.daemon_gone(record))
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

"""`de temp`: every case runs on a stand-in root under a temporary folder, with the test's clock."""
import contextlib
import fcntl
import hashlib
import importlib
import json
import os
from pathlib import Path
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bin"))
de_temp = importlib.import_module("de_temp")

HOUR = 3600


def newest_time(*paths):
    times = []
    for path in paths:
        for current, folders, files in os.walk(path):
            for name in [".", *folders, *files]:
                found = os.lstat(os.path.join(current, name))
                times.append(max(found.st_mtime, found.st_ctime))
    return max(times)


def manifest(base):
    """Everything under `base`, links not followed: kind, mode and contents."""
    seen = {}
    for current, folders, files in os.walk(base):
        for name in folders + files:
            path = os.path.join(current, name)
            found = os.lstat(path)
            if stat.S_ISLNK(found.st_mode):
                content = os.readlink(path)
            elif stat.S_ISREG(found.st_mode) and found.st_mode & 0o400:
                content = hashlib.sha256(Path(path).read_bytes()).hexdigest()
            else:
                content = None
            seen[os.path.relpath(path, base)] = (found.st_mode, content)
    return seen


def git(*args):
    env = dict(os.environ, GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
    subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                   env=env, check=True, capture_output=True)


class Stand(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.base = Path(os.path.realpath(temporary.name))
        self.addCleanup(self.unlock)
        self.root = self.base / "stand-in"
        self.work = self.root / "work"
        self.registry = self.root / "registry"
        self.scan = self.base / "scan"
        self.outside = self.base / "outside"
        for folder in (self.scan, self.outside):
            folder.mkdir()

    def unlock(self):
        for current, folders, _ in os.walk(self.base):
            for name in folders:
                path = os.path.join(current, name)
                if not os.path.islink(path):
                    os.chmod(path, 0o700)

    def environment(self, now=None):
        env = dict(os.environ, DE_SCRATCH_ROOT=str(self.root), DE_SCRATCH_SCAN=str(self.scan))
        env.pop("DE_SCRATCH_NOW", None)
        if now is not None:
            env["DE_SCRATCH_NOW"] = repr(now)
        settings = de_temp.settings_from(env)
        self.assertEqual(settings.root, self.root)
        return env

    def settings(self, now):
        return de_temp.settings_from(self.environment(now))

    def de(self, *args, now=None):
        return subprocess.run([sys.executable, "-B", str(ROOT / "bin" / "de"), "temp", *args],
                              env=self.environment(now), capture_output=True, text=True, timeout=60)

    def make(self, task, now=None):
        ran = self.de("new", task, now=now)
        self.assertEqual(ran.returncode, 0, ran.stderr)
        folder = Path(ran.stdout.rstrip("\n"))
        self.assertEqual(folder.parent, self.work)
        (folder / "a" / "b" / "c").mkdir(parents=True)
        (folder / "a" / "b" / "c" / "file").write_text("first")
        return folder

    def record(self, folder):
        return self.registry / f"{folder.name}.json"

    def edit(self, folder, **fields):
        record = json.loads(self.record(folder).read_text())
        record.update(fields)
        self.record(folder).write_text(json.dumps(record))

    def add_record(self, name, **fields):
        (self.registry / f"{name}.json").write_text(json.dumps(fields))

    def rows(self, rows):
        return {Path(row.path).name: row.code for row in rows}


class Sweep(Stand):
    def build(self):
        names = ["unchanged", "read-only-inside", "outward-link", "worktree-inside", "only-read",
                 "deep-change", "time-put-back", "worktree-outside", "other-device", "hold",
                 "aimed-outside", "now-a-link", "now-another", "gone", "version", "kind", "garbage"]
        made = {name: self.make(name) for name in names}

        sealed = made["read-only-inside"] / "a"
        for folder in (sealed / "b" / "c", sealed / "b", sealed):
            folder.chmod(0o500)

        kept_dir = self.outside / "kept"
        kept_dir.mkdir()
        (kept_dir / "target").write_text("stays")
        kept_dir.chmod(0o500)
        (made["outward-link"] / "to-folder").symlink_to(kept_dir)
        (made["outward-link"] / "to-file").symlink_to(kept_dir / "target")

        for name, place in (("worktree-inside", made["worktree-inside"] / "tree"),
                            ("worktree-outside", self.outside / "tree")):
            repository = made[name] / "repository"
            git("init", "-q", str(repository))
            git("-C", str(repository), "commit", "-q", "--allow-empty", "-m", "first")
            git("-C", str(repository), "worktree", "add", "-q", str(place))

        (made["other-device"] / "mount").mkdir()
        self.edit(made["hold"], hold="a person is reading it")
        self.edit(made["aimed-outside"], path=str(self.outside / "kept"))

        for name in ("now-a-link", "now-another"):
            made[name].rename(self.outside / f"moved-{name}")
        made["now-a-link"].symlink_to(self.outside / "moved-now-a-link")
        made["now-another"].mkdir()
        shutil.rmtree(made["gone"])

        self.edit(made["version"], version=2)
        self.edit(made["kind"], kind="workspace")
        self.record(made["garbage"]).write_text("{not json")

        browser = self.base / "browser"
        browser.mkdir()
        (browser / "record.json").write_text('{"version": 1}')
        self.add_record("browser", version=1, kind="browser", path=str(browser))
        (self.work / "not-ours").mkdir()
        (self.work / "not-ours" / "file").write_text("unrecorded")
        (self.scan / "stray" / "node_modules").mkdir(parents=True)

        old = newest_time(self.base)
        time.sleep(0.2)
        (made["only-read"] / "a" / "b" / "c" / "file").read_text()
        os.listdir(made["only-read"])
        deep = made["deep-change"] / "a" / "b" / "c" / "file"
        deep.write_text("second")
        put_back = made["time-put-back"] / "a" / "b" / "c" / "file"
        before = put_back.stat()
        put_back.write_text("other")
        os.utime(put_back, ns=(before.st_atime_ns, before.st_mtime_ns))
        fresh = min(max(os.stat(p).st_mtime, os.stat(p).st_ctime) for p in (deep, put_back))
        self.assertGreater(fresh, old)
        return made, (old + fresh) / 2 + 24 * HOUR

    def other_device(self, folder):
        def lstat(path):
            found = os.lstat(path)
            if str(path) != str(folder / "mount"):
                return found
            fields = list(found)
            fields[2] += 1
            return os.stat_result(fields, {"st_mtime_ns": found.st_mtime_ns, "st_ctime_ns": found.st_ctime_ns})
        return lstat

    def test_exactly_the_due_folders_go(self):
        made, now = self.build()
        before = manifest(self.base)

        rows = de_temp.sweep(self.settings(now), self.other_device(made["other-device"]))

        due = ["unchanged", "read-only-inside", "outward-link", "worktree-inside", "only-read"]
        codes = {Path(row.path).name.replace(".json", ""): row.code for row in rows}
        expected = {made[name].name: "removed" for name in due}
        expected.update({
            made["deep-change"].name: "changed",
            made["time-put-back"].name: "changed",
            made["worktree-outside"].name: "outside-worktree",
            made["other-device"].name: "other-device",
            made["hold"].name: "hold",
            "kept": "outside-root",
            made["now-a-link"].name: "replaced",
            made["now-another"].name: "another-folder",
            made["gone"].name: "dropped",
            made["version"].name: "unknown-version",
            made["kind"].name: "unknown-kind",
            made["garbage"].name: "unreadable-record",
            "browser": "browser",
        })
        self.assertEqual(codes, expected)

        after = manifest(self.base)
        gone = [f"stand-in/work/{made[name].name}" for name in due]
        gone += [f"stand-in/registry/{made[name].name}.json" for name in [*due, "gone"]]
        self.assertEqual(
            set(before) - set(after),
            {path for path in before if any(path == item or path.startswith(item + os.sep) for item in gone)})
        self.assertEqual(set(after) - set(before), {"stand-in/removed.log"})
        self.assertEqual({path for path in after if path in before and after[path] != before[path]}, set())

        logged = [json.loads(line) for line in (self.root / "removed.log").read_text().splitlines()]
        self.assertEqual(sorted((line["action"], Path(line["path"]).name) for line in logged),
                         sorted([("removed", made[name].name) for name in due]
                                + [("dropped", made["gone"].name)]))

        again = de_temp.sweep(self.settings(now), self.other_device(made["other-device"]))
        self.assertEqual({row.code for row in again} & {"removed", "dropped", "cannot-remove"}, set())
        self.assertEqual(manifest(self.base), after)

    @unittest.skipIf(os.getuid() == 0, "root reads every file")
    def test_a_record_or_folder_that_cannot_be_read_is_kept(self):
        denied = self.make("denied")
        closed = self.make("closed")
        self.record(denied).chmod(0)
        (closed / "a").chmod(0)
        rows = de_temp.sweep(self.settings(time.time() + 48 * HOUR))
        self.assertEqual({Path(row.path).name.replace(".json", ""): row.code for row in rows},
                         {denied.name: "unreadable-record", closed.name: "cannot-read"})
        self.assertTrue(denied.is_dir())
        self.assertTrue(closed.is_dir())

    def test_a_folder_swapped_after_it_was_judged_is_not_removed(self):
        folder = self.make("swapped")
        record = json.loads(self.record(folder).read_text())
        folder.rename(self.outside / "original")
        (self.outside / "victim").mkdir()
        (self.outside / "victim" / "file").write_text("stays")
        for swap in (lambda: folder.symlink_to(self.outside / "victim"),
                     lambda: (self.outside / "victim").rename(folder)):
            swap()
            with self.assertRaises(OSError):
                de_temp.remove_folder(self.settings(time.time()), record)
            self.assertEqual((folder / "file").read_text(), "stays")
            if folder.is_symlink():
                folder.unlink()

    def test_a_recorded_use_keeps_the_folder(self):
        folder = self.make("used")
        now = time.time()
        self.edit(folder, last_used=de_temp.stamp(now + 40 * HOUR))
        self.assertEqual([row.code for row in de_temp.sweep(self.settings(now + 48 * HOUR))], ["changed"])
        self.assertTrue(folder.is_dir())

    def test_two_sweeps_at_once(self):
        folders = [self.make(f"task{index}") for index in range(6)]
        later = time.time() + 48 * HOUR
        env = self.environment(later)
        running = [subprocess.Popen([sys.executable, "-B", str(ROOT / "bin" / "de_temp.py"), "sweep-now"],
                                    env=env, stderr=subprocess.PIPE, text=True) for _ in range(2)]
        for process in running:
            _, errors = process.communicate(timeout=60)
            self.assertEqual((process.returncode, errors), (0, ""))
        self.assertEqual([folder for folder in folders if folder.exists()], [])
        self.assertEqual(list(self.registry.iterdir()), [])

    def test_a_second_sweeper_leaves_while_one_works(self):
        folder = self.make("held")
        with (self.root / "lock").open() as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.assertEqual(de_temp.sweep(self.settings(time.time() + 48 * HOUR)), [])
        self.assertTrue(folder.is_dir())

    def test_a_root_that_is_a_link_open_or_foreign_is_refused(self):
        folder = self.make("mine")
        later = time.time() + 48 * HOUR
        with self.assertRaises(ValueError):
            de_temp.sweep(self.settings(later)._replace(uid=os.getuid() + 1))
        self.root.chmod(0o777)
        self.assertNotEqual(self.de("new", "other", now=later).returncode, 0)
        self.root.chmod(0o700)
        real = self.base / "real"
        self.root.rename(real)
        self.root.symlink_to(real)
        self.assertNotEqual(self.de("new", "other", now=later).returncode, 0)
        self.assertEqual(os.listdir(real / "work"), [folder.name])

    def test_the_clock_is_not_read_for_the_real_root(self):
        real = de_temp.settings_from({"DE_SCRATCH_NOW": "99999999999", "DE_SCRATCH_SCAN": "/nowhere"})
        self.assertLess(real.now, time.time() + HOUR)
        self.assertNotIn(Path("/nowhere"), real.scan)


class Commands(Stand):
    def test_new_records_the_folder_and_sweeps_first(self):
        old = self.make("old")
        later = time.time() + 48 * HOUR
        folder = self.make("pr-7", now=later)
        self.assertFalse(old.exists())
        self.assertEqual(os.listdir(self.registry), [f"{folder.name}.json"])
        record = json.loads(self.record(folder).read_text())
        found = os.lstat(folder)
        self.assertEqual((record["version"], record["kind"], record["id"], record["path"], record["task"]),
                         (1, "temp", folder.name, str(folder), "pr-7"))
        self.assertEqual(record["temp"], {"dev": found.st_dev, "ino": found.st_ino})
        self.assertEqual(record["made"], record["last_used"])
        for path in (self.root, self.registry, self.work, folder):
            self.assertEqual(stat.S_IMODE(os.lstat(path).st_mode), 0o700)

    def test_a_task_name_cannot_leave_the_work_folder(self):
        for name in ("../up", "a/b", ".hidden", ""):
            self.assertNotEqual(self.de("new", name).returncode, 0)
        self.assertFalse(self.root.exists())

    def test_list_names_recorded_folders_and_unrecorded_clones_and_installs(self):
        kept = self.make("kept")
        held = self.make("held")
        self.edit(held, hold=True)
        git("init", "-q", str(self.scan / "clone" / "repository"))
        (self.scan / "installed" / "web" / "node_modules").mkdir(parents=True)
        (self.scan / "plain").mkdir()
        (self.work / "stray" / "node_modules").mkdir(parents=True)
        before = manifest(self.base)
        ran = self.de("list", now=time.time() + 48 * HOUR)
        self.assertEqual(ran.returncode, 0, ran.stderr)
        rows = [de_temp.Row(*line.split("\t")) for line in ran.stdout.splitlines()]  # reader: this test
        self.assertEqual(self.rows(rows), {kept.name: "due", held.name: "hold", "clone": "unrecorded",
                                           "installed": "unrecorded", "stray": "unrecorded"})
        self.assertEqual(manifest(self.base), before)

    def test_the_session_start_hook_sweeps_in_the_background(self):
        folder = self.make("dead-session")
        young = self.make("young")
        (young / "hold-me").write_text("x")
        self.edit(young, hold=True)
        hooks = json.loads((ROOT / "hooks" / "hooks.json").read_text())["hooks"]["SessionStart"]
        commands = [hook["command"] for group in hooks for hook in group["hooks"]
                    if "de_temp.py" in hook["command"]]
        self.assertEqual(len(commands), 1)
        env = dict(self.environment(time.time() + 48 * HOUR), CLAUDE_PLUGIN_ROOT=str(ROOT))
        ran = subprocess.run(["sh", "-c", commands[0]], env=env, capture_output=True, timeout=30)
        self.assertEqual((ran.returncode, ran.stdout, ran.stderr), (0, b"", b""))
        deadline = time.time() + 30
        with contextlib.suppress(FileNotFoundError):
            while (folder.exists() or self.record(folder).exists()) and time.time() < deadline:
                time.sleep(0.05)
        self.assertFalse(folder.exists())
        self.assertTrue(young.is_dir())

    def test_the_hook_call_leaves_the_removing_to_another_process(self):
        folder = self.make("dead-session")
        with mock.patch.dict(os.environ, self.environment(time.time() + 48 * HOUR)):
            with mock.patch.object(de_temp.subprocess, "Popen") as started:
                self.assertEqual(de_temp.main(["sweep"]), 0)
        self.assertEqual(started.call_count, 1)
        self.assertTrue(folder.is_dir())


if __name__ == "__main__":
    unittest.main()

"""`de temp`: every case runs on a stand-in root under a temporary folder, with the test's clock."""
import contextlib
import ctypes
from datetime import datetime, timezone
import errno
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
import types
import unicodedata
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "bin"))
de_temp = importlib.import_module("de_temp")

HOUR = 3600
DAY = 24 * HOUR
# The shell running the tests may be a Paseo agent: nothing of it reaches a case.
OWN_SHELL = ("PASEO_AGENT_ID", "PASEO_HOME", "PASEO_CLI", "PASEO_HOST", "DE_SCRATCH_NOW")


def paseo_time(seconds):
    """A time as `paseo ls --json` writes it, to the millisecond."""
    return datetime.fromtimestamp(seconds, timezone.utc).isoformat(timespec="milliseconds")[:-6] + "Z"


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
        self.command = self.base / "paseo"
        self.calls = self.base / "paseo-calls"
        self.stand_in("sys.exit(1)")

    def stand_in(self, body):
        """Write the stand-in for Paseo's command; it notes each call it gets."""
        self.command.write_text(
            f"#!{sys.executable}\nimport json, os, sys, time\n"
            f"with open({str(self.calls)!r}, 'a') as calls:\n"
            "    print(json.dumps([sys.argv[1:], os.environ.get('PASEO_HOME') or os.environ.get('PASEO_HOST')]), file=calls)\n"
            f"{body}\n")
        self.command.chmod(0o700)

    def answer(self, **archived):
        """Paseo lists these agents (`None`: not archived) and refuses any other home."""
        agents = [{"id": name, "archivedAt": None if at is None else paseo_time(at)}
                  for name, at in archived.items()]
        self.stand_in(f"if '--home' in sys.argv:\n    sys.exit(1)\nprint({json.dumps(agents)!r})")

    def asked(self):
        if not self.calls.exists():
            return []
        return [json.loads(line) for line in self.calls.read_text().splitlines()]

    def unlock(self):
        for current, folders, _ in os.walk(self.base):
            for name in folders:
                path = os.path.join(current, name)
                if not os.path.islink(path):
                    os.chmod(path, 0o700)

    def environment(self, now=None, **shell):
        env = {key: value for key, value in os.environ.items() if key not in OWN_SHELL}
        env.update(shell, DE_SCRATCH_ROOT=str(self.root), DE_SCRATCH_SCAN=str(self.scan),
                   DE_SCRATCH_PASEO=str(self.command))
        if now is not None:
            env["DE_SCRATCH_NOW"] = repr(now)
        settings = de_temp.settings_from(env)
        self.assertEqual(settings.root, self.root)
        return env

    def settings(self, now):
        return de_temp.settings_from(self.environment(now))

    def de(self, *args, now=None, **shell):
        return subprocess.run([sys.executable, "-B", str(ROOT / "bin" / "de"), "temp", *args],
                              env=self.environment(now, **shell), capture_output=True, text=True,
                              timeout=60)

    def make(self, task, now=None, **shell):
        ran = self.de("new", task, now=now, **shell)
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
        # A sweep would move it and move it straight back, so `list` is where this shows.
        listed = self.rows(de_temp.listing(self.settings(now)))
        self.assertEqual(listed[made["now-another"].name], "another-folder")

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
        aside = Path(de_temp.aside_of(str(folder)))
        for swap in (lambda: aside.symlink_to(self.outside / "victim"),
                     lambda: (self.outside / "victim").rename(aside)):
            swap()
            with self.assertRaises(OSError):
                de_temp.remove_folder(self.settings(time.time()), record)
            self.assertEqual((aside / "file").read_text(), "stays")
            if aside.is_symlink():
                aside.unlink()

    def test_a_write_after_it_was_judged_keeps(self):
        folder = self.make("late")
        now = time.time() + 48 * HOUR
        judged = de_temp.judge_file
        note = folder / "a" / "b" / "c" / "file"

        def then_write(*args):
            result = judged(*args)
            note.write_text("second")
            os.utime(note, (now, now))
            return result

        with mock.patch.object(de_temp, "judge_file", then_write):
            rows = de_temp.sweep(self.settings(now))
        self.assertEqual([row.code for row in rows], ["changed"])
        self.assertEqual(note.read_text(), "second")
        self.assertTrue(self.record(folder).exists())

    def test_a_record_that_names_another_folder_removes_nothing(self):
        folder = self.make("case")
        other = self.work / "manual"
        other.mkdir()
        (other / "mine").write_text("never recorded")
        own = json.loads(self.record(folder).read_text())
        found = os.lstat(other)
        aimed = dict(own, path=str(other), temp=dict(own["temp"], dev=found.st_dev, ino=found.st_ino))
        for name, file, record in (("another folder", folder.name, aimed),
                                   ("another id", folder.name, dict(own, id="manual")),
                                   ("another file name", "manual-record", own)):
            with self.subTest(name):
                for old in self.registry.iterdir():
                    old.unlink()
                self.add_record(file, **record)
                rows = de_temp.sweep(self.settings(time.time() + 48 * HOUR))
                self.assertEqual([row.code for row in rows], ["unreadable-record"])
                self.assertTrue((other / "mine").exists())
                self.assertTrue(folder.is_dir())

    def test_nothing_goes_without_its_removal_line(self):
        folder, gone = self.make("case"), self.make("gone")
        shutil.rmtree(gone)
        log = self.root / "removed.log"
        log.mkdir()
        settings = self.settings(time.time() + 48 * HOUR)
        self.assertEqual({row.code for row in de_temp.sweep(settings)}, {"cannot-remove"})
        self.assertTrue((folder / "a" / "b" / "c" / "file").exists())
        self.assertTrue(self.record(folder).exists() and self.record(gone).exists())
        log.rmdir()
        write = os.write

        def cut_short(descriptor, data):
            return write(descriptor, data[:5] if data.startswith(b'{"at"') else data)

        def full(descriptor, data):
            if data.startswith(b'{"at"'):
                raise OSError(errno.ENOSPC, "full")
            return write(descriptor, data)

        for name, failing in (("short", cut_short), ("full", full)):
            with self.subTest(write=name), mock.patch.object(os, "write", failing):
                self.assertEqual({row.code for row in de_temp.sweep(settings._replace(scan=[]))}, {"cannot-remove"})
                self.assertTrue((folder / "a" / "b" / "c" / "file").exists())
                self.assertTrue(self.record(folder).exists() and self.record(gone).exists())
                self.assertEqual(log.read_bytes(), b"")
        unlink = os.unlink

        def interrupted(path, *, dir_fd=None):
            if dir_fd is not None:
                raise PermissionError("interrupted")
            unlink(path)

        with mock.patch.object(os, "unlink", interrupted):
            rows = de_temp.sweep(settings._replace(scan=[]))
        self.assertIn("cannot-remove", [row.code for row in rows])
        self.assertTrue(self.record(folder).exists())
        self.assertTrue(folder.is_dir())
        self.assertFalse(os.path.lexists(de_temp.aside_of(str(folder))))
        self.assertNotIn(folder.name, log.read_text() if log.exists() else "")
        self.assertEqual([row.code for row in de_temp.sweep(self.settings(time.time() + 96 * HOUR))
                          if Path(row.path) == folder], ["removed"])
        lines = [json.loads(line) for line in log.read_text().splitlines()]
        self.assertEqual(sorted((line["action"], Path(line["path"]).name) for line in lines),
                         sorted([("removed", folder.name), ("dropped", gone.name)]))
        self.assertEqual(list(self.registry.iterdir()), [])

    def test_the_record_is_in_place_before_the_folder_is_handed_over(self):
        move = de_temp.move
        seen = []

        def rename(source, target):
            if target.endswith(".json"):
                record = json.loads(Path(source).read_text())
                seen.append((Path(target).exists(), Path(record["path"]).is_dir(), record["temp"]["PASEO_AGENT_ID"]))
            return move(source, target)

        settings = self.settings(time.time())._replace(owner={"PASEO_AGENT_ID": "one"})
        with mock.patch.object(de_temp, "move", rename):
            folder = Path(de_temp.new(settings, "case"))
        self.assertEqual(seen, [(False, True, "one")])
        self.assertTrue(self.record(folder).is_file())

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

    def test_the_real_root_ignores_what_exists_for_tests(self):
        real = de_temp.settings_from({"DE_SCRATCH_NOW": "99999999999", "DE_SCRATCH_SCAN": "/nowhere",
                                      "DE_SCRATCH_PASEO": "/stand-in", "PASEO_CLI": "/the/cli"})
        self.assertLess(real.now, time.time() + HOUR)
        self.assertNotIn(Path("/nowhere"), real.scan)
        self.assertEqual(real.paseo, "/the/cli")

    def test_the_command_comes_from_paseo_cli_or_path(self):
        root = {"DE_SCRATCH_ROOT": str(self.root), "PATH": str(self.base)}
        self.assertEqual(de_temp.settings_from(root).paseo, str(self.command))
        self.assertEqual(de_temp.settings_from(dict(root, PASEO_CLI="/the/cli")).paseo, "/the/cli")
        self.assertIsNone(de_temp.settings_from(dict(root, PATH=str(self.outside))).paseo)


class Owners(Stand):
    """Folders made by a Paseo agent, judged against what the stand-in says of it."""

    def made(self, *agents, elsewhere=()):
        self.folders = {name: self.make(name, PASEO_AGENT_ID=name) for name in agents}
        for name in elsewhere:
            self.folders[name] = self.make(name, PASEO_AGENT_ID=name, PASEO_HOME=str(self.base / "closed"))
        return newest_time(self.root)

    def codes(self, now, written=(), **settings):
        """Sweep, and check that nothing but the folders it says it removed, and their records, went."""
        def logged():
            log = self.root / "removed.log"
            lines = log.read_text().splitlines() if log.exists() else []
            return [(line["action"], Path(line["path"]).name) for line in map(json.loads, lines)]

        apart = {"paseo-calls", "stand-in/removed.log"}
        apart.update(str(path.relative_to(self.base)) for path in written)
        before, lines = manifest(self.base), logged()
        rows = de_temp.sweep(self.settings(now)._replace(**settings))
        names = {folder.name: name for name, folder in self.folders.items()}
        codes = {names[Path(row.path).name]: row.code for row in rows}
        removed = [self.folders[name] for name, code in codes.items() if code == "removed"]
        gone = [str(path.relative_to(self.base)) for folder in removed
                for path in (folder, self.record(folder))]
        expected = {path: found for path, found in before.items() if path not in apart
                    and not any(path == item or path.startswith(item + os.sep) for item in gone)}
        after = {path: found for path, found in manifest(self.base).items() if path not in apart}
        self.assertEqual(after, expected)
        self.assertEqual(sorted(logged()[len(lines):]), sorted(("removed", folder.name) for folder in removed))
        return codes

    def test_an_archived_agent_gives_a_day_and_an_open_or_unknown_one_fourteen(self):
        start = self.made("open", "long-archived", "just-archived", "archived-before", "unknown",
                          elsewhere=("unasked",))
        self.answer(**{"open": None, "long-archived": start + HOUR, "just-archived": start + 47 * HOUR,
                       "archived-before": start - 100 * HOUR})
        self.assertEqual(self.codes(start + 2 * DAY), {
            "open": "agent-open", "long-archived": "removed", "just-archived": "agent-archived",
            "archived-before": "removed", "unknown": "agent-unknown", "unasked": "paseo-unavailable"})
        self.assertEqual(len(self.asked()), 2)
        self.assertEqual(self.codes(start + 13 * DAY), {
            "open": "agent-open", "just-archived": "removed", "unknown": "agent-unknown",
            "unasked": "paseo-unavailable"})
        self.assertEqual(self.codes(start + 15 * DAY), {
            "open": "removed", "unknown": "removed", "unasked": "paseo-unavailable"})

    def test_a_change_within_the_day_keeps_and_paseo_is_not_asked(self):
        start = self.made("archived")
        self.answer(archived=start - 100 * HOUR)
        self.assertEqual(self.codes(start + 12 * HOUR), {"archived": "changed"})
        self.assertEqual(self.asked(), [])

    def changes_while_asked(self):
        """A folder that is written into while Paseo is answering about its agent."""
        start = self.made("busy")
        inside = self.folders["busy"] / "a" / "new"
        answer = json.dumps([{"id": "busy", "archivedAt": paseo_time(start - 100 * HOUR)}])
        self.stand_in(f"time.sleep(1)\nopen({str(inside)!r}, 'w').close()\nprint({answer!r})")
        return start, inside

    def test_a_change_while_paseo_answers_keeps(self):
        start, inside = self.changes_while_asked()
        self.assertEqual(self.codes(start + DAY + 0.5, written=[inside]), {"busy": "changed"})
        self.assertTrue(inside.exists())

    def test_a_hold_set_while_paseo_answers_keeps(self):
        start = self.made("held")
        record = self.record(self.folders["held"])
        staged = self.base / "staged"
        staged.write_text(json.dumps(dict(json.loads(record.read_text()), hold=True)))
        answer = json.dumps([{"id": "held", "archivedAt": paseo_time(start - 100 * HOUR)}])
        self.stand_in(f"os.replace({str(staged)!r}, {str(record)!r})\nprint({answer!r})")
        rows = de_temp.sweep(self.settings(start + 2 * DAY))
        self.assertEqual([row.code for row in rows], ["changed"])
        self.assertTrue(self.folders["held"].is_dir())
        self.assertTrue(record.exists())
        self.assertEqual(len(self.asked()), 1)

    def test_list_sees_a_change_made_while_paseo_answers(self):
        start, _ = self.changes_while_asked()
        rows = de_temp.listing(self.settings(start + DAY + 0.5))
        self.assertEqual(self.rows(rows), {self.folders["busy"].name: "changed"})

    def test_while_paseo_cannot_be_asked_every_agent_folder_is_kept(self):
        start = self.made("mine")
        later = start + 30 * DAY
        gone = paseo_time(start)
        listed = json.dumps([{"id": "mine", "archivedAt": gone}])
        refused = json.dumps({"error": {"code": "DAEMON_NOT_RUNNING"}})
        answers = {
            "not running": f"print({refused!r}, file=sys.stderr)\nsys.exit(1)",
            "access refused": "print('EPERM: uv_uptime', file=sys.stderr)\nsys.exit(1)",
            "failed with a list": f"print({listed!r})\nsys.exit(2)",
            "not json": f"print('mine archived {gone}')",
            "cut short": f"print({listed[:-1]!r})",
            "not text": "sys.stdout.buffer.write(bytes([255, 254, 253]))",
            "not a list": f"print({json.dumps({'mine': gone})!r})",
            "two rows disagree": f"print({json.dumps([{'id': 'mine', 'archivedAt': None}, {'id': 'mine', 'archivedAt': gone}])!r})",
            "no archive field": f"print({json.dumps([{'id': 'mine'}])!r})",
            "a time without a zone": f"print({json.dumps([{'id': 'mine', 'archivedAt': gone[:-1]}])!r})",
        }
        for name, body in answers.items():
            with self.subTest(name):
                self.stand_in(body)
                self.assertEqual(self.codes(later), {"mine": "paseo-unavailable"})
        for name, command in (("no command", None), ("not there", str(self.base / "none"))):
            with self.subTest(name):
                self.assertEqual(self.codes(later, paseo=command), {"mine": "paseo-unavailable"})
        self.assertTrue(self.folders["mine"].is_dir())
        self.stand_in(f"print({listed!r})")
        self.assertEqual(self.codes(later), {"mine": "removed"})

    def test_a_command_that_does_not_answer_in_time_keeps(self):
        start = self.made("slow")
        self.command.write_text("#!/bin/sh\nsleep 30\necho '[]'\n")
        began = time.time()
        self.assertEqual(self.codes(start + 30 * DAY, timeout=0.5), {"slow": "paseo-unavailable"})
        self.assertLess(time.time() - began, 10)

    def test_the_home_a_folder_was_made_with_is_the_one_asked(self):
        home = str(self.base / "home")
        self.make("first", PASEO_AGENT_ID="a", PASEO_HOME=home)
        self.make("second", PASEO_AGENT_ID="b", PASEO_HOME=home)
        third = self.make("third", PASEO_AGENT_ID="c")
        own = json.loads(self.record(third).read_text())["temp"]
        self.edit(third, temp=dict(own, PASEO_CLI=str(self.base / "from-a-record")))
        self.stand_in("print('[]')")
        with mock.patch.dict(os.environ, PASEO_HOME="/the/sweeper/own", PASEO_HOST="elsewhere:1"):
            de_temp.sweep(self.settings(time.time() + 2 * DAY))
        listing = ["ls", "-g", "-a", "--json"]
        self.assertEqual(sorted(self.asked()), sorted([[listing + ["--home", home], None],
                                                       [listing, None]]))

    def test_a_record_with_a_broken_maker_is_kept(self):
        folder = self.make("broken", PASEO_AGENT_ID="a")
        own = json.loads(self.record(folder).read_text())["temp"]
        self.answer()
        for field, value in (("PASEO_AGENT_ID", ""), ("PASEO_AGENT_ID", None), ("PASEO_HOME", "here")):
            with self.subTest(field=field, value=value):
                self.edit(folder, temp=dict(own, **{field: value}))
                rows = de_temp.sweep(self.settings(time.time() + 30 * DAY))
                self.assertEqual([row.code for row in rows], ["unreadable-record"])
        self.edit(folder, temp=dict(own, PASEO_AGENT_ID=["wrong"], PASEO_HOME=str(self.base / "other")))
        rows = de_temp.sweep(self.settings(time.time() + 30 * DAY))
        self.assertEqual([row.code for row in rows], ["unreadable-record"])
        self.assertEqual(self.asked(), [])
        self.assertTrue(folder.is_dir())


class Aside(Stand):
    """The last check happens after the folder has been moved off its path."""

    def due(self, name="case"):
        folder = self.make(name)
        return folder, Path(de_temp.aside_of(str(folder)))

    def during_check(self, aside, action):
        """An lstat that runs `action` once, when the last look reaches the deepest file."""
        done = []

        def lstat(path):
            if not done and str(path) == str(aside / "a" / "b" / "c" / "file"):
                done.append(True)
                action()
            return os.lstat(path)

        self.addCleanup(lambda: self.assertTrue(done, "the last look was not reached"))
        return lstat

    def logged(self):
        log = self.root / "removed.log"
        return [json.loads(line)["action"] for line in log.read_text().splitlines()] if log.exists() else []

    def run_sweep(self, lstat=os.lstat, now=None):
        rows = de_temp.sweep(self.settings(now or time.time() + 48 * HOUR), lstat)
        return [row.code for row in rows], [row.detail for row in rows]

    def assert_put_back(self, folder, aside):
        self.assertTrue(folder.is_dir())
        self.assertFalse(os.path.lexists(aside))
        self.assertTrue(self.record(folder).exists())
        self.assertEqual(self.logged(), [])

    def test_a_write_by_the_old_path_fails_during_the_last_look(self):
        folder, aside = self.due()
        refused = []

        def write():
            try:
                (folder / "a" / "b" / "c" / "file").write_text("late")
            except FileNotFoundError:
                refused.append(True)

        codes, _ = self.run_sweep(self.during_check(aside, write))
        self.assertEqual((codes, refused), (["removed"], [True]))

    def test_a_hold_set_during_the_last_look_keeps(self):
        folder, aside = self.due()
        codes, _ = self.run_sweep(self.during_check(aside, lambda: self.edit(folder, hold=True)))
        self.assertEqual(codes, ["changed"])
        self.assert_put_back(folder, aside)

    def test_a_write_through_an_open_file_not_yet_looked_at_keeps(self):
        folder, aside = self.due()
        with (folder / "a" / "b" / "c" / "file").open("a") as handle:
            codes, _ = self.run_sweep(self.during_check(aside, lambda: (handle.write("-more"), handle.flush())))
        self.assertEqual(codes, ["changed"])
        self.assert_put_back(folder, aside)
        self.assertEqual((folder / "a" / "b" / "c" / "file").read_text(), "first-more")

    def test_the_limit_a_write_to_a_file_already_looked_at_is_lost(self):
        folder, aside = self.due()
        (folder / "early").write_text("first")
        with (folder / "early").open("a") as handle:
            codes, _ = self.run_sweep(self.during_check(aside, lambda: (handle.write("-more"), handle.flush())))
        self.assertEqual(codes, ["removed"])
        self.assertFalse(os.path.lexists(aside) or folder.exists())

    def test_moving_a_folder_aside_does_not_count_as_a_change(self):
        for name, stopped in (("in one sweep", False), ("left by a stopped sweep", True)):
            with self.subTest(name):
                folder, aside = self.due("moved")
                newest = newest_time(folder)
                time.sleep(0.6)
                if stopped:
                    folder.rename(aside)
                # A day past the last change, and not yet a day past the move.
                codes, _ = self.run_sweep(now=newest + DAY + 0.3)
                self.assertEqual(codes, ["removed"])
                self.assertFalse(os.path.lexists(aside) or folder.exists())

    def test_a_read_only_folder_is_moved_and_removed(self):
        folder, aside = self.due()
        folder.chmod(0o500)
        codes, _ = self.run_sweep()
        self.assertEqual(codes, ["removed"])
        self.assertFalse(os.path.lexists(aside) or folder.exists())

    def kill(self, at):
        """Run a sweep in another process that dies, with no cleanup, at `at`."""
        script = ("import os, sys\n"
                  f"sys.path.insert(0, {str(ROOT / 'bin')!r})\n"
                  "import de_temp\n"
                  f"{at}\n"
                  "de_temp.main(['sweep-now'])\n")
        ran = subprocess.run([sys.executable, "-B", "-c", script], env=self.environment(time.time() + 48 * HOUR),
                             capture_output=True, text=True, timeout=60)
        self.assertEqual((ran.returncode, ran.stderr), (9, ""))

    def test_a_sweep_killed_after_the_move_leaves_a_folder_a_later_one_finds(self):
        folder, aside = self.due()
        (folder / "web" / "node_modules").mkdir(parents=True)
        self.kill("de_temp.check_again = lambda *a: os._exit(9)")
        self.assertEqual((folder.exists(), aside.is_dir(), self.record(folder).exists()), (False, True, True))

        rows = de_temp.listing(self.settings(time.time()))
        self.assertEqual([(row.code, row.path) for row in rows], [("changed", str(folder))])
        self.assertIn(str(aside), rows[0].detail)

        codes, _ = self.run_sweep(now=time.time())
        self.assertEqual(codes, ["changed"])
        self.assert_put_back(folder, aside)

        self.kill("de_temp.check_again = lambda *a: os._exit(9)")
        codes, _ = self.run_sweep()
        self.assertEqual(codes, ["removed"])
        self.assertFalse(os.path.lexists(aside) or folder.exists() or self.record(folder).exists())

    def test_an_empty_folder_left_at_the_path_does_not_hide_the_one_set_aside(self):
        folder, aside = self.due()
        self.kill("de_temp.check_again = lambda *a: os._exit(9)")
        folder.mkdir()
        theirs = os.lstat(folder).st_ino
        codes, details = self.run_sweep(now=time.time())
        self.assertEqual(codes, ["changed"])
        self.assertIn(str(aside), details[0])
        self.assertTrue((aside / "a" / "b" / "c" / "file").exists())
        codes, _ = self.run_sweep()
        self.assertEqual(codes, ["removed"])
        self.assertEqual((os.path.lexists(aside), os.lstat(folder).st_ino, os.listdir(folder)), (False, theirs, []))

    def test_a_sweep_killed_during_removal_leaves_the_rest_findable(self):
        folder, aside = self.due()
        self.kill("unlink = os.unlink\n"
                  "os.unlink = lambda path, *, dir_fd=None: os._exit(9) if dir_fd is not None else unlink(path)")
        self.assertEqual((folder.exists(), aside.is_dir(), self.record(folder).exists()), (False, True, True))
        codes, _ = self.run_sweep()
        self.assertEqual(codes, ["removed"])
        self.assertFalse(os.path.lexists(aside) or self.record(folder).exists())

    def test_what_took_the_path_meanwhile_is_not_overwritten(self):
        takers = {"an empty folder": lambda path: path.mkdir(),
                  "a full folder": lambda path: (path.mkdir(), (path / "theirs").write_text("x")),
                  "a file": lambda path: path.write_text("theirs"),
                  "a link": lambda path: path.symlink_to(self.outside)}
        for index, (name, take) in enumerate(takers.items()):
            with self.subTest(name):
                folder, aside = self.due(f"taken{index}")
                taken = []

                def interfere():
                    take(folder)
                    taken.append(os.lstat(folder).st_ino)
                    (aside / "a" / "b" / "c" / "file").write_text("second")

                codes, details = self.run_sweep(self.during_check(aside, interfere))
                self.assertEqual(codes[-1:], ["changed"])
                self.assertIn(str(aside), details[-1])
                self.assertEqual(os.lstat(folder).st_ino, taken[0])
                self.assertEqual((aside / "a" / "b" / "c" / "file").read_text(), "second")
                self.assertTrue(self.record(folder).exists())
                self.assertEqual(self.logged(), [])
                self.record(folder).unlink()

    TAKERS = ("an empty folder", "a full folder", "a file", "a link")

    def take(self, path, kind):
        """Put something of `kind` at `path`, and return its inode."""
        if kind == "a file":
            path.write_text("theirs")
        elif kind == "a link":
            path.symlink_to(self.outside)
        else:
            path.mkdir()
            if kind == "a full folder":
                (path / "theirs").write_text("x")
        return os.lstat(path).st_ino

    def just_before(self, action):
        """Run `action(source, target)` immediately before each move the sweep makes.

        A plain `os.rename` counts as a move too, so a sweep that uses one meets the same.
        """
        busy = []

        def watched(real):
            def rename(source, target, *args, **kwargs):
                if not busy:
                    busy.append(True)
                    try:
                        action(Path(source), Path(target))
                    finally:
                        busy.clear()
                return real(source, target, *args, **kwargs)
            return rename

        @contextlib.contextmanager
        def both():
            with mock.patch.object(de_temp, "move", watched(de_temp.move)), \
                    mock.patch.object(os, "rename", watched(os.rename)):
                yield

        return both()

    def listed(self, folder, now=None):
        [row] = [row for row in de_temp.listing(self.settings(now or time.time()))
                 if row.path == str(folder)]
        return row

    def forget_unlogged(self, folder):
        """The record is still there and nothing was logged; drop it before the next case."""
        self.assertTrue(self.record(folder).exists())
        self.assertEqual(self.logged(), [])
        self.record(folder).unlink()

    def test_what_appears_at_the_aside_name_just_before_the_move_is_not_replaced(self):
        for index, kind in enumerate(self.TAKERS):
            with self.subTest(kind):
                folder, aside = self.due(f"forward{index}")
                theirs = []
                with self.just_before(lambda source, target: target == aside and not theirs
                                      and theirs.append(self.take(target, kind))):
                    codes, _ = self.run_sweep()
                self.assertEqual(codes[-1:], ["cannot-remove"])
                self.assertEqual([os.lstat(aside).st_ino], theirs)
                self.assertEqual((folder / "a" / "b" / "c" / "file").read_text(), "first")
                self.forget_unlogged(folder)

    def test_what_appears_at_the_path_just_before_the_return_is_not_replaced(self):
        for index, kind in enumerate(self.TAKERS):
            with self.subTest(kind):
                folder, aside = self.due(f"back{index}")
                theirs = []

                def interleave(source, target):
                    if target == aside:
                        self.edit(folder, hold=True)
                    elif target == folder:
                        theirs.append(self.take(target, kind))

                with self.just_before(interleave):
                    codes, details = self.run_sweep()
                self.assertEqual(codes[-1:], ["changed"])
                self.assertIn(str(aside), details[-1])
                self.assertEqual([os.lstat(folder).st_ino], theirs)
                self.assertEqual((aside / "a" / "b" / "c" / "file").read_text(), "first")
                self.forget_unlogged(folder)

    def test_what_appears_at_the_path_before_a_swapped_file_goes_back_is_not_replaced(self):
        for index, kind in enumerate(self.TAKERS):
            with self.subTest(kind):
                folder, aside = self.due(f"again{index}")
                theirs = []

                def interleave(source, target):
                    if target == aside:
                        folder.rename(self.outside / f"ours{index}")
                        folder.write_text("first-save")
                    elif target == folder:
                        theirs.append(self.take(target, kind))

                with self.just_before(interleave):
                    codes, details = self.run_sweep()
                self.assertEqual(codes[-1:], ["another-folder"])
                self.assertIn(str(aside), details[-1])
                self.assertEqual([os.lstat(folder).st_ino], theirs)
                self.assertEqual(aside.read_text(), "first-save")
                self.forget_unlogged(folder)
                aside.unlink()

    def test_a_held_folder_left_by_a_killed_sweep_waits_for_its_path(self):
        folder, aside = self.due()
        self.kill("move = de_temp.move\n"
                  "de_temp.move = lambda source, target: (move(source, target), os._exit(9))")
        self.edit(folder, hold=True)
        folder.mkdir()
        (folder / "new").write_text("user")
        self.run_sweep()
        self.assertTrue(self.listed(folder).detail.partition(str(aside))[2])
        self.assertEqual((folder / "new").read_text(), "user")
        self.assertEqual((aside / "a" / "b" / "c" / "file").read_text(), "first")
        folder.rename(self.outside / "users")
        self.assertTrue(self.listed(folder).detail.endswith(str(aside)))
        self.run_sweep()
        self.assert_put_back(folder, aside)
        self.assertEqual((folder / "a" / "b" / "c" / "file").read_text(), "first")

    def refusing(self, number, when=lambda: True):
        """A system whose no-replace rename is missing (`None`) or refused with `number`."""
        real = ctypes.CDLL

        def refused(*args):
            ctypes.set_errno(number)
            return -1

        def library(*args, **kwargs):
            if not when():
                return real(*args, **kwargs)
            calls = {} if number is None else {"renamex_np": refused, "renameat2": refused}
            return types.SimpleNamespace(**calls)

        return mock.patch.object(de_temp.ctypes, "CDLL", library)

    REFUSALS = (None, errno.ENOSYS, errno.EINVAL, errno.ENOTSUP)

    def test_where_no_replace_rename_is_unavailable_nothing_moves(self):
        folder, aside = self.due()
        inode = os.lstat(folder).st_ino
        for number in self.REFUSALS:
            with self.subTest(number), self.refusing(number):
                codes, details = self.run_sweep()
                self.assertEqual(codes, ["cannot-remove"])
                with self.assertRaises(OSError) as answer:
                    de_temp.move(str(folder), str(aside))
                self.assertEqual(answer.exception.errno, number or errno.ENOSYS)
                self.assertEqual(os.lstat(folder).st_ino, inode)
                self.assertFalse(os.path.lexists(aside))
                self.assertEqual(self.logged(), [])
                row = self.listed(folder, time.time() + 48 * HOUR)
                self.assertEqual(row.code, "due")
        available = self.listed(folder, time.time() + 48 * HOUR).detail
        for number in self.REFUSALS:
            with self.subTest(listed=number), self.refusing(number):
                refused = self.listed(folder, time.time() + 48 * HOUR).detail
                self.assertTrue(refused.startswith(available))
                self.assertGreater(len(refused), len(available))

    def test_where_the_return_is_refused_the_folder_stays_aside_and_is_named(self):
        for index, number in enumerate(self.REFUSALS):
            with self.subTest(number):
                folder, aside = self.due(f"refused{index}")
                held = []

                def interleave(source, target):
                    if target == aside:
                        self.edit(folder, hold=True)
                    elif target == folder:
                        held.append(True)

                with self.just_before(interleave), self.refusing(number, lambda: bool(held)):
                    codes, details = self.run_sweep()
                self.assertEqual(codes[-1:], ["changed"])
                self.assertTrue(details[-1].partition(str(aside))[2])
                self.assertFalse(os.path.lexists(folder))
                self.assertEqual((aside / "a" / "b" / "c" / "file").read_text(), "first")
                self.assertEqual(self.logged(), [])
                self.assertTrue(self.listed(folder).detail.endswith(str(aside)))
                with self.refusing(number):
                    self.assertTrue(self.listed(folder).detail.partition(str(aside))[2])
                self.record(folder).unlink()

    def test_each_system_is_asked_for_a_rename_that_does_not_replace(self):
        for platform, name, flags in (("darwin", "renamex_np", (b"from", b"to", 0x4)),
                                      ("linux", "renameat2", (-100, b"from", -100, b"to", 1))):
            asked = []

            def call(*args):
                asked.append(args)
                return 0

            library = types.SimpleNamespace(**{name: call})
            with self.subTest(platform), mock.patch.object(de_temp.sys, "platform", platform), \
                    mock.patch.object(de_temp.ctypes, "CDLL", lambda *a, **k: library):
                de_temp.move("from", "to")
                self.assertEqual(asked, [flags])

    def test_something_else_at_the_aside_name_is_left_and_nothing_goes(self):
        folder, aside = self.due()
        aside.mkdir()
        theirs = os.lstat(aside).st_ino
        for filled in (False, True):
            with self.subTest(filled=filled):
                if filled:
                    (aside / "theirs").write_text("x")
                codes, _ = self.run_sweep()
                self.assertEqual(codes, ["cannot-remove"])
                self.assertEqual(os.lstat(aside).st_ino, theirs)
                self.assertTrue((folder / "a" / "b" / "c" / "file").exists())
                self.assertEqual(self.logged(), [])
                # The recorded folder is at its path: the list claims nothing more of it.
                self.assertTrue(self.listed(folder).detail.endswith(str(aside)))

    def test_a_gone_record_is_looked_at_again_before_it_is_dropped(self):
        folder, _ = self.due()
        away = self.outside / "away"
        changes = {"a hold": (lambda: self.edit(folder, hold=True), "changed"),
                   "the folder back": (lambda: away.rename(folder), "due")}
        for name, (change, code) in changes.items():
            with self.subTest(name):
                folder.rename(away)
                done = []

                def lstat(path):
                    try:
                        return os.lstat(path)
                    except FileNotFoundError:
                        if not done and str(path) == str(folder):
                            done.append(True)
                            change()
                        raise

                codes, _ = self.run_sweep(lstat)
                self.assertEqual(codes, [code])
                self.assertTrue(self.record(folder).exists())
                self.assertEqual(self.logged(), [])
                if away.exists():
                    away.rename(folder)
                record = json.loads(self.record(folder).read_text())
                record.pop("hold", None)
                self.record(folder).write_text(json.dumps(record))

    def test_what_is_swapped_in_just_before_the_move_goes_back(self):
        swaps = {"another folder": lambda path: (path.mkdir(), (path / "theirs").write_text("x")),
                 "a file": lambda path: path.write_text("theirs"),
                 "a link": lambda path: path.symlink_to(self.outside)}
        for index, (name, swap) in enumerate(swaps.items()):
            with self.subTest(name):
                folder, aside = self.due(f"swap{index}")
                looked, theirs = [], []

                def lstat(path):
                    if str(path) == str(aside):
                        looked.append(True)
                        # The second look for the aside name comes just before the move.
                        if len(looked) == 2:
                            folder.rename(self.outside / f"ours{index}")
                            swap(folder)
                            theirs.append(os.lstat(folder).st_ino)
                    return os.lstat(path)

                codes, _ = self.run_sweep(lstat)
                self.assertEqual(codes[-1:], ["another-folder"])
                self.assertEqual(os.lstat(folder).st_ino, theirs[0])
                self.assertFalse(os.path.lexists(aside))
                self.assertTrue(self.record(folder).exists())
                self.assertEqual(self.logged(), [])
                self.record(folder).unlink()

    def test_a_worktree_inside_recorded_by_a_relative_path_is_not_outside(self):
        folder, aside = self.due()
        repository = folder / "repository"
        git("init", "-q", str(repository))
        git("-C", str(repository), "commit", "-q", "--allow-empty", "-m", "first")
        git("-C", str(repository), "worktree", "add", "-q", str(folder / "tree"))
        entry = repository / ".git" / "worktrees" / "tree"
        (entry / "gitdir").write_text(os.path.relpath(folder / "tree" / ".git", entry) + "\n")
        codes, _ = self.run_sweep()
        self.assertEqual(codes, ["removed"])
        self.assertFalse(os.path.lexists(aside) or folder.exists())

    @unittest.skipIf(os.getuid() == 0, "root writes everywhere")
    def test_a_record_that_cannot_be_dropped_leaves_no_line(self):
        folder, _ = self.due()
        shutil.rmtree(folder)
        self.registry.chmod(0o500)
        codes, _ = self.run_sweep()
        self.assertEqual(codes, ["cannot-remove"])
        self.assertTrue(self.record(folder).exists())
        self.assertEqual(self.logged(), [])

    def repository_with_worktree(self, repository, linked):
        git("init", "-q", str(repository))
        git("-C", str(repository), "commit", "-q", "--allow-empty", "-m", "first")
        git("-C", str(repository), "worktree", "add", "-q", str(linked))

    def test_what_took_the_path_does_not_make_a_worktree_there_an_inside_one(self):
        folder, aside = self.due()
        folder.rename(aside)
        folder.mkdir()
        self.repository_with_worktree(aside / "repository", folder / "active")
        codes, _ = self.run_sweep()
        self.assertEqual(codes, ["outside-worktree"])
        self.assertTrue((aside / "repository" / ".git").is_dir())
        git("-C", str(folder / "active"), "rev-parse", "--verify", "HEAD")

    def test_an_own_worktree_does_not_keep_a_folder_left_aside_with_its_path_free(self):
        folder, aside = self.due()
        self.repository_with_worktree(folder / "repository", folder / "tree")
        folder.rename(aside)
        codes, _ = self.run_sweep()
        self.assertEqual(codes, ["removed"])
        self.assertFalse(os.path.lexists(aside) or folder.exists())

    def test_the_path_taken_between_the_two_looks_keeps_a_folder_with_a_worktree(self):
        folder, aside = self.due()
        self.repository_with_worktree(folder / "repository", folder / "tree")
        move = de_temp.move

        def then_taken(source, target):
            move(source, target)
            if target == str(aside):
                folder.mkdir()

        with mock.patch.object(de_temp, "move", then_taken):
            codes, _ = self.run_sweep()
        self.assertEqual(codes, ["outside-worktree"])
        self.assertTrue((aside / "repository" / ".git").is_dir())

    def another_record(self, folder, tag="one"):
        """A record of a version DE does not know, ready to take a record's name."""
        fresh = self.base / f"another-{tag}"
        fresh.write_text(json.dumps({"version": 2, "kind": "other", "id": folder.name, "tag": tag}))
        return fresh, fresh.read_bytes()

    def due_and_gone(self):
        for name, gone in (("removed", False), ("dropped", True)):
            folder, _ = self.due(name)
            if gone:
                shutil.rmtree(folder)
            yield name, folder

    def test_a_record_put_in_place_of_the_judged_one_is_not_deleted(self):
        for name, folder in self.due_and_gone():
            with self.subTest(name):
                fresh, content = self.another_record(folder, name)
                record = self.record(folder)
                with self.just_before(lambda source, target: source == record and fresh.exists()
                                      and os.replace(fresh, record)):
                    codes, _ = self.run_sweep()
                self.assertFalse(fresh.exists(), "the swap was not reached")
                self.assertEqual(record.read_bytes(), content)
                self.assertEqual("dropped" in self.logged(), False)
                record.unlink()

    def test_a_record_put_in_place_after_the_removal_is_not_deleted(self):
        folder, _ = self.due()
        fresh, content = self.another_record(folder)
        real = de_temp.remove_folder

        def then_replaced(*args):
            real(*args)
            os.replace(fresh, self.record(folder))

        # It is not even moved: a return that fails would then leave it hidden.
        full = OSError(errno.ENOSPC, "full")
        with mock.patch.object(de_temp, "remove_folder", then_replaced), \
                mock.patch.object(de_temp, "publish", side_effect=full):
            codes, _ = self.run_sweep()
        self.assertEqual((codes, self.record(folder).read_bytes()), (["removed"], content))

    def test_a_rewritten_record_found_after_the_removal_is_never_moved(self):
        folder, _ = self.due()
        fresh = self.rewritten(folder, version=1.0)
        real = de_temp.remove_folder

        def then_rewritten(*args):
            real(*args)
            self.record(folder).write_bytes(fresh)

        # A return that fails would leave a moved record hidden.
        full = OSError(errno.ENOSPC, "full")
        with mock.patch.object(de_temp, "remove_folder", then_rewritten), \
                mock.patch.object(de_temp, "publish", side_effect=full):
            codes, _ = self.run_sweep()
        self.assertEqual((codes, self.record(folder).read_bytes()), (["removed"], fresh))

    def test_a_second_record_at_the_name_leaves_both(self):
        folder, _ = self.due()
        shutil.rmtree(folder)
        record = self.record(folder)
        first, first_content = self.another_record(folder, "first")
        second, second_content = self.another_record(folder, "second")

        def interleave(source, target):
            if source == record and first.exists():
                os.replace(first, record)
            elif target == record and second.exists():
                os.replace(second, record)

        with self.just_before(interleave):
            codes, _ = self.run_sweep()
        self.assertEqual(codes, ["changed"])
        self.assertEqual(record.read_bytes(), second_content)
        self.assertIn(first_content, [path.read_bytes() for path in self.registry.iterdir()])

    def test_records_are_dropped_and_kept_without_the_no_replace_rename(self):
        folder, _ = self.due()
        shutil.rmtree(folder)
        record = self.record(folder)
        fresh, content = self.another_record(folder)
        rename = os.rename

        def replaced(source, target):
            if Path(source) == record and fresh.exists():
                os.replace(fresh, record)
            rename(source, target)

        with self.refusing(errno.ENOTSUP), mock.patch.object(os, "rename", replaced):
            codes, _ = self.run_sweep()
        self.assertEqual((codes, record.read_bytes(), self.logged()), (["changed"], content, []))

    def candidates(self, *names):
        """The random ends `mkdtemp` tries, in this order."""
        return mock.patch.object(tempfile, "_get_candidate_names", return_value=iter(names))

    def test_a_record_already_at_a_new_name_is_not_overwritten(self):
        settings = self.settings(time.time())
        de_temp.open_root(settings, create=True)
        for number in (0, errno.ENOTSUP):
            with self.subTest(refused=number):
                taken = self.registry / f"task-taken{number}.json"
                taken.write_text("theirs")
                with self.refusing(number, lambda: bool(number)), self.candidates(f"taken{number}", f"free{number}"):
                    folder = Path(de_temp.new(settings, "task"))
                self.assertEqual((folder.name, taken.read_text()), (f"task-free{number}", "theirs"))
                self.assertFalse(os.path.lexists(self.work / f"task-taken{number}"))
                self.assertEqual(json.loads(self.record(folder).read_text())["path"], str(folder))

    def test_a_record_that_appears_just_before_publication_is_not_overwritten(self):
        settings = self.settings(time.time())
        de_temp.open_root(settings, create=True)
        taken = self.registry / "task-one.json"
        with self.just_before(lambda source, target: target == taken and not taken.exists()
                              and taken.write_text("theirs")), self.candidates("one", "two"):
            folder = Path(de_temp.new(settings, "task"))
        self.assertEqual((folder.name, taken.read_text()), ("task-two", "theirs"))

    def test_a_file_already_at_the_staging_name_is_left_as_it_was(self):
        settings = self.settings(time.time())
        de_temp.open_root(settings, create=True)
        staged = self.registry / ".task-one.same.tmp"
        staged.write_bytes(b"pending")
        with mock.patch.object(de_temp.secrets, "token_hex", lambda size: "same"), \
                self.candidates("one", "two"):
            folder = Path(de_temp.new(settings, "task"))
        self.assertEqual((folder.name, staged.read_bytes()), ("task-two", b"pending"))

    def test_what_takes_the_name_of_a_folder_that_gets_no_record_stays(self):
        settings = self.settings(time.time())
        theirs = []

        def swapped_then_full(source, target):
            folder = self.work / "task-one"
            folder.rename(self.outside / "ours")
            folder.mkdir()
            theirs.append(folder.stat().st_ino)
            raise OSError(errno.ENOSPC, "full")

        with mock.patch.object(de_temp, "publish", swapped_then_full), self.candidates("one"):
            with self.assertRaises(OSError):
                de_temp.new(settings, "task")
        self.assertEqual([(self.work / "task-one").stat().st_ino], theirs)

    def test_a_folder_that_gets_no_record_is_removed(self):
        settings = self.settings(time.time())
        full = OSError(errno.ENOSPC, "full")
        with mock.patch.object(de_temp, "publish", side_effect=full), self.candidates("one"):
            with self.assertRaises(OSError) as answer:
                de_temp.new(settings, "task")
        self.assertIs(answer.exception, full)
        self.assertEqual(os.listdir(self.work), [])

    def while_emptying(self, plant):
        """Run `plant` once, as the sweep deletes a file through a folder's descriptor."""
        real = os.unlink
        planted = []

        def unlink(path, *, dir_fd=None):
            real(path, dir_fd=dir_fd)
            if dir_fd is not None and not planted:
                planted.append(plant())

        return mock.patch.object(os, "unlink", unlink), planted

    def test_what_takes_a_name_while_its_folder_is_emptied_is_not_removed(self):
        for name, inner in (("top", ""), ("inner", "inner")):
            with self.subTest(name):
                folder, aside = self.due(name)
                shutil.rmtree(folder / "a", ignore_errors=True)
                self.assertEqual(os.listdir(folder), [])
                (folder / inner).mkdir(exist_ok=True)
                (folder / inner / "file").write_text("x")
                emptied = aside / inner

                def swap(emptied=emptied):
                    emptied.rename(self.outside / f"emptied-{emptied.name}")
                    emptied.mkdir()
                    return emptied.stat().st_ino

                patch, planted = self.while_emptying(swap)
                with patch:
                    codes, _ = self.run_sweep()
                self.assertEqual(codes, ["cannot-remove"])
                # An inner one went back with its folder to the path.
                left = (folder if inner else aside) / inner
                self.assertEqual([left.stat().st_ino], planted)
                self.assertTrue(self.record(folder).is_file())
                self.assertEqual(self.logged(), [])
                codes, _ = self.run_sweep()
                if inner:
                    # Inside a recorded folder, it goes with that folder at a later sweep.
                    self.assertEqual(codes, ["removed"])
                else:
                    self.assertEqual(codes, ["another-folder"])
                    self.assertEqual([left.stat().st_ino], planted)
                    self.record(folder).unlink()
                    left.rmdir()
                (self.root / "removed.log").unlink()

    def test_a_line_written_after_a_removal_line_keeps_both(self):
        folder, _ = self.due()
        log = self.root / "removed.log"

        def then_fail(path, *, dir_fd=None):
            with log.open("a") as handle:
                handle.write('{"action": "other"}\n')
            raise OSError(errno.EACCES, "no")

        with mock.patch.object(os, "unlink", then_fail):
            codes, _ = self.run_sweep()
        self.assertEqual((codes, self.logged()), (["cannot-remove"], ["removed", "other"]))
        self.assertTrue(self.record(folder).is_file())

    def test_a_record_that_will_not_be_deleted_has_still_left_the_registry(self):
        folder, _ = self.due()
        shutil.rmtree(folder)
        real = os.unlink

        def stuck(path, *, dir_fd=None):
            if str(path).endswith(".done"):
                raise OSError(errno.EPERM, "no")
            real(path, dir_fd=dir_fd)

        with mock.patch.object(os, "unlink", stuck):
            codes, _ = self.run_sweep()
        self.assertEqual((codes, self.logged()), (["dropped"], ["dropped"]))
        self.assertEqual([path.suffix for path in self.registry.iterdir()], [".done"])

    def test_a_record_a_stopped_sweep_left_hidden_stays(self):
        folder, _ = self.due()
        hidden = self.registry / f".{folder.name}.json.stopped.done"
        self.record(folder).rename(hidden)
        content = hidden.read_bytes()
        codes, _ = self.run_sweep()
        self.assertEqual((codes, hidden.read_bytes(), folder.is_dir()), ([], content, True))

    def test_a_record_not_understood_is_kept_when_its_folder_is_gone(self):
        for name, fields in (("time", {"last_used": "invalid"}),
                             ("agent", {"temp": {"dev": 1, "ino": 1, "PASEO_AGENT_ID": ""}})):
            with self.subTest(name):
                folder, _ = self.due(name)
                shutil.rmtree(folder)
                self.edit(folder, **fields)
                codes, _ = self.run_sweep()
                self.assertEqual(codes, ["unreadable-record"])
                self.assertTrue(self.record(folder).exists())
                self.record(folder).unlink()

    def test_list_names_what_took_a_recorded_name(self):
        folder, aside = self.due()
        folder.rename(aside)
        (folder / "node_modules").mkdir(parents=True)
        self.edit(folder, hold=True)
        other, beside = self.due("other")
        (beside / "node_modules").mkdir(parents=True)
        rows = de_temp.listing(self.settings(time.time()))
        self.assertEqual(sorted((row.code, row.path) for row in rows),
                         sorted([("hold", str(folder)), ("unrecorded", str(folder)),
                                 ("changed", str(other)), ("unrecorded", str(beside))]))

    def test_list_names_a_folder_once_when_its_record_is_not_understood(self):
        folder, _ = self.due()
        (folder / "node_modules").mkdir()
        self.edit(folder, version=2)
        rows = de_temp.listing(self.settings(time.time()))
        self.assertEqual([(row.code, row.path) for row in rows], [("unknown-version", str(folder))])

    def test_what_takes_the_aside_name_just_before_a_return_is_not_carried_to_the_path(self):
        folder, aside = self.due()
        folder.rename(aside)
        self.edit(folder, hold=True)
        theirs = []

        def swap(source, target):
            if target == folder and not theirs:
                aside.rename(self.outside / "ours")
                theirs.append(self.take(aside, "a full folder"))

        with self.just_before(swap):
            self.run_sweep()
        self.assertEqual([os.lstat(aside).st_ino], theirs)
        self.assertFalse(os.path.lexists(folder))

    def test_what_takes_the_aside_name_before_a_swapped_item_goes_back_stays_there(self):
        folder, aside = self.due()
        theirs = []

        def swap(source, target):
            if target == aside and not folder.is_file() and not theirs:
                folder.rename(self.outside / "ours")
                folder.write_text("swapped in")
            elif target == folder and not theirs:
                aside.rename(self.outside / "swapped")
                theirs.append(self.take(aside, "a full folder"))

        with self.just_before(swap):
            codes, _ = self.run_sweep()
        self.assertEqual(codes, ["another-folder"])
        self.assertEqual([os.lstat(aside).st_ino], theirs)
        self.assertFalse(os.path.lexists(folder))

    def rewritten(self, folder, **change):
        """The record's own values in other bytes; `True` and `1.0` still equal 1."""
        return json.dumps({**json.loads(self.record(folder).read_text()), **change}, indent=1).encode()

    def test_a_record_with_equal_values_in_other_bytes_is_not_the_judged_one(self):
        # During the last look the folder goes back.
        folder, aside = self.due("look")
        fresh = self.rewritten(folder, version=True)
        codes, _ = self.run_sweep(self.during_check(aside, lambda: self.record(folder).write_bytes(fresh)))
        self.assertEqual((codes, self.record(folder).read_bytes()), (["changed"], fresh))
        self.assert_put_back(folder, aside)
        self.record(folder).unlink()
        shutil.rmtree(folder)
        # While the folder is emptied it still goes, and the new record stays.
        folder, aside = self.due("emptying")
        fresh = self.rewritten(folder, version=1.0)
        patch, planted = self.while_emptying(lambda: self.record(folder).write_bytes(fresh))
        with patch:
            codes, _ = self.run_sweep()
        self.assertTrue(planted)
        self.assertEqual((codes, self.record(folder).read_bytes()), (["removed"], fresh))

    def test_a_record_rewritten_as_it_is_retired_is_not_deleted(self):
        for name, folder in self.due_and_gone():
            with self.subTest(name):
                record = self.record(folder)
                fresh = self.rewritten(folder, version=1.0)
                waiting = [fresh]
                with self.just_before(lambda source, target: source == record and waiting
                                      and record.write_bytes(waiting.pop())):
                    self.run_sweep()
                self.assertEqual((waiting, record.read_bytes()), ([], fresh))
                record.unlink()

    def test_a_gone_record_rewritten_before_the_second_look_is_not_dropped(self):
        folder, _ = self.due()
        shutil.rmtree(folder)
        fresh = self.rewritten(folder)
        waiting = [fresh]

        def lstat(path):
            if str(path) == str(folder) and waiting:
                self.record(folder).write_bytes(waiting.pop())
            return os.lstat(path)

        with mock.patch.object(de_temp, "retire") as retired:
            codes, _ = self.run_sweep(lstat)
        retired.assert_not_called()
        self.assertEqual((codes, self.record(folder).read_bytes()), (["changed"], fresh))
        self.assertEqual(self.logged(), [])

    def test_a_log_rewritten_to_the_same_length_is_not_cut(self):
        log = self.root / "removed.log"
        written = []

        def rewrite_and_fail(*args, **kwargs):
            data = log.read_bytes()
            written.append(data.replace(b"detail", b"DETAIL"))
            self.assertNotEqual(written[-1], data)
            log.write_bytes(written[-1])
            raise OSError(errno.EACCES, "no")

        for name, folder in self.due_and_gone():
            with self.subTest(name):
                target = (os, "unlink") if name == "removed" else (de_temp, "retire")
                with mock.patch.object(*target, rewrite_and_fail):
                    codes, _ = self.run_sweep()
                self.assertEqual(codes, ["cannot-remove"])
                self.assertEqual(log.read_bytes(), written[-1])
                log.unlink()
                self.record(folder).unlink()

    def test_list_tells_what_took_a_recorded_path_from_the_folder_whatever_the_version(self):
        folder, aside = self.due()
        folder.rename(aside)
        (folder / "node_modules").mkdir(parents=True)
        self.edit(folder, version=2)
        rows = de_temp.listing(self.settings(time.time()))
        self.assertEqual(sorted((row.code, row.path) for row in rows),
                         [("unknown-version", str(folder)), ("unrecorded", str(folder))])

    def test_a_worktree_put_back_at_the_path_during_a_look_is_not_inside(self):
        for name, visit in (("first look", 1), ("last look", 2)):
            with self.subTest(name):
                folder, aside = self.due(f"look-{visit}")
                folder.rename(aside)
                self.repository_with_worktree(aside / "repository", folder / "active")
                parked = self.outside / f"parked-{visit}"
                folder.rename(parked)
                waiting = [parked]
                seen = []

                def lstat(path):
                    # Looked at after the repository's `HEAD` has been seen.
                    if str(path) == str(aside / "repository" / ".git" / "objects" / "info"):
                        seen.append(path)
                        if len(seen) == visit and waiting:
                            waiting.pop().rename(folder)
                    return os.lstat(path)

                codes, _ = self.run_sweep(lstat)
                self.assertEqual(codes[-1], "outside-worktree")
                # A sweep that decides before the last look never reaches it; the folder then
                # stays, and goes back to its path.
                self.assertTrue(any((place / "repository" / ".git").is_dir()
                                    for place in (folder, aside)))
                if not waiting:
                    git("-C", str(folder / "active"), "rev-parse", "--verify", "HEAD")
                self.record(folder).unlink()

    def test_a_worktree_inside_a_folder_left_aside_recorded_relatively_goes_with_it(self):
        folder, aside = self.due()
        self.repository_with_worktree(folder / "repository", folder / "tree")
        entry = folder / "repository" / ".git" / "worktrees" / "tree"
        (entry / "gitdir").write_text(os.path.relpath(folder / "tree" / ".git", entry) + "\n")
        folder.rename(aside)
        codes, _ = self.run_sweep()
        self.assertEqual(codes, ["removed"])
        self.assertFalse(os.path.lexists(aside) or folder.exists())

    def test_a_git_file_written_after_the_walk_does_not_make_a_worktree_inside(self):
        folder, _ = self.due()
        self.repository_with_worktree(folder / "repository", folder / "tree")
        dot_git = folder / "tree" / ".git"
        text = dot_git.read_bytes()
        dot_git.unlink()
        real = de_temp.check_worktree

        def written_first(*args):
            dot_git.write_bytes(text)
            real(*args)

        with mock.patch.object(de_temp, "check_worktree", written_first):
            codes, _ = self.run_sweep()
        self.assertEqual(codes, ["outside-worktree"])
        self.assertTrue(dot_git.exists())

    def test_a_recorded_worktree_that_is_not_found_in_the_folder_keeps_it(self):
        def removed(tree):
            shutil.rmtree(tree)

        def no_git_file(tree):
            (tree / ".git").unlink()

        def of_another_repository(tree):
            (tree / ".git").write_text(f"gitdir: {self.outside / 'other' / '.git'}\n")

        for change in (removed, no_git_file, of_another_repository):
            with self.subTest(change.__name__):
                folder, _ = self.due(change.__name__)
                self.repository_with_worktree(folder / "repository", folder / "tree")
                change(folder / "tree")
                codes, _ = self.run_sweep()
                self.assertEqual(codes, ["outside-worktree"])
                self.assertTrue((folder / "repository" / ".git").is_dir())
                self.record(folder).unlink()


class BrowserRows(Stand):
    def browser_row(self, folder, live, **shell):
        with mock.patch.dict(os.environ, self.environment(**shell)):
            de_temp.browser_row(folder, live)

    def run_row(self, folder):
        """Publish a run folder's row, and return its retirement, in the same environment."""
        env = self.environment()
        with mock.patch.dict(os.environ, env):
            retire = de_temp.run_row(folder)

        def retired():
            with mock.patch.dict(os.environ, env):
                retire()

        return retired

    def row_files(self):
        return sorted(file.name for file in self.registry.iterdir())

    def test_a_row_is_named_by_the_resolved_folder(self):
        (self.outside / "session").mkdir()
        (self.base / "through").symlink_to(self.outside)
        folder = str(self.outside / "session")
        name = "browser-" + hashlib.sha256(os.fsencode(folder)).hexdigest()[:16]
        self.browser_row(self.base / "through" / "session", True)
        self.assertEqual(self.row_files(), [f"{name}.json"])
        self.assertEqual(json.loads((self.registry / f"{name}.json").read_text())["path"], folder)
        self.browser_row(folder, False)
        self.assertEqual(self.row_files(), [])

    def test_list_marks_a_browser_row_whose_folder_is_gone_and_the_sweep_keeps_it(self):
        (self.outside / "here").mkdir()
        (self.outside / "file").write_text("x")
        folders = {self.outside / "here": "browser", self.outside / "left": "gone",
                   self.outside / "file" / "under": "gone"}
        for folder in folders:
            self.browser_row(folder, True)
        before = manifest(self.root)
        now = time.time() + 30 * DAY
        listed = {row.path: row.code for row in de_temp.listing(self.settings(now))}
        self.assertEqual(listed, {str(folder): code for folder, code in folders.items()})
        self.assertEqual([row.code for row in de_temp.sweep(self.settings(now))], ["browser"] * 3)
        after = manifest(self.root)
        del after["lock"]
        self.assertEqual(after, before)

    @contextlib.contextmanager
    def renaming(self, linked):
        """With `linked`, the filesystem cannot rename without replacing, so a hard link is used."""
        refused = OSError(errno.ENOTSUP, "planted")
        with mock.patch.object(de_temp, "move", side_effect=refused) if linked else contextlib.nullcontext():
            yield

    def test_a_retirement_that_waits_for_the_folder_keeps_the_row_while_anything_is_there(self):
        plants = {"the folder": Path.mkdir, "a file": Path.touch,
                  "a fifo": os.mkfifo}
        for number, (case, plant) in enumerate(plants.items()):
            with self.subTest(case):
                folder = self.outside / f"run-{number}"
                folder.mkdir()
                retire = self.run_row(folder)
                rows = self.row_files()
                if case != "the folder":
                    folder.rmdir()
                    plant(folder)
                retire()
                self.assertEqual(self.row_files(), rows)
                # Without the condition, as for a session, the row goes while the folder stays.
                self.browser_row(folder, False)
                self.assertEqual(len(self.row_files()), len(rows) - 1)

    def test_a_retirement_that_waits_for_the_folder_removes_the_row_once_it_is_gone(self):
        for case in ("nothing at the path", "a file where its parent was"):
            with self.subTest(case):
                parent = self.outside / case
                folder = parent / "run"
                folder.mkdir(parents=True)
                retire = self.run_row(folder)
                self.assertEqual(len(self.row_files()), 1)
                folder.rmdir()
                if case != "nothing at the path":
                    parent.rmdir()
                    parent.touch()
                retire()
                self.assertEqual(self.row_files(), [])

    @unittest.skipIf(os.getuid() == 0, "root looks into any folder")
    def test_a_retirement_that_waits_for_the_folder_keeps_the_row_of_a_path_it_cannot_look_at(self):
        parent = self.outside / "closed"
        folder = parent / "run"
        folder.mkdir(parents=True)
        retire = self.run_row(folder)
        rows = self.row_files()
        folder.rmdir()
        parent.chmod(0)
        try:
            retire()
            self.assertEqual(self.row_files(), rows)
        finally:
            parent.chmod(0o700)
        retire()
        self.assertEqual(self.row_files(), [])

    def test_a_run_retires_no_row_but_the_one_under_its_fixed_name(self):
        """Whatever the folder's name leads to by then."""
        prior = self.outside / "prior"
        prior.mkdir()
        self.browser_row(prior, True)
        prior.rmdir()
        written, = self.row_files()
        untouched = (self.registry / written).read_bytes()
        folder = self.outside / "run"
        folder.mkdir()
        retire = self.run_row(folder)
        rows = self.row_files()
        folder.rmdir()
        folder.symlink_to(prior)
        retire()
        self.assertEqual(self.row_files(), rows)
        folder.unlink()
        # Nothing about the row is worked out again.
        refused = RuntimeError("planted")
        with mock.patch.object(de_temp, "folder_opened", side_effect=refused), \
                mock.patch.object(de_temp, "settings_from", side_effect=refused):
            retire()
        self.assertEqual(self.row_files(), [written])
        self.assertEqual((self.registry / written).read_bytes(), untouched)

    def test_a_run_whose_row_was_not_published_retires_what_is_at_its_name(self):
        folder = self.outside / "run"
        name = "browser-" + hashlib.sha256(os.fsencode(str(folder))).hexdigest()[:16] + ".json"
        de_temp.open_root(self.settings(0), create=True)
        (self.registry / name).write_text("not ours")
        self.run_row(folder)()
        self.assertEqual(self.row_files(), [])

    def test_a_run_whose_row_path_was_never_established_retires_nothing(self):
        folder = self.outside / "run"
        self.browser_row(folder, True)
        rows = self.row_files()
        with mock.patch.object(de_temp, "folder_opened", side_effect=RuntimeError("planted")):
            retire = self.run_row(folder)
        retire()
        self.assertEqual(self.row_files(), rows)

    def test_a_row_is_written_once(self):
        for linked in (False, True):
            with self.subTest(linked=linked), self.renaming(linked):
                folder = self.outside / f"session-{linked}"
                self.browser_row(folder, True, DE_SCRATCH_NOW="1000000")
                name = "browser-" + hashlib.sha256(os.fsencode(str(folder))).hexdigest()[:16] + ".json"
                written = (self.registry / name).read_bytes()
                self.browser_row(folder, True, DE_SCRATCH_NOW="2000000")
                self.assertEqual((self.registry / name).read_bytes(), written)
                self.assertEqual(self.row_files(), [name])
                self.browser_row(folder, False)
                self.assertEqual(self.row_files(), [])

    def test_what_is_already_at_a_row_name_is_not_replaced(self):
        folder = self.outside / "session"
        name = "browser-" + hashlib.sha256(os.fsencode(str(folder))).hexdigest()[:16] + ".json"
        de_temp.open_root(self.settings(0), create=True)
        (self.registry / name).write_text("not ours")
        before = manifest(self.registry)
        for linked in (False, True):
            with self.subTest(linked=linked), self.renaming(linked):
                self.browser_row(folder, True)
                self.assertEqual(manifest(self.registry), before)

    def test_no_exception_from_any_step_of_a_write_or_removal_comes_out(self):
        """Whatever its type: the browser command calls this and must go on."""
        class Unforeseen(Exception):
            pass

        steps = ((de_temp, "settings_from"), (de_temp.os.path, "realpath"), (de_temp.os.path, "dirname"),
                 (de_temp.os, "fsencode"), (de_temp.hashlib, "sha256"), (de_temp, "open_root"),
                 (de_temp, "stamp"), (de_temp.json, "dumps"), (de_temp.secrets, "token_hex"),
                 (de_temp.os, "open"), (de_temp.os, "fdopen"), (de_temp, "publish"), (de_temp.os, "unlink"),
                 (de_temp.os, "lstat"))
        if sys.platform == "darwin":
            steps += ((de_temp.fcntl, "fcntl"),)
        kinds = (OSError, ValueError, RecursionError, RuntimeError, KeyError, TypeError, AttributeError,
                 MemoryError, ZeroDivisionError, de_temp.Keep, Unforeseen)
        folder = self.outside / "session"
        # The spelling is read only from a folder that is there.
        present = self.outside / "present"
        present.mkdir()
        env = self.environment()
        for place, name in steps:
            spot = present if name == "fcntl" else folder
            for kind in kinds:
                for live in (True, False):
                    with self.subTest(step=name, kind=kind.__name__, live=live):
                        with mock.patch.dict(os.environ, env), \
                                mock.patch.object(place, name, side_effect=kind("planted")) as planted:
                            de_temp.browser_row(spot, live)
                        if live:
                            planted.assert_called()
                with self.subTest(step=name, kind=kind.__name__, run=True):
                    # A fault at the publication, then one at the retirement alone.
                    with mock.patch.dict(os.environ, env):
                        with mock.patch.object(place, name, side_effect=kind("planted")):
                            de_temp.run_row(spot)()
                        retire = de_temp.run_row(spot)
                        with mock.patch.object(place, name, side_effect=kind("planted")):
                            retire()
        # The faults were the planted ones: the same calls work without them.
        self.browser_row(folder, False)
        self.browser_row(folder, True)
        name = "browser-" + hashlib.sha256(os.fsencode(str(folder))).hexdigest()[:16] + ".json"
        self.assertIn(name, self.row_files())

    def test_one_folder_has_one_row_however_it_is_spelled(self):
        folder = self.outside / "Runtime" / "Caf\u00e9"
        folder.mkdir(parents=True)
        other = self.outside / "runtime" / unicodedata.normalize("NFD", "CAF\u00c9")
        if not other.exists():
            self.skipTest("the volume tells these spellings apart")
        name = "browser-" + hashlib.sha256(os.fsencode(str(folder))).hexdigest()[:16] + ".json"
        for first, second in ((other, folder), (folder, other)):
            with self.subTest(first=str(first.relative_to(self.outside))):
                self.browser_row(first, True)
                self.browser_row(second, True)
                self.assertEqual(self.row_files(), [name])
                self.assertEqual(json.loads((self.registry / name).read_text())["path"], str(folder))
                self.browser_row(second, False)
                self.assertEqual(self.row_files(), [])
        retire = self.run_row(other)
        self.assertEqual(self.row_files(), [name])
        folder.rmdir()
        retire()
        self.assertEqual(self.row_files(), [])

    def test_a_row_names_the_folder_the_system_opens(self):
        (self.base / "a" / "b").mkdir(parents=True)
        (self.base / "a" / "r" / "session").mkdir(parents=True)
        (self.base / "a" / "session").mkdir()
        (self.base / "link").symlink_to("a/b")
        (self.base / "twice").symlink_to("link")
        spellings = {"one level": f"{self.base}/link/../r/session",
                     "through two links": f"{self.base}/twice/../r/session",
                     "the link before the last part": f"{self.base}/link/../session",
                     "two levels": f"{self.base}/link/../../a/r/session"}
        for case, spelled in spellings.items():
            with self.subTest(case):
                folder = os.path.realpath(spelled)
                self.assertTrue(os.path.samefile(folder, spelled))
                name = "browser-" + hashlib.sha256(os.fsencode(folder)).hexdigest()[:16] + ".json"
                self.browser_row(spelled, True)
                self.assertEqual(self.row_files(), [name])
                self.assertEqual(json.loads((self.registry / name).read_text())["path"], folder)
                listed = {row.path: row.code for row in de_temp.listing(self.settings(time.time()))}
                self.assertEqual(listed, {folder: "browser"})
                self.browser_row(spelled, False)
                self.assertEqual(self.row_files(), [])

    def test_list_marks_what_is_not_a_folder_at_a_browser_rows_path_as_replaced(self):
        target = self.outside / "target"
        target.mkdir()
        (self.outside / "file").write_text("x")
        plants = {"a file": lambda path: path.write_text("x"),
                  "a link to a folder": lambda path: path.symlink_to(target),
                  "a link to a file": lambda path: path.symlink_to(self.outside / "file"),
                  "a link to nothing": lambda path: path.symlink_to(self.outside / "none"),
                  "a fifo": os.mkfifo}
        expected = {}
        for number, (case, plant) in enumerate(plants.items()):
            folder = self.outside / f"session-{number}"
            folder.mkdir()
            self.browser_row(folder, True)
            folder.rmdir()
            plant(folder)
            expected[str(folder)] = "replaced"
        # A row that names no folder is listed under its own file, which is not judged as one.
        self.add_record("bare", version=1, kind="browser")
        expected[str(self.registry / "bare.json")] = "browser"
        before = manifest(self.root)
        now = time.time() + 30 * DAY
        listed = {row.path: row.code for row in de_temp.listing(self.settings(now))}
        self.assertEqual({path: listed[path] for path in expected}, expected)
        self.assertEqual({row.code for row in de_temp.sweep(self.settings(now))}, {"browser"})
        after = manifest(self.root)
        del after["lock"]
        self.assertEqual(after, before)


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

    def test_new_records_the_paseo_agent_and_says_its_rule(self):
        home = str(self.base / "home")
        alone = self.de("new", "alone")
        agent = self.de("new", "agent", PASEO_AGENT_ID="a", PASEO_HOME=home)
        records = [json.loads(self.record(Path(ran.stdout.rstrip("\n"))).read_text())["temp"]
                   for ran in (alone, agent)]
        self.assertEqual([sorted(set(own) - {"dev", "ino"}) for own in records],
                         [[], ["PASEO_AGENT_ID", "PASEO_HOME"]])
        self.assertEqual((records[1]["PASEO_AGENT_ID"], records[1]["PASEO_HOME"]), ("a", home))
        self.assertTrue(alone.stderr.strip())
        self.assertTrue(agent.stderr.strip())
        self.assertNotEqual(alone.stderr, agent.stderr)

    def test_a_task_name_cannot_leave_the_work_folder(self):
        for name in ("../up", "a/b", ".hidden", ""):
            self.assertNotEqual(self.de("new", name).returncode, 0)
        self.assertFalse(self.root.exists())

    def test_list_names_recorded_folders_and_unrecorded_clones_and_installs(self):
        kept = self.make("kept")
        held = self.make("held")
        self.edit(held, hold=True)
        open_agent = self.make("open", PASEO_AGENT_ID="open", PASEO_HOME=str(self.base / "home"))
        unasked = self.make("unasked", PASEO_AGENT_ID="other", PASEO_HOME=str(self.base / "closed"))
        self.stand_in(f"if {str(self.base / 'closed')!r} in sys.argv:\n    sys.exit(1)\n"
                      "print(json.dumps([{'id': 'open', 'archivedAt': None}]))")
        git("init", "-q", str(self.scan / "clone" / "repository"))
        (self.scan / "installed" / "web" / "node_modules").mkdir(parents=True)
        (self.scan / "plain").mkdir()
        (self.work / "stray" / "node_modules").mkdir(parents=True)
        later = time.time() + 48 * HOUR
        before = manifest(self.base)
        ran = self.de("list", now=later)
        self.assertEqual(ran.returncode, 0, ran.stderr)
        rows = de_temp.listing(self.settings(later))
        self.assertEqual(len(ran.stdout.splitlines()), len(rows))
        self.assertEqual(self.rows(rows), {kept.name: "due", held.name: "hold", "clone": "unrecorded",
                                           open_agent.name: "agent-open",
                                           unasked.name: "paseo-unavailable",
                                           "installed": "unrecorded", "stray": "unrecorded"})
        after = manifest(self.base)
        del after[self.calls.name]
        self.assertEqual(after, before)

    def one_record_and_a_healthy_one(self, path):
        """`list` through the command, with one record moved to `path` beside a sound one."""
        bad, sound = self.make("bad"), self.make("sound")
        self.edit(bad, path=path)
        ran = self.de("list")
        # Cleared before any assertion, so one failing case does not spill into the next.
        for folder in (bad, sound):
            shutil.rmtree(folder)
            self.record(folder).unlink()
        self.assertEqual(ran.returncode, 0, ran.stderr)
        rows = [line.split("\t") for line in ran.stdout.splitlines()]
        self.assertEqual([row[0] for row in rows if row[1] == str(sound)], ["changed"])
        self.assertEqual(sorted(row[0] for row in rows), ["changed", "outside-root"])

    def test_list_keeps_going_past_a_record_whose_aside_name_cannot_be_looked_at(self):
        (self.outside / "file").write_text("x")
        (self.outside / "loop").symlink_to(self.outside / "loop")
        sealed = self.outside / "sealed"
        sealed.mkdir()
        paths = {"a parent that is a file": str(self.outside / "file" / "folder"),
                 "a link that loops": str(self.outside / "loop" / "folder"),
                 "a name too long": str(self.outside / ("x" * 300) / "folder"),
                 "a NUL character": str(self.outside / "a\0b"),
                 "a lone surrogate": str(self.outside / "a\ud800b"),
                 "a byte that is not text": str(self.outside / "a\udcffb")}
        if os.getuid() != 0:
            paths["a parent that is closed"] = str(sealed / "folder")
            sealed.chmod(0)
        for name, path in paths.items():
            with self.subTest(name):
                self.one_record_and_a_healthy_one(path)

    def test_list_looks_at_any_depth_and_follows_no_link(self):
        git("init", "-q", str(self.scan / "deep" / "projects" / "app" / "web" / "repository"))
        (self.scan / "packages" / "a" / "b" / "c" / "d" / "e" / "node_modules").mkdir(parents=True)
        git("init", "-q", str(self.scan / "stops" / "repository"))
        (self.scan / "stops" / "repository" / "web" / "node_modules").mkdir(parents=True)
        git("init", "-q", str(self.outside / "elsewhere"))
        (self.scan / "linked").mkdir()
        (self.scan / "linked" / "to").symlink_to(self.outside)
        visited = []
        scandir = os.scandir

        def noted(path):
            visited.append(str(path))
            return scandir(path)

        with mock.patch.object(os, "scandir", noted):
            rows = de_temp.listing(self.settings(time.time()))
        self.assertEqual(sorted(row.path for row in rows),
                         [str(self.scan / name) for name in ("deep", "packages", "stops")])
        self.assertIn(str(self.scan / "deep" / "projects" / "app" / "web"), visited)
        for beyond in (self.scan / "stops" / "repository" / "web", self.scan / "linked" / "to", self.outside):
            self.assertEqual([path for path in visited if path == str(beyond)
                              or path.startswith(str(beyond) + os.sep)], [])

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

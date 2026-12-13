#!/usr/bin/env python3
"""Install or update the watcher from this package into an isolated prefix."""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import tempfile


PAYLOAD = ("watcher", "seat_directory.py", "metrics.py", "model-prices.json")
# An installation told no instance directory keeps no copy of the watcher: it runs the installed plugin's, found by launch.py.
FIXED_PAYLOAD = ("launch.py",)
SOURCE = Path(__file__).resolve().parent
MARKER = ".watcher-install"
# Where an install told no instance directory keeps its settings and its state: the same two folders for whoever installs.
FIXED_INSTANCE = Path(".config/delegated-engineering/watcher")
FIXED_STATE = Path(".local/state/delegated-engineering/watcher")


def atomic_file(path, data, mode):
    fd, name = tempfile.mkstemp(dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.chmod(name, mode)
        os.replace(name, path)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def digest(files):
    sha = hashlib.sha256()
    for name, data in files.items():
        sha.update(name.encode() + b"\0" + hashlib.sha256(data).digest())
    return sha.hexdigest()


def install(prefix, instance=None):
    """Two kinds of installation and no third. Told an instance directory: its state is `<instance>/state`. Told none:
    settings and state are the two fixed folders under the home folder, and nothing about them is the caller's to choose."""
    prefix = prefix.resolve()
    state = None
    if instance is None:
        instance, state = (Path.home() / FIXED_INSTANCE).resolve(), (Path.home() / FIXED_STATE).resolve()
        # nothing is made, and no launcher switched, for an installation that would find no watcher to run
        import launch  # beside this file; an installation told an instance directory does not need it
        try:
            launch.installed()
        except launch.Unusable as error:
            raise ValueError(str(error)) from error
    else:
        instance = instance.resolve()
    for name, folder in (("instance", instance),) + ((("state", state),) if state else ()):
        if prefix == folder or prefix in folder.parents or folder in prefix.parents:
            raise ValueError(f"program and {name} directories must be separate")
    if prefix == SOURCE or prefix in SOURCE.parents or SOURCE in prefix.parents:
        raise ValueError("choose a program directory outside the source checkout")
    if state is None:
        instance.mkdir(mode=0o700, parents=True, exist_ok=True)
        if instance.stat().st_mode & 0o077:
            raise ValueError("the instance directory must be private (mode 0700)")
    prefix.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (prefix / ".install.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        release = install_locked(prefix, instance, state)
    name_progress_workspace(instance)
    return release


def install_locked(prefix, instance, state):
    marker = prefix / MARKER
    made = marker.exists()
    record = str(instance) + "\n" + (str(state) + "\n" if state else "")
    names = FIXED_PAYLOAD if state else PAYLOAD
    if not made and any(path.name != ".install.lock" for path in prefix.iterdir()):
        raise ValueError("the program directory is not empty and is not a watcher installation")
    if made and marker.read_text() != record:
        raise ValueError("this installation is bound to another instance directory" if state is None else
                         "this installation was not made with this home's two fixed folders; name its --instance-dir")
    for name, folder in ((("instance", instance), ("state", state)) if state else ()):
        # the fixed folders are made on a first install only: an update makes no folder in place of one that is gone
        if not made:
            folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        if not folder.is_dir():
            raise ValueError(f"the {name} directory this installation was made with is missing; an install makes no other")
        if folder.stat().st_mode & 0o077:
            raise ValueError(f"the {name} directory must be private (mode 0700)")
        if not os.access(folder, os.R_OK | os.W_OK | os.X_OK):
            raise ValueError(f"the {name} directory must be readable, writable and searchable by its owner (mode 0700)")
    if not made:
        atomic_file(marker, record.encode(), 0o600)
    payload = {name: (SOURCE / name).read_bytes() for name in names}
    release = digest(payload)
    versions = prefix / "versions"
    versions.mkdir(mode=0o700, exist_ok=True)
    installed = versions / release
    with tempfile.TemporaryDirectory(dir=versions) as scratch:
        staged = Path(scratch) / "payload"
        staged.mkdir()
        for name, data in payload.items():
            (staged / name).write_bytes(data)
        try:
            staged.rename(installed)
        except OSError:
            if not installed.is_dir():
                raise
        actual = {name: (installed / name).read_bytes() for name in names}
        if digest(actual) != release:
            raise ValueError("installed program bytes do not match the package")
        current = Path(scratch) / "current"
        current.symlink_to(Path("versions") / release, target_is_directory=True)
        current.replace(prefix / "current")
    launcher = "#!/bin/sh\n" + (
        "export WATCHER_CONFIG_DIR=%s\n"
        "export WATCHER_COMMAND=%s\n"
        "%s"
        "exec python3 -B %s \"$@\"\n"
    ) % (shlex.quote(str(instance)), shlex.quote(str(prefix / "watcher")),
         "export WATCHER_INSTALL_STATE=%s\n" % shlex.quote(str(state)) if state else "",
         shlex.quote(str(prefix / "current" / names[0])))
    atomic_file(prefix / "watcher", launcher.encode(), 0o700)
    return release


def name_progress_workspace(instance):
    """Installed from inside a Paseo workspace, give each project in `projects.json` that names no `progress_workspace`
    this one: the watcher writes to the Captain's Progress run only under a workspace a project names. A file that is
    absent or unreadable, and a project that already names one, are left as they are."""
    workspace = os.environ.get("PASEO_WORKSPACE_ID", "")
    path = instance / "projects.json"
    if not re.fullmatch(r"wks_[a-f0-9]{16}", workspace) or not path.is_file():
        return
    try:
        projects = json.loads(path.read_text())
    except (OSError, ValueError):
        return
    if not isinstance(projects, list):
        return
    missing = [p for p in projects if isinstance(p, dict) and not p.get("progress_workspace")]
    if not missing:
        return
    for project in missing:
        project["progress_workspace"] = workspace
    atomic_file(path, (json.dumps(projects, indent=2) + "\n").encode(), path.stat().st_mode & 0o777)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--program-dir", required=True, type=Path)
    parser.add_argument("--instance-dir", type=Path,
                        help=f"settings, with state in <instance-dir>/state; without it, ~/{FIXED_INSTANCE} and ~/{FIXED_STATE}")
    args = parser.parse_args()
    try:
        release = install(args.program_dir, args.instance_dir)
    except (OSError, ValueError) as error:
        parser.exit(1, f"watcher install: {error}\n")
    print(f"{args.program_dir.resolve() / 'watcher'} {release}")


if __name__ == "__main__":
    main()

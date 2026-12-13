#!/usr/bin/env python3
"""Run the watcher inside the Claude plugin that is installed now.

An installation told no instance directory runs this file and keeps no copy of the watcher program, so updating the
plugin updates the watcher. One thing is read, Claude's list of installed plugins, and it has three outcomes: the
plugin is not installed, its watcher is found, or what is listed cannot be used. Nothing is run in the first and the
last. Codex keeps no record of its installs that can be read without running Codex, so a copy in Codex is not run.
"""
import json
import os
from pathlib import Path
import sys

PLUGINS = ("delegated-engineering@de-next", "delegated-engineering@de-edge")


class Unusable(Exception):
    """No watcher can be run: the plugin is not installed, or what is listed cannot be used."""


SCOPES = ("user", "project", "local")  # the scopes Claude's list is known to hold; an entry with any other is not understood


def claude_copy(home):
    listed = home / ".claude" / "plugins" / "installed_plugins.json"
    if not listed.exists() and not listed.is_symlink():
        return None
    try:
        plugins = json.loads(listed.read_text(encoding="utf-8"))["plugins"]
        if not isinstance(plugins, dict):
            raise TypeError("plugins is no object")
        mine = []
        for plugin in PLUGINS:
            installs = plugins.get(plugin, [])
            if not isinstance(installs, list) or not all(isinstance(entry, dict) and entry.get("scope") in SCOPES for entry in installs):
                raise TypeError(f"the entries for {plugin} are not a list of installs with a known scope")
            mine.extend((plugin, entry) for entry in installs if entry["scope"] == "user")
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise Unusable(f"Claude's list of installed plugins cannot be read ({listed}): {error}") from error
    if not mine:
        return None
    if len(mine) > 1:
        raise Unusable(f"Claude lists {len(mine)} user installs across {' and '.join(PLUGINS)}; one is needed")
    plugin, entry = mine[0]
    where = entry.get("installPath")
    if not isinstance(where, str) or not os.path.isabs(where):
        raise Unusable(f"Claude lists {plugin} at {where!r}, which is no absolute path")
    program = Path(where) / "watcher" / "watcher"
    if not program.is_file():
        raise Unusable(f"Claude lists {plugin} but there is no watcher at {program}")
    return program


def installed(home=None):
    """The watcher program of the installed plugin. The home folder alone is read: a session's own configuration
    variables are not, so the schedule and every agent find the same copy."""
    home = Path.home() if home is None else Path(home)
    program = claude_copy(home)
    if program is None:
        raise Unusable(f"Claude lists no user install of {' or '.join(PLUGINS)}, and the watcher runs from that plugin")
    return program


def main():
    state = os.environ.get("WATCHER_INSTALL_STATE")
    if not state:
        sys.exit("watcher: this file is run by the installed launcher, which names the state folder")
    try:
        program = installed()
    except Unusable as error:
        sys.exit(f"watcher: {error}")
    env = dict(os.environ)
    # A copy older than the fixed folders does not know WATCHER_INSTALL_STATE and would keep its state beside its
    # settings, a fresh heartbeat over no watches. The program read WATCHER_STATE before it knew the other.
    env.setdefault("WATCHER_STATE", state)
    os.execve(sys.executable, [sys.executable, "-B", str(program)] + sys.argv[1:], env)


if __name__ == "__main__":
    main()

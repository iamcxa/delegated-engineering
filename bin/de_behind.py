"""`de check behind <project>`: rewrite stale workflow pages and say when the plugin is behind its latest release."""
import io
import json
import os
import re
import subprocess
import time
from contextlib import redirect_stdout
from pathlib import Path

from de_pages import BACKUP, SETTINGS, WORKFLOWS, pages_write, read_settings

REPOSITORY = "https://github.com/iamcxa/delegated-engineering.git"
INSTALL = "curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh"
GIT_LIMIT = 3
DAY = 24 * 60 * 60


def version_key(text):
    found = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", text)
    return tuple(int(part) for part in found.groups()) if found else None


def cache_path():
    state = os.environ.get("XDG_STATE_HOME") or Path.home() / ".local" / "state"
    return Path(state) / "delegated-engineering" / "latest-release"


def latest_tag():
    cache = cache_path()
    try:
        stamp, _, tag = cache.read_text(encoding="utf-8").partition("\n")
        if 0 <= time.time() - float(stamp) < DAY:
            return tag.strip() or None
    except (OSError, ValueError):
        pass
    tag = None
    try:
        ran = subprocess.run(["git", "ls-remote", "--tags", REPOSITORY], capture_output=True, text=True,
                             timeout=GIT_LIMIT, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
        if ran.returncode == 0:
            tags = [ref.rsplit("/", 1)[-1] for line in ran.stdout.splitlines() for ref in line.split()[1:]
                    if "^{}" not in ref]
            tag = max((t for t in tags if version_key(t)), key=version_key, default=None)
    except (OSError, subprocess.SubprocessError):
        pass
    try:
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(f"{time.time()}\n{tag or ''}\n", encoding="utf-8")
    except OSError:
        pass
    return tag


def rewrite_pages(plugin_root, project, running):
    if not all((project / "docs" / w / "README.md").is_file() for w in WORKFLOWS):
        return
    settings = project / SETTINGS
    recorded = None
    if settings.is_file():
        try:
            recorded = read_settings(settings)["version"]
        except (OSError, ValueError) as error:
            print(f"workflow pages not rewritten: {error}")
            return
        if recorded == running:
            return
        if version_key(recorded) and version_key(running) and version_key(recorded) > version_key(running):
            print(f"the workflow pages were written by {recorded}, newer than this plugin {running}; update the plugin")
            return
    backups = project / BACKUP
    before = {p for p in backups.iterdir() if p.is_dir()} if backups.is_dir() else set()
    try:
        with redirect_stdout(io.StringIO()):
            pages_write(plugin_root, [str(project)])
    except (OSError, ValueError, KeyError, TypeError) as error:
        print(f"workflow pages not rewritten: {error}")
        return
    made = sorted({p for p in backups.iterdir() if p.is_dir()} - before) if backups.is_dir() else []
    saved = f"; old pages in {made[-1].relative_to(project)}" if made else ""
    print(f'workflow pages rewritten from {recorded or "copied pages"} to {running}{saved}; commit them on their own, before other work')


def check_behind(plugin_root, args):
    if len(args) != 1 or args[0].startswith("-"):
        raise ValueError("usage: de check behind <project>")
    project = Path(args[0]).resolve()
    running = json.loads((plugin_root / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))["version"]
    try:
        rewrite_pages(plugin_root, project, running)
    except OSError as error:
        print(f"workflow pages not rewritten: {error}")
    tag = latest_tag()
    if tag and version_key(running) and version_key(tag) > version_key(running):
        print(f"Tell the Captain once: delegated-engineering {running} is behind {tag}; to update run "
              f"{INSTALL} | DE_PROJECT={project} bash, then start a new session")
    return 0

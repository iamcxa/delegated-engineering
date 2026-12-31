"""`de check behind <project>`: rewrite stale workflow pages and say when the plugin is behind its latest release."""
import io
import json
import os
import subprocess
import time
from contextlib import redirect_stdout
from pathlib import Path
from typing import Optional, cast

from de_pages import BACKUP, SETTINGS, WORKFLOWS, pages_write, read_settings
from de_versions import VersionKey, stable_tag_key, version_key

REPOSITORY = "https://github.com/iamcxa/delegated-engineering.git"
INSTALL = "curl -fsSL https://raw.githubusercontent.com/iamcxa/delegated-engineering/main/install.sh"
GIT_LIMIT = 3
DAY = 24 * 60 * 60


def cache_path() -> Path:
    state = os.environ.get("XDG_STATE_HOME") or Path.home() / ".local" / "state"
    return Path(state) / "delegated-engineering" / "latest-release"


def latest_tag() -> Optional[str]:
    cache = cache_path()
    try:
        stamp, _, cached_tag = cache.read_text(encoding="utf-8").partition("\n")
        if 0 <= time.time() - float(stamp) < DAY:
            return cached_tag.strip() or None
    except (OSError, ValueError):
        pass
    tag: Optional[str] = None
    try:
        ran = subprocess.run(["git", "ls-remote", "--tags", REPOSITORY], capture_output=True, text=True,
                             timeout=GIT_LIMIT, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"})
        if ran.returncode == 0:
            tags = [ref.rsplit("/", 1)[-1] for line in ran.stdout.splitlines() for ref in line.split()[1:]
                    if "^{}" not in ref]
            tag = max((t for t in tags if stable_tag_key(t)), key=lambda t: cast(VersionKey, stable_tag_key(t)), default=None)
    except (OSError, subprocess.SubprocessError):
        pass
    try:
        cache.parent.mkdir(parents=True, exist_ok=True)
        cache.write_text(f"{time.time()}\n{tag or ''}\n", encoding="utf-8")
    except OSError:
        pass
    return tag


def rewrite_pages(plugin_root: Path, project: Path, running: str) -> None:
    if not all((project / "docs" / w / "README.md").is_file() for w in WORKFLOWS):
        return
    settings = project / SETTINGS
    recorded: Optional[str] = None
    if settings.is_file():
        try:
            recorded = read_settings(settings)["version"]
        except (OSError, ValueError) as error:
            print(f"workflow pages not rewritten: {error}")
            return
        if recorded == running:
            return
        if recorded is not None and (old := version_key(recorded)) and (new := version_key(running)) and old > new:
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


def check_behind(plugin_root: Path, args: list[str]) -> int:
    if len(args) != 1 or args[0].startswith("-"):
        raise ValueError("usage: de check behind <project>")
    project = Path(args[0]).resolve()
    running: str = json.loads((plugin_root / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))["version"]
    try:
        rewrite_pages(plugin_root, project, running)
    except OSError as error:
        print(f"workflow pages not rewritten: {error}")
    tag = latest_tag()
    if tag and (new := version_key(running)) and (cached := version_key(tag)) and cached > new:
        channel = "DE_CHANNEL=edge " if not new[3] else ""
        print(f"Tell the Captain once: delegated-engineering {running} is behind {tag}; to update run "
              f"{INSTALL} | {channel}DE_PROJECT={project} bash, then start a new session")
    return 0

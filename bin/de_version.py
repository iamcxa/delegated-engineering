import json
import os
import subprocess
from pathlib import Path
from typing import Literal, Optional, TypedDict

PluginManifest = TypedDict("PluginManifest", {"name": str, "version": str})
CodexEntry = TypedDict("CodexEntry", {"pluginId": str, "version": str, "enabled": bool})
CodexRegistry = TypedDict("CodexRegistry", {"installed": list[CodexEntry]})
InstallVersion = TypedDict("InstallVersion", {"version": str})
ClaudeFields = TypedDict("ClaudeFields", {"projectPath": Optional[str], "scope": Optional[str]}, total=False)
class ClaudeEntry(InstallVersion, ClaudeFields):
    pass

ClaudeRegistry = TypedDict("ClaudeRegistry", {"plugins": dict[str, list[ClaudeEntry]]}, total=False)
SCOPE: Literal["scope"] = "scope"


def codex_installed_version(plugin_root: Path, name: str) -> tuple[bool, Optional[str]]:
    codex_home = Path(os.environ.get("CODEX_HOME", Path.home() / ".codex")).resolve()
    cache = codex_home / "plugins" / "cache"
    try:
        relative = plugin_root.resolve().relative_to(cache)
    except ValueError:
        return False, None
    if len(relative.parts) != 3 or relative.parts[1] != name:
        return False, None
    marketplace = relative.parts[0]
    try:
        result = subprocess.run(["codex", "plugin", "list", "--marketplace", marketplace, "--json"],
                                capture_output=True, text=True, timeout=10)
    except subprocess.TimeoutExpired as error:
        raise ValueError("Codex plugin list timed out after 10 seconds") from error
    except FileNotFoundError as error:
        raise ValueError("codex executable not found in PATH") from error
    if result.returncode:
        raise ValueError("cannot read Codex plugin list: " + result.stderr.strip())
    try:
        registry: CodexRegistry = json.loads(result.stdout)
    except json.JSONDecodeError as error:
        raise ValueError("Codex plugin list returned invalid JSON") from error
    plugin_id = f"{name}@{marketplace}"
    return True, next((entry["version"] for entry in registry["installed"]
                       if entry["pluginId"] == plugin_id and entry["enabled"]), None)


def installed_version(plugin_root: Path, name: str, project: Path) -> Optional[str]:
    is_codex, version = codex_installed_version(plugin_root, name)
    if is_codex:
        return version
    marketplace = plugin_root.parent.parent
    cache = marketplace.parent
    plugins = cache.parent
    if cache.name != "cache" or plugins.name != "plugins":
        return None
    try:
        record = (plugins / "installed_plugins.json").read_text(encoding="utf-8")
    except OSError:
        return None
    registry: ClaudeRegistry = json.loads(record)
    entries = registry.get("plugins", {}).get(f"{name}@{marketplace.name}", [])
    for entry in entries:
        path = entry.get("projectPath")
        if path and Path(path).resolve() == project:
            return entry["version"]
    return next((entry["version"] for entry in entries if entry.get(SCOPE) == "user"), None)


def check_version(plugin_root: Path, _args: list[str]) -> int:
    manifest: PluginManifest = json.loads((plugin_root / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
    running = manifest["version"]
    project = Path(os.environ.get("CLAUDE_PROJECT_DIR") or Path.cwd()).resolve()
    installed = installed_version(plugin_root, manifest["name"], project)
    if installed is None:
        print(f"running {running}, no install record")
        return 0
    if running != installed:
        print(f"running {running}, installed {installed}, reload the session")
        return 1
    print(f"running {running}, installed {installed}")
    return 0

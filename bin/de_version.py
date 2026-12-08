import json
import os
from pathlib import Path


def installed_version(plugin_root, name, project):
    marketplace = plugin_root.parent.parent
    cache = marketplace.parent
    plugins = cache.parent
    if cache.name != "cache" or plugins.name != "plugins":
        return None
    try:
        registry = json.loads((plugins / "installed_plugins.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    entries = registry.get("plugins", {}).get(f"{name}@{marketplace.name}", [])
    for entry in entries:
        path = entry.get("projectPath")
        if path and Path(path).resolve() == project:
            return entry["version"]
    return next((entry["version"] for entry in entries if entry.get("scope") == "user"), None)


def check_version(plugin_root):
    manifest = json.loads((plugin_root / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
    running = manifest["version"]
    project = Path(os.environ.get("CLAUDE_PROJECT_DIR") or Path.cwd()).resolve()
    installed = installed_version(plugin_root, manifest["name"], project)
    if installed is None:
        print(f"running {running}, no install record")
        return 0
    if running != installed:
        print(f"running {running}, installed {installed}, reload the session")
        return 2
    print(f"running {running}, installed {installed}")
    return 0

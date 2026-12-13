import subprocess

from de_map_deps import asks_help, map_packages_missing


def map_sync(plugin_root, args):
    if not asks_help(args) and map_packages_missing(plugin_root):
        return 2
    return subprocess.run(
        ["node", plugin_root / "scripts" / "de_map.mjs", "sync", *args]
    ).returncode

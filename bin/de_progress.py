import subprocess

from de_map_deps import map_packages_missing


def progress(plugin_root, args):
    if map_packages_missing(plugin_root):
        return 2
    return subprocess.run(
        ["node", plugin_root / "scripts" / "de_map.mjs", "progress", *args]
    ).returncode

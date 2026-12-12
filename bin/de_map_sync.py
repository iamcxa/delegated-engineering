import subprocess


def map_sync(plugin_root, args):
    return subprocess.run(
        ["node", plugin_root / "scripts" / "de_map.mjs", "sync", *args]
    ).returncode

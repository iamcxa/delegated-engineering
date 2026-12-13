import subprocess


def progress(plugin_root, args):
    return subprocess.run(
        ["node", plugin_root / "scripts" / "de_map.mjs", "progress", *args]
    ).returncode

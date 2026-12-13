import subprocess


def check_map(plugin_root, args):
    return subprocess.run(
        ["node", plugin_root / "scripts" / "de_map.mjs", "check", *args]
    ).returncode

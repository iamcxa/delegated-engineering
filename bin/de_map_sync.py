import json
import subprocess

from de_map_deps import asks_help, map_packages_missing


def map_sync(plugin_root, args, waiting=None):
    if not asks_help(args) and map_packages_missing(plugin_root):
        return 2
    command = ["node", plugin_root / "scripts" / "de_map.mjs", "sync", *args]
    if waiting is None:
        return subprocess.run(command).returncode
    # In a close, hold the machine-readable waiting slices until the guard succeeds.
    result = subprocess.run([*command, "--close-summary"], stdout=subprocess.PIPE, text=True)
    if result.returncode == 0:
        waiting.extend(json.loads(result.stdout))
    return result.returncode

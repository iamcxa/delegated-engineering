import subprocess
import sys


def asks_help(args):
    return bool(args) and args[0] in ("--help", "-h")


MISSING = "de: the map packages are not installed; run `de setup blueprint`."


def map_packages_missing(plugin_root):
    try:
        probe = subprocess.run(["node", plugin_root / "scripts" / "map_deps.mjs"], capture_output=True)
    except FileNotFoundError:
        probe = None  # no Node on PATH: the packages cannot be resolved
    if probe is not None and probe.returncode == 0:
        return False
    print(MISSING, file=sys.stderr)
    return True

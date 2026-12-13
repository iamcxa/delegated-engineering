import sys
import subprocess

NPM_ARGUMENTS = ["ci", "--omit=dev", "--no-audit", "--no-fund"]


def setup_map(plugin_root, args):
    if args:
        print("de setup map takes no arguments", file=sys.stderr)
        return 2
    return subprocess.run(["npm", *NPM_ARGUMENTS], cwd=plugin_root / "product-map").returncode

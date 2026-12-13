import sys
import subprocess

NPM_ARGUMENTS = ["ci", "--omit=dev", "--no-audit", "--no-fund"]


def setup_blueprint(plugin_root, args):
    if args in (["--help"], ["-h"]):
        print("Usage: de setup blueprint   (no arguments; runs npm ci in product-map/)")
        return 0
    if args:
        print("de setup blueprint takes no arguments", file=sys.stderr)
        return 2
    return subprocess.run(["npm", *NPM_ARGUMENTS], cwd=plugin_root / "product-map").returncode

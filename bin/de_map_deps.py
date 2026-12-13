import sys
from pathlib import Path

PACKAGES = ("yaml", "@tldraw/tlschema")
MISSING = "de: the map packages are not installed; run `de setup map`."


def installed(plugin_root, package):
    folder = (Path(plugin_root) / "product-map").resolve()
    return any((base / "node_modules" / package / "package.json").is_file() for base in (folder, *folder.parents))


def map_packages_missing(plugin_root):
    if all(installed(plugin_root, package) for package in PACKAGES):
        return False
    print(MISSING, file=sys.stderr)
    return True

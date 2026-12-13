import os
import subprocess
import sys
from pathlib import Path

PACKAGES = ("yaml", "@tldraw/tlschema")
MISSING = "de: the map packages are not installed; run `de setup map`."
# Resolves each package the way scripts/de_map.mjs does (createRequire from product-map/package.json),
# and requires the resolved entry file to exist. argv[1] is the package.json, argv[2:] the packages.
PROBE = (
    "const { createRequire } = require('node:module');"
    "const { existsSync } = require('node:fs');"
    "const req = createRequire(process.argv[1]);"
    "for (const pkg of process.argv.slice(2)) {"
    "  let file;"
    "  try { file = req.resolve(pkg); } catch { process.exit(1); }"
    "  if (!existsSync(file)) process.exit(1);"
    "}"
)


def map_packages_missing(plugin_root):
    # Node takes the real path of the main script as the base for createRequire, so the manifest is
    # built from there: a symlinked scripts/ moves the base out of the plugin root.
    manifest = Path(os.path.realpath(Path(plugin_root) / "scripts" / "de_map.mjs")).parent / ".." / "product-map" / "package.json"
    try:
        probe = subprocess.run(["node", "-e", PROBE, str(manifest), *PACKAGES], capture_output=True)
    except FileNotFoundError:
        probe = None  # no Node on PATH: the packages cannot be resolved
    if probe is not None and probe.returncode == 0:
        return False
    print(MISSING, file=sys.stderr)
    return True

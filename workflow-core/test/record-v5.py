"""Run commands against an unpacked v5 tree in a caller-owned scratch project."""
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile

plugin = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(plugin / "bin"))
main = runpy.run_path(str(plugin / "bin/de"))["main"]
with tempfile.TemporaryDirectory() as project:
    os.chdir(project)
    for line in sys.stdin:
        action = json.loads(line)
        page = Path(action["path"])
        if "initial" in action:
            page.parent.mkdir(parents=True, exist_ok=True)
            if action["initial"] is None:
                page.unlink(missing_ok=True)
            else:
                page.write_bytes(action["initial"].encode())
        with contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
            code = main(action["args"], plugin)
        print(json.dumps([code, page.read_bytes().decode() if page.exists() else None]), flush=True)

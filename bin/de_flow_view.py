import html
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Optional

from de_flow import NAME, PageError, Refuse, SHOW_SCHEMA, cannot_read, read_workflows, root_folder, with_tells

USAGE = "usage: de flow view <workflow> [root] [--out <file>] [--no-open]"


def page(plugin_root: Path, shown: object, workflow: str) -> str:
    folder = Path(plugin_root, "workflow-core", "dist")
    try:
        script = (folder / "viewer.js").read_text(encoding="utf-8")
    except FileNotFoundError:
        raise Refuse("workflow-core/dist/viewer.js is missing; build it with DE_VIEW_DEPS=<folder> node workflow-core/build.mjs")
    name = html.escape(workflow, quote=True)
    data = json.dumps(shown, ensure_ascii=False, allow_nan=False).replace("<", "\\u003c")
    return (f'<!doctype html>\n<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n'
            f"<title>{name} · de flow view</title>\n<style>html,body{{height:100%;margin:0}}#root{{display:flex;height:100dvh}}</style></head>\n"
            f'<body><div id="root"></div>\n<script type="application/json" id="flow-data" data-workflow="{name}">{data}</script>\n'
            f"<script>\n{script.replace('</script', '<' + chr(92) + '/script')}\n</script></body></html>\n")


def flow_view(plugin_root: Path, args: list[str]) -> int:
    if args in (["--help"], ["-h"]):
        print(USAGE)
        print("From a project containing docs/<workflow>/README.md, run de flow view dev.")
        print("The command opens a local HTML page in your browser. Select a step to inspect its return destination.")
        print("Use --no-open --out dev.html to save a page for another browser.")
        return 0
    out: Optional[str] = None
    opening, rest, i = True, [], 0
    while i < len(args):
        if args[i] == "--no-open":
            opening = False
        elif args[i] == "--out" and i + 1 < len(args):
            out, i = args[i + 1], i + 1
        elif args[i].startswith("-"):
            print(USAGE, file=sys.stderr)
            return 2
        else:
            rest.append(args[i])
        i += 1
    if not 1 <= len(rest) <= 2 or not NAME.fullmatch(rest[0]):
        print(USAGE, file=sys.stderr)
        return 2
    try:
        root = root_folder(rest[1] if len(rest) > 1 else ".")
        flows = read_workflows(root, None)
        if rest[0] not in [flow["name"] for flow in flows]:
            raise Refuse(f"no workflow {rest[0]} under docs/")
        html = page(plugin_root, {"schema": SHOW_SCHEMA, "pages": {flow["path"]: (root / flow["path"]).read_bytes().decode("utf-8") for flow in flows}, "workflows": [with_tells(flow, False) for flow in flows]}, rest[0])
    except (Refuse, PageError) as error:
        print(error, file=sys.stderr)
        return 2
    except (OSError, UnicodeError) as error:
        print(cannot_read(error), file=sys.stderr)
        return 2
    target = Path(out) if out else Path(tempfile.mkdtemp(prefix="de-flow-view-")) / f"{rest[0]}.html"
    target.write_text(html, encoding="utf-8")
    print(target.resolve())
    if opening:
        opener = "open" if sys.platform == "darwin" else "xdg-open"
        try:
            subprocess.run([opener, str(target.resolve())], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except (OSError, subprocess.CalledProcessError):
            print(f"could not open it; open {target.resolve()} in a browser", file=sys.stderr)
            return 2
    return 0

import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from de_flow import NAME, PageError, Refuse, SHOW_SCHEMA, cannot_read, read_workflows, root_folder, with_tells

USAGE = "usage: de flow view <workflow> [root] [--out <file>] [--no-open]"
MODULES = ("labels", "operations", "choices", "draft", "schema", "render")
IMPORT = re.compile(r"^import .*?;\n", re.M | re.S)
EXPORT = re.compile(r"^export (?=const |function |async function )", re.M)
START = """
const data = JSON.parse(document.getElementById('flow-data').textContent);
const query = new URLSearchParams(location.search);
document.documentElement.dataset.theme = query.get('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
window.workflowView = mount(document.getElementById('root'), data, { workflow: data.workflows[0].name });
"""


def page(plugin_root, shown):
    source = Path(plugin_root, "workflow-view", "src")
    code = "".join(EXPORT.sub("", IMPORT.sub("", (source / f"{name}.js").read_text(encoding="utf-8"))) for name in MODULES)
    data = json.dumps(shown, ensure_ascii=False, allow_nan=False).replace("<", "\\u003c")
    name = shown["workflows"][0]["name"]
    return (f'<!doctype html>\n<html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">\n'
            f"<title>{name} · de flow view</title>\n<style>\n{(source / 'style.css').read_text(encoding='utf-8')}</style></head>\n"
            f'<body><div id="root"></div>\n<script type="application/json" id="flow-data">{data}</script>\n'
            f"<script>\n(() => {{\n{code}{START}}})();\n</script></body></html>\n")


def flow_view(plugin_root, args):
    out, opening, rest, i = None, True, [], 0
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
        flows = [flow for flow in read_workflows(root_folder(rest[1] if len(rest) > 1 else "."), None) if flow["name"] == rest[0]]
    except (Refuse, PageError) as error:
        print(error, file=sys.stderr)
        return 2
    except (OSError, UnicodeError) as error:
        print(cannot_read(error), file=sys.stderr)
        return 2
    if not flows:
        print(f"no workflow {rest[0]} under docs/", file=sys.stderr)
        return 2
    html = page(plugin_root, {"schema": SHOW_SCHEMA, "workflows": [with_tells(flows[0], False)]})
    target = Path(out) if out else Path(tempfile.mkdtemp(prefix="de-flow-view-")) / f"{rest[0]}.html"
    target.write_text(html, encoding="utf-8")
    print(target.resolve())
    if opening:
        opener = "open" if sys.platform == "darwin" else "xdg-open"
        try:
            subprocess.run([opener, str(target.resolve())], check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            print(f"could not open it; open {target.resolve()} in a browser", file=sys.stderr)
    return 0

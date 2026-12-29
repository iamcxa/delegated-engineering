"""Inventory repository checks and compare diagnostics across Git snapshots."""
import json
import os
import re
import shutil
import subprocess
from collections import Counter, defaultdict
from pathlib import Path
from tempfile import TemporaryDirectory

SETTINGS = ".code-checks.json"
SUFFIXES = {"Python": (".py", ".pyi"), "Shell": (".sh", ".bash", ".bats"),
            "JavaScript": (".js", ".jsx", ".mjs", ".cjs"), "TypeScript": (".ts", ".tsx", ".mts", ".cts")}
TOOLS = {
    "ruff": ("0.17.8", "ruff", ("Python",), ("ruff.toml", ".ruff.toml", "pyproject.toml")),
    "biome": ("2.6.12", "@biomejs/biome", ("JavaScript", "TypeScript"), ("biome.json", "biome.jsonc")),
    "shellcheck": ("0.12.0.1", "shellcheck-py", ("Shell",), (".shellcheckrc",)),
    "jscpd": ("5.5.0", "jscpd", tuple(SUFFIXES), (".jscpd.json",)),
}
CHECK_KINDS = ("faults", "complexity", "duplication", "format", "types", "unused code")
WEB_CHECKS = ("biome", "biome", "jscpd", "prettier", "tsc", "knip")
CHECKS = {
    "Python": ("ruff", "ruff", "jscpd", "ruff format", "mypy", "vulture"),
    "Shell": ("shellcheck", None, "jscpd", "shfmt", None, "shellcheck"),
    "JavaScript": WEB_CHECKS,
    "TypeScript": WEB_CHECKS,
}
RUFF = '[lint]\nselect = ["F", "E9", "B", "C901"]\n\n[lint.mccabe]\nmax-complexity = 10\n'
BIOME = {"linter": {"rules": {"preset": "recommended", "complexity": {
    "noExcessiveCognitiveComplexity": {"level": "error", "options": {"maxAllowedComplexity": 15}}
}}}}
CONFIGS = {"ruff.toml": RUFF, "biome.json": json.dumps(BIOME, indent=2) + "\n",
           ".shellcheckrc": "# ShellCheck project settings\n",
           ".jscpd.json": '{"minLines":5,"minTokens":50,"format":["python","javascript","typescript","jsx","tsx","bash"]}\n'}
IGNORES = re.compile(rb"(?im)^\s*(?:#|//|/\*|\*)\s*(?:ruff:\s*noqa|noqa\b|shellcheck disable|biome-ignore|jscpd:(?:ignore|off))|#\s*noqa\b")

def git(*args, data=None):
    return subprocess.run(["git", *args], input=data, capture_output=True, check=True).stdout
def load_settings(data):
    config = json.loads(data)
    if set(config) != {"tools", "leave"} or not all(isinstance(config[k], dict) for k in config):
        raise ValueError(f"{SETTINGS} needs tools and leave objects")
    for name, version in config["tools"].items():
        if name not in TOOLS or not re.fullmatch(r"[0-9]+(?:\.[0-9]+){2,3}", version):
            raise ValueError(f"unknown tool or unpinned version: {name}={version}")
    for path, reason in config["leave"].items():
        if not path or Path(path).is_absolute() or ".." in Path(path).parts or not reason.strip():
            raise ValueError(f"invalid leave entry: {path}")
    return config
def leaving(path, leave):
    return any(path == entry or path.startswith(entry.rstrip("/") + "/") for entry in leave)
def kind(path, data=b""):
    for language, suffixes in SUFFIXES.items():
        if path.endswith(suffixes):
            return language
    header = data.partition(b"\n")[0]
    if not Path(path).suffix and header.startswith(b"#!"):
        if re.search(rb"\bpython[\d.]*\b", header):
            return "Python"
        if re.search(rb"\b(?:ba|da|k|z)?sh\b", header):
            return "Shell"
    return None

def snapshot(revision, paths=None, leave=()):
    entries = (entry.split(b"\t", 1) for entry in git("ls-tree", "--full-tree", "-rz", revision).split(b"\0") if entry)
    blobs = {os.fsdecode(path): meta.split()[-1] for meta, path in entries
             if meta.startswith(b"100") and (paths is None or os.fsdecode(path) in paths)
             and not leaving(os.fsdecode(path), leave)}
    objects = git("cat-file", "--batch", data=b"".join(oid + b"\n" for oid in blobs.values()))
    offset, files = 0, {}
    for path in blobs:
        end = objects.index(b"\n", offset)
        size = int(objects[offset:end].split()[-1])
        files[path] = objects[end + 1:end + 1 + size]
        offset = end + size + 2
    return files

def launch(name, version, flags, root, statuses=(0, 1)):
    package = TOOLS[name][1]
    if name in ("ruff", "shellcheck"):
        launcher = ["uvx", "--from"] if shutil.which("uvx") else ["pipx", "run", "--spec"]
        argv = [*launcher, f"{package}=={version}", name]
    else:
        argv = ["npx", "--yes", "--package", f"{package}@{version}", "--", name]
    run = subprocess.run([*argv, *flags], cwd=root, capture_output=True, text=True, timeout=120)
    if run.returncode not in statuses or (name != "jscpd" and not run.stdout.strip()):
        raise ValueError(f"{name} exited {run.returncode}: {run.stderr.strip() or run.stdout.strip()}")
    return run.stdout
def ruff_rows(data, root):
    for row in json.loads(data):
        message = row["message"]
        score = re.fullmatch(r"`(.+?)` is too complex \((\d+) > \d+\)", message)
        yield (row["code"] or "invalid-syntax", score[1] if score else message,
               str(Path(row["filename"]).relative_to(root)), row["location"]["row"], int(score[2]) if score else 1)
def biome_rows(data, root):
    for row in json.loads(data)["diagnostics"]:
        location, rule = row["location"], row["category"]
        path, line = location["path"], location["start"]["line"]
        message = row["message"]
        score = re.search(r"Excessive complexity of (\d+)", message)
        start, end = (location[key]["column"] - 1 for key in ("start", "end"))
        symbol = (root / path).read_text().splitlines()[line - 1][start:end] if score else message
        yield rule, symbol, path, line, int(score[1]) if score else 1
def shell_rows(data, _root):
    for row in json.loads(data)["comments"]:
        yield f"SC{row['code']}", row["message"], row["file"], row["line"], 1
def copy_rows(data):
    for row in data["duplicates"]:
        first, second = row["firstFile"], row["secondFile"]
        pair = " + ".join(sorted((first["name"], second["name"])))
        yield "duplicate", (pair, row["fragment"]), first["name"], first["start"], 1

def read_rows(name, version, root, paths, configs):
    files = ["./" + path for path in paths]
    if name == "ruff":
        config = next((path for path in (".ruff.toml", "pyproject.toml", "ruff.toml") if path in configs), "ruff.toml")
        flags = ["check", "--config", config, "--config", "lint.mccabe.max-complexity=10",
                 "--select", "F,E9,B,C901", "--no-cache", "--output-format", "json"]
        return ruff_rows(launch(name, version, flags + files, root), root)
    if name == "biome":
        return biome_rows(launch(name, version, ["lint", "--vcs-enabled=false", "--reporter=json", "--max-diagnostics=none", *files], root), root)
    if name == "shellcheck":
        return shell_rows(launch(name, version, ["--format=json1", *files], root), root)
    flags = ["--config", ".jscpd.json", "--min-lines", "5", "--min-tokens", "50", "--workers", "1",
             "--no-gitignore", "--reporters", "json",
             "--output", ".de-report", "--formats-names", "python:de,watcher", "."]
    launch(name, version, flags, root, (0,))
    return copy_rows(json.loads((root / ".de-report/jscpd-report.json").read_bytes()))

def diagnostics(root, files, settings, configs, changed):
    for name, data in ({p: data for p, data in files.items() if kind(p, data)} | configs).items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    for name, version in settings["tools"].items():
        paths = [path for path, data in files.items() if kind(path, data) in TOOLS[name][2]]
        if name != "jscpd":
            paths = [path for path in paths if path in changed]
        if paths:
            yield from read_rows(name, version, root.resolve(), paths, configs)
def grouped(rows):
    groups = defaultdict(list)
    for rule, symbol, path, line, score in rows:
        groups[rule, symbol].append((score, path.removeprefix("./"), line))
    return groups

def new_faults(old, new):
    # See docs/adr/0029-refuse-new-code-faults.md.
    for (rule, symbol), rows in sorted(new.items()):
        before = sorted(old.get((rule, symbol), ()), reverse=True)
        for i, (score, path, line) in enumerate(sorted(rows, reverse=True)):
            previous = before[i][0] if i < len(before) else 0
            if score > previous:
                label = symbol[0] if rule == "duplicate" else symbol
                yield f"{path}:{line} {rule} {label} {previous} -> {score}"

def revisions(args):
    if len(args) != 1 or not re.fullmatch(r"[^.].*?(?<!\.)\.\.(?!\.).+", args[0]):
        raise ValueError("usage: de check code <base>..<head>")
    base, head = (git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()
                  for ref in args[0].split("..", 1))
    return git("merge-base", base, head).decode().strip(), head

def config_file(files, candidates):
    return next((path for path in candidates if path in files
                 and (Path(path).name != "pyproject.toml" or b"[tool.ruff" in files[path])), None)

def head_configs(head):
    names = {path for tool in TOOLS.values() for path in tool[3]} | {SETTINGS}
    configs = snapshot(head, names)
    if not config_file(configs, ("pyproject.toml",)):
        configs.pop("pyproject.toml", None)
    return configs, {name: data.encode() for name, data in CONFIGS.items() if name != "biome.json" or "biome.jsonc" not in configs}

def compare(base, head, settings, configs):
    changed = set(map(os.fsdecode, git("diff", "--name-only", "--no-relative", "--no-renames", "-z", base, head).split(b"\0")[:-1]))
    full = "jscpd" in settings["tools"]
    old, new = (snapshot(ref, None if full else changed, settings["leave"]) for ref in (base, head))
    if not any(kind(path, data) for files in (old, new) for path, data in files.items() if path in changed):
        return [], 0
    with TemporaryDirectory(prefix="de-code-") as tmp:
        before, after = (grouped(diagnostics(Path(tmp) / name, files, settings, configs, changed))
                         for name, files in (("base", old), ("head", new)))
    adds = sum(max(0, len(IGNORES.findall(data)) - len(IGNORES.findall(old.get(path, b""))))
               for path, data in new.items() if path in changed and kind(path, data))
    return list(new_faults(before, after)), adds
def check_code(_plugin, args):
    base, head = revisions(args)
    configs, defaults = head_configs(head)
    if SETTINGS not in configs:
        raise ValueError(f'{SETTINGS} is missing from {head}')
    settings = load_settings(configs.pop(SETTINGS))
    faults, ignores = compare(base, head, settings, defaults | configs)
    for fault in faults:
        print(fault)
    print(f"Ignore marks added: {ignores}")
    return int(bool(faults))

def part(path):
    return path.split("/", 1)[0] if "/" in path else "."
def size_by_part(files):
    sizes = defaultdict(lambda: defaultdict(int))
    for path, data in files.items():
        if language := kind(path, data):
            sizes[part(path)][language] += sum(bool(line.strip()) for line in data.splitlines())
    return sizes

def inventory():
    root = Path(os.fsdecode(git("rev-parse", "--show-toplevel").strip()))
    paths = set(map(os.fsdecode, git("ls-files", "--full-name", "-z", "--cached", "--others", "--exclude-standard", "--", ":/").split(b"\0")[:-1]))
    files = {path: (root / path).read_bytes() for path in paths
            if (root / path).is_file() and not (root / path).is_symlink()}
    config = root / SETTINGS
    return root, files, load_settings(config.read_bytes()) if config.exists() else {"tools": {}, "leave": {}}
def type_script(files):
    scripts = json.loads(files.get("package.json", b"{}")).get("scripts", {})
    return next((name for name in ("typecheck", "type-check", "check:types") if name in scripts), None)

def runs_code_check(source):
    return re.search(rb"""(?m)^[ \t]*(?![ \t#]).*\bde["']?[ \t]+check[ \t]+code\b""", source) is not None

NPM_SCRIPT = re.compile(
    rb"(?m)^[ \t]*(?![ \t#])[^\r\n]*?\bnpm[ \t]+(?:--prefix[ \t]+\S+[ \t]+)?"
    rb"(?:run[ \t]+|(?=test\b))([\w:-]+)[^\r\n]*"
)
NPM_PREFIX = re.compile(rb"[ \t]--prefix[ \t]+(\S+)")

def workflow_texts(files):
    workflows = {}
    for path, data in files.items():
        if not path.startswith(".github/workflows/"):
            continue
        commands = [data]
        for match in NPM_SCRIPT.finditer(data):
            prefix = NPM_PREFIX.search(match[0])
            package = Path(os.fsdecode(prefix[1]) if prefix else "") / "package.json"
            scripts = json.loads(files.get(str(package), b"{}")).get("scripts", {})
            commands.append(scripts.get(os.fsdecode(match[1]), "").encode())
        workflows[path] = b"\n".join(commands)
    return workflows

def coverage(files, config, language, category, tool, workflows, excluded):
    if tool is None:
        print(f"{language} | {category} | no tool fits")
        return
    code_ci = next((p for p, data in workflows.items() if runs_code_check(data)), None) if tool in config["tools"] else None
    pattern = rb"(?:tsc|type-?check|check:types)" if tool == "tsc" else re.escape(tool.encode())
    use = code_ci or next((p for p, data in workflows.items()
                           if re.search(rb"(?m)^ *(?![ #]).*\b" + pattern + rb"\b", data)
                           or tool == "prettier" and b"biome check" in data), None)
    hints = {"prettier": (".prettierrc", "prettier.config.js", *TOOLS["biome"][3]),
             "tsc": ("tsconfig.json", "package.json") if type_script(files) else ("tsconfig.json",),
             "mypy": ("mypy.ini", ".mypy.ini"), "knip": ("knip.json", "knip.config.ts")}
    locations = TOOLS[tool][3] if tool in TOOLS else hints.get(tool, ())
    found = config_file(files, (p for p in sorted(files) if Path(p).name in locations))
    status = f"in CI ({use})" if use else f"there, not in CI ({found or SETTINGS})" if found or tool in config["tools"] else f"missing ({tool})"
    if code_ci and excluded:
        status += f"; de check code leaves out: {', '.join(excluded)}"
    print(f"{language} | {category} | {status}")

def show_sizes(files, since, leave):
    sizes, old = size_by_part(files), size_by_part(snapshot(since)) if since else {}
    lint = {"tools": {tool: TOOLS[tool][0] for tool in ("ruff", "biome")}, "leave": {}}
    configs = {path: CONFIGS[path].encode() for path in ("ruff.toml", "biome.json")}
    with TemporaryDirectory(prefix="de-code-show-") as temp:
        rows = diagnostics(Path(temp), files, lint, configs, files)
        counts = Counter(part(path) for rule, _, path, _, _ in rows
                         if rule in ("C901", "lint/complexity/noExcessiveCognitiveComplexity"))
    for name in sorted(sizes.keys() | old.keys()):
        lines, before = sum(sizes[name].values()), sum(old.get(name, {}).values())
        reason = leave.get(name) or leave.get(name + "/")
        label = f" | left out ({reason})" if reason else ""
        print(f"{name} | {', '.join(sorted(sizes[name])) or '-'} | {lines} lines | {lines - before:+d} | {counts[name]} over limit{label}")

def show_code(_plugin, args):
    if args and (len(args) != 2 or args[0] != "--since"):
        raise ValueError("usage: de code show [--since <commit>]")
    _, files, config = inventory()
    since = git("rev-parse", "--verify", "--end-of-options", args[1] + "^{commit}") if args else git("log", "-1", "--before=7.days", "--format=%H")
    show_sizes(files, since.decode().strip(), config["leave"])
    workflows = workflow_texts(files)
    left = size_by_part({path: data for path, data in files.items() if leaving(path, config["leave"])})
    for language in sorted({kind(p, data) for p, data in files.items()} - {None}):
        excluded = sorted(name for name, kinds in left.items() if language in kinds)
        for category, tool in zip(CHECK_KINDS, CHECKS[language], strict=True):
            coverage(files, config, language, category, tool, workflows, excluded)
    return 0

CODE_WORKFLOW = """name: Code checks
on: [pull_request]
permissions: {contents: read}
jobs:
  code:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@11bd71901bbe5b1630ceea73d27597364c9af683
        with: {fetch-depth: 0, persist-credentials: false, ref: "${{ github.event.pull_request.head.sha }}"}
      - env: {BASE: "${{ github.event.pull_request.base.sha }}", HEAD: "${{ github.event.pull_request.head.sha }}"}
        run: |
          git clone --depth 1 --branch next https://github.com/iamcxa/delegated-engineering.git "$RUNNER_TEMP/de"
          "$RUNNER_TEMP/de/bin/de" check code "$BASE..$HEAD"
"""

def install_code(_plugin, args):
    if args:
        raise ValueError("usage: de code install")
    root, files, config = inventory()
    kinds = {kind(p, data) for p, data in files.items() if not leaving(p, config["leave"])}
    tools = {tool: version for tool, (version, _, languages, _) in TOOLS.items() if kinds.intersection(languages)}
    wanted = {SETTINGS: json.dumps({"tools": tools, "leave": {}}, indent=2) + "\n"}
    for tool in tools:
        locations = TOOLS[tool][3]
        if not config_file(files, locations):
            wanted[locations[0]] = CONFIGS[locations[0]]
    workflows = workflow_texts(files)
    script = type_script(files)
    if not any(map(runs_code_check, workflows.values())):
        workflow = CODE_WORKFLOW
        if script and not any(re.search(rb"npm run +" + script.encode() + rb"\b", data) for data in workflows.values()):
            workflow += f"      - run: npm install --ignore-scripts\n      - run: npm run {script}\n"
        wanted[".github/workflows/code-checks.yml"] = workflow
    for path, content in wanted.items():
        target = root / path
        if os.path.lexists(target):
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)
        print(f"Wrote {path}")
    return 0

"""Inventory repository checks and compare diagnostics across Git snapshots."""
import json
import os
import re
import shutil
import subprocess
from collections import Counter, defaultdict
from difflib import SequenceMatcher
from fnmatch import fnmatchcase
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
CHECKS = {
    "Python": (("ruff", "flake8", "pylint"), ("ruff",), ("jscpd",), ("ruff", "black"), ("mypy", "pyright"), ("vulture",)),
    "Shell": (("shellcheck",), (), ("jscpd",), ("shfmt",), (), ("shellcheck",)),
    **dict.fromkeys(("JavaScript", "TypeScript"), (("biome", "eslint", "xo", "oxlint"), ("biome", "eslint"), ("jscpd",),
                                                  ("biome", "prettier", "dprint"), ("tsc",), ("knip",))),
}
BIOME_RULE = "complexity/noExcessiveCognitiveComplexity"
DE_CHECK = rb"""["']?(?:[^"'\s]*/)?de["']?\s+check\s+code"""
TOOL_CONFIGS = {
    "eslint": ("eslint.config.*", ".eslintrc*"), "xo": ("xo.config.*",), "oxlint": (".oxlintrc.json",),
    "prettier": (".prettierrc*", "prettier.config.*"), "dprint": ("dprint.json", "dprint.jsonc"),
    "tsc": ("tsconfig*.json",), "flake8": (".flake8",), "pylint": (".pylintrc", "pylintrc", "pyproject.toml"),
    "black": ("pyproject.toml",), "mypy": ("mypy.ini", ".mypy.ini", "pyproject.toml"),
    "pyright": ("pyrightconfig.json", "pyproject.toml"), "knip": ("knip.json*", "knip.config.*"), "vulture": ("pyproject.toml",),
}
COMPLEXITY = {
    "biome": rb"""noExcessiveCognitiveComplexity["']?\s*:\s*(?:["'](?:on|info|warn|error)["']|\{[^}]*["']level["']\s*:\s*["'](?:on|info|warn|error)["'])|--only[= ]complexity/noExcessiveCognitiveComplexity""",
    "eslint": rb"""\bcomplexity["']?\s*:\s*\[?\s*["']?(?:[12]|warn|error)\b""",
    "ruff": rb"""(?:^\s*(?:extend-)?select\s*=\s*\[[^\]]*["']|--(?:extend-)?select[= ])(?:ALL|C|C9|C90|C901)\b""",
}
RUFF = '[lint]\nselect = ["F", "E9", "B", "C901"]\nignore = ["B904", "B905", "B023"]\n\n[lint.mccabe]\nmax-complexity = 15\n'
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
def biome_rows(data, root, only=None):
    for row in json.loads(data)["diagnostics"]:
        rule = row["category"]
        if (only and rule != only) or not (row["severity"] == "error" or rule.startswith("lint/correctness/")):
            continue
        location = row["location"]
        path, line = location["path"], location["start"]["line"]
        message = row["message"]
        score = re.search(r"Excessive complexity of (\d+)", message)
        start, end = (location[key]["column"] - 1 for key in ("start", "end"))
        symbol = (root / path).read_text().splitlines()[line - 1][start:end] if score else message
        yield rule, symbol, path, line, int(score[1]) if score else 1
def read_rows(name, version, root, paths, configs):
    files = ["./" + path for path in paths]
    if name == "ruff":
        config = config_file(configs, (".ruff.toml", "pyproject.toml", "ruff.toml")) or "ruff.toml"
        flags = ["check", "--config", config, "--config", "lint.mccabe.max-complexity=15",
                 "--select", "F,E9,B,C901", "--extend-ignore=B904,B905,B023", "--no-cache", "--output-format", "json"]
        return ruff_rows(launch(name, version, flags + files, root), root)
    if name == "biome":
        flags = ["lint", "--vcs-enabled=false", "--reporter=json", "--max-diagnostics=none"]
        (root / ".de-complexity.json").write_text(CONFIGS["biome.json"])
        regular = launch(name, version, [*flags, "--skip=" + BIOME_RULE, *files], root)
        scores = launch(name, version, [*flags, "--config-path=.de-complexity.json", "--only=" + BIOME_RULE, *files], root)
        return (*biome_rows(regular, root), *biome_rows(scores, root, "lint/" + BIOME_RULE))
    if name == "shellcheck":
        comments = json.loads(launch(name, version, ["--format=json1", *files], root))["comments"]
        return ((f"SC{row['code']}", row["message"], row["file"], row["line"], 1) for row in comments)
    flags = ["--config", ".jscpd.json", "--min-lines", "5", "--min-tokens", "50", "--workers", "1",
             "--no-gitignore", "--reporters", "json",
             "--output", ".de-report", "--formats-names", "python:de,watcher", "."]
    launch(name, version, flags, root, (0,))
    copies = json.loads((root / ".de-report/jscpd-report.json").read_bytes())["duplicates"]
    return (("duplicate", row["fragment"], row["firstFile"]["name"], row["firstFile"]["start"], 1,
             row["secondFile"]["name"].removeprefix("./"), row["secondFile"]["start"]) for row in copies)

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
def grouped(rows, files):
    groups = defaultdict(list)
    lines = {path: data.splitlines() for path, data in files.items() if kind(path, data)}
    for rule, symbol, path, line, score, *peer in rows:
        path = path.removeprefix("./")
        source = (lines.get(path, ())[line - 1:line] or [b""])[0].strip()
        groups[rule, symbol].append((score, path, source, line, *peer))
    return groups

def new_faults(old, new, base_files, head_files):
    for (rule, symbol), rows in sorted(new.items()):
        before = sorted(old.get((rule, symbol), ()), reverse=True)
        for limit in (4, 3, 2, 1):
            pending = []
            for score, path, text, line, *peer in sorted(rows, reverse=True):
                match = next((i for i, item in enumerate(before) if item[1:limit] == (path, text, line)[:limit - 1]), None)
                if match is None and limit > 1:
                    pending.append((score, path, text, line, *peer))
                else:
                    previous = before.pop(match)[0] if match is not None else 0
                    if score > previous:
                        label = symbol
                        if peer:
                            other, other_line = peer
                            block, source = symbol.strip().encode(), base_files.get(path, b"")
                            old_first = block in source and block not in base_files.get(other, b"")
                            if path == other:
                                mapping = SequenceMatcher(None, source.splitlines(), head_files[path].splitlines(), autojunk=False)
                                retained = {place for _, start, size in mapping.get_matching_blocks()
                                            for place in (line, other_line) if start < place <= start + size - block.count(b"\n")}
                                old_first = retained == {line}
                            if old_first:
                                path, line, other, other_line = other, other_line, path, line
                            label = f"{other}:{other_line}"
                        yield f"{path}:{line} {rule} {label} {previous} -> {score}"
            rows = pending

def revisions(args):
    if len(args) != 1 or not re.fullmatch(r"[^.].*?(?<!\.)\.\.(?!\.).+", args[0]):
        raise ValueError("usage: de check code <base>..<head>")
    base, head = (git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()
                  for ref in args[0].split("..", 1))
    return git("merge-base", base, head).decode().strip(), head

def config_file(files, candidates, tool="ruff"):
    return next((path for path in candidates if path in files
                 and (Path(path).name != "pyproject.toml" or f"[tool.{tool}".encode() in files[path])), None)

def root_configs(revision):
    return snapshot(revision, {path for tool in TOOLS.values() for path in tool[3]} | {SETTINGS})

def compare(base, head, settings, configs):
    changed = set(map(os.fsdecode, git("diff", "--name-only", "--no-relative", "--no-renames", "-z", base, head).split(b"\0")[:-1]))
    old, new = (snapshot(ref, None if "jscpd" in settings["tools"] else changed, settings["leave"]) for ref in (base, head))
    if not any(kind(path, data) for files in (old, new) for path, data in files.items() if path in changed):
        return [], Counter()
    configs = {p: data.encode() for p, data in CONFIGS.items() if p != "biome.json" or "biome.jsonc" not in configs} | configs
    with TemporaryDirectory(prefix="de-code-") as tmp:
        before, after = (grouped(diagnostics(Path(tmp) / name, files, settings, configs, changed), files)
                         for name, files in (("base", old), ("head", new)))
    adds = Counter({path: len(IGNORES.findall(data)) - len(IGNORES.findall(old.get(path, b"")))
                    for path, data in new.items() if path in changed and kind(path, data)})
    return list(new_faults(before, after, old, new)), +adds
def check_code(_plugin, args):
    base, head = revisions(args)
    current, prior = (root_configs(revision) for revision in (head, base))
    if SETTINGS not in current:
        raise ValueError(f'{SETTINGS} is missing from {head}')
    faults, ignores = {}, Counter()
    for configs in (current, prior) if SETTINGS in prior and prior != current else (current,):
        found, added = compare(base, head, load_settings(configs.pop(SETTINGS)), configs)
        faults.update(dict.fromkeys(found))
        ignores |= added
    print(*faults, f"Ignore marks added: {ignores.total()}", sep="\n")
    if not faults:
        print("Code check passed.")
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
    paths = sorted(set(map(os.fsdecode, git("ls-files", "--full-name", "-z", "--cached", "--others", "--exclude-standard", "--", ":/").split(b"\0")[:-1])))
    files = {path: (root / path).read_bytes() for path in paths
            if (root / path).is_file() and not (root / path).is_symlink()}
    config = root / SETTINGS
    packages = {}
    for path in (p for p in files if Path(p).name == "package.json"):
        try:
            packages[str(Path(path).parent)] = {name: {k: v for k, v in field.items() if isinstance(v, str)}
                                                for name, field in json.loads(files[path]).items() if isinstance(field, dict)}
        except (ValueError, AttributeError):
            continue
    return root, files, packages, load_settings(config.read_bytes()) if config.exists() else {"tools": {}, "leave": {}}

def yaml_values(data, key):
    fields = re.findall(rb"(?m)^([ \t]*)(?:-[ \t]+)?" + key + rb":[ \t]*([^\n]*)(\n(?:\1[ \t]+[^\n]*\n?)*)", data + b"\n")
    return [block if not value.strip() or value[:1] in (b"|", b">") else value.strip() for _, value, block in fields]

def command_in(text, pattern):
    start = rb"""(?m)(?:^|[;&|])[ \t]*(?:(?:commands\s*=|(?:-\s*)?(?:id|entry):)\s*)?[\s\["']*(?:(?:npx|uvx|npm exec|pnpm(?: exec| dlx)?|yarn|bunx|bun|uv run)\s+(?:--[\w-]+(?:[ =][\w.-]+)?\s+)*)?"""
    return re.search(start + pattern + rb"(?=$|[\s'\",;|&])", text) is not None

def workflow_texts(files, packages):
    tox = re.findall(rb"(?ms)^\[tool\.tox(?:[.\]])[^\n]*\n(.*?)(?=^\[[\w\"]|\Z)", files.get("pyproject.toml", b""))
    extras = {b"pre-commit": files.get(".pre-commit-config.yaml", b""),
              b"tox": b"\n".join([files.get("tox.ini", b""), *tox])}
    sources = ((path, data) for path, data in files.items() if path.startswith(".github/workflows/"))
    for path, source in sorted(sources, key=lambda item: b"pull_request" not in item[1]):
        pending = [(".", text) for text in yaml_values(source, b"run")]
        seen = set()
        for folder, text in pending:
            if (folder, text) in seen:
                continue
            seen.add((folder, text))
            if axis := re.search(rb"\$\{\{\s*matrix\.([\w-]+)\s*\}\}", text):
                names = re.findall(rb"[\w][\w:-]*", b" ".join(yaml_values(source, re.escape(axis[1]))))
                pending.extend((folder, (b"npm run " if text.strip() == axis[0] else b"") + text.replace(axis[0], name)) for name in names)
            calls = re.findall(rb"\b(?:npm|pnpm|yarn|bun)\s+(?:--prefix\s+(\S+)\s+)?(?:run\s+)?([\w:-]+)(?:\s+--prefix\s+(\S+))?", text)
            for before, name, after in calls:
                package = os.path.normpath(Path(folder) / os.fsdecode(after or before))
                pending.append((package, packages.get(package, {}).get("scripts", {}).get(os.fsdecode(name), "").encode()))
            pending.extend((folder, extra) for name, extra in extras.items() if extra and command_in(text, name))
        yield path, b"\n".join(text for _, text in seen)

def coverage(files, packages, workflows, config, category, tools):
    found, matches = None, {}
    for tool in tools:
        pattern = {("format", "biome"): rb"biome\s+(?:format|check)", ("format", "ruff"): rb"ruff(?:\s+format|-format)",
                   ("faults", "biome"): rb"biome\s+(?:lint|check)", ("faults", "ruff"): rb"ruff(?:\s+check|-check|$)"}.get(("format" if category == "format" else "faults", tool), tool.encode())
        names = TOOLS[tool][3] if tool in TOOLS else TOOL_CONFIGS.get(tool, ())
        paths = (p for p in sorted(files) if any(fnmatchcase(Path(p).name, name) for name in names))
        location = config_file(files, paths, tool)
        rule = COMPLEXITY.get(tool) if category == "complexity" else None
        enabled = not rule or bool(location and re.search(rule, re.sub(rb"(?m)^[ \t]*(?:#|//).*", b"", files[location]), re.M))
        managed = tool in config["tools"] and category not in ("format", "types")
        for label, commands in workflows.items():
            via_de = managed and command_in(commands, DE_CHECK)
            if via_de or command_in(commands, pattern) and (enabled or re.search(rule, commands, re.M)):
                matches[label] = via_de or matches.get(label, False)
        dependency = {"biome": "@biomejs/biome", "tsc": "typescript"}.get(tool, tool)
        package = next((str(Path(p) / "package.json") for p, manifest in packages.items()
                        if not rule and any(dependency in manifest.get(k, {}) for k in ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies"))
                        or any(command_in(script.encode(), pattern) and (enabled or re.search(rule, script.encode(), re.M)) for script in manifest.get("scripts", {}).values())), None)
        found = found or (location if enabled else None) or package or (SETTINGS if managed and not rule else None)
    fallback = ("there, not seen in CI", found, False) if found else ("missing", next(iter(tools), None), False)
    return next((("in CI", p, matches[p]) for p in workflows if p in matches), fallback)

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
    _, files, packages, config = inventory()
    since = git("rev-parse", "--verify", "--end-of-options", args[1] + "^{commit}") if args else git("log", "-1", "--before=7.days", "--format=%H")
    show_sizes(files, since.decode().strip(), config["leave"])
    workflows = dict(workflow_texts(files, packages))
    left = size_by_part({path: data for path, data in files.items() if leaving(path, config["leave"])})
    for language in sorted({kind(p, data) for p, data in files.items()} - {None}):
        excluded = sorted(name for name, kinds in left.items() if language in kinds)
        for category, tools in zip(CHECK_KINDS, CHECKS[language], strict=True):
            state, where, via_de = coverage(files, packages, workflows, config, category, tools)
            label = f"missing; {where} fits" if state == "missing" and where else f"{state} ({where})" if where else "no tool fits"
            if state == "missing" and where and (where not in TOOLS or category in ("format", "types")):
                label += ", not set up by de code install"
            if via_de and excluded:
                label += f"; de check code leaves out: {', '.join(excluded)}"
            print(f"{language} | {category} | {label}")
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
    root, files, packages, config = inventory()
    kinds = {kind(p, data) for p, data in files.items() if not leaving(p, config["leave"])}
    tools = {tool: version for tool, (version, _, languages, _) in TOOLS.items() if kinds.intersection(languages)}
    wanted = {SETTINGS: json.dumps({"tools": tools, "leave": {}}, indent=2) + "\n"}
    for tool in tools:
        locations = TOOLS[tool][3]
        if not config_file(files, locations):
            wanted[locations[0]] = CONFIGS[locations[0]]
    workflows = dict(workflow_texts(files, packages))
    script = next((name for name in ("typecheck", "type-check", "check:types") if name in packages.get(".", {}).get("scripts", {})), None)
    if not any(command_in(commands, DE_CHECK) for commands in workflows.values()):
        workflow = CODE_WORKFLOW
        if script and coverage(files, packages, workflows, config, "types", ("tsc",))[0] != "in CI":
            locks = {"pnpm-lock.yaml": "pnpm", "yarn.lock": "yarn", "bun.lock": "bun", "bun.lockb": "bun"}
            manager = next((name for lock, name in locks.items() if lock in files), "npm")
            if manager != "npm":
                workflow += "      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6\n" if manager == "bun" else "      - run: corepack enable\n"
            flag = "--mode=skip-build" if manager == "yarn" and b"__metadata:" in files["yarn.lock"] else "--ignore-scripts"
            workflow += f"      - run: {manager} install {flag}\n      - run: {manager} run {script}\n"
        wanted[".github/workflows/code-checks.yml"] = workflow
    for path, content in wanted.items():
        target = root / path
        if os.path.lexists(target):
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)
        print(f"Wrote {path}")
    print("Commit the setup files and make the code job required.")
    return 0

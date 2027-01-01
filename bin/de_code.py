"""Inventory repository checks and compare diagnostics across Git snapshots."""
import json
import os
import re
import shutil
import subprocess
import tokenize
from collections import Counter, defaultdict
from difflib import SequenceMatcher
from fnmatch import fnmatchcase
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Collection, Iterable, Iterator, Literal, NamedTuple, Optional, TypedDict, Union, cast

Language = Literal["Python", "Shell", "JavaScript", "TypeScript"]
ManagedTool = Literal["ruff", "biome", "shellcheck", "jscpd", "vulture"]
Tool = Literal[ManagedTool, "flake8", "pylint", "black", "mypy", "pyright", "shfmt", "eslint", "xo",
               "oxlint", "prettier", "dprint", "tsc", "knip"]
CheckKind = Literal["faults", "complexity", "duplication", "format", "types", "unused code"]
Files = dict[str, bytes]
Packages = dict[str, dict[str, dict[str, str]]]

class Settings(TypedDict):
    tools: dict[ManagedTool, str]
    leave: dict[str, str]

# Fields consumed from the tools' JSON reports.
RuffLocation = TypedDict("RuffLocation", {"row": int})
RuffReport = TypedDict("RuffReport", {"message": str, "code": Optional[str], "filename": str, "location": RuffLocation})
BiomePosition = TypedDict("BiomePosition", {"line": int, "column": int})
BiomePath = TypedDict("BiomePath", {"file": str})
BiomeLocation = TypedDict("BiomeLocation", {"path": Union[str, BiomePath], "start": BiomePosition,
                                           "end": BiomePosition, "span": Optional[tuple[int, int]]}, total=False)
BiomeDiagnostic = TypedDict("BiomeDiagnostic", {"category": str, "severity": str, "location": BiomeLocation,
                                               "message": str, "description": str}, total=False)
BiomeReport = TypedDict("BiomeReport", {"diagnostics": list[BiomeDiagnostic]})
ShellCheckComment = TypedDict("ShellCheckComment", {"code": int, "message": str, "file": str, "line": int})
ShellCheckReport = TypedDict("ShellCheckReport", {"comments": list[ShellCheckComment]})
CopyLocation = TypedDict("CopyLocation", {"name": str, "start": int, "end": int})
JscpdDuplicate = TypedDict("JscpdDuplicate", {"firstFile": CopyLocation, "secondFile": CopyLocation})
JscpdReport = TypedDict("JscpdReport", {"duplicates": list[JscpdDuplicate]})

class Fault(NamedTuple):
    rule: str
    symbol: str
    path: str
    line: int
    score: int

Span = tuple[str, int, int]
class Copy(NamedTuple):
    first: Span
    second: Span

FaultGroups = dict[tuple[str, str], list[tuple[int, str, bytes, int, str]]]

SETTINGS = ".code-checks.json"
SUFFIXES: dict[Language, tuple[str, ...]] = {"Python": (".py", ".pyi"), "Shell": (".sh", ".bash", ".bats"),
            "JavaScript": (".js", ".jsx", ".mjs", ".cjs"), "TypeScript": (".ts", ".tsx", ".mts", ".cts")}
TOOLS: dict[ManagedTool, tuple[str, str, tuple[Language, ...], tuple[str, ...]]] = {
    "ruff": ("0.17.8", "ruff", ("Python",), ("ruff.toml", ".ruff.toml", "pyproject.toml")),
    "biome": ("2.6.12", "@biomejs/biome", ("JavaScript", "TypeScript"), ("biome.json", "biome.jsonc")),
    "shellcheck": ("0.12.0.1", "shellcheck-py", ("Shell",), (".shellcheckrc",)),
    "jscpd": ("5.5.0", "jscpd", tuple(SUFFIXES), (".jscpd.json",)),
    "vulture": ("2.16", "vulture", ("Python",), ("pyproject.toml",)),
}
CONFIG_NAMES = {path for tool in TOOLS.values() for path in tool[3]} | {SETTINGS}
CHECK_KINDS: tuple[CheckKind, ...] = ("faults", "complexity", "duplication", "format", "types", "unused code")
CHECKS: dict[Language, tuple[tuple[Tool, ...], ...]] = {
    "Python": (("ruff", "flake8", "pylint"), ("ruff",), ("jscpd",), ("ruff", "black"), ("mypy", "pyright"), ("vulture",)),
    "Shell": (("shellcheck",), (), ("jscpd",), ("shfmt",), (), ("shellcheck",)),
    **dict.fromkeys(("JavaScript", "TypeScript"), (("biome", "eslint", "xo", "oxlint"), ("biome", "eslint"), ("jscpd",),
                                                  ("biome", "prettier", "dprint"), ("tsc",), ("knip",))),
}
BIOME_RULE = "complexity/noExcessiveCognitiveComplexity"
COPY_MIN_LINES = 5
COPY_RUN_OPTIONS = {"absolute", "baseline", "baselinefromref", "basta", "blame", "boundaries", "deadcode",
                    "failonempty", "failonnewclones", "history", "historysince", "newonly", "semantic"}
DE_CHECK = rb"""["']?(?:[^"'\s]*/)?de["']?\s+check\s+code"""
TOOL_CONFIGS: dict[Tool, tuple[str, ...]] = {
    "eslint": ("eslint.config.*", ".eslintrc*"), "xo": ("xo.config.*",), "oxlint": (".oxlintrc.json",),
    "prettier": (".prettierrc*", "prettier.config.*"), "dprint": ("dprint.json", "dprint.jsonc"),
    "tsc": ("tsconfig*.json",), "flake8": (".flake8",), "pylint": (".pylintrc", "pylintrc", "pyproject.toml"),
    "black": ("pyproject.toml",), "mypy": ("mypy.ini", ".mypy.ini", "pyproject.toml"),
    "pyright": ("pyrightconfig.json", "pyproject.toml"), "knip": ("knip.json*", "knip.config.*"), "vulture": ("pyproject.toml",),
}
COMPLEXITY: dict[Tool, bytes] = {
    "biome": rb"""noExcessiveCognitiveComplexity["']?\s*:\s*(?:["'](?:on|info|warn|error)["']|\{[^}]*["']level["']\s*:\s*["'](?:on|info|warn|error)["'])|--only[= ]complexity/noExcessiveCognitiveComplexity""",
    "eslint": rb"""\bcomplexity["']?\s*:\s*\[?\s*["']?(?:[12]|warn|error)\b""",
    "ruff": rb"""(?:^\s*(?:extend-)?select\s*=\s*\[[^\]]*["']|--(?:extend-)?select[= ])(?:ALL|C|C9|C90|C901)\b""",
}
FORMAT_CONFIG: dict[Tool, bytes] = {
    "ruff": rb"(?m)^[ \t]*\[(?:tool\.ruff\.)?format(?:\.|\])",
}
RUFF = '[lint]\nselect = ["F", "E9", "B", "C901"]\nignore = ["B904", "B905", "B023", "B007"]\n\n[lint.mccabe]\nmax-complexity = 15\n'
BIOME = {"linter": {"rules": {"complexity": {
    "noExcessiveCognitiveComplexity": {"level": "error", "options": {"maxAllowedComplexity": 15}}
}}}}
CONFIGS = {"ruff.toml": RUFF, "biome.json": json.dumps(BIOME, indent=2) + "\n",
           ".shellcheckrc": "# ShellCheck project settings\n",
           ".jscpd.json": '{"minLines":5,"minTokens":50,"format":["python","javascript","typescript","jsx","tsx","bash"]}\n'}
IGNORES = re.compile(
    rb"(?m)(?i:#[ \t]*(?:(?:(?:ruff|flake8):[ \t]*)?noqa\b|shellcheck[ \t]+[^\r\n]*\bdisable[ \t]*=)"
    rb"|(?:#|//|/\*+|\*|^)[ \t]*(?:biome-ignore\b|jscpd:(?:ignore|off)\b))"
    rb"""|^# mypy: (?:(?:[^",\r\n]|"[^"\r\n]*")*,)*[ \t]*"""
    rb"ignore[-_]errors(?:[ \t]*=[ \t]*(?i:true))?[ \t]*(?=,|\r?$)"
)

TYPE_IGNORE = r"#[ \t]*type:[ \t]*ignore\b"
TYPE_IGNORE_LINE = re.compile(
    rb"""(?m)^(?:[^#'"\r\n]|'(?:[^'\\\r\n]|\\.)*'|"(?:[^"\\\r\n]|\\.)*")*""" + TYPE_IGNORE.encode()
)

def ignore_count(data: bytes, language: Language) -> int:
    count = len(IGNORES.findall(data))
    if b"type:" not in data:
        return count
    count += len(TYPE_IGNORE_LINE.findall(data))
    if language == "Python":
        try:
            return count + sum(token.type == tokenize.COMMENT and re.match(TYPE_IGNORE, token.string) is not None
                               and TYPE_IGNORE_LINE.match(token.line.encode()) is None
                               for token in tokenize.tokenize(BytesIO(data).readline))
        except (SyntaxError, UnicodeError, tokenize.TokenError):
            pass
    return count


def git(*args: str, data: Optional[bytes] = None) -> bytes:
    return subprocess.run(["git", *args], input=data, capture_output=True, check=True).stdout
def load_settings(data: bytes) -> Settings:
    config: Settings = json.loads(data)
    keys = cast(Iterable[Literal["tools", "leave"]], config)
    fields: set[Literal["tools", "leave"]] = {"tools", "leave"}
    if set(config) != fields or not all(isinstance(config[k], dict) for k in keys):
        raise ValueError(f"{SETTINGS} needs tools and leave objects")
    for name, version in config["tools"].items():
        dots = "{1,3}" if name == "vulture" else "{2,3}"
        if name not in TOOLS or not re.fullmatch(r"[0-9]+(?:\.[0-9]+)" + dots, version):
            raise ValueError(f"unknown tool or unpinned version: {name}={version}")
    for path, reason in config["leave"].items():
        if not path or Path(path).is_absolute() or ".." in Path(path).parts or not reason.strip():
            raise ValueError(f"invalid leave entry: {path}")
    return config
def leaving(path: str, leave: Iterable[str]) -> bool:
    return any(path == entry or path.startswith(entry.rstrip("/") + "/") for entry in leave)
def kind(path: str, data: bytes = b"") -> Optional[Language]:
    if path.rpartition("/")[2] in CONFIG_NAMES | {"shellcheckrc"}:
        return None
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

def is_test_file(path: str, language: Language) -> bool:
    *folders, name = Path(path).parts
    if {"test", "tests"}.intersection(folders):
        return True
    if language == "Python":
        return name == "conftest.py" or fnmatchcase(name, "test_*.py") or fnmatchcase(name, "*_test.py")
    if language == "Shell":
        return name.endswith(".bats") or name.startswith("test_")
    return "__tests__" in folders or fnmatchcase(name, "*.test.*") or fnmatchcase(name, "*.spec.*")

def python_library(files: Files) -> bool:
    return "setup.py" in files or re.search(rb"""(?m)^[ 	]*\[[ 	]*(?:build-system|"build-system"|'build-system')[ 	]*\]""",
                                           files.get("pyproject.toml", b"")) is not None

def snapshot(revision: str, leave: Iterable[str] = (), configs_only: bool = False) -> Files:
    entries = (entry.split(b"\t", 1) for entry in git("ls-tree", "--full-tree", "-rz", revision).split(b"\0") if entry)
    blobs = {os.fsdecode(path): meta.split()[-1] for meta, path in entries
             if meta.startswith(b"100") and (not configs_only or os.fsdecode(path) in CONFIG_NAMES or path.endswith(b".grit"))
             and not leaving(os.fsdecode(path), leave)}
    objects = git("cat-file", "--batch", data=b"".join(oid + b"\n" for oid in blobs.values()))
    offset, files = 0, {}
    for path in blobs:
        end = objects.index(b"\n", offset)
        size = int(objects[offset:end].split()[-1])
        files[path] = objects[end + 1:end + 1 + size]
        offset = end + size + 2
    return files

def launch(name: ManagedTool, version: str, flags: list[str], root: Path, statuses: tuple[int, ...] = (0, 1)) -> str:
    package = TOOLS[name][1]
    if name in ("ruff", "shellcheck", "vulture"):
        launcher = ["uvx", "--from"] if shutil.which("uvx") else ["pipx", "run", "--spec"]
        argv = [*launcher, f"{package}=={version}", name]
    else:
        argv = ["npx", "--yes", "--package", f"{package}@{version}", "--", name]
    if name == "vulture":
        # The file paths Vulture matches never end in a slash.
        argv.append("--exclude=*/")
    run = subprocess.run([*argv, *flags], cwd=root, capture_output=True, text=True, timeout=120)
    required_output = name not in ("jscpd", "vulture") or run.returncode == 3
    bad_input = False
    if name == "vulture":
        prefixes = tuple(prefix for path in map(Path, flags) for prefix in
                         (f"{path}:", f"Error: Could not read file {root / path} - "))
        bad_input = any(line.startswith(prefixes) for line in run.stderr.splitlines())
    if run.returncode not in statuses or bad_input or (required_output and not run.stdout.strip()):
        raise ValueError(f"{name} exited {run.returncode}: {run.stderr.strip() or run.stdout.strip()}")
    return run.stdout
def ruff_rows(data: str, root: Path) -> Iterator[Fault]:
    report: list[RuffReport] = json.loads(data)
    for row in report:
        message = row["message"]
        score = re.fullmatch(r"`(.+?)` is too complex \((\d+) > \d+\)", message)
        yield Fault(row["code"] or "invalid-syntax", score[1] if score else message,
               str(Path(row["filename"]).relative_to(root)), row["location"]["row"], int(score[2]) if score else 1)
def biome_rows(data: str, root: Path, only: Optional[str] = None) -> Iterator[Fault]:
    report: BiomeReport = json.loads(data)
    for row in report["diagnostics"]:
        rule = row["category"]
        if (only and rule != only) or not (row["severity"] == "error" or rule.startswith("lint/correctness/")):
            continue
        location = row["location"]
        path = location["path"]
        if isinstance(path, dict):
            # Older Biome 2 reporters give a byte offset and a plain description.
            file = path["file"]
            offset, _ = location.get("span") or (0, 0)
            line = (root / file).read_bytes().count(b"\n", 0, offset) + 1
            yield Fault(rule, row["description"], file, line, 1)
            continue
        line = location["start"]["line"]
        message = row["message"]
        score = re.search(r"Excessive complexity of (\d+)", message)
        symbol = message
        if score:
            start, end = (position["column"] - 1 for position in (location["start"], location["end"]))
            symbol = (root / path).read_text().splitlines()[line - 1][start:end]
        yield Fault(rule, symbol, path, line, int(score[1]) if score else 1)
def vulture_rows(data: str) -> Iterator[Fault]:
    for row in data.splitlines():
        match = re.fullmatch(r"(.*?):([0-9]+): (.*) \([0-9]+% confidence\)", row)
        if not match:
            raise ValueError(f"unexpected vulture report: {row}")
        yield Fault("vulture", match[3], match[1], int(match[2]), 1)

def read_rows(name: ManagedTool, version: str, root: Path, paths: list[str], configs: Files) -> Iterable[Union[Fault, Copy]]:
    files = ["./" + path for path in paths]
    if name == "vulture":
        return vulture_rows(launch(name, version, files, root, (0, 3)))
    if name == "ruff":
        config = config_file(configs, (".ruff.toml", "pyproject.toml", "ruff.toml")) or "ruff.toml"
        flags = ["check", "--config", config, "--config", "lint.mccabe.max-complexity=15",
                 "--no-fix", "--no-fix-only", "--no-unsafe-fixes",
                 "--no-show-fixes", "--select", "F,E9,B,C901", "--extend-ignore=B904,B905,B023,B007",
                 "--no-cache", "--output-format", "json"]
        return ruff_rows(launch(name, version, flags + files, root), root)
    if name == "biome":
        flags = ["lint", "--vcs-enabled=false", "--reporter=json", "--max-diagnostics=none"]
        (root / ".de-complexity.json").write_text(CONFIGS["biome.json"])
        regular = launch(name, version, [*flags, "--skip=" + BIOME_RULE, *files], root)
        scores = launch(name, TOOLS[name][0], [*flags, "--config-path=.de-complexity.json", "--only=" + BIOME_RULE, *files], root)
        return (*biome_rows(regular, root), *biome_rows(scores, root, "lint/" + BIOME_RULE))
    if name == "shellcheck":
        report: ShellCheckReport = json.loads(launch(name, version, ["--rcfile=.shellcheckrc", "--format=json1", *files], root))
        return (Fault(f"SC{row['code']}", row["message"], row["file"], row["line"], 1) for row in report["comments"])
    flags = ["--config", ".jscpd.json", "--min-lines", str(COPY_MIN_LINES), "--min-tokens", "50", "--workers", "1",
             "--no-gitignore", "--reporters=json", "--report-name=jscpd-report", "--output=.de-report", "--threshold=inf",
             "--exit-code=0", "--formats-names", "python:de,watcher", "."]
    launch(name, version, flags, root, (0,))
    duplication: JscpdReport = json.loads((root / ".de-report/jscpd-report.json").read_bytes())
    return (Copy((row["firstFile"]["name"], row["firstFile"]["start"], row["firstFile"]["end"]),
                 (row["secondFile"]["name"].removeprefix("./"), row["secondFile"]["start"], row["secondFile"]["end"]))
            for row in duplication["duplicates"])

def diagnostics(root: Path, files: Files, settings: Settings, configs: Files, changed: Collection[str]) -> Iterator[Union[Fault, Copy]]:
    languages = {path: language for path, data in files.items() if (language := kind(path, data))}
    for name, data in ({path: files[path] for path in languages} | configs).items():
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if name == ".jscpd.json" and "jscpd" in settings["tools"]:
            options: dict[str, object] = json.loads(data)
            if not isinstance(options, dict):
                raise ValueError(".jscpd.json needs an object")
            data = json.dumps({k: v for k, v in options.items() if k.lower().replace("-", "") not in COPY_RUN_OPTIONS}).encode()
        path.write_bytes(data)
    for name, version in settings["tools"].items():
        if name == "jscpd":
            continue
        paths = [path for path, language in languages.items()
                 if (name == "vulture" or path in changed) and language in TOOLS[name][2]
                 and (name != "vulture" or not is_test_file(path, language))]
        if paths:
            yield from read_rows(name, version, root.resolve(), paths, configs)
    if copy_version := settings["tools"].get("jscpd"):
        # Keep test files out of the scan itself so they cannot change which pairs jscpd reports.
        # see docs/adr/0042-scan-program-copies.md
        tests = [path for path, language in languages.items() if is_test_file(path, language)]
        for test in tests:
            (root / test).unlink()
        if len(tests) < len(languages):
            yield from read_rows("jscpd", copy_version, root.resolve(), [], configs)
def grouped(rows: Iterable[Union[Fault, Copy]], files: Files) -> tuple[FaultGroups, list[Copy]]:
    groups: FaultGroups = defaultdict(list)
    copies: list[Copy] = []
    lines = {path: data.splitlines() for path, data in files.items() if kind(path, data)}
    for row in rows:
        if isinstance(row, Copy):
            (path, start, end), peer = row
            copies.append(Copy((path.removeprefix("./"), start, end), peer))
            continue
        rule, symbol, path, line, score = row
        path = path.removeprefix("./")
        source = (lines.get(path, ())[line - 1:line] or [b""])[0].strip()
        # Only one alternative captures, and the quoted one cannot be empty.
        identity = re.sub(r"""(`[^`]*`|"[^"]*"|(?<!\w)'[^']*')|\b(line|column) \d+\b""",
                          lambda match: cast(Optional[str], match[1]) or cast(str, match[2]), symbol, flags=re.I)
        groups[rule, identity].append((score, path, source, line, symbol))
    return groups, copies

def new_faults(old: FaultGroups, new: FaultGroups) -> Iterator[str]:
    # see docs/adr/0030-refuse-new-code-faults.md
    for key, rows in sorted(new.items()):
        before = sorted(old.get(key, ()), reverse=True)
        for limit in (4, 3, 2, 1):
            pending = []
            for row in sorted(rows, reverse=True):
                score, path, text, line, message = row
                match = next((i for i, item in enumerate(before) if item[1:limit] == (path, text, line)[:limit - 1]), None)
                if match is None and limit > 1:
                    pending.append(row)
                else:
                    previous = before.pop(match)[0] if match is not None else 0
                    if score > previous:
                        yield f"{path}:{line} {key[0]} {message} {previous} -> {score}"
            rows = pending

def copied_lines(pairs: list[Copy], text: dict[str, list[bytes]]) -> dict[str, set[int]]:
    covered: dict[str, set[int]] = defaultdict(set)
    for pair in pairs:
        for path, start, end in pair:
            covered[path].update(range(start, min(end, len(text[path])) + 1))
    return covered

def new_copy_lines(old: list[bytes], new: list[bytes], before: set[int], after: set[int]) -> tuple[set[int], set[int]]:
    aligned = {head + offset: base + offset for base, head, size in
               SequenceMatcher(None, old, new, autojunk=False).get_matching_blocks()
               for offset in range(1, size + 1)}
    fresh = after - {line for line in after if aligned.get(line) in before}
    return fresh, after - aligned.keys()

def copy_faults(old: list[Copy], new: list[Copy], base_files: Files, head_files: Files, renames: dict[str, str]) -> Iterator[str]:
    old_paths = {path for pair in old for path, _, _ in pair}
    origins = {path: renames.get(path, path) for pair in new for path, _, _ in pair}
    old_text = {path: [line.strip() for line in base_files.get(path, b"").splitlines()]
                for path in old_paths.union(origins.values())}
    new_text = {path: [line.strip() for line in head_files.get(path, b"").splitlines()]
                for path in origins}
    before, after = copied_lines(old, old_text), copied_lines(new, new_text)

    fresh = {}
    for path, lines in sorted(after.items()):
        origin = origins[path]
        had = before.get(origin, set())
        gain = len(lines) - len(had)
        if gain < COPY_MIN_LINES:
            continue
        fresh[path] = new_copy_lines(old_text[origin], new_text[path], had, lines)

    for pair in sorted(new):
        ranks = []
        for path, start, end in pair:
            added, written = fresh.get(path, (set(), set()))
            positions = range(start, end + 1)
            count = len(added.intersection(positions))
            ranks.append((count >= COPY_MIN_LINES, len(written.intersection(positions)), count))
        if any(rank[0] for rank in ranks):
            first, second = pair if ranks[0] >= ranks[1] else pair[::-1]
            yield f"{first[0]}:{first[1]} duplicate {second[0]}:{second[1]} 0 -> 1"

def revisions(args: list[str]) -> tuple[str, str]:
    if len(args) != 1 or not re.fullmatch(r"[^.].*?(?<!\.)\.\.(?!\.).+", args[0]):
        raise ValueError("usage: de check code <base>..<head>")
    base, head = (git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()
                  for ref in args[0].split("..", 1))
    return git("merge-base", base, head).decode().strip(), head

def config_file(files: Files, candidates: Iterable[str], tool: Tool = "ruff") -> Optional[str]:
    return next((path for path in candidates if path in files
                 and (Path(path).name != "pyproject.toml" or f"[tool.{tool}".encode() in files[path])), None)

def root_configs(revision: str) -> Files:
    return snapshot(revision, configs_only=True)

def compare(base: str, head: str, settings: Settings, configs: Files) -> tuple[list[str], Counter[str]]:
    changed = set(map(os.fsdecode, git("diff", "--name-only", "--no-relative", "--no-renames", "-z", base, head).split(b"\0")[:-1]))
    old, new = (snapshot(ref, leave=settings["leave"]) for ref in (base, head))
    if not any(kind(path, data) for files in (old, new) for path, data in files.items() if path in changed):
        return [], Counter()
    configs = {p: data.encode() for p, data in CONFIGS.items() if p != "biome.json" or "biome.jsonc" not in configs} | configs
    with TemporaryDirectory(prefix="de-code-") as tmp:
        (before, old_copies), (after, new_copies) = (
            grouped(diagnostics(Path(tmp) / name, files, settings, configs, changed), files)
            for name, files in (("base", old), ("head", new)))
    renames = {}
    if old_copies and new_copies and old.keys() - new.keys():
        entries = git("diff", "--name-status", "--diff-filter=R", "--find-renames", "--no-relative",
                      "-z", base, head).split(b"\0")
        renames = {os.fsdecode(new_path): os.fsdecode(old_path)
                   for old_path, new_path in zip(entries[1::3], entries[2::3])}
    adds = Counter({path: ignore_count(data, language) - ignore_count(old.get(path, b""), language)
                    for path, data in new.items() if path in changed and (language := kind(path, data))})
    return [*new_faults(before, after), *copy_faults(old_copies, new_copies, old, new, renames)], +adds
def check_code(_plugin: Path, args: list[str]) -> int:
    base, head = revisions(args)
    current, prior = (root_configs(revision) for revision in (head, base))
    if SETTINGS not in current:
        raise ValueError(f'{SETTINGS} is missing from {head}')
    faults: dict[str, None] = {}
    ignores: Counter[str] = Counter()
    for configs in (current, prior) if SETTINGS in prior and prior != current else (current,):
        found, added = compare(base, head, load_settings(configs.pop(SETTINGS)), configs)
        faults.update(dict.fromkeys(found))
        ignores |= added
    print(*faults, f"Ignore marks added: {sum(ignores.values())}", sep="\n")
    if not faults:
        print("Code check passed.")
    return int(bool(faults))

def part(path: str) -> str:
    return path.split("/", 1)[0] if "/" in path else "."
def size_by_part(files: Files) -> dict[str, dict[Language, int]]:
    sizes: dict[str, dict[Language, int]] = defaultdict(lambda: defaultdict(int))
    for path, data in files.items():
        if language := kind(path, data):
            sizes[part(path)][language] += sum(bool(line.strip()) for line in data.splitlines())
    return sizes

def inventory() -> tuple[Path, Files, Packages, Settings]:
    root = Path(os.fsdecode(git("rev-parse", "--show-toplevel").strip()))
    paths = sorted(set(map(os.fsdecode, git("ls-files", "--full-name", "-z", "--cached", "--others", "--exclude-standard", "--", ":/").split(b"\0")[:-1])))
    files = {path: (root / path).read_bytes() for path in paths
            if (root / path).is_file() and not (root / path).is_symlink()}
    config = root / SETTINGS
    packages: Packages = {}
    for path in (p for p in files if Path(p).name == "package.json"):
        try:
            manifest: dict[str, object] = json.loads(files[path])
            packages[str(Path(path).parent)] = {name: {k: v for k, v in cast(dict[str, object], field).items() if isinstance(v, str)}
                                                for name, field in manifest.items() if isinstance(field, dict)}
        except (ValueError, AttributeError):
            continue
    return root, files, packages, load_settings(config.read_bytes()) if config.exists() else {"tools": {}, "leave": {}}

class CommandSource(NamedTuple):
    text: bytes
    kind: Literal["shell", "inline_run", "fields"] = "shell"


class WorkflowCommands(NamedTuple):
    text: bytes
    sources: tuple[CommandSource, ...]


def yaml_sources(data: bytes, key: bytes) -> Iterator[CommandSource]:
    fields: list[tuple[bytes, bytes, bytes]] = re.findall(rb"(?m)^([ \t]*)(?:-[ \t]+)?" + key + rb":[ \t]*([^\n]*)(\n(?:\1[ \t]+[^\n]*\n?)*)", data + b"\n")
    for _, value, block in fields:
        value = value.strip()
        if not value or value[:1] in (b"|", b">"):
            yield CommandSource(block)
        else:
            yield CommandSource(value, "inline_run")


def jsonc_object(data: bytes) -> dict[str, object]:
    tokens = re.compile(rb'"(?:\\.|[^"\\])*"|//[^\r\n]*|/\*[\s\S]*?\*/')
    clean = tokens.sub(lambda token: token[0] if token[0].startswith(b'"') else b" ", data)
    value: object = json.loads(re.sub(rb'"(?:\\.|[^"\\])*"|,(?=\s*[}\]])',
                                      lambda token: b"" if token[0] == b"," else token[0], clean))
    return cast(dict[str, object], value) if isinstance(value, dict) else {}


def biome_formatter(data: bytes) -> Optional[bool]:
    try:
        block = jsonc_object(data).get("formatter")
    except ValueError:
        return None
    return block.get("enabled") is not False if isinstance(block, dict) else None

SHELL_SINGLE = rb"'[^'\r\n]*'"
SHELL_DOUBLE = rb'"(?:[^"\\\r\n]|\\.)*"'
SHELL_ESCAPE = rb"\\[^\r\n]"
SHELL_PARAMETER = rb"\$\{[A-Za-z_][A-Za-z_0-9]*\}"
BARE_DOLLAR = rb"""\$(?![({\['"])|""" + SHELL_PARAMETER
DOUBLE_DOLLAR = rb"\$(?![({\[])|" + SHELL_PARAMETER
SHELL_BACKTICKS = rb"`(?:[^`\\\r\n]|\\.)*`"
SHELL_SUBSTITUTION = (rb"""\$\((?:[^()'"\x60\\\r\n]|""" + SHELL_ESCAPE + b"|" + SHELL_SINGLE + b"|"
                      + SHELL_DOUBLE + b"|" + SHELL_BACKTICKS + rb")*\)|" + SHELL_BACKTICKS)
SUBSTITUTION_DOUBLE = rb'"(?:[^"$\x60\\\r\n]|' + SHELL_ESCAPE + b"|" + DOUBLE_DOLLAR + rb')*"'
ASSIGNMENT_BACKTICKS = rb"`(?:[^`$()\\\r\n]|" + SHELL_ESCAPE + b"|" + BARE_DOLLAR + rb")*`"
ASSIGNMENT_SUBSTITUTION = (rb"""\$\((?:[^()'"\x60$\\\r\n]|""" + SHELL_ESCAPE + b"|" + BARE_DOLLAR + b"|"
                           + SHELL_SINGLE + b"|" + SUBSTITUTION_DOUBLE + rb")*\)|" + ASSIGNMENT_BACKTICKS)
ASSIGNMENT_NAME = rb"[A-Za-z_][A-Za-z_0-9]*="
ASSIGNMENT_DOUBLE = rb'"(?:' + ASSIGNMENT_SUBSTITUTION + b"|" + SHELL_ESCAPE + b"|" + DOUBLE_DOLLAR + rb'|[^"$\x60\\\r\n])*"'
ASSIGNMENT = (ASSIGNMENT_NAME + rb"""(?:[^\s'"\x60\\;&|<>(){}$]|""" + SHELL_ESCAPE + b"|"
              + BARE_DOLLAR + b"|" + SHELL_SINGLE + b"|" + ASSIGNMENT_DOUBLE + rb")*")
ASSIGNED = rb"(?:" + ASSIGNMENT + rb"[ \t]+)*"
COMMAND_BOUNDARY = rb"(?:^|[;&|])[ \t]*"
ASSIGNMENT_START = re.compile(COMMAND_BOUNDARY + rb"(?:export[ \t]+)?")
ASSIGNMENT_KEY = re.compile(ASSIGNMENT_NAME)
ASSIGNMENT_REDIRECT = re.compile(rb"(?:<<<|>>|>\||>&|<&|<>|<(?!<)|>)[ \t]*")
SHELL_GROUPS = {b'"': b'"', b"${": b"}", b"$((": b"))", b"$(": b")", b"(": b")"}
SHELL_PART = re.compile(rb"""\\.|\$' (?:[^'\\]|\\.)* '|'[^']*'|`(?:[^`\\]|\\.)*`|\$\{\{[^{}]*\}\}""", re.X)


def shell_part(line: bytes, pos: int, bodies: list[bytes], depth: int, command: bool = False) -> int:
    if match := SHELL_PART.match(line, pos):
        if line[pos:pos + 1] == b"`":
            if shell_group(line, pos + 1, b"`", [], depth + 1, True) != match.end():
                raise ValueError("Unknown backtick boundary")
            bodies.append(match[0][1:-1])
        return match.end()
    if line.startswith(b"${{", pos):
        raise ValueError("Unknown workflow expression boundary")
    for opening, closing in SHELL_GROUPS.items():
        if line.startswith(opening, pos):
            begin = pos + len(opening)
            end = shell_group(line, begin, closing, bodies, depth + 1, opening == b"$(" or (opening == b"(" and command))
            if opening == b"$(":
                bodies.append(line[begin:end - 1])
            return end
    raise ValueError("Unknown shell word boundary")


def shell_group(line: bytes, pos: int, closing: bytes, bodies: list[bytes], depth: int, command: bool) -> int:
    if depth > 32:
        raise ValueError("Shell grouping is too deep")
    start = pos
    while pos < len(line):
        if line.startswith(closing, pos):
            return pos + len(closing)
        char = line[pos:pos + 1]
        if closing == b'"' and char == b"'":
            pos += 1
        elif char in (b"'", b'"', b"`", b"\\") or line.startswith((b"$(", b"${"), pos) or (char == b"(" and closing != b'"'):
            pos = shell_part(line, pos, bodies, depth, command)
        elif command and line.startswith(b"<<", pos):
            break
        elif closing in (b")", b"`") and (pos == start or line[pos - 1] in b" \t;&|("):
            if char == b"#" or (command and re.compile(rb"case\b").match(line, pos)):
                break
            pos += 1
        else:
            pos += 1
    raise ValueError("Unknown shell group boundary")


def assignment_word(line: bytes, pos: int) -> tuple[int, bool, list[bytes]]:
    bodies: list[bytes] = []
    usable = True
    while pos < len(line):
        char = line[pos:pos + 1]
        if char in b" \t\r\n;&|<>":
            break
        if char in (b"'", b'"', b"`", b"\\", b"(") or line.startswith((b"$(", b"${", b"$'"), pos):
            end = shell_part(line, pos, bodies, 0)
            compound = char in (b"`", b"(") or line.startswith(b"${{", pos)
            if line.startswith(b"$(", pos) and not line.startswith(b"$((", pos):
                compound = True
            usable = usable and not (compound and re.search(rb"\s", line[pos:end]))
            pos = end
        elif char == b")":
            raise ValueError("Unknown assignment boundary")
        else:
            pos += 1
    return pos, usable, bodies


def normalize_assignments(line: bytes, visible: bytes, substitutions: list[tuple[int, bytes]]) -> bytes:
    normalized = bytearray(visible)
    end = 0
    added: list[tuple[int, bytes]] = []
    for start in ASSIGNMENT_START.finditer(visible):
        pos = start.end()
        if pos < end:
            continue
        while key := ASSIGNMENT_KEY.match(line, pos):
            try:
                word_end, usable, bodies = assignment_word(line, key.end())
                end = word_end
                while redirect := ASSIGNMENT_REDIRECT.match(line, end):
                    end, _, redirect_bodies = assignment_word(line, redirect.end())
                    if end == redirect.end():
                        raise ValueError("Missing redirection target")
                    bodies.extend(redirect_bodies)
            except ValueError:
                del normalized[pos:]
                substitutions[:] = [(offset, body) for offset, body in substitutions if offset < pos]
                substitutions.extend(added)
                return bytes(normalized)
            substitutions[:] = [(offset, body) for offset, body in substitutions if not pos <= offset < end]
            added.extend((pos, body) for body in bodies)
            normalized[pos:word_end] = (b"A=" + b"x" * (word_end - pos - 2)) if usable else b"x" * (word_end - pos)
            normalized[word_end:end] = b" " * (end - word_end)
            pos = len(line) - len(line[end:].lstrip(b" \t"))
    substitutions.extend(added)
    return bytes(normalized)


def mask_assignment(value: bytes, quoted: bytes) -> bytes:
    for part in re.findall(quoted + rb"|\\.|\$\(|`", value):
        if part in (b"$(", b"`") or re.match(rb'"(?:\\.|[^"\\])*?(?:\$\(|`)', part):
            return value
    return re.sub(rb"[;&|]", b"_", value)


def shell_lines(text: bytes) -> Iterator[bytes]:
    joined = []
    for line in text.splitlines(keepends=True):
        joined.append(line)
        if not re.search(rb"(?<!\\)(?:\\\\)*\\\r?\n$", line):
            yield b"".join(joined)
            joined.clear()
    if joined:
        yield b"".join(joined)


def executable_lines(sources: Iterable[CommandSource]) -> Iterator[bytes]:
    quoted = SHELL_SINGLE + rb'|"(?:' + SHELL_SUBSTITUTION + rb'|[^"$\x60\\\r\n]|\$(?!\()|\\.)*"' + b"|" + SHELL_DOUBLE
    fields = rb"^[ \t]*(?:(commands)[ \t]*=|(?:-[ \t]*)?(id|entry|run):)[ \t]*"
    tokens = quoted + b"|" + SHELL_SUBSTITUTION + b"|" + SHELL_ESCAPE + rb"|(?:(?<!\S)|(?<=[;&|]))#[^\r\n]*"
    shell = (COMMAND_BOUNDARY + ASSIGNED
             + rb"(?:docker[ \t]+run[ \t]+(?:-\S+[ \t]+)*\S+[ \t]+)?"
             rb"(?:ba)?sh[ \t]+-c[ \t]+(" + quoted + rb")(?=$|[\s;&|])")

    pending = [CommandSource(line, source.kind) for source in sources for line in shell_lines(source.text)]
    seen: set[CommandSource] = set()
    substitutions: list[tuple[int, bytes]] = []

    def hide_token(match: re.Match[bytes]) -> bytes:
        token = match[0]
        if token.startswith(b"#"):
            return b" " * len(token)
        content = token[1:-1] if token.startswith(b'"') else token
        if not token.startswith(b"'"):
            for sub in re.finditer(SHELL_ESCAPE + b"|" + SHELL_SUBSTITUTION, content):
                if sub[0].startswith((b"$(", b"`")):
                    offset = 2 if sub[0].startswith(b"$(") else 1
                    substitutions.append((match.start(), sub[0][offset:-1]))
        return re.sub(rb"[;&|]", b"_", token)

    while pending:
        source = pending.pop()
        if source in seen:
            continue
        seen.add(source)
        line = source.text.strip()
        inline_value = source.kind == "inline_run"
        if source.kind == "fields" and (field := re.match(fields, line)):
            line = line[field.end():]
            inline_value = field[2] != b"id"
        if inline_value and (scalar := re.fullmatch(b"(" + quoted + rb")(?:[ \t]+#.*)?", line)):
            line = scalar[1][1:-1]
            if scalar[1].startswith(b'"'):
                line = re.sub(rb'\\(["\\])', rb"\1", line)

        substitutions.clear()
        visible = re.sub(tokens, hide_token, line)
        visible = normalize_assignments(line, visible, substitutions)
        pending.extend(CommandSource(body) for position, body in substitutions if position < len(visible))
        for match in re.finditer(shell, visible):
            argument = line[match.start(1):match.end(1)]
            payload = argument[1:-1]
            if argument.startswith(b'"'):
                payload = re.sub(rb'\\(["$\x60\\])', rb"\1", payload)
            pending.append(CommandSource(payload))
        yield visible


def command_in(text: bytes, pattern: bytes, sources: Optional[tuple[CommandSource, ...]] = None) -> bool:
    quoted = rb"""(?:'[^'\r\n]*'|"(?:[^"\\\r\n]|\\.)*")"""
    start = rb"""(?:^|[;&|])[ \t]*(?:(?:commands\s*=|(?:-\s*)?(?:id|entry):)\s*)?[\s\["']*"""
    runner = rb"(?:npx|uvx|npm exec|pnpm(?: exec| dlx)?|yarn|bunx|bun|uv run)\s+(?:--[\w-]+(?:[ =][\w.-]+)?\s+)*"
    name = rb"python(?:[0-9]+(?:\.[0-9]+)*)?"
    path = rb"""(?:(?:[^"'\s;&|]|""" + quoted + rb""")*/)?"""
    executable = (rb"(?:" + path + name + rb"|'" + rb"(?:[^'\r\n]*/)?" + name + rb"""'|"(?:[^"\r\n]*/)?"""
                  + name + rb'")')
    python = rb"(?:time[ \t]+)?" + executable + rb"[ \t]+(?:-[bBdEiIOPqRsSuvx][ \t]+)*-m[ \t]+"
    end = rb"(?=$|[\s'\",;|&])"
    assignments = rb"(?:" + ASSIGNMENT + rb"(?:[ \t]+|(?=$|[;&|])))+"
    commands = re.sub(b"(" + start + b")(" + assignments + b")",
                      lambda match: match[1] + re.sub(ASSIGNMENT, lambda part: mask_assignment(part[0], quoted), match[2]),
                      text, flags=re.M)
    # Strip a version only from a package name immediately after a runner.
    package_version = rb"((?:@[\w.-]+/)?[\w.-]+)@v?[0-9][\w.+-]*"
    commands = re.sub(b"(" + start + runner + b")" + package_version + end, rb"\1\2", commands, flags=re.M)
    if re.search(start + b"(?:" + runner + b")?" + pattern + end, commands, re.M):
        return True

    prefix = COMMAND_BOUNDARY + ASSIGNED
    new_form = (prefix + python + b"|" + COMMAND_BOUNDARY
                + rb"(?:" + ASSIGNMENT + rb"[ \t]+)+(?:" + runner + b")?")
    for line in executable_lines(sources if sources is not None else (CommandSource(text, "fields"),)):
        line = re.sub(b"(" + prefix + runner + b")" + package_version + end, rb"\1\2", line)
        if re.search(b"(?:" + new_form + b")" + pattern + end, line):
            return True
    return False


def workflow_texts(files: Files, packages: Packages) -> Iterator[tuple[str, WorkflowCommands]]:
    tox: list[bytes] = re.findall(rb"(?ms)^\[tool\.tox(?:[.\]])[^\n]*\n(.*?)(?=^\[[\w\"]|\Z)", files.get("pyproject.toml", b""))
    extras = {b"pre-commit": files.get(".pre-commit-config.yaml", b""),
              b"tox": b"\n".join([files.get("tox.ini", b""), *tox])}
    sources = ((path, data) for path, data in files.items() if path.startswith(".github/workflows/"))
    for path, source in sorted(sources, key=lambda item: b"pull_request" not in item[1]):
        pending = [(".", step) for step in yaml_sources(source, b"run")]
        seen = set()
        for folder, step in pending:
            if (folder, step) in seen:
                continue
            seen.add((folder, step))
            text = step.text
            if axis := re.search(rb"\$\{\{\s*matrix\.([\w-]+)\s*\}\}", text):
                values = b" ".join(value.text for value in yaml_sources(source, re.escape(axis[1])))
                names: list[bytes] = re.findall(rb"[\w][\w:-]*", values)
                pending.extend((folder, CommandSource((b"npm run " if text.strip() == axis[0] else b"")
                                                      + text.replace(axis[0], name), step.kind)) for name in names)
            calls: list[tuple[bytes, bytes, bytes]] = re.findall(rb"\b(?:npm|pnpm|yarn|bun)\s+(?:--prefix\s+(\S+)\s+)?(?:run\s+)?([\w:-]+)(?:\s+--prefix\s+(\S+))?", text)
            for before, name, after in calls:
                package = os.path.normpath(Path(folder) / os.fsdecode(after or before))
                script = packages.get(package, {}).get("scripts", {}).get(os.fsdecode(name), "")
                pending.append((package, CommandSource(script.encode())))
            pending.extend((folder, CommandSource(extra, "fields")) for name, extra in extras.items()
                           if extra and command_in(text, name, (step,)))
        sources_seen = tuple(step for _, step in seen)
        yield path, WorkflowCommands(b"\n".join(step.text for step in sources_seen), sources_seen)


class Coverage(NamedTuple):
    state: Literal["ci", "present", "missing"]
    tool: Optional[Tool]
    place: Optional[str] = None
    via_de: bool = False


def coverage(files: Files, packages: Packages, workflows: dict[str, WorkflowCommands], config: Settings,
             category: CheckKind, tools: tuple[Tool, ...]) -> Coverage:
    found, matches = None, {}
    for tool in tools:
        patterns: dict[tuple[CheckKind, Tool], bytes] = {("format", "biome"): rb"biome\s+(?:format|check|ci)", ("format", "ruff"): rb"ruff(?:\s+format|-format)",
                   ("faults", "biome"): rb"biome\s+(?:lint|check|ci)", ("faults", "ruff"): rb"ruff(?:\s+check|-check|$)"}
        pattern = patterns.get(("format" if category == "format" else "faults", tool), tool.encode())
        names = TOOLS[cast(ManagedTool, tool)][3] if tool in TOOLS else TOOL_CONFIGS.get(tool, ())
        paths = (p for p in sorted(files) if any(fnmatchcase(Path(p).name, name) for name in names))
        biome_format = (tool, category) == ("biome", "format")
        formatter = FORMAT_CONFIG.get(tool) if category == "format" else None
        if formatter:
            paths = (p for p in paths if re.search(formatter, re.sub(rb"(?m)^[ \t]*(?:#|//).*", b"", files[p])))
        if biome_format:
            root = config_file(files, names)
            if root and biome_formatter(files[root]) is False:
                continue
            paths = (p for p in paths if biome_formatter(files[p]) is True)
        location = config_file(files, paths, tool)
        rule = COMPLEXITY.get(tool) if category == "complexity" else None
        enabled = not rule or bool(location and re.search(rule, re.sub(rb"(?m)^[ \t]*(?:#|//).*", b"", files[location]), re.M))
        managed = tool in config["tools"] and category not in ("format", "types")
        for label, commands in workflows.items():
            via_de = managed and command_in(commands.text, DE_CHECK, commands.sources)
            if via_de or command_in(commands.text, pattern, commands.sources) and (enabled or re.search(cast(bytes, rule), commands.text, re.M)):
                if via_de or label not in matches:
                    matches[label] = Coverage("ci", tool, label, via_de)
        dependency = {"biome": "@biomejs/biome", "tsc": "typescript"}.get(tool, tool)
        package = next((str(Path(p) / "package.json") for p, manifest in packages.items()
                        if not (rule or formatter or biome_format) and any(dependency in manifest.get(k, {}) for k in ("dependencies", "devDependencies", "peerDependencies", "optionalDependencies"))
                        or any(command_in(script.encode(), pattern) and (enabled or re.search(cast(bytes, rule), script.encode(), re.M)) for script in manifest.get("scripts", {}).values())), None)
        place = (location if enabled else None) or package or (SETTINGS if managed and not rule else None)
        if not found and place:
            found = Coverage("present", tool, place)
    return next((matches[p] for p in workflows if p in matches), found or Coverage("missing", next(iter(tools), None)))


def check_rows(files: Files, packages: Packages, config: Settings) -> Iterator[tuple[Language, CheckKind, Coverage, tuple[str, ...]]]:
    workflows = dict(workflow_texts(files, packages))
    left = size_by_part({path: data for path, data in files.items() if leaving(path, config["leave"])})
    for language in sorted({name for p, data in files.items() if (name := kind(p, data)) is not None}):
        excluded = tuple(sorted(name for name, kinds in left.items() if language in kinds))
        for category, tools in zip(CHECK_KINDS, CHECKS[language]):
            check = coverage(files, packages, workflows, config, category, tools)
            yield language, category, check, excluded if check.via_de else ()

def show_sizes(files: Files, since: str, leave: dict[str, str]) -> None:
    sizes, old = size_by_part(files), size_by_part(snapshot(since)) if since else {}
    tools: tuple[ManagedTool, ...] = ("ruff", "biome")
    lint: Settings = {"tools": {tool: TOOLS[tool][0] for tool in tools}, "leave": {}}
    configs = {path: CONFIGS[path].encode() for path in ("ruff.toml", "biome.json")}
    with TemporaryDirectory(prefix="de-code-show-") as temp:
        rows = diagnostics(Path(temp), files, lint, configs, files)
        # The two tools used by the overview only produce faults.
        faults = cast(Iterable[Fault], rows)
        counts = Counter(part(path) for rule, _, path, _, _ in faults
                         if rule in ("C901", "lint/complexity/noExcessiveCognitiveComplexity"))
    for name in sorted(sizes.keys() | old.keys()):
        lines, before = sum(sizes[name].values()), sum(old.get(name, {}).values())
        reason = leave.get(name) or leave.get(name + "/")
        label = f" | left out ({reason})" if reason else ""
        print(f"{name} | {', '.join(sorted(sizes[name])) or '-'} | {lines} lines | {lines - before:+d} | {counts[name]} over limit{label}")

def show_code(_plugin: Path, args: list[str]) -> int:
    if args and (len(args) != 2 or args[0] != "--since"):
        raise ValueError("usage: de code show [--since <commit>]")
    _, files, packages, config = inventory()
    since = git("rev-parse", "--verify", "--end-of-options", args[1] + "^{commit}") if args else git("log", "-1", "--before=7.days", "--format=%H")
    show_sizes(files, since.decode().strip(), config["leave"])
    for language, category, (state, tool, place, _), excluded in check_rows(files, packages, config):
        if state == "missing":
            label = f"missing; {tool} fits" if tool else "no tool fits"
            if tool and (tool not in TOOLS or category in ("format", "types")):
                label += ", not set up by de code install"
            if tool == "vulture" and python_library(files):
                label += ", add by hand for a library because public names may be reported as unused"
        else:
            text = "in CI" if state == "ci" else "there, not seen in CI"
            label = f"{text} ({place})"
        if excluded:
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

BIOME_RELEASE = rb"[0-9]+\.[0-9]+\.[0-9]+"
BIOME_LOCK_VERSION = rb"(" + BIOME_RELEASE + rb"(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)"


def npm_biome_versions(lock: dict[str, object], package: str) -> Iterator[str]:
    packages = lock.get("packages")
    if isinstance(packages, dict):
        for path, meta in packages.items():
            if isinstance(meta, dict) and meta.get("name", path.rsplit("node_modules/", 1)[-1]) == package:
                if isinstance(version := meta.get("version"), str):
                    yield version
        return
    dependencies = lock.get("dependencies")
    if not isinstance(dependencies, dict):
        return
    for name, meta in dependencies.items():
        if isinstance(meta, dict):
            if isinstance(version := meta.get("version"), str):
                if version.startswith(f"npm:{package}@"):
                    yield version.removeprefix(f"npm:{package}@")
                elif name == package:
                    yield version
            yield from npm_biome_versions(meta, package)


def yarn_biome_versions(lock: bytes, name: bytes) -> Iterator[bytes]:
    # Classic gives the requested selectors. Modern Yarn also records the resolved identity.
    entry = (rb"(?m)^(\S[^\r\n]*):\r?\n  version[: ]+['\"]?" + BIOME_LOCK_VERSION
             + rb"['\"]?\r?\n(?:  resolution: ['\"]?([^\r\n]+))?")
    classic = rb"(?:^|,\s*)['\"]?(?:[^,\s'\"]+@npm:" + name + rb"@|" + name + rb"@(?!npm:[^,\s'\"]+@))"
    for selectors, version, resolution in re.findall(entry, lock):
        if resolution.startswith(name + b"@") or (not resolution and re.search(classic, selectors)):
            yield version


def locked_biome_versions(files: Files) -> set[str]:
    package = TOOLS["biome"][1]
    name = re.escape(package.encode())
    pins = set(re.findall(rb"(?m)^ +['\"]?\/?" + name + rb"[@/]" + BIOME_LOCK_VERSION + rb"(?=[:'\"(\s]|$)",
                          files.get("pnpm-lock.yaml", b"")))
    pins.update(yarn_biome_versions(files.get("yarn.lock", b""), name))
    try:
        npm = jsonc_object(files.get("package-lock.json", b"{}"))
        bun = jsonc_object(files.get("bun.lock", b"{}")).get("packages")
    except ValueError:
        npm, bun = {}, None
    if isinstance(bun, dict):
        for entry in bun.values():
            if isinstance(entry, list) and entry and isinstance(entry[0], str):
                match = re.fullmatch(name + rb"@" + BIOME_LOCK_VERSION, entry[0].encode())
                if match:
                    pins.add(match[1])
    pins.update(pin.encode() for pin in npm_biome_versions(npm, package) if re.fullmatch(BIOME_LOCK_VERSION, pin.encode()))
    return {pin.decode() for pin in pins}


def install_code(_plugin: Path, args: list[str]) -> int:
    if args:
        raise ValueError("usage: de code install")
    root, files, packages, config = inventory()
    kinds = {kind(p, data) for p, data in files.items() if not leaving(p, config["leave"])}
    tools = {tool: version for tool, (version, _, languages, _) in TOOLS.items() if kinds.intersection(languages)}
    if "biome" in tools and SETTINGS not in files:
        pins = sorted(locked_biome_versions(files))
        if len(pins) == 1 and re.fullmatch(BIOME_RELEASE, pins[0].encode()):
            tools["biome"] = pins[0]
        elif pins:
            print(f"Found Biome versions {', '.join(pins)}. `tools.biome` in {SETTINGS} takes one released x.y.z version.")
    if python_library(files) or not any(kind(p, data) == "Python" and not is_test_file(p, "Python")
                                        and not leaving(p, config["leave"]) for p, data in files.items()):
        tools.pop("vulture", None)
    written: Settings = {"tools": tools, "leave": {}}
    wanted = {SETTINGS: json.dumps(written, indent=2) + "\n"}
    for tool in tools:
        locations = TOOLS[tool][3]
        if locations[0] in CONFIGS and not config_file(files, locations):
            wanted[locations[0]] = CONFIGS[locations[0]]
    workflows = dict(workflow_texts(files, packages))
    script = next((name for name in ("typecheck", "type-check", "check:types") if name in packages.get(".", {}).get("scripts", {})), None)
    if not any(command_in(commands.text, DE_CHECK, commands.sources) for commands in workflows.values()):
        workflow = CODE_WORKFLOW
        if script and coverage(files, packages, workflows, config, "types", ("tsc",)).state != "ci":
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

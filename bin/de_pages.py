"""`de pages write`: a project's five workflow pages, generated from the plugin and its settings file."""
import hashlib
import json
import re
import sys
import time
from pathlib import Path
from typing import Literal, Optional, TypedDict, cast

WORKFLOWS = ("plan", "dev", "review", "council", "learn")
SETTINGS = ".delegated-engineering.yaml"
BACKUP = ".delegated-engineering-backup"
HEADER = "# Written by `de pages write`. `state` and `extensions` are yours to edit; `version` and `pages` are not.\n"


Cost = Literal["standard", "low"]
SettingValue = Literal["version", "state"]


class _SettingsValues(TypedDict):
    version: Optional[str]
    state: Optional[str]
    extensions: dict[str, str]
    pages: dict[str, str]


class ProjectSettings(_SettingsValues, total=False):
    cost: Cost


def front_matter(text: str, name: str) -> tuple[list[str], list[str]]:
    lines = text.split("\n")
    if lines[0] != "---" or "---" not in lines[1:]:
        raise ValueError(f"{name}: no front matter")
    end = lines.index("---", 1)
    return lines[1:end], lines[end:]


def value_of(lines: list[str], key: str, name: str) -> Optional[str]:
    for index, line in enumerate(lines):
        if line.startswith(key + ":"):
            value = line[len(key) + 1:].strip()
            if not value:
                raise ValueError(f"{name}: write `{key}:` on one line")
            return value
    return None


def generate(template: str, state: Optional[str], extensions: Optional[str],
             version: Optional[str], name: str = "template") -> str:
    front, rest = front_matter(template, name)
    at = next((i for i, line in enumerate(front) if line.startswith("state:")), None)
    if at is None:
        raise ValueError(f"{name}: no `state:` line")
    front[at:at + 1] = ([f"extensions: {extensions}"] if extensions else []) + [f"state: {state}"] + \
        ([f"generated-from: delegated-engineering@{version}"] if version else [])
    return "\n".join(["---", *front, *rest])


def without_stamp(text: str) -> str:
    return re.sub(r"(?m)^generated-from: .*\n", "", text, count=1)


def first_difference(page: str, written: str) -> str:
    page_lines, written_lines = without_stamp(page).split("\n"), without_stamp(written).split("\n")
    at = next((i for i, (a, b) in enumerate(zip(page_lines, written_lines)) if a != b), min(len(page_lines), len(written_lines)))
    has, would = (f"`{lines[at]}`" if at < len(lines) else "nothing" for lines in (page_lines, written_lines))
    return f"first difference at line {at + 1}: the page has {has}, this release writes {would}"


def digest(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


def read_settings(path: Path, *, require_state: bool = True) -> ProjectSettings:
    settings: ProjectSettings = {"version": None, "state": None, "extensions": {}, "pages": {}}
    section = None
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        item = re.fullmatch(r"( *)([\w-]+):(?: +(.*?))? *", line)
        indent, key, value = item.groups() if item else (None, None, None)
        # see docs/adr/0005-per-project-cost-level.md
        if indent == "" and key == "cost":
            if value not in ("standard", "low") or key in settings:
                raise ValueError(f"{SETTINGS} line {number}: expected one cost: standard or low")
            settings["cost"], section = cast(Cost, value), None
        elif indent == "" and key in ("version", "state") and value:
            settings[cast(SettingValue, key)], section = value, None
        elif indent == "" and key in ("extensions", "pages") and value in (None, "{}"):
            section = cast(Literal["extensions", "pages"], key)
        elif indent and section and key in WORKFLOWS and value:
            settings[section][cast(str, key)] = value
        else:
            raise ValueError(f"{SETTINGS} line {number}: not a setting: {line.strip()}")
    if require_state and not settings["state"]:
        raise ValueError(f"{SETTINGS}: no `state:`")
    return settings


def project_cost(project: Path) -> Cost:
    path = project / SETTINGS
    if not path.exists():
        return "standard"
    return read_settings(path, require_state=False).get("cost", "standard")


def settings_from(pages: dict[str, Optional[str]]) -> ProjectSettings:
    states, extensions = {}, {}
    for workflow, text in pages.items():
        name = f"docs/{workflow}/README.md"
        if text is None:
            raise ValueError(f"{name}: missing, and there is no {SETTINGS} to write it from")
        front, _ = front_matter(text, name)
        states[workflow] = value_of(front, "state", name) or "$inline"
        listed = value_of(front, "extensions", name)
        if listed:
            extensions[workflow] = listed
    if len(set(states.values())) > 1:
        found = ", ".join(f"docs/{workflow}/README.md says {state}" for workflow, state in states.items())
        raise ValueError(f"the pages name different `state:` values and {SETTINGS} holds one: {found}")
    return {"version": None, "state": states[WORKFLOWS[0]], "extensions": extensions, "pages": {}}


def settings_text(version: str, state: Optional[str], extensions: dict[str, str],
                  pages: dict[str, str], cost: Optional[Cost] = None) -> str:
    lines = [f"version: {version}", f"state: {state}", "extensions:" if extensions else "extensions: {}"]
    if cost is not None:
        lines.insert(2, f"cost: {cost}")
    lines += [f"  {workflow}: {extensions[workflow]}" for workflow in WORKFLOWS if workflow in extensions]
    lines += ["pages:"] + [f"  {workflow}: {pages[workflow]}" for workflow in WORKFLOWS]
    return HEADER + "\n".join(lines) + "\n"


def pages_write(plugin_root: Path, args: list[str]) -> int:
    rest = [arg for arg in args if arg != "--force"]
    if len(rest) != 1 or rest[0].startswith("-"):
        raise ValueError("usage: de pages write <project>")
    project = Path(rest[0]).resolve()
    version: str = json.loads((plugin_root / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))["version"]
    paths = {workflow: project / "docs" / workflow / "README.md" for workflow in WORKFLOWS}
    settings_path = project / SETTINGS
    for path in (settings_path, *paths.values()):
        if not path.resolve().is_relative_to(project):
            raise ValueError(f"{path.relative_to(project)}: links outside the project")
    current: dict[str, Optional[str]] = {workflow: path.read_text(encoding="utf-8") if path.exists() else None
               for workflow, path in paths.items()}
    settings = read_settings(settings_path) if settings_path.exists() else settings_from(current)

    new, edited = {}, []
    for workflow in WORKFLOWS:
        template = (plugin_root / "workflows" / workflow / "workflow" / "README.md").read_text(encoding="utf-8")
        values = (template, settings["state"], settings["extensions"].get(workflow))
        new[workflow] = generate(*values, version)
        page = current[workflow]
        if page is None or page == new[workflow]:
            continue
        recorded = settings["pages"].get(workflow)
        if recorded:
            kept = digest(page) == recorded
        else:
            kept = without_stamp(page) == generate(*values, None)
        if not kept:
            edited.append((workflow, first_difference(page, new[workflow])))

    backup = None
    for workflow, found in edited:
        backup = backup or project / BACKUP / time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
        saved = backup / f"{workflow}.README.md"
        ignore = project / BACKUP / ".gitignore"
        if (project / BACKUP).is_symlink() or ignore.is_symlink() or not saved.resolve().is_relative_to(project):
            raise ValueError(f"{BACKUP}: is or holds a link; no page was written")
        saved.parent.mkdir(parents=True, exist_ok=True)
        saved.write_bytes(paths[workflow].read_bytes())
        ignore.write_text("*\n", encoding="utf-8")
        print(f"replaced docs/{workflow}/README.md; the old page is {saved.relative_to(project)}; {found}")

    changed = [workflow for workflow in WORKFLOWS if new[workflow] != current[workflow]]
    for workflow in changed:
        paths[workflow].parent.mkdir(parents=True, exist_ok=True)
        paths[workflow].write_bytes(new[workflow].encode())
        print(f"wrote docs/{workflow}/README.md")
    text = settings_text(version, settings["state"], settings["extensions"],
                         {workflow: digest(new[workflow]) for workflow in WORKFLOWS}, settings.get("cost"))
    wrote_settings = not settings_path.exists() or settings_path.read_text(encoding="utf-8") != text
    if wrote_settings:
        settings_path.write_bytes(text.encode())
        print(f"wrote {SETTINGS}")
    elif not changed:
        print("pages are up to date")
    if changed or wrote_settings:
        print(f"commit the workflow pages and {SETTINGS} on their own, before other work")
    return 0

#!/usr/bin/env python3
"""The commissioning check (ADR 0002): every workflow ships its engage skill and a skill for each dispatched stage.

  workflow_check.py [<root>]   exit 0 and `ok` when every `workflows/<name>/` under <root> (default: this repository)
                               holds the workflow page, the engage skill `skills/<name>/SKILL.md`, its `First officer:` hand-off line, a `Stage skills:`
                               line in it naming an existing skill for each dispatched stage, and a manifest entry for
                               its skills folder; exit 1 and one line per missing piece
"""
import json
import re
import sys
from os import PathLike
from pathlib import Path
from typing import Iterable, Optional, TypedDict, Union

SKILL = re.compile(r"delegated-engineering:([a-z0-9-]+)")
STAGE_SKILLS = re.compile(r"^Stage skills:[ \t]*(.*)$", re.M)


FrontmatterValue = Union[str, int, bool, None, list["FrontmatterValue"], dict[str, "FrontmatterValue"]]


class SkillManifest(TypedDict):
    skills: list[str]


def handoff(name: str) -> re.Pattern[str]:
    return re.compile(rf"^First officer: hand the orchestration of the project's `docs/{re.escape(name)}` workflow to "
                      r"`spacedock:first-officer`", re.M)


def scalar(text: str) -> FrontmatterValue:
    text = text.strip()
    if text[:1] == "'":
        quoted = re.match(r"'((?:[^']|'')*)'", text)
        if not quoted:
            raise ValueError(f"unclosed quote: {text}")
        return quoted.group(1).replace("''", "'")
    if text[:1] == '"':
        quoted = re.match(r'"((?:[^"\\]|\\.)*)"', text)
        if not quoted:
            raise ValueError(f"unclosed quote: {text}")
        return quoted.group(1).replace('\\"', '"')
    text = re.split(r"[ \t]#", text, maxsplit=1)[0].strip()
    if text.startswith("["):
        if not text.endswith("]"):
            raise ValueError(f"unclosed list: {text}")
        return [scalar(part) for part in text[1:-1].split(",") if part.strip()]
    if text in ("true", "false"):
        return text == "true"
    if re.fullmatch(r"-?\d+", text):
        return int(text)
    return text or None


def block(lines: list[tuple[int, str]], i: int, indent: int) -> tuple[FrontmatterValue, int]:
    """The value of the block of `lines` that starts at line i with this indent, and the line after it."""
    if lines[i][1].startswith("- ") or lines[i][1] == "-":
        items: list[FrontmatterValue] = []
        while i < len(lines) and lines[i][0] == indent and (lines[i][1].startswith("- ") or lines[i][1] == "-"):
            rest = lines[i][1][2:]
            if re.match(r"[\w.-]+:(\s|$)", rest):
                lines[i] = (indent + 2, rest)
                value, i = block(lines, i, indent + 2)
            else:
                value, i = scalar(rest), i + 1
            items.append(value)
        return items, i
    mapping: dict[str, FrontmatterValue] = {}
    while i < len(lines) and lines[i][0] == indent and not lines[i][1].startswith("- "):
        key, colon, rest = lines[i][1].partition(":")
        if not colon or rest[:1] not in ("", " ", "\t"):
            raise ValueError(f"not a key: {lines[i][1]}")
        i += 1
        if rest.strip() and not rest.strip().startswith("#"):
            mapping[key.strip()] = scalar(rest)
        elif i < len(lines) and (lines[i][0] > indent or (lines[i][0] == indent and lines[i][1].startswith("- "))):
            mapping[key.strip()], i = block(lines, i, lines[i][0])
        else:
            mapping[key.strip()] = None
    if i < len(lines) and lines[i][0] > indent:
        raise ValueError(f"unexpected indent: {lines[i][1]}")
    return mapping, i


def frontmatter(text: str) -> Optional[dict[str, FrontmatterValue]]:
    """The frontmatter as a dict, from the plain YAML subset the workflow pages and cards use (block mappings, block
    lists, one-line scalars and lists, comments); None when there is none or it cannot be read. No YAML library:
    the host's `python3` may have none."""
    match = re.match(r"---\n(.*?)\n---\n", text, re.S)
    if not match:
        return None
    lines = [(len(raw) - len(raw.lstrip(" ")), raw.strip()) for raw in match.group(1).splitlines()
             if raw.strip() and not raw.strip().startswith("#")]
    if not lines:
        return {}
    try:
        data, end = block(lines, 0, lines[0][0])
    except (ValueError, IndexError):
        return None
    return data if isinstance(data, dict) and end == len(lines) else None


def dispatched_stages(page: str) -> Optional[list[str]]:
    """Stage names whose own keys, or the stage defaults, set `fresh: true` or `worktree: true`."""
    front = frontmatter(page)
    stages = front.get("stages") if front else None
    if not isinstance(stages, dict) or not isinstance(states := stages.get("states"), list):
        return None
    defaults = value if isinstance(value := stages.get("defaults"), dict) else {}
    out = []
    for state in states:
        if not isinstance(state, dict) or state.get("terminal") is True or "name" not in state:
            continue
        if any(state.get(key, defaults.get(key)) is True for key in ("fresh", "worktree")):
            out.append(str(state["name"]))
    return out


def listed_skills(root: Path, listed: Iterable[str]) -> set[str]:
    """Skill names in the folders the plugin manifest lists: only those ship with the plugin."""
    return {p.parent.name for folder in listed for p in (root / folder).glob("*/SKILL.md")}


def check(root: Union[str, PathLike[str]]) -> list[str]:
    root = Path(root)
    problems = []
    try:
        manifest: SkillManifest = json.loads((root / ".claude-plugin/plugin.json").read_text())
        listed = {Path(s).as_posix().strip("./").rstrip("/") for s in manifest["skills"]}
    except (OSError, ValueError, KeyError) as error:
        return [f".claude-plugin/plugin.json: cannot read its skills list ({error})"]
    skills = listed_skills(root, listed)
    workflows = sorted(p for p in (root / "workflows").iterdir() if p.is_dir() and not p.name.startswith("_"))
    for folder in workflows:
        name = folder.name
        page_path = folder / "workflow/README.md"
        engage_path = folder / "skills" / name / "SKILL.md"
        if not page_path.is_file():
            problems.append(f"{name}: no workflow page workflows/{name}/workflow/README.md")
            continue
        if f"workflows/{name}/skills" not in listed:
            problems.append(f"{name}: workflows/{name}/skills/ is not listed in .claude-plugin/plugin.json")
        if not engage_path.is_file():
            problems.append(f"{name}: no engage skill workflows/{name}/skills/{name}/SKILL.md")
            continue
        engage = engage_path.read_text()
        if not handoff(name).search(engage):
            problems.append(f"{name}: the engage skill has no `First officer:` line handing `docs/{name}` to "
                            "`spacedock:first-officer`")
        line = STAGE_SKILLS.search(engage)
        stages = dispatched_stages(page_path.read_text())
        if stages is None:
            problems.append(f"{name}: the workflow page's frontmatter has no readable `stages:` with `states:`")
            continue
        if line is None:
            problems.append(f"{name}: the engage skill has no `Stage skills:` line")
            continue
        mapping = {}
        for part in line.group(1).split(","):
            words = part.split()
            found = SKILL.search(part)
            if words and found:
                mapping[words[0].strip("`")] = found.group(1)
        for stage, skill in mapping.items():
            if skill not in skills:
                problems.append(f"{name}: stage `{stage}` names delegated-engineering:{skill}, which is in no skills "
                                "folder the plugin manifest lists")
        if not mapping and not line.group(1).strip().lower().startswith("none"):
            problems.append(f"{name}: the `Stage skills:` line maps no stage and is not `none`")
        if line.group(1).strip().lower().startswith("none") and stages:
            problems.append(f"{name}: `Stage skills: none` but these stages are dispatched: {', '.join(stages)}")
            continue
        for stage in stages:
            skill = mapping.get(stage)
            if skill is None:
                problems.append(f"{name}: dispatched stage `{stage}` has no skill on the `Stage skills:` line")
            elif skill == name:
                problems.append(f"{name}: stage `{stage}` names the engage skill itself, not a stage skill")
    return problems


def main(argv: list[str]) -> int:
    root = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parent.parent
    problems = check(root)
    for line in problems:
        print(line)
    if not problems:
        print("ok")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))

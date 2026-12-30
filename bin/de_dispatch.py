import argparse
import json
import os
import re
import subprocess
from pathlib import Path
from typing import Literal, Optional, TypedDict, Union, cast

from de_pages import Cost, project_cost
from de_spacedock import binary as spacedock_binary

Level = Literal['simple', 'medium', 'complex']
Role = Literal['build', 'test', 'verify', 'review', 'fo', 'council', 'nightly']
Family = Literal['claude', 'codex', 'gemini']
Seat = tuple[str, str, Optional[str]]

LEVELS: tuple[Level, ...] = ('simple', 'medium', 'complex')
PROVIDERS: dict[Family, str] = {'claude': 'claude', 'codex': 'codex', 'gemini': 'antigravity'}


class DispatchOptions:
    task: Optional[str]
    project: Optional[Path]
    small_fix: bool
    level: Optional[Level]
    role: Role
    family: Optional[Family]
    after: Optional[Family]
    special: bool
    loose: bool
    model: Optional[str]
    reasoning: Optional[str]


DispatchSettings = TypedDict('DispatchSettings', {'modeId': str})
DispatchSettingsWithReasoning = TypedDict(
    'DispatchSettingsWithReasoning', {'thinkingOptionId': str, 'modeId': str})


class _DispatchResult(TypedDict):
    provider: str
    settings: Union[DispatchSettings, DispatchSettingsWithReasoning]


class DispatchResult(_DispatchResult, total=False):
    labels: dict[str, str]


class TaskStatus(TypedDict):
    status: str


# see docs/adr/0005-per-project-cost-level.md
def effective_level(level: Level, role: Role, cost: Cost, small_fix: bool = False) -> Level:
    if level == 'simple' or role == 'verify':
        return level
    if role in ('build', 'test'):
        return 'medium' if small_fix or cost == 'low' else level
    return LEVELS[LEVELS.index(level) - 1] if cost == 'low' else level


class Models:
    """One snapshot of the plugin's table and its two role-specific notes."""

    def __init__(self, path: Path) -> None:
        try:
            self.text = re.sub(r'<!--.*?-->', '', path.read_text(), flags=re.S)
        except OSError as error:
            raise ValueError(f'cannot read {path}: {error}') from error
        self.rows: dict[str, list[str]] = {}
        for line in self.text.splitlines():
            if not line.lstrip().startswith('|'):
                if self.rows:
                    break
                continue
            key, *cells = [cell.strip() for cell in line.strip()[1:].removesuffix('|').split('|')]
            key = key.lower()
            if not self.rows and key != 'seat':
                continue
            if re.fullmatch(r':?-+:?', key):
                continue
            if key in self.rows:
                raise ValueError(f'MODELS.md repeats {key}')
            self.rows[key] = cells
        self.headers = [cell.split()[0].lower() if cell else '' for cell in self.rows.get('seat', [])]
        if any(self.headers.count(family) != 1 for family in PROVIDERS):
            raise ValueError('MODELS.md needs one column each for Claude, Codex and Gemini')

    def cell(self, level: str, family: Family) -> Seat:
        key = level if level.startswith(('normal ', 'special ')) or level.endswith('first officer') else 'normal ' + level
        row = self.rows.get(key, [])
        index = self.headers.index(family)
        cell = row[index] if index < len(row) else ''
        if cell.startswith('= '):
            target = cell[2:]
            if target not in ('normal simple', 'normal medium', 'normal complex'):
                raise ValueError(f'MODELS.md: invalid alias {target!r}')
            return self.cell(target, family)
        match = re.fullmatch(r'([\w.-]+) at (\w+)(?: \(preferred\), [\w.-]+ at \w+)?', cell)
        if not match:
            raise ValueError(f'MODELS.md: missing or invalid {key} {family} cell: {cell!r}')
        no_reasoning = re.findall(r'`([\w.-]+)` has no reasoning options', self.text)
        reasoning = None if match.group(1) in no_reasoning else match.group(2)
        return PROVIDERS[family], match.group(1), reasoning

    def resolve(self, level: Optional[Level], family: Optional[Family], role: Role, *, cost: Cost = 'standard',
                small_fix: bool = False, loose: bool = False, model: Optional[str] = None,
                reasoning: Optional[str] = None, special: bool = False) -> Seat:
        if role == 'nightly':
            level, family = 'medium', 'claude'
        # The CLI requires both values outside nightly.
        level, family = cast(Level, level), cast(Family, family)
        if role == 'fo':
            row = 'special first officer' if special else 'first officer'
            seat = self.cell(row, family)
            if family == 'claude' and model:
                cell = self.rows[row][self.headers.index(family)]
                choices = cast(list[tuple[str, str]], re.findall(r'([\w.-]+) at (\w+)', cell))
                selected = next((pair for pair in choices if pair[0] == model), None)
                if selected:
                    seat = (PROVIDERS[family], *selected)
        else:
            level = effective_level(level, role, cost, small_fix)
            seat = self.cell(('special ' if special or role == 'council' else 'normal ') + level, family)
        if model is not None and model != seat[1]:
            raise ValueError(f'unlisted model for {role}: {model}')
        if reasoning is not None and reasoning != seat[2]:
            permitted = special or role in ('council', 'fo')
            alternatives = [self.cell(f'{kind} {level}', family)
                            for kind in ('normal', 'special') for level in LEVELS] if permitted else []
            if not any(candidate[1:] == (seat[1], reasoning) for candidate in alternatives):
                raise ValueError(f'unlisted reasoning for {role}: expected {seat[2]}')
            seat = (seat[0], seat[1], reasoning)
        return seat


def workflow_root(project: Path) -> Path:
    """Find the main checkout that owns a linked worktree's workflow state."""
    project = project.resolve()
    top = subprocess.run(['git', '-C', str(project), 'rev-parse', '--show-toplevel'],
                         capture_output=True, text=True)
    if top.returncode or Path(top.stdout.strip()).resolve() != project:
        return project
    common = subprocess.run(['git', '-C', str(project), 'rev-parse', '--git-common-dir'],
                            capture_output=True, text=True)
    if common.returncode:
        raise ValueError(f'cannot find git common directory: {common.stderr.strip()}')
    directory = Path(common.stdout.strip())
    if not directory.is_absolute():
        directory = project / directory
    directory = directory.resolve()
    return directory.parent if directory.name == '.git' else project


def command(plugin_root: Path, args: list[str]) -> int:
    parser = argparse.ArgumentParser(prog='de dispatch model')
    parser.add_argument('--task', help='task slug for a worker seat')
    parser.add_argument('--project', type=Path, help='project root (default: the current directory for nightly; otherwise the enclosing git worktree or the current directory)')
    parser.add_argument('--small-fix', action='store_true', help='later small build or test fix on a complex task')
    parser.add_argument('--level', choices=LEVELS)
    parser.add_argument('--role', required=True, choices=('build', 'test', 'verify', 'review', 'fo', 'council', 'nightly'))
    parser.add_argument('--family', choices=PROVIDERS)
    parser.add_argument('--after', choices=PROVIDERS)
    parser.add_argument('--special', action='store_true')
    parser.add_argument('--loose', action='store_true', help='use the row for loosely scoped build or test work')
    parser.add_argument('--model', help='require this model id or select the alternate Claude first officer')
    parser.add_argument('--reasoning', help='require this reasoning for the selected seat')
    options = DispatchOptions()
    parser.parse_args(args, namespace=options)
    if options.role in ('verify', 'review') and not options.after:
        parser.error('pass --after <family of the previous step>')
    worker = options.role in ('build', 'test', 'verify', 'review')
    if worker and not options.task:
        parser.error('worker roles require --task')
    if not worker and options.task is not None:
        parser.error('this role does not take --task')
    if options.role == 'nightly':
        if options.family or options.level or options.loose or options.after or options.special:
            parser.error('nightly takes no --level, --family, --after, --special or --loose')
    else:
        if not options.level:
            parser.error('supply --level')
        order: tuple[Family, ...] = ('claude', 'codex', 'gemini') if options.role == 'fo' else ('codex', 'claude', 'gemini')
        if options.after and options.family:
            if options.role not in ('verify', 'review'):
                parser.error('choose --after or --family')
            if options.family == options.after:
                parser.error('--family must differ from --after')
        if options.after and not options.family:
            options.family = next(f for f in order if f != options.after)
        elif not options.family:
            options.family = order[0]
    project = options.project
    if project is None and options.role == 'nightly':
        project = Path('.')
    if project is None:
        result = subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True)
        project = Path(result.stdout.strip()) if result.returncode == 0 else Path.cwd()
    cost = project_cost(project)
    models = Models(plugin_root / 'MODELS.md')
    provider, model, reasoning = models.resolve(
        options.level, options.family, options.role, cost=cost, small_fix=options.small_fix,
        loose=options.loose, model=options.model, reasoning=options.reasoning, special=options.special)
    settings = (DispatchSettings(modeId='auto') if reasoning is None
                else DispatchSettingsWithReasoning(thinkingOptionId=reasoning, modeId='auto'))
    output: DispatchResult = {'provider': f'{provider}/{model}', 'settings': settings}
    if worker:
        state_project = workflow_root(project)
        for name in ('dev', 'review', 'plan'):
            workflow = state_project / 'docs' / name
            if not workflow.is_dir():
                continue
            result = subprocess.run([spacedock_binary(), 'status', '--workflow-dir', str(workflow), '--where',
                                     f'slug={options.task}', '--fields', 'status', '--json'],
                                    capture_output=True, text=True)
            if result.returncode:
                raise ValueError(f'cannot query {workflow}: {result.stderr.strip() or result.stdout.strip() or f"spacedock exited {result.returncode} without a diagnostic"}')
            try:
                entities: list[TaskStatus] = json.loads(result.stdout)['entities']
                if entities:
                    if len(entities) != 1 or not isinstance(entities[0].get('status'), str) or not entities[0]['status']:
                        raise ValueError(f'invalid task status in {workflow}')
                    output['labels'] = {'task': cast(str, options.task), 'stage': entities[0]['status']}
                    break
            except (KeyError, TypeError, json.JSONDecodeError) as error:
                raise ValueError(f'invalid status output from {workflow}') from error
        else:
            raise ValueError(f'unknown task: {options.task}')
    print(json.dumps(output))
    return 0

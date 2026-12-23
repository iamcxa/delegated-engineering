import argparse
import json
import os
import re
import subprocess
from pathlib import Path

from de_pages import project_cost
from de_spacedock import binary as spacedock_binary

LEVELS = ('simple', 'medium', 'complex')
PROVIDERS = {'claude': 'claude', 'codex': 'codex', 'gemini': 'antigravity'}


# see docs/adr/0005-per-project-cost-level.md
def effective_level(level, role, cost, small_fix=False):
    if level == 'simple' or role == 'verify':
        return level
    if role in ('build', 'test'):
        return 'medium' if small_fix or cost == 'low' else level
    return LEVELS[LEVELS.index(level) - 1] if cost == 'low' else level


class Models:
    """One snapshot of the plugin's table and its two role-specific notes."""

    def __init__(self, path):
        try:
            self.text = re.sub(r'<!--.*?-->', '', path.read_text(), flags=re.S)
        except OSError as error:
            raise ValueError(f'cannot read {path}: {error}') from error
        self.rows = {}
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

    def cell(self, level, family):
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

    def resolve(self, level, family, role, *, cost='standard', small_fix=False, loose=False,
                model=None, reasoning=None, override=None, special=False):
        if role == 'nightly':
            level, family = self.nightly(override)
        if role == 'fo':
            row = 'special first officer' if special else 'first officer'
            seat = self.cell(row, family)
            if family == 'claude' and model:
                cell = self.rows[row][self.headers.index(family)]
                choices = re.findall(r'([\w.-]+) at (\w+)', cell)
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

    def nightly(self, override):
        if override is None:
            return 'medium', 'claude'
        provider, _, model = override.partition('/')
        for family, route in PROVIDERS.items():
            if provider != route:
                continue
            matches = {level: self.cell(level, family) for level in LEVELS}
            matches = {level: seat for level, seat in matches.items() if seat[1] == model}
            # A provider/model alone cannot distinguish two reasoning levels.
            if 'medium' in matches:
                return 'medium', family
            if len(set(matches.values())) == 1:
                return next(iter(matches)), family
        raise ValueError(f'{override!r} does not identify a nightly cell in MODELS.md')


def workflow_root(project):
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


def command(plugin_root, args):
    parser = argparse.ArgumentParser(prog='de dispatch model')
    parser.add_argument('--task', help='task slug for a worker seat')
    parser.add_argument('--project', type=Path, help='project root (default: DE_NIGHTLY_PROJECT or the current directory for nightly; otherwise the enclosing git worktree or the current directory)')
    parser.add_argument('--small-fix', action='store_true', help='later small build or test fix on a complex task')
    parser.add_argument('--level', choices=LEVELS)
    parser.add_argument('--role', required=True, choices=('build', 'test', 'verify', 'review', 'fo', 'council', 'nightly'))
    parser.add_argument('--family', choices=PROVIDERS)
    parser.add_argument('--after', choices=PROVIDERS)
    parser.add_argument('--special', action='store_true')
    parser.add_argument('--loose', action='store_true', help='use the row for loosely scoped build or test work')
    parser.add_argument('--model', help='require this model id or select the alternate Claude first officer')
    parser.add_argument('--reasoning', help='require this reasoning for the selected seat')
    parser.add_argument('--override', help='nightly provider/model from the table')
    options = parser.parse_args(args)
    if options.role in ('verify', 'review') and not options.after:
        parser.error('pass --after <family of the previous step>')
    worker = options.role in ('build', 'test', 'verify', 'review')
    if worker and not options.task:
        parser.error('worker roles require --task')
    if not worker and options.task is not None:
        parser.error('this role does not take --task')
    if options.role == 'nightly':
        if options.family or options.level or options.loose or options.after or options.special:
            parser.error('nightly takes --override instead of --level, --family, --after, --special or --loose')
    else:
        if not options.level or options.override is not None:
            parser.error('supply --level without --override')
        order = ('claude', 'codex', 'gemini') if options.role == 'fo' else ('codex', 'claude', 'gemini')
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
        project = Path(os.environ.get('DE_NIGHTLY_PROJECT') or '.')
    if project is None:
        result = subprocess.run(['git', 'rev-parse', '--show-toplevel'], capture_output=True, text=True)
        project = Path(result.stdout.strip()) if result.returncode == 0 else Path.cwd()
    cost = project_cost(project)
    models = Models(plugin_root / 'MODELS.md')
    provider, model, reasoning = models.resolve(
        options.level, options.family, options.role, cost=cost, small_fix=options.small_fix,
        loose=options.loose, model=options.model, reasoning=options.reasoning, override=options.override, special=options.special)
    output = {'provider': f'{provider}/{model}', 'settings': {'thinkingOptionId': reasoning, 'modeId': 'auto'}}
    if reasoning is None:
        del output['settings']['thinkingOptionId']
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
                entities = json.loads(result.stdout)['entities']
                if entities:
                    if len(entities) != 1 or not isinstance(entities[0].get('status'), str) or not entities[0]['status']:
                        raise ValueError(f'invalid task status in {workflow}')
                    output['labels'] = {'task': options.task, 'stage': entities[0]['status']}
                    break
            except (KeyError, TypeError, json.JSONDecodeError) as error:
                raise ValueError(f'invalid status output from {workflow}') from error
        else:
            raise ValueError(f'unknown task: {options.task}')
    print(json.dumps(output))
    return 0

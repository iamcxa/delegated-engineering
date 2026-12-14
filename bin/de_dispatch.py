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
            if not self.rows and key != 'level':
                continue
            if re.fullmatch(r':?-+:?', key):
                continue
            if key in self.rows:
                raise ValueError(f'MODELS.md repeats {key}')
            self.rows[key] = cells
        self.headers = [cell.split()[0].lower() if cell else '' for cell in self.rows.get('level', [])]
        if any(self.headers.count(family) != 1 for family in PROVIDERS):
            raise ValueError('MODELS.md needs one column each for Claude, Codex and Gemini')

    def cell(self, level, family):
        row = self.rows.get(level, [])
        index = self.headers.index(family)
        cell = row[index] if index < len(row) else ''
        match = re.fullmatch(r'`?([\w.-]+)`?[ \t]+at[ \t]+(\w+)', cell)
        if not match:
            raise ValueError(f'MODELS.md: missing or invalid {level} {family} cell: {cell!r}')
        return PROVIDERS[family], *match.groups()

    def note(self, prefix, count):
        lines = [line for line in self.text.splitlines() if line.startswith(prefix)]
        pairs = re.findall(r'`([\w.-]+) at (\w+)`', lines[0]) if len(lines) == 1 else []
        if len(pairs) != count:
            raise ValueError(f'MODELS.md: missing or ambiguous seats in {prefix}')
        return pairs

    def resolve(self, level, family, role, *, cost='standard', small_fix=False, loose=False,
                model=None, reasoning=None, override=None):
        if role == 'nightly':
            level, family = self.nightly(override)
        level = effective_level(level, role, cost, small_fix)
        if role == 'fo':
            # Preferred Claude, Codex, Gemini, then the optional Claude upgrade.
            seats = self.note("- The first officer's seat", 4)
            claude, codex, gemini, upgrade = seats
            pair = {'claude': claude, 'codex': codex, 'gemini': gemini}[family]
            if family == 'claude' and model == upgrade[0]:
                pair = upgrade
            seat = (PROVIDERS[family], *pair)
        elif level == 'medium' and family == 'codex' and role in ('build', 'test') and not loose:
            pair, = self.note('- At `medium`, dispatch a Codex build', 1)
            seat = (PROVIDERS[family], *pair)
        else:
            seat = self.cell(level, family)
        if ((model is not None and model != seat[1])
                or (reasoning is not None and reasoning != seat[2])):
            raise ValueError(f'unlisted selection for {role}: expected {seat[1]} at {seat[2]}')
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
    parser.add_argument('--loose', action='store_true', help='use the row for loosely scoped build or test work')
    parser.add_argument('--model', help='require this model id or select the alternate Claude first officer')
    parser.add_argument('--reasoning', help='require this reasoning for the selected seat')
    parser.add_argument('--override', help='nightly provider/model from the table')
    options = parser.parse_args(args)
    worker = options.role in ('build', 'test', 'verify', 'review')
    if worker and not options.task:
        parser.error('worker roles require --task')
    if not worker and options.task is not None:
        parser.error('this role does not take --task')
    if options.role == 'nightly':
        if options.family or options.level or options.loose:
            parser.error('nightly takes --override instead of --level, --family or --loose')
    else:
        if not options.family or not options.level or options.override is not None:
            parser.error('supply --family and --level without --override')
        if options.role == 'council' and options.level == 'simple':
            parser.error('council seats use the medium and complex rows')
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
        loose=options.loose, model=options.model, reasoning=options.reasoning, override=options.override)
    output = {'provider': f'{provider}/{model}', 'settings': {'thinkingOptionId': reasoning, 'modeId': 'auto'}}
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

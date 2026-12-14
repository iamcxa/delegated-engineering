"""Prepare independent projects and launch an evaluation first officer per arm."""
import argparse
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path


def parse_arm(value):
    match = re.fullmatch(r'(normal|low)(?:,fo=([\w.-]+)-(low|medium|high|xhigh))?', value)
    if not match:
        raise ValueError(f'invalid arm: {value}')
    return match.groups()


def seat(root, project, model, reasoning):
    base = [str(root / 'bin/de'), 'dispatch', 'model', '--project', str(project),
            '--level', 'medium', '--role', 'fo']
    if model is None:
        return json.loads(subprocess.check_output(base + ['--family', 'claude'], text=True))
    for family in ('claude', 'codex', 'gemini'):
        result = subprocess.run(base + ['--family', family, '--model', model,
                                       '--reasoning', reasoning], text=True, capture_output=True)
        if result.returncode == 0:
            return json.loads(result.stdout)
    raise ValueError(f'unlisted first officer seat: {model} at {reasoning}')


def run_eval(root, args):
    parser = argparse.ArgumentParser(prog='de eval run')
    parser.add_argument('case', type=Path)
    parser.add_argument('--arm', action='append', required=True)
    options = parser.parse_args(args)
    arms = [parse_arm(value) for value in options.arm]
    if len(set(options.arm)) != len(options.arm):
        raise ValueError('duplicate arms')
    case = options.case.resolve(strict=True)
    if not all((case / path).is_file() for path in ('environment/setup.sh', 'instruction.md', 'tests/test.sh')):
        raise ValueError('case needs environment/setup.sh, instruction.md and tests/test.sh')
    run = Path(tempfile.mkdtemp(prefix='de-eval-', dir=Path.cwd())).resolve()
    shutil.copytree(case, run / 'case')
    manifest = {'case': 'case', 'arms': {}}
    manifest_path = run / 'run.json'
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Run: {run}', flush=True)
    for index, (cost, model, reasoning) in enumerate(arms, 1):
        name = f'arm-{index}'
        folder = run / name
        project = folder / 'project'
        folder.mkdir()
        subprocess.run(['bash', str(run / 'case/environment/setup.sh'), str(root), str(project)], check=True)
        config = project / '.delegated-engineering.yaml'
        contents = config.read_text() if config.exists() else ''
        contents = re.sub(r'(?m)^cost:.*\n?', '', contents)
        config.write_text(contents.rstrip() + '\ncost: ' + ('standard' if cost == 'normal' else 'low') + '\n')
        selection = seat(root, project, model, reasoning)
        ledger = folder / 'ledger.jsonl'
        ledger.touch()
        brief = folder / 'brief.md'
        brief.write_text('You are the first officer for this evaluation. Work only in your project.\n'
                         f'Record every participant and relevant event in {ledger}. '
                         'Use de dispatch model with this project for each seat.\n\n'
                         + (run / 'case/instruction.md').read_text())
        manifest['arms'][name] = {'ledger': str(ledger.relative_to(run)),
                                  'project': str(project.relative_to(run)), 'arm': options.arm[index - 1]}
        manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
        settings = selection['settings']
        result = subprocess.run(['paseo', 'run', '--no-wait', '--new-workspace', 'local',
                                 '--cwd', str(project), '--provider', selection['provider'],
                                 '--thinking', settings['thinkingOptionId'], '--mode', settings['modeId'],
                                 '--title', f'eval {name}', '--quiet', brief.read_text()],
                                check=True, text=True, capture_output=True)
        agent = result.stdout.strip()
        if not re.fullmatch(r'[\w-]+', agent):
            raise ValueError(f'cannot identify launched agent for {name}: {agent!r}')
        with ledger.open('a') as stream:
            stream.write(json.dumps({'event': 'dispatch', 'seat': 'fo', 'agentId': agent}) + '\n')
    return 0

"""Prepare independent projects and launch an evaluation first officer per arm."""
import argparse
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Literal, Optional, Protocol, Sequence, TypedDict, cast

THINKING_OPTIONS: Literal["thinkingOptionIds"] = "thinkingOptionIds"
ModelRow = TypedDict("ModelRow", {"id": str, "thinkingOptionIds": list[str]}, total=False)
SeatSettings = TypedDict("SeatSettings", {"modeId": str, "thinkingOptionId": str})
Seat = TypedDict("Seat", {"provider": str, "settings": SeatSettings})
ManifestArm = TypedDict("ManifestArm", {"ledger": str, "project": str, "arm": str})
Manifest = TypedDict("Manifest", {"case": str, "arms": dict[str, ManifestArm]})
DispatchEntry = TypedDict("DispatchEntry", {"event": str, "seat": str, "agentId": str})


class RunOptions(Protocol):
    case: Path
    arm: list[str]


def parse_arm(value: str) -> tuple[str, Optional[str], Optional[str]]:
    match = re.fullmatch(r'(normal|low)(?:,fo=([^,\s]+)-([\w.]+))?', value)
    if not match:
        raise ValueError(f'invalid arm: {value}')
    return match[1], cast(Optional[str], match[2]), cast(Optional[str], match[3])


def override_seat(model: str, reasoning: str) -> Seat:
    matches: list[tuple[str, ModelRow]] = []
    for provider in ('claude', 'codex', 'antigravity'):
        if model in ('sonnet', 'opus', 'haiku') and provider != 'claude':
            continue
        result = subprocess.run(['paseo', 'provider', 'models', provider, '--thinking', '--json'],
                                text=True, capture_output=True)
        if result.returncode:
            raise ValueError(f'cannot list {provider} models: {result.stderr.strip() or result.stdout.strip()}')
        rows: list[ModelRow] = json.loads(result.stdout)
        if model in ('sonnet', 'opus', 'haiku'):
            candidates = [row for row in rows if re.fullmatch(rf'claude-{model}-\d+(?:-\d+)*', row['id'])]
            candidates.sort(key=lambda row: tuple(int(n) for n in row['id'].split('-')[2:]), reverse=True)
            rows = candidates[:1]
        matches.extend((provider, row) for row in rows if row['id'] == model or model in ('sonnet', 'opus', 'haiku'))
        if matches:
            break
    if not matches:
        raise ValueError(f'model not listed by Paseo: {model}')
    provider, row = matches[0]
    if reasoning not in row.get(THINKING_OPTIONS, []):
        raise ValueError(f'reasoning {reasoning} not listed for {row["id"]}')
    return {'provider': f'{provider}/{row["id"]}', 'settings': {'thinkingOptionId': reasoning, 'modeId': 'auto'}}


def seat(root: Path, project: Path) -> Seat:
    base = [str(root / 'bin/de'), 'dispatch', 'model', '--project', str(project),
            '--level', 'medium', '--role', 'fo']
    return cast(Seat, json.loads(subprocess.check_output(base + ['--family', 'claude'], text=True)))


def run_eval(root: Path, args: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(prog='de eval run')
    parser.add_argument('case', type=Path)
    parser.add_argument('--arm', action='append', required=True)
    options = cast(RunOptions, parser.parse_args(args))
    arms = [parse_arm(value) for value in options.arm]
    if len(set(options.arm)) != len(options.arm):
        raise ValueError('duplicate arms')
    case = options.case.resolve(strict=True)
    if not all((case / path).is_file() for path in ('environment/setup.sh', 'instruction.md', 'tests/test.sh')):
        raise ValueError('case needs environment/setup.sh, instruction.md and tests/test.sh')
    overrides = [override_seat(model, cast(str, reasoning)) if model else None for _, model, reasoning in arms]
    if case == Path.cwd().resolve() or case in Path.cwd().resolve().parents:
        raise ValueError('run from outside the case directory')
    run = Path(tempfile.mkdtemp(prefix='de-eval-', dir=Path.cwd())).resolve()
    shutil.copytree(case, run / 'case')
    manifest: Manifest = {'case': 'case', 'arms': {}}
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
        selection = overrides[index - 1] or seat(root, project)
        ledger = folder / 'ledger.jsonl'
        ledger.touch()
        brief = folder / 'brief.md'
        brief.write_text('You are the first officer for this evaluation. Work only in your arm folder.\n'
                         'Deny any permission request outside reading, testing, building or committing inside your arm folder, with a short reason.\n'
                         f'Append one JSON object per line to {ledger}; never write prose lines. '
                         'For each participant record {"event":"dispatch","seat":"build|verify|review|fo","agentId":"<Paseo agent id>"}; '
                         'use the actual seat name, not the alternatives. Record verdicts with event="verdict", seat and note. '
                         'Record human or permission waits with event="human_wait" or "permission_wait", agentId, and t as an ISO 8601 timestamp; '
                         'permission and intervention events may also include effective and note. '
                         'The launcher records your own dispatch. Use de dispatch model with this project for each worker seat.\n\n'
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
            entry: DispatchEntry = {'event': 'dispatch', 'seat': 'fo', 'agentId': agent}
            stream.write(json.dumps(entry) + '\n')
    return 0

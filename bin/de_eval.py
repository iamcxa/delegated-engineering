import json
import subprocess
import tempfile
from pathlib import Path


def check_eval(plugin_root, args):
    name = Path(args[0]).name if args else ''
    detail = 'cannot read case or project'
    code = 2
    if len(args) == 2:
        try:
            case = Path(args[0]).resolve(strict=True)
            name = case.name
            test = case / 'tests' / 'test.sh'
            project = Path(args[1]).resolve(strict=True)
            if not test.is_file() or not project.is_dir():
                raise OSError(detail)
            import os
            with tempfile.TemporaryDirectory() as reward:
                env = dict(os.environ, REWARD_DIR=reward)
                result = subprocess.run(['bash', str(test)], cwd=project, env=env, capture_output=True)
                value = (Path(reward) / 'reward.txt').read_text().strip()
                if result.returncode or value not in ('0', '1'):
                    raise ValueError('verifier failed or returned invalid reward')
                code = 0 if value == '1' else 1
                detail = 'card found' if code == 0 else 'card not found'
        except (OSError, ValueError, RuntimeError) as exc:
            detail = str(exc)
    print(json.dumps({'case': name, 'pass': code == 0, 'detail': detail}))
    return code

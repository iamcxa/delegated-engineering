"""Build from committed HEAD. Print a portable Core pin and bind a local Paseo adapter."""
import argparse
import json
from pathlib import Path
import runpy
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def build(out, binding_path=None):
    revision = git('rev-parse', 'HEAD').decode().strip()

    def source(path):
        return git('show', f'{revision}:{path}')

    if source('scripts/package_entry.py') != Path(__file__).read_bytes():
        raise ValueError('use the builder at the selected commit')
    version = json.loads(source('.claude-plugin/plugin.json'))['version'] + '+' + revision
    core = out / 'core'
    out.mkdir(mode=0o700)
    core.mkdir()
    resolver = core / 'resolve.py'
    resolver.write_bytes(source('src/core/entry/resolve.py'))
    entry = runpy.run_path(str(resolver))
    digest = entry['digest']
    files = {'resolve.py': digest(resolver.read_bytes())}
    brief = core / 'commitments.py'
    brief.write_bytes(source('src/core/commitments.py'))
    files[brief.name] = digest(brief.read_bytes())
    for path in ['PROTOCOL.md', *entry['SKILLS'].values()]:
        data = source(path)
        dest = core / path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        files[path] = digest(data)
    manifest = json.dumps(dict(version=version, files=files), sort_keys=True).encode()
    (core / 'manifest.json').write_bytes(manifest)
    pin = dict(version=version, sha256=digest(manifest))
    prompts = {role: entry['resolve'](core, pin['sha256'], role)['sha256']
               for role in entry['ROLES']}

    # Paseo bundles server files without their original directory. Bind the trusted
    # absolute package path here, never from a project or an agent request.
    plugin = out / 'plugin'
    (plugin / 'server').mkdir(parents=True)
    (plugin / 'server/adapter.ts').write_bytes(source('paseo-plugin/entry/adapter.ts'))
    (plugin / 'paseo-plugin.json').write_bytes(source('paseo-plugin/entry/paseo-plugin.json'))
    policy = dict(**pin, core=str(core), receipts=str(out / 'receipts.ndjson'),
                  resolver=files['resolve.py'], prompts=prompts)
    if binding_path is not None:
        load_binding = runpy.run_path(str(brief))['load_binding']
        path, binding, binding_pin = load_binding(binding_path)
        if out.is_relative_to(Path(binding['project_root'])):
            raise ValueError('bound adapter must live outside the project')
        policy['brief'] = dict(path=str(path), sha256=binding_pin,
                               implementation=files[brief.name], agentId=binding['agent_id'],
                               projectRoot=binding['project_root'])
        pin['binding_sha256'] = binding_pin
    (plugin / 'index.server.ts').write_text(
        "import { register } from './server/adapter.ts';\n"
        "export default function contribute(server: Parameters<typeof register>[0]) {\n"
        f"  return register(server, {json.dumps(policy)});\n}}\n", encoding='utf-8')
    return pin


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('destination', type=Path)
    parser.add_argument('--binding', type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(build(args.destination.resolve(), args.binding)))
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as exc:
        sys.exit(f'Cannot package committed DE entry in a new directory: {exc}')

import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import { z } from 'zod';
import contribute from '../index.server.ts';
import { councilCard } from '../shared/council.ts';

export const pluginFolder = fileURLToPath(new URL('..', import.meta.url));
export const de = join(pluginFolder, '..', 'bin', 'de');

const fakePaseo = `#!/usr/bin/env python3
import json, os, sys
if sys.argv[1:3] == ['plugin', 'ls']:
    print(json.dumps([{'path': os.environ['FLEET_TEST_PLUGIN'], 'enabled': True}]))
else:
    print(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'agents.json')).read())
`;
const fakeGh = `#!/usr/bin/env python3
import json, os, sys
said = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'prs.json'))).get(sys.argv[3])
if said is None:
    sys.exit(1)
print(json.dumps(said))
`;

// The daemon's plugin list, the agent list and gh are the three things outside the repository the Fleet tabs reach.
export async function fleetTools(t: TestContext, agents: unknown[] = [], prs: Record<string, unknown> = {}) {
  const bin = await realpath(await mkdtemp(join(tmpdir(), 'fleet-tools-')));
  t.after(() => rm(bin, { recursive: true, force: true }));
  await writeFile(join(bin, 'paseo'), fakePaseo, { mode: 0o700 });
  await writeFile(join(bin, 'gh'), fakeGh, { mode: 0o700 });
  await writeFile(join(bin, 'agents.json'), JSON.stringify(agents));
  await writeFile(join(bin, 'prs.json'), JSON.stringify(prs));
  setEnv(t, { PATH: bin + ':' + process.env.PATH, PASEO_CLI: join(bin, 'paseo'), FLEET_TEST_PLUGIN: pluginFolder });
  return bin;
}

export function setEnv(t: TestContext, values: Record<string, string | undefined>) {
  const before = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

export function endpoint(roots: string[]) {
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  contribute({
    handle: (contract: unknown, fn: (input: object, context: object) => Promise<unknown>) => handlers.set(contract, fn),
  } as unknown as PluginServerContext);
  const entries = roots.map((root, index) => ({ id: 'ws' + index, projectRootPath: root }));
  const context = { paseo: { workspaces: { list: async () => ({ entries }) } } };
  return <T>(contract: { output: { parse(value: unknown): T } }, input: object = { workspaceId: 'ws0' }) =>
    handlers.get(contract)!(input, context).then(value => contract.output.parse(value));
}

const page = [
  '---',
  'entity-type: demo',
  'id-style: slug',
  'trunk: main',
  'stages:',
  '  states:',
  '    - name: intake',
  '      initial: true',
  '    - name: build',
  '    - name: done',
  '      terminal: true',
  '---',
  '',
].join('\n');

// A project with one `dev` workflow; each card is committed `quiet` minutes before now, and `tree` gives it a worktree at that commit.
export async function project(
  t: TestContext,
  cards: { slug: string; stage: string; quiet: number; fields?: string[]; tree?: true }[],
) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'fleet-project-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (when: number, ...args: string[]) => {
    const time = new Date(Date.now() - when * 60_000).toISOString();
    return execFileSync(
      'git',
      ['-C', root, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.test', '-c', 'commit.gpgsign=false', ...args],
      { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: time, GIT_COMMITTER_DATE: time } },
    );
  };
  git(0, 'init', '-q', '-b', 'main');
  await mkdir(join(root, 'docs', 'dev'), { recursive: true });
  await writeFile(join(root, 'docs', 'dev', 'README.md'), page);
  git(999, 'add', '.');
  git(999, 'commit', '-q', '-m', 'Workflow');
  for (const card of [...cards].sort((a, b) => b.quiet - a.quiet)) {
    await writeFile(
      join(root, 'docs', 'dev', card.slug + '.md'),
      [
        '---',
        `status: ${card.stage}`,
        ...(card.fields ?? []),
        ...(card.tree ? [`worktree: trees/${card.slug}`] : []),
        '---',
        '',
      ].join('\n'),
    );
    git(card.quiet, 'add', 'docs');
    git(card.quiet, 'commit', '-q', '-m', card.slug);
    if (card.tree) git(0, 'worktree', 'add', '-q', '--detach', join(root, 'trees', card.slug));
  }
  return root;
}

export async function watcherState(t: TestContext, watched: string[], files: Record<string, unknown> = {}) {
  const state = await realpath(await mkdtemp(join(tmpdir(), 'fleet-state-')));
  t.after(() => rm(state, { recursive: true, force: true }));
  const all: Record<string, unknown> = {
    'config/projects.json': watched.map(root => ({
      root,
      notify: 'notifyagent',
      workflows: [join(root, 'docs', 'dev')],
    })),
    ...files,
  };
  await writeFile(join(state, '.watcher-preview'), 'synthetic\n');
  for (const [name, value] of Object.entries(all)) {
    await mkdir(dirname(join(state, name)), { recursive: true });
    await writeFile(join(state, name), JSON.stringify(value));
  }
  setEnv(t, { WATCHER_PREVIEW_FIXTURES: state });
  return state;
}

const councilListing = z.object({ adopted: z.boolean(), unreadable: z.number().int(), cards: z.array(councilCard) });

export async function councilRead(root: string) {
  return councilListing.parse(
    JSON.parse(
      execFileSync('python3', ['-I', join(pluginFolder, '..', 'bin', 'timeline.py'), root, '--council', '--json'], {
        encoding: 'utf8',
      }),
    ),
  );
}

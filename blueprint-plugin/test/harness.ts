import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import type { Machine } from '../server/cards.ts';

export const tool = fileURLToPath(new URL('../../product-map/cli/blueprint.mjs', import.meta.url));

// BLUEPRINT_TEST_SCRATCH names the folder the scratch HOME, map and worktrees are made under.
const base = process.env.BLUEPRINT_TEST_SCRATCH ?? tmpdir();
mkdirSync(base, { recursive: true });
export const scratch = realpathSync(mkdtempSync(join(base, 'blueprint-plugin-test-')));
after(() => rmSync(scratch, { recursive: true, force: true }));

// Stands in for the Progress command: the same run file, in the same place, with the lines the Blueprint command reads.
const standIn = `
const { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { basename, join } = require('node:path')
const argv = process.argv.slice(2)
const name = argv[0] === 'start' ? 'start' : argv.slice(0, 2).join(' ')
const args = argv.slice(name === 'start' ? 1 : 2)
const flags = {}
const words = []
for (let i = 0, literal = false; i < args.length; i++) {
  if (!literal && args[i] === '--') literal = true
  else if (!literal && args[i].startsWith('--')) {
    const [key, ...value] = args[i].slice(2).split('=')
    ;(flags[key] ??= []).push(value.length ? value.join('=') : args[++i])
  } else words.push(args[i])
}
const root = realpathSync(process.cwd())
const dir = join(process.env.HOME, '.local/state/paseo-progress', basename(root) + '-' + createHash('sha1').update(root).digest('hex').slice(0, 8))
mkdirSync(dir, { recursive: true })
const file = join(dir, 'progress.jsonl')
const events = existsSync(file) ? readFileSync(file, 'utf8').split('\\n').filter(Boolean).map(JSON.parse) : []
const run = events.slice(Math.max(events.findLastIndex((e) => e.type === 'run.start'), 0))
const count = (type, prefix, pad, among = run) => prefix + String(among.filter((e) => e.type === type).length + 1).padStart(pad, '0')
const write = (event, said) => { appendFileSync(file, JSON.stringify({ v: 1, ts: new Date().toISOString(), ws: process.env.PASEO_WORKSPACE_ID, by: process.env.PASEO_AGENT_ID, ...event }) + '\\n'); console.log(said) }
if (name === 'start') write({ type: 'run.start', title: words[0] }, 'Started run: ' + words[0])
else if (name === 'ticket add') {
  const id = count('ticket.add', 'T', 2)
  write({ type: 'ticket.add', id, title: words[0], estimateMin: Number(flags.estimate[0]), source: flags.source && { path: flags.source[0] } }, 'Added ' + id + ': ' + words[0])
} else if (name === 'question ask') {
  const id = count('question.ask', 'Q', 0, events)
  const options = (flags.option ?? []).map((o) => ({ letter: o[0], label: o.slice(2).split('|')[0].trim() }))
  write({ type: 'question.ask', id, title: words[0], question: words[1], options, recommend: flags.recommend[0], ticket: flags.ticket[0] }, 'Asked ' + id + ' (' + words[0] + '). Stop.')
} else if (name === 'ticket update') write({ type: 'ticket.update', id: words[0], status: flags.status[0], note: flags.note?.[0] }, 'Updated ' + words[0])
else if (name === 'question answer') {
  if (!events.some((e) => e.type === 'question.ask' && e.id === words[0])) { console.log('No question ' + words[0]); process.exit(1) }
  write({ type: 'question.answer', id: words[0], choice: words[1], words: flags.words?.[0] }, 'Answered ' + words[0])
} else { console.log('Unknown command: ' + name); process.exit(1) }
`;

const bin = join(scratch, 'bin');
export const home = join(scratch, 'home');
mkdirSync(bin);
mkdirSync(home);
// PASEO_PROGRESS_PLUGIN_DIR runs these cases against an installed Progress plugin instead of the stand-in.
const installed = process.env.PASEO_PROGRESS_PLUGIN_DIR;
const command = installed ? join(installed, 'dist', 'server', 'cli.js') : join(scratch, 'stand-in.cjs');
if (!installed) writeFileSync(command, standIn);
writeFileSync(join(bin, 'paseo-progress'), `#!/bin/sh\nexec "${process.execPath}" "${command}" "$@"\n`);
chmodSync(join(bin, 'paseo-progress'), 0o755);
export const path = `${bin}${delimiter}${process.env.PATH}`;

export function makeMap(file: string, ids = ['card-a', 'card-b', 'card-c']) {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, JSON.stringify({
    title: 'Fixture map',
    cards: ids.map(id => ({ id, text: `Card ${id.at(-1)!.toUpperCase()}`, state: null })),
    placements: ids.map((card, index) => ({ board: 'star', card, rank: index + 1 })),
  }));
  return file;
}
export const map = makeMap(join(scratch, 'map.json'));

let trees = 0;
export function worktree() {
  const dir = join(scratch, `tree-${trees++}`);
  mkdirSync(join(dir, '.git'), { recursive: true });
  mkdirSync(join(dir, 'sub'));
  return dir;
}

export const workspace = 'wks_0123456789abcdef';

// The Blueprint command as an agent runs it, with only what it reads, so nothing of the agent running the tests leaks in.
export function cli(cwd: string, agent: string | undefined, args: string[], mapFile = map) {
  const env = { HOME: home, PATH: path, PASEO_WORKSPACE_ID: workspace, ...(agent ? { PASEO_AGENT_ID: agent } : {}) };
  const result = spawnSync(process.execPath, [tool, '--map', mapFile, ...args], { cwd, env, encoding: 'utf8', timeout: 20000 });
  let out: Record<string, any> | undefined;
  try { out = JSON.parse(result.stdout); } catch { out = undefined; }
  return { code: result.status, out };
}

export function progress(cwd: string, args: string[]) {
  return spawnSync('paseo-progress', args, { cwd, env: { HOME: home, PATH: path, PASEO_WORKSPACE_ID: workspace }, encoding: 'utf8' });
}

export function events(cwd: string): Record<string, any>[] {
  const folder = join(home, '.local/state/paseo-progress');
  const name = readdirSync(folder).find(entry => entry.startsWith(`${cwd.split('/').at(-1)}-`));
  return name ? readFileSync(join(folder, name, 'progress.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
}

export const bindingFile = (agent: string) => join(home, '.local/state/blueprint/bindings', `${agent}.json`);

type Agent = { cwd: string; workspaceId?: string; metadata?: Record<string, unknown> };

// The plugin's server with a daemon that knows the given agents and keeps each metadata patch it is sent.
export function server(agents: Record<string, Agent>, mapPath = map) {
  const handlers = new Map<unknown, (input: any, context: object) => Promise<any>>();
  const hooks = new Map<string, (payload: any, context: object) => Promise<unknown>>();
  const patches: { id: string; patch: Record<string, unknown> }[] = [];
  const machine: Machine = { home, path, tool: async () => tool, mapPath: async () => mapPath };
  contribute({
    handle: (contract: unknown, fn: (input: any, context: object) => Promise<any>) => handlers.set(contract, fn),
    addHook: (name: string, fn: (payload: any, context: object) => Promise<unknown>) => hooks.set(name, fn),
  } as unknown as PluginServerContext, machine);
  const paseo = {
    agents: {
      ref: (id: string) => ({
        refresh: async () => (agents[id] ? { agent: { id, workspaceId: workspace, ...agents[id] } } : null),
        current: () => null,
        setMetadata: async (patch: Record<string, unknown>) => {
          patches.push({ id, patch });
          agents[id] = { ...agents[id], metadata: { ...agents[id]?.metadata, ...patch } };
        },
      }),
    },
  };
  type Contract<I, O> = { input: { parse(value: unknown): I }; output: { parse(value: unknown): O } };
  return {
    patches,
    agents,
    call: async <I, O>(contract: Contract<I, O>, input: I): Promise<O> =>
      contract.output.parse(await handlers.get(contract)!(contract.input.parse(input), { paseo })),
    created: (agent: { id: string; parentAgentId: string | null }) => hooks.get('agent.create.after')!({ agent }, { paseo }),
  };
}

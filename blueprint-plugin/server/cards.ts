import { execFile } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import type { PluginHandlerContext } from '@getpaseo/plugin/server';
import { z } from 'zod';
import { DEFAULT_MAP, shown, type CardRecord, type Listed } from '../shared/card.ts';

type Paseo = PluginHandlerContext['paseo'];
type Ran = { exit: number; stdout: string; stderr: string };

export type Machine = {
  // HOME and PATH of the daemon machine; nothing else of the daemon's environment reaches a command.
  home: string;
  path: string;
  // Where the Progress command looks for Paseo's own command (PASEO_BIN, PASEO_CLI), when the daemon has them set.
  paseo?: Record<string, string>;
  // The Blueprint command file, `product-map/cli/blueprint.mjs`.
  tool: () => Promise<string>;
  mapPath: () => Promise<string>;
};

function run(file: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<Ran>((done, fail) => {
    execFile(file, args, { cwd, env, timeout: 30_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) return done({ exit: 0, stdout, stderr });
      if (typeof error.code === 'number') return done({ exit: error.code, stdout, stderr });
      fail(error);
    });
  });
}

const listedPlugins = z.array(z.looseObject({ path: z.string().optional(), enabled: z.boolean().optional() }));

// The server bundle cannot see its own path; the daemon's plugin list is the one place that records it.
export async function installedTool(cli = process.env.PASEO_CLI || 'paseo') {
  const { exit, stdout } = await run(cli, ['plugin', 'ls', '--json'], process.cwd(), process.env);
  if (exit !== 0) throw new Error('paseo plugin ls failed, so the Blueprint command cannot be found');
  const folders = new Set<string>();
  for (const { path, enabled } of listedPlugins.parse(JSON.parse(stdout))) {
    if (!path || enabled === false) continue;
    const manifest = await readFile(join(path, 'paseo-plugin.json'), 'utf8').then(text => JSON.parse(text)).catch(() => undefined);
    if (manifest?.id === 'blueprint') folders.add(await realpath(path));
  }
  if (folders.size !== 1) throw new Error(`${folders.size} installed copies of the blueprint plugin, so the Blueprint command cannot be found`);
  return join([...folders][0], '..', 'product-map', 'cli', 'blueprint.mjs');
}

// The folder the Blueprint command takes as the worktree of a working directory.
export function gitRoot(cwd: string) {
  for (let dir = resolve(cwd); ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return resolve(cwd);
  }
}

// A linked worktree's `.git` is a file naming a folder under the main checkout's `.git/worktrees`.
function mainCheckout(root: string) {
  try {
    const dotGit = join(root, '.git');
    if (!statSync(dotGit).isFile()) return undefined;
    const named = /^gitdir: (.+)$/m.exec(readFileSync(dotGit, 'utf8'))?.[1];
    const at = named ? resolve(root, named).lastIndexOf(`${join('/', '.git', 'worktrees')}/`) : -1;
    return at > 0 ? resolve(root, named!).slice(0, at) : undefined;
  } catch {
    return undefined;
  }
}

// The state checkout that holds the map lives in the main checkout only, so a linked worktree falls back to it.
const places = (root: string, path: string) => [root, mainCheckout(root)].flatMap(folder => (folder ? [join(folder, path)] : []));

// Anything but "not there" counts as there, so the command gets to say why it cannot read it.
function present(file: string) {
  try {
    statSync(file);
    return true;
  } catch (error) {
    return !['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');
  }
}

// With no path set and no file at the default one the repo does not use Blueprint: returns where it looked.
export function noMap(cwd: string, setting: string) {
  if (setting.trim() && setting.trim() !== DEFAULT_MAP) return undefined;
  const looked = places(gitRoot(cwd), DEFAULT_MAP);
  return looked.some(present) ? undefined : looked;
}

export function mapFile(cwd: string, setting: string) {
  const path = setting.trim() || DEFAULT_MAP;
  if (isAbsolute(path)) return path;
  const root = gitRoot(cwd);
  return places(root, path).find(file => existsSync(file)) ?? join(root, path);
}

const binding = z.looseObject({ card: z.string() });

export function boundCard(home: string, agent: string) {
  try {
    return binding.parse(JSON.parse(readFileSync(join(home, '.local', 'state', 'blueprint', 'bindings', `${agent}.json`), 'utf8'))).card;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

const answer = z.looseObject({ error: z.string().optional(), next: z.string().optional(), card: z.looseObject({ id: z.string(), name: z.string().optional() }).optional() });
const levels = z.looseObject({ map: z.string(), levels: z.array(z.looseObject({ level: z.string() })) });
const cards = z.looseObject({ cards: z.array(z.looseObject({ id: z.string(), text: z.string(), level: z.string(), status: z.unknown(), boards: z.array(z.string()).optional() })) });

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

export class Cards {
  private machine: Machine;
  private found: Promise<string> | undefined;

  constructor(machine: Machine) {
    this.machine = machine;
  }

  private tool() {
    return (this.found ??= this.machine.tool().catch(error => { this.found = undefined; throw error; }));
  }

  private async agent(paseo: Paseo, id: string) {
    const ref = paseo.agents.ref(id);
    const agent = (await ref.refresh())?.agent ?? ref.current();
    if (!agent) throw new Error(`No agent ${id} on this host`);
    const parent = text(agent.metadata?.['blueprint.parent']);
    const dispatched = parent ? text(agent.metadata?.['blueprint.card']) : undefined;
    return { id, cwd: agent.cwd, workspace: agent.workspaceId, parent, dispatched };
  }

  private env(agent?: { id: string; workspace?: string }, asAgent = true): NodeJS.ProcessEnv {
    return {
      HOME: this.machine.home, PATH: this.machine.path, ...this.machine.paseo,
      ...(agent && asAgent ? { PASEO_AGENT_ID: agent.id } : {}),
      ...(agent?.workspace ? { PASEO_WORKSPACE_ID: agent.workspace } : {}),
    };
  }

  private async blueprint(agent: { id: string; cwd: string; workspace?: string }, args: string[]) {
    const map = mapFile(agent.cwd, await this.machine.mapPath());
    const ran = await run('node', [await this.tool(), '--map', map, ...args], agent.cwd, this.env(agent));
    let out: unknown;
    try { out = JSON.parse(ran.stdout); } catch {
      const lines = ran.stderr.split('\n');
      throw new Error(`The Blueprint command printed no JSON (exit ${ran.exit}): ${lines.find(line => /^\w*Error\b/.test(line)) ?? lines[0]}`);
    }
    return { exit: ran.exit, out };
  }

  async record(paseo: Paseo, id: string, card?: string): Promise<CardRecord> {
    const agent = await this.agent(paseo, id);
    const looked = noMap(agent.cwd, await this.machine.mapPath());
    if (looked) return { state: 'absent', looked };
    const own = agent.dispatched ?? boundCard(this.machine.home, id);
    const origin = agent.dispatched ? 'dispatch' as const : own ? 'binding' as const : 'none' as const;
    const named = card ?? agent.dispatched;
    const { exit, out } = await this.blueprint(agent, ['card', 'show', '--json', ...(named ? ['--card', named] : [])]);
    if (exit === 0) {
      const record = shown.parse(out);
      return { state: 'record', origin, parent: agent.parent, own: record.card.id === own, record };
    }
    const said = answer.parse(out);
    const refused = { error: said.error ?? `The Blueprint command ended with exit ${exit}`, next: said.next, card: said.card };
    // The command ends a card refusal with 2 and a map it cannot read with 1; only the first means there is no card.
    if (exit === 2 && origin === 'none' && !card) return { state: 'none', origin, ...refused };
    return { state: 'unreadable', origin, parent: agent.parent, ...refused };
  }

  async list(paseo: Paseo, id: string) {
    const agent = await this.agent(paseo, id);
    const first = await this.blueprint(agent, ['levels']);
    if (first.exit !== 0) {
      const said = answer.parse(first.out);
      return { state: 'unreadable' as const, error: said.error ?? `The Blueprint command ended with exit ${first.exit}`, next: said.next };
    }
    const { map, levels: names } = levels.parse(first.out);
    const listed: Listed[] = [];
    for (const { level } of names) {
      const { exit, out } = await this.blueprint(agent, ['cards', '--level', level]);
      if (exit !== 0) {
        const said = answer.parse(out);
        return { state: 'unreadable' as const, error: said.error ?? `The Blueprint command ended with exit ${exit}`, next: said.next };
      }
      for (const card of cards.parse(out).cards) listed.push({ id: card.id, text: card.text, level: card.level, status: text(card.status), parents: card.boards ?? [] });
    }
    return { state: 'listed' as const, map, cards: listed };
  }

  private async change(paseo: Paseo, id: string, args: string[]) {
    const { exit, out } = await this.blueprint(await this.agent(paseo, id), ['card', ...args]);
    const said = answer.parse(out);
    if (exit === 0) return { state: 'done' as const, card: said.card };
    return { state: 'refused' as const, error: said.error ?? `The Blueprint command ended with exit ${exit}`, next: said.next, card: said.card };
  }

  use(paseo: Paseo, id: string, card: string) { return this.change(paseo, id, ['use', card]); }

  // The person confirmed in the pane, so the command is not asked to confirm again.
  unbind(paseo: Paseo, id: string) { return this.change(paseo, id, ['unbind', '--yes']); }

  // Runs as the person: the agent's id is left out, its workspace kept so the answer lands in the run the card shows.
  async answer(paseo: Paseo, id: string, question: string, choice: string, words?: string) {
    const agent = await this.agent(paseo, id);
    const args = ['question', 'answer', question, choice, ...(words?.trim() ? ['--words', words.trim()] : [])];
    const ran = await run('paseo-progress', args, gitRoot(agent.cwd), this.env(agent, false)).catch((error: Error) => ({ exit: -1, stdout: '', stderr: error.message }));
    if (ran.exit === 0) return { state: 'answered' as const };
    return { state: 'refused' as const, error: `${ran.stdout}${ran.stderr}`.trim() || `paseo-progress ended with exit ${ran.exit}` };
  }

  async mark(paseo: Paseo, created: { id: string; parentAgentId: string | null }) {
    if (!created.parentAgentId) return undefined;
    const card = boundCard(this.machine.home, created.parentAgentId);
    if (!card) return undefined;
    const marks = { 'blueprint.card': card, 'blueprint.parent': created.parentAgentId };
    await paseo.agents.ref(created.id).setMetadata(marks);
    return marks;
  }
}

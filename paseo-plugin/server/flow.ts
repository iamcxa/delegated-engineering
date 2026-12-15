import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, readdir, readFile, realpath, rm, rmdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { flowShown, type FlowAction, type FlowReadResult, type FlowRefusal } from '../shared/flow.ts';

export class PluginLookup extends Error {
  why: 'list' | 'copies' | 'unsure';
  constructor(why: 'list' | 'copies' | 'unsure') { super(why); this.why = why; }
}

type Ran = { exit: number; stdout: string; stderr: string };

export function run(file: string, args: string[], cwd?: string, env?: NodeJS.ProcessEnv) {
  return new Promise<Ran>((resolve, reject) => {
    execFile(file, args, { cwd, env, timeout: 90_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (!error) return resolve({ exit: 0, stdout, stderr });
      if (typeof error.code === 'number') return resolve({ exit: error.code, stdout, stderr });
      reject(error);
    });
  });
}

const listed = z.array(z.looseObject({ path: z.string().optional(), enabled: z.boolean().optional() }));
const manifestId = 'watcher-activity';

// The server bundle is evaluated from a string with the daemon's working folder, so it cannot
// see its own path; the daemon's plugin list is the one place that records it.
export async function installedPluginFolder(cli = process.env.PASEO_CLI || 'paseo') {
  const { exit, stdout } = await run(cli, ['plugin', 'ls', '--json']);
  if (exit !== 0) throw new PluginLookup('list');
  const folders = new Set<string>();
  let unread = 0;
  for (const { path, enabled } of listed.parse(JSON.parse(stdout))) {
    if (!path || enabled === false) continue;
    const manifest = await readFile(join(path, 'paseo-plugin.json'), 'utf8').then(text => JSON.parse(text)).catch(() => { unread += 1; });
    if (manifest?.id === manifestId) folders.add(await realpath(path));
  }
  if (folders.size !== 1) throw new PluginLookup(folders.size === 0 && unread > 0 ? 'unsure' : 'copies');
  return [...folders][0];
}

export function flowArguments(action: FlowAction) {
  if (action.kind === 'add') return ['flow', 'add', action.workflow];
  if (action.kind === 'stage') return ['flow', 'stage', 'add', action.workflow, action.stage, ...(action.after ? ['--after', action.after] : [])];
  if (action.kind === 'io') return ['flow', 'io', action.workflow,
    ...(action.carries ? ['--carries', action.carries.join(',')] : []),
    ...(action.from ?? []).flatMap(who => ['--from', who]),
    ...(action.results ? ['--results', action.results.join(',')] : []),
    ...(action.handsBack !== undefined ? ['--hands-back', action.handsBack] : [])];
  if (action.kind === 'call') return ['flow', 'call', action.workflow, action.stage,
    ...(action.none ? ['--none'] : []), ...(action.to ? ['--to', action.to] : []),
    ...(action.wait === undefined ? [] : [action.wait ? '--wait' : '--no-wait']),
    ...(action.on ?? []).flatMap(pair => ['--on', pair]),
    ...Object.entries(action.with ?? {}).flatMap(([key, text]) => ['--with', `${key}=${text}`]),
    ...(action.noWith ? ['--no-with'] : [])];
  if (action.kind === 'describe') return ['flow', 'set', action.workflow, action.stage, '--description', action.text];
  if (action.kind === 'gate') return ['flow', 'set', action.workflow, action.stage, action.on ? '--gate' : '--no-gate'];
  if (action.kind === 'if') return ['flow', 'set', action.workflow, action.stage, ...(action.text === undefined ? ['--no-if'] : ['--if', action.text])];
  if (action.kind === 'skills') return ['flow', 'set', action.workflow, action.stage,
    ...(action.skills.length ? action.skills.flatMap(skill => ['--skill', skill.if === undefined ? skill.name : `${skill.name}=${skill.if}`]) : ['--no-skills'])];
  if (action.kind === 'branch') return ['flow', 'branch', action.workflow, action.stage, '--to', action.to, '--if', action.text];
  const option = action.kind === 'back-to' ? ['--back-to', action.to]
    : action.kind === 'rounds' ? ['--rounds', action.rounds]
      : action.kind === 'on-limit' ? ['--on-limit', action.value]
        : action.kind === 'no-loop' ? ['--none'] : ['--tell', action.text];
  return ['flow', 'loop', action.workflow, action.stage, ...option];
}

// A rounds value is carried as its digits: a JSON number loses them above 2^53.
function digits(this: unknown, key: string, value: unknown, context?: { source?: string }) {
  if (key !== 'rounds') return value;
  return typeof value === 'number' ? context?.source ?? String(value) : null;
}

// The tool's refusal sentence stays on the server: the screen gets only which kind it was.
// Each row is one whole refusal line of the tool and the actions that can draw it.
const page = 'docs/[a-z0-9-]+/README\\.md';
const loop = ['back-to', 'rounds', 'on-limit', 'tell', 'no-loop', 'describe', 'skills', 'gate', 'if', 'branch', 'call'];
const refusals: [FlowRefusal, string[], string][] = [
  ['locked', ['add', 'stage', ...loop], 'cannot do it: \\[Errno (1|13|30)\\] .*'],
  ['no-line', loop, 'stage \\S+ has no feedback-to: give --back-to'],
  ['clauses', loop, `${page}: stage \\S+ has two clauses for \\S+`],
  ['clauses', loop, `${page}: the \\S+ clause for stage \\S+ would not land in its own section`],
  ['taken', ['add'], `${page} exists`],
  ['taken', ['stage'], `stage \\S+ exists in ${page}`],
  ['taken', ['add', 'stage'], '(workflow|stage) name .+ does not match \\S+'],
  ['taken', ['stage'], 'stage name \\S+ is not text the reader takes unquoted: .*'],
  ['gone', ['stage', ...loop], 'no workflow \\S+ under docs/'],
  ['gone', loop, `no stage \\S+ in ${page}`],
  ['gone', ['branch'], `${page}: no line from \\S+ to \\S+ under transitions`],
  ['forward', ['back-to'], '--back-to \\S+ is not earlier than \\S+'],
];
function refusalOf(line: string, action: FlowAction): FlowRefusal {
  if (/README\.md:[0-9]+:/.test(line)) return 'other';
  return refusals.find(([, kinds, shape]) => kinds.includes(action.kind) && new RegExp(`^${shape}$`).test(line))?.[0] ?? 'other';
}

// The `extensions:` map of the project's settings file: which extensions are on, by workflow.
export async function projectExtensions(root: string) {
  const text = await readFile(join(root, '.delegated-engineering.yaml'), 'utf8').catch(() => undefined);
  if (text === undefined) return undefined;
  const out: Record<string, string[]> = {};
  let inside = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line)) { inside = /^extensions:\s*$/.test(line); continue; }
    const row = inside ? /^\s+([a-z0-9-]+):\s*\[(.*)\]\s*$/.exec(line) : null;
    if (row) out[row[1]] = row[2].split(',').map(item => item.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
  }
  return out;
}

async function shippedSkills(packageRoot: string) {
  const manifest = await readFile(join(packageRoot, '.claude-plugin', 'plugin.json'), 'utf8').then(text => JSON.parse(text) as { name?: unknown }).catch(() => undefined);
  if (typeof manifest?.name !== 'string') return [];
  const folders = [join(packageRoot, 'skills'), ...(await readdir(join(packageRoot, 'workflows')).catch(() => [] as string[])).map(flow => join(packageRoot, 'workflows', flow, 'skills'))];
  const names: string[] = [];
  for (const folder of folders) {
    for (const entry of await readdir(folder).catch(() => [] as string[])) {
      if (await access(join(folder, entry, 'SKILL.md')).then(() => true, () => false)) names.push(`${manifest.name}:${entry}`);
    }
  }
  return [...new Set(names)].sort();
}

const said = (text: string) => text.split('\n').map(line => line.trim()).filter(Boolean);

export class FlowTool {
  private pluginFolder: () => Promise<string>;
  private folder: Promise<string> | undefined;
  private last = new Map<string, Promise<unknown>>();

  constructor(pluginFolder: () => Promise<string> = installedPluginFolder) {
    this.pluginFolder = pluginFolder;
  }

  async tool(): Promise<{ de: string } | { why: 'absent' | 'unusable' | 'list' | 'copies' | 'unsure' }> {
    let folder: string;
    try {
      folder = await (this.folder ??= this.pluginFolder());
    } catch (error) {
      this.folder = undefined;
      return { why: error instanceof PluginLookup ? error.why : 'list' };
    }
    const de = join(folder, '..', 'bin', 'de');
    return access(de, constants.X_OK).then(() => ({ de }),
      (error: NodeJS.ErrnoException) => ({ why: error.code === 'ENOENT' ? 'absent' as const : 'unusable' as const }));
  }

  // Calls for one project run one at a time, in the order they arrive, so a listing asked for
  // while a write is running is taken after that write and never shows the file from before it.
  private inTurn<T>(root: string, call: () => Promise<T>): Promise<T> {
    const turn = (this.last.get(root) ?? Promise.resolve()).then(call, call);
    const settled = turn.catch(() => undefined);
    this.last.set(root, settled);
    void settled.then(() => { if (this.last.get(root) === settled) this.last.delete(root); });
    return turn;
  }

  private async de(root: string, args: string[]) {
    const tool = await this.tool();
    if (!('de' in tool)) throw new Error('the tool is missing');
    return run(tool.de, args, root);
  }

  read(root: string) { return this.inTurn(root, () => this.listing(root)); }

  private async listing(root: string): Promise<FlowReadResult> {
    const tool = await this.tool();
    if (!('de' in tool)) return { state: 'no-tool', ...tool };
    const project = basename(root);
    // Hashed before the listing is read: a page that changes in between then fails the digest check of a save.
    const folders = await readdir(join(root, 'docs')).catch(() => [] as string[]);
    const hashed = new Map<string, string>();
    for (const folder of folders) {
      const path = `docs/${folder}/README.md`;
      const bytes = await readFile(join(root, path)).catch(() => undefined);
      if (bytes) hashed.set(path, createHash('sha256').update(bytes).digest('hex'));
    }
    const shown = await run(tool.de, ['flow', 'show', '--json', '--keep-going'], root);
    if (shown.exit !== 0) return { state: 'refused', project };
    const listed = flowShown.parse(JSON.parse(shown.stdout, digits));
    const underDocs = ({ path }: { path: string }) => /^docs\/[^/]+\/README\.md$/.test(path) && !path.startsWith('docs/../');
    const workflows = listed.workflows.filter(underDocs);
    const unreadable = listed.unreadable.filter(underDocs).map(({ path, line }) => {
      const row = line.startsWith(`${path}:`) ? /^[0-9]+(?=:)/.exec(line.slice(path.length + 1))?.[0] : undefined;
      return { path, ...(row ? { row: Number(row) } : {}) };
    });
    const tree = await run('git', ['ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', 'docs'], root)
      .catch(() => ({ exit: 1, stdout: '' }));
    const inHead = new Set(tree.exit === 0 ? tree.stdout.split('\0') : []);
    const [extensions, skills] = [await projectExtensions(root), await shippedSkills(join(tool.de, '..', '..'))];
    return { state: 'shown', project, workflows, unreadable, committed: workflows.filter(flow => inHead.has(flow.path)).map(flow => flow.name),
      ...(extensions ? { extensions } : {}), ...(skills.length ? { skills } : {}),
      digests: Object.fromEntries(workflows.flatMap(flow => { const digest = hashed.get(flow.path); return digest ? [[flow.path, digest]] : []; })) };
  }

  check(root: string, workflow: string) {
    return this.inTurn(root, async () => {
      const { exit, stdout } = await this.de(root, ['flow', 'check', workflow]);
      return { exit, lines: exit === 1 ? said(stdout) : [] };
    });
  }

  act(root: string, action: FlowAction) {
    return this.inTurn(root, async () => {
      const { exit, stderr } = await this.de(root, flowArguments(action));
      return exit === 2 ? { exit, refusal: refusalOf(said(stderr).join(' '), action) } : { exit };
    });
  }

  save(root: string, changes: FlowAction[], digests: Record<string, string>) {
    return this.inTurn(root, async () => {
      const workflows = [...new Set(changes.map(change => change.workflow))];
      const paths = workflows.map(workflow => `docs/${workflow}/README.md`);
      if (paths.some(path => !(path in digests))) throw new Error('A touched page has no digest');
      const originals = new Map<string, Buffer | null>();
      const changed: { path: string; text: string }[] = [];
      for (const path of paths) {
        const bytes = await readFile(join(root, path)).catch((error: NodeJS.ErrnoException) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        originals.set(path, bytes);
        // An absent page is represented by the digest of empty bytes.
        if (createHash('sha256').update(bytes ?? Buffer.alloc(0)).digest('hex') !== digests[path])
          changed.push({ path, text: bytes?.toString('utf8') ?? '' });
      }
      if (changed.length) return { state: 'refused-changed' as const, pages: changed };
      const restore = async () => {
        for (const [path, bytes] of originals) {
          if (bytes) await writeFile(join(root, path), bytes);
          else {
            await rm(join(root, path), { force: true });
            await rmdir(join(root, 'docs', path.split('/')[1])).catch((error: NodeJS.ErrnoException) => {
              if (error.code !== 'ENOENT' && error.code !== 'ENOTEMPTY') throw error;
            });
          }
        }
      };
      try {
        for (const [index, action] of changes.entries()) {
          const { exit, stderr } = await this.de(root, flowArguments(action));
          if (exit === 2) {
            await restore();
            return { state: 'refused-problem' as const, index, refusal: refusalOf(said(stderr).join(' '), action) };
          }
          if (exit !== 0) throw new Error(`flow command exited ${exit}`);
        }
        const problems = [];
        for (const workflow of workflows) {
          const { exit, stdout } = await this.de(root, ['flow', 'check', workflow]);
          if (exit !== 0 && exit !== 1) throw new Error(`flow check exited ${exit}`);
          problems.push({ workflow, lines: exit === 1 ? said(stdout).filter(line => !line.startsWith('spacedock:')) : [] });
        }
        return { state: 'saved' as const, problems };
      } catch (error) {
        await restore();
        throw error;
      }
    });
  }
}

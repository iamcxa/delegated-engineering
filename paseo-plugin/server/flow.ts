import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, readFile, realpath } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { z } from 'zod';
import { flowShown, type FlowAction, type FlowReadResult, type FlowRefusal } from '../shared/flow.ts';

export class PluginLookup extends Error {
  why: 'list' | 'copies' | 'unsure';
  constructor(why: 'list' | 'copies' | 'unsure') { super(why); this.why = why; }
}

type Ran = { exit: number; stdout: string; stderr: string };

function run(file: string, args: string[], cwd?: string) {
  return new Promise<Ran>((resolve, reject) => {
    execFile(file, args, { cwd, timeout: 90_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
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
  if (action.kind === 'stage') return ['flow', 'stage', 'add', action.workflow, action.stage];
  const option = action.kind === 'back-to' ? ['--back-to', action.to]
    : action.kind === 'rounds' ? ['--rounds', action.rounds]
      : action.kind === 'on-limit' ? ['--on-limit', action.value] : ['--tell', action.text];
  return ['flow', 'loop', action.workflow, action.stage, ...option];
}

// A rounds value is carried as its digits: a JSON number loses them above 2^53.
function digits(this: unknown, key: string, value: unknown, context?: { source?: string }) {
  if (key !== 'rounds') return value;
  return typeof value === 'number' ? context?.source ?? String(value) : null;
}

// The tool's refusal sentence stays on the server: the screen gets only which kind it was.
const refusals: [RegExp, FlowRefusal][] = [
  [/ has no feedback-to/, 'no-line'],
  [/ has two clauses for | clause for stage \S+ would not land /, 'clauses'],
  [/ exists( in |$)| does not match | is not text the reader takes unquoted/, 'taken'],
  [/^no (stage|workflow) /, 'gone'],
  [/ is not earlier than /, 'forward'],
];
const refusalOf = (line: string): FlowRefusal => refusals.find(([shape]) => shape.test(line))?.[1] ?? 'other';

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
    const shown = await run(tool.de, ['flow', 'show', '--json', '--keep-going'], root);
    if (shown.exit !== 0) return { state: 'refused', project };
    const listed = flowShown.parse(JSON.parse(shown.stdout, digits));
    const workflows = listed.workflows;
    const unreadable = listed.unreadable.map(({ path, line }) => {
      const row = line.startsWith(`${path}:`) ? /^[0-9]+(?=:)/.exec(line.slice(path.length + 1))?.[0] : undefined;
      return { path, ...(row ? { row: Number(row) } : {}) };
    });
    const tree = await run('git', ['ls-tree', '-r', '-z', '--name-only', 'HEAD', '--', 'docs'], root)
      .catch(() => ({ exit: 1, stdout: '' }));
    const inHead = new Set(tree.exit === 0 ? tree.stdout.split('\0') : []);
    return { state: 'shown', project, workflows, unreadable, committed: workflows.filter(flow => inHead.has(flow.path)).map(flow => flow.name) };
  }

  check(root: string, workflow: string) {
    return this.inTurn(root, async () => {
      const { exit, stdout, stderr } = await this.de(root, ['flow', 'check', workflow]);
      return { exit, lines: said(exit === 0 ? '' : stdout + '\n' + stderr) };
    });
  }

  act(root: string, action: FlowAction) {
    return this.inTurn(root, async () => {
      const { exit, stderr } = await this.de(root, flowArguments(action));
      return exit === 0 ? { exit } : { exit, refusal: refusalOf(said(stderr).join(' ')) };
    });
  }
}

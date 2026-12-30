import { discussion, type Discussion, type Talk, type Talks } from '../shared/discussion.ts';
import { run } from './flow.ts';

type Tool = () => Promise<{ de: string } | { why: string }>;
type Read = { ok: true; data: Discussion } | { ok: false; why: string };
const keep = 4000;

// Reads what he asked the agents of one project, from `de fleet discussion`.
export class DiscussionCommand {
  private tool: Tool;
  private kept = new Map<string, { until: number; read: Promise<Read> }>();

  constructor(tool: Tool) {
    this.tool = tool;
  }

  read(root: string): Promise<Read> {
    const known = this.kept.get(root);
    if (known && known.until > Date.now()) return known.read;
    const read = this.command(root);
    this.kept.set(root, { until: Date.now() + keep, read });
    return read;
  }

  private async command(root: string): Promise<Read> {
    const tool = await this.tool();
    if (!('de' in tool)) return { ok: false, why: `the tool is not usable (${tool.why})` };
    const done = await run(tool.de, ['fleet', 'discussion', '--json', '--root', root]);
    if (done.exit !== 0) return { ok: false, why: done.stderr.trim().split('\n').at(-1) ?? `exit ${done.exit}` };
    return { ok: true, data: discussion.parse(JSON.parse(done.stdout)) };
  }
}

// `taken`: the entries that stand in a thread of the panel. `from`: those a thread hangs on and the record dropped.
// `hidden`: those he took away.
export type Hung = { taken: Set<string>; from: Talk[]; hidden?: Set<string> };
export type Asked = { line: string[]; off: boolean; find: string; limit: number };
const stateOf = ({ via, state, sent, error }: Talk) =>
  via === 'board' && state === 'asking' && !sent && error ? 'unsure' : state;
const newest = (rows: Talk[]) => [...rows].sort((a, b) => Date.parse(b.asked) - Date.parse(a.asked));

// `numbersOf`: the number of each talk, by its ID.
export function talksOf(
  data: Discussion,
  { line, off, find, limit }: Asked,
  { taken, from, hidden = new Set() }: Hung,
  numbersOf: (talks: Talk[]) => Record<string, number> = () => ({}),
): Talks {
  const { agents, older_dropped, why, failed } = data;
  const numbered = (rows: Talk[]) => {
    const numbers = numbersOf(rows);
    return newest(rows).map(row => ({ ...row, state: stateOf(row), number: numbers[row.id] ?? null }));
  };
  const shown = (rows: Talk[]) => numbered(rows).filter(row => !hidden.has(row.id));
  if (!data.entries) return { why: why ?? 'no reason given', agents, kept: shown(from) };
  const entries = shown([...data.entries.filter(row => !taken.has(row.id)), ...from]);
  const of = line.find(id => entries.some(row => row.agent === id)) ?? null;
  const all = of && !off ? entries.filter(row => row.agent === of) : entries;
  const wanted = find.trim().toLowerCase();
  const found = wanted ? all.filter(row => `${row.said}\n${row.answer ?? ''}`.toLowerCase().includes(wanted)) : all;
  const since = entries.at(-1)?.asked ?? null;
  const rows = found.slice(0, limit);
  return { why: null, of, all: all.length, found: found.length, older_dropped, since, agents, failed, rows };
}

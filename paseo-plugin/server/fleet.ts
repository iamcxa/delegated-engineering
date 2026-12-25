import { join } from 'node:path';
import { z } from 'zod';
import { cardReadCauses, waitingProblemCauses } from '../shared/bridge.ts';
import { councilCard } from '../shared/council.ts';
import { scheduleResult } from '../shared/schedules.ts';
import { cardEvent } from '../shared/timeline.ts';
import { run } from './flow.ts';

// see docs/adr/0010-fleet-tabs-show-what-de-fleet-prints.md

export const sections = ['open', 'closed', 'schedules', 'health', 'council'] as const;
export type Section = (typeof sections)[number];

const failure = z.strictObject({ where: z.string(), why: z.string(), code: z.string().optional() });
const agent = z.strictObject({ id: z.string(), name: z.string().nullable(), status: z.string().nullable() });
const seat = z.strictObject({ workflow: z.string(), slug: z.string() });
const openRow = z.strictObject({
  workflow: z.string(),
  slug: z.string(),
  stage: z.string(),
  owner: z.string().nullable(),
  quiet_minutes: z.number().int().nonnegative().nullable(),
  stopped: z.boolean().nullable(),
  waiting: z.boolean(),
  title: z.string().nullable(),
  stage_since: z.iso.datetime({ offset: true }).nullable(),
  worker: agent.nullable(),
  first_officer: agent.nullable(),
  pr: z
    .strictObject({ number: z.number().int(), state: z.string().nullable(), draft: z.boolean().nullable() })
    .nullable(),
  pr_missing: z.string().nullable(),
  waiting_problem: z.strictObject({ cause: z.enum(waitingProblemCauses), value: z.string() }).nullable(),
  waiting_unreadable: z.strictObject({ cause: z.enum(cardReadCauses), detail: z.string().nullable() }).nullable(),
});
const closedRow = z.strictObject({
  workflow: z.string(),
  slug: z.string(),
  title: z.string(),
  owner: z.string().nullable(),
  completed: z.string(),
  pr: z.string(),
  verdict: z.string(),
});
const text = z.string().optional();
const flag = z.literal(true).optional();
const timelineCard = z.strictObject({
  ...councilCard.shape,
  steps: z.array(z.strictObject(cardEvent.shape)),
  workflow: text,
  updated: text,
  started: text,
  pr: text,
  worktree: text,
  owner: text,
  completed: text,
  committedStatus: text,
  fileUpdated: text,
  treeUpdated: text,
  hasWaiting: flag,
  archived: flag,
});
const project = z.strictObject({
  root: z.string(),
  stopped_minutes: z.number().positive().nullable(),
  workflows: z.array(z.string()),
  open: z.array(openRow).nullable(),
  closed: z.array(closedRow).nullable(),
  no_seat: z.array(seat).nullable(),
  council: z
    .strictObject({ adopted: z.boolean(), unreadable: z.number().int().nonnegative(), cards: z.array(timelineCard) })
    .nullable(),
  failed: z.array(failure),
});
const fleet = z.strictObject({
  projects: z.array(project),
  tick: z
    .strictObject({
      finished: z.string().nullable(),
      result: z.string().nullable(),
      state: z.enum(['complete', 'missing', 'unreadable']),
      gap: z.strictObject({ from: z.string(), to: z.string(), minutes: z.number().int().nonnegative() }).nullable(),
    })
    .nullable(),
  schedules: scheduleResult.nullable(),
  failed: z.array(failure),
});
export type Fleet = z.infer<typeof fleet>;
export type FleetProject = Fleet['projects'][number];
export type Failure = {
  command: string[];
  why: 'tool' | 'run' | 'exit' | 'json' | 'keys' | 'unasked' | 'missing';
  exit?: number;
  detail?: string;
  stderr?: string;
};
export type FleetRead = { fleet: Fleet } | { failed: Failure };

// A card row outside its schema is that card's failure; the other cards of its project still show.
function refuseRows(value: unknown) {
  const projects = (value as { projects?: unknown } | null)?.projects;
  if (!Array.isArray(projects)) return value;
  for (const entry of projects) {
    if (!entry || !Array.isArray(entry.failed)) continue;
    // A seat list outside its schema is left as printed, so the command's own schema refuses the read.
    const seatsValid = Array.isArray(entry.no_seat) && z.array(seat).safeParse(entry.no_seat).success;
    const kept = (rows: unknown, schema: z.ZodType, workflow?: string) =>
      !Array.isArray(rows)
        ? rows
        : rows.filter(row => {
            const parsed = schema.safeParse(row);
            if (parsed.success) return true;
            const issue = parsed.error.issues[0];
            entry.failed.push({
              where: `${workflow ?? row?.workflow ?? '?'}:${row?.slug ?? '?'}`,
              why: `${issue.path.join('.') || 'the card'}: ${issue.message}`,
            });
            return false;
          });
    entry.open = kept(entry.open, openRow);
    entry.closed = kept(entry.closed, closedRow);
    // The ownerless count is the accepted closed rows without an owner; a rejected row never counts.
    if (seatsValid && Array.isArray(entry.closed)) {
      entry.no_seat = entry.closed
        .filter((row: { owner: string | null }) => row.owner === null)
        .map((row: { workflow: string; slug: string }) => ({ workflow: row.workflow, slug: row.slug }));
    }
    // A container of the wrong type is left for the schema, which names it as this command's failure.
    if (entry.council && typeof entry.council === 'object')
      entry.council.cards = kept(entry.council.cards, timelineCard, 'council');
  }
  return value;
}

// Each section and the keys that hold it: a key is null exactly when its section was not asked for.
const held: Record<Section, (read: Fleet) => unknown[]> = {
  open: read => read.projects.map(entry => entry.open),
  closed: read => read.projects.flatMap(entry => [entry.closed, entry.no_seat]),
  council: read => read.projects.map(entry => entry.council),
  health: read => [read.tick],
  schedules: read => [read.schedules],
};

export const said = (entry: { where: string; why: string }) => `${entry.where}: ${entry.why}`;

const sentences: Record<Failure['why'], (failure: Failure) => string> = {
  tool: failure => `the tool is not usable (${failure.detail})`,
  run: failure => failure.detail ?? '',
  exit: failure => `exit ${failure.exit}: ${failure.detail}`,
  json: () => 'stdout is not JSON',
  keys: failure => `output outside the named keys at ${failure.detail}`,
  unasked: failure => `section ${failure.detail} was printed without being asked for`,
  missing: failure => `section ${failure.detail} is missing`,
};
export const failureText = (failure: Failure) =>
  [
    'de ' + failure.command.join(' '),
    ...(failure.why !== 'exit' && failure.exit !== undefined ? ['exit ' + failure.exit] : []),
    sentences[failure.why](failure),
    ...(failure.stderr ? [failure.stderr] : []),
  ].join(': ');

type Tool = () => Promise<{ de: string } | { why: string }>;

export class FleetCommand {
  private tool: Tool;
  private env: NodeJS.ProcessEnv | undefined;
  private cache = new Map<string, { until: number; read: Promise<FleetRead> }>();
  runs = 0;

  constructor(tool: Tool, fixtureDirectory?: string) {
    this.tool = tool;
    this.env = fixtureDirectory
      ? {
          ...process.env,
          WATCHER_INSTALL_STATE: fixtureDirectory,
          WATCHER_CONFIG_DIR: join(fixtureDirectory, 'config'),
        }
      : undefined;
  }

  read(only: Section, root?: string): Promise<FleetRead> {
    const key = JSON.stringify([root ?? null, only]);
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.until > now) return cached.read;
    for (const [entry, value] of this.cache) if (value.until <= now) this.cache.delete(entry);
    const read = this.command(only, root);
    // A run in flight never expires; the 30 seconds count from when it started.
    const entry = { until: Infinity, read };
    this.cache.set(key, entry);
    const settled = () => {
      entry.until = now + 30_000;
    };
    void read.then(settled, settled);
    return read;
  }

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
  private async command(only: Section, root?: string): Promise<FleetRead> {
    const args = ['fleet', 'status', '--json', '--only', only, ...(root ? ['--root', root] : [])];
    const failed = (why: Failure['why'], more: Pick<Failure, 'exit' | 'detail' | 'stderr'> = {}) => ({
      failed: { command: args, why, ...more },
    });
    const tool = await this.tool();
    if (!('de' in tool)) return failed('tool', { detail: tool.why });
    this.runs += 1;
    let ran: Awaited<ReturnType<typeof run>>;
    try {
      ran = await run(tool.de, args, root, this.env);
    } catch (error) {
      return failed('run', { detail: error instanceof Error ? error.message.split('\n')[0] : String(error) });
    }
    const line = ran.stderr.trim().split('\n')[0];
    if (ran.exit !== 0) return failed('exit', { exit: ran.exit, detail: line });
    const said = { exit: ran.exit, ...(line ? { stderr: line } : {}) };
    let value: unknown;
    try {
      value = JSON.parse(ran.stdout);
    } catch {
      return failed('json', said);
    }
    const parsed = fleet.safeParse(refuseRows(value));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return failed('keys', { ...said, detail: `${issue.path.join('.') || 'the top'}: ${issue.message}` });
    }
    for (const section of sections) {
      if (held[section](parsed.data).some(part => (part === null) === (section === only)))
        return failed(section === only ? 'missing' : 'unasked', { ...said, detail: section });
    }
    return { fleet: parsed.data };
  }
}

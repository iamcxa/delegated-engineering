import { z } from 'zod';
import { run } from './flow.ts';

const cardReadCauses = ['read', 'containment', 'size', 'parse', 'missing'] as const;
const waitingProblemCauses = ['noUntil', 'noTime', 'unparseable', 'impossibleDate', 'multiline', 'notString'] as const;

const failure = z.strictObject({ where: z.string(), why: z.string(), code: z.string().optional() });
const agent = z.strictObject({ id: z.string(), name: z.string().nullable(), status: z.string().nullable() });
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

// Require the exact --only open envelope. A malformed card must not hide its neighbours.
const fleet = z.strictObject({
  projects: z.array(
    z.strictObject({
      root: z.string(),
      stopped_minutes: z.number().positive().nullable(),
      workflows: z.array(z.string()),
      open: z.array(z.unknown()),
      closed: z.null(),
      no_seat: z.null(),
      council: z.null(),
      failed: z.array(failure),
    }),
  ),
  tick: z.null(),
  schedules: z.null(),
  failed: z.array(failure),
});

function marks(stdout: string) {
  const read = fleet.parse(JSON.parse(stdout));
  return read.projects.flatMap(project =>
    project.open.flatMap(row => {
      const card = openRow.safeParse(row);
      if (!card.success) return [];
      const { workflow, slug, stage, title, stopped } = card.data;
      return [{ workflow, slug, stage: stage || undefined, title: title ?? undefined, stalled: stopped }];
    }),
  );
}

type Tool = () => Promise<{ de: string } | { why: string }>;

export class FleetCommand {
  private tool: Tool;
  private cache = new Map<string, { until: number; read: Promise<ReturnType<typeof marks>> }>();

  constructor(tool: Tool) {
    this.tool = tool;
  }

  read(root: string) {
    const now = Date.now();
    const cached = this.cache.get(root);
    if (cached && cached.until > now) return cached.read;
    for (const [entry, value] of this.cache) if (value.until <= now) this.cache.delete(entry);
    const read = this.command(root);
    // A run in flight never expires; the 30 seconds count from when it started.
    const entry = { until: Infinity, read };
    this.cache.set(root, entry);
    const settled = () => {
      entry.until = now + 30_000;
    };
    void read.then(settled, settled);
    return read;
  }

  private async command(root: string) {
    const tool = await this.tool();
    if (!('de' in tool)) return [];
    const ran = await run(tool.de, ['fleet', 'status', '--json', '--only', 'open', '--root', root], root);
    return ran.exit === 0 ? marks(ran.stdout) : [];
  }
}

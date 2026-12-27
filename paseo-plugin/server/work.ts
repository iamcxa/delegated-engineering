import { work, type Work } from '../shared/work.ts';
import { run } from './flow.ts';

type Tool = () => Promise<{ de: string } | { why: string }>;
type Part = 'boards' | 'work';
type Read = { ok: true; data: Work } | { ok: false; why: string };
const keep: Record<Part, number> = { boards: 10_000, work: 120_000 };
const empty = { purposes: [], tickets: [], questions: [], people: {} };

// Reads one project's work from `de fleet progress`. The boards are quick to read and change by the
// minute; the cards' history is slow and changes by the hour, so each part is kept for its own time.
export class WorkCommand {
  private tool: Tool;
  private kept = new Map<string, { until: number; read: Promise<Read> }>();

  constructor(tool: Tool) {
    this.tool = tool;
  }

  async read(root: string): Promise<Read> {
    const [boards, rest] = await Promise.all([this.part(root, 'boards'), this.part(root, 'work')]);
    if (!boards.ok) return boards;
    if (!rest.ok) return rest;
    const { outcomes, loose, failed } = rest.data;
    return { ok: true, data: { ...boards.data, outcomes, loose, failed: [...boards.data.failed, ...failed] } };
  }

  boards(root: string) {
    return this.part(root, 'boards');
  }

  private part(root: string, part: Part) {
    const key = `${root}\n${part}`;
    const found = this.kept.get(key);
    if (found && found.until > Date.now()) return found.read;
    const read = this.command(root, part).catch(
      (error: unknown): Read => ({ ok: false, why: error instanceof Error ? error.message : String(error) }),
    );
    const entry = { until: Number.POSITIVE_INFINITY, read };
    this.kept.set(key, entry);
    void read.then(({ ok }) => {
      entry.until = ok ? Date.now() + keep[part] : 0;
    });
    return read;
  }

  private async command(root: string, part: Part): Promise<Read> {
    const tool = await this.tool();
    if (!('de' in tool)) return { ok: false, why: `the tool is not usable (${tool.why})` };
    const done = await run(tool.de, ['fleet', 'progress', '--json', '--only', part, '--root', root]);
    if (done.exit !== 0) return { ok: false, why: done.stderr.trim().split('\n').at(-1) ?? `exit ${done.exit}` };
    const raw = JSON.parse(done.stdout);
    return {
      ok: true,
      data: work.parse({ ...raw, outcomes: raw.outcomes ?? [], loose: raw.loose ?? [], boards: raw.boards ?? empty }),
    };
  }
}

// What the first view needs: every step, and the questions that wait, stand on one or are open on the screen.
export function forScreen(data: Work, open: string[] = []): Work {
  const { purposes, tickets } = data.boards;
  const steps = [...purposes.flatMap(entry => entry.steps), ...tickets];
  const tied = new Set([...open, ...steps.flatMap(step => step.questions)]);
  return {
    ...data,
    boards: {
      ...data.boards,
      questions: data.boards.questions.filter(entry => entry.waits || tied.has(entry.key)),
    },
  };
}

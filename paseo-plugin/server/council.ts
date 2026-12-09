import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { z } from 'zod';
import { councilCard } from '../shared/council.ts';
import { cardEvent } from '../shared/timeline.ts';
import { timelineSource } from './timeline-source.ts';

const reader = promisify(execFile);
const summary = z.object({ adopted: z.boolean(), unreadable: z.number().int() });
const timeline = summary.extend({ events: z.array(cardEvent) });
const council = summary.extend({ cards: z.array(councilCard) });
const stateFlags = z.object({
  name: z.string(), initial: z.literal(true).optional(), gate: z.literal(true).optional(), terminal: z.literal(true).optional(),
});
export const workflowCard = councilCard.extend({
  workflow: z.string(),
  updated: z.iso.datetime({ offset: true }).optional(),
  started: z.string().optional(),
  pr: z.string().optional(),
  worktree: z.string().optional(),
  owner: z.string().optional(),
  waiting: z.string().optional(),
  waitingMultiline: z.literal(true).optional(),
  completed: z.string().optional(),
  committedStatus: z.string().optional(),
  fileUpdated: z.iso.datetime({ offset: true }).optional(),
  treeUpdated: z.iso.datetime({ offset: true }).optional(),
  archived: z.literal(true).optional(),
});
export type WorkflowCard = z.infer<typeof workflowCard>;
const allCards = summary.extend({
  unreadableCards: z.array(z.object({ workflow: z.string(), slug: z.string(), reason: z.string() })),
  cards: z.array(workflowCard), workflows: z.record(z.string(), z.array(stateFlags)) });

export class CardReader {
  private definitions = new Map<string, unknown>();
  private cache = new Map<string, { until: number; read: Promise<unknown> }>();

  private read<T>(root: string, arg: string[], shape: z.ZodType<T>) {
    const key = JSON.stringify([root, arg]);
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.until > now) return cached.read as Promise<T>;
    for (const [entry, value] of this.cache) if (value.until <= now) this.cache.delete(entry);
    const child = reader('python3', ['-c', timelineSource, root, ...arg, '--json', '--definition-cache'], {
      timeout: 15_000, maxBuffer: 16 * 1024 * 1024,
    });
    child.child.stdin?.on('error', () => {});
    child.child.stdin?.end(JSON.stringify(Object.fromEntries(this.definitions)));
    const read = child.then(({ stdout, stderr }) => {
      if (stderr) console.warn(stderr.trim());
      const { result, definitions } = JSON.parse(stdout) as { result: unknown; definitions: Record<string, unknown> };
      const output = shape.parse(result);
      for (const [id, definition] of Object.entries(definitions)) {
        this.definitions.delete(id);
        this.definitions.set(id, definition);
      }
      while (this.definitions.size > 256) this.definitions.delete(this.definitions.keys().next().value!);
      return output;
    }).catch(error => {
      this.cache.delete(key);
      throw error;
    });
    this.cache.set(key, { until: now + 30_000, read });
    return read;
  }

  timeline(root: string, day: string) { return this.read(root, ['--day', day], timeline); }
  council(root: string) { return this.read(root, ['--council'], council); }
  cards(root: string) { return this.read(root, ['--cards'], allCards); }
}

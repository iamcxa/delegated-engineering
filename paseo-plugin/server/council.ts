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

export class CardReader {
  private cache = new Map<string, { until: number; read: Promise<unknown> }>();

  private read<T>(root: string, arg: string[], shape: z.ZodType<T>) {
    const key = JSON.stringify([root, arg]);
    const now = Date.now();
    const cached = this.cache.get(key);
    if (cached && cached.until > now) return cached.read as Promise<T>;
    for (const [entry, value] of this.cache) if (value.until <= now) this.cache.delete(entry);
    const read = reader('python3', ['-c', timelineSource, root, ...arg, '--json'], {
      timeout: 15_000, maxBuffer: 16 * 1024 * 1024,
    }).then(({ stdout, stderr }) => {
      if (stderr) console.warn(stderr.trim());
      return shape.parse(JSON.parse(stdout));
    }).catch(error => {
      this.cache.delete(key);
      throw error;
    });
    this.cache.set(key, { until: now + 30_000, read });
    return read;
  }

  timeline(root: string, day: string) { return this.read(root, ['--day', day], timeline); }
  council(root: string) { return this.read(root, ['--council'], council); }
}

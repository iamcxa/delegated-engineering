// see docs/adr/0029-the-de-panel-is-called-bridge-and-numbers-his-talks.md
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import type { Talk } from '../shared/discussion.ts';

const one = z.number().int().positive();
const given = z
  .record(z.string(), one)
  .refine(numbers => new Set(Object.values(numbers)).size === Object.keys(numbers).length, 'two talks with one number');
// `after`: the list before this one was lost. A talk from before that time may have had a number, so it gets none.
const list = z.object({ version: z.literal(1), numbers: given, after: z.string().optional() });
type List = z.infer<typeof list>;

const unknown = 'nobody knows which numbers were given';
const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';
const textOf = (path: string) => {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (isMissing(error)) return undefined;
    throw error;
  }
};
const save = (path: string, text: string) => {
  writeFileSync(`${path}.new`, text, { mode: 0o600, flush: true });
  renameSync(`${path}.new`, path);
};
const wholeNumber = (text = '') => (/^\d+\n?$/.test(text) ? one.safeParse(Number(text)).data : undefined);
// Whether a process of this computer still runs, also one of another user.
const isRunning = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH';
  }
};

// Which number each talk has. One is given once and never again, also after the record dropped its talk. The highest one
// stands in a file of its own, written first, so a list that is lost does not make the count begin again.
// Whatever goes wrong here, a talk only stands without a number.
export class TalkNumbers {
  private path: string;
  private now: () => number;
  private said = new Set<string>();

  constructor(path: string, now: () => number = Date.now) {
    this.path = path;
    this.now = now;
  }

  // The numbers of these talks; those that have none yet get one in the order he asked them.
  of(talks: Pick<Talk, 'id' | 'asked'>[]): Record<string, number> {
    let known: List['numbers'] = {};
    try {
      known = this.read(false)?.numbers ?? {};
      if (talks.every(({ id }) => Object.hasOwn(known, id))) return known;
      return this.alone(() => this.give(talks)) ?? known;
    } catch (error) {
      this.tell('The numbers of the talks cannot be read or saved', error);
      return known;
    }
  }

  private give(talks: Pick<Talk, 'id' | 'asked'>[]) {
    const found = this.read(true);
    const file: List = found ?? { version: 1, numbers: {} };
    const { numbers, after } = file;
    const fresh = talks
      .filter(({ id, asked }) => !Object.hasOwn(numbers, id) && (!after || Date.parse(asked) > Date.parse(after)))
      .sort((a, b) => Date.parse(a.asked) - Date.parse(b.asked));
    if (!fresh.length) return numbers;
    const before = found ? this.highest(numbers) : 0;
    // Beyond this a number cannot be told from the next one.
    if (!Number.isSafeInteger(before + fresh.length)) throw new Error('no number is left above the highest one');
    const next = { ...numbers, ...Object.fromEntries(fresh.map(({ id }, index) => [id, before + index + 1])) };
    save(this.last, String(before + fresh.length));
    save(this.path, JSON.stringify({ ...file, numbers: next }));
    return next;
  }

  private get last() {
    return `${this.path}.last`;
  }
  // A list goes on above every number given before it, so its own highest one tells it too; an empty list tells nothing.
  private highest(numbers: List['numbers']) {
    const highest = Math.max(wholeNumber(textOf(this.last)) ?? 0, ...Object.values(numbers));
    if (!highest) throw new Error(unknown);
    return highest;
  }

  // `mend`: a list that is lost is set aside, and another begun after it at once. Without the highest number nobody can tell
  // where to go on, so then it stays as it is and nothing new gets a number.
  private read(mend: boolean): List | undefined {
    const text = textOf(this.path);
    const last = textOf(this.last);
    if (text === undefined && last === undefined) return undefined;
    try {
      if (text !== undefined) return list.parse(JSON.parse(text));
    } catch (error) {
      this.tell('The list of talk numbers is damaged', error);
    }
    if (!mend) return undefined;
    if (!wholeNumber(last)) throw new Error(unknown);
    this.tell('The list of talk numbers was lost; talks from before now stand without one', last);
    if (text !== undefined) renameSync(this.path, `${this.path}.unreadable-${this.now()}`);
    const begun: List = { version: 1, numbers: {}, after: new Date(this.now()).toISOString() };
    save(this.path, JSON.stringify(begun));
    return begun;
  }

  // One at a time, also with another Paseo on this computer. Each puts down a file of its own before it looks for those
  // of others, so of two at once at least one sees the other, and leaves the new ones for the next read. The file of one
  // that still runs counts however old it is: it may write at any moment.
  private alone<Result>(then: () => Result): Result | undefined {
    const folder = dirname(this.path);
    const lock = `${basename(this.path)}.lock-`;
    const own = `${lock}${process.pid}-${randomUUID()}`;
    mkdirSync(folder, { recursive: true });
    try {
      writeFileSync(join(folder, own), '');
      const others = readdirSync(folder).filter(file => file.startsWith(lock) && file !== own);
      const [left, busy] = [false, true].map(runs =>
        others.filter(file => isRunning(Number.parseInt(file.slice(lock.length), 10)) === runs),
      );
      for (const file of left) rmSync(join(folder, file), { force: true });
      return busy.length ? undefined : then();
    } finally {
      rmSync(join(folder, own), { force: true });
    }
  }

  private tell(what: string, why: unknown) {
    if (this.said.has(what)) return;
    this.said.add(what);
    console.error(what, why);
  }
}

// see docs/adr/0029-the-de-panel-is-called-bridge-and-numbers-his-talks.md
import { closeSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { Talk } from '../shared/discussion.ts';

const count = z.number().int().nonnegative();
// `after`: the list before this one was lost. A talk from before that time may have had a number, so it gets none.
const list = z.object({ version: z.literal(1), numbers: z.record(z.string(), count), after: z.string().optional() });
type List = z.infer<typeof list>;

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
const staleAfter = 10_000;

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
    const file = this.read(true) ?? { version: 1 as const, numbers: {} };
    const { numbers, after } = file;
    const fresh = talks
      .filter(({ id, asked }) => !Object.hasOwn(numbers, id) && (!after || Date.parse(asked) > Date.parse(after)))
      .sort((a, b) => Date.parse(a.asked) - Date.parse(b.asked));
    if (!fresh.length) return numbers;
    const before = this.highest(numbers);
    const next = { ...numbers, ...Object.fromEntries(fresh.map(({ id }, index) => [id, before + index + 1])) };
    save(this.last, String(before + fresh.length));
    save(this.path, JSON.stringify({ ...file, numbers: next }));
    return next;
  }

  private get last() {
    return `${this.path}.last`;
  }
  private highest(numbers: List['numbers']) {
    const kept = count.safeParse(Number(textOf(this.last) || Number.NaN));
    return Math.max(0, kept.success ? kept.data : 0, ...Object.values(numbers));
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
    if (!count.safeParse(Number(last || Number.NaN)).success) throw new Error('nobody knows which numbers were given');
    this.tell('The list of talk numbers was lost; talks from before now stand without one', last);
    if (text !== undefined) renameSync(this.path, `${this.path}.unreadable-${this.now()}`);
    const begun: List = { version: 1, numbers: {}, after: new Date(this.now()).toISOString() };
    save(this.path, JSON.stringify(begun));
    return begun;
  }

  // One at a time, also with another Paseo on this computer; who comes in between gets the new ones at the next read.
  private alone<Result>(then: () => Result): Result | undefined {
    const lock = `${this.path}.lock`;
    mkdirSync(dirname(this.path), { recursive: true });
    try {
      closeSync(openSync(lock, 'wx'));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (this.now() - statSync(lock).mtimeMs > staleAfter) rmSync(lock, { force: true });
      return undefined;
    }
    try {
      return then();
    } finally {
      rmSync(lock, { force: true });
    }
  }

  private tell(what: string, why: unknown) {
    if (this.said.has(what)) return;
    this.said.add(what);
    console.error(what, why);
  }
}

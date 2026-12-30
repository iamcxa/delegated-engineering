import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import type { Question } from './work.ts';

// A question he put off, until a time. `due`: until then he can take that back; it is not kept.
const time = z.number().int().positive().max(8_640_000_000_000_000);
export const reminder = z.strictObject({ key: z.string().min(1), asked: z.string().min(1), until: time });
const row = reminder.extend({ due: z.number().optional() });
export type RestRow = z.infer<typeof row>;
const all = z.object({ rows: z.array(row), now: z.number() });
export type AllRests = z.infer<typeof all>;

const named = z.object({ workspaceId: z.string(), key: z.string(), asked: z.string() });
export const restRead = defineRpc({ name: 'work.rest.read', input: z.object({}), output: all });
export const restPut = defineRpc({ name: 'work.rest.put', input: named.extend({ until: time }), output: all });
// He takes it back, or wants to be asked now.
export const restEnd = defineRpc({ name: 'work.rest.end', input: row, output: all });

// `putOff`: he can still take it back. `rests`: until its time it does not wait for him. `back`: the time has come, and he
// has not answered since.
export type Rest = { state: 'putOff' | 'rests' | 'back'; until: number; due?: number };
// `left`: how long until a moment by the host's clock.
export function restOf({ until, due }: RestRow, left: (moment: number) => number): Rest {
  if (left(until) <= 0) return { state: 'back', until };
  return due !== undefined && left(due) > 0 ? { state: 'putOff', until, due } : { state: 'rests', until };
}

export type Offer = {
  name: 'inAnHour' | 'todayMorning' | 'todayEvening' | 'nextMorning' | 'nextEvening';
  until: number;
};
const hour = 3_600_000;
// The three times he can choose from: one hour from now, then the next two of nine in the morning and eight in the evening
// that are more than an hour away. So none of them is ever past.
export function offersAt(now: number): Offer[] {
  const at = (days: number, hours: number) => {
    const day = new Date(now);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days, hours).getTime();
  };
  const fixed: Offer[] = [
    { name: 'todayMorning', until: at(0, 9) },
    { name: 'todayEvening', until: at(0, 20) },
    { name: 'nextMorning', until: at(1, 9) },
    { name: 'nextEvening', until: at(1, 20) },
  ];
  const later = fixed.filter(({ until }) => until > now + hour);
  return [{ name: 'inAnHour', until: now + hour }, ...later.slice(0, 2)];
}

// Whether the board says that this question is over. One that a read only left out may still be open.
export function isSettled(
  { closed, questions, runs }: { closed: string[]; questions: Question[]; runs: Record<string, string> },
  { key, asked }: Pick<Question, 'key' | 'asked'>,
) {
  const found = questions.find(row => row.key === key);
  if (found?.asked === asked) return !found.waits;
  const began = runs[key.slice(0, key.lastIndexOf('#'))];
  return !!found || closed.includes(key) || (!!began && Date.parse(asked) < Date.parse(began));
}

import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import type { Step, Work } from './work.ts';

// What a step needs of him while nobody has asked him, and that he told its agent to ask. `key` and `since` name the
// need: when the step says something else, or the same anew, that is another one.
const need = z.object({ key: z.string(), since: z.string() });
export type Need = z.infer<typeof need>;
export const needOf = (board: string, { id, needs }: Pick<Step, 'id' | 'needs'>): Need | undefined =>
  needs ? { key: `${board}#${id}`, since: needs.since } : undefined;
export const nameOfNeed = ({ key, since }: Need) => `${key} ${since}`;

export const languages = z.enum(['zh', 'en']);
// What goes out to the agent, exactly as the screen shows it before he presses. `whole`: it is a step of some work, not
// a piece of work by itself.
export const askMeText = (id: string, whole: boolean, language: z.infer<typeof languages>) =>
  language === 'zh'
    ? `請把${whole ? '步驟' : '工作'} ${id} 要我決定的事問成一題。`
    : `Please ask me what I have to decide for ${whole ? 'step' : 'work'} ${id} as one question.`;

// The workspace a board belongs to: the last part of its name. An agent asks on it from there alone.
export const workspaceOf = (key: string) => /:([^:#]+)(?:#[^#]*)?$/.exec(key)?.[1];
// Every step and every piece of work by itself, with its board.
export const needsIn = ({ boards }: Work) => [
  ...boards.purposes.flatMap(({ board, steps }) => steps.map(step => ({ board, step, whole: true }))),
  ...boards.tickets.map(step => ({ board: step.board, step, whole: false })),
];

// `gone`: nobody was there, or the step needed him no more. `closed`: another agent had got the step. `unsure`: the line
// broke while it went out.
const states = ['held', 'sending', 'sent', 'unsure', 'failed', 'gone', 'closed'] as const;
const told = need.extend({
  id: z.string(),
  said: z.string(),
  at: z.string(),
  due: z.number(),
  state: z.enum(states),
});
export type Told = z.infer<typeof told>;
const all = z.object({ rows: z.array(told), now: z.number() });
export type AllTold = z.infer<typeof all>;
const inWorkspace = z.object({ workspaceId: z.string() });
const pressed = all.extend({ refused: z.boolean() });
export const needRead = defineRpc({ name: 'work.need.read', input: z.object({}), output: all });
export const needTell = defineRpc({
  name: 'work.need.tell',
  input: inWorkspace.extend({ ...need.shape, language: languages, press: z.string() }),
  output: pressed,
});
export const needLook = defineRpc({ name: 'work.need.look', input: z.object({ press: z.string() }), output: pressed });
export const needBack = defineRpc({ name: 'work.need.take-back', input: z.object({ id: z.string() }), output: all });

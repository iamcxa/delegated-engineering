import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { talk } from './discussion.ts';
import { isAt, signersOf } from './signers.ts';
import type { Lone, Purpose, Question, Work } from './work.ts';

// What he can take away, and put back. `asked`: when a question was asked, for its number may be given again; else empty.
export const kinds = ['question', 'piece', 'talk'] as const;
const thing = z.object({ kind: z.enum(kinds), key: z.string(), asked: z.string() });
export type Thing = z.infer<typeof thing>;
export const nameOfThing = ({ kind, key, asked }: Thing) => [kind, key, asked].filter(Boolean).join(' ');
export const questionThing = ({ key, asked }: Pick<Question, 'key' | 'asked'>): Thing => ({
  kind: 'question',
  key,
  asked,
});
const stepsOf = (row: Purpose | Lone) => ('steps' in row ? row.steps : [row]);
// Whom it concerns that he takes a piece of work away: who holds it, else the newest of those at it, else who was at it
// last.
export const toldOf = (row: Purpose | Lone) => {
  const { holds, signers } = signersOf(row);
  const at = stepsOf(row).filter(isAt);
  return holds ?? signers.find(by => at.some(step => step.by === by)) ?? signers[0] ?? null;
};
export const pieceThing = (id: string): Thing => ({ kind: 'piece', key: id, asked: '' });
export const talkThing = (key: string): Thing => ({ kind: 'talk', key, asked: '' });

// What stands in the list, also when no record holds it any more. `number`: none for a piece of work with steps.
const about = z.object({ number: z.string().nullable(), title: z.string(), agent: z.string().nullable() });
export const taken = thing.extend(about.shape).extend({ project: z.string() });
export type Taken = z.infer<typeof taken>;

// `gone`: nobody was there to be told, which changes nothing for him. `closed`: there was nothing to take away any more.
const states = ['held', 'sending', 'sent', 'gone', 'unsure', 'closed', 'failed'] as const;
export const acts = z.enum(['away', 'back']);
// What is told beside how far it got. `unheld`: no single agent held the work, so none was stopped. `answered`: the
// question he put back has its answer, so nobody was told to ask it again.
export const note = z.enum(['unheld', 'answered']).optional();
const last = taken
  .omit({ project: true })
  .extend({ id: z.string(), act: acts, at: z.string(), due: z.number(), state: z.enum(states), note })
  // Of a talk, as its record has it now: when he asked and what the agent noted as the answer.
  .extend({
    talk: talk.pick({ asked: true, answer: true, where: true, about: true }).partial({ about: true }).optional(),
  });
// The last thing he did with something: he took it away or put it back.
export type Last = z.infer<typeof last>;
// Whether it is away now. For the five seconds in which he can take that back, everything stands as it was.
export const isAway = ({ act, state }: Pick<Last, 'act' | 'state'>) =>
  (act === 'away') === ['sending', 'sent', 'gone', 'unsure'].includes(state);

// The piece of work that a step belongs to, by its ID.
export const pieceOf = ({ boards }: Work, board: string, ticket: string | null) =>
  boards.purposes.find(row => row.board === board && row.steps.some(step => step.id === ticket))?.id ??
  (boards.tickets.some(row => row.board === board && row.id === ticket) ? `${board}#${ticket}` : undefined);

// Whether an agent may be stopped in the middle of its turn when he takes this piece of work away: it alone holds it, it
// works on it now, and it has no other one still open. Any other is told, for its turn may be about something else.
export function stopsFor(work: Work, piece: string, agent: string) {
  const { purposes, tickets } = work.boards;
  const row = purposes.find(({ id }) => id === piece) ?? tickets.find(({ board, id }) => `${board}#${id}` === piece);
  if (!row || signersOf(row).holds !== agent) return false;
  return stepsOf(row).some(step => step.state === 'working' && step.by === agent) && hasNoOther(work, piece, agent);
}
// One that signed most of an open piece of work counts as having it too.
function hasNoOther({ boards }: Work, piece: string, agent: string) {
  const open = (step: { state: string }) => !['done', 'skipped', 'unfinished'].includes(step.state);
  const has = [
    ...boards.purposes
      .filter(
        row => row.steps.some(step => open(step) && step.by === agent) || (row.by === agent && row.steps.some(open)),
      )
      .map(row => row.id),
    ...boards.tickets.filter(row => open(row) && row.by === agent).map(row => `${row.board}#${row.id}`),
  ];
  return has.every(id => id === piece);
}

const inWorkspace = z.object({ workspaceId: z.string() });
const all = z.object({ rows: z.array(last), now: z.number() });
export type AllTaken = z.infer<typeof all>;
const pressed = all.extend({ refused: z.boolean() });
export const awayRead = defineRpc({ name: 'work.away.read', input: inWorkspace, output: all });
export const awayDo = defineRpc({
  name: 'work.away.do',
  input: inWorkspace.extend({ ...thing.shape, act: acts, press: z.string() }),
  output: pressed,
});
export const awayLook = defineRpc({
  name: 'work.away.look',
  input: inWorkspace.extend({ press: z.string() }),
  output: pressed,
});
export const awayTakeBack = defineRpc({
  name: 'work.away.take-back',
  input: inWorkspace.extend({ id: z.string() }),
  output: all,
});

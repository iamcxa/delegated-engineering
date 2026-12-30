import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { answerStates } from './answer.ts';
import { languages } from './need.ts';
import { signersOf } from './signers.ts';
import type { Work, Lone, Purpose, Step } from './work.ts';

export const location = z.object({
  board: z.string(),
  run: z.string().min(1),
  piece: z.string(),
  step: z.string().nullable(),
});
export type Location = z.infer<typeof location>;
export const locationKey = ({ board, run, piece, step }: Location) => JSON.stringify([board, run, piece, step]);
export function onWork(work: Work, row: Lone | Purpose, step?: Step): Location {
  const piece = 'steps' in row ? row.id : `${row.board}#${row.id}`;
  return { board: row.board, run: work.boards.starts?.[row.board] ?? '', piece, step: step?.id ?? null };
}
export function owner(row: Lone | Purpose, step?: Step) {
  if (step) return step.by;
  const { holds, signers } = signersOf(row);
  return holds ?? (signers.length === 1 ? signers[0] : null);
}
export function locate(work: Work, where: Location) {
  const { boards } = work;
  if (!where.run || boards.starts?.[where.board] !== where.run) return;
  const row =
    boards.purposes.find(p => p.board === where.board && p.id === where.piece) ??
    boards.tickets.find(t => t.board === where.board && `${t.board}#${t.id}` === where.piece);
  if (!row) return;
  const step = 'steps' in row ? row.steps.find(s => s.id === where.step) : undefined;
  if (where.step !== null && !step) return;
  return { row, step, agent: owner(row, step) };
}

const workspace = z.object({ workspaceId: z.string() });
const press = z.string().regex(/^[a-f0-9]{32}$/);
const aim = workspace.extend({ where: location, agent: z.string(), talk: z.string().nullable(), language: languages });
const preview = z.object({ press, along: z.string() });
export type Aim = z.infer<typeof aim>;
export type Preview = z.infer<typeof preview>;
export const prepareWork = defineRpc({ name: 'work.talk.prepare', input: aim, output: preview });
const round = z.object({
  where: location,
  agent: z.string(),
  talk: z.string(),
  number: z.number().nullable(),
  press,
  said: z.string(),
  at: z.string(),
  due: z.number(),
  state: z.enum(answerStates),
  unsure: z.boolean().optional(),
  seen: z.literal(true).optional(),
  reply: z.object({ answer: z.string(), at: z.string() }).optional(),
});
export type Round = z.infer<typeof round>;
export const missed = (r: Round) => ['closed', 'gone', 'failed'].includes(r.state);
const rounds = z.object({
  rows: z.array(round),
  drafts: z.record(z.string(), z.string()),
  now: z.number(),
  refused: z.boolean(),
});
export type Rounds = z.infer<typeof rounds>;
export const readWorkTalks = defineRpc({ name: 'work.talk.read', input: workspace, output: rounds });
export const askWork = defineRpc({
  name: 'work.talk.ask',
  input: aim.extend({ ...preview.shape, said: z.string().regex(/\S/) }),
  output: rounds,
});
export const lookWork = defineRpc({ name: 'work.talk.look', input: workspace.extend({ press }), output: rounds });
export const seenWork = defineRpc({ name: 'work.talk.seen', input: workspace.extend({ press }), output: z.boolean() });
export const undoWork = defineRpc({ name: 'work.talk.undo', input: workspace.extend({ press }), output: rounds });
export const draftWork = defineRpc({
  name: 'work.talk.draft',
  input: workspace.extend({ where: location, text: z.string() }),
  output: z.boolean(),
});

// A piece includes its steps. A step shows its own talks alone.
export function talksHere(rows: Round[], here: Location) {
  const groups = new Map<string, Round[]>();
  for (const row of rows) {
    const { board, run, piece, step } = row.where;
    if (missed(row) || board !== here.board || run !== here.run || piece !== here.piece) continue;
    if (here.step !== null && step !== here.step) continue;
    const group = groups.get(row.talk) ?? [];
    group.push(row);
    groups.set(row.talk, group);
  }
  return [...groups.values()];
}

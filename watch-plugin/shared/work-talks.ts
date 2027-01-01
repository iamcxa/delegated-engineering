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
export function owner(row: Lone | Purpose, step?: Step, by: (step: Step) => string | null = s => s.by) {
  if (step) return by(step);
  const { holds, signers } = signersOf(row, by);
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
const aim = workspace.extend({
  where: location,
  agent: z.string(),
  talk: z.string().nullable(),
  language: languages,
  timeZone: z.string().optional(),
});
const preview = z.object({ press, along: z.string() });
export type Aim = z.infer<typeof aim>;
export type Preview = z.infer<typeof preview>;
export const prepareWork = defineRpc({ name: 'work.talk.prepare', input: aim, output: preview });
export const readWorkContext = defineRpc({
  name: 'work.talk.context',
  input: workspace.extend({ press }),
  output: preview.nullable(),
});

const round = z.object({
  preset: z.enum(['silent', 'stuck']).optional(),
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
export function sameStop(r: Round, step: Step) {
  return (
    r.preset === step.state && r.agent === step.by && Date.parse(r.at) >= Date.parse(step.state_since ?? step.updated)
  );
}

export const missed = (r: Pick<Round, 'state'>) => ['closed', 'gone', 'failed'].includes(r.state);

// A held preset stays where it was pressed. A typed question, even with the same words, counts down in its talk.
export const inTalk = (r: Round) => !missed(r) && !(r.preset && r.state === 'held');

type Attempt = Pick<Round, 'preset' | 'where' | 'said' | 'state' | 'unsure'>;
export function unsent<T extends Attempt>(rows: T[]) {
  const sent = new Set<string>();
  const retried = new Set<string>();
  const failed: T[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    const { board, piece, step } = row.where;
    const box = JSON.stringify([locationKey(row.where), row.preset]);
    // A new run can reuse the ticket. Only resending the same words clears its old failure.
    const words = JSON.stringify([board, piece, step, row.preset, row.said]);
    if (row.state === 'sent' && !row.unsure) {
      sent.add(box);
      retried.add(words);
    } else if (missed(row) && !sent.has(box) && !retried.has(words)) {
      failed.push(row);
    }
  }
  return failed;
}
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
  input: aim.extend({ ...preview.shape, said: z.string().regex(/\S/), preset: z.literal(true).optional() }),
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
export function roundsHere(rows: Round[], here: Location) {
  return rows.filter(
    ({ where }) =>
      where.board === here.board &&
      where.run === here.run &&
      where.piece === here.piece &&
      (here.step === null || where.step === here.step),
  );
}

export function talksHere(rows: Round[], here: Location) {
  const groups = new Map<string, Round[]>();
  for (const row of roundsHere(rows, here)) {
    if (!inTalk(row)) continue;
    const group = groups.get(row.talk) ?? [];
    group.push(row);
    groups.set(row.talk, group);
  }
  return [...groups.values()];
}

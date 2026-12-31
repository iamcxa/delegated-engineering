import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

const titleOf = ({ boards }: Work, by: string | null) =>
  by ? boards.agents[by]?.name || boards.people[by]?.name : undefined;
export function whoOf(work: Work, by: string | null, owner?: string | null) {
  if (!by) return owner ? (work.names[owner] ?? owner) : undefined;
  const seat = work.boards.agents[by]?.seat ?? work.boards.people[by]?.seat;
  return titleOf(work, by) || work.names[by] || (seat && work.names[seat]) || undefined;
}

const stages: Record<string, [string, string]> = {
  scope: ['定範圍', 'scope'],
  build: ['開發', 'build'],
  verify: ['驗證', 'verify'],
  review: ['審查', 'review'],
  learn: ['收尾', 'learn'],
  intent: ['定目標', 'intent'],
  cut: ['拆任務', 'cut'],
  filed: ['交給開發', 'filed'],
  try: ['試做', 'try'],
  intake: ['收件', 'intake'],
  repair: ['修正', 'repair'],
  backlog: ['待排', 'backlog'],
  done: ['做完', 'done'],
};
export const stageName = (stage: string, chinese: boolean) => stages[stage]?.[chinese ? 0 : 1] ?? stage;

const text = z.string().nullable();
const time = z.string();
const why = z.object({ why: z.string(), said: text, where: text }).nullable().default(null);
const name = text.default(null);

// `by`: the agent that signed it, where one did.
const by = text.default(null);
const activity = z.object({ id: z.string(), at: time, by, text, ticket: text.optional() });
// The address comes from an agent's record, so only a web address may become a link.
const webAddress = text.transform(value => (value && /^https?:\/\//i.test(value) ? value : null));
// `open` is the full path while the file is there; `gone` says nothing is at the recorded path any more; `too_big`
// says Paseo's preview of the page would stay blank.
const attached = { path: text, url: webAddress, open: text, gone: z.boolean(), too_big: z.boolean().default(false) };
export const deliverable = z.object({ id: z.string(), at: time, by, title: text, ticket: text, ...attached });
export const step = z.object({
  piece_id: z.string().optional(),
  id: z.string(),
  title: z.string(),
  state: z.enum([
    'done',
    'skipped',
    'waiting',
    'stuck',
    'working',
    'paused',
    'silent',
    'announced',
    'queued',
    'todo',
    'unfinished',
  ]),
  // Since when it is so; null for what has not begun.
  state_since: text,
  news: text.optional(),
  mark: z.object({ text, by }).nullish(),
  last_signed: z.object({ at: time, by: z.string() }).nullish(),
  // What it needs of him while nobody has asked him, in the words of its agent.
  needs: z.object({ what: text, since: time }).nullable().default(null),
  stage: text,
  since: time,
  started: text,
  ended: text,
  note: text,
  estimate: z.number().nullable(),
  line: z.array(
    z.object({ at: time, by, stage: z.string(), notes: z.array(z.object({ at: time, text: z.string() })) }),
  ),
  updated: time,
  by: text,
  waits_for: text,
  waits_for_id: text,
  // The step it waits for is itself stuck.
  waits_for_stuck: z.boolean(),
  percent: z.number().nullable(),
  eta: text,
  detail: text,
  card: text,
  stage_of_card: text,
  questions: z.array(z.string()),
  activity: z.array(activity),
  outputs: z.array(deliverable),
  name,
});
const served = { outcome: text, bet: text, name, why, same_as: text.default(null) };
export const purpose = z.object({
  piece_id: z.string().optional(),
  id: z.string(),
  title: z.string(),
  own_board: z.boolean(),
  board: z.string(),
  workspace: z.string(),
  // The pieces of work its steps belong to as a whole; under a plan each step names its own card instead.
  pieces: z.array(z.string()).default([]),
  started: time,
  finished: text,
  by: text,
  last: time,
  now: z.object({ at: time, text: z.string() }).nullable(),
  steps: z.array(step),
  activity: z.array(activity),
  outputs: z.array(deliverable),
  ...served,
});
// `finished`: when the run of its board ended.
export const lone = step.extend({ board: z.string(), root: text, finished: text.default(null), ...served });
const answer = z.object({ at: time, choice: text, words: text, by: text });
export const question = z.object({
  key: z.string(),
  board: z.string(),
  id: z.string(),
  folder: z.string(),
  workspace: z.string(),
  asked: time,
  by: text,
  title: text,
  question: text,
  options: z.array(z.object({ letter: text, label: text, consequence: text })),
  recommend: text,
  big: text,
  background: text,
  // `picture`: how large it is, for a file the pane can show itself.
  files: z.array(
    z.object({ label: text, ...attached, picture: z.object({ width: z.number(), height: z.number() }).optional() }),
  ),
  ticket: text,
  ticket_title: text,
  // The steps that wait for the question's own step; null when the question names no step.
  holds: z
    .array(z.object({ id: z.string(), title: z.string() }))
    .nullable()
    .default(null),
  earlier: text,
  answer: answer.nullable(),
  waits: z.boolean(),
  root: text,
  outcome: text,
  bet: text,
});
const piece = z.object({
  key: z.string(),
  title: z.string(),
  state: z.enum(['done', 'untried', 'moving', 'stopped', 'todo']),
  stage: text,
  stages: z.array(z.string()).default([]),
  moved: text,
  owner: text,
  pr: text,
  name,
  why,
});
const node = z.object({
  id: z.string(),
  title: z.string(),
  state: piece.shape.state,
  moved: text,
  pieces: z.array(piece),
  name,
  why,
});
const outcome = node.extend({ bets: z.array(node) });
const person = z.object({ name: text, seat: text, workspaceId: text.optional() });
// Every open agent: what its own labels name, and the agent that made it.
const maker = person
  .extend({ seat: text.optional() })
  .extend({ created: text, parent: text, task: text, ticket: text });

const waitFor = z.object({
  question: z.string().optional(),
  asked: time.optional(),
  piece: z.string().optional(),
  day: text.optional(),
});
const link = z.object({ board: z.string(), run: time, ticket: text });
const registered = z.object({
  id: z.string(),
  title: z.string(),
  owner: text,
  place: z.enum(['doing', 'next', 'waiting', 'paused', 'done']),
  order: z.number(),
  at: time,
  legacy: z.boolean(),
  quiet: z.boolean().optional(),
  link: link.nullish(),
  wait: waitFor.nullish(),
  until: text.optional(),
  agreed: text.optional(),
  allowed: text.optional(),
  requested: z.object({ at: time, to: z.string() }).nullish(),
  released: waitFor.extend({ reason: z.string() }).nullish(),
});
export type Registered = z.infer<typeof registered>;
const register = z.object({
  pieces: z.array(registered),
  failed: z.array(z.string()),
  warnings: z.array(z.string()).optional(),
  cut: z.boolean().optional(),
  events: z.array(
    z.object({
      v: z.number(),
      kind: z.string(),
      at: time,
      by: z.string(),
      id: z.string(),
      ids: z.array(z.string()).optional(),
      owner: text.optional(),
      to: text.optional(),
      swap: text.optional(),
      at_limit: z.boolean().optional(),
    }),
  ),
});

const records = z.object({
  register: register.optional(),
  issues: z
    .array(
      z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('board'), name: z.string() }),
        z.object({ kind: z.literal('register') }),
        z.object({ kind: z.literal('lines'), name: z.string(), count: z.number() }),
      ]),
    )
    .optional(),
  at: time,
  outcomes: z.array(outcome),
  loose: z.array(piece),
  boards: z.object({
    purposes: z.array(purpose),
    tickets: z.array(lone),
    questions: z.array(question),
    // Each board that was read, with the time before which no question it was asked can wait any more; and the questions
    // that its record settles without holding the line that asks them, with the answer of those that got one.
    starters: z.array(z.string()).optional(),
    starts: z.record(z.string(), time).optional(),
    runs: z.record(z.string(), time).default({}),
    closed: z.array(z.string()).default([]),
    answered: z.record(z.string(), answer.extend({ since: time })).default({}),
    // Of the open agents only those that a row of a board names.
    people: z.record(z.string(), person),
    // Whether `agents` was read whole. If not, or if nothing says so, one that is not in it may still be there.
    agents_read: z.boolean().default(false),
    agents: z.record(z.string(), maker).default({}),
    seats: z.record(z.string(), z.string()).default({}),
  }),
  names: z.record(z.string(), z.string()).default({}),
  failed: z.array(z.string()),
});
export const work = records.extend({ register: register.required({ cut: true }).optional() });
export type Work = z.infer<typeof records>;
export type Purpose = z.infer<typeof purpose>;
export type Step = z.infer<typeof step>;
export type Lone = z.infer<typeof lone>;
export type Maker = z.infer<typeof maker>;
export type Question = z.infer<typeof question>;
export type Outcome = z.infer<typeof outcome>;
export type Piece = z.infer<typeof piece>;
export type Deliverable = z.infer<typeof deliverable>;
export type Activity = z.infer<typeof activity>;

// `open`: the questions he has open, wanted also when they no longer wait. `agents`: another text whenever another
// agent is there, or one has another name or work.
const pending = z.enum(['boards', 'work', 'refresh']);
const workRequest = z.object({
  token: z.string().optional(),
  phase: pending.or(z.literal('open')).optional(),
  workspaceId: z.string(),
  open: z.array(z.string()).optional(),
  agents: z.string().optional(),
});
export const moveRequest = z.object({
  workspaceId: z.string(),
  act: z.enum(['first', 'request']),
  id: z.string().regex(/^P[0-9]+$/),
  owner: z.string().min(1),
});
export type PieceMove = z.infer<typeof moveRequest>;
const pendingPiece = moveRequest.extend({ until: z.number().optional(), why: z.string().optional() });
export type PendingPiece = z.infer<typeof pendingPiece>;
const pressState = pendingPiece.nullable();
export const pieceMove = defineRpc({ name: 'work.piece', input: moveRequest, output: pressState });
export const pieceState = defineRpc({
  name: 'work.piece.state',
  input: z.object({ workspaceId: z.string(), undo: pendingPiece.optional() }),
  output: pressState,
});

export function joined(boards: Work, history: Work): Work {
  return { ...boards, outcomes: history.outcomes, loose: history.loose, failed: [...boards.failed, ...history.failed] };
}

// These values are absent on the wire, but the page reads the same rows as before.
const screenPiece = registered.omit({ agreed: true }).extend({
  owner: text.default(null),
  link: link
    .extend({ ticket: text.default(null) })
    .nullable()
    .default(null),
  wait: registered.shape.wait.default(null),
  until: text.default(null),
  allowed: text.default(null),
  requested: registered.shape.requested.default(null),
  released: registered.shape.released.default(null),
});
const screenRegister = z.object({
  pieces: z.array(screenPiece),
  events: register.shape.events.default([]),
  failed: register.shape.failed.default([]),
});
const screenWork = records.extend({ register: screenRegister.optional() });
export type ScreenWork = z.input<typeof screenWork>;

const full = z.object({
  work: screenWork.nullable(),
  why: z.string().nullable(),
  token: z.string().optional(),
  pending: pending.optional(),
  // On a history failure, the last successful read, or null if there hasn't been one.
  historyFailed: time.nullish(),
});
const same = z.strictObject({
  token: z.string(),
  checkedAt: time,
  work: z.never().optional(),
  why: z.never().optional(),
  pending: z.never().optional(),
  historyFailed: z.never().optional(),
});
export const workRead = defineRpc({
  name: 'work.read',
  input: workRequest,
  output: z.union([full, same]),
});

// The answer that the record holds for a question while no line asks it. A board may give its number to another one, so
// only an answer that came after this one was asked is meant, and only while the number was not given again.
export function receiptOf(
  { answered }: Pick<Work['boards'], 'answered'>,
  { key, asked }: Pick<Question, 'key' | 'asked'>,
) {
  if (!answered[key]) return undefined;
  const { since, ...answer } = answered[key];
  const [from, on, to] = [since, asked, answer.at].map(Date.parse);
  return from <= on && on <= to ? answer : undefined;
}

type There = { workspaceId?: string | null; archivedAt?: string | null };
// Whether an agent is there to read an answer: open, and where a workspace is asked for, not known to be in another.
export const isThere = (agent: There | undefined, workspace?: string) =>
  !!agent && !agent.archivedAt && (!workspace || !agent.workspaceId || agent.workspaceId === workspace);
// Whether the agents, as a read of the boards lists them, say that this one is not in that workspace any more.
export const hasLeft = ({ agents, agents_read }: Work['boards'], id: string, workspace?: string) =>
  id in agents ? !isThere(agents[id], workspace) : agents_read;

// Whether the one an answer is for is there: the agent he named, else the asker, who works on the board only from its
// own workspace.
export const hasReader = (agents: Record<string, There>, { by, workspace }: Question, to?: string | null) =>
  isThere(agents[to ?? by ?? ''], to ? undefined : workspace);
// Whether that one is known to be gone. While the list of agents cannot be read, nobody is.
export const isAway = (
  boards: Pick<Work['boards'], 'agents' | 'agents_read'>,
  question: Question,
  to?: string | null,
) => boards.agents_read && !hasReader(boards.agents, question, to);

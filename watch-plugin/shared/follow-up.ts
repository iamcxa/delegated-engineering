import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

const text = z.string().nullable();
// What he goes on from, kept with his words: the record may drop it later. `question`: an agent asked him that one.
export const followed = z.object({
  kind: z.enum(['talk', 'question']),
  key: z.string(),
  // The main folder of the project whose record holds it. Another project neither shows it nor sends to its agent.
  project: z.string(),
  agent: z.string(),
  asked: z.string(),
  said: z.string(),
  answer: text,
  // The last of his follow-ups on it that was answered: he goes on from there.
  last: z.object({ said: z.string(), answer: z.string() }).optional(),
});
export type Followed = z.infer<typeof followed>;

// How far one is. `sending`: it is being handed over, so nobody has it for certain. `waiting`: the agent is at work.
// `unseen`: its turn is over and no entry is his with certainty. `chat`: the agent noted his words and no answer.
// `unsure`: the host stopped or lost the line while it went out.
export const followStates = [
  'held',
  'sending',
  'waiting',
  'unseen',
  'unsure',
  'answered',
  'chat',
  'failed',
  'gone',
] as const;
const followUp = z.object({
  id: z.string(),
  press: z.string().optional(),
  // The recipient of a talk, which has no board question to look up.
  agent: z.string().optional(),
  key: z.string(),
  said: z.string(),
  // When it went out, or will.
  sent: z.string(),
  state: z.enum(followStates),
  answer: text,
});
export type FollowUp = z.infer<typeof followUp>;

// `now`: the host's clock, which `sent` is told by.
const threads = z.object({ rows: z.array(followUp), drafts: z.record(z.string(), z.string()), now: z.number() });
export type Threads = z.infer<typeof threads>;
const inWorkspace = z.object({ workspaceId: z.string() });
export const followRead = defineRpc({ name: 'work.follow.read', input: inWorkspace, output: threads });
export const followAsk = defineRpc({
  name: 'work.follow.ask',
  input: inWorkspace.extend({
    kind: followed.shape.kind,
    key: z.string(),
    said: z.string().regex(/\S/),
    press: z.string(),
  }),
  output: threads.extend({ refused: z.boolean() }),
});
// As `lookForAnswer`.
export const followLook = defineRpc({
  name: 'work.follow.look',
  input: inWorkspace.extend({ press: z.string() }),
  output: threads.extend({ refused: z.boolean() }),
});
export const followBack = defineRpc({
  name: 'work.follow.take-back',
  input: inWorkspace.extend({ id: z.string() }),
  output: threads,
});
export const followDraft = defineRpc({
  name: 'work.follow.draft',
  input: inWorkspace.extend({ key: z.string(), text: z.string() }),
  output: threads,
});

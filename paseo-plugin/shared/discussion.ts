import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

const text = z.string().nullable();
// One thing he asked an agent, with the agent's words for its answer. `before` is the entry it goes back to.
export const talk = z.object({
  id: z.string(),
  agent: z.string(),
  asked: z.string(),
  sent: text,
  settled: text,
  said: z.string(),
  answer: text,
  // `unsure`: asked, and nobody knows whether it arrived. The panel gives it; the command says `asking` with an `error`.
  state: z.enum(['asking', 'answered', 'chat', 'failed', 'withdrawn', 'unsure']),
  via: z.string(),
  about: text,
  before: text,
  error: text,
  // The one he knows it by, given by the panel; none when that could not be read or saved.
  number: z.number().nullable().default(null),
});
export type Talk = z.infer<typeof talk>;
const people = z.record(z.string(), z.object({ name: text, closed: z.boolean() }));

// What `de fleet discussion` prints. `entries` is null when the record cannot be read, and `why` says the reason.
export const discussion = z.object({
  entries: z.array(talk).nullable(),
  agents: people,
  unplaced: z.number(),
  older_dropped: z.boolean(),
  why: text,
  // What could not be used, so that a list with something left out does not look whole.
  failed: z.array(z.string()).default([]),
});
export type Discussion = z.infer<typeof discussion>;

export const discussionRequest = z.object({
  workspaceId: z.string(),
  // The open agent and those above it, the nearest first.
  line: z.array(z.string()),
  // He took the filter off: the rows are everybody's, and `of` still names whose they would be.
  off: z.boolean(),
  find: z.string(),
  limit: z.number().int().positive(),
});
export const discussionRead = defineRpc({
  name: 'work.discussion',
  input: discussionRequest,
  output: z.union([
    // `kept`: the entries he went on from, which the panel holds itself.
    z.object({ why: z.string(), agents: people, kept: z.array(talk) }),
    z.object({
      why: z.null(),
      // The nearest agent of the line that he asked something.
      of: text,
      all: z.number(),
      found: z.number(),
      older_dropped: z.boolean(),
      // The day of the oldest entry there is.
      since: text,
      agents: people,
      failed: z.array(z.string()),
      rows: z.array(talk),
    }),
  ]),
});
export type Talks = z.infer<typeof discussionRead.output>;

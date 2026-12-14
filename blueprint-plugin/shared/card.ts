import { defineRpc, defineSettings } from '@getpaseo/plugin';
import { z } from 'zod';

// Each of these becomes a file name or a command argument on the daemon machine.
export const agentId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
export const cardId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/);
export const questionId = z.string().regex(/^Q[0-9]{1,9}$/);
export const choice = z.string().regex(/^[A-Za-z]$/);

export const DEFAULT_MAP = 'docs/plan/.spacedock-state/blueprint/map.json';

export const settings = defineSettings({
  id: 'blueprint',
  scope: 'host',
  version: 1,
  schema: z.object({ mapPath: z.string().max(1000).default(DEFAULT_MAP) }),
});

const card = z.object({ id: z.string(), name: z.string().optional() });

const ticket = z.looseObject({
  id: z.string(), status: z.string(), title: z.string().optional(), estimateMin: z.number().optional(),
  stage: z.string().optional(), waitsFor: z.string().optional(),
});
const question = z.looseObject({
  id: z.string(), title: z.string().optional(), question: z.string().optional(), recommend: z.string().optional(), ticket: z.string().optional(),
  options: z.array(z.looseObject({ letter: z.string(), label: z.string().optional() })).optional(),
  answer: z.looseObject({ choice: z.string(), label: z.string().optional(), words: z.string().optional() }).nullable(),
});
const activity = z.looseObject({ id: z.string(), text: z.string(), ticket: z.string().optional() });
const deliverable = z.looseObject({ id: z.string(), title: z.string().optional(), path: z.string().optional(), url: z.string().optional(), ticket: z.string().optional() });
const stuck = z.looseObject({ kind: z.string(), ticket: z.string().optional(), reason: z.string().optional() });

// What `card show --json` prints for a card it can read.
export const shown = z.looseObject({
  card, tickets: z.array(ticket), questions: z.array(question), activity: z.array(activity),
  deliverables: z.array(deliverable), stuck: z.array(stuck), next: z.string(),
});
export type Shown = z.infer<typeof shown>;

// Where the agent's card comes from: its own binding, the card its first officer's dispatch carried, or nowhere.
const origin = z.enum(['binding', 'dispatch', 'none']);

// `error` and `next` are the tool's own words, passed on unchanged.
const refused = z.object({ error: z.string(), next: z.string().optional(), card: card.optional() });

export const cardRecord = defineRpc({
  name: 'card.record',
  input: z.object({ agentId, cardId: cardId.optional() }),
  output: z.discriminatedUnion('state', [
    // The repo has no map and none is set, so there is nothing to read and nothing wrong.
    z.object({ state: z.literal('absent'), looked: z.array(z.string()) }),
    z.object({ state: z.literal('record'), origin, parent: z.string().optional(), own: z.boolean(), record: shown }),
    z.object({ state: z.literal('none'), origin: z.literal('none'), ...refused.shape }),
    z.object({ state: z.literal('unreadable'), origin, parent: z.string().optional(), ...refused.shape }),
  ]),
});
export type CardRecord = z.infer<typeof cardRecord.output>;

const listed = z.object({ id: z.string(), text: z.string(), level: z.string(), status: z.string().optional(), parents: z.array(z.string()) });
export type Listed = z.infer<typeof listed>;

export const cardList = defineRpc({
  name: 'card.list',
  input: z.object({ agentId }),
  output: z.discriminatedUnion('state', [
    z.object({ state: z.literal('listed'), map: z.string(), cards: z.array(listed) }),
    z.object({ state: z.literal('unreadable'), ...refused.shape }),
  ]),
});

const changed = z.discriminatedUnion('state', [
  z.object({ state: z.literal('done'), card: card.optional() }),
  z.object({ state: z.literal('refused'), ...refused.shape }),
]);

export const cardUse = defineRpc({ name: 'card.use', input: z.object({ agentId, cardId }), output: changed });
export const cardUnbind = defineRpc({ name: 'card.unbind', input: z.object({ agentId }), output: changed });

export const questionAnswer = defineRpc({
  name: 'question.answer',
  input: z.object({ agentId, questionId, choice, words: z.string().max(2000).optional() }),
  output: z.discriminatedUnion('state', [
    z.object({ state: z.literal('answered') }),
    z.object({ state: z.literal('refused'), error: z.string() }),
  ]),
});

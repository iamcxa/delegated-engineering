import type { Question } from './work.ts';
import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

// How long he can take back what he sent, before it goes out.
export const holdFor = 5_000;
// How long an agent may take to begin on what it was just sent.
export const settling = 8_000;
// How long an agent that runs may be taken to be at what he wrote. That its turn got his words is a guess: Paseo does not
// say what a turn is about. So after this the question waits for him again, also while the agent works.
export const guessFor = 600_000;
export const answerStates = ['held', 'sending', 'sent', 'gone', 'closed', 'failed'] as const;
// What he pressed or wrote, exactly. Progress holds what the asking agent noted, and agents reword it.
const prior = z.object({
  choice: z.string().nullable(),
  said: z.string(),
  words: z.string().nullable(),
  at: z.string(),
});
export type Prior = z.infer<typeof prior>;
export const given = z.object({
  kind: z.enum(['ask', 'answer']).optional(),
  from: prior.optional(),
  linked: z.object({ answer: z.string(), at: z.string() }).optional(),
  key: z.string(),
  asked: z.string(),
  said: z.string(),
  choice: z.string().nullable(),
  // What he wrote beside an option; without one his words are what he said.
  words: z.string().nullable().default(null),
  to: z.string().nullable(),
  at: z.string(),
  // When it goes out; after that, when it went out.
  due: z.number(),
  state: z.enum(answerStates),
  // The host stopped or lost the line while it went out: nobody knows whether it arrived, so nothing on record is taken
  // for its receipt.
  unsure: z.literal(true).optional(),
  // Which press of his it came from.
  press: z.string().optional(),
});
export type Given = z.infer<typeof given>;
// Whether two texts hold the same words: only spaces and line ends may differ.
const even = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();
export const sameWords = (one: string | null, other: string | null) => even(one) === even(other);

export const answerTarget = z.object({
  agent: z.string().optional(),
  project: z.string().optional(),
  drop: z.string().optional(),
  key: z.string(),
  id: z.string(),
  title: z.string(),
  folder: z.string(),
  workspace: z.string(),
  asked: z.string(),
});
export type AnswerTarget = z.infer<typeof answerTarget>;

// `drafts`: what he wrote, by the `boxOf` a question, and the letter of the option he chose, by `optionOf` that box;
// neither is sent yet.
// `now`: the host's clock, which `due` is told by; that of the screen may be another.
const kept = z.object({
  history: z.array(given).optional(),
  given: z.array(given),
  drafts: z.record(z.string(), z.string()),
  now: z.number(),
});
// A board may give the key of a question it removed to another one, so a question is its key and the time it was asked.
export const boxOf = ({ key, asked }: Pick<Given, 'key' | 'asked'>) => `${key} ${asked}`;
export const inOwnWords = 'own';
export const optionOf = (box: string) => `${box} option`;
// One of the answers that stood for a box, by the press it came from; two of them may have the same time. Older ones kept
// no press.
export const idIn = (box: string, { press, at }: Pick<Given, 'press' | 'at'>) => `${box} ${press ?? at}`;
export type Kept = z.infer<typeof kept>;

// The screen names the question and what he pressed or wrote; the server reads the rest from the board itself.
// `to` hands the words to another agent, when the one that asked is gone.
const written = z.string().regex(/\S/);
const answer = z.union([z.object({ choice: z.string(), words: written.optional() }), z.object({ words: written })]);
export type Said = z.infer<typeof answer>;
const pressed = z.object({
  kind: z.enum(['ask', 'answer']).optional(),
  change: z.string().optional(),
  workspaceId: z.string(),
  key: z.string(),
  asked: z.string(),
  answer,
  to: z.string().nullable(),
  press: z.string(),
});
export type PressedOn = z.infer<typeof pressed>;
export const giveAnswer = defineRpc({
  name: 'work.answer.give',
  input: pressed,
  // `refused`: another answer to it is on its way, and this one is his draft.
  output: kept.extend({ refused: z.boolean(), missing: z.boolean().optional(), changed: z.string().optional() }),
});
// Asked when a press got no reply. `refused`: the host does not have it, and will not take it any more.
export const lookForAnswer = defineRpc({
  name: 'work.answer.look',
  input: pressed,
  output: kept.extend({ refused: z.boolean() }),
});
export const takeAnswerBack = defineRpc({
  name: 'work.answer.take-back',
  input: z.object({ id: z.string() }),
  output: kept,
});
export const draftAnswer = defineRpc({
  name: 'work.answer.draft',
  input: z.object({ box: z.string(), text: z.string() }),
  output: kept,
});
// Whether each of these agents seems to be at what he sent it at `since`. Nothing of it is kept.
export const lookAtWork = defineRpc({
  name: 'work.answer.at-work',
  input: z.object({ sent: z.array(z.object({ agent: z.string(), since: z.number() })) }),
  output: z.object({ at: z.array(z.union([z.boolean(), z.literal('queued')])) }),
});
export const spokeAfter = defineRpc({
  name: 'work.answer.spoke',
  input: z.object({ agent: z.string(), since: z.number() }),
  output: z.boolean(),
});
export const readAnswers = defineRpc({ name: 'work.answer.read', input: z.object({}), output: kept });
const queuedPress = z.object({ agent: z.string(), press: z.string() });
export type QueuedPress = z.infer<typeof queuedPress>;
export const checkQueue = defineRpc({
  name: 'work.answer.queue',
  input: z.object({ sent: z.array(queuedPress) }),
  output: z.object({ paused: z.array(z.string()) }),
});

function picked({ answer, options }: Question) {
  const choice = even(answer?.choice ?? null);
  if (!/^[A-Z]/.test(choice)) return;
  const option = options.find(row => row.letter === choice[0]);
  if (!option) return;
  const rest = choice.slice(1);
  if (!rest || /^(?: ?[,，、:：;；.。(（]| \p{Pd}) ?\S/u.test(rest)) return option;
  const label = even(option.label);
  if (label && rest.startsWith(` ${label}`)) return option;
}

const quotes = ['「」', '『』', '“”', '‘’', '""', "''"];

export function matches(question: Question, prior: Prior) {
  if (prior.choice !== null) return picked(question)?.letter === prior.choice;
  const text = even(question.answer?.words ?? null);
  const said = even(prior.said);
  if (!said) return false;
  if (text === said) return true;
  const prefix = /^(Q\d+) *[:：]? */.exec(text);
  const body = prefix && prefix[1] === question.id ? text.slice(prefix[0].length) : text;
  if (body === said) return true;
  return quotes.some(pair => body.startsWith(pair[0]) && body.endsWith(pair[1])) && body.slice(1, -1).trim() === said;
}

// The editor may have opened between delivery and the agent recording that answer.
export function recordedSince(question: Question, last: Given | undefined, change: string) {
  const { answer, by } = question;
  const sent = sentAnswer(last);
  return (
    !!answer &&
    !!last &&
    sent?.at === change &&
    answer.by === (last.to ?? by) &&
    Date.parse(answer.at) >= last.due &&
    matches(question, sent)
  );
}

// A reply explains the change. Only the board can confirm that it was recorded.
export function currentAnswer(q: Question, last?: Given): Prior | undefined {
  const a = q.answer;
  const sent = sentAnswer(last);
  if (!a) return sent;
  if (sent && recordedSince(q, last, sent.at)) return { ...sent, at: a.at };
  const option = picked(q);
  if (option?.letter) return { at: a.at, choice: option.letter, said: option.label ?? option.letter, words: a.words };
  return { at: a.at, choice: null, said: a.words ?? a.choice ?? '', words: null };
}

function sentAnswer(last?: Given): Prior | undefined {
  if (last?.kind === 'answer' && last.state === 'sent' && !last.unsure && !last.linked && !last.from) {
    const { at, choice, said, words } = last;
    return { at, choice, said, words };
  }
  return undefined;
}

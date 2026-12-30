import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { given } from './answer.ts';

const id = z.string().regex(/^P[1-9]\d*$/);
const text = z.string().nullable();
const version = z.object({
  at: text,
  zh: text,
  en: text,
  translation: z.enum(['pending', 'failed']).optional(),
});
const source = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('correction'), quote: text, agent: text, name: text, at: text }),
  z.object({ kind: z.literal('close'), slug: z.string() }),
]);
export const practices = z.array(
  z.object({
    id,
    rev: z.number().int().positive(),
    seen: z.boolean(),
    active: z.boolean(),
    source: source.nullable(),
    removedAt: text,
    versions: z.array(version).min(1),
  }),
);
export type Practice = z.infer<typeof practices>[number];
export const agentText = (row: Practice) => [...row.versions].reverse().find(v => v.en)?.en ?? '';
export const titleOfPractice = (row: Practice) => row.versions.at(-1)?.zh ?? agentText(row);
const edit = z.object({
  action: z.enum(['remove', 'restore', 'rewrite']),
  id,
  rev: z.number().int().positive(),
  words: z.string().regex(/\S/).optional(),
  press: z.string().min(1),
});
const request = z.union([
  edit,
  z.object({ action: z.literal('translate'), id }),
  z.object({ action: z.enum(['read', 'open']) }),
  z.object({ action: z.literal('seen'), ids: z.array(id).min(1) }),
  z.object({ action: z.enum(['cancel', 'look']), press: z.string().min(1) }),
]);
export type PracticeRequest = z.infer<typeof request>;
const result = z.object({ rows: practices, changes: z.array(given), now: z.number(), refused: z.boolean() });
export type PracticeResult = z.infer<typeof result>;
export const projectPractices = defineRpc({
  name: 'work.practices',
  input: z.object({ workspaceId: z.string().min(1), request }),
  output: result,
});

import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { question, type Question } from './work.ts';

// What he was asked and answered: for one purpose (`of`), by a team (`by`), or all; `find` searches the questions
// and his answers.
const askedRequest = z.object({
  workspaceId: z.string(),
  of: z.string().nullable(),
  by: z
    .union([z.string(), z.array(z.string())])
    .nullable()
    .default(null),
  find: z.string(),
  limit: z.number().int().positive(),
});
export const askedRead = defineRpc({
  name: 'work.asked',
  input: askedRequest,
  output: z.object({ all: z.number(), found: z.number(), rows: z.array(question) }),
});
export type Asked = z.infer<typeof askedRead.output>;

// What a search looks through: the question and his answer.
export function textOf({ id, title, question, answer, options }: Question) {
  const picked = options.find(option => option.letter === answer?.choice)?.label;
  return [id, title, question, answer?.words, picked].join(' ').toLowerCase();
}

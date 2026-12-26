import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

const workspaceId = z.string().min(1);
const pages = z.record(z.string().regex(/^docs\/[a-z0-9][a-z0-9-]*[a-z0-9]\/README\.md$/), z.string().nullable());
const unreadable = z.array(z.object({ path: z.string(), reason: z.enum(['encoding', 'unreadable', 'parse']) }));
const snapshot = z.object({
  pages,
  skipped: z.array(z.string()).optional(),
  unreadable: unreadable.optional(),
  availability: z.enum(['no-project', 'no-writer']).optional(),
  extensions: z.record(z.string(), z.array(z.string())).optional(),
  projectKey: z.string(),
  version: z.string(),
});
export const readEditor = defineRpc({ name: 'flow.editor.read', input: z.object({ workspaceId }), output: snapshot });
export const applyEditor = defineRpc({
  name: 'flow.editor.apply',
  input: z.object({ workspaceId, base: pages, actions: z.array(z.record(z.string(), z.unknown())) }),
  output: z.union([
    z.object({ status: z.enum(['saved', 'stale']), current: snapshot }),
    z.object({
      status: z.literal('refused'),
      kind: z.string(),
      reason: z.string(),
      path: z.string().optional(),
      actionIndex: z.number().int().nonnegative().optional(),
    }),
  ]),
});

export const readSkills = defineRpc({
  name: 'flow.editor.skills',
  input: z.object({ workspaceId }),
  output: z.object({
    complete: z.boolean(),
    uncertainNames: z.array(z.string()).optional(),
    skills: z.array(
      z.object({
        name: z.string(),
        description: z.string(),
        source: z.enum(['project', 'plugin', 'user']),
      }),
    ),
  }),
});

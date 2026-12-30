import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

const row = z.object({
  workspaceId: z.string(),
  serverId: z.string(),
  machine: z.string(),
  remote: z.boolean(),
  workspace: z.string(),
  project: z.string().nullable(),
  title: z.string().nullable(),
  since: z.string().nullable(),
  target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('progress') }),
    z.object({ kind: z.literal('permission'), agentId: z.string() }),
    z.object({ kind: z.literal('stuck') }),
  ]),
});

export const inventory = defineRpc({
  name: 'fleet.inventory',
  permissions: 'workspace.read',
  input: z.object({}),
  output: z.object({ rows: z.array(row), unread: z.array(z.string()) }),
});

export type Row = z.infer<typeof row>;

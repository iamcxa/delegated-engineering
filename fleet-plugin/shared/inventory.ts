import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import { fleetEvent } from './events.ts';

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

export const workspaceStates = ['waiting', 'stuck', 'running', 'parked'] as const;
const workspace = row.pick({ serverId: true, workspaceId: true, workspace: true, machine: true, remote: true }).extend({
  projectId: z.string().nullable(),
  project: z.string().nullable(),
  repository: z.string().nullable(),
  repositoryUnread: z.boolean(),
  state: z.enum(workspaceStates),
  stateIncomplete: z.boolean(),
});

export const inventory = defineRpc({
  name: 'fleet.inventory',
  permissions: 'workspace.read',
  input: z.object({ scope: z.enum(['all', 'local', 'connected']).default('all') }),
  output: z.object({
    rows: z.array(row), workspaces: z.array(workspace), unread: z.array(z.string()),
    answers: z.object({ total: z.number(), median: z.number(), p90: z.number() }).nullable(),
    answersUnread: z.boolean(),
    events: z.array(fleetEvent),
  }),
});

export type Row = z.infer<typeof row>;
export type Workspace = z.infer<typeof workspace>;
export type AnswerSummary = NonNullable<z.infer<typeof inventory.output>['answers']>;

const project = z.object({
  serverId: z.string(), projectId: z.string(), name: z.string(), git: z.boolean(),
});
export const projects = defineRpc({
  name: 'fleet.projects',
  permissions: 'workspace.read',
  input: z.object({}),
  output: z.object({ projects: z.array(project), unread: z.array(z.string()) }),
});
export type Project = z.infer<typeof project>;

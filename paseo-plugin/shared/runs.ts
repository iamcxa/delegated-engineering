import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

// What `de flow runs --json` prints, every key named: the screen and the command line read the same facts.
const agent = z.strictObject({ id: z.string(), name: z.string().nullable(), status: z.string().nullable() });
export const flowRun = z.strictObject({
  workflow: z.string(), slug: z.string(), title: z.string(), stage: z.string(), started: z.boolean(),
  stage_since: z.string().nullable(), stage_minutes: z.number().int().nonnegative().nullable(),
  judged: z.boolean(), waiting: z.boolean(),
  worker: agent.nullable(), first_officer: agent.nullable(),
  pr: z.strictObject({ number: z.number().int(), state: z.string().nullable(), draft: z.boolean().nullable() }).nullable(),
  pr_missing: z.string().nullable(),
  stuck: z.boolean(),
  reasons: z.array(z.strictObject({ code: z.enum(['gate', 'quiet', 'notice-unsent', 'notice-unacted']), minutes: z.number().int().nonnegative().optional() })),
});
export type FlowRun = z.infer<typeof flowRun>;
export const runsPrinted = z.strictObject({
  root: z.string(), watched: z.boolean(), stopped_minutes: z.number().positive().nullable(),
  workflows: z.array(z.string()), runs: z.array(flowRun), failed: z.array(z.string()),
});

export const flowRuns = defineRpc({
  name: 'flow.runs',
  input: z.strictObject({ workspaceId: z.string().min(1).max(200) }),
  // What the tool or an error said stays on the server: the screen gets the runs and how many reads failed.
  output: z.discriminatedUnion('state', [
    z.object({ state: z.literal('shown'), watched: z.boolean(), limit: z.number().positive().nullable(), runs: z.array(flowRun), unread: z.number().int().nonnegative() }),
    z.object({ state: z.literal('failed') }),
    z.object({ state: z.literal('no-workspace') }),
  ]),
});
export type FlowRunsResult = z.infer<typeof flowRuns.output>;

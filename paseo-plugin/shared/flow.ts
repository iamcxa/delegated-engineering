import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const flowNamePattern = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
const name = z.string().max(100).regex(flowNamePattern);
const workspaceId = z.string().min(1).max(200);

export const flowStage = z.looseObject({
  name: z.string(),
  'feedback-to': z.string().optional().catch(undefined),
  rounds: z.number().optional().catch(undefined),
  'on-limit': z.string().optional().catch(undefined),
  tell: z.string().optional().catch(undefined),
});
export type FlowStage = z.infer<typeof flowStage>;

export const flowWorkflow = z.object({
  name: z.string(),
  path: z.string(),
  stages: z.array(flowStage),
  lines: z.array(z.looseObject({ from: z.string(), to: z.string(), kind: z.string() })),
});
export type FlowWorkflow = z.infer<typeof flowWorkflow>;

export const flowUnreadable = z.object({ path: z.string(), line: z.string() });
export const flowShown = z.object({ workflows: z.array(flowWorkflow), unreadable: z.array(flowUnreadable) });

export const flowRead = defineRpc({
  name: 'flow.read',
  input: z.strictObject({ workspaceId }),
  output: z.discriminatedUnion('state', [
    z.object({ state: z.literal('no-workspace') }),
    z.object({ state: z.literal('no-tool'), missing: z.string() }),
    z.object({ state: z.literal('refused'), project: z.string(), line: z.string() }),
    z.object({
      state: z.literal('shown'), project: z.string(), workflows: z.array(flowWorkflow), unreadable: z.array(flowUnreadable),
      committed: z.array(z.string()),
    }),
  ]),
});
export type FlowReadResult = z.infer<typeof flowRead.output>;

export const flowCheck = defineRpc({
  name: 'flow.check',
  input: z.strictObject({ workspaceId, workflow: name }),
  output: z.object({ exit: z.number().int(), lines: z.array(z.string()) }),
});

const loopTarget = { workflow: name, stage: name };
export const flowAction = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), workflow: name }),
  z.strictObject({ kind: z.literal('stage'), ...loopTarget }),
  z.strictObject({ kind: z.literal('back-to'), ...loopTarget, to: name }),
  z.strictObject({ kind: z.literal('rounds'), ...loopTarget, rounds: z.number().int().min(1).max(1_000_000) }),
  z.strictObject({ kind: z.literal('on-limit'), ...loopTarget, value: z.enum(['ask', 'close-rejected']) }),
  z.strictObject({ kind: z.literal('tell'), ...loopTarget, text: z.string().min(1).max(2000) }),
]);
export type FlowAction = z.infer<typeof flowAction>;

export const flowAct = defineRpc({
  name: 'flow.act',
  input: z.strictObject({ workspaceId, action: flowAction }),
  output: z.object({ exit: z.number().int(), line: z.string() }),
});

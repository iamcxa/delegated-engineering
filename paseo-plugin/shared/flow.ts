import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const flowNamePattern = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
const name = z.string().regex(flowNamePattern);
export const roundsPattern = /^[1-9][0-9]*$/;
const workspaceId = z.string().min(1).max(200);

export const flowStage = z.looseObject({
  name: z.string(),
  'feedback-to': z.string().optional().catch(undefined),
  rounds: z.string().regex(roundsPattern).optional().catch(undefined),
  'on-limit': z.string().optional().catch(undefined),
  tell: z.string().optional().catch(undefined),
});
export type FlowStage = z.infer<typeof flowStage>;

export const flowWorkflow = z.object({
  name: z.string(),
  path: z.string(),
  stages: z.array(flowStage),
  lines: z.array(z.unknown()),
});
export type FlowWorkflow = z.infer<typeof flowWorkflow>;

export const flowUnreadable = z.object({ path: z.string(), row: z.number().int().optional() });
export const flowShown = z.object({ workflows: z.array(flowWorkflow), unreadable: z.array(z.object({ path: z.string(), line: z.string() })) });
export const flowRefusal = z.enum(['no-line', 'clauses', 'taken', 'gone', 'forward', 'locked', 'other']);
export type FlowRefusal = z.infer<typeof flowRefusal>;

export const flowRead = defineRpc({
  name: 'flow.read',
  input: z.strictObject({ workspaceId }),
  output: z.discriminatedUnion('state', [
    z.object({ state: z.literal('no-workspace') }),
    z.object({ state: z.literal('no-tool'), why: z.enum(['absent', 'unusable', 'list', 'copies', 'unsure']) }),
    z.object({ state: z.literal('refused'), project: z.string() }),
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
  z.strictObject({ kind: z.literal('rounds'), ...loopTarget, rounds: z.string().regex(roundsPattern) }),
  z.strictObject({ kind: z.literal('on-limit'), ...loopTarget, value: z.enum(['ask', 'close-rejected']) }),
  z.strictObject({ kind: z.literal('tell'), ...loopTarget, text: z.string().min(1) }),
]);
export type FlowAction = z.infer<typeof flowAction>;

export const flowAct = defineRpc({
  name: 'flow.act',
  input: z.strictObject({ workspaceId, action: flowAction }),
  output: z.object({ exit: z.number().int(), refusal: flowRefusal.optional() }),
});

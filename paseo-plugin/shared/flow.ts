import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

export const flowNamePattern = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
const name = z.string().regex(flowNamePattern);
export const roundsPattern = /^[1-9][0-9]*$/;
const workspaceId = z.string().min(1).max(200);
const pageDigests = z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/));

export const flowStage = z.looseObject({
  name: z.string(),
  'feedback-to': z.string().optional().catch(undefined),
  rounds: z.string().regex(roundsPattern).optional().catch(undefined),
  'on-limit': z.string().optional().catch(undefined),
  tell: z.string().optional().catch(undefined),
  calls: z.string().optional().catch(undefined),
  wait: z.boolean().optional().catch(undefined),
  'on-result': z.array(z.string()).optional().catch(undefined),
});
export type FlowStage = z.infer<typeof flowStage>;

export const flowWorkflow = z.object({
  name: z.string(),
  path: z.string(),
  stages: z.array(flowStage),
  lines: z.array(z.unknown()),
  'input-carries': z.array(z.string()).optional().catch(undefined),
  'input-from': z.array(z.string()).optional().catch(undefined),
  'output-results': z.array(z.string()).optional().catch(undefined),
  'output-hands-back': z.string().optional().catch(undefined),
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
      // sha256 of each listed page's bytes as this listing read them, keyed by its path.
      digests: pageDigests.optional(),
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
  z.strictObject({ kind: z.literal('io'), workflow: name, carries: z.array(z.string()).optional(), from: z.array(z.string()).optional(), results: z.array(z.string()).optional(), handsBack: z.string().optional() }),
  z.strictObject({ kind: z.literal('call'), ...loopTarget, to: name.optional(), wait: z.boolean().optional(), on: z.array(z.string()).optional(), none: z.boolean().optional() }),
]);
export type FlowAction = z.infer<typeof flowAction>;

export const flowAct = defineRpc({
  name: 'flow.act',
  input: z.strictObject({ workspaceId, action: flowAction }),
  output: z.object({ exit: z.number().int(), refusal: flowRefusal.optional() }),
});

export const flowSave = defineRpc({
  name: 'flow.save',
  input: z.strictObject({ workspaceId, changes: z.array(flowAction), digests: pageDigests }),
  output: z.discriminatedUnion('state', [
    z.object({ state: z.literal('saved'), problems: z.array(z.object({ workflow: z.string(), lines: z.array(z.string()) })) }),
    z.object({ state: z.literal('refused-changed'), pages: z.array(z.object({ path: z.string(), text: z.string() })) }),
    z.object({ state: z.literal('refused-problem'), index: z.number().int(), refusal: flowRefusal }),
  ]),
});
export type FlowSaveResult = z.infer<typeof flowSave.output>;

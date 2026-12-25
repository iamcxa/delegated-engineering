import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';
import {
  fieldNamePattern,
  flowNamePattern,
  lineBreaks,
  roundsPattern,
  skillNamePattern,
} from './workflow-core/types.ts';
import type * as Viewer from './workflow-core/types.ts';

export { fieldNamePattern, flowNamePattern, lineBreaks, roundsPattern, skillNamePattern };

const name = z.string().regex(flowNamePattern);
const oneLine = z.string().refine(text => text.trim() !== '' && !lineBreaks.test(text));
const workspaceId = z.string().min(1).max(200);
const pageDigests = z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/));

const skillEntry = z.union([
  z.string(),
  z.looseObject({ skill: z.string(), if: z.string().optional().catch(undefined) }),
]);
const joinEntry = z.looseObject({
  uses: z.string(),
  if: z.string().optional().catch(undefined),
  at: z.string().optional().catch(undefined),
});

export const flowStage = z.looseObject({
  name: z.string(),
  title: z.string().optional().catch(undefined),
  if: z.string().optional().catch(undefined),
  description: z.string().optional().catch(undefined),
  skills: z.array(skillEntry).optional().catch(undefined),
  gate: z.boolean().optional().catch(undefined),
  fresh: z.boolean().optional().catch(undefined),
  worktree: z.boolean().optional().catch(undefined),
  initial: z.boolean().optional().catch(undefined),
  terminal: z.boolean().optional().catch(undefined),
  'feedback-to': z.string().optional().catch(undefined),
  rounds: z.string().regex(roundsPattern).optional().catch(undefined),
  'on-limit': z.string().optional().catch(undefined),
  tell: z.string().optional().catch(undefined),
  calls: z.string().optional().catch(undefined),
  wait: z.boolean().optional().catch(undefined),
  'on-result': z.array(z.string()).optional().catch(undefined),
  results: z.array(z.string()).optional().catch(undefined),
  with: z.record(z.string(), z.unknown()).optional().catch(undefined),
  steps: z.array(joinEntry).optional().catch(undefined),
});
export type FlowStage = z.infer<typeof flowStage>;

export const flowLine = z.looseObject({
  from: z.string(),
  to: z.string(),
  kind: z.string(),
  label: z.string().optional().catch(undefined),
});
export type FlowLine = z.infer<typeof flowLine>;

const flowEnd = z.object({
  good: z.string(),
  bad: z.array(z.object({ when: z.string(), at: z.string(), resume: z.string() })),
});

export const flowWorkflow = z.object({
  name: z.string(),
  path: z.string(),
  stages: z.array(flowStage),
  lines: z.array(flowLine).catch([]),
  'input-carries': z.array(z.string()).optional().catch(undefined),
  'input-from': z.array(z.string()).optional().catch(undefined),
  'output-results': z.array(z.string()).optional().catch(undefined),
  'output-hands-back': z.string().optional().catch(undefined),
  description: z.string().optional().catch(undefined),
  load: z.array(z.unknown()).optional().catch(undefined),
  on: z.record(z.string(), z.unknown()).optional().catch(undefined),
  inputs: z.record(z.string(), z.unknown()).optional().catch(undefined),
  outputs: z.record(z.string(), z.unknown()).optional().catch(undefined),
  end: flowEnd.optional().catch(undefined),
  defaults: z.record(z.string(), z.unknown()).optional().catch(undefined),
});
export type FlowWorkflow = z.infer<typeof flowWorkflow>;

export const flowUnreadable = z.object({ path: z.string(), row: z.number().int().optional() });
export const flowShown = z.object({
  workflows: z.array(flowWorkflow),
  unreadable: z.array(z.object({ path: z.string(), line: z.string() })),
});
export const flowRefusal = z.enum(['no-line', 'clauses', 'taken', 'gone', 'forward', 'locked', 'node', 'other']);
export type FlowRefusal = z.infer<typeof flowRefusal>;

export const flowRead = defineRpc({
  name: 'flow.read',
  input: z.strictObject({ workspaceId }),
  output: z.discriminatedUnion('state', [
    z.object({ state: z.literal('no-workspace') }),
    z.object({ state: z.literal('no-tool'), why: z.enum(['absent', 'unusable', 'list', 'copies', 'unsure']) }),
    z.object({ state: z.literal('refused'), project: z.string() }),
    z.object({
      state: z.literal('shown'),
      project: z.string(),
      workflows: z.array(flowWorkflow),
      unreadable: z.array(flowUnreadable),
      committed: z.array(z.string()),
      // sha256 of each listed page's bytes as this listing read them, keyed by its path.
      digests: pageDigests.optional(),
      // The extensions the project's settings file turns on, by workflow; absent when the project has no settings file.
      extensions: z.record(z.string(), z.array(z.string())).optional(),
      // The skills the installed package ships, as a stage's `skills:` names them.
      skills: z.array(z.string()).optional(),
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
export const flowSkill = z.strictObject({ name: z.string().regex(skillNamePattern), if: oneLine.optional() });
export type FlowSkill = z.infer<typeof flowSkill>;
export const flowAction = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('add'), workflow: name }),
  z.strictObject({ kind: z.literal('stage'), ...loopTarget, after: name.optional() }),
  z.strictObject({ kind: z.literal('back-to'), ...loopTarget, to: name }),
  z.strictObject({ kind: z.literal('rounds'), ...loopTarget, rounds: z.string().regex(roundsPattern) }),
  z.strictObject({ kind: z.literal('on-limit'), ...loopTarget, value: z.enum(['ask', 'rethink', 'close-rejected']) }),
  z.strictObject({ kind: z.literal('tell'), ...loopTarget, text: z.string().min(1) }),
  z.strictObject({ kind: z.literal('no-loop'), ...loopTarget }),
  z.strictObject({ kind: z.literal('describe'), ...loopTarget, text: oneLine }),
  z.strictObject({ kind: z.literal('skills'), ...loopTarget, skills: z.array(flowSkill) }),
  z.strictObject({ kind: z.literal('gate'), ...loopTarget, on: z.boolean() }),
  z.strictObject({ kind: z.literal('if'), ...loopTarget, text: oneLine.optional() }),
  z.strictObject({ kind: z.literal('branch'), ...loopTarget, to: name, text: oneLine }),
  z.strictObject({
    kind: z.literal('io'),
    workflow: name,
    carries: z.array(z.string()).optional(),
    from: z.array(z.string()).optional(),
    results: z.array(z.string()).optional(),
    handsBack: z.string().optional(),
  }),
  z.strictObject({
    kind: z.literal('call'),
    ...loopTarget,
    to: name.optional(),
    wait: z.boolean().optional(),
    on: z.array(z.string()).optional(),
    none: z.boolean().optional(),
    with: z.record(z.string().regex(fieldNamePattern), oneLine).optional(),
    noWith: z.boolean().optional(),
  }),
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
    z.object({
      state: z.literal('saved'),
      problems: z.array(z.object({ workflow: z.string(), lines: z.array(z.string()) })),
    }),
    z.object({ state: z.literal('refused-changed'), pages: z.array(z.object({ path: z.string(), text: z.string() })) }),
    z.object({ state: z.literal('refused-problem'), index: z.number().int(), refusal: flowRefusal }),
  ]),
});
export type FlowSaveResult = z.infer<typeof flowSave.output>;

// The viewer package states these types by hand; each line fails to compile when the schema above stops matching it.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const sameTypes: [
  Same<FlowWorkflow, Viewer.FlowWorkflow>,
  Same<FlowStage, Viewer.FlowStage>,
  Same<FlowAction, Viewer.FlowAction>,
  Same<Extract<FlowReadResult, { state: 'shown' }>, Extract<Viewer.FlowReadResult, { state: 'shown' }>>,
  Same<FlowSaveResult, Viewer.FlowSaveResult>,
  Same<FlowRefusal, Viewer.FlowRefusal>,
] = [true, true, true, true, true, true];

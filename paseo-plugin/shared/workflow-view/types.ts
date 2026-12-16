// What the viewer reads and writes, as plain types. The Paseo plugin's zod schemas (paseo-plugin/shared/flow.ts)
// are checked against these at compile time, so the two cannot drift.

export const flowNamePattern = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
export const roundsPattern = /^[1-9][0-9]*$/;
export const skillNamePattern = /^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/;
export const fieldNamePattern = /^[A-Za-z_][A-Za-z0-9_-]*$/;
export const lineBreaks = new RegExp(`[\\n\\r\\v\\f\\x1c-\\x1e\\x85${String.fromCharCode(0x2028, 0x2029)}]`);

export type FlowSkillEntry = string | { skill: string; if?: string; [key: string]: unknown };
export type FlowJoin = { uses: string; if?: string; at?: string; [key: string]: unknown };

export type FlowStage = {
  name: string; title?: string; if?: string; description?: string; skills?: FlowSkillEntry[];
  gate?: boolean; fresh?: boolean; worktree?: boolean; initial?: boolean; terminal?: boolean;
  'feedback-to'?: string; rounds?: string; 'on-limit'?: string; tell?: string;
  calls?: string; wait?: boolean; 'on-result'?: string[]; results?: string[]; with?: Record<string, unknown>; steps?: FlowJoin[];
  [key: string]: unknown;
};
export type FlowLine = { from: string; to: string; kind: string; label?: string; [key: string]: unknown };
export type FlowEnd = { good: string; bad: { when: string; at: string; resume: string }[] };
export type FlowWorkflow = {
  name: string; path: string; stages: FlowStage[]; lines: FlowLine[];
  'input-carries'?: string[]; 'input-from'?: string[]; 'output-results'?: string[]; 'output-hands-back'?: string; description?: string;
  load?: unknown[]; on?: Record<string, unknown>; inputs?: Record<string, unknown>; outputs?: Record<string, unknown>; end?: FlowEnd; defaults?: Record<string, unknown>;
};
export type FlowSkill = { name: string; if?: string };
export type FlowRefusal = 'no-line' | 'clauses' | 'taken' | 'gone' | 'forward' | 'locked' | 'other';

type Target = { workflow: string; stage: string };
export type FlowAction =
  | { kind: 'add'; workflow: string }
  | ({ kind: 'stage'; after?: string } & Target)
  | ({ kind: 'back-to'; to: string } & Target)
  | ({ kind: 'rounds'; rounds: string } & Target)
  | ({ kind: 'on-limit'; value: 'ask' | 'rethink' | 'close-rejected' } & Target)
  | ({ kind: 'tell'; text: string } & Target)
  | ({ kind: 'no-loop' } & Target)
  | ({ kind: 'describe'; text: string } & Target)
  | ({ kind: 'skills'; skills: FlowSkill[] } & Target)
  | ({ kind: 'gate'; on: boolean } & Target)
  | ({ kind: 'if'; text?: string } & Target)
  | ({ kind: 'branch'; to: string; text: string } & Target)
  | { kind: 'io'; workflow: string; carries?: string[]; from?: string[]; results?: string[]; handsBack?: string }
  | ({ kind: 'call'; to?: string; wait?: boolean; on?: string[]; none?: boolean; with?: Record<string, string>; noWith?: boolean } & Target);

export type FlowReadResult =
  | { state: 'no-workspace' }
  | { state: 'no-tool'; why: 'absent' | 'unusable' | 'list' | 'copies' | 'unsure' }
  | { state: 'refused'; project: string }
  | { state: 'shown'; project: string; workflows: FlowWorkflow[]; unreadable: { path: string; row?: number }[]; committed: string[];
    digests?: Record<string, string>; extensions?: Record<string, string[]>; skills?: string[] };
export type FlowSaveResult =
  | { state: 'saved'; problems: { workflow: string; lines: string[] }[] }
  | { state: 'refused-changed'; pages: { path: string; text: string }[] }
  | { state: 'refused-problem'; index: number; refusal: FlowRefusal };

import type { FlowWorkflow } from './types/src/types.js';
import type { Pages } from './types/writer/actions.mjs';

export type { FlowWorkflow } from './types/src/types.js';
export { batch, changedPages, type FlowAction, type Pages } from './types/writer/actions.mjs';

export type BatchRefusal = Error & {
  index: number;
  kind: 'line-break' | 'comment' | 'no-line' | 'forward' | 'taken' | 'gone' | 'clauses' | 'other';
};

export type WorkflowProblem =
  | { path: string; code: 'unreadable-page' }
  | { path: string; code: 'section' | 'hand-text' | 'unexpected-results'; stage: string }
  | { path: string; code: 'rounds'; stage: string; value: unknown }
  | {
      path: string;
      code: 'return-target' | 'missing-workflow' | 'unreadable-workflow' | 'missing-opener';
      stage: string;
      target: string;
    }
  | { path: string; code: 'input'; stage: string; target: string; key: string }
  | { path: string; code: 'unknown-result' | 'unanswered-result'; stage: string; target: string; result: string };

export declare function problems(pages: Pages, workflow: string): WorkflowProblem[];
export declare function read(page: { path: string; text: string }): FlowWorkflow;

import type { FlowAction as EditorAction } from '../src/types.js';

type Step = { workflow: string; stage: string };
export type FlowAction =
  | EditorAction
  | {kind: 'openers'; workflow: string; from: string[]}
  | {kind: 'page'; workflow: string; description?: string; entityType?: string; entityLabel?: string; entityLabelPlural?: string;
      trunk?: string; state?: string; load?: ({ file: string } | { skill: string })[]; concurrency?: number; worktree?: boolean}
  | {kind: 'workflow-title' | 'purpose'; workflow: string; text: string}
  | (Step &
      (
        | { kind: 'make'; title: string; firstTitle: string; lastStage?: string }
        | { kind: 'fresh' | 'worktree'; on: boolean }
        | { kind: 'results'; results?: string[] }
        | { kind: 'joins'; joins: { extension: string; point: string }[] }
        | { kind: 'title' | 'how'; text: string }
        | { kind: 'insert'; after: string; reach: { from: string; label: string }[] }
        | { kind: 'link'; to: string; wait?: boolean; on?: string[]; with?: Record<string, string> }
        | { kind: 'result'; label: string; to: string | null }
        | { kind: 'return-to'; to: string }
        | { kind: 'unlink' }
        | { kind: 'delete'; routes: Record<string, string>; hand: string | null }
      ));
export type Pages = Record<string, string | null>;
export function batch(request: { pages: Pages; actions: FlowAction[] }, onKeptRoute?: (action: FlowAction, next: string) => void): { pages: Record<string, string> };
export function changedPages(before: Pages, after: Pages): Pages;

// An edit is an operation; each operation is exactly one `de flow` command. The editor lists the
// operations it holds and prints their command lines, so a person or an agent can run the same edit.
import type { FlowAction } from './types.ts';

/** The arguments after `de` for one operation. */
export function operationArgs(action: FlowAction): string[] {
  if (action.kind === 'add') return ['flow', 'add', action.workflow];
  if (action.kind === 'stage') return ['flow', 'stage', 'add', action.workflow, action.stage, ...(action.after ? ['--after', action.after] : [])];
  if (action.kind === 'io') return ['flow', 'io', action.workflow,
    ...(action.carries ? ['--carries', action.carries.join(',')] : []),
    ...(action.from ?? []).flatMap(who => ['--from', who]),
    ...(action.results ? ['--results', action.results.join(',')] : []),
    ...(action.handsBack !== undefined ? ['--hands-back', action.handsBack] : [])];
  if (action.kind === 'call') return ['flow', 'call', action.workflow, action.stage,
    ...(action.none ? ['--none'] : []), ...(action.to ? ['--to', action.to] : []),
    ...(action.wait === undefined ? [] : [action.wait ? '--wait' : '--no-wait']),
    ...(action.on ?? []).flatMap(pair => ['--on', pair]),
    ...Object.entries(action.with ?? {}).flatMap(([key, text]) => ['--with', `${key}=${text}`]),
    ...(action.noWith ? ['--no-with'] : [])];
  if (action.kind === 'describe') return ['flow', 'set', action.workflow, action.stage, '--description', action.text];
  if (action.kind === 'gate') return ['flow', 'set', action.workflow, action.stage, action.on ? '--gate' : '--no-gate'];
  if (action.kind === 'if') return ['flow', 'set', action.workflow, action.stage, ...(action.text === undefined ? ['--no-if'] : ['--if', action.text])];
  if (action.kind === 'skills') return ['flow', 'set', action.workflow, action.stage,
    ...(action.skills.length ? action.skills.flatMap(skill => ['--skill', skill.if === undefined ? skill.name : `${skill.name}=${skill.if}`]) : ['--no-skills'])];
  if (action.kind === 'branch') return ['flow', 'branch', action.workflow, action.stage, '--to', action.to, '--if', action.text];
  const option = action.kind === 'back-to' ? ['--back-to', action.to]
    : action.kind === 'rounds' ? ['--rounds', action.rounds]
      : action.kind === 'on-limit' ? ['--on-limit', action.value]
        : action.kind === 'no-loop' ? ['--none'] : ['--tell', action.text];
  return ['flow', 'loop', action.workflow, action.stage, ...option];
}

const plain = /^[A-Za-z0-9_@%+=:,./-]+$/;
const quoted = (word: string) => (plain.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`);

/** The command line a shell runs for one operation. */
export const commandLine = (action: FlowAction) => ['de', ...operationArgs(action)].map(quoted).join(' ');

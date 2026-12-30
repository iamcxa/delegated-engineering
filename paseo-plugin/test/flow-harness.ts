import { answerChoices, backToChoices, endShortChoice, firstStepNote } from '../shared/workflow-core/choices.js';
import { commandLine } from '../shared/workflow-core/operations.ts';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import type { ReactElement } from 'react';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import type { z } from 'zod';
import contribute from '../index.server.ts';
import {
  LIMITS,
  atWord,
  boardOf,
  flowHasName,
  flowName,
  flowSummary,
  kindOf,
  layoutOf,
  moveWord,
  openerWord,
  pageOf,
  pillText,
  resultWord,
  skillHasName,
  skillTitle,
  skillsOf,
  stageName,
  troubleOf,
  uncapped,
  whoText,
} from '../shared/workflow-core/model.ts';
import type { FlowSession } from '../shared/workflow-core/session.ts';
import * as shared from '../shared/flow.ts';
import { flowAct, flowCheck, flowRead, flowSave, type FlowAction } from '../shared/flow.ts';

export const pluginFolder = fileURLToPath(new URL('..', import.meta.url));
export const realDe = join(pluginFolder, '..', 'bin', 'de');

export const walk: FlowAction[] = [
  { kind: 'add', workflow: 'release' },
  { kind: 'stage', workflow: 'release', stage: 'check' },
  { kind: 'back-to', workflow: 'release', stage: 'check', to: 'start' },
  { kind: 'rounds', workflow: 'release', stage: 'check', rounds: '2' },
  { kind: 'on-limit', workflow: 'release', stage: 'check', value: 'ask' },
  { kind: 'tell', workflow: 'release', stage: 'check', text: 'fix what "check" found, then send it back' },
  { kind: 'stage', workflow: 'release', stage: 'try', after: 'start' },
  { kind: 'describe', workflow: 'release', stage: 'try', text: 'The owner tries it by hand.' },
  {
    kind: 'skills',
    workflow: 'release',
    stage: 'try',
    skills: [{ name: 'demo:build' }, { name: 'demo:guard', if: 'the scope names a number' }],
  },
  { kind: 'gate', workflow: 'release', stage: 'try', on: true },
  {
    kind: 'call',
    workflow: 'release',
    stage: 'check',
    to: 'review',
    wait: true,
    on: ['REJECTED=start'],
    with: { pr: 'the pull request under review' },
  },
  { kind: 'no-loop', workflow: 'release', stage: 'check' },
  { kind: 'call', workflow: 'release', stage: 'check', none: true },
];
export const byHand = [
  ['flow', 'add', 'release'],
  ['flow', 'stage', 'add', 'release', 'check'],
  ['flow', 'loop', 'release', 'check', '--back-to', 'start'],
  ['flow', 'loop', 'release', 'check', '--rounds', '2'],
  ['flow', 'loop', 'release', 'check', '--on-limit', 'ask'],
  ['flow', 'loop', 'release', 'check', '--tell', 'fix what "check" found, then send it back'],
  ['flow', 'stage', 'add', 'release', 'try', '--after', 'start'],
  ['flow', 'set', 'release', 'try', '--description', 'The owner tries it by hand.'],
  ['flow', 'set', 'release', 'try', '--skill', 'demo:build', '--skill', 'demo:guard=the scope names a number'],
  ['flow', 'set', 'release', 'try', '--gate'],
  [
    'flow',
    'call',
    'release',
    'check',
    '--to',
    'review',
    '--wait',
    '--on',
    'REJECTED=start',
    '--with',
    'pr=the pull request under review',
  ],
  ['flow', 'loop', 'release', 'check', '--none'],
  ['flow', 'call', 'release', 'check', '--none'],
];

export async function scratch(t: TestContext) {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'flow-demo-')));
  t.after(() => rm(folder, { force: true, recursive: true }));
  return folder;
}

export async function installedAt(t: TestContext, folder: string, plugin: string) {
  const cli = join(folder, 'paseo-stand-in');
  await writeFile(cli, `#!/bin/sh\ncat <<'LIST'\n${JSON.stringify([{ id: 'demo', path: plugin }])}\nLIST\n`);
  await chmod(cli, 0o755);
  const before = process.env.PASEO_CLI;
  process.env.PASEO_CLI = cli;
  t.after(() => {
    if (before === undefined) delete process.env.PASEO_CLI;
    else process.env.PASEO_CLI = before;
  });
}

export async function toolAt(t: TestContext, folder: string, script: string, mode = 0o755) {
  const plugin = join(folder, 'package', 'paseo-plugin');
  await mkdir(join(folder, 'package', 'bin'), { recursive: true });
  await mkdir(plugin);
  await writeFile(join(plugin, 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  const tool = join(folder, 'package', 'bin', 'de');
  await writeFile(tool, script);
  await chmod(tool, mode);
  await installedAt(t, folder, plugin);
}

export async function slowTool(t: TestContext, folder: string, seconds: number) {
  const log = join(folder, 'tool-calls');
  await writeFile(log, '');
  await toolAt(
    t,
    folder,
    `#!/bin/sh\ncase "$2" in show|check) ;; *) echo "$*" >> '${log}'; sleep ${seconds} ;; esac\nexec '${realDe}' "$@"\n`,
  );
  return async () => (await readFile(log, 'utf8')).split('\n').filter(Boolean);
}

export function panelServer(root: string | undefined) {
  const handlers = new Map<string, (input: unknown, context: unknown) => Promise<unknown>>();
  contribute({
    handle: (contract: { name: string }, run: never) => handlers.set(contract.name, run),
  } as unknown as PluginServerContext);
  const context = {
    paseo: {
      workspaces: {
        list: async () => ({
          entries: root ? [{ id: 'demo', projectRootPath: root }] : [],
          pageInfo: { hasMore: false },
        }),
      },
    },
  };
  const call = <C extends { name: string; input: z.ZodType; output: z.ZodType }>(contract: C, input: object) =>
    handlers.get(contract.name)!(contract.input.parse({ workspaceId: 'demo', ...input }), context).then(
      output => contract.output.parse(output) as z.infer<C['output']>,
    );
  return {
    read: () => call(flowRead, {}),
    check: (workflow: string) => call(flowCheck, { workflow }),
    act: (action: FlowAction) => call(flowAct, { action }),
    save: (changes: FlowAction[], digests: Record<string, string>) => call(flowSave, { changes, digests }),
  };
}

export async function tree(folder: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await readdir(folder, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name);
    out[path] = entry.isFile() ? (await readFile(path)).toString('base64') : 'folder';
  }
  return out;
}

export function fivePages(root: string) {
  writeFileSync(join(root, '.delegated-engineering.yaml'), 'state: .spacedock-state\n');
  execFileSync(realDe, ['pages', 'write', root], { cwd: root, stdio: 'pipe' });
}

export const de = (root: string, ...args: string[]) =>
  execFileSync(realDe, ['flow', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' });

type Element = ReactElement<Record<string, unknown>>;
export type View = (props: { theme: { colors: Record<string, string> }; session: FlowSession }) => unknown;

export async function loadView() {
  const compile = async (name: string, modules: Record<string, unknown>) => {
    const file = fileURLToPath(new URL(name, import.meta.url));
    const code = ts.transpileModule(await readFile(file, 'utf8'), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    const output = {} as Record<string, unknown>;
    compileFunction(code, ['exports', 'require'])(output, (key: string) => {
      if (!(key in modules)) throw new Error(`Unexpected import ${key}`);
      return modules[key];
    });
    return output;
  };
  const model = {
    LIMITS,
    atWord,
    boardOf,
    flowHasName,
    flowName,
    flowSummary,
    kindOf,
    layoutOf,
    moveWord,
    openerWord,
    pageOf,
    pillText,
    resultWord,
    skillHasName,
    skillTitle,
    skillsOf,
    stageName,
    troubleOf,
    uncapped,
    whoText,
  };
  const common = {
    'react/jsx-runtime': jsx,
    react: {},
    '../shared/workflow-core/model.ts': model,
    'react-native': {
      Platform: { OS: 'web' },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      Text: 'Text',
      TextInput: 'TextInput',
      View: 'View',
    },
  };
  const viewer = await compile('../shared/workflow-core/viewer.tsx', {
    ...common,
    './choices.js': { answerChoices, backToChoices, endShortChoice, firstStepNote },
    './model.ts': model,
    './operations.ts': { commandLine },
  });
  const output = (await compile('./legacy-flow-view.tsx', {
    ...common,
    '@getpaseo/plugin/client': {},
    '@getpaseo/plugin/client/ui': { Icon: 'Icon' },
    '../shared/flow.ts': shared,
    '../shared/workflow-core/viewer.tsx': viewer,
  })) as { FlowView: View };
  const colors = Object.fromEntries(
    [
      'surface0',
      'surface1',
      'surface2',
      'border',
      'foreground',
      'foregroundMuted',
      'accent',
      'accentForeground',
      'statusSuccess',
      'statusWarning',
      'statusDanger',
    ].map(key => [key, `demo-${key}`]),
  );
  return (current: FlowSession) => output.FlowView({ theme: { colors }, session: current });
}

export function all(node: unknown, matches: (element: Element) => boolean): Element[] {
  if (Array.isArray(node)) return node.flatMap(child => all(child, matches));
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  return [...(matches(element) ? [element] : []), ...all(element.props.children, matches)];
}
export const byId = (node: unknown, id: string) => all(node, element => element.props.testID === id);
export const ids = (node: unknown, prefix: string) =>
  all(node, element => String(element.props.testID ?? '').startsWith(prefix)).map(element =>
    String(element.props.testID),
  );

export function readable(node: unknown): string {
  if (Array.isArray(node)) return node.map(readable).join(' ');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object' || !('props' in node)) return '';
  const { children, placeholder, value, accessibilityLabel } = (node as Element).props;
  return (
    [placeholder, value, accessibilityLabel].filter(part => typeof part === 'string').join(' ') +
    ' ' +
    readable(children)
  );
}

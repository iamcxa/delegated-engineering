import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { z } from 'zod';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import type { ReactElement } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { Fragment } from 'react';
import ts from 'typescript';
import * as messages from '../client/messages.ts';
import { PluginTranslationRuntime } from '@getpaseo/plugin/client/host';
import type { bridgeCards } from '../shared/bridge.ts';
type Element = ReactElement<Record<string, unknown>>;
function findElements(node: unknown, matches: (element: Element) => boolean): Element[] {
  if (Array.isArray(node)) return node.flatMap(child => findElements(child, matches));
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const element = node as Element;
  return matches(element) ? [element] : findElements(element.props.children, matches);
}

function byId(node: unknown, id: string): Element {
  const [element] = findElements(node, candidate => candidate.props.testID === id);
  assert.ok(element, `Expected visible ${id}`);
  return element;
}

function activate(element: Element, event = 'onPress') {
  const handler = element.props[event];
  assert.equal(typeof handler, 'function', `Expected ${event} on ${element.props.testID}`);
  (handler as () => void)();
}

function renderedText(node: unknown): string {
  if (Array.isArray(node)) return node.map(renderedText).filter(Boolean).join(' ');
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  return node && typeof node === 'object' && 'props' in node ? renderedText((node as Element).props.children) : '';
}

type Data = z.infer<typeof bridgeCards.output>;
const now = Date.parse('2026-12-02T16:05:00Z');
const minutesAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const found = (extra: Partial<Data> = {}): Data => ({ state: 'found', cards: [], unreadable: 0, quietMinutes: 30, unreadableCards: [], unrootedNotices: [], missing: {}, ...extra });
const stopped = (slug: string, quiet: number, extra: Record<string, unknown> = {}) => ({
  projectKey: 'p', workflow: 'dev', slug, title: 'Title of ' + slug, stage: 'build', stageSince: minutesAgo(quiet), quietMinutes: quiet, stalled: true,
  worker: { id: 'w-1', name: 'Worker One', status: 'running' }, firstOfficer: { id: 'f-1', status: 'idle' }, pr: { number: 7, state: 'OPEN', draft: true }, ...extra });
const live = (slug: string) => ({ ...stopped(slug, 3), stalled: false });

async function mount(data: Data | undefined, options: { error?: boolean; all?: boolean; locale?: 'en' | 'zh-Hant' } = {}) {
  const runtime = new PluginTranslationRuntime({ getLocale: () => options.locale ?? 'en', subscribe: () => () => {} });
  const state = new Map<number, unknown>();
  let position = 0;
  const asked: Record<string, unknown>[] = [];
  let fetch: (() => unknown) | undefined;
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: { Fragment, useState: (initial: unknown) => {
      const index = position++;
      if (!state.has(index)) state.set(index, initial);
      return [state.get(index), (value: unknown) => state.set(index, value)];
    } },
    'react-native': { Platform: { OS: 'web' }, Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View' },
    '@tanstack/react-query': { useQuery: (query: { queryFn: () => unknown }) => { fetch = query.queryFn; return { data, isError: options.error ?? false }; } },
    '@getpaseo/plugin/client': {
      useRpc: () => (input: Record<string, unknown>) => { asked.push(input); return data; },
      useTranslation: () => ({ locale: options.locale ?? 'en', t: (key: string, args?: Record<string, unknown>) => runtime.t(messages.messages, key as never, args as never) }),
    },
    '../shared/bridge': await import('../shared/bridge.ts'),
    './messages': messages,
  };
  const filename = fileURLToPath(new URL('../client/bridge.tsx', import.meta.url));
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {} as { BridgePanel: (props: object) => unknown };
  compileFunction(outputText, ['exports', 'require'], { filename, contextExtensions: [{ Date: class extends Date { static now() { return now; } constructor(value?: string | number) { super(value ?? now); } } }] })(exports, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected import: ${name}`);
    return modules[name];
  });
  const props = { theme: { colors: { foreground: '#fff', foregroundMuted: '#888', border: '#333', statusSuccess: '#2a9d4b', statusWarning: '#d98a00' } }, workspaceId: 'ws', all: options.all ?? false };
  return { render: () => { position = 0; return exports.BridgePanel(props); }, asked, fetch: () => fetch!() };
}

const rowIds = (tree: unknown) => findElements(tree, el => String(el.props.testID ?? '').startsWith('bridge-row-')).map(el => el.props.testID);

test('the stopped-cards tab lists stopped cards by quiet time, each with workflow/slug, title, stage and age, badge, worker, FO and PR, and no other card', async () => {
  // Blocks: a running card listed, a missing field on a row, or rows not ordered longest-quiet first.
  const panel = await mount(found({ cards: [stopped('a', 45), stopped('b', 120, { worker: undefined, firstOfficer: undefined, pr: undefined }), live('c')] }));
  const tree = panel.render();
  assert.deepEqual(rowIds(tree), ['bridge-row-dev-b', 'bridge-row-dev-a']);
  const row = renderedText(byId(tree, 'bridge-row-dev-a'));
  for (const part of ['dev/a', 'Title of a', 'build', '45m', 'Stopped 45 min', 'Worker One · running', 'FO f-1 · idle', 'PR #7 OPEN draft']) assert.ok(row.includes(part), part + ' in ' + row);
  assert.match(renderedText(byId(tree, 'bridge-row-dev-b')), /Worker —.*FO —.*PR —/u);
  assert.equal(renderedText(byId(tree, 'bridge-number-stalled')).startsWith('2'), true);
  assert.equal(findElements(tree, el => el.props.testID === 'bridge-all-clear').length, 0);
});

test('the Stopped past tile counts stopped cards against the watcher\'s quiet minutes, and nothing else is tiled or badged', async () => {
  const panel = await mount(found({ quietMinutes: 45, cards: [stopped('a', 50), live('b')] }));
  const tree = panel.render();
  assert.equal(renderedText(byId(tree, 'bridge-number-stalled')), '1 Stopped past 45 min');
  for (const gone of ['bridge-number-delivered', 'bridge-number-idle', 'bridge-filter', 'bridge-group-ontrack', 'bridge-group-unclassified', 'bridge-group-old']) {
    assert.equal(findElements(tree, el => el.props.testID === gone).length, 0, gone);
  }
  assert.equal(findElements(tree, el => String(el.props.testID ?? '').startsWith('bridge-row-') && String(el.props.testID).includes('-c')).length, 0);
  assert.equal(findElements(tree, el => el.props.testID === 'bridge-row-dev-a' && typeof el.props.onPress === 'function').length, 0, 'a row opens no detail page');
});

test('when cards are open but none is stopped the tab says All clear, and with no open card it says there is none', async () => {
  const clear = (await mount(found({ cards: [live('a')] }))).render();
  assert.equal(renderedText(byId(clear, 'bridge-all-clear')), 'All clear, no card is stopped');
  assert.equal(renderedText(byId(clear, 'bridge-number-stalled')).startsWith('0'), true);
  const none = (await mount(found())).render();
  assert.equal(renderedText(byId(none, 'bridge-status')), 'No open cards');
  assert.equal(findElements(none, el => el.props.testID === 'bridge-all-clear').length, 0);
});

test('missing sources, an unadopted project, a failed read and loading each show their own line', async () => {
  const missing = (await mount(found({ missing: { agents: 'agentsFailed', journal: 'journalFailed' } }))).render();
  const line = renderedText(byId(missing, 'bridge-source-missing'));
  assert.ok(line.includes('agentsFailed') && line.includes('journalFailed'), line);
  assert.equal(renderedText(byId((await mount(found({ state: 'not-adopted' }))).render(), 'bridge-status'), ), 'This project has no card workflows');
  assert.equal(renderedText(byId((await mount(undefined, { error: true })).render(), 'bridge-status')), 'Cannot read card records');
  assert.equal(renderedText(byId((await mount(undefined)).render(), 'bridge-status')), 'Reading cards…');
});

test('Unreadable (N) counts unreadable cards, unrooted notices and bad waiting fields, and opens on press to list each reason', async () => {
  // Blocks: a count that omits one source, or a group that cannot be opened.
  const data = found({ cards: [{ ...live('w'), waitingProblem: { cause: 'noUntil', value: 'x' } }], unreadable: 1,
    unreadableCards: [{ workflow: 'dev', slug: 'bad', reason: 'noFrontmatter' }],
    unrootedNotices: [{ id: 'n1', kind: 'stalled', queuedAt: minutesAgo(5), reason: 'noRoot' }] });
  const panel = await mount(data);
  const group = () => byId(panel.render(), 'bridge-group-unreadable');
  assert.equal(renderedText(group()), '▸ Some cards could not be read (3)');
  assert.equal(findElements(panel.render(), el => el.props.testID === 'bridge-problem-w').length, 0);
  activate(group());
  const open = panel.render();
  assert.match(renderedText(byId(open, 'bridge-problem-w')), /dev\/w/u);
  assert.match(renderedText(open), /dev\/bad.*without a front|dev\/bad/u);
  assert.equal(renderedText(group()).startsWith('▾'), true);
  assert.equal(findElements((await mount(found())).render(), el => el.props.testID === 'bridge-group-unreadable').length, 0);
});

test('the read asks for this workspace, or all workspaces on the shared scope, and renders in Traditional Chinese', async () => {
  const here = await mount(found());
  here.render();
  await here.fetch();
  const all = await mount(found({ cards: [stopped('a', 40)] }), { all: true, locale: 'zh-Hant' });
  const tree = all.render();
  await all.fetch();
  assert.deepEqual([here.asked, all.asked], [[{ workspaceId: 'ws', all: false }], [{ workspaceId: 'ws', all: true }]]);
  assert.match(renderedText(byId(tree, 'bridge-row-dev-a')), /停住 40 分/u);
});

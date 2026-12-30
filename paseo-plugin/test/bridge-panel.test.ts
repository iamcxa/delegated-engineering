import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { z } from 'zod';
import { join } from 'node:path';
import { compileFunction } from 'node:vm';
import type { ReactElement } from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { Fragment } from 'react';
import ts from 'typescript';
import * as messages from '../client/messages.ts';
import { PluginTranslationRuntime } from '@getpaseo/plugin/client/host';
import { bridgeCards } from '../shared/bridge.ts';
import { rowUnknownNote, sourceUnknownNote } from '../client/bridge-rows.ts';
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
const found = (extra: Partial<Data> = {}): Data => ({
  state: 'found',
  cards: [],
  unreadable: 0,
  quietMinutes: 30,
  unreadableCards: [],
  failed: [],
  missing: {},
  ...extra,
});
const stopped = (slug: string, quiet: number, extra: Record<string, unknown> = {}) => ({
  projectKey: 'p',
  workflow: 'dev',
  slug,
  title: 'Title of ' + slug,
  stage: 'build',
  stageSince: minutesAgo(quiet),
  quietMinutes: quiet,
  stalled: true,
  worker: { id: 'w-1', name: 'Worker One', status: 'running' },
  firstOfficer: { id: 'f-1', status: 'idle' },
  pr: { number: 7, state: 'OPEN', draft: true },
  ...extra,
});
const live = (slug: string) => ({ ...stopped(slug, 3), stalled: false });

async function mount(
  data: Data | undefined,
  options: { error?: boolean; all?: boolean; locale?: 'en' | 'zh-Hant' } = {},
) {
  const runtime = new PluginTranslationRuntime({ getLocale: () => options.locale ?? 'en', subscribe: () => () => {} });
  const state = new Map<number, unknown>();
  let position = 0;
  const asked: Record<string, unknown>[] = [];
  let fetch: (() => unknown) | undefined;
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: {
      Fragment,
      useState: (initial: unknown) => {
        const index = position++;
        if (!state.has(index)) state.set(index, initial);
        return [state.get(index), (value: unknown) => state.set(index, value)];
      },
    },
    'react-native': {
      Platform: { OS: 'web' },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      Text: 'Text',
      View: 'View',
    },
    '@tanstack/react-query': {
      useQuery: (query: { queryFn: () => unknown }) => {
        fetch = query.queryFn;
        return { data, isError: options.error ?? false };
      },
    },
    '@getpaseo/plugin/client': {
      useRpc: () => (input: Record<string, unknown>) => {
        asked.push(input);
        return data;
      },
      useTranslation: () => ({
        locale: options.locale ?? 'en',
        t: (key: string, args?: Record<string, unknown>) => runtime.t(messages.messages, key as never, args as never),
      }),
    },
    '../shared/bridge': { bridgeCards },
    './bridge-rows': { rowUnknownNote, sourceUnknownNote },
    './messages': messages,
  };
  const filename = join(import.meta.dirname, '../client/bridge.tsx');
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {} as { BridgePanel: (props: object) => unknown };
  compileFunction(outputText, ['exports', 'require'], {
    filename,
    contextExtensions: [
      {
        Date: class extends Date {
          static now() {
            return now;
          }
          constructor(value?: string | number) {
            super(value ?? now);
          }
        },
      },
    ],
  })(exports, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected import: ${name}`);
    return modules[name];
  });
  const props = {
    theme: {
      colors: {
        foreground: '#fff',
        foregroundMuted: '#888',
        border: '#333',
        statusSuccess: '#2a9d4b',
        statusWarning: '#d98a00',
      },
    },
    workspaceId: 'ws',
    all: options.all ?? false,
  };
  return {
    render: () => {
      position = 0;
      return exports.BridgePanel(props);
    },
    asked,
    fetch: () => fetch!(),
  };
}

const say = (locale: 'en' | 'zh-Hant', key: string, args?: Record<string, unknown>) => {
  const runtime = new PluginTranslationRuntime({ getLocale: () => locale, subscribe: () => () => {} });
  try {
    return runtime.t(messages.messages, key as never, args as never);
  } finally {
    runtime.dispose();
  }
};
const rowIds = (tree: unknown) =>
  findElements(tree, el => String(el.props.testID ?? '').startsWith('bridge-row-')).map(el => el.props.testID);

const flat = (node: unknown): string =>
  Array.isArray(node)
    ? node.map(flat).join('')
    : typeof node === 'string' || typeof node === 'number'
      ? String(node)
      : node && typeof node === 'object' && 'props' in node
        ? flat((node as Element).props.children)
        : '';
const styleOf = (el: Element) => (el.props.style ?? {}) as Record<string, unknown>;
const film = 'rgba(229,72,77,0.09)';

test('a stopped row is a red film over the whole card with the quiet time on the left, and lists longest quiet first and no other card', async () => {
  // Blocks: a running card listed, rows out of order, or a border, left bar or solid pill coming back.
  const panel = await mount(
    found({
      cards: [
        stopped('a', 45),
        stopped('b', 120, { worker: undefined, firstOfficer: undefined, pr: undefined }),
        live('c'),
      ],
    }),
  );
  const tree = panel.render();
  assert.deepEqual(rowIds(tree), ['bridge-row-dev-b', 'bridge-row-dev-a']);
  for (const id of rowIds(tree)) {
    const style = styleOf(byId(tree, id as string));
    assert.equal(style.backgroundColor, film);
    for (const gone of ['borderWidth', 'borderLeftWidth', 'borderLeftColor', 'borderColor'])
      assert.equal(style[gone], undefined, gone);
  }
  assert.equal(findElements(tree, el => String(el.props.testID ?? '').startsWith('bridge-badge-')).length, 0);
  assert.equal(findElements(tree, el => el.props.testID === 'bridge-all-clear').length, 0);
  assert.equal(
    findElements(tree, el => el.props.testID === 'bridge-row-dev-a' && typeof el.props.onPress === 'function').length,
    0,
  );
});

test('the quiet time reads as hours and minutes, or minutes alone, or days, in both languages, with a quiet label under it', async () => {
  const cards = [stopped('m', 45), stopped('h', 180), stopped('hm', 70), stopped('d', 1500)];
  for (const [locale, expected] of [
    ['en', { m: '45m', h: '3h', hm: '1h10m', d: '1d1h' }],
    ['zh-Hant', { m: '45分', h: '3小時', hm: '1小時10分', d: '1天1小時' }],
  ] as const) {
    const tree = (await mount(found({ cards }), { locale })).render();
    for (const [slug, text] of Object.entries(expected)) {
      const time = byId(tree, 'bridge-time-' + slug);
      const [number, label] = time.props.children as Element[];
      assert.equal(flat(number), text, locale + ' ' + slug);
      assert.equal(flat(label), say(locale, 'bridgeQuiet'));
      assert.equal(styleOf(number).color, '#f0787b');
    }
  }
});

test('line two is workflow/slug, stage and the PR or no PR, and the time in stage is gone', async () => {
  const tree = (
    await mount(found({ cards: [stopped('a', 45), stopped('b', 120, { pr: undefined, stage: 'verify' })] }))
  ).render();
  const second = (slug: string) =>
    flat(((byId(tree, 'bridge-row-dev-' + slug).props.children as Element[])[1].props.children as Element[])[1]).split(
      ' · ',
    );
  assert.deepEqual(second('a'), ['dev/a', 'build', 'PR #7 OPEN draft']);
  assert.deepEqual(second('b'), ['dev/b', 'verify', say('en', 'bridgeNoPr')]);
  for (const prMissing of ['prReadFailed', 'prNoState']) {
    const unread = (await mount(found({ cards: [stopped('a', 45, { pr: undefined, prMissing })] }))).render();
    assert.equal(
      flat(((byId(unread, 'bridge-row-dev-a').props.children as Element[])[1].props.children as Element[])[1]).split(
        ' · ',
      )[2],
      'PR ' + say('en', 'bridgePrUnavailable'),
      prMissing,
    );
  }
});

test('worker and FO each carry a filled dot when running, a hollow dot when idle, then name and state, and a dash when missing', async () => {
  const tree = (
    await mount(found({ cards: [stopped('a', 45), stopped('b', 50, { worker: undefined, firstOfficer: undefined })] }))
  ).render();
  const dot = (id: string) => styleOf(byId(tree, 'bridge-dot-' + id));
  assert.equal(dot('worker-a').backgroundColor, '#2a9d4b');
  assert.equal(dot('officer-a').backgroundColor, 'transparent');
  assert.equal(dot('officer-a').borderWidth, 1);
  assert.equal(
    findElements(
      tree,
      el => String(el.props.testID ?? '').endsWith('-b') && String(el.props.testID).startsWith('bridge-dot-'),
    ).length,
    0,
  );
  const people = (slug: string) =>
    findElements(
      byId(tree, 'bridge-row-dev-' + slug),
      el =>
        el.props.flexDirection === undefined &&
        styleOf(el).flexDirection === 'row' &&
        styleOf(el).alignItems === 'center',
    ).map(flat);
  assert.deepEqual(people('a'), [
    say('en', 'bridgeWorker') + 'Worker One running',
    say('en', 'bridgeOfficer') + 'f-1 idle',
  ]);
  assert.deepEqual(people('b'), [
    say('en', 'bridgeWorker') + say('en', 'bridgeDash'),
    say('en', 'bridgeOfficer') + say('en', 'bridgeDash'),
  ]);
});

test("the Stopped tile is a soft film with the count and the watcher's quiet minutes, no border, and nothing else is tiled", async () => {
  const tree = (await mount(found({ quietMinutes: 45, cards: [stopped('a', 50), live('b')] }))).render();
  const tile = byId(tree, 'bridge-number-stalled');
  assert.equal(styleOf(tile).backgroundColor, film);
  assert.equal(styleOf(tile).borderWidth, undefined);
  const [count, label] = tile.props.children as Element[];
  assert.equal(flat(count), '1');
  assert.equal(flat(label), say('en', 'bridgeStalledTile', { minutes: 45 }));
  for (const gone of [
    'bridge-number-delivered',
    'bridge-number-idle',
    'bridge-filter',
    'bridge-group-ontrack',
    'bridge-group-unclassified',
    'bridge-group-old',
  ]) {
    assert.equal(findElements(tree, el => el.props.testID === gone).length, 0, gone);
  }
  assert.equal(
    findElements(
      tree,
      el => String(el.props.testID ?? '').startsWith('bridge-row-') && String(el.props.testID).includes('-c'),
    ).length,
    0,
  );
});

test('when cards are open but none is stopped the tab says All clear, and with no open card it says there is none', async () => {
  const clear = (await mount(found({ cards: [live('a')] }))).render();
  assert.equal(renderedText(byId(clear, 'bridge-all-clear')), 'All clear, no card is stopped');
  assert.equal(flat((byId(clear, 'bridge-number-stalled').props.children as Element[])[0]), '0');
  const none = (await mount(found())).render();
  assert.equal(renderedText(byId(none, 'bridge-status')), 'No open cards');
  assert.equal(findElements(none, el => el.props.testID === 'bridge-all-clear').length, 0);
});

test('a failed read of any project leaves no all clear beside a card that is moving', async () => {
  const tree = (await mount(found({ cards: [live('moving')], failed: ['another project failed'] }))).render();
  assert.equal(findElements(tree, el => el.props.testID === 'bridge-all-clear').length, 0);
});

test('an unparseable PR reference reads differently from no PR, in both languages', async () => {
  for (const locale of ['en', 'zh-Hant'] as const) {
    const row = async (prMissing?: string) =>
      flat(
        byId(
          (await mount(found({ cards: [stopped('a', 45, { pr: undefined, prMissing })] }), { locale })).render(),
          'bridge-row-dev-a',
        ),
      );
    assert.notEqual(await row('prUnparsed'), await row(), locale);
  }
});

test('a failed read is named on the tab without a press, and the tab does not say there is no open card', async () => {
  const entry = 'de fleet status --json --only open: exit 1';
  const tree = (await mount(found({ failed: [entry] }))).render();
  assert.equal(flat(byId(tree, 'bridge-failed')), say('en', 'fleetReadFailed', { names: entry }));
  assert.equal(findElements(tree, el => el.props.testID === 'bridge-status').length, 0);
  assert.equal(findElements(tree, el => el.props.testID === 'bridge-all-clear').length, 0);
});

test('a card nobody judged is listed as not judged: never in the Stopped tile, never as All clear, and never as a stopped row', async () => {
  const unjudged = (slug: string) => ({ ...live(slug), stalled: null, quietMinutes: undefined });
  const only = await mount(found({ quietMinutes: null, cards: [unjudged('far'), unjudged('near')] }));
  const [count, label] = byId(only.render(), 'bridge-number-stalled').props.children as Element[];
  assert.deepEqual([flat(count), flat(label)], ['0', say('en', 'bridgeStalledTileNoLimit')]);
  assert.equal(findElements(only.render(), el => el.props.testID === 'bridge-all-clear').length, 0);
  assert.deepEqual(rowIds(only.render()), []);
  const group = () => byId(only.render(), 'bridge-group-unjudged');
  const unjudgedRows = () =>
    findElements(only.render(), el => String(el.props.testID ?? '').startsWith('bridge-unjudged-')).map(
      el => el.props.testID,
    );
  assert.deepEqual(unjudgedRows(), []);
  activate(group());
  assert.deepEqual(unjudgedRows(), ['bridge-unjudged-dev-far', 'bridge-unjudged-dev-near']);
  assert.deepEqual(flat(byId(only.render(), 'bridge-unjudged-dev-far')).split(' · '), [
    'dev/far',
    'build',
    say('en', 'bridgeNotJudged'),
  ]);

  const mixed = (
    await mount(found({ cards: [stopped('a', 50), live('b'), unjudged('c')] }), { locale: 'zh-Hant' })
  ).render();
  assert.equal(flat((byId(mixed, 'bridge-number-stalled').props.children as Element[])[0]), '1');
  assert.deepEqual(rowIds(mixed), ['bridge-row-dev-a']);
  assert.ok(flat(byId(mixed, 'bridge-group-unjudged')).endsWith(say('zh-Hant', 'bridgeNotJudgedGroup', { count: 1 })));
  const clear = (await mount(found({ cards: [live('b'), unjudged('c')] }))).render();
  assert.equal(findElements(clear, el => el.props.testID === 'bridge-all-clear').length, 1);
});

test('missing sources, an unadopted project, a failed read and loading each show their own line', async () => {
  const missing = (await mount(found({ missing: { agents: 'agentsFailed', journal: 'journalFailed' } }))).render();
  const line = renderedText(byId(missing, 'bridge-source-missing'));
  assert.ok(line.includes('agentsFailed') && line.includes('journalFailed'), line);
  assert.equal(
    renderedText(byId((await mount(found({ state: 'not-adopted' }))).render(), 'bridge-status')),
    'This project has no card workflows',
  );
  assert.equal(
    renderedText(byId((await mount(undefined, { error: true })).render(), 'bridge-status')),
    'Cannot read card records',
  );
  assert.equal(renderedText(byId((await mount(undefined)).render(), 'bridge-status')), 'Reading cards…');
});

test('Unreadable (N) counts unreadable cards and bad waiting fields, and opens on press to list each reason', async () => {
  // Blocks: a count that omits one source, or a group that cannot be opened.
  const data = found({
    cards: [{ ...live('w'), waitingProblem: { cause: 'noUntil', value: 'x' } }],
    unreadable: 1,
    unreadableCards: [{ workflow: 'dev', slug: 'bad', reason: 'noFrontmatter' }],
  });
  const panel = await mount(data);
  const group = () => byId(panel.render(), 'bridge-group-unreadable');
  assert.ok(flat(group()).endsWith(say('en', 'bridgeUnreadable', { count: 2 })));
  assert.equal(findElements(panel.render(), el => el.props.testID === 'bridge-problem-w').length, 0);
  activate(group());
  const open = panel.render();
  assert.match(renderedText(byId(open, 'bridge-problem-w')), /dev\/w/u);
  assert.match(renderedText(open), /dev\/bad.*without a front|dev\/bad/u);
  assert.equal(renderedText(group()).startsWith('▾'), true);
  assert.equal(
    findElements((await mount(found())).render(), el => el.props.testID === 'bridge-group-unreadable').length,
    0,
  );
});

test('a card whose waiting state is unknown is counted and listed under Unreadable with its cause, and the source line names its own', async () => {
  const unknown = { ...live('u'), waitingUnknown: { cause: 'read', detail: 'status failed' } };
  const panel = await mount(found({ cards: [stopped('a', 45), unknown], missing: { waiting: { cause: 'parse' } } }));
  const group = () => byId(panel.render(), 'bridge-group-unreadable');
  assert.equal(flat(group()).startsWith('▸'), true);
  assert.ok(flat(group()).endsWith('(1)'));
  activate(group());
  const tree = panel.render();
  const why = (cause: string, extra?: string) =>
    say('en', 'bridgeWaitingMissing', {
      why: [say('en', 'bridgeWaitingWhy_' + cause), extra].filter(Boolean).join(' · '),
    });
  assert.equal(flat(byId(tree, 'bridge-waiting-unknown-u')), why('read', 'status failed'));
  assert.equal(flat(byId(tree, 'bridge-source-waiting-unknown')), why('parse'));
  assert.deepEqual(rowIds(tree), ['bridge-row-dev-a']);
});

test('the read asks for this workspace, or all workspaces on the shared scope, and renders in Traditional Chinese', async () => {
  const here = await mount(found());
  here.render();
  await here.fetch();
  const all = await mount(found({ cards: [stopped('a', 40)] }), { all: true, locale: 'zh-Hant' });
  const tree = all.render();
  await all.fetch();
  assert.deepEqual([here.asked, all.asked], [[{ workspaceId: 'ws', all: false }], [{ workspaceId: 'ws', all: true }]]);
  assert.equal(flat((byId(tree, 'bridge-time-a').props.children as Element[])[0]), '40分');
});

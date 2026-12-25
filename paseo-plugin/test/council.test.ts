import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as jsxRuntime from 'react/jsx-runtime';
import ts from 'typescript';
import { compileFunction } from 'node:vm';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'node:test';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import { z } from 'zod';
import contribute from '../index.server.ts';
import { cardEventLabel, councilRow } from '../client/council-rows.ts';
import { councilRead, fleetTools } from './fleet-harness.ts';
import { councilCard, councilCards } from '../shared/council.ts';
import { cardEvent, type CardEvent } from '../shared/timeline.ts';
import { demoDay, seedCouncilDemo, seedGateDemo } from '../preview/council-fixture.ts';

async function scratch(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'demo-cards-'));
  t.after(() => rm(folder, { force: true, recursive: true }));
  return folder;
}

const t = (key: string, args?: Record<string, string>) => args?.choice ?? key;
const cli = fileURLToPath(new URL('../scripts/timeline.py', import.meta.url));
const day = (root: string, on = demoDay) =>
  JSON.parse(execFileSync('python3', [cli, root, '--day', on, '--json'], { encoding: 'utf8' })) as {
    adopted: boolean;
    unreadable: number;
    events: CardEvent[];
  };

async function councilHistory(t: TestContext) {
  const root = await scratch(t);
  const folder = join(root, 'docs/council');
  await mkdir(folder, { recursive: true });
  await writeFile(
    join(folder, 'README.md'),
    [
      '---',
      'entity-type: demo',
      'id-style: slug',
      'trunk: main',
      'stages:',
      '  states:',
      '    - name: frame',
      '      initial: true',
      '    - name: done',
      '      terminal: true',
      '---',
      '',
    ].join('\n'),
  );
  const git = (args: string[], env?: Record<string, string>) =>
    execFileSync('git', ['-C', root, ...args], { env: { ...process.env, ...env }, stdio: 'pipe', encoding: 'utf8' });
  git(['init', '-b', 'main']);
  const dated = (time: string, ...args: string[]) =>
    git(['-c', 'user.name=Demo', '-c', 'user.email=demo@example.test', '-c', 'commit.gpgsign=false', ...args], {
      GIT_AUTHOR_DATE: time,
      GIT_COMMITTER_DATE: time,
    });
  async function record(slug: string, body: string, time: string) {
    await writeFile(join(folder, slug + '.md'), body);
    git(['add', '.']);
    dated(time, 'commit', '-m', 'Record demo card');
  }
  return { root, record, git, dated };
}

async function councilScreen(data: unknown) {
  const filename = fileURLToPath(new URL('../client/council.tsx', import.meta.url));
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const modules: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    'react-native': {
      Platform: { OS: 'web' },
      Pressable: 'Pressable',
      ScrollView: 'ScrollView',
      Text: 'Text',
      View: 'View',
    },
    '@tanstack/react-query': { useQuery: () => ({ data, isError: false }) },
    '@getpaseo/plugin/client': {
      useRpc: () => () => data,
      useTranslation: () => ({ locale: 'en', t: (key: string) => key }),
    },
    '../shared/council': { councilCards },
    './council-rows': { cardEventLabel, councilRow },
    './messages': { messages: {} },
  };
  const exports = {} as { CouncilPanel: (props: object) => unknown };
  compileFunction(outputText, ['exports', 'require'], { filename })(exports, (name: string) => {
    assert.ok(Object.hasOwn(modules, name), `Unexpected import: ${name}`);
    return modules[name];
  });
  return exports.CouncilPanel({
    theme: { colors: {} },
    workspaceId: 'ws',
    all: false,
    selection: null,
    select: () => {},
  });
}

function testIds(node: unknown): string[] {
  if (Array.isArray(node)) return node.flatMap(testIds);
  if (!node || typeof node !== 'object' || !('props' in node)) return [];
  const { testID, children } = (node as { props: { testID?: string; children?: unknown } }).props;
  return [...(testID ? [testID] : []), ...testIds(children)];
}

test('the council tab shows its empty state only when no read failed', async () => {
  const empty = { state: 'found', cards: [], unreadable: 0 };
  assert.ok(testIds(await councilScreen({ ...empty, failed: [] })).includes('council-status'));
  const failed = testIds(await councilScreen({ ...empty, failed: ['one read failed'] }));
  assert.deepEqual([failed.includes('council-failed'), failed.includes('council-status')], [true, false]);
});

const demoCard = (...fields: string[]) => ['---', ...fields, '---', ''].join('\n');

for (const [name, read] of [
  [
    'timeline.py --council',
    async (root: string) => {
      const council = await councilRead(root);
      return [{ events: council.cards[0]?.steps ?? [] }, council] as const;
    },
  ],
  [
    'Python CLI',
    async (root: string) => {
      const cliRead = (...args: string[]) =>
        JSON.parse(execFileSync('python3', [cli, root, ...args, '--json'], { encoding: 'utf8' }));
      return [
        z.object({ events: z.array(cardEvent) }).parse(cliRead('--day', demoDay)),
        z.object({ cards: z.array(councilCard) }).parse(cliRead('--council')),
      ] as const;
    },
  ],
] as const) {
  test(`${name} attributes merged council changes to the original branch commit`, async t => {
    const { root, record, git, dated } = await councilHistory(t);
    const at = (minute: string) => `${demoDay}T09:${minute}:00+08:00`;
    await record('q1', demoCard('status: frame'), at('00'));
    const opened = git(['rev-parse', 'HEAD']).trim();
    git(['switch', '-c', 'rule-q1']);
    await record('q1', demoCard('status: done', 'verdict: ruled', 'choice: B'), at('10'));
    const ruled = git(['rev-parse', 'HEAD']).trim();
    git(['switch', 'main']);
    await writeFile(join(root, 'unrelated.txt'), 'Synthetic main change\n');
    git(['add', 'unrelated.txt']);
    dated(at('15'), 'commit', '-m', 'Record unrelated change');
    dated(at('20'), 'merge', '--no-ff', '-m', 'Merge demo ruling', 'rule-q1');

    const [{ events }, { cards }] = await read(root);
    assert.deepEqual(
      events.map(({ event, ref, time }) => [event, ref, time]),
      [
        ['opened', opened, at('00')],
        ['stage', ruled, at('10')],
        ['council-ruled', ruled, at('10')],
      ],
    );
    assert.equal(cards.length, 1);
    assert.deepEqual(cards[0].steps, events);
    assert.equal(councilRow(cards[0], (key: string) => key).minutes, 10);
  });
}

test('committed council cards preserve quotes, omit unset fields and strip trailing comments', async t => {
  const { root, record } = await councilHistory(t);
  const now = '2026-02-03T09:00:00+08:00';
  await record(
    'quotes',
    demoCard('title: "A: quoted # title"', "verdict: 'ruled'", 'applied_to: Demo change # trailing comment'),
    now,
  );
  await record('unset', demoCard('title: # comment-only', 'asked_by: null', 'applied_to: ~', 'choice: '), now);
  const { cards } = await councilRead(root);
  const quotes = cards.find(card => card.slug === 'quotes')!;
  const unset = cards.find(card => card.slug === 'unset')!;
  assert.deepEqual([quotes.title, quotes.verdict, quotes.appliedTo], ['A: quoted # title', 'ruled', 'Demo change']);
  assert.deepEqual(
    [unset.title, unset.askedBy, unset.appliedTo, unset.choice],
    [undefined, undefined, undefined, undefined],
  );
});

test('a chosen option comes from the question, not either kind of fence or the ruling', async ctx => {
  const { root, record } = await councilHistory(ctx);
  await record(
    'choice',
    demoCard('status: done', 'verdict: ruled', 'choice: A') +
      [
        '',
        '## Question',
        '',
        '```',
        '- A. Backtick decoy',
        '```',
        '',
        '~~~',
        '- A. Tilde decoy',
        '~~~',
        '',
        '- **A.** Keep the file',
        '- B. Replace it',
        '',
        '## Ruling',
        '',
        '- A. Ruling decoy',
        '',
      ].join('\n'),
    '2026-02-03T09:00:00+08:00',
  );
  const {
    cards: [card],
  } = await councilRead(root);
  assert.deepEqual(card.options, [
    ['A', 'Keep the file'],
    ['B', 'Replace it'],
  ]);
  assert.equal(councilRow(card, t).decision, 'councilRuled A Keep the file');
});

test('the council server sorts by instant across offsets, with an undated card last', async t => {
  const { root, record } = await councilHistory(t);
  await fleetTools(t);
  await record('east', demoCard('status: done', 'verdict: ruled'), '2026-02-03T12:00:00+08:00');
  await record('utc', demoCard('status: done', 'verdict: ruled'), '2026-02-03T05:30:00Z');
  await record('aaa-undated', 'Not a card yet\n', '2026-02-03T06:00:00Z');
  await record('aaa-undated', demoCard('status: frame'), '2026-02-03T07:00:00Z');
  let handler: ((input: object, context: object) => Promise<unknown>) | undefined;
  contribute({
    handle(contract: unknown, fn: typeof handler) {
      if (contract === councilCards) handler = fn;
    },
  } as unknown as PluginServerContext);
  const context = {
    paseo: { workspaces: { list: async () => ({ entries: [{ id: 'demo', projectRootPath: root }] }) } },
  };
  const { cards } = councilCards.output.parse(await handler!({ workspaceId: 'demo', all: false }, context));
  assert.deepEqual(
    cards.map(card => card.slug),
    ['utc', 'east', 'aaa-undated'],
  );
  assert.deepEqual(cards[2].steps, []);
});

test('reader uses the boot entity directory and recorded statuses in inline and split-root commits', async t => {
  const { local, other } = await seedCouncilDemo(await scratch(t));
  const [{ events }, fallback] = [day(local), day(other)];
  assert.equal(
    events.some(event => event.card === 'stale' || event.detail === 'Uncommitted edit'),
    false,
  );
  assert.deepEqual(
    events.filter(e => e.card === 'cache').map(e => [e.event, e.from, e.to, e.verdict]),
    [
      ['opened', undefined, undefined, undefined],
      ['stage', 'frame', 'done', undefined],
      ['council-ruled', undefined, undefined, 'ruled'],
      ['stage', 'done', 'deliberate', undefined],
      ['stage', 'deliberate', 'done', undefined],
      ['council-ruled', undefined, undefined, 'his'],
    ],
  );
  assert.deepEqual(
    events.filter(e => e.returned).map(e => [e.from, e.to]),
    [['done', 'deliberate']],
  );
  assert.deepEqual(
    fallback.events.map(e => e.event),
    ['opened', 'stage', 'council-ruled', 'closed'],
  );
  assert.equal(new Set(events.map(e => e.id)).size, events.length);
  for (const e of events) assert.match(e.id, new RegExp(`^${e.workflow}/${e.card}/${e.ref}(?:/\\d+)?$`));
  assert.deepEqual(day(local).events, events);
  assert.deepEqual(day(local, '2026-02-04'), { adopted: true, unreadable: 0, events: [] });
  assert.deepEqual(day(await scratch(t)), { adopted: false, unreadable: 0, events: [] });
});

test('reader gives each added attempt its own or enclosing stage, never status, and distinguishes deletion from archive', async t => {
  const folder = await scratch(t);
  await seedGateDemo(folder);
  const { events } = day(folder);
  assert.deepEqual(
    events.filter(e => e.event === 'asked').map(e => [e.card, e.gate]),
    [
      ['missing', undefined],
      ['record', 'scope'],
      ['record', 'build'],
    ],
  );
  assert.deepEqual(
    events.filter(e => e.event === 'answered').map(e => [e.gate, e.decision]),
    [
      [undefined, 'approve'],
      ['scope', 'approve'],
      ['build', 'approve'],
    ],
  );
  assert.deepEqual(
    events.filter(e => e.event === 'removed').map(e => e.card),
    ['remove'],
  );
  assert.ok(!Object.hasOwn(events.find(e => e.event === 'asked' && e.card === 'missing')!, 'gate'));
});

test('council rows show three verdicts and running cards without inventing stages or write-back', async ctx => {
  const { local, other } = await seedCouncilDemo(await scratch(ctx));
  const [first, second] = await Promise.all([councilRead(local), councilRead(other)]);
  const cards = [...first.cards, ...second.cards];
  const row = (key: string) => councilRow(cards.find(card => card.slug === key)!, t);
  assert.deepEqual(
    [row('retry').decision, row('retry').tone, row('retry').minutes],
    ['councilRuled B 改用新方案', 'ruled', 13],
  );
  assert.deepEqual(
    [row('cache').decision, row('cache').tone, row('cache').minutes],
    ['councilHis A 保留原樣', 'his', 14],
  );
  assert.deepEqual([row('split').decision, row('split').appliedTo], ['councilUnavailable', 'councilAppliedMissing']);
  assert.deepEqual([row('logs').decision, row('logs').minutes], ['councilDeliberating', undefined]);
  const logs = cards.find(card => card.slug === 'logs')!;
  assert.equal(councilRow({ ...logs, steps: [] }, t).decision, 'councilRunning');
  const retry = cards.find(card => card.slug === 'retry')!;
  assert.ok(!retry.steps.map(e => cardEventLabel(e, t)).includes('councilDeliberating'));
  assert.equal(row('cache').askedBy, undefined);
});

test('a removed council keeps its committed detail without becoming a current list row', async t => {
  const { other } = await seedCouncilDemo(await scratch(t));
  await rm(join(other, 'docs/council/_archive/split.md'));
  execFileSync('git', ['-C', other, 'add', '-u']);
  execFileSync('git', ['-C', other, 'commit', '-m', 'Remove demo card'], {
    env: {
      ...process.env,
      GIT_AUTHOR_DATE: '2026-02-04T08:00:00+08:00',
      GIT_COMMITTER_DATE: '2026-02-04T08:00:00+08:00',
    },
  });
  const [removed] = (await councilRead(other)).cards;
  assert.equal(removed.removed, true);
  assert.equal(removed.verdict, 'unavailable');
  assert.equal(removed.options.length, 2);
  assert.deepEqual(
    removed.steps.map(e => e.event),
    ['opened', 'stage', 'council-ruled', 'closed', 'removed'],
  );
});

test('the council list resolves project roots through the workspace list, for this workspace or for all', async t => {
  const { local, other } = await seedCouncilDemo(await scratch(t));
  await fleetTools(t);
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  contribute({
    handle: (contract: unknown, fn: (input: object, context: object) => Promise<unknown>) => handlers.set(contract, fn),
  } as unknown as PluginServerContext);
  const entries = [
    { id: 'one', projectRootPath: local },
    { id: 'two', projectRootPath: other },
    { id: 'copy', projectRootPath: local },
  ];
  const context = { paseo: { workspaces: { list: async () => ({ entries }) } } };
  const council = async (all: boolean) =>
    councilCards.output.parse(await handlers.get(councilCards)!({ workspaceId: 'one', all }, context));
  assert.deepEqual(
    (await council(false)).cards.map(c => c.slug),
    ['logs', 'cache', 'retry'],
  );
  assert.deepEqual(
    (await council(true)).cards.map(c => c.slug),
    ['logs', 'cache', 'retry', 'split'],
  );
});

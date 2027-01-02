import { agentWatch } from '../server/stopped.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as says from '../client/work/pill-says.ts';
import { sayIn } from '../client/work/words.ts';
import * as answers from '../shared/answer.ts';
import { compiled, onPlatform } from './compiled.ts';
import { at, question, workOf } from './work-harness.ts';

const { pillOf } = says;
type Waits = says.Waits;

const none: Waits = {
  blocks: { pieces: 0, stops: 0 },
  questions: { mine: [], others: [] },
  needs: [],
};
const asked = (...ids: string[]) => ids.map(id => ({ id, key: `shed#${id}`, title: `關於 ${id}` }));
const [long, short] = ['照顧院子最裡面那三個菜圃和花的', '木工'];
const waiting = (name: string) => ({ id: name, name, why: 'permission' as const, here: false });
const failed = (name: string) => ({ id: name, name, why: 'error' as const, here: true });
const [T8, whole] = [
  { id: 'shed#T8', number: 'T8', name: '接水管' },
  { id: 'beds', name: '翻菜圃' },
];

test('a permission press reveals only its own footer once, before or after mount', async () => {
  const { mountEnd, revealPermission } = await import('../client/work/reveal.ts');
  const calls: string[] = [];
  const end = (id: string) =>
    mountEnd(id, { scrollIntoView: ({ block }) => calls.push(`${id} ${block}`), style: { scrollMarginBottom: '' } });
  const off = end('a');
  revealPermission('a');
  revealPermission('b');
  off();
  end('a')();
  assert.deepEqual(calls, ['a end']);
  end('b')();
  end('b')();
  assert.deepEqual(calls, ['a end', 'b end']);
});

test('switching chats waits for scroll restoration and expires if the footer never opens', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { mountEnd, revealPermission } = await import('../client/work/reveal.ts');
  let calls = 0;
  const footer = { scrollIntoView: () => calls++, style: { scrollMarginBottom: '' } };
  const off = mountEnd('d', footer);
  revealPermission('d', true);
  assert.equal(calls, 0);
  t.mock.timers.tick(500);
  assert.equal(calls, 1);
  off();
  revealPermission('e', true);
  t.mock.timers.tick(10000);
  mountEnd('e', footer)();
  assert.equal(calls, 1);
});

test('the pill says what stands first in the pane, how many questions wait, and what a press opens', () => {
  const says = (more: Partial<Waits>) => {
    const pill = pillOf(sayIn(true), { ...none, ...more });
    return pill && [pill.sign, pill.count, `${pill.says.join('')} | ${pill.does}`, `${pill.to.kind} ${pill.to.id}`];
  };
  const one = { questions: { mine: asked('Q1'), others: [] } };
  const both = { questions: { mine: asked('Q1'), others: asked('Q7', 'Q8') } };
  const far = { questions: { mine: [], others: asked('Q7', 'Q8') } };
  const blocks = { pieces: 0, stops: 1, agent: waiting(short) };
  const states: [Partial<Waits>, ReturnType<typeof says>][] = [
    [{}, undefined],
    [one, ['count', 1, '等你 | 打開 Q1 來回答', 'question shed#Q1']],
    [both, ['count', 1, '等你 · 2 題是其他代理問的 | 打開 Q1 來回答', 'question shed#Q1']],
    [far, ['count', 0, '2 題是其他代理問的 | 打開 Q7 來回答', 'question shed#Q7']],
    [{ ...one, blocks }, ['permission', 2, '等你 2 · 木工等你允許 | 開對話', `agent ${short}`]],
    [{ ...both, blocks }, ['permission', 2, '等你 2 · 木工等你允許 · 2 題是其他代理問的 | 開對話', `agent ${short}`]],
    [
      { ...one, blocks: { pieces: 0, stops: 1, agent: waiting(long) } },
      ['permission', 2, '等你 2 · 照顧院子最裡面那三個菜圃…等你允許 | 開對話', `agent ${long}`],
    ],
    [
      { blocks: { pieces: 0, stops: 1, agent: failed(short) } },
      ['error', 1, '等你 1 · 木工出錯停了 | 開對話', `agent ${short}`],
    ],
    [
      { ...one, blocks: { ...blocks, pieces: 1, work: T8 } },
      ['permission', 2, '等你 2 · 木工等你允許 · 1 件卡住 | 開對話', `agent ${short}`],
    ],
    [
      { ...one, blocks: { pieces: 1, stops: 0, work: T8 } },
      ['stuck', 1, '1 件卡住 · 等你 1 | 打開工作 T8', 'work shed#T8'],
    ],
    [{ blocks: { pieces: 1, stops: 0, work: whole } }, ['stuck', 0, '1 件卡住 | 打開工作', 'work beds']],
    [{ needs: [T8] }, ['ask', 0, '1 件工作要你，代理還沒問 | 請它問我', 'ask shed#T8']],
    [{ needs: [{ ...T8, told: true }] }, ['back', 0, '5 秒內可以收回 | 收回', 'back shed#T8']],
    [{ needs: [T8, whole] }, ['ask', 0, '2 件工作要你，代理還沒問 | 打開工作 T8', 'work shed#T8']],
    [
      { ...far, blocks, takes: { id: 'Q1', action: 'press 2' }, needs: [T8] },
      ['back', 0, '5 秒內可以收回 | 收回 Q1', 'back press 2'],
    ],
    [{ ...one, needs: [T8] }, ['count', 1, '等你 | 打開 Q1 來回答', 'question shed#Q1']],
  ];
  for (const [state, expected] of states) assert.deepEqual(says(state), expected);
  const full = pillOf(sayIn(true), { ...none, ...one, blocks: { pieces: 0, stops: 1, agent: waiting(long) } })?.whole;
  assert.equal(full, `等你 2 · ${long}等你允許。按一下：去${long}的對話`);
});

const nothing = () => null;
const agentOf = (id: string, more: object = {}) => ({
  ...{
    id,
    workspaceId: 'w',
    title: id,
    status: 'running',
    updatedAt: '10:00',
    archivedAt: null,
    pendingPermissions: [],
  },
  ...more,
});
type Agent = ReturnType<typeof agentOf>;
type Update = { kind: 'upsert'; agent: Agent } | { kind: 'remove'; agentId: string };

test('an agent stands as stopped from when it asked or failed until it goes on, also over a missed change', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const watch = agentWatch();
  const asks = { pendingPermissions: [{}] };
  let pages = [[agentOf('a', asks), agentOf('b')], [agentOf('c', { status: 'error' })]];
  let tell: (update: Update) => void = nothing;
  const list = async ({ page }: { page?: { cursor: string } }) => {
    const at = Number(page?.cursor ?? 0);
    const hasMore = at + 1 < pages.length;
    return {
      entries: pages[at].map(agent => ({ agent })),
      pageInfo: { hasMore, nextCursor: hasMore ? `${at + 1}` : null },
    };
  };
  const subscribe = (hear: typeof tell) => {
    tell = hear;
    return nothing;
  };
  const read = () => new Promise(resolve => setImmediate(resolve));
  const now = () => watch.now().map(({ id, why, since }) => `${id} ${why} ${since}`);
  let heard = 0;
  watch.hear(() => heard++);
  const stop = watch.start({ list, subscribe } as never);
  await read();
  assert.deepEqual([now(), heard], [['a permission 10:00', 'c error 10:00'], 1]);
  tell({ kind: 'upsert', agent: agentOf('b', { updatedAt: '10:01' }) });
  tell({ kind: 'upsert', agent: agentOf('a', { ...asks, updatedAt: '10:02' }) });
  assert.deepEqual([now()[0], heard], ['a permission 10:00', 1], 'nothing changed for him');
  tell({ kind: 'upsert', agent: agentOf('a') });
  tell({ kind: 'remove', agentId: 'c' });
  assert.deepEqual([now(), watch.isRunning('a'), watch.isRunning('c')], [[], true, false]);
  tell({ kind: 'upsert', agent: agentOf('b', { ...asks, updatedAt: '10:03' }) });
  pages = [[agentOf('a'), agentOf('b')]];
  t.mock.timers.tick(60_000);
  await read();
  await read();
  assert.deepEqual(now(), []);
  stop();
});

test('what is heard of an agent while the list is read page by page stays, whatever a page says of it', async t => {
  const watch = agentWatch();
  let tell: (update: Update) => void = nothing;
  let second: () => void = nothing;
  const page = (agents: Agent[], nextCursor: string | null) => ({
    entries: agents.map(agent => ({ agent })),
    pageInfo: { hasMore: !!nextCursor, nextCursor },
  });
  const asks = { pendingPermissions: [{}] };
  const list = ({ page: next }: { page?: { cursor?: string } }) =>
    next?.cursor
      ? new Promise(resolve => {
          second = () => resolve(page([agentOf('c', asks), agentOf('d')], null));
        })
      : Promise.resolve(page([agentOf('a'), agentOf('b')], '1'));
  const subscribe = (hear: typeof tell) => {
    tell = hear;
    return nothing;
  };
  const read = () => new Promise(resolve => setImmediate(resolve));
  t.after(watch.start({ list, subscribe } as never));
  await read();
  tell({ kind: 'upsert', agent: agentOf('a', { ...asks, status: 'idle', updatedAt: '10:01' }) });
  tell({ kind: 'upsert', agent: agentOf('c', { updatedAt: '10:02' }) });
  tell({ kind: 'remove', agentId: 'd' });
  tell({ kind: 'upsert', agent: agentOf('e', { ...asks, updatedAt: '10:03' }) });
  second();
  await read();
  const now = watch.now().map(({ id, since }) => `${id} ${since}`);
  assert.deepEqual(now, ['a 10:01', 'e 10:03']);
  assert.deepEqual(['a', 'b', 'c', 'd'].map(watch.isRunning), [false, true, true, false]);
});

test('how the agents stand is another text when one comes, goes or gets other work, and not when one runs', async () => {
  const watch = agentWatch();
  let tell: (update: Update) => void = nothing;
  const entries = ['a', 'b'].map(id => ({ agent: agentOf(id, { labels: { ticket: 'T1' } }) }));
  const list = async () => ({ entries, pageInfo: { hasMore: false } });
  const subscribe = (hear: typeof tell) => {
    tell = hear;
    return nothing;
  };
  assert.equal(watch.stand(), undefined);
  const stop = watch.start({ list, subscribe } as never);
  await new Promise(resolve => setImmediate(resolve));
  const first = watch.stand();
  const after = (id: string, more: object) => {
    tell({ kind: 'upsert', agent: agentOf(id, { labels: { ticket: 'T1' }, ...more }) });
    return watch.stand() === first;
  };
  assert.ok(first && after('a', { status: 'idle', updatedAt: '10:05', labels: { ticket: 'T1', 'a.tab': 'x' } }));
  for (const more of [{ title: 'c' }, { labels: { ticket: 'T2' } }, { workspaceId: 'x' }, { archivedAt: '10:06' }])
    assert.deepEqual([after('a', more), after('a', {})], [false, true], JSON.stringify(more));
  assert.equal(after('c', {}), false);
  tell({ kind: 'remove', agentId: 'c' });
  assert.equal(watch.stand(), first);
  stop();
});

test('Paseo without a place for the pill starts the plugin all the same', async () => {
  const { addPill } = (await compiled('pill.tsx', {
    'react/jsx-runtime': jsx,
    './stack.tsx': {},
  })) as { addPill: (client: object, title: string) => () => void };
  assert.doesNotThrow(() => addPill({}, 'Waiting')());
  const added: string[] = [];
  const remove = addPill(
    {
      addComposerPillItem: ({ id }: { id: string }) => {
        added.push(id);
        return () => added.pop();
      },
    },
    'Waiting',
  );
  assert.deepEqual(added, ['work-waits']);
  remove();
  assert.equal(added.length, 0);
  const stop = addPill(
    {
      addChatFooterItem: ({ id }: { id: string }) => {
        added.push(id);
        return () => added.pop();
      },
    },
    'Waiting',
  );
  assert.deepEqual(added, ['watch-question']);
  stop();
  assert.deepEqual(added, []);
});

type Node = {
  type: unknown;
  props: { testID?: string; style?: unknown; left?: number; onPress?: () => void; children?: unknown };
};
const nodes = (node: unknown): Node[] => {
  if (Array.isArray(node)) return node.flatMap(nodes);
  const { type, props } = (node || {}) as Node;
  if (typeof type === 'function') return [node as Node, ...nodes(type(props))];
  return props ? [node as Node, ...nodes(props.children)] : [];
};

test('the pill passes history availability to its work and step pages', () => {
  type Loaded = {
    type: (props: object) => { props: { screen: import('../client/work/parts.tsx').Screen } };
    props: object;
  };
  const query = { data: {} };
  const { pillFor } = compiled('pill.tsx', {
    react: { useRef: nothing },
    'react/jsx-runtime': jsx,
    '@getpaseo/plugin/client': { useAgent: nothing, useTranslation: () => ({}) },
    './reading.ts': {
      holdsWork: () => true,
      useFilterOff: () => [false],
      useWork: () => ({ work: workOf(), ask: nothing, query }),
    },
    './stack.tsx': { useStack: () => ({ stack: [] }) },
    './stopped.ts': { useStopped: () => [] },
    './view.ts': { placeOf: () => ({ kind: 'all', missing: false }) },
    './whose.ts': { lineOf: () => [], whoseOf: nothing },
    './words.ts': { isChinese: () => false, sayIn },
  }) as { pillFor: (client: object) => (props: object) => Loaded };
  const pill = pillFor({});
  for (const [pending, failed] of [
    ['work', undefined],
    ['boards', undefined],
    [undefined, null],
    ['refresh', at(0)],
  ]) {
    query.data = { pending, historyFailed: failed };
    const { type, props } = pill({ host: {}, theme: {}, layout: {} });
    const { screen } = type(props).props;
    assert.equal(screen.pending, pending === 'boards' ? undefined : pending);
    assert.equal(screen.historyFailed, failed);
  }
});

for (const OS of ['android', 'ios', 'web'])
  test(`the pill names and takes back the answer it counts down on ${OS}`, () => checkCountdown(OS));

function checkCountdown(OS: string) {
  const given = (minute: number, due: number) => ({ key: 'shed#Q1', asked: at(minute), at: at(minute), due });
  const [older, newer] = [given(1, 1000), given(9, 4000)];
  const back: object[] = [];
  const held = [older, Object.assign(newer, { kind: 'answer' })];
  const current = question({ id: 'Q1', key: newer.key, asked: newer.asked });
  const reminder = { ...current, until: 8000, due: 3000 };
  let notice: string | undefined;
  let chinese = true;
  const putting = [{ question: current, rest: reminder }];
  const none = { waits: [] as (typeof current)[], others: [current], sent: [], putting };
  const { pillFor } = onPlatform('pill.tsx', OS, {
    react: { useRef: () => ({}) },
    'react/jsx-runtime': jsx,
    'react-native': {
      ...{ View: 'View', Text: 'Text', Pressable: 'Pressable' },
      useWindowDimensions: () => ({}),
    },
    '@getpaseo/plugin/client/ui': { Icon: nothing },
    '@getpaseo/plugin/client': { useAgent: nothing, useTranslation: () => ({}) },
    '../../shared/answer.ts': answers,
    './acts.tsx': { icons: {} },
    './answering.tsx': {
      useAnswering: () => ({
        held,
        here: [current],
        resting: {
          here: [reminder],
          of: nothing,
          notice,
          lost: notice && { id: current.id },
          left: (due: number) => due,
          end: (...args: unknown[]) => back.push(args),
        },
        leftOf: (due: number) => due,
        takeBack: (row: object) => back.push(row),
      }),
    },
    './calm.ts': { useCalm: () => true },
    './calling.tsx': { useNew: () => [] },
    './counting.tsx': { useEnd: () => ({}) },
    './drain.tsx': { Drain: nothing },
    './held.tsx': { Held: 'Held' },
    './needing.tsx': { useNeedIn: nothing, useNeeding: () => ({}) },
    './parts.tsx': { his: {}, faded: nothing, useScreen: () => ({ colors: {}, say: sayIn(chinese) }) },
    './pill-says.ts': says,
    './pieces.ts': { usePieces: () => ({ his: [], blocks: { agents: [], pieces: [] } }) },
    './reading.ts': {
      holdsWork: () => true,
      useFilterOff: () => [false],
      useFocusedPiece: nothing,
      useWork: () => ({ work: workOf(), ask: nothing, query: {} }),
    },
    './stack.tsx': { useStack: () => ({ stack: [] }) },
    './stopped.ts': { useStopped: () => [] },
    './stuck.tsx': {
      useStoppedName: nothing,
      useReveal: () => ({ visit: (_id: string, _permission: boolean, go: () => void) => go(), hint: nothing }),
    },
    './view.ts': { placeOf: () => ({ kind: 'all', missing: false }) },
    './waiting-list.tsx': {
      arrivalOf: () => current.key,
      useAsked: () => ({ asks: new Set([current.key]) }),
      useRound: () => none,
    },
    './whose.ts': { lineOf: () => [], whoseOf: nothing },
    './words.ts': { isChinese: () => true, sayIn },
  }) as { pillFor: (client: object) => (props: object) => unknown };
  const render = () => nodes(pillFor({})({ agentId: 'a', host: {}, layout: {}, theme: {}, workspaceId: 'w' }));
  assert.deepEqual(render().find(({ props }) => props.testID === 'work-pill-does')?.props.style, {
    ...(OS === 'android' ? {} : { fontFamily: 'system-ui' }),
    fontSize: 13,
    lineHeight: 20,
    color: undefined,
    fontWeight: '600',
    flexShrink: 0,
  });
  assert.deepEqual(
    render().flatMap(({ props }) => props.left ?? []),
    [4000],
  );
  render()
    .find(({ props }) => props.testID === 'work-pill')
    ?.props.onPress?.();
  assert.deepEqual(back, [newer]);
  held.pop();
  const later = render();
  assert.deepEqual(
    later.flatMap(({ props }) => props.left ?? []),
    [3000],
  );
  later.find(({ props }) => props.testID === 'work-pill')?.props.onPress?.();
  assert.deepEqual(back, [newer, [current, reminder.until, reminder.due]]);
  notice = 'undoRestFailed';
  for (const language of [true, false]) {
    chinese = language;
    const want = chinese ? `沒能收回 ${current.id}，它還放著。` : `Could not undo. ${current.id} is still set aside.`;
    assert.ok(render().some(({ props }) => props.children === want));
  }
  const latest = putting.pop();
  assert.ok(render().some(({ props }) => props.children === `Could not undo. ${current.id} is still set aside.`));
  if (latest) putting.push(latest);
  notice = undefined;
  putting[0].rest = { ...reminder, due: 5000 };
  const visible = () => render().some(({ props }) => props.testID === 'work-pill');
  const numbered = () => render().some(({ props }) => props.testID === 'pill-disc');
  assert.ok(visible() && !numbered(), 'only other agents have questions so there is no number');
  none.others.pop();
  assert.ok(!visible(), 'a different press is not his to undo');
  none.waits.push(current);
  assert.ok(visible() && numbered(), 'clearing the filter makes that question count');
}

test('the pill counts stops with its own questions and offers Allow only in the requesting chat', () => {
  const blocks = { pieces: 0, stops: 1, agent: { ...waiting(short), here: true } };
  const pill = pillOf(sayIn(true), { ...none, blocks });
  assert.deepEqual(
    [pill?.sign, pill?.count, pill?.says.join(''), pill?.does],
    ['permission', 1, '等你 1 · 木工等你允許', '去按允許'],
  );
  const more = pillOf(sayIn(true), { ...none, blocks, questions: { mine: asked('a', 'b'), others: [] } });
  assert.equal(more?.says.join(''), '等你 3 · 木工等你允許');
  assert.equal(pillOf(sayIn(true), { ...none, blocks: { ...blocks, stops: 4 } })?.count, 4);
  assert.deepEqual(pill?.to, { kind: 'agent', id: short });
});

test('an agent alone can call for permission even on a project with no tickets', async () => {
  const { pillFor } = (await compiled('pill.tsx', {
    'react/jsx-runtime': jsx,
    './reading.ts': { useWork: () => ({ work: workOf(), query: {} }), holdsWork: () => false },
    './stopped.ts': { useStopped: () => [{ id: 'b' }] },
  })) as typeof import('../client/work/pill.tsx');
  const pill = pillFor({} as Parameters<typeof pillFor>[0]);
  assert.ok(pill({ workspaceId: 'w', host: { id: 'host' } } as Parameters<typeof pill>[0]));
});

test('an officer reminder in the current chat never offers to allow a request', () => {
  const agent = { ...waiting('Grower'), helpers: 3 };
  const pill = pillOf(sayIn(false), { ...none, blocks: { pieces: 0, stops: 1, agent } });
  assert.equal(pill?.count, 1);
  assert.equal(pill?.does, 'Open conversation');
  assert.match(pill?.whole ?? '', /Grower has not handled requests from 3 helpers/);
  assert.deepEqual(pill?.to, { kind: 'agent', id: 'Grower' });
});

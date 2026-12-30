import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sayIn } from '../client/work/words.ts';
import type { Stopped } from '../client/work/stopped.ts';
import { type Place, groupedBy, inTurn, piecesOf } from '../client/work/view.ts';
import { blocksOf, reasonOf, stopsOf, quietOf } from '../client/work/halts.ts';
import { agent, at, loneOf, purposeOf, stepOf, workOf, workspace } from './work-harness.ts';

const all = { kind: 'all', missing: false } as const;
const stop = (id: string, why: Stopped['why'] = 'permission'): Stopped => ({
  id,
  why,
  since: at(5),
  name: id,
  workspaceId: workspace,
});
const en = sayIn(false);
const zh = sayIn(true);

test('a quiet piece waits with the last event, on the page and in progress', () => {
  const row = loneOf('T8', 'silent', { state_since: at(-120), news: 'ground flour', stage: 'prepare' });
  const work = workOf({ tickets: [row] });
  const pieces = piecesOf(work, all, { asks: new Set() });
  const groups = groupedBy(work, pieces);
  assert.deepEqual([groups.waits[0]?.state, groups.stuck.length, inTurn([row])], ['silent', 0, [row]]);
  assert.deepEqual(quietOf(row, work.at, zh), ['3 小時沒有消息', '最後：ground flour，今天 09:00']);
  assert.deepEqual(quietOf(row, work.at, en), ['no news for 3 hours', 'Last: ground flour, today 09:00']);
});

test('the ticket comes first, then a single signed piece under way, never a task or a guess', () => {
  const one = loneOf('T8', 'working', { by: 'b', card: 'dev/pie' });
  const other = loneOf('T9', 'working', {
    by: agent,
    updated: at(1),
    line: [{ at: at(0), by: agent, stage: 'mix', notes: [] }],
  });
  const maker = { parent: agent, created: at(2), name: null, task: 'pie', ticket: 'T9' };
  const lookup = (ticket: string | null) => {
    const work = workOf({ tickets: [one, other], agents: { b: { ...maker, ticket } } });
    return stopsOf(work, [stop('b')]).agents[0].unit?.id;
  };
  assert.equal(lookup('T9'), 'shared#T9');
  assert.equal(lookup(null), 'shared#T8');
  const work = workOf({
    tickets: [one, other, loneOf('T7', 'silent', { by: 'b' })],
    agents: { b: { ...maker, ticket: null } },
  });
  const { agents, halted } = stopsOf(work, [stop('b')]);
  assert.equal(agents[0].unit, undefined);
  assert.equal(halted.size, 0);
});

test('one set of rows puts permissions and errors first, counts unplaced agents and omits hidden work', () => {
  const tickets = [
    loneOf('T1', 'stuck', { by: 'a' }),
    loneOf('T2', 'stuck', { by: 'b', note: 'no oats' }),
    loneOf('T3', 'silent', { by: 'c' }),
  ];
  const work = workOf({ tickets });
  const { agents, halted } = stopsOf(work, [stop('c', 'error'), stop('x')]);
  const pieces = piecesOf(work, all, { asks: new Set(), halted });
  const blocks = blocksOf(all, agents, pieces);
  assert.deepEqual(
    blocks.agents.map(row => row.why),
    ['permission', 'error'],
  );
  assert.deepEqual(
    blocks.pieces.map(row => row.unit.id),
    ['shared#T2', 'shared#T1'],
  );
  assert.equal(blocks.count, 4);
  assert.equal(blocksOf(all, agents, pieces.slice(0, 2)).count, 3);
  assert.equal(blocksOf({ kind: 'work', unit: pieces[0].unit }, agents, [pieces[0]]).count, 1);
});

test('use the words of the block verbatim, then the stage, and never invent a mover', () => {
  const row = stepOf('stuck', { stage: 'oven', note: 'No heat!' });
  assert.equal(reasonOf(row, zh), '「No heat!」');
  assert.equal(reasonOf({ ...row, note: null }, en), '“oven”');
  assert.equal(reasonOf(stepOf('stuck'), zh), '代理說卡住，沒有寫原因');
  assert.equal(reasonOf(stepOf('stuck'), en), 'The agent reported a block without a reason');
  assert.equal(reasonOf({ ...row, by: null }, zh), row.title);
  const unit = purposeOf('bakery', [{ ...row, by: null }]);
  const work = workOf({ purposes: [unit] });
  assert.equal(blocksOf(all, [], piecesOf(work, all, { asks: new Set() })).count, 1);
});

const alarm = loneOf('T9', 'stuck', {
  by: 'oven',
  line: [{ at: at(1), by: null, stage: 'blocked', notes: [{ at: at(1), text: 'Oven offline' }] }],
});

test('permission, error, silence and both reports have matching card and page sentences', async () => {
  const { compiled } = await import('./compiled.ts');
  const model = await import('../client/work/model.ts');
  const view = await import('../client/work/view.ts');
  const halts = await import('../client/work/halts.ts');
  for (const say of [zh, en]) {
    const tickets = [
      loneOf('T1', 'working', { by: 'a' }),
      loneOf('T2', 'working', { by: 'b' }),
      loneOf('T3', 'stuck', { note: 'Late flour' }),
      loneOf('T4', 'stuck'),
      loneOf('T5', 'silent', { state_since: at(-120), news: 'mixed' }),
      alarm,
    ];
    const shared = purposeOf('market', [
      stepOf('working', { id: 'T6', by: 'c' }),
      stepOf('working', { id: 'T7', by: 'd' }),
      stepOf('working', { id: 'T8', by: 'e' }),
    ]);
    const work = workOf({ tickets, purposes: [shared] });
    const asked = {
      ...stopsOf(work, [stop('a'), stop('b', 'error'), stop('c'), stop('d', 'error')]),
      asks: new Set<string>(),
    };
    const { usePieceStands: readPiece } = (await compiled('stands.tsx', {
      './parts.tsx': { useScreen: () => ({ work, say }) },
      './model.ts': model,
      './view.ts': view,
      './halts.ts': halts,
      './waiting-list.tsx': { useAsked: () => asked },
      './answering.tsx': { useAnswering: () => ({}), useNext: () => () => undefined },
      './needing.tsx': { useNeeding: () => ({}) },
      '../../shared/need.ts': { needOf: () => undefined },
    })) as typeof import('../client/work/stands.tsx');
    const stands = readPiece();
    const pieces = piecesOf(work, all, asked);
    const rows = pieces.filter(piece => piece.unit.kind === 'lone').map(piece => JSON.stringify(stands(piece)));
    const expected =
      say === zh
        ? ['在等你允許它動手', '代理出錯，停下來了', '「Late flour」', '代理說卡住，沒有寫原因', '3 小時沒有消息']
        : [
            'Waiting for your permission to proceed',
            'The agent stopped after an error',
            '“Late flour”',
            'The agent reported a block without a reason',
            'no news for 3 hours',
          ];
    for (const [index, text] of expected.entries()) assert.ok(rows[index].includes(text), rows[index]);
    const program = pieces.find(piece => piece.unit.id === 'shared#T9');
    assert.ok(program);
    const report = stands(program);
    assert.ok(report.more.includes('Oven offline') && report.more.includes(say('program')));
    assert.equal(report.who, undefined);
    const market = pieces.find(piece => piece.unit.id === 'market');
    assert.ok(market);
    assert.equal(market.state, 'moving');
    const now = stands(market);
    for (const reason of expected.slice(0, 2)) assert.ok(now.more.includes(reason), reason);
  }
});

async function rowFixture(work: ReturnType<typeof workOf>, stopped: Stopped[], say = zh) {
  const { compiled } = await import('./compiled.ts');
  const asked = stopsOf(work, stopped);
  const groups = groupedBy(work, piecesOf(work, all, { ...asked, asks: new Set() }));
  const blocks = blocksOf(all, asked.agents, groups.open);
  let open = false;
  const visits: string[] = [];
  const nothing = () => null;
  const { StuckCard, StuckRows } = (await compiled('stuck.tsx', {
    react: {
      useEffect: nothing,
      useLayoutEffect: nothing,
      useRef: nothing,
      useState: (value: unknown) =>
        Array.isArray(value)
          ? [[]]
          : [
              open,
              () => {
                open = !open;
              },
            ],
    },
    'react/jsx-runtime': await import('react/jsx-runtime'),
    'react-native': { View: 'View' },
    '@getpaseo/plugin/client/ui': { Icon: 'Icon' },
    './model.ts': await import('../client/work/model.ts'),
    './halts.ts': await import('../client/work/halts.ts'),
    './parts.tsx': { useScreen: () => ({ colors: {}, work, say, stopped, line: [], place: all }) },
    './waiting-list.tsx': { useRound: () => ({}) },
    './pieces.ts': { usePieces: () => ({ ...groups, blocks }) },
    './who.tsx': { useConversation: (id: string) => ({ press: () => visits.push(id) }) },
    './following.tsx': { useNews: (_board: string, id: string) => `reply ${id}` },
    './stands.tsx': {
      useCalled: () => (id: string) => id,
    },
    './rows.tsx': { Row: 'Row', AllLine: 'More' },
    './progress.tsx': { pieceAsPop: ({ unit }: { unit: { id: string } }) => ({ id: unit.id }) },
  })) as typeof import('../client/work/stuck.tsx');
  type Row = {
    title?: string;
    bits?: unknown[];
    reason?: { props: { text: string } };
    beside?: { props: { name: string } };
    id?: string;
    pop?: { id: string };
    onPress?: () => void;
    text?: string;
    children?: unknown;
  };
  const rows = (value: unknown): Row[] => {
    if (Array.isArray(value)) return value.flatMap(rows);
    const { type, props } = (value ?? {}) as { type?: string | ((props: Row) => unknown); props: Row };
    if (typeof type === 'function') return rows(type(props));
    return type === 'Row' || type === 'More' ? [props] : props ? rows(props.children) : [];
  };
  const read = () => rows(StuckCard());
  return { read, visits, blocks, rows, StuckRows };
}

test('three rows fold in place, conversations open for stops and reports open the piece', async () => {
  const tickets = [
    loneOf('T1', 'stuck', { by: 'a' }),
    loneOf('T2', 'stuck', { by: 'b', note: 'no oats' }),
    loneOf('T3', 'working', { by: 'c' }),
  ];
  const work = workOf({ tickets });
  const stopped = [stop('c', 'error'), stop('x')];
  const { read, visits, blocks, rows, StuckRows } = await rowFixture(work, stopped);
  const first = read();
  assert.deepEqual(
    rows(StuckRows({ blocks })).map(row => row.id ?? row.text ?? row.title),
    first.map(row => row.id ?? row.text ?? row.title),
  );
  assert.deepEqual(
    first.map(r => r.id || r.text || r.title),
    ['對話「x」', 'T3', 'T2', '還有 1 件卡住'],
  );
  assert.ok(first[2].bits?.includes(`reply ${first[2].pop?.id}`));
  first[0].onPress?.();
  first[1].onPress?.();
  assert.deepEqual(visits, ['x', 'c']);
  first[3].onPress?.();
  assert.deepEqual(
    read()
      .slice(2, 4)
      .map(r => r.pop?.id),
    ['shared#T2', 'shared#T1'],
  );
});

test('a program can mark work signed by an agent without speaking for it', async () => {
  for (const say of [zh, en]) {
    const { read } = await rowFixture(workOf({ tickets: [alarm] }), [], say);
    const [row] = read();
    assert.equal(row.reason?.props.text, 'Oven offline');
    assert.equal(reasonOf(alarm, say), 'Oven offline');
    assert.ok(row.bits?.includes(say === zh ? '程式發現的' : 'Reported by a program'));
    assert.ok(!row.bits?.includes(alarm.by));
  }
});

test('both kinds of whole work put the step in the small line', async () => {
  const work = workOf({
    purposes: [
      purposeOf('Bread', [stepOf('working', { id: 'T1', title: 'Mix', by: 'a' })]),
      purposeOf('Cake', [stepOf('stuck', { id: 'T2', title: 'Bake', by: 'b' })]),
    ],
  });
  for (const say of [zh, en]) {
    const { read } = await rowFixture(work, [stop('a')], say);
    const rows = read();
    const whole = say === zh ? '整件' : 'Whole';
    assert.deepEqual(
      rows.map(row => [row.id, row.title]),
      [
        [whole, 'Bread'],
        [whole, 'Cake'],
      ],
    );
    const step = say === zh ? '步驟' : 'Step';
    assert.ok(rows[0].bits?.includes(`${step} T1 Mix`));
    assert.ok(rows[1].bits?.includes(`${step} T2 Bake`));
  }
});

test('a resumed agent keeps its name and a check instead of a chat action', async () => {
  const work = workOf({ tickets: [loneOf('T3', 'working', { by: 'a' })] });
  const { rows, blocks, StuckRows } = await rowFixture(work, [stop('a')]);
  const [row] = rows(StuckRows({ blocks: { ...blocks, agents: [], count: 0 }, went: blocks.agents }));
  assert.deepEqual(row.bits, ['接著做了', '對話「a」']);
  assert.equal(row.beside?.props.name, 'Check');
  assert.equal(row.onPress, undefined);
});

test('a hidden piece does not reappear as a stopped agent of someone else', () => {
  const row = loneOf('T1', 'working', { by: 'b' });
  const work = workOf({ tickets: [row] });
  const { agents } = stopsOf(work, [stop('b')]);
  const place: Place = {
    kind: 'mine',
    whose: { kind: 'own', id: 'b', units: [], over: [], steps: [], signed: true, name: null, waiting: [], others: [] },
  };
  const blocks = blocksOf(place, agents, []);
  assert.deepEqual([blocks.count, blocks.others.length], [0, 0]);
});

test('stuck marks supply their own reason and signer, even without a stage', async t => {
  const { projectWithBoard } = await import('./work-harness.ts');
  const { endpoint } = await import('./fleet-harness.ts');
  const { workRead } = await import('../shared/work.ts');
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Paint' },
    { type: 'ticket.add', id: 'T1', title: 'Door', stage: 'sand', status: 'working' },
    { type: 'ticket.add', id: 'T2', title: 'Gate', status: 'working' },
    { type: 'stuck.set', id: 'S1', ticket: 'T1', text: 'No brush' },
    { type: 'stuck.set', id: 'S2', ticket: 'T2', by: undefined, text: 'No paint' },
  ]);
  const { work } = await endpoint([root])(workRead);
  const steps = work?.boards.purposes[0].steps ?? [];
  assert.deepEqual(
    steps.map(step => reasonOf(step, zh)),
    ['「No brush」', 'No paint'],
  );
  assert.deepEqual(
    steps.map(step => reasonOf(step, en)),
    ['“No brush”', 'No paint'],
  );
});

test('a quiet step stays waiting without reviving an old block beside it', () => {
  const old = { updated: at(-43200), state_since: at(-43200) };
  const quiet = stepOf('silent', old);
  const purposes = [
    purposeOf('old', [stepOf('stuck', old), quiet], { last: old.updated }),
    purposeOf('quiet', [quiet], { last: old.updated }),
  ];
  const pieces = piecesOf(workOf({ purposes }), all, { asks: new Set() });
  assert.deepEqual(
    pieces.map(p => p.state),
    ['old', 'silent'],
  );
});

const labelledAgent = { parent: agent, created: at(2), name: null, task: null, ticket: 'T1' };
const line = [{ at: at(0), by: agent, stage: 'mix', notes: [] }];

test('a failed attempt remains visible without claiming the replacement’s work', () => {
  const tickets = [loneOf('T1', 'working', { line, by: 'new', updated: at(8) })];
  const work = workOf({ tickets, agents: { first: labelledAgent } });
  const { agents, halted } = stopsOf(work, [stop('first', 'error')]);
  assert.equal(agents.length, 1);
  assert.equal(agents[0].unit, undefined);
  assert.equal(halted.size, 0);
});

test('a label for a finished step falls through to the one active signed step', () => {
  const purposes = [
    purposeOf('Bread', [stepOf('done', { id: 'T1', line, updated: at(3) }), stepOf('working', { id: 'T2', by: 'a' })]),
  ];
  const work = workOf({ purposes, agents: { a: labelledAgent } });
  const { agents } = stopsOf(work, [stop('a')]);
  assert.equal(agents[0].step?.id, 'T2');
});

const twoSteps = (other: string, state: 'working' | 'stuck') =>
  workOf({
    purposes: [
      purposeOf('Bake', [
        stepOf('working', { id: 'T1', by: 'a' }),
        stepOf(state, { id: 'T2', by: other, note: 'No heat' }),
      ]),
    ],
  });

test('the progress heading counts one piece when another step is moving', async () => {
  const { compiled } = await import('./compiled.ts');
  const work = twoSteps('b', 'working');
  const asked = stopsOf(work, [stop('a')]);
  const groups = groupedBy(work, piecesOf(work, all, { ...asked, asks: new Set() }));
  const blocks = blocksOf(all, asked.agents, groups.open);
  const { ProgressPart } = (await compiled('progress.tsx', {
    react: { useState: () => [] },
    'react/jsx-runtime': await import('react/jsx-runtime'),
    './parts.tsx': { useScreen: () => ({ work, place: all, say: zh }) },
    './view.ts': { courseOf: () => undefined },
    './pieces.ts': { usePieces: () => ({ ...groups, blocks }) },
    './taking.tsx': { useTaking: () => ({}) },
  })) as typeof import('../client/work/progress.tsx');
  assert.equal(ProgressPart().props.count, 1);
});

test('a whole with no unique step is marked once without marking any step', () => {
  const work = twoSteps('a', 'working');
  const asked = stopsOf(work, [stop('a')]);
  const pieces = piecesOf(work, all, { ...asked, asks: new Set() });
  assert.deepEqual([asked.agents[0].unit?.id, asked.halted.size, pieces[0].state], ['Bake', 0, 'halted']);
});

test('a permission and a separate recorded block on the same work both stand', async () => {
  const { read, blocks } = await rowFixture(twoSteps('b', 'stuck'), [stop('a')]);
  assert.equal(blocks.count, 2);
  assert.deepEqual(
    read().map(row => row.reason?.props.text),
    ['在等你允許它動手', '「No heat」'],
  );
});

test('a signed activity after a stop also shows that a replacement took over', async t => {
  const { projectWithBoard } = await import('./work-harness.ts');
  const { endpoint } = await import('./fleet-harness.ts');
  const { workRead } = await import('../shared/work.ts');
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Paint' },
    { type: 'ticket.add', id: 'T1', title: 'Gate', status: 'working' },
    { type: 'activity.add', id: 'A1', ticket: 'T1', by: agent.replaceAll('1', '2'), text: 'Second coat', ts: at(9) },
  ]);
  const { work } = await endpoint([root])(workRead);
  assert.ok(work);
  assert.equal(stopsOf(work, [stop(agent, 'error')]).agents[0].unit, undefined);
});

test('an escalated stop gives the request and both titles, never a seat', async () => {
  const work = workOf({ people: { a: { seat: 'build', name: 'Oven' } } });
  for (const say of [zh, en]) {
    const parent = { name: 'Bakery', detail: 'Read the oven log', failed: true };
    const { read } = await rowFixture(work, [{ ...stop('a'), name: 'Oven', parent }], say);
    const [row] = read();
    assert.match(row.title ?? '', /Oven/);
    assert.match(row.bits?.join(' ') ?? '', /Bakery/);
    assert.match(row.reason?.props.text ?? '', /Read the oven log/);
    assert.match(row.bits?.join(' ') ?? '', say === zh ? /無法通知/ : /could not notify/i);
  }
});

test('a send that threw may still have reached the parent', async () => {
  for (const say of [zh, en]) {
    const parent = { name: 'Bakery', detail: 'Read the oven log', failed: true, uncertain: true };
    const { read } = await rowFixture(workOf({}), [{ ...stop('a'), name: 'Oven', parent }], say);
    assert.match(read()[0].bits?.join(' ') ?? '', say === zh ? /可能沒收到通知/ : /may not have received the notice/i);
  }
});

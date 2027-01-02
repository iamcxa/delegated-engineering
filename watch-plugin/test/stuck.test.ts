import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { dayTime } from '../client/work/model.ts';
import type { Round } from '../shared/work-talks.ts';
import { sayIn } from '../client/work/words.ts';
import type { Stopped } from '../client/work/stopped.ts';
import { type Place, lineOfPiece, groupedBy, piecesOf } from '../client/work/view.ts';
import { blocksOf, reasonOf, stopsOf, quietOf } from '../client/work/halts.ts';
import { agent, at, loneOf, purposeOf, question, stepOf, workOf, workspace } from './work-harness.ts';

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

test('a phone keeps the step number together across the slash', async () => {
  const { compiled, textReader } = await import('./compiled.ts');
  const { Small } = (await compiled('rows.tsx', {
    'react/jsx-runtime': await import('react/jsx-runtime'),
    './parts.tsx': { useScreen: () => ({ phone: true, wide: false }), Words: 'Words' },
  })) as typeof import('../client/work/rows.tsx');
  const label = zh('stepNumber', { n: 2, all: 4 });
  assert.equal(textReader()(Small({ bits: [label] })).join(''), '步驟\u00a02\u2060／\u20604');
});

test('a wait under a minute has no extra space in Chinese', () => {
  assert.equal(zh('waited', { time: zh('now') }), '等了不到 1 分');
  assert.equal(zh('waited', { time: '2 分' }), '等了 2 分');
  assert.equal(en('waited', { time: en('now') }), `waits ${en('now')}`);
});

test('a quiet piece waits with the last event, on the page and in progress', () => {
  const row = loneOf('T8', 'silent', { state_since: at(-120), news: 'ground flour', stage: 'prepare' });
  const work = workOf({ tickets: [row] });
  const pieces = piecesOf(work, all, { asks: new Set() });
  const groups = groupedBy(work, pieces);
  assert.deepEqual([groups.waits[0]?.state, groups.stuck.length], ['silent', 0]);
  assert.deepEqual(quietOf(row, work.at, zh), ['3 小時沒有動靜', '最後 今天 09:00：ground flour']);
  assert.deepEqual(quietOf(row, work.at, en), ['no news for 3 hours', 'Last at today 09:00: ground flour']);
});

test('the ticket comes first, then the last active piece signed, never a task or a guess', () => {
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
    tickets: [one, other, loneOf('T7', 'silent', { by: 'b', updated: at(52) })],
    agents: { b: { ...maker, ticket: null } },
  });
  const { agents, halted } = stopsOf(work, [stop('b')]);
  assert.equal(agents[0].unit?.id, 'shared#T7');
  assert.equal([...halted.keys()][0]?.id, 'T7');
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

async function readStands(
  work: ReturnType<typeof workOf>,
  asked: ReturnType<typeof stopsOf> & { asks: Set<string> },
  say: typeof zh,
) {
  const { compiled } = await import('./compiled.ts');
  const model = await import('../client/work/model.ts');
  const view = await import('../client/work/view.ts');
  const halts = await import('../client/work/halts.ts');
  const { usePieceStands: readPiece } = (await compiled('stands.tsx', {
    './parts.tsx': { useScreen: () => ({ work, say }) },
    './record-words.ts': await import('../client/work/record-words.ts'),
    './model.ts': model,
    './view.ts': view,
    './halts.ts': halts,
    './waiting-list.tsx': { useAsked: () => asked },
    './answering.tsx': { useAnswering: () => ({}), useNext: () => () => undefined },
    './needing.tsx': { useNeeding: () => ({}) },
    '../../shared/need.ts': { needOf: () => undefined },
  })) as typeof import('../client/work/stands.tsx');
  return readPiece();
}

test('a quiet legacy block stays red and counted while waiting', async () => {
  for (const age of [25, 96]) {
    const updated = at(-60 * age);
    const ticket = loneOf('T8', 'stuck', { updated, state_since: updated });
    const work = workOf({ tickets: [ticket], starts: { shared: updated } });
    const row = { owner: agent, title: 'Paint', place: 'doing' as const, at: updated, order: 1 };
    work.register = {
      cut: false,
      failed: [],
      events: [],
      pieces: [
        { ...row, legacy: false, id: 'P1' },
        { ...row, legacy: true, id: 'shared', quiet: true, link: { board: 'shared', run: updated, ticket: null } },
      ],
    };
    const asked = { ...stopsOf(work, []), asks: new Set<string>() };
    const { open } = groupedBy(work, piecesOf(work, all, asked));
    const piece = open.find(p => p.unit.record?.quiet);
    assert.ok(piece);
    assert.equal(lineOfPiece(work, piece)?.line, 'waiting');
    assert.equal(blocksOf(all, [], open).count, 1);
    const stands = await readStands(work, asked, zh);
    assert.deepEqual(stands(piece).state, { text: '卡住', tone: 'danger' });
  }
});

test('permission, error, silence and both reports have matching card and page sentences', async () => {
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
    const stands = await readStands(work, asked, say);
    const pieces = piecesOf(work, all, asked);
    const rows = pieces.filter(piece => piece.unit.kind === 'lone').map(piece => JSON.stringify(stands(piece)));
    const expected =
      say === zh
        ? ['在等你允許它動手', '出錯停了', '「Late flour」', '代理說卡住，沒有寫原因', '3 小時沒有動靜']
        : [
            'Waiting for your permission to proceed',
            'Stopped with an error',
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

async function rowFixture(work: ReturnType<typeof workOf>, stopped: Stopped[], say = zh, conversation?: string) {
  const { compiled } = await import('./compiled.ts');
  const asked = stopsOf(work, stopped);
  const groups = groupedBy(work, piecesOf(work, all, { ...asked, asks: new Set() }));
  const blocks = blocksOf(all, asked.agents, groups.open);
  let open = false;
  const visits: string[] = [];
  const nothing = () => null;
  const sent: string[] = [];
  const undone: string[] = [];
  const pages: unknown[] = [];
  const rounds: Round[] = [];
  const ask = {
    failed: false,
    preparing: false,
    get last() {
      return rounds.at(-1);
    },
    send: (said: string) => sent.push(said),
  };
  const tied = { rows: rounds, undo: (key: string) => undone.push(key), left: () => 4000 };
  const modules = {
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
    './parts.tsx': {
      Words: 'Words',
      useScreen: () => ({
        colors: {},
        work,
        say,
        stopped,
        conversation,
        line: [],
        place: all,
        open: (pop: unknown) => pages.push(pop),
      }),
    },
    './work-box.tsx': { useWorkAsk: () => ask },
    './words.ts': { sayIn },
    './counting.tsx': { Counting: 'Counting', NumberedLine: 'Numbered' },
    '../../shared/work-talks.ts': await import('../shared/work-talks.ts'),
    '../../shared/away.ts': { pieceThing: nothing },
    './needing.tsx': { useNeedIn: () => nothing, useNeeding: () => ({ held: [] }) },
    './taking.tsx': { useTaking: () => ({ of: nothing }) },
    './waiting-list.tsx': { useRound: () => ({}) },
    './pieces.ts': { usePieces: () => ({ ...groups, blocks }) },
    './reveal.ts': await import('../client/work/reveal.ts'),
    './who.tsx': { useConversation: (id: string) => ({ press: () => visits.push(id), reveal: () => visits.push(id) }) },
    './following.tsx': { useFollowing: () => ({ tied }), useNews: (_board: string, id: string) => `reply ${id}` },
    './stands.tsx': {
      useCalled: () => (id: string) => id,
      usePieceStands: () => () => ({ state: 'silent', more: ['last'] }),
      asBits: () => [],
      signOf: nothing,
    },
    './acts.tsx': { IconButton: 'Button', IconSign: 'Sign' },
    './rows.tsx': { Row: 'Row', Small: 'Small' },
    './progress.tsx': {
      lineNames: { doing: 'barMoving' },
      pieceAsPop: ({ unit }: { unit: { id: string } }) => ({ id: unit.id }),
    },
  };
  const entry = {
    ...modules,
    './course.tsx': { useWay: () => ({ rows: [] }) },
    './piece-controls.tsx': { usePendingPiece: () => () => undefined },
    './piece-ask.tsx': await compiled('piece-ask.tsx', modules),
  };
  const { StuckPiece, StoppedRow, useReveal } = (await compiled(
    'stuck.tsx',
    entry,
  )) as typeof import('../client/work/stuck.tsx');
  const { PieceRow, PieceLine, useFeedback } = (await compiled('progress.tsx', {
    ...entry,
    './stuck.tsx': { StuckPiece },
  })) as typeof import('../client/work/progress.tsx');
  Object.assign(entry['./progress.tsx'], { PieceLine, useFeedback });
  type Row = {
    title?: string;
    bits?: unknown[];
    reason?: { props: { text: string } };
    act?: { type: string; props: { onPress: () => void; short: string; act: string; off?: boolean } };
    beside?: { props: { name: string } };
    id?: string;
    pop?: { id: string };
    onPress?: () => void;
    text?: string;
    children?: { props: { step?: { title: string } } };
    line?: (soon: { text: string }) => unknown;
    counts?: { left: number };
    back?: { press: () => void };
  };
  const rows = (value: unknown): Row[] => {
    if (Array.isArray(value)) return value.flatMap(rows);
    const { type, props } = (value ?? {}) as { type?: string | ((props: Row) => unknown); props: Row };
    if (type === 'Words' && typeof props.children === 'string') return [{ text: props.children }];
    if (type === 'Button') return [{ act: value as Row['act'] }];
    if (typeof type === 'function') return rows(type(props));
    if (type && ['Row', 'Counting', 'More'].includes(type)) return [props];
    return props ? rows(props.children) : [];
  };
  const cardRows = () =>
    rows([
      ...blocks.agents.map(row => StoppedRow({ row })),
      ...blocks.pieces.map(piece => StuckPiece({ piece })),
      ...groups.open
        .filter(p => !blocks.pieces.includes(p) && rounds.some(r => r.state === 'held' && r.preset === 'stuck'))
        .map(piece => PieceRow({ piece })),
    ]);
  const progress = () => rows(PieceRow({ piece: groups.open[0] }))[0];
  const page = async (write?: true | string) => {
    const focus: unknown[][] = [];
    const { WorkView } = (await compiled('work-view.tsx', {
      './live.ts': { useLive: () => () => false },
      ...entry,
      './work-box.tsx': {
        useWorkBox: (...args: unknown[]) => {
          focus.push(args);
          return {};
        },
      },
      '../../shared/away.ts': await import('../shared/away.ts'),
      './view.ts': await import('../client/work/view.ts'),
      './answering.tsx': { useAnswering: () => ({ openAgent: (id: string) => visits.push(id) }) },
      './waiting-list.tsx': {
        useAsked: () => ({ ...asked, asks: new Set(), rowsOf: () => [] }),
        useWaitingItems: () => ({ targets: new Map() }),
      },
      './stack.tsx': { useKept: () => [false, nothing] },
      './frame.tsx': { besideOf: nothing },
      './stuck.tsx': { useStoppedName: () => nothing, useReveal },
      './away.tsx': { useAwayFoot: nothing, useAwayTool: () => ({}) },
      './step.tsx': { reportOf: nothing },
      './page-parts.tsx': {},
    })) as typeof import('../client/work/work-view.tsx');
    const view = WorkView({ whole: groups.open[0].unit, write });
    const shown = rows(view);
    return { focus, shown, buttons: shown.flatMap(b => (b.act ? [b.act.props.short] : [])) };
  };
  return { cardRows, visits, blocks, rows, StoppedRow, progress, pages, ask, sent, rounds, undone, page };
}

test('a quiet permission stays at a silent piece without becoming a block', async () => {
  const work = workOf({ tickets: [loneOf('T1', 'silent', { by: agent })] });
  const parent = { name: 'Baker', waiting: 'pending', failed: false } as const;
  const { progress, blocks } = await rowFixture(work, [{ ...stop(agent), parent }]);
  assert.equal(blocks.count, 0);
  assert.ok(progress().bits?.includes('等 Baker 允許 · 55 分鐘'));
});

test('all rows are reachable, conversations open for stops and reports open the piece', async () => {
  const tickets = [
    loneOf('T1', 'stuck', { by: 'a' }),
    loneOf('T2', 'stuck', { by: 'b', note: 'no oats' }),
    loneOf('T3', 'working', { by: 'c' }),
  ];
  const work = workOf({ tickets });
  const stopped = [stop('c', 'error'), stop('x')];
  const { cardRows, visits } = await rowFixture(work, stopped);
  const first = cardRows();
  assert.deepEqual(
    first.map(r => r.id || r.text || r.title),
    [zh('permissionWhy'), 'T3', 'T2', 'T1'],
  );
  assert.ok(first[2].bits?.includes(`reply ${first[2].pop?.id}`));
  first[0].onPress?.();
  assert.equal(first[1].pop?.id, 'shared#T3');
  assert.equal(first[1].onPress, undefined);
  first[1].act?.props.onPress();
  assert.deepEqual(visits, ['x', 'c']);

  assert.deepEqual(
    cardRows()
      .slice(2, 4)
      .map(r => r.pop?.id),
    ['shared#T2', 'shared#T1'],
  );
});

test('a program can mark work signed by an agent without speaking for it', async () => {
  for (const say of [zh, en]) {
    const { cardRows } = await rowFixture(workOf({ tickets: [alarm] }), [], say);
    const [row] = cardRows();
    assert.ok(row.reason?.props.text.endsWith('Oven offline'));
    assert.equal(reasonOf(alarm, say), 'Oven offline');
    assert.ok(row.bits?.includes(say === zh ? '程式發現的' : 'Reported by a program'));
    assert.ok(!row.bits?.includes(alarm.by));
  }
});

test('a permission names the piece below the request and a block names its step', async () => {
  const work = workOf({
    purposes: [
      purposeOf('Bread', [stepOf('working', { id: 'T1', title: 'Mix', by: 'a' })]),
      purposeOf('Cake', [stepOf('stuck', { id: 'T2', title: 'Bake', by: 'b' })]),
    ],
  });
  for (const say of [zh, en]) {
    const { cardRows } = await rowFixture(work, [stop('a')], say);
    const rows = cardRows();

    assert.deepEqual(
      rows.map(row => [row.id, row.title]),
      [
        [undefined, say('permissionWhy')],
        [undefined, 'Cake'],
      ],
    );
    assert.ok(rows[0].bits?.includes('Bread'));
    assert.equal(rows[1].children?.props.step?.title, 'Bake');
  }
});

test('a resumed agent keeps its name and a check instead of a chat action', async () => {
  const work = workOf({ tickets: [loneOf('T3', 'working', { by: 'a' })] });
  const { rows, blocks, StoppedRow } = await rowFixture(work, [stop('a')]);
  const [row] = rows(StoppedRow({ row: blocks.agents[0], on: true }));
  assert.deepEqual(row.bits, ['接著做了', 'a']);
  assert.equal(row.beside?.props.name, 'Check');
  assert.equal(row.onPress, undefined);
});

test('a hidden piece does not reappear as a stopped agent of someone else', () => {
  const row = loneOf('T1', 'working', { by: 'b' });
  const work = workOf({ tickets: [row] });
  const { agents } = stopsOf(work, [stop('b')]);
  const place: Place = {
    kind: 'mine',
    whose: { kind: 'own', id: 'b', units: [], over: [], steps: [], signed: true, name: null },
  };
  const blocks = blocksOf(place, agents, []);
  assert.deepEqual([blocks.count, blocks.others.length], [0, 0]);
});

async function paint(t: TestContext, events: object[]) {
  const { projectWithBoard } = await import('./work-harness.ts');
  const { endpoint } = await import('./fleet-harness.ts');
  const { workRead } = await import('../shared/work.ts');
  const { root } = await projectWithBoard(t, [{ type: 'run.start', title: 'Paint' }, ...events]);
  return (await endpoint([root])(workRead)).work;
}

test('stuck marks supply their own reason and signer, even without a stage', async t => {
  const work = await paint(t, [
    { type: 'ticket.add', id: 'T1', title: 'Door', stage: 'sand', status: 'working' },
    { type: 'ticket.add', id: 'T2', title: 'Gate', status: 'working' },
    { type: 'stuck.set', id: 'S1', ticket: 'T1', reason: 'No brush' },
    { type: 'stuck.set', id: 'S2', ticket: 'T2', by: undefined, text: 'No paint' },
  ]);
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
    './register.ts': await import('../client/work/register.ts'),
    './waiting-section.tsx': { useGroupStyle: () => ({}) },
    './live.ts': { useLive: () => () => false },
    react: { useRef: () => ({ current: 0 }), useState: () => [] },
    'react/jsx-runtime': await import('react/jsx-runtime'),
    './parts.tsx': { useScreen: () => ({ work, place: all, say: zh }) },
    './view.ts': await import('../client/work/view.ts'),
    './model.ts': await import('../client/work/model.ts'),
    './pieces.ts': { usePieces: () => ({ ...groups, blocks }) },
    './taking.tsx': { useTaking: () => ({}) },
  })) as typeof import('../client/work/progress.tsx');
  assert.equal(ProgressPart().props.children.at(-1).length, 1);
});

test('a whole with no unique step is marked once without marking any step', () => {
  const work = twoSteps('a', 'working');
  const asked = stopsOf(work, [stop('a')]);
  const pieces = piecesOf(work, all, { ...asked, asks: new Set() });
  assert.deepEqual([asked.agents[0].unit?.id, asked.halted.size, pieces[0].state], ['Bake', 0, 'halted']);
});

test('a permission and a separate recorded block on the same work both stand', async () => {
  const { cardRows, blocks } = await rowFixture(twoSteps('b', 'stuck'), [stop('a')]);
  assert.equal(blocks.count, 2);
  assert.deepEqual(
    cardRows().map(row => row.reason?.props.text.split('：').at(-1) ?? row.title),
    ['在等你允許它動手', '「No heat」'],
  );
});

test('a signed activity after a stop also shows that a replacement took over', async t => {
  const work = await paint(t, [
    { type: 'ticket.add', id: 'T1', title: 'Gate', status: 'working' },
    { type: 'activity.add', id: 'A1', ticket: 'T1', by: agent.replaceAll('1', '2'), text: 'Second coat', ts: at(9) },
  ]);
  assert.ok(work);
  assert.equal(stopsOf(work, [stop(agent, 'error')]).agents[0].unit, undefined);
});

test('an escalated stop gives the request and both titles, never a seat', async () => {
  const work = workOf({ people: { a: { seat: 'build', name: 'Oven' } } });
  for (const say of [zh, en]) {
    const parent = { name: 'Bakery', detail: 'Read the oven log', failed: true };
    const { cardRows } = await rowFixture(work, [{ ...stop('a'), name: 'Oven', parent }], say);
    const [row] = cardRows();
    assert.ok(row.bits?.includes('Oven'));
    assert.match(row.bits?.join(' ') ?? '', /Bakery/);
    assert.match(row.title ?? '', /Read the oven log/);
    assert.match(row.bits?.join(' ') ?? '', say === zh ? /無法通知/ : /could not notify/i);
  }
});

test('a stop supplies a parent missing from the board and can still use its title from the board', async () => {
  const { whoseOf } = await import('../client/work/whose.ts');
  const { placeOf, belongsTo } = await import('../client/work/view.ts');
  const work = workOf({
    tickets: [loneOf('T2', 'stuck', { by: agent })],
    people: { [agent]: { name: 'Bakery', seat: null } },
  });
  const worker = { ...stop('a'), parent: { id: agent, name: null, detail: 'Read the oven log', failed: true } };
  const place = placeOf(whoseOf(work, agent, undefined, [worker]), false);
  assert.equal(belongsTo(place)(question({ by: 'a' })), true);
  const { cardRows } = await rowFixture(work, [worker]);
  assert.ok(cardRows()[0].bits?.includes('無法通知派工的代理「Bakery」'));
});

test('a send that threw may still have reached the parent', async () => {
  for (const say of [zh, en]) {
    const parent = { name: 'Bakery', detail: 'Read the oven log', failed: true, uncertain: true };
    const { cardRows } = await rowFixture(workOf({}), [{ ...stop('a'), name: 'Oven', parent }], say);
    assert.match(
      cardRows()[0].bits?.join(' ') ?? '',
      say === zh ? /可能沒收到通知/ : /may not have received the notice/i,
    );
  }
});

test('only the chat button on a mapped permission or error opens the conversation', async () => {
  const work = workOf({ tickets: [loneOf('T2', 'working', { by: 'a' })] });
  for (const why of ['permission', 'error'] as const) {
    const { cardRows, visits } = await rowFixture(work, [stop('a', why)]);
    const [row] = cardRows();
    assert.deepEqual([row.pop?.id, row.onPress, row.act?.props.act], ['shared#T2', undefined, 'inspect']);
    assert.equal(row.act?.props.short, why === 'permission' ? '看指令' : '看原因');
    row.act?.props.onPress();
    assert.deepEqual(visits, ['a']);
  }
});

test('the permission button shows the command and the piece keeps Allow', async () => {
  const { page, cardRows } = await rowFixture(
    workOf({ tickets: [loneOf('T1', 'working', { by: 'a' })] }),
    [stop('a')],
    zh,
    'a',
  );
  assert.ok((await page()).buttons.includes('去按允許'));
  assert.equal(cardRows()[0].act?.props.short, '看指令');
});

test('a worker asks in plain words with the command in the small line only as a fallback', async () => {
  for (const say of [zh, en]) {
    const parent = { name: 'Bakery', failed: false, detail: '' };
    const row = async (extra: object) =>
      (
        await rowFixture(workOf({}), [{ ...stop('a'), name: 'Oven', parent: { ...parent, ...extra } }], say)
      ).cardRows()[0];
    assert.equal((await row({ detail: 'Read the oven log' })).title, 'Read the oven log');
    const command = await row({ command: 'ls cakes' });
    assert.equal(command.title, say === zh ? '想執行一個指令' : 'Wants to run a command');
    assert.ok(command.bits?.includes('ls cakes'));
    assert.equal((await row({})).title, say('permissionWhy'));
  }
});

test('ask it focuses the box on the piece, while a program has nobody to ask', async () => {
  for (const say of [zh, en]) {
    const work = workOf({ tickets: [loneOf('T3', 'stuck', { note: 'Out of flour' })] });
    const { cardRows, pages, sent } = await rowFixture(work, [], say);
    const [row] = cardRows();
    assert.equal(row.act?.props.short, say === zh ? '問它' : 'Ask it');
    row.act?.props.onPress();
    assert.deepEqual(pages, [{ kind: 'work', id: 'shared#T3', write: true }]);
    assert.deepEqual(sent, []);
    const program = await rowFixture(workOf({ tickets: [alarm] }), [], say);
    assert.equal(program.cardRows()[0].act?.props.act, 'open');
  }
});

test('progress flags an unsettled failed send on ordinary work too', async () => {
  const { progress, ask } = await rowFixture(workOf({ tickets: [loneOf('T8', 'working')] }), []);
  ask.failed = true;
  assert.match(JSON.stringify(progress().bits), /沒送到，你寫的還在/);
  ask.failed = false;
  assert.doesNotMatch(JSON.stringify(progress().bits), /沒送到/);
});

for (const [state, say, button, said] of [
  ['silent', zh, '問進度', '工作 T8 現在做到哪裡？還在做嗎？'],
  ['silent', en, 'Ask for progress', 'How far along is work T8? Are you still working on it?'],
  ['stuck', zh, '請它說明', '工作 T8 卡在哪裡？要誰做什麼，才能繼續？'],
  ['stuck', en, 'Ask why', 'Where is work T8 stuck? Who needs to do what so it can continue?'],
] as const) {
  test(`the ${state} button ${button} sends once through the box, counts down, retries a failure and follows its own reply`, async () => {
    const quiet = state === 'silent';

    const work = workOf({ tickets: [loneOf('T8', state, { state_since: at(0) })], starts: { shared: at(0) } });
    const fixture = await rowFixture(work, [], say);
    const { ask, rounds, sent, undone } = fixture;
    const row = () => (quiet ? fixture.progress() : fixture.cardRows()[0]);
    assert.equal(row().act?.props.short, button);
    row().act?.props.onPress();
    assert.deepEqual(sent, [said]);
    const round: Round = {
      said,
      state: 'held',
      where: { board: 'shared', run: at(0), piece: 'shared#T8', step: null },
      agent,
      at: at(20),
      preset: state,
      press: 'ticket',
      due: 5000,
      number: 1,
      talk: 'thread',
    };
    rounds.push(round);
    if (!quiet) work.boards.tickets[0].mark = { by: agent, text: 'No flour' };
    assert.equal(row().counts?.left, 4000);
    const held = (await fixture.page()).shown.filter(r => r.counts);
    assert.equal(held.length, 1);
    const sending = say === zh ? `送出「${said}」` : `Sending “${said}”`;
    for (const count of [row(), held[0]]) {
      const soon = { text: say('inSeconds', { count: 5 }) };
      const line = JSON.stringify(count.line?.(soon));
      assert.ok(!line.includes(say('noWords')));
      assert.ok(line.includes(sending) && line.includes(soon.text));
    }
    if (!quiet) work.boards.tickets[0].mark = null;
    held[0].back?.press();
    row().back?.press();
    assert.deepEqual(undone, ['ticket', 'ticket']);
    rounds.pop();
    assert.equal(row().act?.props.short, button);
    rounds.push(round);
    round.state = 'failed';
    ask.failed = true;
    const failed = await fixture.page();
    const failure = say('talkFailed');
    assert.ok(JSON.stringify(row().bits).includes(failure));
    assert.ok(failed.shown.some(r => r.text === failure));
    failed.shown.find(r => r.act)?.act?.props.onPress();
    assert.deepEqual(sent, [said, said]);
    assert.equal(row().act?.props.short, button);
    ask.failed = false;
    round.state = 'sent';
    assert.equal(row().act?.props.onPress, undefined);
    assert.match(JSON.stringify(row().act), say === zh ? /問它了，還沒回/ : /Asked, no reply yet/);
    rounds.push({ ...round, preset: undefined, said: 'When?', reply: { at: at(30), answer: 'Soon' } });
    assert.equal(row().act?.props.onPress, undefined);
    assert.doesNotMatch(JSON.stringify(row().act), say === zh ? /它回答了/ : /It replied/);
    round.reply = { at: at(40), answer: 'Almost' };
    const bits = JSON.stringify(row().act);
    assert.match(bits, say === zh ? /它回答了/ : /It replied/);
    assert.ok(bits.includes(dayTime(at(40), work.at, say)));
    assert.equal(row().act?.props.onPress, undefined);
    assert.equal(work.boards.tickets[0].state, state);
    work.boards.tickets[0].state_since = at(45);
    assert.equal(row().act?.props.short, button);
  });
}

test('the focused box on the whole work addresses the blocked step when two agents signed it', async () => {
  const purpose = purposeOf('Bake', [
    stepOf('stuck', { id: 'T8', note: 'Flour ran out' }),
    stepOf('stuck', { id: 'T9', by: 'b', note: 'Sugar ran out' }),
  ]);
  const { page, cardRows, pages } = await rowFixture(workOf({ purposes: [purpose] }), []);
  cardRows()[0].act?.props.onPress();
  assert.deepEqual(pages, [{ kind: 'work', id: 'Bake', write: 'T8' }]);
  const { focus } = await page('T8');
  assert.deepEqual(focus, [[purpose, purpose.steps[0], undefined, true]]);
  assert.deepEqual((await page()).focus, [[purpose, undefined, undefined, undefined]]);
});

test('the page shows the preset until pressed and only the timeline gets the reply', async () => {
  const work = workOf({ tickets: [loneOf('T8', 'silent')], starts: { shared: at(0) } });
  const { page, rounds } = await rowFixture(work, []);
  assert.deepEqual((await page()).buttons, ['問進度']);
  rounds.push({
    where: { board: 'shared', piece: 'shared#T8', run: at(0), step: null },
    said: '工作 T8 現在做到哪裡？還在做嗎？',
    state: 'held',
    preset: 'silent',
    press: 'held',
    at: at(55),
    number: 1,
    talk: 't',
    agent,
    due: 5000,
  });
  assert.deepEqual((await page()).buttons, []);
  rounds[0].state = 'sent';
  assert.deepEqual((await page()).buttons, []);
});

test('the real box lets the row retry its question without displacing a different draft', async () => {
  const { compiled } = await import('./compiled.ts');
  const ticket = loneOf('T8', 'stuck');
  const work = workOf({
    tickets: [ticket],
    people: { [agent]: { name: 'Oven', seat: null } },
    starts: { shared: at(0) },
  });
  const [piece] = piecesOf(work, all, { asks: new Set() });
  const said = '工作 T8 卡在哪裡？要誰做什麼，才能繼續？';
  const sent: string[] = [];
  const draft = { value: said };
  const tied = {
    ready: true,
    rows: [] as Round[],
    lostOf: () => !tied.rows.length,
    goingOf: () => false,
    boxOf: () => draft,
    send: (_aim: unknown, _preview: unknown, text: string) => sent.push(text),
  };
  const modules = {
    'react/jsx-runtime': await import('react/jsx-runtime'),
    react: { useState: () => [] },
    './parts.tsx': { useScreen: () => ({ work, say: zh }) },
    './words.ts': { sayIn },
    './answering.tsx': { useAnswering: () => ({}) },
    './following.tsx': { useFollowing: () => ({ tied }) },
    './acts.tsx': { IconButton: 'Button' },
    './halts.ts': await import('../client/work/halts.ts'),
    '../../shared/work-talks.ts': await import('../shared/work-talks.ts'),
    '../../shared/need.ts': await import('../shared/need.ts'),
    '../../shared/work.ts': await import('../shared/work.ts'),
  };
  const { usePieceAsk } = (await compiled('piece-ask.tsx', {
    ...modules,
    './work-box.tsx': await compiled('work-box.tsx', modules),
  })) as typeof import('../client/work/piece-ask.tsx');
  const retry = usePieceAsk(piece);
  assert.ok(retry.act);
  retry.act.props.onPress();
  assert.deepEqual(sent, [said]);
  draft.value = 'Keep these words';
  tied.rows.push({
    where: { board: 'shared', run: at(0), piece: 'shared#T8', step: null },
    agent,
    at: at(55),
    said,
    state: 'failed',
    preset: 'stuck',
    press: 'failed',
    due: 0,
    number: 1,
    talk: 't',
  });
  const again = usePieceAsk(piece);
  assert.deepEqual(again.status, { text: zh('talkFailed'), tone: 'danger' });
  assert.ok(again.act);
  again.act.props.onPress();
  assert.deepEqual(sent, [said, said]);
  assert.equal(draft.value, 'Keep these words');
});

test('an untitled worker uses its registered name on both the card and the page, never its raw seat', async () => {
  const { calledOf } = await import('../client/work/model.ts');
  const work = workOf({ people: { a: { name: null, seat: 'bake' } } }, { names: { bake: 'Bakery' } });
  const { cardRows } = await rowFixture(work, [{ ...stop('a'), name: null }]);
  assert.deepEqual([cardRows()[0].bits?.[0], calledOf(work, 'a', zh)], ['Bakery', 'Bakery']);
  delete work.names.bake;
  assert.equal(cardRows()[0].bits?.[0], zh('unnamed'));
});

for (const [state, say, said] of [
  ['stuck', zh, '整件工作卡在哪裡？要誰做什麼，才能繼續？'],
  ['silent', zh, '整件工作現在做到哪裡？還在做嗎？'],
  ['stuck', en, 'Where is the whole piece of work stuck? Who needs to do what so it can continue?'],
  ['silent', en, 'How far along is the whole piece of work? Are you still working on it?'],
] as const) {
  test(`the row and page ask about the whole piece: ${said}`, async () => {
    const purpose = purposeOf('Bake', [stepOf(state, { id: 'T8' })]);
    const f = await rowFixture(workOf({ purposes: [purpose] }), [], say);
    const row = state === 'stuck' ? f.cardRows()[0] : f.progress();
    row.act?.props.onPress();
    (await f.page()).shown.find(b => b.act)?.act?.props.onPress();
    assert.deepEqual(f.sent, [said, said]);
  });
}

test('both preset buttons stay visible but disabled while preparing on the row and page', async () => {
  for (const state of ['silent', 'stuck'] as const) {
    const f = await rowFixture(workOf({ tickets: [loneOf('T8', state)] }), []);
    f.ask.preparing = true;
    Object.assign(f.ask, { send: undefined });
    const row = state === 'stuck' ? f.cardRows()[0] : f.progress();
    for (const button of [row.act, (await f.page()).shown.find(b => b.act)?.act]) {
      assert.equal(button?.props.off, true);
      button?.props.onPress();
    }
    assert.deepEqual(f.sent, []);
  }
});

for (const state of ['silent', 'stuck'] as const) {
  test(`a held ${state} preset stays in its row and under Now when a step resumes`, async () => {
    const purpose = purposeOf('Bake', [stepOf('working', { id: 'T9', state_since: at(4) })]);
    const f = await rowFixture(workOf({ purposes: [purpose], starts: { Bake: at(0) } }), []);
    f.rounds.push({
      agent,
      where: { board: 'Bake', piece: 'Bake', run: at(0), step: 'T9' },
      preset: state,
      state: 'held',
      said: 'Ready?',
      at: at(3),
      press: 'one',
      due: 5000,
      talk: 'bread',
      number: 1,
    });
    const row = state === 'silent' ? f.progress() : f.cardRows()[0];
    assert.ok(row?.counts);
    row.back?.press();
    const held = (await f.page()).shown.filter(r => r.counts);
    assert.equal(held.length, 1);
    held[0].back?.press();
    assert.deepEqual(f.undone, ['one', 'one']);
    f.rounds.length = 0;
    assert.ok(!(await f.page()).shown.some(r => r.counts || r.act));
  });
}
for (const say of [zh, en]) {
  test(`a typed question still held explains a refused preset in ${say === zh ? 'Chinese' : 'English'} until it goes`, async () => {
    const f = await rowFixture(
      workOf({ tickets: [loneOf('T8', 'stuck', { state_since: at(1) })], starts: { shared: at(0) } }),
      [],
      say,
    );
    const held: Round = {
      agent,
      where: { board: 'shared', piece: 'shared#T8', run: at(0), step: null },
      state: 'held',
      said: 'Ready?',
      at: at(3),
      press: 'one',
      due: 5000,
      talk: 'bread',
      number: 1,
    };
    f.rounds.push(held);
    const line =
      say === zh
        ? '你寫的問題還能收回，等它送出後再問'
        : 'Your typed question can still be taken back. Ask again after it goes out.';
    assert.ok(JSON.stringify(f.cardRows()[0].act).includes(line));
    assert.ok((await f.page()).shown.some(r => r.text === line));
    held.state = 'sent';
    assert.ok(!JSON.stringify(f.cardRows()[0].act).includes(line));
    assert.ok(!(await f.page()).shown.some(r => r.text === line));
  });
}

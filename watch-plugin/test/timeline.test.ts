import * as words from '../client/work/words.ts';
import { onlineManager, QueryClient, QueryObserver, type QueryObserverOptions } from '@tanstack/react-query';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import type { Entry, Of } from '../client/work/entries.tsx';
import * as workTalks from '../shared/work-talks.ts';
import * as model from '../client/work/model.ts';
import * as notices from '../client/work/notices.ts';
import type { asBits as AsBits, Stands } from '../client/work/stands.tsx';
import * as view from '../client/work/view.ts';
import { textOf } from '../shared/asked.ts';
import * as shapes from '../shared/need.ts';
import { workRead, type Question, type Step } from '../shared/work.ts';
import { whoseOf } from '../client/work/whose.ts';
import { endpoint, fleetTools } from './fleet-harness.ts';
import { compiled, paneHooks, textReader } from './compiled.ts';
import { agent, at, loneOf, projectWithBoard, purposeOf, question, stepOf, workOf } from './work-harness.ts';

const { sayIn } = words;
const nothing = () => undefined;
const say = (word: string, args: Record<string, unknown> = {}) => [word, ...Object.values(args)].join(' ');
const unnamed = '6'.repeat(8);
const people = { [agent]: { name: null, seat: 'painter' }, [unnamed]: { name: null, seat: null } };
const line = [
  { at: at(-180), by: agent, stage: 'sand', notes: [] },
  { at: at(-30), by: null, stage: 'paint', notes: [{ at: at(48), text: 'first side done' }] },
];

// How a step says that it stands. `answer`: how far his answer to the one question there is came.
async function standsOf(
  step: Step,
  answer?: 'told' | 'taking' | 'later',
  told = new Set<string>(),
  ahead: Step[] = [],
) {
  const work = workOf(
    { purposes: [purposeOf('shed', [step, ...ahead])], questions: [question()], people },
    { names: { [agent]: 'painter' } },
  );
  const { asBits, useStepStands: standsIn } = (await compiled('stands.tsx', {
    './halts.ts': await import('../client/work/halts.ts'),
    ...{ 'react/jsx-runtime': jsx, './model.ts': model, './view.ts': view },
    './parts.tsx': { useScreen: () => ({ say, work, chinese: false }) },
    '../../shared/need.ts': shapes,
    './needing.tsx': { useNeeding: () => ({ of: nothing, told }) },
    './answering.tsx': {
      useAnswering: () => ({ resting: { now: Date.parse(at(60)) } }),
      useNext: () => () => answer === 'told' && 'painter',
    },
    './waiting-list.tsx': {
      useAsked: () => ({
        asks: new Set(answer ? [] : [question().key]),
        restIn: () => (answer === 'later' ? { question: question(), rest: { until: Date.parse(at(120)) } } : undefined),
        isDropped: () => false,
        isTold: () => answer === 'told',
        notedIn: () => (answer === 'taking' ? answer : undefined),
      }),
    },
  })) as { asBits: typeof AsBits; useStepStands: () => (board: string, step: Step) => Stands };
  const bits = asBits(standsIn()('shed', step));
  return bits.flatMap(bit => (bit ? [typeof bit === 'string' ? bit : bit.text] : []));
}

test('a step says its state, who has it, since when and what it waits for, always in this order', async () => {
  const more = { line, started: at(-180), state_since: at(-60), stage: 'paint' };
  const asks = { ...more, questions: [question().key] };
  const ladder = { ...more, waits_for: 'the ladder', waits_for_id: 'T09', waits_for_stuck: true };
  const cases: [Step, string[], ('told' | 'taking' | 'later')?][] = [
    [stepOf('working', more), ['working', 'painter', 'paint']],
    [stepOf('stuck', more), ['stuck', 'hours 2', 'first side done', 'program']],
    [stepOf('waiting', asks), ['waitsForAnswer Q1', 'painter', 'hours 2']],
    [stepOf('waiting', asks), ['youAnswered', 'painter', 'goesOn'], 'told'],
    [stepOf('waiting', asks), ['taking', 'painter'], 'taking'],
    [stepOf('waiting', asks), ['waitUntil today 13:00', 'painter', 'thenAsk Q1'], 'later'],
    [stepOf('paused', ladder), ['stopped', 'painter', 'hours 2', 'waitsFor the ladder', 'thatIsStuck']],
    [stepOf('queued', { ...ladder, by: null }), ['todo', 'waitsFor the ladder', 'thatIsStuck']],
    [stepOf('todo', { by: 'nobody here' }), ['todo', 'moverGone']],
    [stepOf('todo', { by: unnamed }), ['todo', 'unnamed']],
  ];
  for (const [step, told, answer] of cases) assert.deepEqual(await standsOf(step, answer), told, told[0]);
  const needs = stepOf('working', { ...more, id: 'T04', needs: { what: 'pick a red', since: at(0) } });
  assert.deepEqual(await standsOf(needs), ['needsYou', 'painter', 'hours 1']);
  const told = new Set([`shed#T04 ${at(0)}`]);
  assert.deepEqual(await standsOf(needs, undefined, told), ['toldToAsk', 'painter', 'now']);
  // Quiet for long, but it is he who is waited for.
  const after = stepOf('queued', { ...ladder, waits_for_id: 'T04' });
  assert.deepEqual(await standsOf(after, undefined, told, [needs]), ['todo', 'painter', 'waitsFor step 2']);
});

test('a move lasted until the next one, and what never began lasted no time', () => {
  const unit = (step: Step) => model.everyUnit(workOf({ purposes: [purposeOf('shed', [step])] }))[0];
  const until = (step: Step) => view.movesOfStep(unit(step), step).map(({ first, until }) => [first, until]);
  const begun = [
    [true, at(-30)],
    [false, undefined],
  ];
  const never = [
    [true, undefined],
    [false, undefined],
  ];
  assert.deepEqual(until(stepOf('working', { line, started: at(-180) })), begun);
  assert.deepEqual(until(stepOf('queued', { line })), never);
  assert.deepEqual(until(stepOf('skipped', { line, ended: at(-30) })), never);
  assert.deepEqual(until(stepOf('skipped', { line, started: at(-180), ended: at(-30) })), begun);
});

// The timeline of a page: how many of each kind, and what stands there from the newest on.
async function timelineOf(
  work: ReturnType<typeof workOf>,
  of: Of,
  more: { popped?: boolean; sent?: Question[]; talks?: object; find?: string; did?: object } = {},
) {
  const { popped = false, sent = [], talks, find = '', did } = more;
  const named =
    (kind: string) => (props: { row?: { id: string }; question?: Question; talk?: { said: string }; step?: string }) =>
      [kind, props.row?.id ?? props.question?.id ?? props.talk?.said, props.step].filter(Boolean).join(' ');
  const screen = { say, work, popped, place: of.place, chinese: false };
  const { useEntries: entriesOf } = (await compiled('entries.tsx', {
    ...{ 'react/jsx-runtime': jsx, 'react-native': { View: 'View' }, './model.ts': model, './view.ts': view },
    './parts.tsx': { Words: 'Words', useScreen: () => screen },
    './rows.tsx': {
      Row: ({ title, under = [] }: { title: string; under?: string[] }) => ['move', title, ...under].join(' '),
      Dot: nothing,
      Small: nothing,
    },
    './asked.tsx': {
      askedIn: () => ({}),
      useAskedOf: (_: object, wanted: boolean) => {
        const rows = work.boards.questions.filter(row => row.answer);
        return wanted ? { rows, all: rows.length ? 40 : 0, found: 3 } : undefined;
      },
    },
    '../../shared/answer.ts': { boxOf: ({ key }: Question) => key },
    './answering.tsx': { useReach: () => () => ({ given: { said: 'As dark as you can', words: null } }) },
    '../../shared/asked.ts': { textOf },
    '../../shared/work-talks.ts': workTalks,
    './following.tsx': { useFollowing: () => ({ tied: { rows: [] }, of: () => [] }) },
    './taking.tsx': { useTaking: () => ({ of: () => did }) },
    '../../shared/away.ts': { pieceThing: nothing },
    './lists.tsx': { ActivityRow: named('noted'), OutputRow: named('output') },
    './question.tsx': { AskedRow: named('question'), useSaidOf: () => nothing },
    './stands.tsx': {
      useCalled: () => () => 'painter',
      useNumbered: () => (whole: boolean, id: string) => `${whole ? 'step' : 'piece'} ${id}`,
    },
    './talks.tsx': { TalkRow: named('talk'), useTalks: () => talks, useSaid: () => (row: object) => row },
    './waiting-list.tsx': { useAsked: () => ({ asks: new Set() }), useRound: () => ({ sent }) },
  })) as {
    useEntries: (
      of: Of,
      limit: number,
      find: string,
    ) => { counts: Record<string, number | undefined>; unread: boolean; entries: Entry[] };
  };
  const { counts, entries, unread } = entriesOf(of, 20, find);
  const rowOf = ({ row }: Entry) => {
    const { type, props } = row() as { type: (props: object) => unknown; props: object };
    const drawn = type(props) as { type?: unknown; props?: object };
    return typeof drawn === 'string' ? drawn : typeof drawn?.type === 'function' ? drawn.type(drawn.props) : 'own move';
  };
  return {
    counts,
    unread,
    rows: entries.map(rowOf),
    times: entries.map(entry => entry.at),
    kinds: entries.map(e => e.kind),
  };
}
const mine = (id: string) =>
  ({ kind: 'mine', whose: { id, steps: [], units: [], over: [] } }) as unknown as Of['place'];

function panel(platform = 'ios', effect?: (run: () => unknown) => void) {
  const work = workOf();
  const data = { work, pending: 'work' as string | undefined, historyFailed: undefined as string | null | undefined };
  const hooks = paneHooks();
  let sheet = false;
  const screen = {
    place: { kind: 'all' },
    say: sayIn(false),
    colors: { surface2: 'grey', surface4: 'edge' },
    phone: false,
    open: () => {},
  };
  const buttons = new Map<string, () => void>();
  const style = new Map<string, Record<string, unknown>>();
  const save = (props: { testID: string; onPress?: () => void; style: Record<string, unknown>; children: unknown }) => {
    if (props.onPress) buttons.set(props.testID, props.onPress);
    style.set(props.testID, props.style);
    return props.children;
  };
  const shared = {
    react: { ...hooks.react, ...(effect && { useEffect: effect }) },
    'react/jsx-runtime': jsx,
    'react-native': { View: save, Pressable: save, Platform: { OS: platform }, ScrollView: () => 'scroll' },
    './parts.tsx': {
      isDark: () => false,
      useScreen: () => ({ ...screen, ...data }),
      Words: 'Words',
      Press: save,
      ScreenProvider: 'Screen',
    },
    './acts.tsx': { IconButton: save, icons: {} },
    './model.ts': model,
    './notices.ts': notices,
  };
  let removed = 0;
  const away = compiled('away.tsx', {
    ...shared,
    './taking.tsx': { useTaking: () => ({ away: Array(removed), back: [] }) },
  });
  const { WorkPanel } = compiled('panel.tsx', {
    ...shared,
    './keyboard.ts': compiled('keyboard.ts', { ...shared, react: hooks.react }),
    './away.tsx': away,
    '@getpaseo/plugin/client': { useTranslation: () => ({ locale: 'en' }) },
    './words.ts': words,
    './open-agent.ts': { useOpenAgent: () => ({}) },
    './reading.ts': {
      useWork: () => ({ work: data.pending === 'boards' ? undefined : work, query: { data }, ask: nothing }),
      useFilterOff: () => [false],
    },
    './piece-controls.tsx': { usePieceChanges: nothing },
    './practice-book.ts': { usePracticeBook: nothing },
    './stopped.ts': { useStopped: nothing },
    './stack.tsx': { useStack: () => ({ stack: sheet ? [{ pop: { kind: 'map' } }] : [] }) },
    './view.ts': { ...view, placeOf: () => screen.place },
    './waiting-list.tsx': { useQueue: () => ({ count: 1 }) },
    './waiting-scroll.ts': { useWaitScroll: nothing },
    './counts.tsx': { useCounts: () => [] },
    './talks.tsx': { useTalks: nothing },
    './sight.tsx': { Sight: ({ children }: { children: unknown }) => [children, 'end of sight'] },
  }) as { WorkPanel: (props: object) => unknown };
  const render = () => {
    hooks.begin();
    return textReader()(WorkPanel({ host: {}, theme: { colors: {} }, layout: {} })).filter(s => s.trim());
  };
  return {
    render,
    screen,
    work,
    data,
    buttons,
    style,
    popup: (v: boolean) => {
      sheet = v;
    },
    take: (n: number) => {
      removed = n;
    },
  };
}

test('More overlays the header and keeps skipped lines under the last read, even without a pick', () => {
  for (const phone of [true, false]) {
    const { render, screen, work, data, buttons, style, take } = panel();
    screen.phone = phone;
    screen.say = sayIn(phone);
    data.pending = undefined;
    work.issues = [{ kind: 'lines', name: 'Garden', count: 2 }];
    const time = model.clock(work.at);
    const read = phone ? `上次讀取 ${time}` : `Last read ${time}`;
    const base = render();
    buttons.get('work-more-menu')!();
    const open = render();
    assert.ok(open.includes(read), open.join('|'));
    assert.equal(open[open.indexOf(read) + 1], notices.skippedLines(work, screen.say)[0]);
    assert.equal(buttons.has('work-away'), false);
    assert.equal(style.get('work-header-menu')?.position, 'absolute');
    assert.equal(style.get('work-header-menu')?.width, 216);
    assert.equal(style.get('work-header-menu')?.borderColor, 'edge');
    assert.equal(style.get('work-more-menu')?.backgroundColor, 'grey');
    buttons.get('work-menu-outside')!();
    assert.deepEqual(render(), base);
    take(3);
    buttons.get('work-more-menu')!();
    assert.ok(render().includes(screen.say('awayList')));
    assert.equal(style.get('work-away')?.height, phone ? 44 : 36);
    buttons.get('work-away')!();
    assert.deepEqual(render(), base);
  }
});

test('a missing bet leaves the history failure notice visible until a linked bet can report it', () => {
  const { screen, work, data, render } = panel();
  Object.assign(screen, { place: { kind: 'all', missing: true }, line: [agent] });
  data.pending = undefined;
  data.historyFailed = null;
  work.goals = {
    links: { [agent]: 'gone' },
    bets: [{ id: 'live', title: 'Basil', outcome: 'yard', goal: 'Garden' }],
    failed: false,
  };
  assert.ok(render().includes(screen.say('historyUnread')));
  work.goals.links[agent] = 'live';
  assert.ok(!render().includes(screen.say('historyUnread')));
});

test('reading stays below the scroll area and a failed read stays above the header', () => {
  const { screen, work, data, popup, render } = panel();
  const { say } = screen;
  const page = [say('seeAll'), 'scroll', 'end of sight'];
  assert.deepEqual(render(), [...page, say('readingHistory')]);
  data.pending = 'refresh';
  assert.deepEqual(render(), [...page, say('refreshing', { time: model.clock(work.at) })]);
  popup(true);
  assert.deepEqual(render(), page);
  popup(false);
  data.pending = undefined;
  data.historyFailed = null;
  assert.deepEqual(render(), [say('historyUnread'), ...page]);
  data.pending = 'boards';
  work.outcomes.push({
    id: 'garden',
    title: 'Flowers',
    state: 'moving',
    name: null,
    why: null,
    moved: null,
    pieces: [],
    bets: [],
  });
  for (const name of ['Herbs', 'Fruit', 'Trees']) work.outcomes.push({ ...work.outcomes[0], id: name, name });
  assert.deepEqual(render(), [
    say('loading'),
    ...['Flowers', 'Herbs', 'Fruit'].map(goal => say('goalPrefix', { goal })),
  ]);
});

test('an empty timeline depends on boards and talks, even while goals are loading or unreadable', () => {
  const hooks = paneHooks();
  const screen = { say: sayIn(false), work: workOf({}), popped: true, incomplete: false, colors: {} };
  let history: object = {};
  let find = '';
  let unread = false;
  const counts = { question: 0, output: 0, talk: 0 as number | undefined, move: 0 };
  const { TimelinePart } = compiled('timeline.tsx', {
    react: hooks.react,
    'react/jsx-runtime': jsx,
    './parts.tsx': { useScreen: () => ({ ...screen, ...history }), ScreenProvider: 'Provider', Words: nothing },
    './entries.tsx': { useEntries: () => ({ entries: [], counts, unread }) },
    './section.tsx': { Section: 'Section' },
    './rows.tsx': { Empty: 'Empty' },
    './stack.tsx': {
      useKept: (key: string, initial: unknown) => [
        key === 'find' ? find : key === 'kind' && find ? 'question' : initial,
      ],
    },
    './live.ts': { useLive: nothing },
  }) as typeof import('../client/work/timeline.tsx');
  const read = textReader(['children', 'text']);
  const render = (search = '') => {
    find = search;
    hooks.begin();
    return read(TimelinePart({ place: mine(agent) }));
  };
  for (const chinese of [true, false]) {
    screen.say = sayIn(chinese);
    for (history of [{ pending: 'work' }, { historyFailed: null }, { historyFailed: at(0) }, {}]) {
      assert.deepEqual(render(), [screen.say('lineNone')]);
      assert.deepEqual(render('flowers'), [screen.say('nothingFound', { text: 'flowers' })]);
      counts.talk = undefined;
      assert.deepEqual(render(), [screen.say('reading')]);
      counts.talk = 0;
      screen.incomplete = true;
      assert.deepEqual(render(), []);
      screen.incomplete = false;
      unread = true;
      assert.deepEqual(render(), []);
      unread = false;
    }
  }
});

const answer = { choice: 'A', words: null, by: agent, at: at(20) };
const asked = question({ answer, waits: false, ticket: 'T01', board: 'shed' });
const made = {
  id: 'D1',
  at: at(30),
  by: agent,
  title: 'Plan',
  ticket: 'T01',
  path: null,
  url: null,
  open: null,
  gone: false,
  too_big: false,
};
const sand = stepOf('working', { id: 'T01', title: 'sand', line, questions: [asked.key], outputs: [made] });
const shed = purposeOf('shed', [sand], {
  outputs: [made],
  activity: [{ id: 'A1', at: at(10), by: agent, text: 'Sanded', ticket: 'T01' }],
});

test('the timeline holds what was asked, made, talked over and done, the newest first, each kind with its number', async () => {
  const work = workOf({ purposes: [shed], questions: [asked], people });
  const talks = { why: null, rows: [{ key: 'c', said: 'Why?', at: at(25) }], found: 7 };
  const all = { kind: 'all', missing: false } as const;
  const sent = [question({ id: 'Q2', key: 'shed#Q2', board: 'shed', asked: at(5) })];
  const { counts, rows } = await timelineOf(work, { place: all }, { talks, sent });
  assert.deepEqual(
    counts,
    { question: 41, output: 1, talk: 7, move: 4 },
    'also what he answered and no record holds yet',
  );
  assert.deepEqual(rows, [
    ...['output D1 shed', 'talk Why?', 'question Q1 shed', 'noted A1 shed', 'question Q2 shed'],
    ...['move workAdded', 'move workChanged first side done', 'move startedStep 1 sand'],
  ]);
  assert.equal((await timelineOf(work, { place: all })).unread, false);
  assert.deepEqual(
    (await timelineOf(work, { place: all })).counts,
    { question: 40, output: 1, talk: undefined, move: 4 },
    'no number before it is read',
  );
  for (const [of, count] of [
    [agent, 7],
    [null, 0],
  ] as const) {
    const its = await timelineOf(work, { place: mine(agent) }, { talks: { ...talks, of } });
    assert.deepEqual([(its.counts as { talk: number }).talk, its.rows.includes('talk Why?')], [count, count > 0]);
  }
  const kept = { why: 'gone', rows: [], kept: [{ key: 'c', said: 'Why?', at: at(25) }] };
  assert.equal((await timelineOf(work, { place: all }, { talks: kept })).unread, true);
});

test('without a ticket a file counts only as output and a note only as progress', async () => {
  const file = { ...made, ticket: null };
  const note = { id: 'A1', at: at(1), by: agent, text: 'Rain' };
  const countsFor = async (activity: (typeof note)[], outputs: (typeof file)[]) => {
    const work = workOf({ unattached: [{ board: 'garden', starter: null, activity, outputs }] });
    const { counts, kinds } = await timelineOf(work, { place: mine(agent) });
    return [counts.output, counts.move, ...kinds];
  };
  assert.deepEqual(await countsFor([], [file]), [1, 0, 'output']);
  assert.deepEqual(await countsFor([note], []), [0, 1, 'move']);
});

test('shared board notes and outputs without tickets follow their signer or the starter, once', async t => {
  const other = agent.replace('1', '2');
  const worker = agent.replace('1', '3');
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Garden' },
    { type: 'ticket.add', id: 'T01', title: 'Seeds', status: 'working', source: { path: 'seed.md' } },
    { type: 'ticket.add', id: 'T02', title: 'Soil', status: 'working', source: { path: 'soil.md' } },
    { type: 'ticket.add', id: 'T03', title: 'Alarm', by: undefined },
    { type: 'activity.add', id: 'A1', text: 'Rain', by: undefined },
    { type: 'deliverable.add', id: 'D1', title: 'Weather', path: 'seed.md', kind: 'file', by: undefined },
    { type: 'activity.add', id: 'A2', text: 'Wind', by: worker },
    { type: 'deliverable.add', id: 'D2', title: 'Forecast', path: 'soil.md', kind: 'file', by: worker },
    { type: 'deliverable.add', id: 'D3', title: 'Alarm', path: 'soil.md', kind: 'file', ticket: 'T03', by: undefined },
    { type: 'deliverable.add', id: 'D4', title: 'Plan', path: 'seed.md', kind: 'file', ticket: 'T01' },
  ]);
  await fleetTools(t, [{ id: agent }, { id: other }, { id: worker, labels: { 'paseo.parent-agent-id': other } }]);
  const { work } = await endpoint([root])(workRead);
  assert.ok(work);
  const page = (id: string) => view.placeOf(whoseOf(work, id), false);
  const all = view.placeOf(undefined, true);
  const read = async (place: Of['place']) => {
    const { rows, counts, kinds } = await timelineOf(work, { place }, { talks: { why: null, rows: [], found: 0 } });
    assert.equal(counts.output, kinds.filter(kind => kind === 'output').length);
    assert.equal(
      rows.length,
      Object.values(counts).reduce<number>((total, count) => total + Number(count), 0),
    );
    return rows.filter(row => /^(output|noted) /.test(String(row)));
  };
  assert.deepEqual(await read(all), ['output D4 T01 Seeds', 'output D2', 'noted A2', 'output D1', 'noted A1']);
  assert.deepEqual(await read(page(agent)), ['output D4 T01 Seeds', 'output D1', 'noted A1']);
  assert.deepEqual(
    view.madeIn(work, page(agent)).outputs.map(m => m.row.by),
    [agent, null],
  );
  assert.equal(page(other).kind, 'mine');
  for (const id of [other, worker]) assert.deepEqual(await read(page(id)), ['output D2', 'noted A2']);
  assert.deepEqual(await read({ kind: 'work', unit: model.everyUnit(work)[0] }), ['output D4 T01 Seeds']);
  delete work.boards.agents[agent];
  assert.deepEqual(await read(page(agent)), ['output D4 T01 Seeds']);
  assert.equal((await read(all)).length, 5);
});

for (const earlier of [false, true]) {
  test(`a missing parent who signed ${earlier ? 'an earlier run' : 'nothing'} leaves rows in all agents`, async t => {
    const parent = agent.replace('1', '2');
    const worker = agent.replace('1', '3');
    const { root } = await projectWithBoard(t, [
      { type: 'run.start', title: 'Shed', ws: 'shed', by: parent },
      ...(earlier
        ? [
            { type: 'run.start', title: 'Path' },
            { type: 'activity.add', id: 'A1', text: 'Dry', by: parent },
          ]
        : []),
      { type: 'run.start', title: 'Garden' },
      { type: 'activity.add', id: 'A2', text: 'Rain', by: worker },
      { type: 'deliverable.add', id: 'D1', title: 'Forecast', kind: 'file', path: 'rain.md', by: worker },
    ]);
    await fleetTools(t, [
      { id: agent },
      { id: parent, archivedAt: at(20) },
      { id: worker, archivedAt: at(20), labels: { 'paseo.parent-agent-id': parent } },
    ]);
    const { work } = await endpoint([root])(workRead);
    assert.ok(work?.boards.agents_read);
    const counts = (id?: string) => {
      const rows = view.madeIn(work, view.placeOf(id ? whoseOf(work, id) : undefined, !id));
      return [rows.activity.length, rows.outputs.length];
    };
    assert.deepEqual(counts(), [1, 1]);
    assert.deepEqual(counts(agent), [0, 0]);
    assert.deepEqual(counts(parent), [0, 0]);
  });
}

for (const shared of [false, true]) {
  test(`a board with ${shared ? 'two officers' : 'one officer'} keeps notes and outputs after archiving`, async t => {
    const other = agent.replace('1', '2');
    const helper = agent.replace('1', '3');
    const gone = agent.replace('1', '4');
    const listed = agent.replace('1', '5');
    const pair = (by: string, n: number, ticket?: string) => [
      { type: 'activity.add', id: `A${n}`, text: 'Weather', by, ticket },
      { type: 'deliverable.add', id: `D${n}`, title: 'Forecast', kind: 'file', path: 'rain.md', by, ticket },
    ];
    const { root } = await projectWithBoard(t, [
      ...(shared ? [{ type: 'run.start', title: 'Earlier', by: other }] : []),
      { type: 'run.start', title: 'Garden' },
      { type: 'ticket.add', id: 'T01', title: 'Seeds', status: 'working', source: { path: 'seed.md' } },
      { type: 'ticket.add', id: 'T02', title: 'Soil', status: 'working', source: { path: 'soil.md' } },
      ...pair(helper, 1),
      ...pair(gone, 2),
      ...pair(listed, 3),
      ...pair(helper, 4, 'T01'),
    ]);
    const labels = { 'paseo.parent-agent-id': other };
    await fleetTools(t, [
      { id: agent },
      { id: other },
      { id: helper, archivedAt: at(20), labels },
      { id: gone, archivedAt: at(20) },
      { id: listed, labels },
    ]);
    const { work } = await endpoint([root])(workRead);
    assert.ok(work?.boards.agents_read);
    assert.equal(work.boards.agents[helper], undefined);
    const page = (id: string) => view.placeOf(whoseOf(work, id), false);
    const check = async (place: Of['place'], files: string[], moves: number) => {
      const { rows, counts } = await timelineOf(work, { place }, { talks: { why: null, rows: [], found: 0 } });
      assert.deepEqual(
        rows.filter(row => /^(output|noted) /.test(String(row))),
        files,
      );
      assert.equal(counts.output, files.length / 2);
      assert.equal(counts.move, moves);
      assert.equal(rows.length, counts.output + moves);
    };
    const tied = ['output D4 T01 Seeds', 'noted A4 T01 Seeds'];
    const active = ['output D3', 'noted A3'];
    const orphan = ['output D2', 'noted A2'];
    const child = ['output D1', 'noted A1'];
    await check(view.placeOf(undefined, true), [...tied, ...active, ...orphan, ...child], 6);
    await check(page(agent), shared ? tied : [...tied, ...orphan], shared ? 3 : 4);
    await check(page(other), [...active, ...child], 2);
    work.boards.agents_read = false;
    await check(page(agent), tied, 3);
    await check(page(other), active, 1);
  });
}

test('on the page of a step stands what belongs to it alone, and nothing there says again which step it is', async () => {
  const other = stepOf('done', { id: 'T02', line });
  const work = workOf({ purposes: [{ ...shed, steps: [sand, other] }], questions: [asked], people });
  const [unit] = model.everyUnit(work);
  const { counts, rows } = await timelineOf(work, { place: { kind: 'work', unit }, step: sand }, { popped: true });
  assert.deepEqual(counts, { question: 1, output: 1, talk: 0, move: 3 });
  assert.deepEqual(rows, ['output D1', 'question Q1', 'noted A1', 'own move', 'own move']);
  const lone = workOf({ tickets: [loneOf('T07', 'working', { line, title: 'gate' })], people });
  const page = { kind: 'work', unit: model.everyUnit(lone)[0] } as const;
  assert.deepEqual((await timelineOf(lone, { place: page }, { popped: true })).rows, ['own move', 'move workAdded']);
  assert.deepEqual((await timelineOf(lone, { place: page })).rows[0], 'move workChanged first side done');
});

test('what no record holds yet and what belongs to one step is searched like the rest', async () => {
  const more = ['Q2', 'Q3'].map(id => question({ id, key: `shed#${id}`, board: 'shed', title: `Which ${id}?` }));
  const work = workOf({ purposes: [shed], questions: [asked, ...more], people });
  const questionsIn = async (of: Of, find: string) => {
    const { counts, rows } = await timelineOf(work, of, { sent: more, find });
    return [(counts as { question: number }).question, rows.filter(text => String(text).startsWith('question')).length];
  };
  const all = { place: { kind: 'all', missing: false } } as const;
  // Of the host's own it is always one row here, of three that it found.
  assert.deepEqual(await questionsIn(all, 'which q3'), [4, 2]);
  assert.deepEqual(await questionsIn(all, 'as DARK'), [5, 3], 'his words, before the record has them');
  assert.deepEqual(await questionsIn(all, 'violet'), [3, 1]);
  const step = { ...sand, questions: [asked.key, ...more.map(({ key }) => key)] };
  const page = { place: { kind: 'work', unit: model.everyUnit(work)[0] }, step } as const;
  assert.deepEqual(
    [await questionsIn(page, ''), await questionsIn(page, 'violet')],
    [
      [3, 3],
      [0, 0],
    ],
  );
});

test('unknown status tokens do not leak through a translation', async () => {
  const odd = stepOf('working', { id: 'T01', title: 'sand', line: [{ ...line[0], stage: 'constructor' }] });
  const work = workOf({ purposes: [purposeOf('shed', [odd])], people });
  const { rows } = await timelineOf(work, { place: { kind: 'all', missing: false } }, { talks: { why: '', kept: [] } });
  assert.deepEqual(rows, ['move workAdded', 'move startedStep 1 sand']);
});

test('a failed refresh stops live marks immediately and recovery restores them', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: 400_000 });
  type Shown = { type: unknown; props: { children?: unknown } };
  const work = workOf();
  let answer: object = { work, why: null };
  const client = new QueryClient();
  t.after(() => client.clear());
  const context = { client, queryKey: ['work', 'here', 'ws0'], signal: new AbortController().signal };
  client.setQueryData(context.queryKey, answer);
  type Query = { queryFn: (input: typeof context) => Promise<unknown> };
  let asked: Query | undefined;
  let request: object | undefined;
  let readAt = Date.now();
  let error = false;
  const modules = {
    react: {
      useSyncExternalStore: (_: unknown, now: () => unknown) => now(),
      useState: (value: unknown) => [typeof value === 'function' ? Date.now() : value, () => {}],
      useEffect: () => {},
      useRef: (current: unknown) => ({ current }),
    },
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View', ScrollView: 'ScrollView' },
    '@tanstack/react-query': {
      useQuery: (query: Query) => {
        asked = query;
        return { data: { work, why: null }, dataUpdatedAt: readAt, isError: error };
      },
    },
    '@getpaseo/plugin/client': {
      useRpc: () => async (sent: object) => {
        request = sent;
        return answer;
      },
      useTranslation: () => ({ locale: 'en' }),
    },
    './model.ts': model,
    './open-agent.ts': { useOpenAgent: () => ({}) },
    './parts.tsx': { isDark: () => false, ScreenProvider: 'Screen' },
    './practice-book.ts': { usePracticeBook: () => undefined },
    './held.tsx': { Held: 'Held' },
    './stopped.ts': { useStopped: () => [], watch: { stand: () => 'as listed' } },
    './stack.tsx': { useStack: () => ({ stack: [] }) },
    './view.ts': { placeOf: () => ({ kind: 'all', missing: false }) },
    './words.ts': { isChinese: () => false, sayIn: () => (word: string) => word },
  };
  const { WorkPanel } = (await compiled('panel.tsx', {
    './piece-controls.tsx': { usePieceChanges: nothing },
    ...modules,
    './reading.ts': await compiled('reading.ts', modules),
  })) as { WorkPanel: (props: object) => Shown };
  const old = () => {
    const page = WorkPanel({ host: { id: 'here' }, theme: { colors: {} }, layout: {}, workspaceId: 'ws0' });
    const screen = [page.props.children].flat().find(child => (child as Shown)?.type === 'Held') as
      | { props: { screen: { old?: string } } }
      | undefined;
    return screen && (screen.props.screen.old ?? 'fresh');
  };
  assert.equal(old(), 'fresh');
  assert.deepEqual(await asked?.queryFn(context), answer);
  assert.deepEqual(request, { workspaceId: 'ws0', open: [], agents: 'as listed' });
  t.mock.timers.tick(140_000);
  const paused = old();
  const reading = asked?.queryFn(context);
  t.mock.timers.tick(14_000);
  const resuming = old();
  await reading;
  readAt = Date.now();
  answer = { work: null, why: 'broken' };
  await assert.rejects(async () => asked?.queryFn(context));
  error = true;
  t.mock.timers.tick(120_000);
  const early = old();
  t.mock.timers.tick(1);
  const failed = old();
  answer = { work, why: null };
  await asked?.queryFn(context);
  readAt = Date.now();
  error = false;
  const recovered = old();
  t.mock.timers.tick(140_000);
  assert.deepEqual(
    [paused, resuming, early, failed, recovered, old()],
    ['fresh', 'fresh', work.at, work.at, 'fresh', 'fresh'],
  );
});

test('only what got through stands on the page of a piece of work as taken away or put back', async () => {
  const work = workOf({ purposes: [purposeOf('shed', [])] });
  const place = { kind: 'work' as const, unit: model.everyUnit(work)[0] };
  const told = async (act: string, state: string) =>
    (await timelineOf(work, { place }, { did: { act, state, at: at(1) } })).counts.move;
  for (const act of ['away', 'back']) {
    for (const state of ['sent', 'gone', 'unsure']) assert.equal(await told(act, state), 2, `${act} ${state}`);
    for (const state of ['held', 'failed', 'closed']) assert.equal(await told(act, state), 1, `${act} ${state}`);
  }
});

// Use the installed observer to decide whether a host call can run. A paused refetch never settles while offline.
test('the offline flag still lets Watch read the local host and report a failed refresh after two minutes', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 400_000 });
  const client = new QueryClient();
  const online = onlineManager.isOnline();
  let observer: QueryObserver | undefined;
  t.after(() => {
    observer?.destroy();
    client.clear();
    onlineManager.setOnline(online);
  });
  const work = workOf();
  let reads = 0;
  let fails = false;
  let wakes = 0;
  const { useWork } = (await compiled('reading.ts', {
    react: {
      useRef: () => ({ current: {} }),
      useState: () => [0, () => wakes++],
      useEffect: (effect: () => void) => effect(),
    },
    './stopped.ts': { watch: { stand: nothing } },
    '@getpaseo/plugin/client': {
      useRpc: () => async () => {
        reads++;
        return fails ? { work: null, why: 'unavailable' } : { work, why: null };
      },
    },
    '@tanstack/react-query': {
      useQuery: (options: QueryObserverOptions) => {
        if (!observer) {
          observer = new QueryObserver(client, options);
          observer.subscribe(nothing);
        }
        return observer.getCurrentResult();
      },
    },
  })) as typeof import('../client/work/reading.ts');
  const show = () => useWork('local', 'work');
  const settle = () => new Promise(resolve => setImmediate(resolve));
  onlineManager.setOnline(true);
  show();
  await settle();
  assert.equal(show().work, work);
  onlineManager.setOnline(false);
  fails = true;
  void show().query.refetch();
  await settle();
  const failed = show();
  assert.deepEqual([reads, failed.query.fetchStatus, failed.query.isError], [2, 'idle', true]);
  assert.equal(failed.work, work);
  t.mock.timers.tick(120_000);
  assert.equal(failed.old, undefined);
  assert.equal(wakes, 0);
  t.mock.timers.tick(1);
  assert.equal(wakes, 1);
  assert.equal(show().old, work.at);
  fails = false;
  void failed.query.refetch();
  await settle();
  const local = show();
  assert.deepEqual([reads, local.query.isError, local.old], [3, false, undefined]);
});

test('a step keeps overlapping rounds together and a new run never inherits them', () => {
  const step = stepOf('working');
  const piece = purposeOf('shed', [step]);
  const work = workOf({ purposes: [piece], starts: { shed: at(1) } });
  const where = workTalks.onWork(work, piece, step);
  const whole = workTalks.onWork(work, piece);
  const first: workTalks.Round = {
    where,
    agent,
    said: 'Ready?',
    press: 'a'.repeat(32),
    state: 'sent',
    due: 1,
    talk: 'oven',
    at: at(1),
    number: 1,
  };
  const next = { ...first, press: 'b'.repeat(32), reply: { answer: 'The second batch is ready.', at: at(2) } };
  const separate = { ...first, where: whole, talk: 'shop', number: 2, press: 'c'.repeat(32) };
  const rows = [first, separate, next, { ...first, state: 'failed' as const }];
  assert.deepEqual(workTalks.talksHere(rows, where), [[first, next]]);
  assert.deepEqual(workTalks.talksHere(rows, whole), [[first, next], [separate]]);
  assert.deepEqual(workTalks.talksHere(rows, { ...whole, run: at(3) }), []);
});

test('the line follows recorded work and never turns an internal dependency into a user pause', () => {
  const work = workOf({ tickets: [loneOf('T8', 'working')] });
  const [piece] = view.piecesOf(work, { kind: 'all', missing: false }, { asks: new Set() });
  for (const [state, line] of [
    ['moving', 'doing'],
    ['stuck', 'doing'],
    ['silent', 'doing'],
    ['his', 'waiting'],
    ['paused', 'waiting'],
    ['next', 'next'],
  ] as const) {
    assert.deepEqual(view.lineOfPiece(work, { ...piece, state }), { line, reason: state });
  }
});

test('a note and duration belong only to a move of that step at that instant', () => {
  const step = { ...sand, started: at(-180), line: [line[1], { ...line[0], at: at(20) }] };
  const work = workOf({ purposes: [purposeOf('shed', [step])] });
  const moves = view.movesIn(work, { kind: 'all', missing: false });
  const item = { board: 'shed', of: 'shed', row: { ...made, at: at(-30), ticket: step.id } };
  const match = view.moveFor(moves, item);
  assert.deepEqual([match?.notes[0].text, match?.until], ['first side done', at(20)]);
  const finish = { ...moves[1], step: { ...step, started: at(-30), ended: at(20) } };
  const say = sayIn(true);
  assert.equal(view.moveTime(finish, say), '花了 50 分鐘');
  assert.equal(view.moveTime({ ...finish, at: at(19) }, say), undefined);
  for (const other of [
    { ...item, board: 'other' },
    { ...item, row: { ...item.row, ticket: 'other' } },
    { ...item, row: { ...item.row, at: at(-29) } },
  ])
    assert.equal(view.moveFor(moves, other), undefined);
});

test('a lone addition and its notes keep the first time through later stages', async () => {
  const notes = [
    { at: at(1), text: 'Red' },
    { at: at(3), text: 'Blue' },
  ];
  const stages = ['prepare', 'paint', 'dry'].map((stage, i) => ({
    stage,
    at: at(i + 1),
    by: agent,
    notes: i ? [] : notes,
  }));
  const work = workOf({ tickets: [loneOf('T1', 'working', { since: at(3), line: stages })] });
  const unit = model.everyUnit(work)[0];
  for (const place of [
    { kind: 'all', missing: false },
    { kind: 'work', unit },
  ] as const) {
    const { times, rows } = await timelineOf(work, { place }, { popped: place.kind === 'work' });
    assert.deepEqual(times, [at(3), at(2), at(1)]);
    assert.equal(rows.at(-1), `move workAdded Red Blue · ${model.clock(at(3))}`);
  }
});

test('a purpose starts at its run and a piece without a board starts at its register addition', async () => {
  const work = workOf(
    { purposes: [purposeOf('gate', [stepOf('working')], { started: at(2) })] },
    {
      register: {
        failed: [],
        cut: false,
        pieces: [{ id: 'P1', title: 'Paint', owner: agent, order: 1, legacy: false, place: 'doing', at: at(8) }],
        events: [{ kind: 'add', id: 'P1', at: at(1), by: agent, v: 1 }],
      },
    },
  );
  const { times, rows } = await timelineOf(work, { place: { kind: 'all', missing: false } });
  assert.deepEqual(rows, ['move workAdded', 'move workAdded']);
  assert.deepEqual(times, [at(2), at(1)]);
});

test('first notes survive on a step and under a lone addition', async () => {
  const place = { kind: 'all', missing: false } as const;
  const notes = [{ at: at(1), text: 'Dry paint' }];
  const start = { at: at(1), by: agent, stage: 'working', notes };
  const step = stepOf('working', { line: [start] });
  const work = workOf({ purposes: [purposeOf('gate', [step])] });
  const moves = () => timelineOf(work, { place });
  assert.deepEqual((await moves()).rows, ['move startedStep 1 step working Dry paint', 'move workAdded']);
  const lone = loneOf('T1', 'working', { line: [start], since: at(1) });
  assert.deepEqual((await timelineOf(workOf({ tickets: [lone] }), { place })).rows, ['move workAdded Dry paint']);
  const first = work.boards.purposes[0].steps[0].line[0];
  first.stage = 'not_started';
  assert.equal((await moves()).rows.length, 2);
  first.notes = [];
  assert.equal((await moves()).rows.length, 1);
});

test('an activity or output at the first move carries the note without a second start', async () => {
  const note = { at: made.at, text: 'dry' };
  const step = stepOf('working', { id: 'T01', line: [{ at: made.at, by: agent, stage: 'working', notes: [note] }] });
  const activity = { id: 'A1', ticket: 'T01', at: made.at, by: agent, text: 'Ready' };
  for (const event of [{ outputs: [made] }, { activity: [activity] }]) {
    const work = workOf({ purposes: [purposeOf('shed', [step], event)] });
    const place = { kind: 'work', unit: model.everyUnit(work)[0] } as const;
    const { rows } = await timelineOf(work, { place, step }, { popped: true });
    assert.equal(rows.length, 1);
    const found = view.moveFor(view.movesIn(work, place), { row: made, of: 'shed', board: 'shed' });
    assert.deepEqual(found?.notes, [note]);
  }
});

test('the previous owner sees the hand-over but no later moves of the recipient', async () => {
  const work = workOf(
    { people },
    {
      register: {
        failed: [],
        cut: false,
        pieces: [{ id: 'P2', title: 'Gate', owner: 'helper', order: 1, legacy: false, place: 'doing', at: at(2) }],
        events: [
          { kind: 'hand', id: 'all', ids: ['P2'], at: at(1), by: agent, to: 'helper', v: 1 },
          { kind: 'start', id: 'P2', at: at(2), by: 'helper', v: 1 },
        ],
      },
    },
  );
  const place = mine(agent);
  const { rows } = await timelineOf(work, { place });
  assert.deepEqual(rows, ['move handed helper']);
});
test('a covering activity displays both first notes and the estimate, without repeating its title', async () => {
  const notes = ['Sand', 'Dry'].map(text => ({ at: made.at, text }));
  const step = stepOf('working', {
    id: 'T01',
    estimate: 5,
    line: [{ at: made.at, by: agent, stage: 'working', notes }],
  });
  const activity = { id: 'A1', ticket: 'T01', at: made.at, by: agent, text: 'Ready' };
  const work = workOf({ purposes: [purposeOf('shed', [step], { activity: [activity] })] });
  const move = view.moveFor(view.movesIn(work, { kind: 'all', missing: false }), {
    board: 'shed',
    of: 'shed',
    row: activity,
  });
  assert.ok(move);
  const { ActivityRow } = (await compiled('lists.tsx', {
    'react/jsx-runtime': jsx,
    './model.ts': model,
    './view.ts': view,
    './stands.tsx': { useCalled: () => nothing },
    './parts.tsx': { useScreen: () => ({ say: sayIn(true) }) },
  })) as { ActivityRow: (props: object) => { props: { bits: string[]; under: string[] } } };
  const row = (text: string) => ActivityRow({ board: 'shed', row: { ...activity, text }, move }).props;
  assert.deepEqual(row('Ready').under, ['Sand', 'Dry']);
  assert.ok(row('Ready').bits.includes('預估 5 分鐘'));
  assert.deepEqual(row('Sand').under, ['Dry']);
});

test('the latest visible entry follows time across held rows, filters and older pages, independently of the live mark', () => {
  const hooks = paneHooks();
  const screen = { say: sayIn(false), work: workOf(), popped: true, colors: { surface4: 'edge' } };
  const boxes: Record<string, unknown>[] = [];
  const entry = (kind: Entry['kind'], minute: number, held = false): Entry => ({
    kind,
    at: at(minute),
    held,
    row: () => String(minute),
    step: minute === 4 ? sand : undefined,
  });
  const entries = [
    entry('question', 6),
    entry('move', 5),
    entry('move', 4),
    entry('move', 3),
    entry('output', 2),
    entry('talk', 1, true),
  ];
  let kind = 'all',
    count = 5;
  const shared = {
    react: hooks.react,
    'react/jsx-runtime': jsx,
    'react-native': {
      View: ({ testID, style, children }: { testID?: string; style: Record<string, unknown>; children: unknown }) => {
        if (testID === 'work-latest') boxes.push(style);
        return children;
      },
      Pressable: 'Pressable',
    },
    './model.ts': model,
    './parts.tsx': { useScreen: () => screen, Words: 'Words', ScreenProvider: 'Provider', Press: nothing },
  };
  const { TimelinePart } = compiled('timeline.tsx', {
    ...shared,
    './entries.tsx': { useEntries: () => ({ entries, counts: { question: 1, move: 3, output: 1, talk: 1 } }) },
    './section.tsx': { Section: 'Section' },
    './stack.tsx': {
      useKept: (name: string, initial: unknown) => [name === 'kind' ? kind : name === 'line' ? count : initial],
    },
    './live.ts': { useLive: () => () => true },
    './pulse.tsx': { ...compiled('pulse.tsx', shared), Pulse: () => 'running' },
    './waiting-section.tsx': { useCardStyle: () => ({}) },
  }) as typeof import('../client/work/timeline.tsx');
  const draw = () => {
    hooks.begin();
    return textReader()(TimelinePart({ place: mine(agent) }));
  };
  const latest = () =>
    draw()
      .join('|')
      .match(/(\d)\|Latest/)?.[1];
  assert.equal(latest(), '6');
  assert.equal(boxes[0].borderColor, 'edge');
  assert.ok(draw().join('|').includes('running|4'));
  count = 20;
  assert.equal(latest(), '6');
  kind = 'move';
  assert.equal(latest(), '5');
  kind = 'talk';
  assert.ok(!draw().join('').includes('Latest'));
});

test('the menu listens only on web and consumes Escape before it can close the pane', t => {
  const handlers = new Map<string, (event: object) => void>();
  const was = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (was) Object.defineProperty(globalThis, 'window', was);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: (key: string, fn: (event: object) => void) => handlers.set(key, fn),
      removeEventListener: (key: string) => handlers.delete(key),
    },
  });
  let cleanup: unknown;
  const open = (os: string) => {
    const { render, buttons } = panel(os, fn => {
      cleanup = fn();
    });
    const base = render();
    buttons.get('work-more-menu')!();
    assert.notDeepEqual(render(), base);
    return { render, base };
  };
  for (const os of ['ios', 'android']) {
    open(os);
    assert.equal(handlers.size, 0);
  }
  const { render, base } = open('web');
  const events: string[] = [];
  const press = (key: string) =>
    handlers.get('keydown')!({
      key,
      preventDefault: () => events.push('prevented'),
      stopImmediatePropagation: () => events.push('stopped'),
    });
  press('Tab');
  assert.deepEqual(events, []);
  press('Escape');
  assert.deepEqual(events, ['prevented', 'stopped']);
  assert.deepEqual(render(), base);
  assert.ok(typeof cleanup === 'function');
  cleanup();
  assert.equal(handlers.size, 0);
});

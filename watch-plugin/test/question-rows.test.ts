import { sayIn } from '../client/work/words.ts';
import type { Rest } from '../shared/resting.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import * as reaches from '../client/work/reach.ts';
import * as away from '../shared/away.ts';
import * as view from '../client/work/view.ts';
import type { Place } from '../client/work/view.ts';
import * as whose from '../client/work/whose.ts';
import { isAtWork, mayFollow, tell, type Paseo } from '../server/send-answer.ts';
import * as answers from '../shared/answer.ts';
import type { Given } from '../shared/answer.ts';
import { work, type Question } from '../shared/work.ts';
import { compiled, textReader } from './compiled.ts';
import { accepted, agent, at, loneOf, purposeOf, question, stepOf, workOf, workspace } from './work-harness.ts';

const read = textReader(['label', 'title', 'tools', 'children', 'foot']);

const other = '2'.repeat(8);
const people = { [agent]: { name: null, seat: 'paint' }, [other]: { name: null, seat: 'join' } };
const row = question({ id: 'Q41', key: 'shed#Q41' });
const twin = question({ id: 'Q41', key: 'roof#Q41', board: 'roof', by: other, title: 'Which nail?' });
const nothing = () => null;

type Stands = { activity?: boolean | 'queued' | 'checking'; rest?: Rest; reach: reaches.Reach; given?: Given };
type StandsOf = (question: Question) => Stands;
const everywhere: Place = { kind: 'all', missing: false };
async function rowsOf(
  questions: Question[],
  place = everywhere,
  stands: Stands = { reach: 'open' },
  there: Parameters<typeof workOf>[0] = {},
) {
  // Those he took away.
  const taken = new Set<string>();
  // What cannot go on.
  const stuck: Record<'agents' | 'others' | 'pieces', { id: string; since?: string }[]> = {
    agents: [],
    others: [],
    pieces: [],
  };
  let round: whose.Round & { resting?: unknown[] } = { resting: [], waits: questions, others: [], sent: [] };
  // What the provider keeps between two drawings, and what it does after one.
  const refs: { current: unknown }[] = [];
  let nth = 0;
  let effects: (() => unknown)[] = [];
  let counting: string[] = [];
  let undoFailed: Question | undefined;
  let restFailed = false;
  let lost = false;
  let picked = '';
  let draft = '';
  type Box = { label: string; beside?: { props: { short: string; onPress: () => void } }; send?: () => void };
  let box: Box;
  // Where a press led: the questions beside this one, and what came after he sent.
  let beside: string[] = [];
  const went: (string | undefined)[] = [];
  const say = (word: string, args: Record<string, unknown> = {}) => [word, ...Object.values(args)].join(' ');
  const names = { paint: 'painter', join: 'joiner' };
  let work = workOf({ questions, people, ...there }, { names });
  let standsOf: StandsOf = () => stands;
  const shared = {
    react: {
      createContext: () => ({}),
      useContext: () => round,
      useEffect: (effect: () => unknown) => effects.push(effect),
      useState: (first: unknown) => [first, nothing],
      useRef: (current: unknown) => (refs[nth++] ??= { current }),
    },
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View' },
    '@getpaseo/plugin/client/ui': { Icon: nothing },
    '@getpaseo/plugin/client': { useRpc: nothing },
    '../../shared/answer.ts': answers,
    '@tanstack/react-query': { useQuery: () => ({ data: { rows: questions } }) },
    './parts.tsx': {
      ...{ Words: 'Words', Press: 'Press', Arrow: nothing, keyOf: nothing, useSight: nothing, softGround: nothing },
      useScreen: () => ({ colors: {}, say, work, place, wide: true }),
    },
    './stopped.ts': { useProjectWorkspaces: () => new Set([workspace]) },
    './halts.ts': await import('../client/work/halts.ts'),
    './model.ts': model,
    './reach.ts': reaches,
    './view.ts': view,
    './whose.ts': whose,
    './answering.tsx': {
      useReach: () => (question: Question) => standsOf(question),
      useOwnWords: () => nothing,
      useAnswering: () => ({
        resting: {
          failed: restFailed,
          now: Date.parse(at(60)),
          lost: undoFailed && { name: answers.boxOf(undoFailed), word: 'undoRestFailed' },
        },
        draftOf: () => draft,
        pickOf: () => picked,
        pick: (_: Question, choice: string) => {
          picked = choice;
        },
        lostOf: () => lost,
        changedOf: nothing,
        ...{ of: (question: Question) => standsOf(question).given, here: work.boards.questions, held: [] },
        ...{ pressedOf: nothing, leftOf: () => 5000, give: accepted, takeBack: nothing },
        unsavedOf: nothing,
        boxOf: () => ({ value: draft }),
      }),
    },
    './files.tsx': { useFiles: () => ({ openOf: nothing }) },
    './acts.tsx': {
      IconSign: ({ word, look }: { word: string; look: string }) => (look === 'lead' ? `first: ${word}` : word),
      IconButton: ({ testID, short }: { testID: string; short: string }) => testID === 'work-turn-list' && short,
      CopyButton: nothing,
    },
    './frame.tsx': {
      ...{ PopView: 'PopView', useShow: nothing, useStoodOn: nothing },
      useGoOnTo: () => (pop: { question: Question } | null) => went.push(pop?.question.id),
      besideOf: (rows: Question[]) => {
        beside = rows.map(({ id }) => id);
      },
    },
    './counting.tsx': {
      useWays: () =>
        counting.flatMap(name => {
          const [id, way = 'held'] = name.split(' ');
          const question = work.boards.questions.find(row => row.id === id);
          return question ? [{ question, ways: [way] }] : [];
        }),
      isRunning: (ways: string[]) => ways.some(way => way !== 'missed' && way !== 'unsure'),
      AnswerRow: ({ question }: { question: Question }) => question.id,
    },
    './waiting-order.ts': await import('../client/work/waiting-order.ts'),
    './waiting-section.tsx': {
      WaitingItem: 'item',
      WaitingGroup: ({ count, children }: { count: number; children: unknown }) => [
        count ? `waiting ${count}` : [],
        children,
      ],
    },
    './needing.tsx': { useNeeding: () => ({ told: new Set() }) },
    './taking.tsx': {
      useTaking: () => ({ of: nothing }),
      useIsTaken: () => (question: Question) => taken.has(question.id),
    },
    '../../shared/away.ts': away,
    './away.tsx': {
      useAwayTool: (_thing: unknown, _words: unknown, extra?: { list?: unknown }) => ({ tool: extra?.list, box: null }),
      useAwayFoot: () => undefined,
    },
    './later.tsx': {
      RestLine: ({ rows }: { rows: unknown[] }) => `later ${rows.length}`,
      RestCount: () => 'counting down',
    },
    './pieces.ts': {
      usePieces: (where: Place = everywhere) => ({
        open: view.piecesOf(work, where, { asks: new Set(questions.map(q => q.key)) }),
        blocks: stuck,
      }),
    },
    './stuck.tsx': {
      ...{ useStuck: () => stuck, useWent: () => [], useOthersNeed: () => [], OthersNeed: nothing, StuckCard: nothing },
      StoppedRow: ({ row }: { row: { id: string } }) => `stopped ${row.id}`,
    },
    './calling.tsx': {
      ...{ Arrives: 'Arrives', useNew: () => [] },
    },
    './section.tsx': {
      Section: ({ name, count, children }: { name: string; count?: number; children: unknown }) => [
        [name, count].join(' '),
        children,
      ],
    },
    './stack.tsx': { useLeft: nothing, useKept: (_name: string, initial: unknown) => [initial, nothing] },
  };
  const rows = { ...shared, './rows.tsx': await compiled('rows.tsx', shared) };
  const waiting = await compiled('waiting-list.tsx', rows);
  const pop = await compiled('waiting.tsx', {
    ...{ ...rows, './waiting-list.tsx': waiting, './earlier.tsx': { Earlier: nothing } },
    ...{ './files-part.tsx': { FilesPart: nothing }, './options.tsx': { Options: nothing } },
    './grounds.tsx': { Asking: nothing, Background: nothing, Holds: nothing, QuestionQuiet: nothing },
    './writing.tsx': {
      OwnBox: (props: Box) => {
        box = props;
        return null;
      },
      NotSaved: nothing,
    },
  });
  const { arrivalOf } = waiting as typeof import('../client/work/waiting-list.tsx');
  const bar = await compiled('popups.tsx', { ...rows, './waiting-list.tsx': waiting });
  const views = {
    ...waiting,
    ...pop,
    ...(await compiled('question.tsx', { ...rows, './waiting-list.tsx': waiting })),
    ...(await compiled('earlier.tsx', rows)),
    ...(await compiled('counting.tsx', { ...rows, './sight.tsx': { useStand: nothing } })),
  } as Record<string, (props: object) => unknown>;
  const shown = (view: string, props: object = {}) => read(views[view](props));
  // The page as the panel itself sorts the questions.
  const page = (still = false, over = { current: false }) => {
    const { RoundProvider } = waiting as { RoundProvider: (props: object) => { props: { value: whose.Round } } };
    nth = 0;
    effects = [];
    round = RoundProvider({ still, over }).props.value;
    for (const effect of effects) effect();
    return shown('WaitingSection', { queue: views.useQueue({}) });
  };
  const answered = () => {
    for (const one of work.boards.questions) one.waits = false;
  };
  // What the next read brings, and how his answers stand then.
  const become = (boards: Parameters<typeof workOf>[0], next: StandsOf, failed: string[] = []) => {
    work = workOf({ people, ...boards }, { failed, names });
    standsOf = next;
  };
  return Object.assign(shown, {
    ...{ page, answered, become, arrivalOf },
    filter: (next: Place) => {
      place = next;
    },
    box: (question: Question, choice = picked, words = draft) => {
      picked = choice;
      draft = words;
      shown('WaitingView', { question });
      return box;
    },
    failRest: () => {
      restFailed = true;
    },
    failUndo: (question: Question) => {
      undoFailed = question;
    },
    lose: (is: boolean) => {
      lost = is;
    },
    beside: (question: Question) => {
      shown('WaitingView', { question });
      return beside;
    },
    // What opens after he sent the answer to this one.
    after: (question: Question) => {
      const page = views.WaitingView({ question }) as {
        props: { foot: { act: { type: (props: unknown) => { props: { onPress: () => void } }; props: unknown } } };
      };
      const { type, props } = page.props.foot.act;
      type(props).props.onPress();
      return went.at(-1);
    },
    // The ones whose answers he can still take back; `Q1 unheard` for another way to stand there.
    count: (...ids: string[]) => {
      counting = ids;
    },
    // He takes these away.
    take: (...ids: string[]) => {
      for (const id of ids) taken.add(id);
    },
    leave: (id: string) => taken.delete(id),
    stuck,
    asked: () => (waiting as { useAsked: typeof import('../client/work/waiting-list.tsx').useAsked }).useAsked(),
    states: (asked: view.Asked) => view.piecesOf(work, everywhere, asked).map(({ state }) => state),
    round: () => round,
    card: () => {
      const { ForCard, Footer } = compiled('question-card.tsx', {
        ...shared,
        react: {
          ...shared.react,
          useLayoutEffect: (effect: () => void) => effect(),
          useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
        },
        './waiting-list.tsx': waiting,
      }) as typeof import('../client/work/question-card.tsx');
      ForCard({ agentId: agent });
      return Footer({ agentId: agent })!.props.children.props.children.props.rows as Question[];
    },
    // What the bar of a question's pop-up says.
    head: (question: Question) =>
      (bar as { useNames: () => (pop: object) => { head: string } }).useNames()({ kind: 'question', question }).head,
  });
}

test('a waiting question says its state, who asked and since when, and each has the way to answer it', async () => {
  const shown = await rowsOf([row, twin]);
  const lines = (name: string, title: string, first = '') => [
    ...['Q41', title, 'waiting', ' · ', name, ' · ', 'hours 1', `${first}answerOne Q41`],
  ];
  assert.deepEqual(shown('AsksView'), [
    'waiting 2',
    ...lines('painter', 'Which red?', 'first: '),
    ...lines('joiner', 'Which nail?'),
  ]);
});

test('an asked question says what he answered, who asked and when, and his own words under it', async () => {
  const answer = { choice: null, words: 'Dark', by: agent, at: at(5) };
  const asked = { ...row, waits: false, answer };
  const shown = await rowsOf([asked]);
  const time = model.dayTime(at(5), at(60), (word, args) => `${word} ${args?.time}`);
  const line = (state: string) => ['Q41', 'Which red?', state, ' · ', 'painter', ' · ', time];
  assert.deepEqual(shown('AskedRow', { question: asked }), [...line('youAnswered'), 'Dark']);
  const picked = { ...asked, answer: { ...answer, choice: 'A', words: null } };
  assert.deepEqual(shown('AskedRow', { question: picked }), line(`youChoseIt A ${picked.options[0].label}`));
});

test('the question it was talked about in before stands by its number too', async () => {
  const found = { ...row, waits: false, answer: { choice: null, words: 'Dark', by: agent, at: at(5) } };
  const shown = await rowsOf([found]);
  const later = question({ id: 'Q42', key: 'shed#Q42', earlier: found.key });
  assert.deepEqual(shown('Earlier', { question: later }), [
    'earlierLabel',
    ' ',
    'Q41',
    ' ',
    'Which red?',
    ' ',
    'youSaid Dark',
  ]);
});

test('until the host has his answer, its question neither waits for him nor is answered, and says how that stands', async () => {
  const work = workOf({
    purposes: [purposeOf('shed', [stepOf('waiting', { questions: [row.key] })])],
    questions: [row],
  });
  const stateWith = async (reach: reaches.Reach) => {
    const shown = await rowsOf([row], everywhere, { reach });
    const [{ state }] = view.piecesOf(work, everywhere, shown.asked());
    return [state, shown('WaitingRow', { question: row }).includes(reach)];
  };
  assert.deepEqual(await stateWith('taking'), ['noting', true]);
  assert.deepEqual(await stateWith('unheard'), ['noting', true]);
  assert.deepEqual([(await stateWith('open'))[0], (await stateWith('sent'))[0]], ['his', 'told']);
});

test('a question he wrote back on stays in sight and counts when it is his again, and its work is his again once the agent is not at it', async () => {
  const purposes = [purposeOf('shed', [stepOf('waiting', { questions: [row.key] })])];
  const words = { key: row.key, asked: row.asked, said: 'Why red?', choice: null, words: null, to: null } as const;
  const wrote: Given = { ...words, at: at(1), due: Date.parse(at(1)), state: 'sent' };
  const cases: [string, Given, boolean, typeof people | Record<string, never>, string, string, string][] = [
    ['at work', wrote, true, people, 'waiting 0', 'noting', 'agentQueued'],
    ['stopped', wrote, false, people, 'waiting 1', 'his', 'stillWaits'],
    ['gone', wrote, true, {}, 'waiting 1', 'his', 'stillWaits'],
    ['an option', { ...wrote, said: 'Dark red', choice: 'A' }, false, people, 'waiting 0', 'told', ''],
  ];
  for (const [name, given, atWork, there, head, state, told] of cases) {
    const work = workOf({ purposes, questions: [row], people: there });
    const reach = reaches.reachIn(work, row, given, atWork);
    const shown = await rowsOf([row], everywhere, { reach, given }, { purposes, people: there });
    const page = shown.page();
    assert.equal(numberIn(page, 'waiting'), Number(head.split(' ')[1]), name);
    if (state === 'told') assert.deepEqual(page, []);
    else assert.ok(page.includes(told), name);
    assert.equal(page.includes('youWroteBack Why red?'), given.choice === null, name);
    assert.equal(view.piecesOf(work, everywhere, shown.asked())[0].state, state, name);
  }
});

// Every state an open question can be in: what its record says, what he sent, and what the panel knows of that.
// `counts`: it stands in one of the two groups; `settled`: nothing about it is his to do for as long as this lasts. Both
// are written by hand.
type State = { more?: Partial<Question>; given?: Partial<Given>; atWork?: boolean; pressed?: reaches.Reach } & {
  counts?: true;
  settled?: true;
};
const long = { asked: at(-5000), holds: [] };
const states: Record<string, State> = {
  open: { counts: true },
  taking: { pressed: 'taking', counts: true, settled: true },
  unheard: { pressed: 'unheard', counts: true, settled: true },
  held: { given: { state: 'held' }, counts: true, settled: true },
  going: { given: { state: 'sending' }, counts: true, settled: true },
  'being read': { given: {}, atWork: true, counts: true, settled: true },
  back: { given: {}, counts: true },
  unsure: { given: { unsure: true }, counts: true },
  failed: { given: { state: 'failed' }, counts: true },
  // Answered here: the one state that takes a question out before the records say so.
  'an option': { given: { choice: 'A' }, settled: true },
  'an option, nobody knows': { given: { choice: 'A', unsure: true }, counts: true },
  'an option, kept back': { given: { choice: 'A', state: 'closed' }, counts: true },
  'an option nobody got': { given: { choice: 'A', state: 'gone' }, counts: true },
  'an option, its reader gone': { given: { choice: 'A', to: 'nobody here' }, counts: true },
  // Neither its age nor that its asker is gone takes a question out.
  old: { more: long, counts: true },
  gone: { more: { by: 'nobody here' }, counts: true },
  'old, back': { more: long, given: {}, counts: true },
  'gone, back': { more: { by: 'nobody here' }, given: {}, counts: true },
};
// These questions, Q1 on, each with a step that waits for it alone.
function recordsOf(names: string[]) {
  const questions = names.map((name, at) => {
    const id = `Q${at + 1}`;
    return question({ id, key: `shed#${id}`, ...states[name].more });
  });
  const purposes = questions.map(({ id, key, asked }) =>
    purposeOf(id, [stepOf('waiting', { questions: [key], updated: asked })]),
  );
  const standsOf = (row: Question): Stands => {
    const { given: more, atWork, pressed } = states[names[questions.findIndex(({ key }) => key === row.key)]];
    if (pressed) return { reach: pressed };
    const words = { key: row.key, asked: row.asked, said: 'Why red?', choice: null, words: null, to: null };
    const given: Given | undefined = more && { ...words, at: at(1), due: Date.parse(at(1)), state: 'sent', ...more };
    return { given, reach: reaches.reachIn(workOf({ people }), row, given, atWork) };
  };
  return { questions, boards: { questions, purposes }, standsOf };
}
const idsIn = (texts: string[]) => texts.filter(text => /^Q\d+$/.test(text));
const numberIn = (texts: string[], word: string) =>
  Number(texts.find(text => text.startsWith(`${word} `))?.split(' ')[1] ?? 0);

test('whatever state his questions are in, each open one stands in one of the two groups, and their numbers skip pending rows', async () => {
  // The panel shows one agent; every second question is another one's.
  const mine = { kind: 'mine', whose: { id: agent } } as unknown as Place;
  const [every, one] = [await rowsOf([]), await rowsOf([], mine)];
  const check = (names: string[], still: boolean, told: string) => {
    const { questions, boards, standsOf } = recordsOf(names);
    const open = questions.filter((_, at) => states[names[at]].counts).map(({ id }) => id);
    const over = questions.filter(({ id }) => !open.includes(id)).map(({ id }) => id);
    every.become(boards, standsOf);
    const page = every.page(still);
    const counted = (rows: Question[]) =>
      rows.filter(q => open.includes(q.id) && reaches.isHis(reaches.standingOf(q, { rest: undefined, ...standsOf(q) })))
        .length;
    assert.equal(numberIn(page, 'waiting'), counted(questions), `${told}: the number of all`);
    assert.deepEqual(idsIn(every('AsksView')).sort(), open, `${told}: the list of all`);
    assert.equal(numberIn(page, 'asksAll'), 0, `${told}: the way to the list`);
    assert.deepEqual(idsIn(page).sort(), open, `${told}: the card`);
    assert.deepEqual(
      every
        .round()
        .sent.map(({ id }) => id)
        .sort(),
      over,
      `${told}: what he answered`,
    );
    const work = every.states(every.asked());
    const his = names.filter(name => !states[name].settled).length;
    assert.equal(
      work.filter(state => state === 'his' || state === 'lost').length,
      his,
      `${told}: the work that is his`,
    );

    const [own] = [0, 1].map(turn => questions.filter((_, at) => at % 2 === turn && open.includes(`Q${at + 1}`)));
    const asked = questions.map((row, at) =>
      at % 2 ? { ...row, by: row.by === agent ? other : row.by } : { ...row, by: agent },
    );
    one.become({ ...boards, questions: asked }, standsOf);
    const held = one.page(still);
    assert.equal(numberIn(held, 'waiting'), counted(own), `${told}: its own`);
    assert.equal(numberIn(held, 'otherAgents'), 0, `${told}: those of others`);
    assert.deepEqual(idsIn(one('AsksView')).sort(), open, `${told}: the list with both`);

    questions.slice(0, 2).forEach(row => {
      assert.equal(every.head(row), `lineQuestion · ${row.id}`, `${told}: the bar`);
      const way = every('WaitingView', { question: row }).find(text => text.startsWith('asksAll'));
      const beside = open.some(id => id !== row.id);
      assert.equal(way, beside ? `asksAll ${open.length}` : undefined, `${told}: over ${row.id}`);
    });
  };
  const names = Object.keys(states);
  for (let many = 0; many <= 6; many++)
    for (const before of names)
      for (const now of names) {
        const mixed = Array.from({ length: many }, (_, at) => (at % 2 ? before : now));
        check(mixed, false, `${many} ${before}, ${now}`);
        const old = Math.ceil(many / 2);
        check([], false, 'nothing');
        check(Array(old).fill(before), true, `${old} ${before}`);
        check(mixed, true, `${old} ${before}, then ${many} with ${now}, while he looks`);
      }
});

test('one he took away leaves the number and the list at once, whatever state it is in, and its work waits for its agent', async () => {
  for (const name of Object.keys(states).filter(name => !states[name].settled)) {
    const shown = await rowsOf([]);
    const { boards, standsOf } = recordsOf([name, 'open']);
    shown.become(boards, standsOf);
    for (const still of [false, true]) {
      assert.equal(numberIn(shown.page(still), 'waiting'), 2, name);
      shown.take('Q1');
      const page = shown.page(still);
      assert.deepEqual([numberIn(page, 'waiting'), idsIn(page), idsIn(shown('AsksView'))], [1, ['Q2'], ['Q2']], name);
      assert.deepEqual(shown.states(shown.asked()).sort(), ['dropped', 'his'], name);
      if (!still) shown.leave('Q1');
    }
  }
});

test('one that comes while he looks stands last in its group, so that no row moves', async () => {
  const [mine, others] = [question({ id: 'Q1', key: 'shed#Q1' }), question({ id: 'Q2', key: 'roof#Q2', by: other })];
  const place = { kind: 'mine', whose: { id: agent } } as unknown as Place;
  const shown = await rowsOf([mine, others], place);
  shown.page(true);
  const early = question({ id: 'Q3', key: 'shed#Q3', asked: at(-60) });
  shown.become({ questions: [early, mine, others] }, () => ({ reach: 'open' }));
  shown.page(true);
  const heads = shown('AsksView').filter(text => /^(Q\d|askedByName.*|otherAgents.*)$/.test(text));
  assert.deepEqual(heads, ['askedByName painter 2', 'Q1', 'Q3', 'otherAgents 1', 'Q2'], 'the page says who asked');
  const work = { kind: 'work', unit: { kind: 'purpose', row: purposeOf('gate', []) } } as unknown as Place;
  const alone = await rowsOf([mine], work);
  assert.deepEqual(alone.page(), []);
});

test('each receipt leaves independently, even under a stationary pointer', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const four = ['Q1', 'Q2', 'Q3', 'Q4'].map(id => question({ id, key: `shed#${id}` }));
  const shown = await rowsOf([]);
  const over = { current: true };
  const idsAfter = (sent: string[], counts: string[]) => {
    shown.count(...counts);
    shown.become({ questions: four }, ({ id }) => ({
      reach: sent.includes(id) ? 'sent' : counts.includes(id) ? 'held' : 'open',
    }));
    return idsIn(shown.page(false, over));
  };
  const all = ['Q1', 'Q2', 'Q3', 'Q4'];
  assert.deepEqual(idsAfter([], ['Q1', 'Q2', 'Q3']), all);
  assert.deepEqual(idsAfter(['Q1'], ['Q2', 'Q3']), all);
  assert.deepEqual(idsAfter(['Q1', 'Q2', 'Q3'], []), all);
  t.mock.timers.tick(1200);
  assert.deepEqual(idsAfter(['Q1', 'Q2', 'Q3'], []), ['Q4']);
});

test('the section leaves out another agent’s stop even when no question waits', async () => {
  const shown = await rowsOf([]);
  shown.stuck.others.push({ id: 'far' });
  assert.equal(numberIn(shown.page(), 'otherAgents'), 0);
});

test('the pane and pill count the open conversation and its workers and group their questions together', async () => {
  const { blocksOf, stopsOf } = await import('../client/work/halts.ts');
  const { pillOf } = await import('../client/work/pill-says.ts');
  const maker = (parent: string) => ({ parent, name: null, created: null, task: null, ticket: null });
  const agents = {
    helper: maker(agent),
    oven: maker('helper'),
    far: maker(other),
    loop: maker('far'),
    [other]: maker('loop'),
  };
  const tickets = ['T1', 'T2'].map(id => loneOf(id, 'stuck', { by: agent }));
  tickets.push(loneOf('T3', 'working', { by: 'oven' }));
  const questions = ['helper', 'oven', 'far'].map((by, i) => question({ by, id: `Q${i}`, key: `shed#Q${i}` }));
  const boards = { agents, tickets, questions };
  const work = workOf(boards);
  const stopped = ['helper', 'oven', 'far', 'alone'].map(id => ({
    id,
    name: id,
    workspaceId: workspace,
    why: 'permission' as const,
    since: at(1),
  }));
  const asked = stopsOf(work, stopped);
  for (const [open, off, count] of [
    [agent, false, 4],
    [agent, true, 6],
    ['missing', false, 0],
  ] as const) {
    const place = view.placeOf(whose.whoseOf(work, open), off);
    const pieces = view.piecesOf(work, place, { ...asked, asks: new Set() });
    const blocks = blocksOf(place, asked.agents, view.groupedBy(work, pieces).open);
    const first = blocks.agents[0];
    const piece = blocks.pieces[0]?.unit;
    const pill = pillOf(sayIn(true), {
      blocks: {
        pieces: blocks.pieces.length,
        stops: blocks.agents.length,
        work: piece && { id: piece.id, name: piece.row.title },
        agent: first && { id: first.id, name: first.id, why: first.why, here: first.id === open },
      },
      questions: { mine: [], others: [] },
      needs: [],
    });
    const shown = await rowsOf(questions, place, { reach: 'open' }, boards);
    Object.assign(shown.stuck, blocks);
    const page = shown.page();
    const mine = place.kind === 'mine';
    assert.equal(blocks.count, count);
    assert.equal(pill?.count ?? 0, blocks.agents.length);
    if (piece) assert.ok(pill?.says.includes(`${blocks.pieces.length} 件卡住`));
    assert.deepEqual(
      page.filter(line => line.startsWith('stopped ')),
      blocks.agents.map(row => `stopped ${row.id}`),
    );
    assert.equal(numberIn(page, 'otherAgents'), 0);
    assert.deepEqual(
      shown
        .round()
        .waits.map(row => row.by)
        .sort(),
      open === 'missing' ? [] : mine ? ['helper', 'oven'] : ['far', 'helper', 'oven'],
    );
  }
});

test('the pane, pill, conversation card and question turns put a stopped piece before the most steps freed', async () => {
  const { pillOf } = await import('../client/work/pill-says.ts');
  const old = question({ asked: at(1) });
  const many = question({ id: 'Q2', key: 'project:w#Q2', asked: at(2), holds: [{ id: 'T1', title: 'Water' }] });
  const stop = question({ board: 'garden', id: 'Q3', key: 'garden#Q3', asked: at(3) });
  const questions = [old, many, stop];
  const step = stepOf('waiting', { questions: [old.key, many.key] });
  const purposes = [
    purposeOf('garden', [stepOf('waiting', { questions: [stop.key] })]),
    purposeOf('project:w', [step, stepOf('working', { id: 'T2' })]),
  ];
  const shown = await rowsOf(questions, everywhere, { reach: 'open' }, { purposes });
  const pane = idsIn(shown.page());
  const mine = shown.round().waits.map(q => ({ ...q, title: q.title ?? '' }));
  const pill = pillOf(sayIn(true), { blocks: { stops: 0, pieces: 0 }, needs: [], questions: { mine, others: [] } });
  const order = [stop.id, many.id, old.id];
  assert.deepEqual(shown.asked().rowsOf([step]), [many, old]);
  assert.deepEqual(
    { pane, pill: pill?.to.id, card: shown.card().map(q => q.id), turns: shown.beside(many), next: shown.after(stop) },
    { pane: order, pill: stop.key, card: order, turns: order, next: many.id },
  );
  const outside = await rowsOf(questions, { kind: 'all', missing: true }, { reach: 'open' }, { purposes });
  outside.page();
  assert.deepEqual(
    outside.round().others.map(q => q.id),
    order,
  );
});

test('an agent without a known piece follows older questions', async () => {
  const shown = await rowsOf([row, twin]);
  const leads = () => shown.page().includes('first: answerOne Q41');
  assert.equal(leads(), true);
  shown.stuck.others.push({ id: 'far' });
  assert.deepEqual([leads(), shown.page().includes('stopped far')], [true, false]);
  for (const kind of ['agents', 'pieces'] as const) {
    shown.stuck[kind].push({ id: 'near', since: at(2) } as { id: string });
    assert.equal(leads(), true, kind);
    assert.equal(numberIn(shown.page(), 'waiting'), kind === 'agents' ? 3 : 2, 'count actionable rows');
    shown.stuck[kind].pop();
  }
});

test('it calls him for as long as a question waits, and not for the row of one he answered', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const one = question({ id: 'Q1', key: 'shed#Q1' });
  const shown = await rowsOf([one]);
  const calls = () => shown.page(false, { current: true }).includes('waiting 1');
  assert.equal(calls(), true);
  shown.count('Q1');
  shown.become({ questions: [one] }, () => ({ reach: 'held' }));
  assert.equal(calls(), false, 'it counts down');
  shown.count();
  shown.become({ questions: [{ ...one, waits: false }] }, () => ({ reach: 'sent' }));
  const page = shown.page(false, { current: true });
  assert.deepEqual([page.includes('Q1'), page.includes('waiting 1')], [true, false]);
  const offers = (question: Question) => shown('WaitingRow', { question }).includes('answerOne Q1');
  assert.equal(offers({ ...one, waits: false }), false, 'it is on record');
  shown.become({ questions: [one] }, () => ({ reach: 'sent' }));
  assert.equal(offers(one), false, 'it went out');
  shown.become({ questions: [one] }, () => ({ reach: 'failed' }));
  assert.deepEqual([calls(), offers(one)], [true, true], 'it did not arrive');
});

test('a row says that an answer went out also when its reader is gone since', async () => {
  for (const [state, told] of [
    ['sent', 'sentGone'],
    ['gone', 'nobodyGot'],
  ] as const) {
    const given = { said: 'Dark red', choice: 'A', words: null, state } as Given;
    const rows = await rowsOf([row], everywhere, { reach: 'nobody', given });
    const shown = rows('WaitingRow', { question: row });
    assert.deepEqual(
      shown.filter(part => ['sentGone', 'nobodyGot'].includes(part)),
      [told],
    );
  }
});

test('while the list of agents cannot be read, what he sent is told as sent and nobody is told to be gone', async () => {
  const given = { key: row.key, asked: row.asked, said: 'Dark red', choice: 'A', words: null, to: null } as const;
  const sent: Given = { ...given, at: at(1), due: Date.parse(at(1)), state: 'sent' };
  for (const [agents_read, reach, gone] of [
    [true, 'nobody', ['sentGone', 'askedGone', 'backGone']],
    [false, 'sent', []],
  ] as const) {
    const there = { people: {}, agents_read };
    assert.equal(reaches.reachIn(workOf({ questions: [row], ...there }), row, sent), reach);
    const rows = await rowsOf([row], everywhere, { reach, given: sent }, there);
    const shown = [...rows('WaitingRow', { question: row }), ...rows('WaitingView', { question: row })];
    assert.deepEqual([...new Set(shown.filter(part => /Gone|nobody|ByNobody/.test(part)))].sort(), [...gone].sort());
    if (!agents_read) assert.ok(shown.includes('agentsUnread'));
  }
  const boards = { agents: {}, agents_read: false };
  assert.equal(mayFollow(boards, row, sent), false, 'that one may still get it');
  assert.equal(mayFollow({ ...boards, agents_read: true }, row, sent), true);
});

test('one he handed an answer to is there while it is open, also when no row of a board names it any more', async () => {
  const given = { key: row.key, asked: row.asked, said: 'Dark red', choice: 'A', words: null, to: other } as const;
  const sent: Given = { ...given, at: at(1), due: Date.parse(at(1)), state: 'sent' };
  const made = { name: null, created: null, parent: null, task: null, ticket: null };
  for (const [agents, reach, gone] of [
    [{ [other]: made }, 'sent', false],
    [{}, 'nobody', true],
  ] as const) {
    const there = { people: {}, agents };
    const now = workOf({ questions: [row], ...there });
    assert.equal(reaches.reachIn(now, row, sent), reach);
    const rows = await rowsOf([row], everywhere, { reach, given: sent }, there);
    const shown = [...rows('WaitingRow', { question: row }), ...rows('WaitingView', { question: row })];
    assert.deepEqual([shown.includes('sentGone'), shown.includes('backGone')], [gone, gone]);
    assert.equal(mayFollow(now.boards, row, sent), gone, 'a second one gets it only when the first is gone');
  }
});

test('a read that does not say whether it has every open agent calls nobody gone', () => {
  const given = { key: row.key, asked: row.asked, said: 'Dark red', choice: 'A', words: null, to: null } as const;
  const sent: Given = { ...given, at: at(1), due: Date.parse(at(1)), state: 'sent' };
  const { agents_read, ...older } = workOf({ questions: [row] }).boards;
  const now = work.parse({ ...workOf(), boards: older });
  assert.deepEqual([reaches.reachIn(now, row, sent), whose.isGone(now, row)], ['sent', false]);
  assert.equal(mayFollow(now.boards, row, sent), false);
});

test('a row says what was answered elsewhere, and only without an answer that there is none', async () => {
  for (const [answer, told] of [
    [{ choice: 'A', words: null }, 'youSaid Dark red'],
    [{ choice: null, words: 'Ask\nagain' }, 'youSaid Ask'],
    [{ choice: null, words: null }, 'youAnswered'],
    [null, 'answeredNever'],
  ] as const) {
    const over = { ...row, waits: false, answer: answer && { ...answer, by: agent, at: at(2) } };
    const shown = (await rowsOf([over]))('WaitingRow', { question: over });
    assert.deepEqual(
      shown.filter(text => /^(you|answered)/.test(text)),
      [told],
    );
  }
});

test('a row that stays after it counted down says what the newest read says of its question', async () => {
  const { questions, boards, standsOf: sent } = recordsOf(['an option']);
  const shown = await rowsOf([]);
  shown.become(boards, recordsOf(['held']).standsOf);
  shown.count('Q1');
  shown.page();
  const answer = { choice: 'A', words: null, by: agent, at: at(2) };
  const over = { ...questions[0], waits: false, answer };
  const given = sent(questions[0]).given;
  const reach = (row: Question): Stands => ({ given, reach: reaches.reachIn(workOf(), row, given) });
  // The agent noted his answer and left.
  shown.become({ questions: [over], people: {} }, reach);
  shown.count();
  const page = shown.page();
  assert.deepEqual(
    [page.includes('Q1'), page.includes('youSaid Why red?'), page.includes('sentGone')],
    [true, true, false],
  );
});

test('where his own words did not arrive and the question was answered elsewhere, its row says both', async () => {
  const answer = { choice: null, words: 'Dark red', by: agent, at: at(2) };
  for (const [over, told] of [
    [{ ...row, waits: false, answer }, 'youSaid Dark red'],
    [{ ...row, waits: false, answer: null }, 'answeredNever'],
  ] as const) {
    const rows = await rowsOf([over], everywhere, { reach: 'failed' });
    const shown = rows('WaitingRow', { question: over });
    assert.deepEqual(
      shown.filter(text => /^(missed|you|answered)/.test(text)),
      ['missedRow', told],
    );
  }
});

test('an answer of which nobody knows whether it arrived keeps its question and its work his, and cannot be sent again', async () => {
  const { questions, boards, standsOf } = recordsOf(['an option, nobody knows', 'open']);
  const shown = await rowsOf([]);
  shown.become(boards, standsOf);
  const page = shown.page();
  assert.ok(page.includes('waiting 2'));
  const line = shown('WaitingRow', { question: questions[0] });
  assert.deepEqual([line.includes('unsureRow'), line.includes('answerOne Q1')], [true, false]);
  assert.ok(page.includes('first: answerOne Q2'), 'he begins with one he can answer');
  assert.deepEqual(shown.states(shown.asked()), ['his', 'his']);
  assert.deepEqual([shown.beside(questions[1]), shown.after(questions[1])], [['Q1', 'Q2'], undefined]);
});

test('a question he saw open stays for as long as its board cannot be read, and leaves once a read says that it is over', async () => {
  const [one, two] = ['Q1', 'Q2'].map(id => question({ id, key: `shed#${id}`, board: 'shed' }));
  const open = () => ({ reach: 'open' }) as const;
  const gap = ['Progress, /project: unreadable'];
  for (const still of [false, true]) {
    const shown = await rowsOf([]);
    const seen = (questions: Question[], failed?: string[]) => {
      shown.become({ questions }, open, failed);
      const page = shown.page(still);
      return [numberIn(page, 'waiting'), ...idsIn(shown('AsksView'))];
    };
    assert.deepEqual(seen([one]), [1, 'Q1']);
    assert.deepEqual(seen([], gap), [1, 'Q1']);
    assert.deepEqual(seen([], gap), [1, 'Q1'], 'also at the next read');
    assert.ok(shown.asked().asks.has(one.key));
    assert.deepEqual(seen([two], ['Progress, /roof: unreadable']), [1, 'Q2'], 'another place could not be read');
    assert.deepEqual(seen([]), [0]);
    assert.deepEqual(seen([one, two]), [2, 'Q1', 'Q2']);
    assert.deepEqual(seen([{ ...one, waits: false }, two], gap), [1, 'Q2']);
  }
});

test('a question whose board is gone leaves, also while another place cannot be read', async () => {
  const [one, two] = ['shed', 'roof'].map(board =>
    question({ id: board === 'shed' ? 'Q1' : 'Q2', key: `${board}#Q`, board, folder: `/${board}` }),
  );
  const kept = async (failed: string[]) => {
    const shown = await rowsOf([]);
    const page = () => [numberIn(shown.page(), 'waiting'), ...idsIn(shown('AsksView')).sort()];
    shown.become({ questions: [one, two], runs: { shed: at(0), roof: at(0) } }, () => ({ reach: 'open' }));
    assert.deepEqual(page(), [2, 'Q1', 'Q2']);
    shown.become({ questions: [two], runs: { roof: at(0) } }, () => ({ reach: 'open' }), failed);
    return page();
  };
  const cut = '1 lines left out, line 3: JSONDecodeError';
  assert.deepEqual(await kept([`Progress, /roof: ${cut}`]), [1, 'Q2']);
  assert.deepEqual(await kept([`/roof, ${workspace}, Q9: line 3: no usable \`options\``]), [1, 'Q2']);
  assert.deepEqual(await kept([`/shed, another: KeyError: 'run'`]), [1, 'Q2'], 'another board of its folder');
  for (const why of [`Progress, /shed: ${cut}`, `/shed, ${workspace}: KeyError: 'run'`])
    assert.deepEqual(await kept([why]), [2, 'Q1', 'Q2'], why);
});

test('a damaged line keeps the question it asked, and one too broken to name it only while it is new and nothing settled it', async () => {
  const [one, two] = ['Q1', 'Q2'].map((id, minute) =>
    question({ id, key: `shed#${id}`, board: 'shed', asked: at(minute + 10) }),
  );
  const lines = (count: number, why: string) => `Progress, /project: ${count} lines left out, ${why}`;
  const options = lines(1, 'line 34: ValueError: no usable `options`');
  const cut = lines(1, 'line 34: JSONDecodeError: Expecting value');
  const named = `/project, ${workspace}, Q1: line 34: ValueError: no usable \`options\``;
  type Boards = Parameters<typeof workOf>[0];
  // What stands there at the end of these reads, when Q1 stood there at the first.
  const after = async (...reads: [Boards, string[]?][]) => {
    const shown = await rowsOf([]);
    for (const [boards, failed] of reads) {
      shown.become({ runs: { shed: at(0) }, ...boards }, () => ({ reach: 'open' }), failed);
      shown.page();
    }
    return idsIn(shown('AsksView'));
  };
  const [both, left] = [{ questions: [one, two] }, { questions: [two] }];
  assert.deepEqual(await after([both], [left, [options]]), ['Q1', 'Q2'], 'by an older reader, which names nothing');
  assert.deepEqual(await after([both, [options]], [left, [options, named]]), ['Q1', 'Q2'], 'its line is named');
  assert.deepEqual(await after([both], [left, [cut]], [left, [cut]]), ['Q1', 'Q2'], 'also at the next read');
  assert.deepEqual(await after([both, [cut]], [left, [cut]]), ['Q2'], 'an old one, and it was taken back');
  assert.deepEqual(await after([both], [{ ...left, closed: [one.key] }, [cut]]), ['Q2'], 'the record settles it');
  const run = { questions: [], runs: { shed: at(20) } };
  assert.deepEqual(await after([both], [run, [cut]]), [], 'a new run');
  const other = named.replace(workspace, 'another');
  assert.deepEqual(await after([both], [left, [other]]), ['Q2'], 'the same number on another board');
});

test('the strip of an answer that went wrong says beside it what the record holds', async () => {
  const answer = { choice: 'B', words: null, by: agent, at: at(2) };
  const over = { ...row, waits: false, answer };
  const shown = await rowsOf([over], everywhere, { reach: 'failed' });
  const said = (question: Question) =>
    shown('AnswerRow', { question }).filter(text => /^(missed|unsure|you|answered)/.test(text));
  shown.lose(true);
  assert.deepEqual(said(over), ['missedRow', 'youSaid Light red']);
  assert.deepEqual(said({ ...over, answer: null }), ['missedRow', 'answeredNever']);
  assert.deepEqual(said(row), ['missedRow']);
  shown.lose(false);
  const given = { said: 'Dark red', choice: 'A', words: null, state: 'sent', unsure: true } as Given;
  shown.become({ questions: [over] }, () => ({ reach: 'otherwise', given }));
  assert.deepEqual(said(over), ['unsureRow', 'youSaid Light red']);
  const line = shown('WaitingRow', { question: over }).filter(text => /^(unsure|youSaid)/.test(text));
  assert.deepEqual(line, ['unsureRow', 'youSaid Light red']);
});

test('a row that stays says the answer the record holds, also when the line that asked it is damaged', async () => {
  const answer = { choice: 'B', words: 'the matt one', by: agent, at: at(2) };
  for (const [given, told] of [
    [answer, 'youSaid Light red'],
    [null, 'answeredNever'],
  ] as const) {
    const [one] = recordsOf(['open']).questions;
    const shown = await rowsOf([]);
    shown.become({ questions: [one] }, () => ({ reach: 'held' }));
    shown.count('Q1');
    shown.page();
    const failed = [`Progress, ${one.folder}: 1 lines left out, line 3: ValueError`];
    shown.become(
      { closed: [one.key], answered: given ? { [one.key]: { ...given, since: one.asked } } : {} },
      () => ({ reach: 'failed' }),
      failed,
    );
    shown.count();
    const page = shown.page();
    const said = page.filter(text => /^(missed|youSaid|answered)/.test(text));
    assert.deepEqual([page.includes('Q1'), said], [true, ['missedRow', told]]);
  }
});

test('an answer to another question of the same number is not said on the row that stays', async () => {
  const [one] = recordsOf(['open']).questions;
  const minute = (Date.parse(one.asked) - Date.parse(at(0))) / 60_000;
  const answer = { choice: null, words: 'A steel handle', by: agent };
  for (const [since, given] of [
    [minute + 1, minute + 2],
    [minute - 2, minute - 1],
  ]) {
    const shown = await rowsOf([]);
    shown.become({ questions: [one] }, () => ({ reach: 'held' }));
    shown.count('Q1');
    shown.page();
    const receipt = { ...answer, at: at(given), since: at(since) };
    shown.become({ closed: [one.key], answered: { [one.key]: receipt } }, () => ({ reach: 'failed' }));
    shown.count();
    const said = shown.page().filter(text => /^(missed|youSaid|answered)/.test(text));
    assert.deepEqual(said, ['missedRow', 'answeredNever']);
  }
});

test('no way leads to a question that the board closed while its row still stands there', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const [one, two, three] = ['Q1', 'Q2', 'Q3'].map(id => question({ id, key: `shed#${id}` }));
  const shown = await rowsOf([]);
  shown.count('Q2');
  shown.become({ questions: [one, two, three] }, ({ id }) => ({ reach: id === 'Q2' ? 'held' : 'open' }));
  shown.page();
  shown.count();
  // He took his answer back, and the board got one from elsewhere.
  const over = { ...two, waits: false, answer: { choice: 'A', words: null, by: agent, at: at(2) } };
  shown.become({ questions: [one, over, three] }, () => ({ reach: 'open' }));
  assert.deepEqual(idsIn(shown.page()), ['Q1', 'Q2', 'Q3'], 'it keeps its place until the rows fold');
  assert.deepEqual([shown.beside(one), shown.after(one), shown.after(three)], [['Q1', 'Q3'], 'Q3', 'Q1']);
  shown.become({ questions: [one, over] }, () => ({ reach: 'open' }));
  shown.page();
  const ways = shown('WaitingView', { question: one }).filter(text => text.startsWith('asksAll'));
  assert.deepEqual(ways, [], 'no other one waits');
});

test('only what he can take back keeps the finished rows standing', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const [one, two] = ['Q1', 'Q2'].map(id => question({ id, key: `shed#${id}` }));
  const shown = await rowsOf([]);
  const idsAfter = (first: reaches.Reach, second: reaches.Reach, ...counts: string[]) => {
    shown.count(...counts);
    shown.become({ questions: [one, two] }, ({ id }) => ({ reach: id === 'Q1' ? first : second }));
    return idsIn(shown.page());
  };
  assert.deepEqual(idsAfter('held', 'open', 'Q1'), ['Q1', 'Q2']);
  assert.deepEqual(idsAfter('sent', 'unheard', 'Q2 unheard'), ['Q1', 'Q2']);
  t.mock.timers.tick(1200);
  assert.deepEqual(idsAfter('sent', 'unheard', 'Q2 unheard'), ['Q2']);
});

test('a resting question leaves the count, the pill and both turns, stays in its own section and returns on time', async t => {
  const { restOf } = await import('../shared/resting.ts');
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(at(60)) });
  const first = question({ key: 'shed#Q50', id: 'Q50', asked: at(-1) });
  const last = question({ key: 'shed#Q52', id: 'Q52', asked: at(1) });
  const purposes = [purposeOf('shed', [stepOf('waiting', { questions: [row.key] })])];
  const shown = await rowsOf([]);
  const until = Date.parse(at(120));
  const due = Date.now() + answers.holdFor;
  const state = () => restOf({ ...row, until, due }, moment => moment - Date.now());
  shown.become({ questions: [first, row, last], purposes }, q => ({
    reach: 'open',
    rest: q === row ? state() : undefined,
  }));
  const initial = shown.arrivalOf(row);
  assert.ok(shown.page().includes('counting down'));
  t.mock.timers.tick(answers.holdFor);
  const page = shown.page();
  assert.ok(page.includes('waiting 2') && page.includes('later 1'));
  assert.ok(!page.includes(row.id));
  assert.deepEqual([...shown.asked().asks], [first.key, last.key]);
  assert.deepEqual(shown.states(shown.asked()), ['resting']);
  assert.deepEqual(shown.asked().rowsOf(purposes[0].steps), [row], 'still answerable on the waiting step');
  assert.deepEqual(shown.beside(last), [first.id, last.id]);
  assert.equal(shown.after(first), last.id);
  assert.ok(shown('AsksView').includes('putOffList 1'));
  assert.ok(shown('AsksView').includes('answerOne Q41'));
  assert.ok(shown.round().sent.includes(row), 'timeline');
  t.mock.timers.setTime(until);
  const returned = shown.page();
  assert.notEqual(shown.arrivalOf(row, state()), initial);
  assert.ok(returned.includes('waiting 3') && returned.includes('backSince today 13:00'));
  assert.deepEqual(shown.states(shown.asked()), ['his']);
  assert.equal(shown.after(first), row.id);
});

test('a deadline cannot bring back a question that was taken away, answered or lost its board', async t => {
  const { restOf } = await import('../shared/resting.ts');
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(at(60)) });
  const answer = { choice: 'A', words: null, since: row.asked, at: at(62), by: agent };
  const damaged = [`${row.folder}, ${row.workspace}, ${row.id}: line 4: no usable options`];
  for (const reason of ['away', 'board gone', 'answered', 'put back after answer']) {
    const until = Date.now() + 3600000;
    const shown = await rowsOf([]);
    const read = () => ({ reach: 'open' as const, rest: restOf({ ...row, until }, at => at - Date.now()) });
    shown.become({ questions: [row] }, read);
    assert.ok(shown.page().includes('later 1'));
    if (reason === 'away' || reason === 'put back after answer') {
      shown.take(row.id);
      assert.ok(!shown.page().includes('later 1'));
    }
    if (reason === 'board gone') {
      shown.become({}, read, [`Progress, ${row.folder}: unreadable`]);
      assert.ok(shown.page().includes('later 1'), 'a failed read alone does not withdraw the question');
      shown.become({}, read, ['Progress, /other: unreadable']);
    }
    if (reason === 'answered' || reason === 'put back after answer') {
      shown.become({ closed: [row.key], answered: { [row.key]: answer } }, read, damaged);
      shown.leave(row.id);
    }
    const absent = () => {
      const page = shown.page();
      assert.ok(!page.includes('later 1') && !page.includes('waiting 0'), reason);
      assert.deepEqual(idsIn(shown('AsksView')), [], reason);
      assert.equal(shown.asked().asks.size, 0, reason);
    };
    absent();
    t.mock.timers.setTime(until + 1);
    absent();
  }
});

test('the clearing button appears only beside a supplement and keeps his words', async () => {
  const { box } = await rowsOf([row]);
  assert.ok(!box(row, 'A', '').beside);
  for (const words of ['Two coats', 'One']) {
    const clear = box(row, 'A', words).beside;
    assert.equal(clear?.props.short, 'unpick A');
    clear.props.onPress();
    const plain = box(row);
    assert.ok(!plain.beside);
    assert.equal(plain.send, undefined, 'Enter never decides between asking and answering');
    assert.equal(plain.label, 'wordsYours');
    const withoutAgent = box({ ...row, by: null }, '', words);
    assert.equal(!!withoutAgent.send, !!words);
    assert.equal(withoutAgent.label, 'wordsOwn own');
  }
  assert.ok(!box(row, model.inOwnWords, '').beside);
});

for (const provider of ['claude', 'codex']) {
  test(`approving a permission during the same ${provider} turn never marks queued words as read`, async t => {
    const shown = await rowsOf([row]);
    const since = Date.parse(at(5));
    t.mock.timers.enable({ apis: ['Date'], now: since });
    const pendingPermissions = [{}];
    const sent: unknown[] = [];
    const ref = {
      current: () => ({ provider }),
      refresh: async () => true,
      status: 'running',
      activeTurn: { startedAt: at(1) },
      pendingPermissions,
      send: async (_text: string, options: unknown) => sent.push(options),
    };
    const paseo = { agents: { ref: () => ref } } as unknown as Paseo;
    const given: Given = {
      key: row.key,
      asked: row.asked,
      at: at(5),
      due: since,
      state: 'sent',
      said: 'Why red?',
      choice: null,
      words: null,
      to: null,
    };
    const status = async () => {
      const activity = await isAtWork(paseo, agent, since);
      const reach = reaches.reachOf(row, given, true, !!activity);
      shown.become({ questions: [row] }, () => ({ given, activity, reach }));
      return shown('WaitingRow', { question: row });
    };
    await tell(paseo.agents.ref(agent), given.said);
    assert.deepEqual(sent, [{ activeTurnBehavior: 'queue' }]);
    assert.ok(!(await status()).includes('agentQueued'));
    pendingPermissions.pop();
    const approved = await status();
    assert.ok(approved.includes('agentQueued'));
  });
}

test('the row says the agent is at work in both languages for a turn already under way', async () => {
  const shown = await rowsOf([row]);
  const word = (activity: Stands['activity']) => {
    shown.become({ questions: [row] }, () => ({ reach: 'asking', activity }));
    return shown('WaitingRow', { question: row });
  };
  const queued = word('queued');
  assert.ok(queued.includes('agentQueued'));
  assert.deepEqual(word(true), queued);
  assert.ok(word('checking').includes('sent'));
  assert.deepEqual(
    [sayIn(true)('agentQueued'), sayIn(false)('agentQueued')],
    ['送出了，代理還在忙', 'Sent, the agent is at work'],
  );
});

test('on a step or piece only the first waiting question leads, even after a resting one', async () => {
  const next = question({ key: 'shed#Q52', id: 'Q52' });
  const shown = await rowsOf([]);
  shown.become({ questions: [row, next] }, q => ({
    reach: 'open',
    rest: q === row ? { state: 'rests', until: Date.parse(at(120)) } : undefined,
  }));
  const block = shown('AskBlock', { questions: [row, next] });
  assert.ok(block.includes('answerOne Q41') && block.includes('first: answerOne Q52'));
  assert.ok(shown('AskBlock', { questions: [row] }).includes('answerOne Q41'));
});

test('a returned question shows both its return time and his unfinished draft', async () => {
  const shown = await rowsOf([row], everywhere, { reach: 'open', rest: { state: 'back', until: Date.parse(at(60)) } });
  shown.box(row, '', 'blue');
  const line = shown('WaitingRow', { question: row });
  assert.ok(line.includes('halfWritten') && line.some(bit => bit.startsWith('backSince')));
});

test('a failed undo reaching the list after countdown stays beside the right resting question', async () => {
  const shown = await rowsOf([row, twin], everywhere, {
    reach: 'open',
    rest: { state: 'rests', until: Date.parse(at(120)) },
  });
  shown.failUndo(row);
  assert.ok(shown('WaitingRow', { question: row }).includes(`undoRestFailed ${row.id}`));
  assert.ok(!shown('WaitingRow', { question: twin }).includes(`undoRestFailed ${row.id}`));
});

test('zero questions with two conversations to open explains what still needs attention', async () => {
  const shown = await rowsOf([]);
  shown.stuck.agents.push({ id: 'a' }, { id: 'b' });
  shown.stuck.pieces.push({ id: 'other' });
  assert.equal(numberIn(shown.page(), 'waiting'), 2);
});

test('an explicit ask stays on its row, is never told and calls again on its own reply', async () => {
  const base: Given = {
    kind: 'ask',
    key: row.key,
    asked: row.asked,
    choice: null,
    words: null,
    to: null,
    said: 'Which lasts longer?',
    at: at(1),
    due: 0,
    state: 'sent',
  };
  const shown = await rowsOf([row]);
  for (const given of [{ ...base, state: 'held' as const }, base, { ...base, linked: { at: at(2), answer: 'Red' } }]) {
    const reach = reaches.reachOf(row, given, true, true);
    shown.become({ questions: [row] }, () => ({ given, reach }));
    const page = shown.page();
    assert.ok(page.includes(row.id));
    const state = shown.asked();
    assert.equal(state.told.has(row.key), false);
    assert.equal(state.asks.has(row.key), !!given.linked);
    assert.equal(shown.round().sent.length, 0);
    if (given.state === 'sent') assert.ok(page.includes(given.linked ? 'agentReplied' : 'waitingReply'));
  }
});
test('two explicit buttons share the text but only the answer sends the picked letter', async () => {
  let picked = '';
  let words = 'Which lasts';
  let width = 580;
  let chinese = true;
  const sent: unknown[] = [];
  const { useSending } = (await compiled('waiting.tsx', {
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View' },
    './acts.tsx': { IconButton: 'Button' },
    './model.ts': model,
    './parts.tsx': { useScreen: () => ({ say: sayIn(chinese), width, phone: width === 390 }) },
    './answering.tsx': {
      useAnswering: () => ({
        draftOf: () => words,
        boxOf: () => ({ value: words }),
        pickOf: () => picked,
        give: (_: Question, answer: unknown) => sent.push(answer),
      }),
    },
  })) as typeof import('../client/work/waiting.tsx');
  type Button = {
    props: { look: string; style: { height: number }; onPress: () => void; short: string; word: string };
  };
  const choices = () => {
    const { buttons, enter } = useSending(row, false);
    assert.equal(enter, undefined);
    return (buttons.props as { children: Button[] }).children;
  };
  const plain = choices();
  assert.equal(plain[0].props.look, plain[1].props.look);
  assert.deepEqual(
    plain.map(b => b.props.style.height),
    [38, 38],
  );
  assert.deepEqual(
    plain.map(b => b.props.short),
    ['先問它', '當作回答送出'],
  );
  width = 390;
  assert.equal(choices()[1].props.short, '送出回答');
  assert.equal(choices()[1].props.word, '當作回答送出');
  chinese = false;
  assert.equal(choices()[1].props.short, 'Send answer');
  width = 580;
  assert.equal(choices()[1].props.short, 'Send as answer');
  chinese = true;
  picked = 'A';
  const both = choices();
  assert.equal(both[1].props.short, '送出 A 和補充');
  words += '?';
  for (const b of both) b.props.onPress();
  assert.deepEqual(sent, [
    { words: 'Which lasts?', choice: null, ask: true },
    { words: 'Which lasts?', choice: 'A', change: undefined },
  ]);
  assert.ok(useSending({ ...row, by: null }, false).enter);
  const prior = { at: at(0), choice: 'A', said: 'Red', words: null };
  assert.equal(useSending(row, false, undefined, prior).enter, undefined);
});

test('a stopped clarification counts again, as does a later response to a previous round', async () => {
  const ask: Given = {
    key: row.key,
    asked: row.asked,
    kind: 'ask',
    choice: null,
    words: null,
    to: null,
    said: 'How much?',
    at: at(2),
    due: Date.parse(at(2)),
    state: 'sent',
  };
  const stopped = reaches.reachOf(row, ask, true, false);
  const shown = await rowsOf([row], everywhere, { given: ask, reach: stopped });
  assert.ok(shown.asked().asks.has(row.key));
  const reply = { ...ask, at: at(1), linked: { at: at(3), answer: 'One' } };
  const later = reaches.lateReply(ask, [reply, ask]);
  assert.equal(later, reply);
  assert.equal(reaches.lateReply(ask, [{ ...reply, linked: { at: at(1), answer: 'Two' } }, ask]), undefined);
  shown.become({ questions: [row] }, () => ({ given: ask, reach: 'back', late: later }));
  assert.ok(shown.page().includes('agentReplied'));
});
test('a correction names the recorded letter only when its step exists', async () => {
  const say = sayIn(false);
  const ticket = loneOf('T1', 'working', { board: row.board, updated: at(4) });
  const work = workOf({ tickets: [ticket] });
  const { ChangeNote } = (await compiled('question-talk.tsx', {
    'react/jsx-runtime': jsx,
    './parts.tsx': { useScreen: () => ({ work, say }), Words: 'Words' },
    './model.ts': model,
  })) as typeof import('../client/work/question-talk.tsx');
  const q = question({ waits: false, answer: { at: at(1), choice: 'B：Light red', words: 'Q1 B', by: agent } });
  const prior = answers.currentAnswer(q)!;
  assert.equal(ChangeNote({ question: q, prior }), null);
  const note = ChangeNote({ question: { ...q, ticket: ticket.id }, prior });
  assert.equal(note?.props.children, say('workSince', { ticket: ticket.id, letter: 'B' }));
});

test('an idle interval before a slow start never calls the person back', () => {
  const ask: Given = {
    kind: 'ask',
    key: row.key,
    asked: row.asked,
    at: at(0),
    due: 0,
    said: 'Soon?',
    to: null,
    choice: null,
    words: null,
    state: 'sent',
  };
  for (const [running, elapsed, his] of [
    [false, 3000, false],
    [true, 12000, false],
    [false, 12000, true],
  ] as const) {
    const reach = reaches.reachOf(row, ask, true, reaches.awaitingReply(running, -elapsed));
    assert.equal(reaches.isHis(reaches.standingOf(row, { reach, given: ask, rest: undefined })), his);
  }
});

test('a registered wait links the exact question even when it has no step', async () => {
  const item = question();
  const rows = await rowsOf([item], everywhere, { reach: 'open' });
  const waits = rows.asked();
  assert.deepEqual(waits.rowsOf([], { question: item.key, asked: item.asked }), [item]);
  assert.deepEqual(waits.rowsOf([], { question: item.key, asked: at(-90) }), []);
});
test('a failed read of deferred questions cannot claim the list is empty', async () => {
  const shown = await rowsOf([]);
  assert.ok(shown('LaterView').includes('asksNone'));
  shown.failRest();
  assert.ok(shown('LaterView').includes('waitingUnknown'));
  assert.ok(!shown('LaterView').includes('asksNone'));
});

test('a stuck step counts from the stop and a finished one keeps its estimate', () => {
  const say = sayIn(true);
  const step = stepOf('stuck', { started: at(0), state_since: at(60), estimate: 60 });
  assert.equal(model.stepTiming(step, at(180), say, true), '卡住 2 小時');
  assert.equal(
    model.stepTiming({ ...step, state: 'done', ended: at(120) }, at(180), say, true),
    '花了 2 小時，原本估 1 小時',
  );
});

test('a question without a ticket or a registered wait makes no claim about work continuing', async () => {
  const shown = await rowsOf([row]);
  const bits = shown.page();
  assert.ok(bits.includes('waited hours 1'));
  assert.ok(!bits.some(line => /questionStops|blocksNothing/.test(line)), bits.join(' '));
});

test('an unresolved ticket gives no reason to call the whole piece blocked or clear', async () => {
  const q = { ...row, ticket: 'T1', ticket_title: 'Gate' };
  const shown = await rowsOf([q]);
  const bits = shown.page();
  assert.ok(!bits.some(line => /questionStops|blocksNothing|Gate/.test(line)));
  assert.ok(bits.includes('waited hours 1'));
});

test('no record means this conversation has nothing waiting even when another has a question', async () => {
  const shown = await rowsOf([twin], { kind: 'all', missing: true });
  const page = shown.page();
  assert.deepEqual(page, []);
  assert.deepEqual(shown.round().waits, []);
});

test('no waiting section or count for an empty queue', async () => {
  assert.deepEqual((await rowsOf([])).page(), []);
});

test('a confirmed answer shows its receipt before the row leaves', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const shown = await rowsOf([row], everywhere, { reach: 'held' });
  shown.count(row.id);
  shown.page();
  shown.count();
  const sent = recordsOf(['an option']);
  shown.become({ questions: [row] }, () => sent.standsOf(sent.questions[0]));
  const page = shown.page();
  assert.ok(page.includes('answerSent'), JSON.stringify(page));
});

test('a slow delivery cannot give a sent receipt while the host is sending it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const shown = await rowsOf([]);
  const held = recordsOf(['held']);
  shown.become(held.boards, held.standsOf);
  shown.count('Q1');
  shown.page();
  shown.count();
  const sent = recordsOf(['an option']);
  shown.become(sent.boards, q => ({ reach: 'sent', given: { ...sent.standsOf(q).given!, state: 'sending' } }));
  const page = shown.page();
  assert.ok(page.includes('Q1') && !page.includes('answerSent'));
  assert.ok(page.includes('going'), JSON.stringify(page));
  t.mock.timers.tick(10_000);
  assert.ok(shown.page().includes('Q1'));
  shown.become(sent.boards, sent.standsOf);
  assert.ok(shown.page().includes('answerSent'));
  t.mock.timers.tick(1200);
  assert.deepEqual(shown.page(), []);
});

for (const times of [[3], [9], [0, 3]]) {
  test(`a held queue keeps stops at minutes ${times.join(' and ')} ahead of an arrival until release`, async () => {
    const ask = (minute: number, id: string) => question({ asked: at(minute), id, key: `yard#${id}` });
    const pair = [ask(1, 'Q1'), ask(5, 'Q2')];
    const next = { ...ask(7, 'Q3'), holds: [{ id: 'T4', title: 'Sow' }] };
    for (const over of [false, true]) {
      const pane = await rowsOf(pair);
      const stops = times.map(t => ({ id: `wait-${t}`, since: at(t) }));
      pane.stuck.agents.push(...stops);
      const order = (hold: boolean) => pane.page(hold, { current: over }).filter(s => /^(Q\d+$|stopped )/.test(s));
      const first = order(false);
      assert.equal(first.length, 2 + times.length);
      assert.deepEqual(order(true), first);
      pane.become({ questions: [...pair, next] }, () => ({ reach: 'open' }));
      for (let refresh = 0; refresh < 2; refresh++) assert.deepEqual(order(true), [...first, next.id]);
      assert.deepEqual(order(false), [next.id, ...first]);
    }
  });
}

const earlier = question({ by: other, id: 'Q1', key: 'yard#Q1', asked: at(1) });
const later = question({ id: 'Q2', key: 'yard#Q2', asked: at(5) });
for (const action of ['answer', 'put off']) {
  test(`an earlier arrival waits behind the standing question during the ${action} countdown`, async () => {
    const pane = await rowsOf([later, row]);
    pane.page();
    if (action === 'answer') pane.count(row.id);
    pane.become({ questions: [earlier, later, row] }, q => {
      if (q !== row) return { reach: 'open' };
      return action === 'answer'
        ? { reach: 'held' }
        : { reach: 'open', rest: { state: 'putOff', until: Date.parse(at(120)), due: Date.parse(at(61)) } };
    });
    pane.page();
    const waits = pane.round().waits.map(q => q.key);
    assert.ok(waits.includes(later.key) && waits.includes(earlier.key));
    assert.ok(waits.indexOf(later.key) < waits.indexOf(earlier.key));
  });
}
for (const stop of [true, false]) {
  test(`a new filter starts a fresh order during a countdown, stop: ${stop}`, async () => {
    const mine = { kind: 'mine', whose: { id: agent } } as Place;
    const pane = await rowsOf([earlier, later], mine);
    const order = () => pane.page().filter(s => /^(Q\d+$|stopped )/.test(s));
    const before = stop ? ['stopped gate', 'Q2'] : ['Q2'];
    if (stop) pane.stuck.agents.push({ id: 'gate', since: at(3) });
    assert.deepEqual(order(), before);
    pane.count('Q2');
    pane.become({ questions: [earlier, later] }, q => ({ reach: q.id === 'Q2' ? 'held' : 'open' }));
    assert.deepEqual(order(), before);
    pane.filter(everywhere);
    assert.deepEqual(order(), ['Q1', ...before]);
    assert.deepEqual(order(), ['Q1', ...before]);
  });
}
test('the pointer alone never holds an arrival behind a later question', async () => {
  const pane = await rowsOf([later]);
  const order = () => pane.page(false, { current: true }).filter(s => /^Q\d+$/.test(s));
  assert.deepEqual(order(), ['Q2']);
  pane.become({ questions: [earlier, later] }, () => ({ reach: 'open' }));
  assert.deepEqual(order(), ['Q1', 'Q2']);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import * as reaches from '../client/work/reach.ts';
import * as view from '../client/work/view.ts';
import type { Place } from '../client/work/view.ts';
import * as whose from '../client/work/whose.ts';
import { mayFollow } from '../server/send-answer.ts';
import type { Given } from '../shared/answer.ts';
import { work, type Question } from '../shared/work.ts';
import { compiled } from './compiled.ts';
import { agent, at, purposeOf, question, stepOf, workOf } from './work-harness.ts';

type Props = { testID?: string; children?: unknown; foot?: unknown; tools?: unknown; label?: string };
type Node = { type: unknown; props: Props };
// The words on the screen from top to bottom, a button by its name.
const read = (node: unknown): string[] => {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(read);
  const { type, props } = (node || {}) as Node;
  if (typeof type === 'function') return read(type(props));
  return [props?.label ?? [], props?.tools ?? [], props?.children ?? [], props?.foot ?? []].flatMap(read);
};

const other = '2'.repeat(8);
const people = { [agent]: { name: null, seat: 'painter' }, [other]: { name: null, seat: 'joiner' } };
const row = question({ id: 'Q41', key: 'shed#Q41' });
const twin = question({ id: 'Q41', key: 'roof#Q41', board: 'roof', by: other, title: 'Which nail?' });
const nothing = () => null;

type Stands = { reach: reaches.Reach; given?: Given };
type StandsOf = (question: Question) => Stands;
const everywhere: Place = { kind: 'all', missing: false };
async function rowsOf(
  questions: Question[],
  place = everywhere,
  stands: Stands = { reach: 'open' },
  there: Parameters<typeof workOf>[0] = {},
) {
  const parts = { waits: questions, elsewhere: [], idle: [], gone: [], sent: [] };
  let round: whose.Round = { ...parts, live: parts };
  // What the provider keeps between two drawings, and what it does after one.
  const refs: { current: unknown }[] = [];
  let nth = 0;
  let effects: (() => unknown)[] = [];
  let counting: string[] = [];
  const say = (word: string, args: Record<string, unknown> = {}) => [word, ...Object.values(args)].join(' ');
  let work = workOf({ questions, people, ...there });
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
    '@tanstack/react-query': { useQuery: () => ({ data: { rows: questions } }) },
    './parts.tsx': {
      ...{ Words: 'Words', Press: 'Press', Arrow: nothing, keyOf: nothing, useSight: nothing, softGround: nothing },
      useScreen: () => ({ colors: {}, say, work, place, wide: true }),
    },
    './model.ts': model,
    './reach.ts': reaches,
    './view.ts': view,
    './whose.ts': whose,
    './answering.tsx': {
      useReach: () => (question: Question) => standsOf(question),
      useOwnWords: () => nothing,
      useAnswering: () => ({
        draftOf: () => '',
        pickOf: () => '',
        lostOf: () => false,
        unsavedOf: nothing,
        boxOf: nothing,
      }),
    },
    './files.tsx': { useFiles: () => ({ openOf: nothing }) },
    './acts.tsx': {
      IconSign: ({ word }: { word: string }) => word,
      IconButton: ({ testID, short }: { testID: string; short: string }) => testID === 'work-turn-list' && short,
      CopyButton: nothing,
    },
    './frame.tsx': {
      ...{ PopView: 'PopView', useTurnTo: nothing, useGoOnTo: nothing, useStoodOn: nothing, besideOf: nothing },
    },
    './counting.tsx': {
      useWays: () =>
        work.boards.questions.filter(({ id }) => counting.includes(id)).map(question => ({ question, ways: ['held'] })),
      isRunning: () => true,
      AnswerRow: ({ question }: { question: Question }) => question.id,
      Numeral: ({ id }: { id: string }) => id,
    },
    './card.tsx': { Card: 'Card', Head: ({ name }: { name: string }) => name },
    './stack.tsx': { useLeft: nothing },
  };
  const rows = { ...shared, './rows.tsx': await compiled('rows.tsx', shared) };
  const waiting = await compiled('waiting-list.tsx', rows);
  const pop = await compiled('waiting.tsx', {
    ...{ ...rows, './waiting-list.tsx': waiting, './earlier.tsx': { Earlier: nothing } },
    ...{ './files-part.tsx': { FilesPart: nothing }, './options.tsx': { Options: nothing } },
    './grounds.tsx': { Asking: nothing, Background: nothing, Holds: nothing, QuestionQuiet: nothing },
    './section.tsx': { Section: ({ name, children }: { name: string; children: unknown }) => [name, children] },
    './writing.tsx': { OwnBox: nothing, NotSaved: nothing },
  });
  const bar = await compiled('popups.tsx', { ...rows, './waiting-list.tsx': waiting });
  const views = {
    ...waiting,
    ...pop,
    ...(await compiled('question.tsx', { ...rows, './waiting-list.tsx': waiting })),
    ...(await compiled('earlier.tsx', rows)),
  } as Record<string, (props: object) => unknown>;
  const shown = (view: string, props: object = {}) => read(views[view](props));
  // The page as the panel itself sorts the questions.
  const page = (still = false, over = { current: false }) => {
    const { RoundProvider } = waiting as { RoundProvider: (props: object) => { props: { value: whose.Round } } };
    nth = 0;
    effects = [];
    round = RoundProvider({ still, over }).props.value;
    for (const effect of effects) effect();
    return shown('WaitingCard');
  };
  const answered = () => {
    for (const one of work.boards.questions) one.waits = false;
  };
  // What the next read brings, and how his answers stand then.
  const become = (boards: Parameters<typeof workOf>[0], next: StandsOf) => {
    work = workOf({ people, ...boards });
    standsOf = next;
  };
  return Object.assign(shown, {
    ...{ page, answered, become },
    // The ones whose answers he can still take back.
    count: (...ids: string[]) => {
      counting = ids;
    },
    asked: () => (waiting as { useAsked: () => view.Asked }).useAsked(),
    states: (asked: view.Asked) => view.piecesOf(work, everywhere, asked).map(({ state }) => state),
    round: () => round,
    // What the bar of a question's pop-up says.
    head: (question: Question) =>
      (bar as { useNames: () => (pop: object) => { head: string } }).useNames()({ kind: 'question', question }).head,
  });
}

test('a waiting question stands by its own number alone, on the page and in the list of all, where the first is the one to answer', async () => {
  const shown = await rowsOf([row, twin]);
  const painter = ['Q41', 'Which red?', 'askedByName painter', ' · ', 'waited hours 1'];
  assert.deepEqual(shown('WaitingRow', { question: row }), painter);
  const joiner = ['Q41', 'Which nail?', 'askedByName joiner', ' · ', 'waited hours 1'];
  assert.deepEqual(shown('AsksView'), [...painter, 'answerOne Q41', ...joiner]);
});

test('an asked question stands by its number, and names who asked only beside another of the same number', async () => {
  const answer = { choice: null, words: 'Dark', by: agent, at: at(5) };
  const asked = { ...row, waits: false, answer };
  const shown = await rowsOf([asked]);
  assert.deepEqual(shown('AskedRow', { question: asked }), ['Q41', 'Which red?', 'youSaid Dark']);
  assert.deepEqual(shown('AskedRow', { question: asked, rows: [asked, twin] }), [
    ...['Q41', 'Which red?', 'askedByName painter', ' · ', 'youSaid Dark'],
  ]);
});

test('the question it was talked about in before stands by its number too', async () => {
  const found = { ...row, waits: false, answer: { choice: null, words: 'Dark', by: agent, at: at(5) } };
  const shown = await rowsOf([found]);
  const later = question({ id: 'Q42', key: 'shed#Q42', earlier: found.key });
  assert.deepEqual(shown('Earlier', { question: later }), ['Q41', 'earlier Which red?', 'youSaid Dark']);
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

test('a question he wrote back on stays in sight and is counted alike everywhere: not while its agent is at it, and again after', async () => {
  const purposes = [purposeOf('shed', [stepOf('waiting', { questions: [row.key] })])];
  const words = { key: row.key, asked: row.asked, said: 'Why red?', choice: null, words: null, to: null } as const;
  const wrote: Given = { ...words, at: at(1), due: Date.parse(at(1)), state: 'sent' };
  const cases: [string, Given, boolean, typeof people | Record<string, never>, string, string, boolean][] = [
    ['at work', wrote, true, people, 'asking', 'noting', true],
    ['stopped', wrote, false, people, 'asksWaiting 1', 'his', true],
    ['gone', wrote, true, {}, 'asksWaiting 1', 'his', true],
    ['an option', { ...wrote, said: 'Dark red', choice: 'A' }, false, people, 'asksNone', 'told', false],
  ];
  for (const [name, given, atWork, there, head, state, inSight] of cases) {
    const work = workOf({ purposes, questions: [row], people: there });
    const reach = reaches.reachIn(work, row, given, atWork);
    const shown = await rowsOf([row], everywhere, { reach, given }, { purposes, people: there });
    const page = shown.page();
    assert.equal(page[0], head, name);
    assert.equal(page.includes('youWroteBack Why red?'), inSight, name);
    assert.equal(page.includes('agentBusy'), name === 'at work', name);
    assert.equal(shown('AsksView').includes('answerOne Q41'), state === 'his', name);
    assert.equal(view.piecesOf(work, everywhere, shown.asked())[0].state, state, name);
  }
});

test('a question he wrote back on counts however old it is, on the page as in the state of its work', async () => {
  const old = question({ id: 'Q41', key: 'shed#Q41', asked: at(-5000), holds: [] });
  const purposes = [purposeOf('shed', [stepOf('waiting', { questions: [old.key], updated: at(-5000) })])];
  const words = { key: old.key, asked: old.asked, said: 'Why red?', choice: null, words: null, to: null } as const;
  const wrote: Given = { ...words, at: at(1), due: Date.parse(at(1)), state: 'sent' };
  for (const there of [people, {}]) {
    const work = workOf({ purposes, questions: [old], people: there });
    const reach = reaches.reachIn(work, old, wrote);
    const shown = await rowsOf([old], everywhere, { reach, given: wrote }, { purposes, people: there });
    assert.equal(shown.page()[0], 'asksWaiting 1');
    assert.equal(view.piecesOf(work, everywhere, shown.asked())[0].state, 'his');
  }
  const untouched = await rowsOf([old]);
  assert.equal(untouched.page()[0], 'asksNone');
});

test('the line to all counts what waits now, not the rows that keep their place while he looks', async () => {
  const four = ['Q1', 'Q2', 'Q3', 'Q4'].map(id => question({ id, key: `shed#${id}` }));
  const shown = await rowsOf(four, everywhere, { reach: 'open' });
  assert.ok(shown.page(true).includes('asksAll 4'));
  shown.answered();
  const page = shown.page(true);
  assert.deepEqual([page[0], page.filter(line => line.startsWith('asksAll'))], ['allAnswered', []]);
});

// Every state an open question can be in: what its record says, what he sent, and what the panel knows of that.
// `counts`: it is his to answer now; `settled`: nothing about it is, for as long as this lasts. Both are written by hand.
type State = { more?: Partial<Question>; given?: Partial<Given>; atWork?: boolean; pressed?: reaches.Reach } & {
  counts?: true;
  settled?: true;
};
const long = { asked: at(-5000), holds: [] };
const states: Record<string, State> = {
  open: { counts: true },
  taking: { pressed: 'taking', settled: true },
  unheard: { pressed: 'unheard', settled: true },
  held: { given: { state: 'held' }, settled: true },
  going: { given: { state: 'sending' }, settled: true },
  grey: { given: {}, atWork: true, settled: true },
  back: { given: {}, counts: true },
  unsure: { given: { unsure: true }, counts: true },
  failed: { given: { state: 'failed' }, counts: true },
  'an option': { given: { choice: 'A' }, settled: true },
  'an option nobody got': { given: { choice: 'A', state: 'gone' }, counts: true },
  'an option, its reader gone': { given: { choice: 'A', to: 'nobody here' }, counts: true },
  // These two are open, in groups of their own beside the number.
  old: { more: long },
  gone: { more: { by: 'nobody here' } },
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
const linesOf = (texts: string[]) => texts.flatMap(text => text.split(' · '));
const numberIn = (lines: string[], word: string) => lines.find(line => line.startsWith(`${word} `))?.split(' ')[1];
const isLink = (line: string) => /^asks(All|See|Also|Elsewhere|Idle|Gone|Sent)/.test(line);

test('whatever state his questions are in, the numbers are those of the work, and each can be reached from the card', async () => {
  const first = purposeOf('Q1', [stepOf('waiting', { questions: ['shed#Q1'] })]);
  const [unit] = model.everyUnit(workOf({ purposes: [first] }));
  const shown = await rowsOf([]);
  const alone = await rowsOf([], { kind: 'work', unit });
  const check = (names: string[], still: boolean, told: string) => {
    const { questions, boards, standsOf } = recordsOf(names);
    alone.become(boards, standsOf);
    const card = linesOf(alone.page(still));
    const all = card.some(isLink) ? alone('AsksView') : [];
    for (const { id } of questions) assert.ok(card.includes(id) || all.includes(id), `${told}: ${id}, one work alone`);
    shown.become(boards, standsOf);
    const page = linesOf(shown.page(still));
    const count = names.filter(name => states[name].counts).length;
    assert.equal(Number(numberIn(page, 'asksWaiting') ?? 0), count, `${told}: the card`);
    const quiet = names.filter(name => name === 'old').length;
    // One he never wrote on and that nothing waits for has a number of its own.
    const his = shown.states(shown.asked()).filter(state => state === 'his').length;
    assert.equal(his, count + quiet, `${told}: the state of the work`);
    assert.equal(Number(numberIn(page, 'asksAll') ?? count), count, `${told}: the line to all`);
    assert.equal(Number(numberIn(page, 'asksIdle') ?? quiet), quiet, `${told}: the idle ones`);
    const list = page.some(isLink) ? shown('AsksView') : [];
    for (const { id } of questions) assert.ok(page.includes(id) || list.includes(id), `${told}: ${id} is out of reach`);
    // The pop-up of each of them, also of one that stood in the number as he opened it and does not now.
    questions.slice(0, 2).forEach((row, at) => {
      const { settled } = states[names[at]];
      assert.equal(shown.head(row), `${settled ? 'askedYou' : 'waiting'} · ${row.id}`, `${told}: the bar`);
      const way = shown('WaitingView', { question: row }).find(text => /^asks(All|See)/.test(text));
      const open = names.some((name, other) => other !== at && name !== 'an option');
      assert.equal(way, open ? (count ? `asksAll ${count}` : 'asksSee') : undefined, `${told}: over ${row.id}`);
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

test('the line to all is there while everything he wrote is on its way', async () => {
  const shown = await rowsOf([]);
  const { boards, standsOf } = recordsOf(['going', 'going', 'going', 'going']);
  shown.become(boards, standsOf);
  assert.deepEqual(shown.page().slice(-1), ['asksSee']);
  assert.ok(shown('AsksView').includes('Q4'));
});

test('a question that begins to count while he looks counts at once, behind those that stand there', async () => {
  const idsIn = (texts: string[]) => texts.filter(text => /^Q\d$/.test(text));
  const four = ['open', 'open', 'open', 'open'];
  for (const [before, now, order, count] of [
    [four, [...four, 'open'], ['Q1', 'Q2', 'Q3', 'Q4', 'Q5'], 5],
    [['old', ...four], ['old, back', ...four], ['Q2', 'Q3', 'Q4', 'Q5', 'Q1'], 5],
    [['old'], ['old, back'], ['Q1'], 1],
    [['old'], ['gone, back'], ['Q1'], 1],
  ] as const) {
    const shown = await rowsOf([]);
    const [first, then] = [recordsOf([...before]), recordsOf([...now])];
    shown.become(first.boards, first.standsOf);
    shown.page(true);
    shown.become(then.boards, then.standsOf);
    const page = linesOf(shown.page(true));
    assert.deepEqual([numberIn(page, 'asksWaiting'), idsIn(shown('AsksView'))], [`${count}`, order], now.join());
    if (count > 3) assert.equal(numberIn(page, 'asksAll'), `${count}`);
  }
});

test('one of his own that comes while he looks stands behind those of others, so that no row moves', async () => {
  const [mine, others] = [question({ id: 'Q1', key: 'shed#Q1' }), question({ id: 'Q2', key: 'roof#Q2', by: other })];
  const place = { kind: 'mine', missing: false, whose: { id: agent, hung: new Set() } } as unknown as Place;
  const shown = await rowsOf([mine, others], place);
  shown.page(true);
  shown.become({ questions: [mine, others, question({ id: 'Q3', key: 'shed#Q3' })] }, () => ({ reach: 'open' }));
  shown.page(true);
  const heads = shown('AsksView').filter(text => /^(Q\d|asks(Others|More).*)$/.test(text));
  assert.deepEqual(heads, ['Q1', 'asksOthers 1', 'Q2', 'asksMore 1', 'Q3']);
});

test('every row that counted down stays on the card until all of them fold together', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const four = ['Q1', 'Q2', 'Q3', 'Q4'].map(id => question({ id, key: `shed#${id}` }));
  const shown = await rowsOf([]);
  const over = { current: true };
  const idsAfter = (sent: string[], counts: string[]) => {
    shown.count(...counts);
    shown.become({ questions: four }, ({ id }) => ({
      reach: sent.includes(id) ? 'sent' : counts.includes(id) ? 'held' : 'open',
    }));
    return shown.page(false, over).filter(text => /^Q\d$/.test(text));
  };
  const all = ['Q1', 'Q2', 'Q3', 'Q4'];
  assert.deepEqual(idsAfter([], ['Q1', 'Q2', 'Q3']), all);
  assert.deepEqual(idsAfter(['Q1'], ['Q2', 'Q3']), all);
  assert.deepEqual(idsAfter(['Q1', 'Q2', 'Q3'], []), all);
  t.mock.timers.tick(5000);
  assert.deepEqual(idsAfter(['Q1', 'Q2', 'Q3'], []), all, 'the pointer is over the panel');
  over.current = false;
  t.mock.timers.tick(5000);
  assert.deepEqual(idsAfter(['Q1', 'Q2', 'Q3'], []), ['Q4']);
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

test('a row that keeps its place says what was answered elsewhere, and only without an answer that there is none', async () => {
  const { questions, boards, standsOf } = recordsOf(['open']);
  for (const [answer, told] of [
    [{ choice: 'A', words: null }, 'youSaid Dark red'],
    [{ choice: null, words: 'Ask\nagain' }, 'youSaid Ask'],
    [{ choice: null, words: null }, 'youAnswered'],
    [null, 'answeredNever'],
  ] as const) {
    const shown = await rowsOf([]);
    shown.become(boards, standsOf);
    shown.page(true);
    const over = { ...questions[0], waits: false, answer: answer && { ...answer, by: agent, at: at(2) } };
    shown.become({ questions: [over] }, standsOf);
    shown.page(true);
    const list = shown('AsksView').filter(text => /^(you|answered)/.test(text));
    assert.deepEqual(list, [told]);
  }
});

test('a row that keeps its place while he looks says what the newest read says of its question', async () => {
  const { questions, boards, standsOf: sent } = recordsOf(['an option']);
  const shown = await rowsOf([]);
  shown.become(boards, sent);
  shown.page(true);
  const answer = { choice: 'A', words: null, by: agent, at: at(2) };
  const over = { ...questions[0], waits: false, answer };
  const given = sent(questions[0]).given;
  const reach = (row: Question): Stands => ({ given, reach: reaches.reachIn(workOf(), row, given) });
  // The agent noted his answer and left.
  shown.become({ questions: [over], people: {} }, reach);
  shown.page(true);
  const list = shown('AsksView');
  assert.deepEqual(
    [list.includes('Q1'), list.includes('youSaid Why red?'), list.includes('sentGone')],
    [true, true, false],
  );
});

test('a group whose last question is on record while he looks keeps the row, and counts none', async () => {
  const shown = await rowsOf([]);
  const [first, second] = [recordsOf(['open', 'an option']), recordsOf(['open'])];
  shown.become(first.boards, first.standsOf);
  shown.page(true);
  assert.ok(shown('AsksView').includes('asksSent 1'));
  const { questions, purposes } = second.boards;
  const over = { ...first.boards.questions[1], waits: false };
  shown.become({ questions: [...questions, over], purposes }, first.standsOf);
  shown.page(true);
  const list = shown('AsksView');
  assert.deepEqual([list.includes('asksWere'), list.includes('Q2')], [true, true]);
});

test('words of which nobody knows whether they arrived stand on the row beside that', async () => {
  const wrote = { said: 'Why red?', choice: null, words: null, state: 'sent', unsure: true } as Given;
  const shown = (await rowsOf([row], everywhere, { reach: 'back', given: wrote }))('WaitingRow', { question: row });
  for (const part of ['unsureRow', 'youWroteBack Why red?']) assert.ok(shown.includes(part), part);
});

test('a question whose answer did not arrive says so in its row, also beside an answer that came on record', async () => {
  const answer = { choice: null, words: 'Dark', by: agent, at: at(5) };
  for (const [reach, question, missed] of [
    ['failed', row, 'missedRow'],
    ['before', { ...row, waits: false, answer }, 'otherNotSent'],
  ] as const) {
    const shown = await rowsOf([question], everywhere, { reach });
    assert.ok(shown('AskedRow', { question }).includes(missed), reach);
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import * as reaches from '../client/work/reach.ts';
import * as view from '../client/work/view.ts';
import type { Place } from '../client/work/view.ts';
import * as whose from '../client/work/whose.ts';
import type { Given } from '../shared/answer.ts';
import type { Question } from '../shared/work.ts';
import { compiled } from './compiled.ts';
import { agent, at, purposeOf, question, stepOf, workOf } from './work-harness.ts';

type Props = { testID?: string; children?: unknown; foot?: unknown; label?: string };
type Node = { type: unknown; props: Props };
// The words on the screen from top to bottom, a button by its name.
const read = (node: unknown): string[] => {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(read);
  const { type, props } = (node || {}) as Node;
  if (typeof type === 'function') return read(type(props));
  return [props?.label ?? [], props?.children ?? [], props?.foot ?? []].flatMap(read);
};

const other = '2'.repeat(8);
const people = { [agent]: { name: 'painter', seat: null }, [other]: { name: 'joiner', seat: null } };
const row = question({ id: 'Q41', key: 'shed#Q41' });
const twin = question({ id: 'Q41', key: 'roof#Q41', board: 'roof', by: other, title: 'Which nail?' });
const nothing = () => null;

type Stands = { reach: reaches.Reach; given?: Given };
const everywhere: Place = { kind: 'all', missing: false };
async function rowsOf(
  questions: Question[],
  place = everywhere,
  stands: Stands = { reach: 'open' },
  there: Parameters<typeof workOf>[0] = {},
) {
  let round: object = { waits: questions, elsewhere: [], idle: [], gone: [], sent: [] };
  const order: { current?: object } = {};
  const say = (word: string, args: Record<string, unknown> = {}) => [word, ...Object.values(args)].join(' ');
  const work = workOf({ questions, people, ...there });
  const shared = {
    react: {
      createContext: () => ({}),
      useContext: () => round,
      // The one that starts empty holds the order he sees.
      useRef: (current: unknown) => (current === undefined ? order : { current }),
    },
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View' },
    '@getpaseo/plugin/client/ui': { Icon: nothing },
    '@getpaseo/plugin/client': { useRpc: nothing },
    '@tanstack/react-query': { useQuery: () => ({ data: { rows: questions } }) },
    './parts.tsx': {
      ...{ Words: 'Words', Press: 'Press', Arrow: nothing, keyOf: nothing, useSight: nothing },
      useScreen: () => ({ colors: {}, say, work, place, wide: true }),
    },
    './model.ts': model,
    './reach.ts': reaches,
    './view.ts': view,
    './whose.ts': whose,
    './answering.tsx': {
      useReach: () => () => stands,
      useOwnWords: () => nothing,
      useAnswering: () => ({ draftOf: () => '', pickOf: () => '', lostOf: () => false }),
    },
    './files.tsx': { useFiles: () => ({ openOf: nothing }) },
    './acts.tsx': { IconSign: ({ word }: { word: string }) => word },
    './frame.tsx': { PopView: 'PopView', useTurnTo: nothing },
    './strips.tsx': { useWays: () => [] },
    './card.tsx': { Card: 'Card', Head: ({ name }: { name: string }) => name },
    './stack.tsx': { useLeft: nothing },
  };
  const rows = { ...shared, './rows.tsx': await compiled('rows.tsx', shared) };
  const waiting = await compiled('waiting-list.tsx', rows);
  const views = {
    ...waiting,
    ...(await compiled('question.tsx', { ...rows, './waiting-list.tsx': waiting })),
    ...(await compiled('earlier.tsx', rows)),
  } as Record<string, (props: object) => unknown>;
  const shown = (view: string, props: object = {}) => read(views[view](props));
  // The page as the panel itself sorts the questions.
  const page = (still = false) => {
    const { RoundProvider } = waiting as { RoundProvider: (props: object) => { props: { value: object } } };
    round = RoundProvider({ still }).props.value;
    return shown('WaitingCard');
  };
  const answered = () => {
    for (const one of work.boards.questions) one.waits = false;
  };
  return Object.assign(shown, { page, answered, asked: () => (waiting as { useAsked: () => view.Asked }).useAsked() });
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

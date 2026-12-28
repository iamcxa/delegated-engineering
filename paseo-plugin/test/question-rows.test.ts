import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import * as reaches from '../client/work/reach.ts';
import * as view from '../client/work/view.ts';
import type { Place } from '../client/work/view.ts';
import * as whose from '../client/work/whose.ts';
import type { Question } from '../shared/work.ts';
import { compiled } from './compiled.ts';
import { agent, at, question, workOf } from './work-harness.ts';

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

async function rowsOf(questions: Question[], place: Place = { kind: 'all', missing: false }) {
  const say = (word: string, args: Record<string, unknown> = {}) => [word, ...Object.values(args)].join(' ');
  const work = workOf({ questions, people });
  const shared = {
    react: {
      createContext: () => ({}),
      useContext: () => ({ waits: questions, elsewhere: [], idle: [], gone: [], sent: [] }),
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
      useReach: () => () => ({ reach: 'open' }),
      useOwnWords: () => nothing,
      useAnswering: () => ({ draftOf: () => '', pickOf: () => '', lostOf: () => false }),
    },
    './files.tsx': { useFiles: () => ({ openOf: nothing }) },
    './frame.tsx': { PopView: 'PopView', FootBar: 'FootBar', Close: nothing, useTurnTo: nothing },
    './writing.tsx': { Button: 'Button' },
    './strips.tsx': { useWays: () => [] },
    './stack.tsx': { useLeft: nothing },
  };
  const rows = { ...shared, './rows.tsx': await compiled('rows.tsx', shared) };
  const waiting = await compiled('waiting-list.tsx', rows);
  const views = {
    ...waiting,
    ...(await compiled('question.tsx', { ...rows, './waiting-list.tsx': waiting })),
    ...(await compiled('earlier.tsx', rows)),
  } as Record<string, (props: object) => unknown>;
  return (view: string, props: object = {}) => read(views[view](props));
}

test('a waiting question stands by its own number alone, on the page and in the list of all, whose button names it', async () => {
  const shown = await rowsOf([row, twin]);
  const painter = ['Q41', 'Which red?', 'askedByName painter', ' · ', 'waited hours 1'];
  assert.deepEqual(shown('WaitingRow', { question: row }), painter);
  const all = [...painter, 'Q41', 'Which nail?', 'askedByName joiner', ' · ', 'waited hours 1'];
  assert.deepEqual(shown('AsksView'), [...all, 'startAt Q41']);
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as view from '../client/work/view.ts';
import { whoseOf } from '../client/work/whose.ts';
import { compiled } from './compiled.ts';
import { askedOf } from '../server/asked.ts';
import { askedRead } from '../shared/asked.ts';
import { lone, purpose } from '../shared/work.ts';
import { endpoint } from './fleet-harness.ts';
import {
  agent,
  at,
  loneOf,
  projectWithBoard,
  purposeOf as withSteps,
  stepOf,
  question,
  workOf,
  workspace,
} from './work-harness.ts';

const answered = (id: string, minute: number, more: object = {}) =>
  question({
    ...{ key: `shared#${id}`, board: 'shared', id, waits: false },
    ...{ answer: { at: at(minute), choice: 'A', words: null, by: agent }, ...more },
  });
const purposeOf = (id: string, board: string, own_board: boolean) =>
  purpose.parse({
    ...{
      id,
      title: id,
      own_board,
      board,
      workspace,
      started: at(0),
      finished: null,
      by: agent,
      last: at(1),
      now: null,
    },
    ...{ steps: [], activity: [], outputs: [], outcome: null, bet: null },
  });
const ids = (rows: { id: string }[]) => rows.map(row => row.id);

test('everything he answered, newest first, and open questions left out', () => {
  const work = workOf({ questions: [answered('Q1', 1), answered('Q2', 9), question({ id: 'Q3' })] });
  const { all, found, rows } = askedOf(work, null, '', 10);
  assert.deepEqual([all, found, ids(rows)], [2, 2, ['Q2', 'Q1']]);
  assert.deepEqual(ids(askedOf(work, null, '', 1).rows), ['Q2']);
});

test('a purpose gets the questions of its own board, or those its card leads to on a shared one', () => {
  const work = workOf({
    purposes: [purposeOf('own', 'own', true), purposeOf('shared/plan/shed', 'shared', false)],
    tickets: [
      lone.parse({
        ...{
          id: 'T1',
          title: 'fence',
          state: 'working',
          state_since: null,
          waits_for_stuck: false,
          stage: null,
          since: at(0),
          started: null,
          ended: null,
        },
        ...{ note: null, estimate: 30, line: [], updated: at(0), by: agent, waits_for: null, percent: null, eta: null },
        ...{
          waits_for_id: null,
          detail: null,
          card: null,
          stage_of_card: null,
          questions: ['shared#Q5'],
          activity: [],
          outputs: [],
        },
        ...{ board: 'shared', root: null, outcome: null, bet: null },
      }),
    ],
    questions: [
      answered('Q1', 1, { board: 'own', key: 'own#Q1' }),
      answered('Q2', 2, { root: 'plan/shed' }),
      answered('Q4', 4, { root: 'plan/other' }),
      answered('Q5', 5),
    ],
  });
  const of = (id: string) => ids(askedOf(work, id, '', 10).rows);
  assert.deepEqual([of('own'), of('shared/plan/shed'), of('shared#T1')], [['Q1'], ['Q2'], ['Q5']]);
});

test('an agent gets the questions it asked itself, on any board', () => {
  const work = workOf({
    questions: [answered('Q1', 1), answered('Q2', 2, { by: null }), answered('Q3', 3, { by: 'x' })],
  });
  assert.deepEqual(askedOf(work, null, '', 10, agent), { all: 1, found: 1, rows: [work.boards.questions[0]] });
});

test('answered questions stay in the asking team’s history regardless of the mirrored owner', () => {
  const { askedIn } = compiled('asked.tsx', { './view.ts': view }) as typeof import('../client/work/asked.tsx');
  const worker = agent.replaceAll('1', '2');
  const other = agent.replaceAll('1', '3');
  const questions = [answered('Q1', 1), answered('Q2', 2, { by: worker })];
  const work = workOf({
    starters: [agent, other],
    agents: { [worker]: { name: null, created: at(0), parent: agent, task: null, ticket: null } },
    tickets: [
      loneOf('T1', 'working', { mirror_owner: other, questions: questions.map(q => q.key) }),
      loneOf('T2', 'working', { by: agent }),
    ],
    questions,
  });
  assert.deepEqual(
    [agent, other].map(id => {
      const { by } = askedIn(view.placeOf(whoseOf(work, id), false));
      return ids(askedOf(work, null, '', 10, by).rows);
    }),
    [['Q2', 'Q1'], []],
  );
});

test('one purpose retains its departed worker’s answers without borrowing another team’s history', () => {
  const { askedIn } = compiled('asked.tsx', { './view.ts': view }) as typeof import('../client/work/asked.tsx');
  const other = agent.replaceAll('1', '3');
  const work = workOf({
    starters: [agent, other],
    people: { [agent]: { name: 'Painter', seat: null }, [other]: { name: 'Builder', seat: null } },
    purposes: [withSteps('shared', [stepOf('working', { by: agent })], { starter: agent })],
    questions: [
      answered('Q1', 1, { by: 'gone' }),
      answered('Q2', 2, { by: other }),
      answered('Q3', 3, { board: 'yard', by: 'gone' }),
      answered('Q4', 4, { board: 'yard', by: agent }),
    ],
  });
  const { of, by } = askedIn(view.placeOf(whoseOf(work, agent), false));
  assert.deepEqual(ids(askedOf(work, of ?? null, '', 10, by).rows), ['Q4', 'Q1']);
});

test('the search reads the question, the option he picked and his own words', () => {
  const noted = { at: at(3), choice: 'B', words: 'thinner please', by: agent };
  const work = workOf({ questions: [answered('Q1', 1), answered('Q2', 2, { title: 'Which door?', answer: noted })] });
  const found = (find: string) => ids(askedOf(work, null, find, 10).rows);
  assert.deepEqual([found('THINNER'), found('dark red'), found('door'), found('roof')], [['Q2'], ['Q1'], ['Q2'], []]);
});

test('the call reads the answers from the board and carries the link to an earlier question', async t => {
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Paint' },
    { type: 'question.ask', id: 'Q1', title: 'Which red?', question: '?' },
    { type: 'question.answer', id: 'Q1', choice: 'dark' },
    { type: 'question.ask', id: 'Q2', title: 'Still?', question: '?', background: 'Before: Q1' },
    { type: 'question.answer', id: 'Q2', choice: 'yes' },
  ]);
  const input = { workspaceId: 'ws0', of: null, find: '', limit: 5 };
  const { rows } = await endpoint([root])(askedRead, input);
  assert.deepEqual([ids(rows), rows[0].earlier], [['Q2', 'Q1'], rows[1].key]);
});

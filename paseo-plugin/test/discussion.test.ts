import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import type { Said } from '../client/work/parts.tsx';
import { newestOf, nextMove } from '../client/work/talking.ts';
import { sayIn } from '../client/work/words.ts';
import { talksOf, type Asked } from '../server/discussion.ts';
import { talkThing } from '../shared/away.ts';
import { discussion, discussionRead, type Talk } from '../shared/discussion.ts';
import { compiled, partsOf } from './compiled.ts';
import { endpoint, fleetTools, setEnv } from './fleet-harness.ts';
import { at, damaged, projectWithBoard, workOf } from './work-harness.ts';

const talk = (id: string, agent: string, more: object = {}) => ({
  ...{ id, agent, asked: at(0), sent: at(0), settled: at(1), said: `words of ${id}`, answer: `answer to ${id}` },
  ...{ state: 'answered', via: 'chat', about: null, before: null, error: null, ...more },
});
const recorded = (entries: object[] | null, why: string | null = null) =>
  discussion.parse({ entries, agents: {}, unplaced: 0, older_dropped: false, why });
const none = { taken: new Set<string>(), from: [] };
const asking = (line: string[], more: Partial<Asked> = {}): Asked => ({
  line,
  off: false,
  find: '',
  limit: 10,
  ...more,
});
const ids = (read: ReturnType<typeof talksOf>) => (read.why === null ? read.rows.map(row => row.id) : read.why);
const whose = (read: ReturnType<typeof talksOf>) => (read.why === null ? read.of : read.why);

test('the nearest agent of the line that he asked something, else everybody; without the filter it is still named', () => {
  const data = recorded([
    talk('c', 'lead', { asked: at(3) }),
    talk('b', 'other', { asked: at(2) }),
    talk('a', 'lead', { asked: at(1) }),
  ]);
  const of = (line: string[], off = false) => {
    const read = talksOf(data, asking(line, { off }), none);
    return [whose(read), ids(read)];
  };
  assert.deepEqual(of(['worker', 'lead']), ['lead', ['c', 'a']]);
  assert.deepEqual(of(['worker', 'lead'], true), ['lead', ['c', 'b', 'a']]);
  assert.deepEqual(of(['worker']), [null, ['c', 'b', 'a']]);
  assert.deepEqual(of([]), [null, ['c', 'b', 'a']]);
});

test('the search reads his words and the answer; what is left and the first day are told', () => {
  const data = recorded([
    talk('a', 'lead', { asked: at(1) }),
    talk('b', 'lead', { asked: at(2), answer: 'Two COATS' }),
  ]);
  const read = talksOf(data, asking([], { find: 'coats' }), none);
  assert.ok(read.why === null);
  assert.deepEqual([read.all, read.found, ids(read), read.since], [2, 1, ['b'], at(1)]);
  const short = talksOf(data, asking([], { limit: 1 }), none);
  assert.ok(short.why === null);
  assert.deepEqual([short.found, ids(short)], [2, ['b']]);
});

// The real row and the real page of a talk, in one language, with nothing of his sent after it.
async function drawnIn(inChinese: boolean) {
  const nothing = () => undefined;
  const shared = {
    ...{ react: { useState: (value: unknown) => [value, nothing] }, 'react/jsx-runtime': jsx },
    ...{ './model.ts': model, './talking.ts': { newestOf, nextMove } },
    './parts.tsx': { Words: 'Words', useScreen: () => ({ colors: {}, say: sayIn(inChinese), work: workOf() }) },
    './following.tsx': { useFollowing: () => ({ of: () => [], draftOf: () => '', askingOf: nothing }) },
    './talk-count.tsx': { useTalkBack: nothing },
    '../../shared/away.ts': { talkThing },
    './away.tsx': { useAwayTool: () => ({ tool: null, box: null }), useAwayFoot: nothing },
    './taking.tsx': { useTaking: () => ({ of: nothing }) },
    ...{ './frame.tsx': { PopView: 'PopView', besideOf: nothing }, './section.tsx': { Section: 'Section' } },
  };
  const page = (await compiled('talk.tsx', { ...shared, './talks.tsx': { useTalksBeside: () => [] } })) as {
    TalkView: (props: { talk: Said }) => unknown;
  };
  const { TalkRow, useSaid: saidOf } = (await compiled('talks.tsx', { ...shared, './talk.tsx': page })) as {
    TalkRow: (props: { talk: Said }) => { props: { bits: unknown[] } };
    useSaid: () => (row: Talk) => Said;
  };
  const said = saidOf();
  return {
    firstBit: (row: Talk) => TalkRow({ talk: said(row) }).props.bits[0],
    page: (row: Talk) => partsOf(page.TalkView({ talk: said(row) })),
  };
}

test('a question that nobody saw arrive says so, and one that arrived says that it has no answer yet', async () => {
  const waits = { state: 'asking', settled: null, answer: null, via: 'board' };
  const read = talksOf(
    recorded([
      talk('unsure', 'lead', { ...waits, asked: at(3), sent: null, error: 'x' }),
      talk('arrived', 'lead', { ...waits, asked: at(2) }),
      talk('answered', 'lead', { asked: at(1), sent: null }),
    ]),
    asking([]),
    none,
  );
  assert.ok(read.why === null);
  const [unsure, arrived, answered] = read.rows;
  assert.equal(answered.state, 'answered');
  for (const [inChinese, ...told] of [
    [true, '不知道有沒有送到', '還沒回答', '回答了'],
    [false, 'nobody knows whether it arrived', 'not answered yet', 'answered'],
  ] as const) {
    const { firstBit, page } = await drawnIn(inChinese);
    assert.deepEqual([unsure, arrived, answered].map(firstBit), told, 'the row');
    const onPage = [unsure, arrived, answered].map(row => page(row).filter(part => told.some(word => word === part)));
    assert.deepEqual(onPage, [[told[0]], [told[1]], []], 'the page');
    assert.ok(page(answered).includes('answer to answered'));
  }
});

// A made-up project whose Follow-up record is `file`; null leaves it out.
async function called(t: TestContext, file: object | null) {
  const { home, root } = await projectWithBoard(t, []);
  await fleetTools(t, [{ id: 'lead', name: 'The lead', cwd: root }]);
  setEnv(t, { PASEO_HOME: join(home, 'paseo') });
  const folder = join(home, 'paseo/plugin-data/follow-up');
  await mkdir(folder, { recursive: true });
  if (file) await writeFile(join(folder, 'context.json'), JSON.stringify(file));
  return endpoint([root])(discussionRead, { workspaceId: 'ws0', line: [], off: false, find: '', limit: 500 });
}

test('a record that cannot be read gives the reason and no list', async t => {
  const files = [null, { version: 3, requests: [] }, { version: 2, requests: [{ id: 'a' }] }];
  for (const file of files) {
    const read = await called(t, file);
    assert.deepEqual(['rows' in read, !!read.why], [false, true]);
  }
});

test('whatever one entry holds in any part, the others reach the screen and the bad ones are named', async t => {
  const good = {
    ...{
      id: 'one',
      workspaceId: 'w',
      ask: 'Which red?',
      askedOf: 'lead',
      state: 'answered',
      answer: 'Dark',
      error: null,
    },
    ...{ askedAt: at(0), settledAt: at(0), deliveredAt: at(0), by: 'developer', via: 'chat', card: '', parentId: null },
  };
  const read = await called(t, { version: 2, requests: [...damaged({ ...good, id: 'bad' }), 'row', null, good] });
  assert.ok(read.why === null);
  assert.ok(read.rows.some(row => row.id === 'one' && row.answer === 'Dark'));
  assert.match(read.failed.join('\n'), /entries left out/);
});

test('a readable record with nothing in it is an empty list', async t => {
  const read = await called(t, { version: 2, requests: [] });
  assert.ok(read.why === null);
  assert.deepEqual([read.all, read.rows], [0, []]);
});

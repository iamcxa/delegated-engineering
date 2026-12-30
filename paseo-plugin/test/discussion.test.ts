import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { talksOf, type Asked } from '../server/discussion.ts';
import { awayDo, talkThing } from '../shared/away.ts';
import { holdFor } from '../shared/answer.ts';
import { discussion, discussionRead } from '../shared/discussion.ts';
import { endpoint, fleetTools, setEnv } from './fleet-harness.ts';
import { at, damaged, projectWithBoard } from './work-harness.ts';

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

test('putting away a failed question from a prior run hides just its press', async t => {
  const { home, root } = await projectWithBoard(t, []);
  const pane = join(home, '.local/state/delegated-engineering/pane');
  await mkdir(pane, { recursive: true });
  const where = { board: 'shop', piece: 'shop#T7', step: null, run: at(1) };
  const press = 'a'.repeat(32);
  const key = 'oven';
  const target = {
    key,
    asked: where.run,
    project: root,
    where,
    agent: 'lead',
    talk: `work-${press}`,
    along: 'Work T7 · Oven',
    drop: '',
    tiedBy: 'captain',
  };
  const row = {
    key,
    asked: where.run,
    target,
    press,
    said: 'Warm?',
    state: 'failed',
    at: at(2),
    due: 0,
    to: null,
    choice: null,
  };
  await writeFile(join(pane, 'work-talks.json'), JSON.stringify({ given: [row], drafts: {} }));
  setEnv(t, { PASEO_HOME: join(home, 'paseo') });
  const call = endpoint([root]);
  const list = async () => {
    const read = await call(discussionRead, { workspaceId: 'ws0', ...asking([]) });
    return read.why === null ? read.rows : read.kept;
  };
  const [failed] = await list();
  assert.deepEqual([failed.about, failed.said, failed.state], ['Oven', 'Warm?', 'failed']);
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const taken = await call(awayDo, { workspaceId: 'ws0', ...talkThing(failed.id), act: 'away', press: 'put-away' });
  assert.equal(taken.refused, false);
  assert.deepEqual(taken.rows[0].talk?.where, where);
  t.mock.timers.tick(holdFor);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await list(), []);
});

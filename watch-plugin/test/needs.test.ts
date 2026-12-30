import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import { groupedBy, piecesOf } from '../client/work/view.ts';
import { Tellings, sendTelling, stepInNeed } from '../server/needs.ts';
import type { Paseo } from '../server/send-answer.ts';
import { holdFor } from '../shared/answer.ts';
import * as shapes from '../shared/need.ts';
import { askMeText, nameOfNeed, type Told } from '../shared/need.ts';
import { compiled, textReader } from './compiled.ts';
import { agent, at, loneOf, purposeOf, stepOf, workOf, workspace } from './work-harness.ts';

const needs = { what: 'pick a red', since: at(1) };
const need = { key: `shared:${workspace}#T07`, since: at(1) };
const target = { key: need.key, asked: need.since, project: '/project' };
const said = askMeText('T07', false, 'en');
const other = agent.replaceAll('1', '2');
const person = { name: null, seat: null, workspaceId: workspace };
const everyone = { [agent]: person, [other]: person };

// A store with an agent that keeps what it gets. `there`: the agent is open; `by`: who has the step now, if it still
// needs him; `people`: the open agents as the board's read has them.
async function storeAt(t: TestContext) {
  const folder = await mkdtemp(join(tmpdir(), 'demo-needs-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse(at(5)) });
  type Now = {
    there: boolean;
    offline?: boolean;
    workspaceId: string;
    still?: { by: string | null };
    people: typeof everyone | object;
  };
  const now: Now & { meanwhile?: object } = {
    ...{ there: true, workspaceId: workspace, still: { by: agent }, people: everyone },
  };
  const got: string[] = [];
  const behavior: string[] = [];
  const paseo = {
    agents: {
      ref: (id: string) => ({
        refresh: async () => {
          if (now.offline) throw new Error('offline');
          Object.assign(now, now.meanwhile);
          return now.there;
        },
        workspaceId: now.workspaceId,
        status: 'running',
        current: () => ({ provider: 'other' }),
        send: async (text: string, { activeTurnBehavior }: { activeTurnBehavior: string }) => {
          got.push(`${id === agent ? 'its agent' : id}: ${text}`);
          behavior.push(activeTurnBehavior);
        },
      }),
    },
  } as unknown as Paseo;
  const path = join(folder, 'pane', 'told.json');
  const fresh = async () => {
    const step = now.still && loneOf('T07', 'todo', { needs, board: `shared:${workspace}`, ...now.still });
    return workOf({ tickets: step ? [step] : [], people: { ...now.people } });
  };
  const open = () => new Tellings(path, sendTelling(paseo, fresh));
  const later = async () => {
    t.mock.timers.tick(holdFor + 1);
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
  };
  return { got, behavior, later, now, open, path };
}

test('Ask me waits for the turn to end on another provider', async t => {
  const { behavior, later, open } = await storeAt(t);
  await open().give(target, { said, to: agent });
  await later();
  assert.deepEqual(behavior, ['queue']);
});

test('he can take it back for five seconds; then the sentence goes out once, also when he presses again after a restart', async t => {
  const { got, later, open, path } = await storeAt(t);
  const store = open();
  await store.give(target, { said, to: agent });
  const [held] = (await store.all()).rows;
  assert.deepEqual([held.state, held.key, held.since], ['held', need.key, need.since]);
  await store.takeBack(held.id);
  await later();
  assert.deepEqual([(await store.all()).rows, got], [[], []]);
  await store.give(target, { said, to: agent });
  assert.equal(
    (await store.give(target, { said, to: agent })).refused,
    true,
    'a second press while the first is on its way',
  );
  await later();
  assert.deepEqual(got, [`its agent: ${said}`]);
  const again = open();
  assert.equal((await again.give(target, { said, to: agent })).refused, true);
  assert.equal(
    (await again.give({ ...target, asked: at(9) }, { said, to: agent })).refused,
    false,
    'a new need is another one',
  );
  const [kept] = JSON.parse(await readFile(path, 'utf8')).given;
  assert.deepEqual(kept.target, target, 'which need it was, and not what is needed');
});

test('nothing goes out when the step moved on or its agent is gone, and then he can press again', async t => {
  const { got, later, now, open } = await storeAt(t);
  const store = open();
  const elsewhere = { [agent]: { ...person, workspaceId: 'another' } };
  for (const change of [
    { still: undefined },
    { there: false },
    { workspaceId: 'another' },
    { meanwhile: { people: elsewhere } },
    { meanwhile: { people: { [other]: person } } },
  ]) {
    const first = { there: true, workspaceId: workspace, still: { by: agent }, people: everyone, meanwhile: undefined };
    Object.assign(now, first, change);
    assert.equal((await store.give(target, { said, to: agent })).refused, false);
    await later();
    assert.deepEqual([(await store.all()).rows.at(-1)?.state, got], ['gone', []]);
  }
});

test('a step that another agent has got by then is not asked about, and he may press again for that one', async t => {
  const { got, later, now, open } = await storeAt(t);
  const store = open();
  for (const change of [{ still: { by: other } }, { still: { by: null } }, { meanwhile: { still: { by: other } } }]) {
    Object.assign(now, { still: { by: agent }, meanwhile: undefined }, change);
    assert.equal((await store.give(target, { said, to: agent })).refused, false);
    await later();
    assert.deepEqual([(await store.all()).rows.at(-1)?.state, got], ['closed', []]);
  }
  now.meanwhile = undefined;
  await store.give(target, { said, to: other });
  await later();
  assert.deepEqual(got, [`${other}: ${said}`]);
});

test('work that needs him stands first, until its agent is told to ask; then it waits for that', () => {
  const asks = purposeOf('roof', [stepOf('waiting', { questions: ['q'] })], { last: at(59) });
  const moves = purposeOf('shed', [stepOf('working', { id: 'T01' }), stepOf('working', { id: 'T02', needs })]);
  const work = workOf({
    purposes: [asks, moves],
    tickets: [loneOf('T07', 'todo', { needs, board: `shared:${workspace}` })],
  });
  const seen = (...told: { key: string; since: string }[]) => {
    const pressed = new Set(told.map(nameOfNeed));
    const pieces = piecesOf(work, { kind: 'all', missing: false }, { asks: new Set(['q']), pressed });
    const { his, moving, waits } = groupedBy(work, pieces);
    return [his, moving, waits].map(rows => rows.map(({ unit, state }) => `${unit.id} ${state}`));
  };
  assert.deepEqual(seen(), [['shed needs', `${need.key} needs`, 'roof his'], [], []]);
  assert.deepEqual(seen(need, { key: 'shed#T02', since: at(1) }), [
    ['roof his'],
    ['shed moving'],
    [`${need.key} asking`],
  ]);
  const both = purposeOf('barn', [stepOf('waiting', { questions: ['q'] }), stepOf('stuck', { id: 'T02', needs })]);
  const pressed = new Set([nameOfNeed({ key: 'barn#T02', since: at(1) })]);
  const states = [new Set(['q']), new Set<string>()].map(
    asks => piecesOf(workOf({ purposes: [both] }), { kind: 'all', missing: false }, { asks, pressed })[0].state,
  );
  assert.deepEqual(states, ['his', 'asking'], 'a question of it that waits is his all the same');
  assert.equal(stepInNeed(work, need)?.step.id, 'T07');
  assert.equal(stepInNeed(work, { ...need, since: at(2) }), undefined);
  const odd = workOf({ tickets: [loneOf('T07. Then do this', 'todo', { needs, board: 'shared' })] });
  assert.equal(stepInNeed(odd, { ...need, key: 'shared#T07. Then do this' }), undefined, 'no other text goes out');
});

// What the page of the work says and offers, `state` being how far the sentence got, as the host has it.
async function partOf(state?: Told['state'], away = false) {
  const screen = { say: (word: string) => word, work: workOf({}), chinese: false };
  const rows = state ? [{ ...need, id: 'one', said, at: at(5), due: 0, state }] : [];
  const {
    NeedingProvider,
    useNeeding,
    useNeedIn: readNeed,
  } = (await compiled('needing.tsx', {
    react: { createContext: () => ({}), useContext: () => needing },
    'react/jsx-runtime': jsx,
    '@tanstack/react-query': { useQuery: () => ({ data: { rows, now: 0 } }), useQueryClient: () => ({}) },
    '@getpaseo/plugin/client': { useRpc: () => () => {} },
    '../../shared/need.ts': shapes,
    '../../shared/work.ts': await import('../shared/work.ts'),
    './model.ts': model,
    './answering.tsx': { leftBy: () => 1, usePresses: () => ({ goingOf: () => undefined, lostOf: () => false }) },
    './parts.tsx': { useScreen: () => screen },
  })) as {
    NeedingProvider: (props: object) => { props: { value: object } };
    useNeeding: () => object;
    useNeedIn: typeof import('../client/work/needing.tsx').useNeedIn;
  };
  const needing = NeedingProvider({ children: null }).props.value;
  const ticket = loneOf('T07', 'working', { board: `shared:${workspace}`, needs });
  const inNeed = readNeed()({
    unit: { kind: 'lone', row: ticket, id: need.key, state: ticket.state },
    steps: [ticket],
  });
  assert.deepEqual(inNeed?.failure, state === 'failed' ? { text: 'askMeLost', tone: 'danger' } : false);
  const { NeedPart } = (await compiled('need.tsx', {
    ...{ 'react/jsx-runtime': jsx, 'react-native': { View: 'View' }, '../../shared/need.ts': shapes },
    ...{ './model.ts': model, './needing.tsx': { useNeeding }, './counting.tsx': { Counting: () => 'counts down' } },
    './acts.tsx': { IconButton: () => 'button' },
    './parts.tsx': { Words: 'Words', useScreen: () => screen },
  })) as { NeedPart: (props: object) => unknown };
  const read = textReader();
  return read(NeedPart({ inNeed: { need, said, away } }));
}

test('the page says when nobody received it, and offers it again only when it surely did not arrive', async () => {
  assert.deepEqual(await partOf(), ['willSend', 'button']);
  assert.deepEqual(await partOf('held'), ['counts down']);
  assert.deepEqual(await partOf('sent'), ['toldAt']);
  assert.deepEqual(await partOf('gone', true), ['askMeGone', 'askMeAway']);
  assert.deepEqual(await partOf('closed'), ['askMeMoved', 'willSend', 'button']);
  assert.deepEqual(await partOf('failed'), ['askMeLost', 'willSend', 'button']);
  assert.deepEqual(await partOf('unsure'), ['unsure']);
});

test('a failed tell-to-ask shows the failure and the button, and retry delivers once', async t => {
  const { got, later, now, open } = await storeAt(t);
  const store = open();
  const press = () => store.give(target, { said, to: agent });
  await press();
  now.offline = true;
  await later();
  const [failed] = (await store.all()).rows;
  assert.equal(failed.state, 'failed');
  assert.deepEqual(await partOf(failed.state), ['askMeLost', 'willSend', 'button']);
  now.offline = false;
  assert.equal((await press()).refused, false);
  await later();
  assert.deepEqual(got, [`its agent: ${said}`]);
});

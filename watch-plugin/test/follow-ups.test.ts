import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Answer, Deliver } from '../server/answers.ts';
import { holdFor } from '../shared/answer.ts';
import { talksOf } from '../server/discussion.ts';
import {
  FollowUps,
  askedAs,
  followText,
  fromHere,
  hungOn,
  sendFollowUp,
  talkedAs,
  threadsOf,
  waitsIn,
} from '../server/follow-ups.ts';
import { discussion, talk, type Talk } from '../shared/discussion.ts';
import { newestOf, nextMove } from '../client/work/talking.ts';
import { followStates, type Followed } from '../shared/follow-up.ts';
import { agent, at, question } from './work-harness.ts';

const project = '/project';
const entry = (id: string, said: string, more: Partial<Talk> = {}): Talk =>
  talk.parse({
    ...{ id, agent, asked: at(5), sent: null, settled: null, said, answer: `answer to ${id}`, state: 'answered' },
    ...{ via: 'chat', about: null, before: null, error: null, ...more },
  });
const red = entry('red', 'Which red is it?', { asked: at(-9) });
const door = entry('door', 'Who paints the door?', { asked: at(-8) });
const recorded = (entries: Talk[] | null) =>
  discussion.parse({ entries, agents: {}, unplaced: 0, older_dropped: false, why: entries ? null : 'no file' });

type Paseo = Parameters<typeof sendFollowUp>[0];
// The one part of Paseo that a follow-up needs. No status: the agent is closed.
function paseoWith(status: string | null) {
  const sent: unknown[][] = [];
  const paseo = {
    agents: {
      ref: (id: string) => ({
        status,
        archivedAt: null,
        current: () => ({ provider: 'claude' }),
        refresh: async () => status !== null,
        send: async (...message: unknown[]) => void sent.push([id, ...message]),
      }),
    },
  } as unknown as Paseo;
  return { paseo, sent };
}

// Timers are mocked; the file writes behind them are real and need a turn of the loop each.
async function panelAt(t: TestContext, deliver: Deliver<Followed> = async () => 'sent') {
  const folder = await mkdtemp(join(tmpdir(), 'demo-follow-'));
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse(at(0)) });
  const path = join(folder, 'pane', 'follow-ups.json');
  const kept = new FollowUps(path, deliver);
  t.after(async () => {
    kept.stop();
    await rm(folder, { recursive: true, force: true });
  });
  const ask = async (from: Talk, said: string) => {
    const rows = await kept.rows(project);
    await kept.ask(fromHere(talkedAs(from.id, project, [red, door], rows), rows), said);
  };
  const sendOut = async () => {
    t.mock.timers.tick(holdFor);
    for (let turn = 0; turn < 500; turn++) {
      if (!(await kept.rows(project)).some(of => of.state === 'held' || of.state === 'sending')) return;
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.fail('never went out');
  };
  // What stands under each entry a minute later, when nothing is on its way any more.
  const told = async (status: string | null = 'idle', of = project) =>
    (await threadsOf(kept, of, paseoWith(status).paseo, Date.parse(at(1)))).rows.map(row => [
      row.key,
      row.state,
      row.answer,
    ]);
  return { kept, path, ask, sendOut, told };
}

test('two follow-ups to one agent close together each get their own reply, whatever else it noted in between', async t => {
  const { kept, ask, sendOut, told } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await ask(door, 'Can it wait until Monday?');
  await sendOut();
  assert.deepEqual(await told('running'), [
    ['red', 'waiting', null],
    ['door', 'waiting', null],
  ]);
  const between = entry('else', 'Is the ladder back?');
  const wait = entry('r2', 'Can it wait until Monday?', { asked: at(6) });
  await kept.match([red, door, between, wait]);
  assert.deepEqual(await told(), [
    ['red', 'unseen', null],
    ['door', 'answered', 'answer to r2'],
  ]);
  await kept.match([red, door, between, wait, entry('r1', ' And how many\r\ncoats?', { asked: at(7) })]);
  assert.deepEqual(await told(), [
    ['red', 'answered', 'answer to r1'],
    ['door', 'answered', 'answer to r2'],
  ]);
});

test("an entry that could be the reply to two, or one of two, or is older or another agent's, is no reply", async t => {
  const { kept, ask, sendOut, told } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await ask(door, 'And how many coats?');
  await sendOut();
  const coats = (id: string, more: Partial<Talk> = {}) => entry(id, 'And how many coats?', more);
  const states = async (entries: Talk[]) => {
    await kept.match(entries);
    return (await told()).map(([, state]) => state);
  };
  assert.deepEqual(await states([coats('a')]), ['unseen', 'unseen']);
  assert.deepEqual(await states([coats('a'), coats('b')]), ['unseen', 'unseen']);
  assert.deepEqual(await states([coats('old', { asked: at(-1) }), coats('c', { agent: 'other' })]), [
    'unseen',
    'unseen',
  ]);
});

test('an entry noted before the words really went out is no reply to them', async t => {
  let arrive: () => void = () => {};
  const { kept, ask, told } = await panelAt(
    t,
    () =>
      new Promise(resolve => {
        arrive = () => resolve('sent');
      }),
  );
  await ask(red, 'And how many coats?');
  t.mock.timers.tick(holdFor + 4000);
  const early = entry('early', 'And how many coats?', { asked: new Date(Date.now()).toISOString() });
  t.mock.timers.tick(1000);
  arrive();
  await new Promise(resolve => setImmediate(resolve));
  await kept.match([early]);
  assert.deepEqual(await told(), [['red', 'unseen', null]]);
  await kept.match([entry('reply', 'And how many coats?', { asked: new Date(Date.now()).toISOString() })]);
  assert.deepEqual(await told(), [['red', 'answered', 'answer to reply']]);
});

test('a reply that another one could own is not told apart by what else each could own', async t => {
  const { kept, ask, sendOut, told } = await panelAt(t);
  await ask(red, 'What color is the door?');
  await ask(door, 'What color is the door?');
  await sendOut();
  await kept.match([entry('both', 'What color is the door?'), entry('else', 'What color is the frame?')]);
  assert.deepEqual(
    (await told()).map(([, state]) => state),
    ['unseen', 'unseen'],
  );
});

test('an entry with a word more, less or other than his is no reply to him', async t => {
  const { kept, ask, sendOut, told } = await panelAt(t);
  await ask(red, 'Should we paint the door today?');
  await sendOut();
  const others = [
    'Should we paint the door today in red?',
    'Should we not paint the door today?',
    'paint the door today',
  ];
  await kept.match(others.map((said, index) => entry(`other ${index}`, said)));
  for (const said of others) {
    await kept.match([entry('alone', said)]);
    assert.deepEqual(await told(), [['red', 'unseen', null]], said);
  }
});

test('one that was going out when the host stopped gets no reply, and keeps its own from another', async t => {
  const { kept, path, ask } = await panelAt(t, () => new Promise(() => {}));
  await ask(red, 'And how many coats?');
  t.mock.timers.tick(holdFor);
  kept.stop();
  const next = new FollowUps(path, async () => 'sent');
  t.after(() => next.stop());
  const noted = entry('noted', 'And how many coats?');
  await next.match([noted]);
  await next.ask({ kind: 'talk', key: 'door', project, agent, asked: at(-8), said: 'Who?', answer: null }, noted.said);
  t.mock.timers.tick(holdFor);
  await new Promise(resolve => setImmediate(resolve));
  await next.match([noted]);
  assert.deepEqual(
    (await next.rows(project)).map(of => [of.key, of.state, of.reply]),
    [
      ['red', 'sent', undefined],
      ['door', 'sent', undefined],
    ],
  );
  const { rows } = await threadsOf(next, project, paseoWith('running').paseo);
  assert.deepEqual(
    rows.map(({ key, state }) => [key, state]),
    [
      ['red', 'unsure'],
      ['door', 'waiting'],
    ],
  );
});

test('a failed entry and the record of another project are no reply and hide none', async t => {
  const { kept, ask, sendOut, told } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await sendOut();
  const coats = (id: string, more: Partial<Talk> = {}) => entry(id, 'And how many coats?', more);
  await kept.match([coats('there')], '/elsewhere');
  assert.deepEqual(await told(), [['red', 'unseen', null]]);
  await kept.match([coats('failed', { state: 'failed' }), coats('r1')], project);
  assert.deepEqual(await told(), [['red', 'answered', 'answer to r1']]);
});

test('a reply is his only while its entry fits, until the answer is there; that one stays', async t => {
  const { kept, ask, sendOut, told } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await sendOut();
  const noted = (said: string, more: Partial<Talk> = {}) =>
    entry('r1', said, { state: 'asking', answer: null, ...more });
  const seen = async (...entries: Talk[]) => {
    await kept.match(entries);
    return [(await told('running'))[0].slice(1), hungOn(await kept.rows(project), recorded(entries)).taken.has('r1')];
  };
  const coats = noted('And how many coats?');
  assert.deepEqual(await seen(coats), [['waiting', null], true]);
  assert.deepEqual(await seen(noted('Who paints the gate?', { state: 'answered', answer: 'Nobody' })), [
    ['waiting', null],
    false,
  ]);
  assert.deepEqual(await seen(coats, entry('r2', 'And how many coats?')), [['waiting', null], false]);
  assert.deepEqual(await seen({ ...coats, state: 'answered', answer: 'Two' }), [['answered', 'Two'], true]);
  for (const later of [[noted('Who paints the gate?')], [entry('r1', 'Who paints the gate?')], []]) {
    assert.deepEqual(await seen(...later), [['answered', 'Two'], true]);
  }
});

test('while the agent is at work on the last one, another is refused and stays his draft', async t => {
  const { kept, ask, sendOut } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await sendOut();
  const target = fromHere(talkedAs('red', project, [red], []), []);
  assert.equal((await kept.ask(target, 'And when?', async () => true)).refused, true);
  assert.deepEqual((await kept.read()).drafts, { red: 'And when?' });
  assert.equal((await kept.ask(target, 'And when?')).refused, false);
});

test('an agent closed after it got the words leaves "no reply seen yet", never "waiting"', async t => {
  const { ask, sendOut, told } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await sendOut();
  assert.deepEqual(await told(null), [['red', 'unseen', null]]);
});

test('with the record unreadable, what he went on from, his words and the reply already seen still stand', async t => {
  const { kept, ask, sendOut, told } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await ask(door, 'Can it wait until Monday?');
  await sendOut();
  await kept.match([red, door, entry('r1', 'And how many coats?')]);
  await kept.match([]);
  assert.deepEqual(await told(), [
    ['red', 'answered', 'answer to r1'],
    ['door', 'unseen', null],
  ]);
  const data = recorded(null);
  const read = talksOf(data, { line: [], off: false, find: '', limit: 9 }, hungOn(await kept.rows(project), data));
  assert.ok(read.why !== null);
  assert.deepEqual(
    read.kept.map(row => row.id),
    ['door', 'red'],
  );
});

test('a reply stands under its entry and not in the list again; an entry the record dropped stays there', async t => {
  const { kept, ask, sendOut } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await sendOut();
  const reply = entry('r1', 'And how many coats?');
  await kept.match([red, door, reply]);
  const listed = async (entries: Talk[], of = project) => {
    const data = recorded(entries);
    const read = talksOf(data, { line: [agent], off: false, find: '', limit: 9 }, hungOn(await kept.rows(of), data));
    return read.why === null && read.rows.map(row => row.id);
  };
  assert.deepEqual(await listed([red, door, reply]), ['door', 'red']);
  assert.deepEqual(await listed([door, reply]), ['door', 'red']);
  assert.deepEqual(await listed([door], '/elsewhere'), ['door'], 'another project does not show it');
});

test('one project neither shows nor sends on what was said in another', async t => {
  const { kept, ask, sendOut, told } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await sendOut();
  assert.deepEqual(await told('idle', '/elsewhere'), []);
  assert.equal(talkedAs('red', '/elsewhere', [], await kept.rows('/elsewhere')), undefined);
  assert.throws(() => fromHere(undefined, []));
});

test('taken back within the hold it is never sent, and his words are in the box again', async t => {
  let sent = 0;
  const { kept, ask, told } = await panelAt(t, async () => {
    sent++;
    return 'sent';
  });
  await ask(red, 'And how many coats?');
  assert.deepEqual(await told(), [['red', 'held', null]]);
  const { drafts } = await kept.takeBack((await threadsOf(kept, project, paseoWith('idle').paseo)).rows[0].id);
  t.mock.timers.tick(holdFor);
  assert.deepEqual([drafts, sent, await told()], [{ red: 'And how many coats?' }, 0, []]);
});

test('while a follow-up is being handed over it is on its way, however long that takes, and only then waits for the agent', async t => {
  let arrive: () => void = () => {};
  const { kept, ask, sendOut, told } = await panelAt(t, () => new Promise(resolve => (arrive = () => resolve('sent'))));
  await ask(red, 'And how many coats?');
  t.mock.timers.tick(holdFor);
  assert.deepEqual(await told('running'), [['red', 'sending', null]]);
  const next = await kept.ask(talkedAs('red', project, [red], [])!, 'And then?', waitsIn(paseoWith('idle').paseo));
  assert.equal(next.refused, true);
  arrive();
  await sendOut();
  assert.deepEqual(await told('running'), [['red', 'waiting', null]]);
});

test('after a follow-up there is one way on at most: a new one, the same again, or his words when the agent is gone', () => {
  const ways = Object.fromEntries(followStates.map(state => [state, nextMove({ state })]));
  assert.deepEqual(ways, {
    ...{ held: undefined, sending: undefined, waiting: undefined, failed: 'again', gone: 'copy' },
    ...{ unseen: 'goOn', unsure: 'goOn', answered: 'goOn', chat: 'goOn' },
  });
  assert.equal(nextMove(), 'goOn');
});

test('a talk in one row tells his last word with its answer, or how far that is', () => {
  const answered = (said: string, answer: string) => ({ said, state: 'answered', answer }) as const;
  const unseen = { said: 'And then?', state: 'unseen', answer: null } as const;
  const pine = answered('Which wood?', 'Pine');
  assert.deepEqual(newestOf('Oak', []), { said: undefined, answer: 'Oak', open: undefined });
  assert.deepEqual(newestOf('Oak', [pine]), { said: 'Which wood?', answer: 'Pine', open: undefined });
  assert.deepEqual(newestOf('Oak', [pine, unseen]), { said: 'And then?', answer: null, open: 'unseen' });
});

test('one that did not arrive stays where it stands, also after a restart, until it is sent again', async t => {
  const ends = ['failed', 'gone', 'sent'] as const;
  let turn = 0;
  const { kept, path, ask, sendOut, told } = await panelAt(t, async () => ends[turn++]);
  await ask(red, 'And how many coats?');
  await sendOut();
  assert.deepEqual(await told(), [['red', 'failed', null]]);
  await kept.draft('end', '');
  const again = new FollowUps(path, async () => 'sent');
  t.after(() => again.stop());
  assert.deepEqual(
    (await again.rows(project)).map(({ said, state }) => [said, state]),
    [['And how many coats?', 'failed']],
  );
  await ask(red, 'And how many coats?');
  await sendOut();
  assert.deepEqual(await told(), [['red', 'gone', null]]);
  await ask(red, 'And how many coats?');
  await sendOut();
  assert.deepEqual(await told(), [['red', 'unseen', null]]);
});

test('the next follow-up goes on from the last answer, and the agent reads what it is about', async t => {
  const { kept, ask, sendOut } = await panelAt(t);
  await ask(red, 'And how many coats?');
  await sendOut();
  await kept.match([entry('r1', 'And how many coats?')]);
  await ask(red, 'Why two?');
  const { target, said } = (await kept.rows(project))[1];
  assert.deepEqual(target.last, { said: 'And how many coats?', answer: 'answer to r1' });
  const text = followText(target, said);
  assert.ok(text.startsWith('Why two?\n'));
  assert.ok(text.includes('"And how many coats?"') && text.includes('"answer to r1"') && !/\bred\b/.test(text));
});

test('a question an agent asked him is gone on from with what he answered; without an asker there is no way', () => {
  const answered = question({ answer: { at: at(5), choice: 'A', words: 'but matt', by: agent } });
  const from = askedAs(answered, project);
  assert.ok(from);
  assert.deepEqual([from.agent, from.said, from.answer], [agent, 'Which red do you want?', 'Dark red. but matt']);
  const text = followText(from, 'Matt or gloss?');
  assert.ok(text.startsWith('Matt or gloss?\n'));
  assert.ok(text.includes(JSON.stringify(from.said)) && text.includes(JSON.stringify(from.answer)));
  assert.equal(askedAs(question({ by: null }), project), undefined);
});

test('a talk follow-up carries the queue id and recipient even without a board question', async t => {
  const live = paseoWith('idle');
  const { kept, sendOut } = await panelAt(t, sendFollowUp(live.paseo));
  const target = talkedAs('red', project, [red], []);
  assert.ok(target);
  await kept.ask(target, 'Why?', undefined, 'paint');
  await sendOut();
  assert.deepEqual(live.sent[0][2], { activeTurnBehavior: 'steer', messageId: 'watch-paint' });
  const { rows } = await threadsOf(kept, project, live.paseo);
  assert.deepEqual(rows[0], { ...rows[0], press: 'paint', agent: target.agent });
});

test('a question follow-up can be found by the same press in the recipient’s queue', async t => {
  const live = paseoWith('idle');
  const { kept, sendOut } = await panelAt(t, sendFollowUp(live.paseo));
  const target = askedAs(question({ waits: false }), project);
  assert.ok(target);
  await kept.ask(target, 'How many coats?', undefined, 'next coat');
  await sendOut();
  assert.deepEqual(live.sent[0][2], { activeTurnBehavior: 'steer', messageId: 'watch-next-coat' });
  const { rows } = await threadsOf(kept, project, live.paseo);
  assert.equal(rows[0].press, 'next coat');
});

// Paseo joins a steer to a running turn where the agent's provider can; no test here reaches a real one.
test('it goes as a steer to the agent it was said to, and not to one that is gone', async () => {
  const target = talkedAs('red', project, [red], []);
  assert.ok(target);
  const answer: Answer = { said: 'And how many coats?', choice: null, words: null, to: null };
  const live = paseoWith('running');
  assert.equal(await sendFollowUp(live.paseo)(target, answer, false), 'sent');
  assert.deepEqual(live.sent, [[agent, followText(target, answer.said), { activeTurnBehavior: 'steer' }]]);
  const gone = paseoWith(null);
  assert.deepEqual([await sendFollowUp(gone.paseo)(target, answer, false), gone.sent], ['gone', []]);
});

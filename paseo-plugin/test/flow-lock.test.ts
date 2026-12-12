import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { FlowSession } from '../client/flow-session.ts';
import { all, byId, de, loadView, panelServer, readable, scratch, slowTool } from './flow-harness.ts';

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function locked(t: TestContext, seconds: number, prepare: (root: string) => void | Promise<void>) {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await prepare(root);
  const calls = await slowTool(t, folder, seconds);
  const server = panelServer(root);
  const session = new FlowSession(server);
  await session.load();
  const view = await loadView();
  const draw = () => view(session);
  const press = (id: string) => (byId(draw(), id)[0].props.onPress as () => unknown)();
  const field = (id: string) => byId(draw(), id)[0]?.props.value;
  const type = (id: string, value: string) => {
    (byId(draw(), id)[0].props.onChangeText as (value: string) => void)(value);
    return (byId(draw(), id)[0].props.onSubmitEditing as () => unknown)();
  };
  const settled = async () => { for (let waited = 0; session.locked && waited < 30000; waited += 50) await pause(50); };
  const stage = (workflow: string, name: string) => (JSON.parse(de(root, 'show', '--json', '--keep-going')).workflows as { name: string; stages: Record<string, unknown>[] }[])
    .find(flow => flow.name === workflow)!.stages.find(item => item.name === name)!;
  return { root, server, session, draw, press, field, type, settled, stage, calls };
}

const line = (root: string, workflow: string, stage: string) => {
  de(root, 'add', workflow);
  de(root, 'stage', 'add', workflow, stage);
  de(root, 'loop', workflow, stage, '--back-to', 'start');
};
const lastArguments = (calls: string[], count: number) => calls.slice(-count).map(call => call.split(' ').slice(4).join(' '));

test('a second click 0.8 s after the first meets a locked screen while the slowed tool writes, and nothing is written twice', async t => {
  const { session, draw, press, field, settled, stage, calls } = await locked(t, 2.5, root => line(root, 'release', 'check'));
  await press('flow-card-release');
  await press('flow-stage-check');
  const open = all(draw(), element => typeof element.props.onPress === 'function' || element.type === 'TextInput');
  assert.ok(open.length >= 9 && open.every(element => element.props.disabled !== true && element.props.editable !== false));
  await press('flow-rounds-more');
  await pause(800);
  assert.equal(session.locked, true);
  const controls = all(draw(), element => typeof element.props.onPress === 'function' || element.type === 'TextInput');
  assert.equal(controls.length, open.length);
  assert.deepEqual(controls.filter(element => (element.type === 'TextInput' ? element.props.editable !== false : element.props.disabled !== true)), []);
  assert.deepEqual([byId(draw(), 'flow-busy').length, byId(draw(), 'flow-lockable')[0].props.pointerEvents], [1, 'none']);
  const during = readable(draw());
  await press('flow-rounds-more');
  await pause(35);
  await press('flow-line-label-check');
  await press('flow-rounds-less');
  await press('flow-limit-ask');
  await press('flow-back');
  await press('flow-stage-check');
  await press('flow-slot');
  assert.equal(readable(draw()), during);
  await settled();
  await pause(700);
  assert.deepEqual([field('flow-rounds'), stage('release', 'check').rounds, session.ui.view, byId(draw(), 'flow-busy').length], ['1', 1, 'release', 0]);
  assert.deepEqual(lastArguments(await calls(), 1), ['--rounds 1']);
  assert.equal((await calls()).length, 1);
  await press('flow-rounds-more');
  await pause(700);
  await settled();
  assert.deepEqual([field('flow-rounds'), stage('release', 'check').rounds], ['2', 2]);
  assert.deepEqual(lastArguments(await calls(), 2), ['--rounds 1', '--rounds 2']);
  assert.equal((await calls()).length, 2);
});

test('a rounds value still in its wait is written first when another control is used, and that control\'s action follows once', async t => {
  let before = '';
  const { root, session, draw, press, field, settled, stage, calls } = await locked(t, 0.3, async root => {
    line(root, 'release', 'check');
    before = await readFile(join(root, 'docs', 'release', 'README.md'), 'utf8');
    de(root, 'stage', 'add', 'release', 'lint');
    de(root, 'loop', 'release', 'lint', '--back-to', 'start');
  });
  const page = join(root, 'docs', 'release', 'README.md');
  const whole = await readFile(page, 'utf8');
  await press('flow-card-release');
  await press('flow-stage-check');

  await press('flow-rounds-more');
  await press('flow-rounds-more');
  assert.equal((await calls()).length, 0);
  await press('flow-line-label-check');
  await settled();
  assert.deepEqual([field('flow-rounds'), stage('release', 'check').rounds], ['2', 2]);
  assert.deepEqual(lastArguments(await calls(), 9), ['--rounds 2']);

  await press('flow-rounds-more');
  const follow = press('flow-limit-ask');
  await press('flow-limit-close-rejected');
  await press('flow-line-label-lint');
  await follow;
  await settled();
  assert.deepEqual([stage('release', 'check').rounds, stage('release', 'check')['on-limit'], session.ui.selLoop], [3, 'ask', 'check']);
  assert.deepEqual(lastArguments(await calls(), 9), ['--rounds 2', '--rounds 3', '--on-limit ask']);

  await writeFile(page, whole.replace('### `check`', '### `checked`'));
  const broken = await readFile(page, 'utf8');
  await press('flow-rounds-more');
  await press('flow-limit-close-rejected');
  await settled();
  assert.equal((await calls()).length, 4);
  assert.deepEqual(lastArguments(await calls(), 1), ['--rounds 4']);
  assert.deepEqual([await readFile(page, 'utf8'), byId(draw(), 'flow-note-refused').length, session.locked], [broken, 1, false]);

  await writeFile(page, whole);
  await session.load();
  await press('flow-rounds-more');
  await writeFile(page, before);
  await press('flow-line-label-lint');
  await settled();
  assert.equal((await calls()).length, 5);
  assert.deepEqual(lastArguments(await calls(), 1), ['--rounds 1']);
  assert.deepEqual([session.ui.selLoop, byId(draw(), 'flow-line-label-lint').length, stage('release', 'check').rounds], ['check', 0, 1]);
});

test('while a write runs no other workflow can be opened, so its note and its drafts stay with the line it was for', async t => {
  const kept = 'keep this written message';
  const { session, draw, press, field, type, settled, stage, calls } = await locked(t, 1.5, root => {
    de(root, 'add', 'release');
    for (const name of ['build', 'check']) de(root, 'stage', 'add', 'release', name);
    de(root, 'loop', 'release', 'check', '--back-to', 'build', '--tell', kept);
    line(root, 'other', 'review');
  });
  await press('flow-card-release');
  await press('flow-stage-check');
  await press('flow-draw-start');
  const redraw = press('flow-stage-build');
  await pause(300);
  await session.open('other');
  assert.equal(session.ui.view, 'release');
  await redraw;
  assert.deepEqual([byId(draw(), 'flow-note-written').length, byId(draw(), 'flow-note-cleared').length], [1, 0]);
  assert.deepEqual([stage('release', 'check').tell, field('flow-tell')], [kept, kept]);

  const said = 'check this';
  const first = type('flow-tell', said);
  await pause(300);
  await press('flow-back');
  await session.open('other');
  assert.equal(session.ui.view, 'release');
  await first;
  await settled();
  assert.equal(stage('release', 'check').tell, said);
  const sofar = (await calls()).length;
  await press('flow-back');
  await press('flow-card-other');
  await press('flow-stage-review');
  (byId(draw(), 'flow-tell')[0].props.onChangeText as (value: string) => void)(said);
  await pause(100);
  assert.equal(field('flow-tell'), said);
  await (byId(draw(), 'flow-tell')[0].props.onSubmitEditing as () => unknown)();
  await settled();
  assert.equal((await calls()).length, sofar + 1);
  assert.deepEqual([stage('other', 'review').tell, stage('release', 'check').tell], [said, said]);
});

test('a write that fails to return an answer lifts the lock and says so', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  line(root, 'release', 'check');
  await slowTool(t, folder, 0);
  const session = new FlowSession({ ...panelServer(root), act: async () => { await pause(200); throw new Error('no answer'); } });
  await session.load();
  const view = await loadView();
  await session.open('release');
  await session.pickLoop('check');
  const asked = session.pickLimit('ask');
  await pause(50);
  assert.equal(session.locked, true);
  await asked;
  assert.deepEqual([session.locked, byId(view(session), 'flow-note-unknown').length, byId(view(session), 'flow-note-refused').length, byId(view(session), 'flow-busy').length], [false, 1, 0, 0]);
});

test('a click on another control while a typed value is being written is not taken, and the value is written once', async t => {
  const { session, draw, press, settled, stage, calls } = await locked(t, 0.6, root => {
    line(root, 'release', 'check');
    de(root, 'loop', 'release', 'check', '--on-limit', 'ask');
  });
  await press('flow-card-release');
  await press('flow-stage-check');
  const leave = async (id: string, value: string) => {
    (byId(draw(), id)[0].props.onChangeText as (value: string) => void)(value);
    const written = (byId(draw(), id)[0].props.onBlur as () => unknown)();
    await press('flow-limit-close-rejected');
    assert.deepEqual([session.locked, byId(draw(), 'flow-busy').length, byId(draw(), 'flow-limit-close-rejected')[0].props.disabled], [true, 1, true]);
    await written;
    await settled();
  };
  const said = 'send the log too';
  await leave('flow-tell', said);
  assert.deepEqual(lastArguments(await calls(), 9), [`--tell ${said}`]);
  await leave('flow-rounds', '7');
  assert.deepEqual(lastArguments(await calls(), 9), [`--tell ${said}`, '--rounds 7']);
  const now = stage('release', 'check');
  assert.deepEqual([now.tell, now.rounds, now['on-limit']], [said, 7, 'ask']);
  await press('flow-limit-close-rejected');
  await settled();
  assert.equal(stage('release', 'check')['on-limit'], 'close-rejected');
});

test('when the file cannot be read again after a write, nothing can be written until a reading succeeds', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  line(root, 'release', 'check');
  const calls = await slowTool(t, folder, 0);
  const real = panelServer(root);
  let failing = 0;
  let renamed = false;
  const page = join(root, 'docs', 'release', 'README.md');
  const session = new FlowSession({ ...real,
    read: async () => { if (failing > 0) { failing -= 1; throw new Error('no reading'); } return real.read(); },
    act: async action => {
      const done = await real.act(action);
      if (renamed) await writeFile(page, (await readFile(page, 'utf8')).replaceAll('check', 'verify'));
      failing = 1;
      return done;
    } });
  await session.load();
  const view = await loadView();
  const draw = () => view(session);
  const press = (id: string) => (byId(draw(), id)[0].props.onPress as () => unknown)();
  const settled = async () => { await pause(700); for (let waited = 0; session.ui.busy && waited < 20000; waited += 50) await pause(50); };
  await press('flow-card-release');
  await press('flow-stage-check');
  await press('flow-rounds-more');
  await settled();
  assert.deepEqual(lastArguments(await calls(), 9), ['--rounds 1']);
  await press('flow-rounds-more');
  await press('flow-limit-ask');
  await settled();
  assert.equal((await calls()).length, 1);
  assert.deepEqual([byId(draw(), 'flow-stale').length, byId(draw(), 'flow-rounds-more')[0].props.disabled, byId(draw(), 'flow-reread').length], [1, true, 1]);
  assert.equal(byId(draw(), 'flow-reread')[0].props.disabled, undefined);
  await press('flow-reread');
  assert.deepEqual([byId(draw(), 'flow-stale').length, byId(draw(), 'flow-rounds')[0].props.value, byId(draw(), 'flow-rounds-more')[0].props.disabled], [0, '1', false]);
  await press('flow-rounds-more');
  renamed = true;
  await press('flow-limit-ask');
  await settled();
  assert.deepEqual(lastArguments(await calls(), 9), ['--rounds 1', '--rounds 2']);
  assert.equal(byId(draw(), 'flow-stale').length, 1);
  await press('flow-reread');
  await settled();
  assert.equal((await calls()).length, 2);
  assert.deepEqual([byId(draw(), 'flow-stale').length, byId(draw(), 'flow-stage-verify').length, byId(draw(), 'flow-form').length], [0, 1, 0]);
});

test('a reading asked for before a write cannot unlock the screen after that write could not be read back', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  line(root, 'release', 'check');
  const calls = await slowTool(t, folder, 0);
  const real = panelServer(root);
  let failing = 0;
  let release = () => {};
  let held: Promise<void> | undefined = new Promise(resolve => { release = resolve; });
  const session = new FlowSession({ ...real,
    read: async () => { if (failing > 0) { failing -= 1; throw new Error('no reading'); } return real.read(); },
    check: async workflow => {
      const waiting = held;
      held = undefined;
      const answer = await real.check(workflow);
      await waiting;
      return answer;
    },
    act: async action => { const done = await real.act(action); failing = 1; return done; } });
  await session.load();
  const view = await loadView();
  const draw = () => view(session);
  const press = (id: string) => (byId(draw(), id)[0].props.onPress as () => unknown)();
  const settled = async () => { await pause(700); for (let waited = 0; session.ui.busy && waited < 20000; waited += 50) await pause(50); };
  const opening = press('flow-card-release');
  await press('flow-stage-check');
  await press('flow-rounds-more');
  await settled();
  assert.deepEqual([lastArguments(await calls(), 9), byId(draw(), 'flow-stale').length], [['--rounds 1'], 1]);
  release();
  await opening;
  await press('flow-rounds-more');
  await settled();
  assert.equal((await calls()).length, 1);
  assert.deepEqual([byId(draw(), 'flow-stale').length, byId(draw(), 'flow-rounds-more')[0].props.disabled], [1, true]);
  await press('flow-reread');
  assert.deepEqual([byId(draw(), 'flow-stale').length, byId(draw(), 'flow-rounds')[0].props.value], [0, '1']);
  await press('flow-rounds-more');
  await settled();
  assert.deepEqual(lastArguments(await calls(), 9), ['--rounds 1', '--rounds 2']);
});

test('the redraw button pressed inside the rounds wait opens nothing when its stage is gone from the file read back', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  de(root, 'add', 'release');
  for (const name of ['build', 'check']) de(root, 'stage', 'add', 'release', name);
  de(root, 'loop', 'release', 'check', '--back-to', 'build');
  const calls = await slowTool(t, folder, 0);
  const real = panelServer(root);
  const page = join(root, 'docs', 'release', 'README.md');
  const session = new FlowSession({ ...real, act: async action => {
    const done = await real.act(action);
    await writeFile(page, (await readFile(page, 'utf8')).replaceAll('check', 'verify'));
    return done;
  } });
  await session.load();
  const view = await loadView();
  const draw = () => view(session);
  const press = (id: string) => (byId(draw(), id)[0].props.onPress as () => unknown)();
  await press('flow-card-release');
  await press('flow-stage-check');
  await press('flow-rounds-more');
  await press('flow-draw-start');
  assert.deepEqual(lastArguments(await calls(), 9), ['--rounds 1']);
  assert.deepEqual([session.ui.draw, byId(draw(), 'flow-draw').length, byId(draw(), 'flow-stage-verify').length, byId(draw(), 'flow-stage-check').length], [null, 0, 1, 0]);
});

test('a listing asked for while a write is running is taken after it, so a panel opened then starts from the written value', async t => {
  const { server, session, press, settled, stage, calls } = await locked(t, 2, root => line(root, 'release', 'check'));
  await press('flow-card-release');
  await press('flow-stage-check');
  await press('flow-rounds-more');
  await pause(900);
  assert.equal((await calls()).length, 1);
  const again = new FlowSession(server);
  const asked = Date.now();
  await again.load();
  assert.equal(again.workflows[0].stages[1].rounds, '1');
  assert.ok(Date.now() - asked < 20000);
  await settled();
  const view = await loadView();
  const pressAgain = (id: string) => (byId(view(again), id)[0].props.onPress as () => unknown)();
  await pressAgain('flow-card-release');
  await pressAgain('flow-stage-check');
  await pressAgain('flow-rounds-more');
  await pause(700);
  for (let waited = 0; again.locked && waited < 20000; waited += 50) await pause(50);
  assert.deepEqual(lastArguments(await calls(), 9), ['--rounds 1', '--rounds 2']);
  assert.deepEqual([stage('release', 'check').rounds, session.ui.view], [2, 'release']);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { graphOf, layoutOf, boardOf } from '../shared/workflow-core/model.ts';
import { FlowSession, applyAction, nameError, type FlowRpc } from '../shared/workflow-core/session.ts';
import type { FlowAction, FlowReadResult, FlowSaveResult, FlowWorkflow } from '../shared/flow.ts';
import {
  byHand,
  byId,
  de,
  fivePages,
  ids,
  installedAt,
  loadView,
  panelServer,
  pluginFolder,
  realDe,
  readable,
  scratch,
  tree,
  walk,
} from './flow-harness.ts';

type Shown = Extract<FlowReadResult, { state: 'shown' }>;
const command = /\bde\s+flow\b|--[a-z]/;
const pages = async (root: string) =>
  Object.fromEntries(Object.entries(await tree(root)).map(([path, data]) => [path.slice(root.length), data]));
const picture = (flows: FlowWorkflow[]) => flows.map(({ lines: _, ...flow }) => flow);

async function screen(rpc: FlowRpc, width = 1280) {
  const session = new FlowSession(rpc);
  session.width = width;
  await session.load();
  const view = await loadView();
  const draw = () => view(session);
  const press = (id: string) => (byId(draw(), id)[0].props.onPress as () => unknown)();
  const type = async (id: string, value: string) => {
    (byId(draw(), id)[0].props.onChangeText as (value: string) => void)(value);
    await (byId(draw(), id)[0].props.onSubmitEditing as () => unknown)();
  };
  const count = (id: string) => byId(draw(), id).length;
  const pick = async (menu: string, value: string) => {
    await press(`${menu}-open`);
    await press(`${menu}-opt-${value}`);
  };
  const text = (id: string) => readable(byId(draw(), id));
  return { session, draw, press, type, count, pick, text };
}

async function opened(t: TestContext, prepare?: (root: string) => void | Promise<void>, width?: number) {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await prepare?.(root);
  await installedAt(t, folder, pluginFolder);
  const server = panelServer(root);
  return { folder, root, server, ...(await screen({ read: server.read, save: server.save }, width)) };
}

function standIn(first: Shown, answers: (FlowSaveResult | Error)[], later: Shown[] = []) {
  const saves: FlowAction[][] = [];
  const readings = [first, ...later];
  let reads = 0;
  const rpc: FlowRpc = {
    read: async () => readings[Math.min(reads++, readings.length - 1)],
    save: async changes => {
      saves.push(changes);
      const answer = answers[saves.length - 1];
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { rpc, saves };
}

async function editorPages(root: string) {
  fivePages(root);
  const target = join(root, 'docs/dev/README.md');
  const header = await readFile(join(pluginFolder, '../scripts/fixtures/flow-editor/dev.md'), 'utf8');
  const page = await readFile(target, 'utf8');
  await writeFile(target, header + page.slice(page.indexOf('\n---\n', 4) + 5));
}

async function shippedListing(t: TestContext) {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  fivePages(root);
  await installedAt(t, folder, pluginFolder);
  const read = await panelServer(root).read();
  assert.ok(read.state === 'shown');
  return read;
}

test('no state of the shipped pages shows a command or a flag, wide or narrow', async t => {
  for (const width of [1280, 600]) {
    const { session, draw, press, count } = await opened(t, fivePages, width);
    const clean = (where: string) => assert.doesNotMatch(readable(draw()), command, `${width} ${where}`);
    assert.deepEqual(session.workflows.map(flow => flow.name).sort(), ['council', 'dev', 'learn', 'plan', 'review']);
    for (const flow of session.workflows.map(item => item.name)) {
      session.openFlow(flow);
      clean(flow);
      for (const node of ids(draw(), 'node-').filter(id => !id.endsWith('-unsaved'))) {
        await press(node);
        assert.equal(count('sheet'), 1, `${flow} ${node}`);
        clean(`${flow} ${node}`);
      }
      await press('start-pill');
      clean(`${flow} flow sheet`);
      session.select(null);
      await press('trouble-toggle');
      clean(`${flow} trouble`);
      await press('trouble-toggle');
    }
    session.openFlow('overview');
    assert.equal(count('overview'), 1);
    clean('overview');
  }
});

test('the flow picture comes from the page: steps, return lines, hand-offs and the end', async t => {
  const read = await shippedListing(t);
  const dev = graphOf(read.workflows.find(flow => flow.name === 'dev')!);
  assert.deepEqual(
    dev.steps.map(step => [step.id, step.kind]),
    [
      ['scope', 'gate'],
      ['build', 'step'],
      ['verify', 'step'],
      ['review', 'handoff'],
      ['learn', 'step'],
    ],
  );
  assert.deepEqual(
    dev.steps.map(step => step.backs.map(back => back.to)),
    [[], [], ['build'], ['build'], []],
  );
  for (const narrow of [false, true])
    for (const trouble of [false, true]) {
      const laid = layoutOf(dev, { narrow, trouble });
      assert.ok(laid.width > 0 && laid.height > 0);
      for (const step of dev.steps) assert.ok(laid.boxes[step.id], step.id);
      assert.ok(laid.boxes[':start'] && laid.boxes[':end']);
    }
  const board = boardOf(read.workflows, { cw: 300, ch: 120, gx: 200, gy: 100 });
  assert.equal(board.cards.length, 5);
});

test('a first flow and its first step made on the empty screen are saved as the same commands write them', async t => {
  const { root, folder, session, press, type, count, text } = await opened(t);
  assert.equal(count('empty-state'), 1);
  await press('empty-new');
  await type('add-flow-name', 'Bad Name');
  assert.equal(count('add-flow-error'), 1);
  assert.equal(session.draft.length, 0);
  await type('add-flow-name', 'release');
  assert.equal(count('flow-new'), 1);
  await press('ins-start');
  session.typeInsert('start');
  await press('pop-step');
  assert.equal(count('pop-error'), 1);
  session.typeInsert('check');
  await press('pop-step');
  assert.equal(text('sheet-title').trim(), 'check');
  assert.deepEqual(await pages(root), {});
  await press('draft-save');
  assert.equal(session.ui.save?.state, 'saved');
  assert.equal(session.draft.length, 0);
  const other = join(folder, 'other');
  await mkdir(other);
  de(other, 'add', 'release');
  de(other, 'stage', 'add', 'release', 'check', '--after', 'start');
  assert.deepEqual(
    await readFile(join(root, 'docs/release/README.md')),
    await readFile(join(other, 'docs/release/README.md')),
  );
});

test('the result menus list every step; each step that cannot be taken is disabled with its own reason, and taking one does nothing', async t => {
  const { session, press, count, text, draw } = await opened(t, fivePages);
  session.openFlow('dev');
  await press('node-scope');
  await press('fail-to-open');
  assert.ok(text('fail-to-why-scope').trim());
  assert.equal(byId(draw(), 'fail-to-opt-scope')[0].props.onPress, undefined);
  for (const step of ['build', 'verify', 'review']) {
    assert.ok(text(`fail-to-why-${step}`).trim());
    assert.equal(byId(draw(), `fail-to-opt-${step}`)[0].props.onPress, undefined);
  }
  assert.ok(text('fail-to-note').trim());
  await press('node-verify');
  await press('fail-to-open');
  assert.ok(text('fail-to-why-verify').trim());
  assert.equal(byId(draw(), 'fail-to-opt-verify')[0].props.onPress, undefined);
  assert.equal(count('fail-to-why-build'), 0);
  assert.equal(count('fail-to-note'), 0);
  assert.equal(typeof byId(draw(), 'fail-to-opt-build')[0].props.onPress, 'function');
  await press('node-review');
  await press('answer-REJECTED-open');
  for (const step of ['scope', 'build', 'verify', 'review']) assert.equal(count(`answer-REJECTED-opt-${step}`), 1);
  assert.ok(text('answer-REJECTED-why-review').trim());
  assert.equal(byId(draw(), 'answer-REJECTED-opt-review')[0].props.onPress, undefined);
  assert.ok(text('answer-REJECTED-why-learn').trim());
  assert.equal(byId(draw(), 'answer-REJECTED-opt-learn')[0].props.onPress, undefined);
  assert.equal(typeof byId(draw(), 'answer-REJECTED-opt-build')[0].props.onPress, 'function');
});

test('changes made on a step sheet are saved as the same commands write them', async t => {
  const { root, folder, session, press, type, pick, count } = await opened(t, editorPages);
  const other = join(folder, 'other');
  await cp(root, other, { recursive: true });
  const before = await pages(root);

  session.openFlow('dev');
  await press('node-verify');
  await type('in-description', 'Checks the head against the scope.');
  await pick('rounds', '3');
  await pick('on-limit', 'ask');
  await press('node-build');
  await press('skill-add-open');
  await press('skill-opt-delegated-engineering:verify');
  await type('in-skill-if/delegated-engineering:verify', 'the change touches a page');
  await press('skill-x-delegated-engineering:number-guards');
  await press('ins-build');
  session.typeInsert('smoke-check');
  await press('pop-gate');
  await pick('fail-to', 'build');
  assert.equal(count('uncapped'), 1);
  await press('node-learn');
  await press('ask-yes');
  await press('node-review');
  await press('wait-no');
  session.openFlow('review');
  await press('node-intake');
  await type('in-branch/review', 'the head is pinned and read');

  assert.deepEqual(await pages(root), before);
  assert.equal(session.draftPages.length, 2);
  await press('draft-save');
  assert.equal(session.ui.save?.state, 'saved');

  de(other, 'set', 'dev', 'verify', '--description', 'Checks the head against the scope.');
  de(other, 'loop', 'dev', 'verify', '--rounds', '3');
  de(other, 'loop', 'dev', 'verify', '--on-limit', 'ask');
  de(
    other,
    'set',
    'dev',
    'build',
    '--skill',
    'delegated-engineering:build',
    '--skill',
    'delegated-engineering:verify=the change touches a page',
  );
  de(other, 'stage', 'add', 'dev', 'smoke-check', '--after', 'build');
  de(other, 'set', 'dev', 'smoke-check', '--gate');
  de(other, 'loop', 'dev', 'smoke-check', '--back-to', 'build');
  de(other, 'set', 'dev', 'learn', '--gate');
  de(other, 'call', 'dev', 'review', '--to', 'review', '--no-wait');
  de(other, 'branch', 'review', 'intake', '--to', 'review', '--if', 'the head is pinned and read');
  assert.deepEqual(await pages(root), await pages(other));
});

test('a branch inserted on the screen is saved as the same commands write it, and its step shows the condition', async t => {
  const { root, folder, session, press, type, count } = await opened(t, fivePages);
  const other = join(folder, 'other');
  await cp(root, other, { recursive: true });

  session.openFlow('dev');
  await press('ins-build');
  session.typeInsert('deploy-check');
  await press('pop-branch');
  assert.equal(count('pop-error'), 1);
  assert.equal(session.draft.length, 0);
  session.typeCond('the change touches a deploy file');
  await press('pop-branch');
  assert.equal(count('cond-deploy-check'), 1);
  await press('draft-save');
  assert.equal(session.ui.save?.state, 'saved');

  de(other, 'stage', 'add', 'dev', 'deploy-check', '--after', 'build');
  de(other, 'set', 'dev', 'deploy-check', '--if', 'the change touches a deploy file');
  assert.deepEqual(await pages(root), await pages(other));
});

test('the draft the screen draws is the picture the tool gives after the same commands', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await installedAt(t, folder, pluginFolder);
  const server = panelServer(root);
  let drawn: FlowWorkflow[] = [];
  for (const [index, action] of walk.entries()) {
    const next = applyAction(drawn, action);
    assert.ok(typeof next !== 'string', `${action.kind} ${next}`);
    drawn = next;
    de(root, ...byHand[index].slice(1));
    const read = await server.read();
    assert.ok(read.state === 'shown');
    assert.deepEqual(picture(drawn), picture(read.workflows), `after ${action.kind}`);
  }
});

test('a page changed since it was read keeps the draft and writes nothing', async t => {
  const { root, session, press, count } = await opened(t, fivePages);
  session.openFlow('dev');
  await press('node-learn');
  await press('ask-yes');
  const page = join(root, 'docs/dev/README.md');
  await writeFile(page, `${await readFile(page, 'utf8')}\nA line someone else added.\n`);
  const before = await pages(root);
  await press('draft-save');
  assert.equal(session.ui.save?.state, 'stale');
  assert.equal(session.draft.length, 1);
  assert.deepEqual(await pages(root), before);
  await press('draft-reload');
  assert.equal(session.draft.length, 1);
  await press('draft-save');
  assert.equal(session.ui.save?.state, 'saved');
  assert.equal(count('saved-lines'), 1);
});

test('a refused change and a lost answer are each one sentence of the screen and keep the draft', async t => {
  const read = await shippedListing(t);
  for (const answer of [
    { state: 'refused-problem', index: 0, refusal: 'clauses' } as FlowSaveResult,
    new Error('de flow loop --rounds: boom'),
  ]) {
    const { rpc, saves } = standIn(read, [answer]);
    const { session, draw, press, count } = await screen(rpc);
    session.openFlow('dev');
    await press('node-learn');
    await press('ask-yes');
    await press('draft-save');
    assert.equal(saves.length, 1);
    assert.equal(session.ui.save?.state, answer instanceof Error ? 'unknown' : 'failed');
    assert.equal(count('save-problem'), 1);
    assert.equal(session.draft.length, 1);
    assert.doesNotMatch(readable(draw()), /boom|de flow|--rounds/);
  }
});

test('a draft can be undone line by line and discarded', async t => {
  const read = await shippedListing(t);
  const { rpc, saves } = standIn(read, []);
  const { session, press, count } = await screen(rpc);
  session.openFlow('dev');
  await press('node-learn');
  await press('ask-yes');
  await press('node-verify');
  await press('ask-yes');
  await press('ask-no');
  assert.equal(session.draft.length, 1);
  await press('draft-expand');
  assert.equal(count('draft-lines'), 1);
  await press('undo-0');
  assert.equal(session.draft.length, 0);
  await press('node-learn');
  await press('ask-yes');
  session.askDiscard();
  session.discard();
  assert.equal(session.draft.length, 0);
  assert.equal(saves.length, 0);
});

test('a page that cannot be read is named and offers no change', async t => {
  const { session, draw, press, count } = await opened(t, async root => {
    fivePages(root);
    const page = join(root, 'docs/review/README.md');
    await writeFile(page, (await readFile(page, 'utf8')).replace('stages:', 'stages: [broken'));
  });
  assert.equal(session.unreadable.length, 1);
  await press('rail-review');
  assert.equal(count('unreadable-banner'), 1);
  assert.equal(ids(draw(), 'node-').length, 0);
  assert.doesNotMatch(readable(draw()), command);
});

test('an extension the project has not turned on is drawn greyed', async t => {
  const on = await opened(t, editorPages);
  on.session.openFlow('dev');
  await on.press('node-build');
  const off = byId(on.draw(), 'ext-build-roborev')[0];
  assert.equal((off.props.style as { opacity: number }).opacity, 0.5);
  const turned = await opened(t, async root => {
    await editorPages(root);
    await writeFile(
      join(root, '.delegated-engineering.yaml'),
      'state: .spacedock-state\nextensions:\n  dev: [roborev]\n',
    );
  });
  turned.session.openFlow('dev');
  await turned.press('node-build');
  assert.equal((byId(turned.draw(), 'ext-build-roborev')[0].props.style as { opacity: number }).opacity, 1);
});

test('a name the tool would refuse is refused on the screen', () => {
  assert.equal(nameError('release', [], '流程'), '');
  for (const bad of ['', 'Bad Name', 'a_b', '-a']) assert.notEqual(nameError(bad, [], '流程'), '', bad);
  assert.notEqual(nameError('dev', ['dev'], '流程'), '');
});

test('screen name validation agrees with the real tool for workflows and stages', async t => {
  const { root, folder } = await opened(t, root => {
    de(root, 'add', 'release');
  });
  const names = [
    'ab',
    'a',
    'check-2',
    '9lives',
    'x9',
    'true',
    'false',
    'yes',
    'no',
    'on',
    'off',
    'null',
    'nan',
    'inf',
    'none',
    'maybe',
    'a--b',
    'ab-',
    '2x',
  ];
  for (const [index, name] of names.entries()) {
    const stage = spawnSync(realDe, ['flow', 'stage', 'add', 'release', name], { cwd: root }).status === 0;
    assert.equal(nameError(name, [], '步驟') === '', stage, `stage ${name}`);
    const project = join(folder, `names-${index}`);
    await mkdir(project);
    const workflow = spawnSync(realDe, ['flow', 'add', name], { cwd: project }).status === 0;
    assert.equal(nameError(name, [], '流程') === '', workflow, `workflow ${name}`);
  }
});

test('a lost save answer keeps only changes that did not land', async t => {
  const { server, root } = await opened(t, fivePages);
  const { session, press, pick } = await screen({
    read: server.read,
    save: async () => {
      de(root, 'loop', 'dev', 'verify', '--rounds', '3');
      throw new Error('lost');
    },
  });
  session.openFlow('dev', 'verify');
  await pick('rounds', '3');
  await pick('on-limit', 'ask');
  await press('draft-save');
  assert.deepEqual(
    session.draft.map(action => action.kind),
    ['on-limit'],
  );
  assert.equal(session.stage?.rounds, '3');
  assert.equal(session.canSave, true);
});

for (const action of ['undo', 'edit'] as const) {
  test(`stale save keeps reload and conflicts after ${action}`, async t => {
    const { root, session, press, pick, count } = await opened(t, fivePages);
    session.openFlow('dev', 'verify');
    await pick('rounds', '3');
    await pick('on-limit', 'ask');
    de(root, 'loop', 'dev', 'verify', '--rounds', '5', '--on-limit', 'close-rejected');
    const changed = await pages(root);
    await press('draft-save');
    await session.save();
    assert.deepEqual(await pages(root), changed);
    if (action === 'undo') await press('undo-0');
    else await pick('rounds', '4');
    assert.equal(count('draft-reload'), 1);
    assert.equal(session.canSave, false);
    await press('draft-reload');
    assert.notEqual(session.conflict(0), undefined);
    assert.equal(session.canSave, false);
    await session.save();
    assert.deepEqual(await pages(root), changed);
  });
}

test('discarding a stale draft allows a new edit to save after a fresh read', async t => {
  const { root, session, press, pick } = await opened(t, fivePages);
  session.openFlow('dev', 'verify');
  await pick('rounds', '3');
  de(root, 'loop', 'dev', 'verify', '--rounds', '5');
  await press('draft-save');
  await press('draft-discard');
  session.openFlow('review', 'intake');
  session.setGate(true);
  assert.equal(session.canSave, true);
  await press('draft-save');
  assert.equal(session.draft.length, 0);
  assert.equal(
    JSON.parse(de(root, 'show', '--json', 'dev')).workflows[0].stages.find((s: { name: string }) => s.name === 'verify')
      .rounds,
    5,
  );
});

test('discard before conflict reread refreshes before writing a new draft', async t => {
  const { root, server } = await opened(t, fivePages);
  let reads = 0;
  let unavailable = false;
  const { session, press, pick } = await screen({
    read: () => {
      reads++;
      return unavailable ? Promise.reject(new Error('unavailable')) : server.read();
    },
    save: server.save,
  });
  session.openFlow('dev', 'verify');
  await pick('rounds', '3');
  de(root, 'loop', 'dev', 'verify', '--rounds', '5');
  await press('draft-save');
  session.discard();
  session.openFlow('review', 'intake');
  session.setGate(true);
  assert.equal(session.canSave, true);
  const before = reads;
  unavailable = true;
  await press('draft-save');
  assert.equal(reads, before + 1);
  assert.equal(session.locked, true);
  assert.equal(session.draft.length, 1);
  unavailable = false;
  await press('flow-retry');
  await press('draft-save');
  assert.equal(session.draft.length, 0);
  assert.equal(
    JSON.parse(de(root, 'show', '--json', 'dev')).workflows[0].stages.find((s: { name: string }) => s.name === 'verify')
      .rounds,
    5,
  );
});

test('a new edit after discarding a refused draft cannot overwrite an unseen change', async t => {
  const { root, session, press, pick } = await opened(t, fivePages);
  session.openFlow('dev', 'verify');
  await pick('rounds', '4');
  de(root, 'loop', 'dev', 'verify', '--rounds', '5');
  await press('draft-save');
  session.discard();
  session.openFlow('dev', 'verify');
  await pick('rounds', '3');
  await press('draft-save');
  assert.equal(
    JSON.parse(de(root, 'show', '--json', 'dev')).workflows[0].stages.find((s: { name: string }) => s.name === 'verify')
      .rounds,
    5,
  );
  assert.notEqual(session.conflict(0), undefined);
  assert.equal(session.canSave, false);
});

test('undoing the last stale item leaves a reload before a new edit', async t => {
  const { root, session, press, pick, count } = await opened(t, fivePages);
  session.openFlow('dev', 'verify');
  await pick('rounds', '4');
  de(root, 'loop', 'dev', 'verify', '--rounds', '5');
  await press('draft-save');
  await press('undo-0');
  session.dismiss();
  assert.equal(count('draft-reload'), 1);
  await pick('rounds', '3');
  assert.equal(count('draft-reload'), 1);
  await press('draft-reload');
  assert.notEqual(session.conflict(0), undefined);
  assert.equal(session.canSave, false);
});

test('a pending save locks the draft and sends the digests of both touched pages once', async t => {
  const read = await shippedListing(t);
  const calls: { changes: FlowAction[]; digests: Record<string, string> }[] = [];
  let finish!: (answer: FlowSaveResult) => void;
  const { session, press } = await screen({
    read: async () => read,
    save: (changes, digests) => {
      calls.push({ changes, digests });
      return new Promise(resolve => {
        finish = resolve;
      });
    },
  });
  session.openFlow('dev', 'build');
  await press('ask-yes');
  session.openFlow('review', 'intake');
  await press('ask-yes');
  const changes = [...session.draft];
  assert.equal(changes.length, 2);
  const saving = press('draft-save');
  await press('draft-save');
  await press('ask-no');
  assert.equal(session.locked, true);
  assert.deepEqual(session.draft, changes);
  assert.deepEqual(calls, [
    {
      changes,
      digests: Object.fromEntries(
        ['dev', 'review'].map(name => {
          const path = `docs/${name}/README.md`;
          return [path, read.digests![path]];
        }),
      ),
    },
  ]);
  finish({ state: 'saved', problems: [] });
  await saving;
  assert.deepEqual(session.draft, []);
});

for (const lost of [true, false])
  for (const blind of [true, false]) {
    test(`interleaved writes settle after save (lost reply ${lost}, failed reread ${blind})`, async t => {
      const { server, root } = await opened(t, fivePages);
      let unavailable = false;
      const { session, press, pick } = await screen({
        read: () => (unavailable ? Promise.reject(new Error('unavailable')) : server.read()),
        save: async (changes, digests) => {
          const done = await server.save(changes, digests);
          unavailable = blind;
          if (lost) throw new Error('lost');
          return done;
        },
      });
      session.openFlow('dev', 'verify');
      await pick('rounds', '3');
      await pick('on-limit', 'ask');
      await pick('rounds', '4');
      await press('draft-save');
      const flow = JSON.parse(de(root, 'show', '--json', 'dev')).workflows[0];
      const persisted = flow.stages.find((s: { name: string }) => s.name === 'verify');
      assert.deepEqual([persisted.rounds, persisted['on-limit']], [4, 'ask']);
      assert.equal(session.locked, blind);
      if (blind) {
        const before = [...session.draft];
        session.setRounds('5');
        assert.deepEqual(session.draft, before);
        unavailable = false;
        await session.reload();
      }
      assert.deepEqual([session.locked, session.draft, session.canSave], [false, [], false]);
    });
  }

test('docs closed to writing leaves the files intact and the refused edit in the draft', async t => {
  const { root, session, press } = await opened(t, fivePages);
  const before = await pages(root);
  session.openAdding();
  session.typeAdding('other');
  session.addFlow();
  const docs = join(root, 'docs');
  await chmod(docs, 0o555);
  try {
    await press('draft-save');
  } finally {
    await chmod(docs, 0o755);
  }
  assert.equal(session.ui.save?.state, 'failed');
  assert.equal(session.draft.length, 1);
  assert.deepEqual(await pages(root), before);
});

test('undo of two limit picks restores the first pick', async t => {
  const { session, press, pick } = await opened(t, fivePages);
  session.openFlow('dev', 'verify');
  await pick('on-limit', 'ask');
  await pick('on-limit', 'close-rejected');
  assert.equal(session.draft.length, 2);
  await press('draft-expand');
  await press('undo-1');
  assert.equal(session.stage?.['on-limit'], 'ask');
});

test('taking the file after a conflict reads the changed value and drops the draft', async t => {
  const { root, session, press, pick } = await opened(t, fivePages);
  session.openFlow('dev', 'verify');
  await pick('rounds', '3');
  de(root, 'loop', 'dev', 'verify', '--rounds', '5');
  const before = await pages(root);
  await press('draft-save');
  assert.equal(session.ui.save?.state, 'stale');
  await press('draft-discard');
  assert.deepEqual([session.stage?.rounds, session.draft], ['5', []]);
  assert.deepEqual(await pages(root), before);
});

test('resolving one field cannot authorize another field after a draft item is removed', async t => {
  const { session, root, press, pick } = await opened(t, fivePages);
  session.openFlow('dev', 'verify');
  await pick('rounds', '3');
  await pick('on-limit', 'ask');
  de(root, 'loop', 'dev', 'verify', '--rounds', '5', '--on-limit', 'close-rejected');
  const changed = await pages(root);
  await press('draft-save');
  await press('draft-reload');
  assert.equal(session.canSave, false);
  await press('keep-0');
  await press('undo-0');
  await session.save();
  assert.deepEqual(await pages(root), changed);
  assert.equal(session.canSave, false);
  await press('keep-0');
  await press('draft-save');
  const verify = JSON.parse(de(root, 'show', '--json', 'dev')).workflows[0].stages.find(
    (s: { name: string }) => s.name === 'verify',
  );
  assert.deepEqual([verify.rounds, verify['on-limit']], [5, 'ask']);
});

test('a new message on a return line stays in the file until its own conflict is resolved', async t => {
  const { session, root, press, pick } = await opened(t, fivePages);
  session.openFlow('dev', 'verify');
  await pick('fail-to', 'scope');
  de(root, 'loop', 'dev', 'verify', '--tell', 'New instructions');
  const changed = await pages(root);
  await press('draft-save');
  await press('draft-reload');
  assert.equal(session.canSave, false);
  await press('undo-0');
  assert.deepEqual(await pages(root), changed);
  assert.equal(session.stage?.tell, 'New instructions');
});

test('a failed conflict reread still requires a choice after retry', async t => {
  const { server, root } = await opened(t, fivePages);
  let unavailable = false;
  const { session, press, pick } = await screen({
    read: () => (unavailable ? Promise.reject(new Error('unavailable')) : server.read()),
    save: server.save,
  });
  session.openFlow('dev', 'verify');
  await pick('rounds', '3');
  de(root, 'loop', 'dev', 'verify', '--rounds', '5');
  const changed = await pages(root);
  await press('draft-save');
  unavailable = true;
  await press('draft-reload');
  assert.equal(session.locked, true);
  unavailable = false;
  await press('flow-retry');
  assert.deepEqual([session.locked, session.canSave], [false, false]);
  await session.save();
  assert.deepEqual(await pages(root), changed);
});

test('a missing tool leaves the editor without write controls', async () => {
  for (const why of ['absent', 'unusable'] as const) {
    const { session, count } = await screen({
      read: async () => ({ state: 'no-tool', why }),
      save: async () => assert.fail(),
    });
    assert.deepEqual([count('flow-no-tool'), count('draft-save'), count('graph'), session.canSave], [1, 0, 0, false]);
  }
});

for (const [lost, blind] of [
  [true, false],
  [false, true],
  [true, true],
]) {
  test(`a redrawn return line settles after save (lost reply ${lost}, failed reread ${blind})`, async t => {
    const { server } = await opened(t, fivePages);
    let down = false;
    const { session, pick, press } = await screen({
      read: () => (down ? Promise.reject(new Error('offline')) : server.read()),
      save: async (actions, digests) => {
        const done = await server.save(actions, digests);
        down = blind;
        if (lost) throw new Error('lost');
        return done;
      },
    });
    session.openFlow('dev', 'verify');
    await pick('fail-to', 'scope');
    await pick('fail-to', 'build');
    await press('draft-save');
    down = false;
    if (blind) await press('flow-retry');
    assert.deepEqual([session.draft, session.canSave], [[], false]);
  });
}

test('undoing a new return line also removes its dependent limit without writing the page', async t => {
  const { session, root, press, pick } = await opened(t, fivePages);
  const before = await pages(root);
  session.openFlow('review', 'repair');
  await pick('fail-to', 'review');
  await pick('rounds', '3');
  await pick('on-limit', 'ask');
  await press('draft-expand');
  await press('undo-2');
  assert.deepEqual(
    session.draft.map(action => action.kind),
    ['back-to', 'rounds'],
  );
  await press('undo-0');
  assert.deepEqual([session.draft, session.canSave], [[], false]);
  assert.deepEqual(await pages(root), before);
});

test('a Review repair return and a Dev retry limit save the same two pages as the commands', async t => {
  const { root, folder, session, press, pick } = await opened(t, fivePages);
  const other = join(folder, 'other');
  await cp(root, other, { recursive: true });
  session.openFlow('review', 'repair');
  await pick('fail-to', 'review');
  session.openFlow('dev', 'verify');
  await pick('rounds', '3');
  await pick('on-limit', 'ask');
  await press('draft-expand');
  await press('undo-2');
  assert.deepEqual(
    session.draft.map(action => action.kind),
    ['back-to', 'rounds'],
  );
  assert.deepEqual(await pages(root), await pages(other));
  const drafted = picture(session.workflows);
  await press('draft-save');
  de(other, 'loop', 'review', 'repair', '--back-to', 'review');
  de(other, 'loop', 'dev', 'verify', '--rounds', '3');
  assert.deepEqual(await pages(root), await pages(other));
  assert.deepEqual([picture(session.workflows), session.draft], [drafted, []]);
});

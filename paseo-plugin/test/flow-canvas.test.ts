import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { FlowSession, applyAction, nameError, type FlowRpc } from '../client/flow-session.ts';
import { flowArguments } from '../server/flow.ts';
import type { FlowAction, FlowReadResult, FlowSaveResult, FlowWorkflow } from '../shared/flow.ts';
import { all, byId, de, fivePages, ids, installedAt, loadView, panelServer, pluginFolder, readable, realDe, scratch, slowTool, toolAt, tree } from './flow-harness.ts';

type Shown = Extract<FlowReadResult, { state: 'shown' }>;
const command = /\bde\s+flow\b|--[a-z]/;
const pages = (root: string) => tree(join(root, 'docs')).then(Object.values);
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const picture = (flows: FlowWorkflow[]) => flows.map(({ lines: _, ...flow }) => flow);
const lined = (root: string) => { de(root, 'add', 'release'); de(root, 'stage', 'add', 'release', 'check'); de(root, 'loop', 'release', 'check', '--back-to', 'start'); };
const listing = (root: string) => JSON.parse(de(root, 'show', '--json', '--keep-going')) as { workflows: { name: string; stages: Record<string, unknown>[] }[] };

async function screen(rpc: FlowRpc) {
  const session = new FlowSession(rpc);
  await session.load();
  const view = await loadView();
  const draw = () => view(session);
  const press = (id: string) => (byId(draw(), id)[0].props.onPress as () => unknown)();
  const type = async (id: string, value: string, then: 'onSubmitEditing' | 'onBlur' = 'onSubmitEditing') => {
    (byId(draw(), id)[0].props.onChangeText as (value: string) => void)(value);
    await (byId(draw(), id)[0].props[then] as () => unknown)();
  };
  const field = (id: string) => byId(draw(), id)[0]?.props.value;
  const count = (id: string) => byId(draw(), id).length;
  const pick = async (menu: string, value: string) => { await press(`${menu}-open`); await press(`${menu}-opt-${value}`); };
  return { session, draw, press, type, field, count, pick };
}

async function opened(t: TestContext, prepare?: (root: string) => void | Promise<void>) {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await prepare?.(root);
  await installedAt(t, folder, pluginFolder);
  const server = panelServer(root);
  const calls: string[] = [];
  const rpc: FlowRpc = { read: server.read, save: (changes, digests) => { calls.push(`save ${changes.length}`); return server.save(changes, digests); } };
  return { folder, root, server, calls, ...(await screen(rpc)) };
}

function standIn(first: Shown, answers: (FlowSaveResult | Error)[], later: Shown[] = []) {
  const saves: { changes: FlowAction[]; digests: Record<string, string> }[] = [];
  const readings = [first, ...later];
  let reads = 0;
  const rpc: FlowRpc = {
    read: async () => readings[Math.min(reads++, readings.length - 1)],
    save: async (changes, digests) => {
      saves.push({ changes, digests });
      const answer = answers[saves.length - 1];
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
  return { rpc, saves, reads: () => reads };
}
const digest = (letter: string) => letter.repeat(64);
const two = (rounds?: string): Shown => ({ state: 'shown', project: 'demo', unreadable: [], committed: [],
  digests: { 'docs/alpha/README.md': digest('a'), 'docs/beta/README.md': digest('b') },
  workflows: [{ name: 'alpha', path: 'docs/alpha/README.md', lines: [], stages: [{ name: 'start', initial: true }, { name: 'check', 'feedback-to': 'start', ...(rounds ? { rounds } : {}) }, { name: 'done', terminal: true }] },
    { name: 'beta', path: 'docs/beta/README.md', lines: [], stages: [{ name: 'start', initial: true }, { name: 'done', terminal: true }] }] });

test('an empty project says so and offers one way in; the first workflow stays a draft until one save writes the page the same commands write', async t => {
  const { root, folder, calls, session, draw, press, type, field, count, pick } = await opened(t);
  assert.deepEqual([count('flow-empty'), count('flow-add-first'), count('flow-add'), ids(draw(), 'flow-lane-head-')], [1, 1, 0, []]);
  await press('flow-add-first');
  await type('flow-dialog-name', 'release');
  assert.deepEqual([count('flow-empty'), ids(draw(), 'flow-lane-head-'), ids(draw(), 'flow-stage-release-')], [0, ['flow-lane-head-release'], ['flow-stage-release-start', 'flow-stage-release-done']]);
  await press('flow-slot-release');
  await type('flow-dialog-name', 'check');
  assert.deepEqual(session.ui.sel, { t: 'stage', wf: 'release', stage: 'check' });
  await pick('flow-ret', 'start');
  await type('flow-rounds', '2');
  await pick('flow-limit', 'ask');
  await type('flow-tell', 'fix what "check" found, then send it back', 'onBlur');
  assert.deepEqual([session.draft.length, field('flow-tell')], [6, 'fix what "check" found, then send it back']);
  await press('flow-bar-undo');
  assert.deepEqual([session.draft.length, field('flow-tell'), field('flow-rounds'), calls, Object.keys(await tree(root))], [5, '', '2', [], []]);
  const drafted = picture(session.workflows);
  await press('flow-bar-save');
  assert.equal(count('flow-sheet'), 1);
  await press('flow-sheet-save');
  assert.deepEqual([calls, session.draft, session.ui.note?.kind, count('flow-sheet')], [['save 5'], [], 'done', 0]);
  const other = join(folder, 'other');
  await mkdir(other);
  de(other, 'add', 'release');
  de(other, 'stage', 'add', 'release', 'check');
  de(other, 'loop', 'release', 'check', '--back-to', 'start');
  de(other, 'loop', 'release', 'check', '--rounds', '2');
  de(other, 'loop', 'release', 'check', '--on-limit', 'ask');
  assert.deepEqual(await tree(join(root, 'docs')).then(Object.values), await tree(join(other, 'docs')).then(Object.values));
  assert.deepEqual(picture(session.workflows), drafted);
});

test('the five shipped pages are five lanes, with the stages, return lines and hand-offs their pages declare', async t => {
  const { root, session, draw, calls } = await opened(t, fivePages);
  const pages = listing(root).workflows;
  assert.deepEqual(ids(draw(), 'flow-lane-head-'), ['council', 'dev', 'learn', 'plan', 'review'].map(name => `flow-lane-head-${name}`));
  const stages = pages.flatMap(flow => flow.stages.map(stage => ({ flow: flow.name, ...stage }) as Record<string, unknown> & { flow: string; name: string }));
  assert.deepEqual(ids(draw(), 'flow-stage-').sort(), stages.map(stage => `flow-stage-${stage.flow}-${stage.name}`).sort());
  assert.deepEqual(ids(draw(), 'flow-arc-').filter(id => !id.includes('-label-')).sort(), stages.filter(stage => stage['feedback-to']).map(stage => `flow-arc-${stage.flow}-${stage.name}`).sort());
  const handed = stages.filter(stage => stage.calls);
  assert.ok(handed.length >= 4);
  assert.deepEqual(ids(draw(), 'flow-port-').sort(), handed.map(stage => `flow-port-${stage.flow}-${stage.name}`).sort());
  for (const stage of handed) {
    const drawn = byId(draw(), `flow-link-${stage.flow}-${stage.name}-line`)[0].props.style as { borderStyle: string };
    assert.equal(drawn.borderStyle, stage.wait ? 'solid' : 'dashed', `${stage.flow}/${stage.name}`);
    assert.equal(byId(draw(), `flow-result-label-${stage.flow}-${stage.name}`).length, stage.wait ? 1 : 0);
  }
  const returning = stages.flatMap(stage => ((stage['on-result'] as string[] | undefined) ?? []).filter(pair => !pair.endsWith('=next')).map(pair => `flow-result-arc-${stage.flow}-${stage.name}-${pair.split('=')[0]}`));
  assert.deepEqual(ids(draw(), 'flow-result-arc-').filter(id => !id.includes('-label-')).sort(), returning.sort());
  assert.deepEqual([session.draft, calls], [[], []]);
});

test('unsaved changes on a shipped page reach no server call and no file; undo takes back the last and cancelling a line takes its limit with it', async t => {
  const { root, session, press, type, pick, count, calls, draw } = await opened(t, fivePages);
  const before = await tree(root);
  await press('flow-stage-review-repair');
  await pick('flow-ret', 'review');
  await type('flow-rounds', '3');
  await pick('flow-limit', 'close-rejected');
  assert.deepEqual([session.draft.map(action => action.kind), count('flow-arc-review-repair'), count('flow-dot-stage-review-repair')], [['back-to', 'rounds', 'on-limit'], 1, 1]);
  assert.deepEqual([session.canSave, count('flow-strip-missing')], [true, 0]);
  await press('flow-bar-undo');
  await press('flow-bar-list');
  assert.deepEqual([session.draft.map(action => action.kind), ids(draw(), 'flow-change-text-')], [['back-to', 'rounds'], ['flow-change-text-0', 'flow-change-text-1']]);
  await press('flow-change-cancel-0');
  assert.deepEqual([session.draft, count('flow-arc-review-repair'), count('flow-sheet'), calls, await tree(root)], [[], 0, 0, [], before]);
});

test('on the five shipped pages a return line and an exit limit are drafted, one change is undone, and one save leaves the bytes the same commands write', async t => {
  const { root, folder, calls, session, press, type, pick, count } = await opened(t, fivePages);
  await press('flow-stage-review-repair');
  await pick('flow-ret', 'review');
  await press('flow-stage-dev-verify');
  await type('flow-rounds', '3');
  await pick('flow-limit', 'ask');
  await press('flow-bar-undo');
  assert.deepEqual([session.draft.map(action => action.kind), calls, count('flow-strip-missing'), session.canSave], [['back-to', 'rounds'], [], 0, true]);
  const drafted = picture(session.workflows);
  await press('flow-bar-save');
  await press('flow-sheet-save');
  assert.deepEqual([calls, session.draft, session.ui.note?.kind], [['save 2'], [], 'done']);
  const other = join(folder, 'other');
  await mkdir(other);
  fivePages(other);
  de(other, 'loop', 'review', 'repair', '--back-to', 'review');
  de(other, 'loop', 'dev', 'verify', '--rounds', '3');
  assert.deepEqual(await pages(root), await pages(other));
  assert.deepEqual(picture(session.workflows), drafted);
});

test('a shipped page changed by a command under the draft is not written; keeping the drafted value then saves it over the new reading', async t => {
  const { root, folder, calls, session, press, type, count } = await opened(t, fivePages);
  await press('flow-stage-dev-verify');
  await type('flow-rounds', '3');
  de(root, 'loop', 'dev', 'verify', '--rounds', '9');
  const changed = await pages(root);
  await press('flow-bar-save');
  await press('flow-sheet-save');
  assert.deepEqual([calls, count('flow-strip-changed'), session.draft.length, session.canSave, await pages(root)], [['save 1'], 1, 1, false, changed]);
  await press('flow-strip-compare');
  assert.deepEqual(session.compareRows.map(row => row.clash), [true]);
  await press('flow-compare-mine-0');
  await press('flow-compare-apply');
  const other = join(folder, 'other');
  await mkdir(other);
  fivePages(other);
  de(other, 'loop', 'dev', 'verify', '--rounds', '9');
  de(other, 'loop', 'dev', 'verify', '--rounds', '3');
  assert.deepEqual([calls, session.draft, count('flow-strip-changed'), await pages(root)], [['save 1', 'save 1'], [], 0, await pages(other)]);
});

test('one save carries the changes left and the digest the reading gave for each page they touch', async t => {
  const saved = two('3');
  saved.workflows[1].stages.splice(1, 0, { name: 'pack' });
  const { rpc, saves } = standIn(two(), [{ state: 'saved', problems: [] }], [saved]);
  const { session, press, type, pick } = await screen(rpc);
  await press('flow-stage-alpha-check');
  await type('flow-rounds', '2');
  await type('flow-rounds', '3');
  await pick('flow-limit', 'ask');
  await press('flow-slot-beta');
  await type('flow-dialog-name', 'pack');
  await press('flow-bar-undo');
  session.undo();
  await press('flow-slot-beta');
  await type('flow-dialog-name', 'pack');
  assert.deepEqual([saves.length, session.draft.length], [0, 2]);
  await press('flow-bar-save');
  await press('flow-sheet-save');
  assert.deepEqual(saves, [{ changes: [{ kind: 'rounds', workflow: 'alpha', stage: 'check', rounds: '3' }, { kind: 'stage', workflow: 'beta', stage: 'pack' }],
    digests: { 'docs/alpha/README.md': digest('a'), 'docs/beta/README.md': digest('b') } }]);
  assert.deepEqual([session.draft, session.locked], [[], false]);
});

test('a page changed under the draft is not written: the strip offers the difference, and what is kept is saved against the new reading', async t => {
  const theirs = two('5');
  theirs.digests = { ...theirs.digests, 'docs/alpha/README.md': digest('c') };
  const { rpc, saves } = standIn(two(), [{ state: 'refused-changed', pages: [{ path: 'docs/alpha/README.md', text: 'x' }] }, { state: 'saved', problems: [] }], [theirs]);
  const { session, press, type, pick, count, draw } = await screen(rpc);
  await press('flow-stage-alpha-check');
  await type('flow-rounds', '2');
  await pick('flow-limit', 'ask');
  await session.save();
  assert.deepEqual([count('flow-strip-changed'), session.draft.length, session.canSave, session.workflows[0].stages[1].rounds], [1, 2, false, '2']);
  await press('flow-strip-compare');
  const rows = session.compareRows;
  assert.deepEqual(rows.map(row => [row.clash, row.same]), [[true, false], [false, true]]);
  assert.equal((byId(draw(), 'flow-compare-apply')[0].props as { disabled: boolean }).disabled, true);
  await press('flow-compare-file-0');
  await press('flow-compare-apply');
  assert.deepEqual(saves[1], { changes: [{ kind: 'on-limit', workflow: 'alpha', stage: 'check', value: 'ask' }], digests: { 'docs/alpha/README.md': digest('c') } });
  assert.deepEqual([count('flow-strip-changed'), count('flow-compare')], [0, 0]);
});

test('the file can be taken instead: the draft is dropped and the screen shows what the file holds now', async t => {
  const theirs = two('5');
  const { rpc } = standIn(two(), [{ state: 'refused-changed', pages: [{ path: 'docs/alpha/README.md', text: 'x' }] }], [theirs]);
  const { session, press, type, count, field } = await screen(rpc);
  await press('flow-stage-alpha-check');
  await type('flow-rounds', '2');
  await session.save();
  await press('flow-strip-reread');
  assert.equal(count('flow-strip-confirm'), 1);
  await press('flow-strip-confirm-yes');
  assert.deepEqual([session.draft, count('flow-strip-changed'), field('flow-rounds')], [[], 0, '5']);
});

test('a change the tool refuses stops the save: the item is marked, the draft is kept, and the note is the screen\'s own sentence', async t => {
  const { rpc, saves } = standIn(two(), [{ state: 'refused-problem', index: 1, refusal: 'locked' }]);
  const { session, press, type, pick, count, draw } = await screen(rpc);
  await press('flow-stage-alpha-check');
  await type('flow-rounds', '2');
  await pick('flow-limit', 'ask');
  await session.save();
  assert.deepEqual([saves.length, session.draft.length, count('flow-note-refused'), count('flow-sheet'), session.locked], [1, 2, 1, 1, false]);
  assert.deepEqual(['flow-change-0', 'flow-change-1'].map(id => (byId(draw(), id)[0].props as { 'aria-invalid'?: boolean })['aria-invalid']), [undefined, true]);
  await press('flow-change-cancel-1');
  assert.equal(count('flow-note-refused'), 0);
});

test('a save whose answer is lost is called neither saved nor refused: the pages are read again and what they do not hold stays in the draft', async t => {
  const half = two('2');
  const { rpc } = standIn(two(), [new Error('gone')], [half]);
  const { session, press, type, pick, count } = await screen(rpc);
  await press('flow-stage-alpha-check');
  await type('flow-rounds', '2');
  await pick('flow-limit', 'ask');
  await session.save();
  assert.deepEqual([count('flow-note-unknown'), count('flow-toast'), session.draft, session.locked],
    [1, 0, [{ kind: 'on-limit', workflow: 'alpha', stage: 'check', value: 'ask' }], false]);
});

test('when the pages cannot be read again after a save, nothing can be changed until a reading succeeds', async t => {
  let fail = false;
  const { rpc } = standIn(two(), [{ state: 'saved', problems: [] }], [two('2')]);
  const read = rpc.read;
  rpc.read = () => (fail ? Promise.reject(new Error('no reading')) : read());
  const { session, press, type, count } = await screen(rpc);
  await press('flow-stage-alpha-check');
  await type('flow-rounds', '2');
  fail = true;
  await session.save();
  assert.deepEqual([count('flow-stale'), session.locked], [1, true]);
  await type('flow-rounds', '9');
  assert.equal(session.draft.length, 1);
  fail = false;
  await press('flow-reread');
  assert.deepEqual([count('flow-stale'), session.locked, session.draft], [0, false, []]);
});

test('while a save runs the screen is locked, and a second press makes no second call', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  const written = await slowTool(t, folder, 1);
  const server = panelServer(root);
  const { session, press, type } = await screen({ read: server.read, save: server.save });
  await press('flow-add-first');
  await type('flow-dialog-name', 'release');
  await press('flow-bar-save');
  const first = press('flow-sheet-save');
  await pause(300);
  assert.equal(session.locked, true);
  await session.save();
  session.openDialog('flow');
  await press('flow-bar-undo');
  assert.deepEqual([session.ui.dialog, session.draft.length], [null, 1]);
  await first;
  assert.deepEqual([(await written()).length, session.locked, session.draft, session.workflows.map(flow => flow.name)], [1, false, [], ['release']]);
});

test('the picture of an unsaved change is the picture read back once the same command has run', async t => {
  const { root, server, session } = await opened(t, root => {
    lined(root);
    de(root, 'loop', 'release', 'check', '--tell', 'send it back');
    de(root, 'stage', 'add', 'release', 'pack');
  });
  const steps: FlowAction[] = [
    { kind: 'add', workflow: 'audit' }, { kind: 'stage', workflow: 'audit', stage: 'look' }, { kind: 'back-to', workflow: 'audit', stage: 'look', to: 'start' },
    { kind: 'rounds', workflow: 'release', stage: 'check', rounds: '4' }, { kind: 'on-limit', workflow: 'release', stage: 'check', value: 'close-rejected' },
    { kind: 'tell', workflow: 'release', stage: 'check', text: '  another word  ' }, { kind: 'back-to', workflow: 'release', stage: 'check', to: 'start' },
    { kind: 'back-to', workflow: 'release', stage: 'pack', to: 'check' }, { kind: 'tell', workflow: 'release', stage: 'pack', text: 'pack it again' },
    { kind: 'back-to', workflow: 'release', stage: 'pack', to: 'start' }, { kind: 'stage', workflow: 'release', stage: 'ship' },
  ];
  let drawn = session.workflows;
  for (const step of steps) {
    const next = applyAction(drawn, step);
    assert.ok(typeof next !== 'string', `${step.kind} was refused as ${next}`);
    drawn = next;
    assert.equal(spawnSync(realDe, flowArguments(step), { cwd: root }).status, 0);
    const read = await server.read();
    assert.ok(read.state === 'shown');
    assert.deepEqual(picture(drawn), picture(read.workflows), `after ${step.kind} on ${step.workflow}`);
  }
  for (const refused of [{ kind: 'add', workflow: 'audit' }, { kind: 'stage', workflow: 'release', stage: 'pack' }, { kind: 'back-to', workflow: 'release', stage: 'check', to: 'done' },
    { kind: 'rounds', workflow: 'release', stage: 'start', rounds: '2' }, { kind: 'tell', workflow: 'gone', stage: 'start', text: 'x' }] as FlowAction[]) {
    assert.equal(typeof applyAction(drawn, refused), 'string');
    assert.equal(spawnSync(realDe, flowArguments(refused), { cwd: root }).status, 2);
  }
});

test('a return line with no limit is marked on its line, counted on the bar and listed before a save; its own panel does not repeat the heading', async t => {
  const { session, press, count, draw, type, pick } = await opened(t, lined);
  assert.deepEqual([count('flow-problem-release-check'), count('flow-bar-problems')], [1, 1]);
  await press('flow-bar-problem-goto');
  assert.deepEqual([session.ui.sel, count('flow-exits-title'), count('flow-exits-open')], [{ t: 'ret', wf: 'release', stage: 'check' }, 0, 1]);
  assert.deepEqual(['fail', 'limit', 'pass', 'handover'].map(id => (byId(draw(), `flow-exit-${id}`)[0].props as { 'aria-current'?: boolean })['aria-current']), [true, true, undefined, undefined]);
  await press('flow-panel-whole');
  assert.deepEqual([session.ui.sel?.t, count('flow-exits-title'), count('flow-why')], ['stage', 1, 1]);
  await type('flow-rounds', '2');
  await pick('flow-limit', 'ask');
  assert.deepEqual([count('flow-problem-release-check'), count('flow-bar-problems'), count('flow-exits-open'), count('flow-why')], [0, 0, 0, 0]);
});

test('every exit shows a limit, a dash where it has none, in the panel and in the full view', async t => {
  const { press, draw, count, type, pick } = await opened(t, root => { lined(root); de(root, 'add', 'bare'); });
  const limits = () => ['pass', 'fail', 'limit', 'handover'].map(id => readable(byId(draw(), `flow-exit-limit-${id}`)).trim());
  const dimmed = () => (byId(draw(), 'flow-limit-value')[0].props.style as { opacity: number }).opacity;
  for (const [stage, why] of [['flow-stage-bare-start', '選了不過要退回哪裡，才能填'], ['flow-stage-release-check', '填了最多幾次就會生效']]) {
    await press(stage);
    assert.ok(limits().every(Boolean), limits().join('|'));
    assert.deepEqual([limits()[0], limits()[2], dimmed()], ['—', '—', 0.55]);
    assert.equal(count('flow-why'), 1, why);
    assert.deepEqual(['flow-limit-open', 'flow-ret-open'].map(id => (byId(draw(), id)[0].props as { disabled?: boolean }).disabled), [true, stage === 'flow-stage-bare-start' ? true : false]);
    assert.equal(byId(draw(), 'flow-rounds')[0].props.editable, stage !== 'flow-stage-bare-start');
    await press('flow-panel-expand');
    assert.deepEqual([count('flow-full'), count('flow-exit-table'), count('flow-panel')], [1, 1, 0]);
    assert.ok(limits().every(Boolean), limits().join('|'));
    assert.deepEqual([limits()[0], limits()[2], dimmed()], ['—', '—', 0.55]);
    await press('flow-full-close');
  }
  await type('flow-rounds', '2');
  await pick('flow-limit', 'ask');
  await press('flow-panel-expand');
  assert.ok(limits().every(Boolean));
  assert.deepEqual([limits()[2], dimmed()], ['—', 1]);
  assert.deepEqual([count('flow-card-out-pass'), count('flow-card-out-fail'), count('flow-card-out-limit'), count('flow-card-out-handover'), count('flow-card-in-prev')], [1, 1, 1, 1, 1]);
});

test('the minimap has an opaque background of the theme, with the panel open or shut, and every colour drawn is a theme token', async t => {
  const { press, draw, session, type } = await opened(t, fivePages);
  const colours = (node: unknown) => all(node, () => true).flatMap(element => Object.entries((element.props.style as Record<string, unknown> | undefined) ?? {}))
    .filter(([key, value]) => /color/i.test(key) && typeof value === 'string').map(([, value]) => value as string);
  const check = (state: string) => {
    const mini = byId(draw(), 'flow-mini')[0]?.props.style as { backgroundColor: string; opacity?: number } | undefined;
    if (mini) assert.deepEqual([mini.backgroundColor, mini.opacity ?? 1], ['demo-surface0', 1], state);
    const literal = colours(draw()).filter(value => value !== 'transparent' && !value.startsWith('demo-'));
    assert.deepEqual(literal, [], state);
  };
  check('five lanes');
  await press('flow-stage-dev-verify');
  check('panel open');
  await type('flow-rounds', '2');
  await press('flow-bar-list');
  check('list open');
  session.closeSheet();
  await press('flow-panel-expand');
  check('full view');
  await press('flow-full-close');
  await press('flow-port-dev-review');
  check('hand-off picked');
  await press('flow-toggle-dev');
  await press('flow-legend-open');
  check('a lane shut and the line styles open');
  session.openDialog('flow');
  check('dialog');
});

test('a hand-off and a workflow\'s input and output are shown and cannot be changed from the screen', async t => {
  const { press, draw, session, count } = await opened(t, fivePages);
  await press('flow-port-dev-review');
  assert.deepEqual([session.ui.sel, count('flow-exit-chip-dev-review'), count('flow-exit-result-PASSED'), count('flow-exit-result-REJECTED')], [{ t: 'link', wf: 'dev', stage: 'review' }, 1, 1, 1]);
  const off = (id: string) => (byId(draw(), id)[0].props as { disabled?: boolean }).disabled;
  assert.deepEqual(['flow-hand-open', 'flow-result-PASSED-open', 'flow-result-REJECTED-open'].map(off), [true, true, true]);
  await press('flow-in-dev');
  assert.deepEqual([session.ui.sel, count('flow-carries'), count('flow-from')], [{ t: 'in', wf: 'dev' }, 1, 1]);
  assert.deepEqual(all(byId(draw(), 'flow-panel'), element => element.type === 'TextInput'), []);
  await press('flow-out-dev');
  assert.deepEqual([count('flow-results'), count('flow-hands-back'), all(byId(draw(), 'flow-panel'), element => element.type === 'TextInput').length, session.draft], [1, 1, 0, []]);
});

test('a page the tool cannot read is named on a strip by its file, not by the tool\'s line, and the other lanes stay', async t => {
  const { root, draw, count, session } = await opened(t, async root => {
    de(root, 'add', 'release');
    de(root, 'add', 'broken');
    await writeFile(join(root, 'docs', 'broken', 'README.md'), Buffer.from([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0x0a]));
  });
  const said = spawnSync(realDe, ['flow', 'show', '--keep-going'], { cwd: root, encoding: 'utf8' }).stderr.trim();
  assert.ok(said.length > 0);
  assert.deepEqual([count('flow-strip-unreadable'), ids(draw(), 'flow-lane-head-'), session.unreadable.map(page => page.path)], [1, ['flow-lane-head-release'], ['docs/broken/README.md']]);
  assert.equal(readable(draw()).includes(said), false);
  assert.ok(readable(byId(draw(), 'flow-strip-unreadable')).includes('docs/broken/README.md'));
});

test('with no de beside the plugin the screen says what is missing in its own words and offers no change', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await toolAt(t, folder, '', 0o644);
  const server = panelServer(root);
  const { session, draw, count, press } = await screen({ read: server.read, save: server.save });
  assert.deepEqual([count('flow-strip-missing'), count('flow-add'), count('flow-add-first'), count('flow-bar'), count('flow-world')], [1, 0, 0, 0, 0]);
  await press('flow-strip-help');
  const unusable = readable(byId(draw(), 'flow-help'));
  const { rm } = await import('node:fs/promises');
  await rm(join(folder, 'package', 'bin', 'de'));
  await press('flow-help-recheck');
  session.setHelp(true);
  const absent = readable(byId(draw(), 'flow-help'));
  assert.notEqual(absent, unusable);
  for (const words of [absent, unusable]) {
    assert.doesNotMatch(words, command);
    assert.equal(words.includes(folder), false);
  }
});

test('what the screen checks itself never becomes a change, and a name the tool takes is one the screen takes', async t => {
  const { root, folder, session, press, type, count } = await opened(t, root => { de(root, 'add', 'release'); });
  await press('flow-add');
  for (const name of ['', 'Bad Name', 'a', '-ab', 'release']) {
    await type('flow-dialog-name', name);
    assert.deepEqual([count('flow-dialog'), session.draft.length, session.ui.dialog?.error !== ''], [1, 0, true], name);
  }
  session.cancelDialog();
  const names = ['ab', 'a', 'check-2', '9lives', 'x9', 'true', 'false', 'yes', 'no', 'on', 'off', 'null', 'nan', 'inf', 'none', 'maybe', 'a--b', 'ab-', '2x'];
  for (const [index, name] of names.entries()) {
    const stage = spawnSync(realDe, ['flow', 'stage', 'add', 'release', name], { cwd: root }).status === 0;
    assert.equal(nameError(name, [], '階段') === '', stage, `stage ${name}`);
    const scratchRoot = join(folder, `names-${index}`);
    await mkdir(scratchRoot);
    assert.equal(nameError(name, [], '流程') === '', spawnSync(realDe, ['flow', 'add', name], { cwd: scratchRoot }).status === 0, `workflow ${name}`);
  }
  await press('flow-stage-release-start');
  await type('flow-rounds', '2');
  await type('flow-tell', 'x');
  assert.equal(session.draft.length, 0);
});

test('the canvas moves by the drag, grows about its middle, fits the whole picture, and brings a picked stage out from under the panel', async t => {
  const { session, draw, press } = await opened(t, fivePages);
  const at = (id: string) => {
    const style = byId(draw(), id)[0].props.style as { left: number; top: number };
    const world = byId(draw(), 'flow-world')[0].props.style as { width: number; height: number; transform: Record<string, number>[] };
    const [x, y, k] = [world.transform[0].translateX, world.transform[1].translateY, world.transform[2].scale];
    return { x: world.width / 2 + k * (style.left - world.width / 2) + x, y: world.height / 2 + k * (style.top - world.height / 2) + y, k };
  };
  const first = at('flow-stage-dev-build');
  session.panStart(500, 300);
  session.panMove(580, 355);
  session.panEnd();
  const dragged = at('flow-stage-dev-build');
  assert.deepEqual([Math.round(dragged.x - first.x), Math.round(dragged.y - first.y)], [80, 55]);
  await press('flow-zoom-out');
  assert.equal(Math.round(at('flow-stage-dev-build').k * 10), 9);
  await press('flow-zoom-fit');
  const world = session.layout.world, k = session.ui.k;
  assert.ok(session.ui.tx >= 0 && session.ui.ty >= 0 && session.ui.tx + world.w * k <= session.size.w + 1 && session.ui.ty + world.h * k <= session.size.h + 1);
  await press('flow-stage-review-closed');
  const picked = at('flow-stage-review-closed');
  assert.ok(picked.k === 1 && picked.x >= 16 && picked.x + 100 <= session.size.w - 326 && picked.y >= 16 && picked.y + 40 <= session.size.h);
  session.panStart(10, 10);
  session.panEnd();
  assert.equal(session.ui.sel, null);
});

test('a shut lane keeps its name, its input and output and its lines, and opens again', async t => {
  const { session, draw, press, count } = await opened(t, fivePages);
  await press('flow-stage-dev-verify');
  await press('flow-toggle-dev');
  assert.deepEqual([session.ui.sel, ids(draw(), 'flow-stage-dev-'), count('flow-in-dev'), count('flow-out-dev'), count('flow-link-dev-review'), count('flow-link-plan-filed')], [null, [], 1, 1, 1, 1]);
  await press('flow-toggle-dev');
  assert.equal(ids(draw(), 'flow-stage-dev-').length, 6);
});

test('no state of the screen shows a command', async t => {
  const { draw, press, type, pick, session } = await opened(t, root => { fivePages(root); });
  const states: string[] = [];
  const keep = () => states.push(readable(draw()));
  keep();
  await press('flow-stage-dev-verify');
  keep();
  await type('flow-rounds', '0');
  keep();
  await type('flow-rounds', '2');
  await pick('flow-limit', 'ask');
  await type('flow-tell', 'send it back');
  await press('flow-bar-list');
  keep();
  await press('flow-bar-discard');
  keep();
  await press('flow-discard-yes');
  await press('flow-panel-expand');
  keep();
  session.closeFull();
  await press('flow-slot-dev');
  keep();
  session.cancelDialog();
  await press('flow-legend-open');
  keep();
  assert.equal(states.length, 8);
  for (const words of states) assert.doesNotMatch(words, command);
  assert.equal(session.draft.length, 0);
});

test('docs closed to writing refuses the save as one item of the list and leaves the project as it was', async t => {
  const { root, session, press, type, count, draw } = await opened(t, root => { de(root, 'add', 'release'); });
  const docs = join(root, 'docs');
  const before = await readFile(join(docs, 'release', 'README.md'));
  await press('flow-add');
  await type('flow-dialog-name', 'other');
  const said = spawnSync(realDe, ['flow', 'add', 'x', join(root, 'nowhere', 'deep')], { encoding: 'utf8' }).stderr.trim();
  try {
    await chmod(docs, 0o555);
    await session.save();
  } finally {
    await chmod(docs, 0o755);
  }
  assert.deepEqual([count('flow-note-refused'), session.draft.length, session.ui.note?.at, await readFile(join(docs, 'release', 'README.md')), Object.keys(await tree(docs)).some(path => path.includes('other'))],
    [1, 1, 0, before, false]);
  const note = readable(byId(draw(), 'flow-note-refused'));
  assert.doesNotMatch(note, command);
  assert.equal(said.length > 0 && note.includes(said), false);
});

test('one save settles interleaved edits, with nothing left to undo or save', async t => {
  const { root, calls, session, press, type, pick } = await opened(t, fivePages);
  await press('flow-stage-dev-verify');
  await type('flow-rounds', '3');
  await pick('flow-limit', 'ask');
  await type('flow-rounds', '4');
  const drafted = picture(session.workflows);
  await press('flow-bar-save');
  await press('flow-sheet-save');
  const persisted = listing(root).workflows.find(w => w.name === 'dev')!.stages.find(s => s.name === 'verify')!;
  assert.deepEqual([calls.length, session.ui.note?.kind, String(persisted.rounds), persisted['on-limit']], [1, 'done', '4', 'ask']);
  assert.deepEqual([session.draft.length, session.canSave], [0, false]);
  await press('flow-bar-undo');
  assert.deepEqual(picture(session.workflows), drafted);
});

test('a save whose reply is lost after writing leaves no passed-through value unsaved', async t => {
  const { root, server } = await opened(t, fivePages);
  const lost: FlowRpc = { read: server.read, save: async (changes, digests) => { await server.save(changes, digests); throw new Error('lost'); } };
  const { session, press, type, pick } = await screen(lost);
  await press('flow-stage-dev-verify');
  await type('flow-rounds', '3');
  await pick('flow-limit', 'ask');
  await type('flow-rounds', '4');
  await press('flow-bar-save');
  await press('flow-sheet-save');
  assert.equal(String(listing(root).workflows.find(w => w.name === 'dev')!.stages.find(s => s.name === 'verify')!.rounds), '4');
  assert.deepEqual([session.ui.note?.kind, session.draft.length, session.canSave], ['unknown', 0, false]);
});

for (const [name, lose, blind] of [['the reply is lost', true, false], ['the pages cannot be read after the save', false, true], ['the reply is lost and the pages cannot be read', true, true]] as const) {
  test(`a written draft that redraws a return line leaves nothing unsaved when ${name}`, async t => {
    const { server } = await opened(t, fivePages);
    let down = false;
    const { session, press, type, pick } = await screen({
      read: () => (down ? Promise.reject(new Error('no reading')) : server.read()),
      save: async (changes, digests) => { const done = await server.save(changes, digests); down = blind; if (lose) throw new Error('lost'); return done; },
    });
    await press('flow-stage-dev-verify');
    await pick('flow-ret', 'scope');
    await type('flow-tell', 'x');
    await pick('flow-ret', 'build');
    await press('flow-bar-save');
    await press('flow-sheet-save');
    down = false;
    if (blind) await press('flow-reread');
    assert.deepEqual([session.draft, session.canSave], [[], false]);
  });
}

const shownOf = (stages: Record<string, unknown>[]): Shown => ({ state: 'shown', project: 'demo', unreadable: [], committed: [], digests: { 'docs/dev/README.md': digest('a') },
  workflows: [{ name: 'dev', path: 'docs/dev/README.md', lines: [], stages: stages as FlowWorkflow['stages'] }] });
const loop = (extra: Record<string, unknown> = {}) => shownOf([{ name: 'start', initial: true }, { name: 'build' }, { name: 'verify', 'feedback-to': 'build', rounds: '2', 'on-limit': 'ask', ...extra }, { name: 'done', terminal: true }]);
const changedPages = (...tells: (string | undefined)[]) => {
  const next = loop();
  next.digests = { 'docs/dev/README.md': digest('c') };
  tells.forEach(tell => { if (tell !== undefined) next.workflows[0].stages[2].tell = tell; });
  return next;
};

test('a compare choice belongs to the field and the values it was made on: cancelling an item does not pass its choice to the next', async t => {
  const first = loop({ tell: 'old' });
  const theirs = loop({ tell: 'theirs', rounds: '9' });
  theirs.digests = { 'docs/dev/README.md': digest('c') };
  const { rpc, saves } = standIn(first, [{ state: 'refused-changed', pages: [{ path: 'docs/dev/README.md', text: 'x' }] }, { state: 'saved', problems: [] }], [theirs]);
  const { session, press, type } = await screen(rpc);
  await press('flow-stage-dev-verify');
  await type('flow-rounds', '3');
  await type('flow-tell', 'mine', 'onBlur');
  await session.save();
  await press('flow-strip-compare');
  assert.deepEqual(session.compareRows.map(row => row.clash), [true, true]);
  await press('flow-compare-mine-0');
  await press('flow-compare-back');
  await press('flow-strip-compare');
  session.cancelItem(0);
  assert.deepEqual(session.draft.map(action => action.kind), ['tell']);
  assert.equal(session.compareRows[0].clash, true);
  await session.applyCompare();
  assert.deepEqual([saves.length, session.ui.compare], [1, true]);
});

test('a drawn return line is compared with the message it clears: a message added to the file meanwhile is a clash, not erased', async t => {
  const theirs = loop();
  theirs.digests = { 'docs/dev/README.md': digest('c') };
  theirs.workflows[0].stages[2].tell = 'added by hand';
  const { rpc, saves } = standIn(loop(), [{ state: 'refused-changed', pages: [{ path: 'docs/dev/README.md', text: 'x' }] }, { state: 'saved', problems: [] }], [theirs]);
  const { session, press, pick } = await screen(rpc);
  await press('flow-stage-dev-verify');
  await pick('flow-ret', 'start');
  await session.save();
  assert.deepEqual(session.compareRows.map(row => row.clash), [true]);
  await press('flow-strip-compare');
  await session.applyCompare();
  assert.deepEqual([saves.length, session.ui.compare], [1, true]);
  await press('flow-compare-file-0');
  await press('flow-compare-apply');
  assert.deepEqual([saves.length, session.draft], [1, []]);
  assert.equal(session.workflows[0].stages[2].tell, 'added by hand');
});

test('a conflict stays pending when the reading after a refusal fails and is retried: the draft is never saved over the changed file', async t => {
  const theirs = loop({ rounds: '9' });
  theirs.digests = { 'docs/dev/README.md': digest('c') };
  const answers: FlowReadResult[] = [loop(), theirs];
  let reads = 0;
  const saves: unknown[] = [];
  const rpc: FlowRpc = {
    read: async () => { reads += 1; if (reads === 2) throw new Error('down'); return answers[reads === 1 ? 0 : 1]; },
    save: async (changes, digests) => { saves.push({ changes, digests }); return { state: 'refused-changed', pages: [{ path: 'docs/dev/README.md', text: 'x' }] } as FlowSaveResult; },
  };
  const { session, press, type, count } = await screen(rpc);
  await press('flow-stage-dev-verify');
  await type('flow-rounds', '3');
  await session.save();
  assert.deepEqual([session.ui.stale, session.canSave], [true, false]);
  await press('flow-reread');
  assert.deepEqual([session.ui.changed, session.canSave, count('flow-strip-compare'), session.compareRows.map(row => row.clash)], [true, false, 1, [true]]);
  assert.equal(saves.length, 1);
});

test('undo takes back only the last pick: two picks of one field are two items', async t => {
  const { session, press, pick } = await screen(standIn(loop({ 'on-limit': undefined, rounds: '3' }), []).rpc);
  await press('flow-stage-dev-verify');
  await pick('flow-limit', 'ask');
  await pick('flow-limit', 'close-rejected');
  assert.deepEqual(session.draft.map(action => ('value' in action ? action.value : '')), ['ask', 'close-rejected']);
  await press('flow-bar-undo');
  assert.deepEqual(session.draft.map(action => ('value' in action ? action.value : '')), ['ask']);
});

test('a lane added to the five pages sits where the tool will put it, so a save does not move it', async t => {
  const { root, session } = await opened(t, fivePages);
  await session.load();
  session.openDialog('flow');
  session.setDialogName('dev-test');
  session.submitDialog();
  const drawn = session.workflows.map(flow => flow.name);
  de(root, 'add', 'dev-test');
  assert.deepEqual(drawn, listing(root).workflows.map(flow => flow.name));
});

test('return arcs that end on one stage each keep a click area of their own', async t => {
  const long = shownOf([{ name: 'start', initial: true }, { name: 'build' }, { name: 'verify', 'feedback-to': 'build', rounds: '2', 'on-limit': 'ask' }, { name: 'learn', 'feedback-to': 'build', rounds: '2', 'on-limit': 'ask' }, { name: 'done', terminal: true }]);
  const { draw } = await screen(standIn(long, []).rpc);
  const arcs = all(draw(), element => /^flow-arc-dev-/.test(String(element.props.testID))).map(element => {
    const style = element.props.style as { left: number; width: number };
    return { id: String(element.props.testID), from: style.left, to: style.left + style.width };
  });
  assert.equal(arcs.length, 2);
  // Later in the tree draws on top: a point of an arc is its own when no later arc holds it.
  arcs.forEach((arc, at) => {
    const later = arcs.slice(at + 1);
    const own = [arc.from + 1, (arc.from + arc.to) / 2, arc.to - 1].some(x => !later.some(other => x >= other.from && x <= other.to));
    assert.ok(own, arc.id);
  });
});

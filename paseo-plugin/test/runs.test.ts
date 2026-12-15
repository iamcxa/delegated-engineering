import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { FlowSession } from '../client/flow-session.ts';
import { countsOf, reasonWord, spanWord } from '../client/runs-model.ts';
import { RunsCommand } from '../server/runs.ts';
import type { FlowRun, FlowRunsResult } from '../shared/runs.ts';
import { byId, ids, installedAt, loadView, panelServer, pluginFolder, readable, realDe, scratch } from './flow-harness.ts';

const command = /\bde\s+flow\b|--[a-z]/;
const run = (slug: string, more: Partial<FlowRun> = {}): FlowRun => ({
  workflow: 'dev', slug, title: `Task ${slug}`, stage: 'build', started: true, stage_since: '2026-12-10T00:00:00Z', stage_minutes: 200,
  judged: true, waiting: false, worker: { id: 'w1', name: 'worker one', status: 'running' }, first_officer: null,
  pr: { number: 7, state: 'open', draft: true }, pr_missing: null, stuck: false, reasons: [], ...more });
const held = [
  run('late', { stuck: true, reasons: [{ code: 'quiet', minutes: 95 }, { code: 'notice-unsent', minutes: 20 }] }),
  run('fine'),
  run('asks', { stage: 'scope', stuck: true, reasons: [{ code: 'gate' }] }),
  run('later', { stage: 'scope', started: false, judged: false, worker: null, pr: null }),
  run('lost', { stage: 'backlog' }),
  run('bare', { stage: '' }),
];
const shown: FlowRunsResult = { state: 'shown', watched: true, limit: 30, runs: held, unread: 2 };

async function screen(t: Parameters<typeof scratch>[0], runs: () => Promise<FlowRunsResult>) {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await writeFile(join(root, '.delegated-engineering.yaml'), 'state: .spacedock-state\n');
  execFileSync(realDe, ['pages', 'write', root], { cwd: root, stdio: 'pipe' });
  await installedAt(t, folder, pluginFolder);
  const server = panelServer(root);
  const session = new FlowSession({ read: server.read, save: server.save, runs });
  session.width = 1280;
  await session.load();
  await session.loadRuns();
  const view = await loadView();
  const draw = () => view(session);
  const press = (id: string) => (byId(draw(), id)[0].props.onPress as () => unknown)();
  const text = (id: string) => readable(byId(draw(), id)).replace(/\s+/g, ' ');
  return { session, draw, press, text };
}

test('each step says how many runs sit in it and lights the one holding a stuck run', async t => {
  const { draw, text } = await screen(t, async () => shown);
  assert.match(text('count-build'), /卡住 1 · 共 2/);
  assert.match(text('count-scope'), /卡住 1 · 共 2/);
  assert.match(text('count-verify'), /0 件/);
  assert.deepEqual(ids(draw(), 'lit-').sort(), ['lit-build', 'lit-scope']);
  assert.match(text('runs-off'), /另有 2 件/);
});

test('a step count opens its runs with time, people, pull request and why they are stuck', async t => {
  const { draw, press, text } = await screen(t, async () => shown);
  press('count-build');
  const list = text('runs-body');
  for (const part of ['Task late', 'Task fine', '在這一步 3 小時 20 分', 'worker one', 'PR #7 草稿', '1 小時 35 分沒有動靜', '還沒送到']) assert.ok(list.includes(part), part);
  assert.ok(!list.includes('Task asks'));
  assert.doesNotMatch(readable(draw()), command);
});

test('the table lists every running run, stuck first, and a row opens its flow with the step outlined', async t => {
  const { session, draw, press, text } = await screen(t, async () => shown);
  press('runs-open');
  assert.match(text('runs-summary'), /進行中 5 件，.*卡住 2 件.*還沒開始 1 件/);
  assert.deepEqual(ids(draw(), 'row-'), ['row-dev/late', 'row-dev/fine', 'row-dev/asks', 'row-dev/lost', 'row-dev/bare']);
  press('runs-unstarted');
  assert.ok(ids(draw(), 'row-').includes('row-dev/later'));
  press('row-dev/asks');
  assert.equal(session.ui.flow, 'dev');
  assert.deepEqual(ids(draw(), 'listed-'), ['listed-scope']);
  assert.match(text('runs-title'), /範圍/);
  press('runs-off');
  assert.ok(ids(draw(), 'row-').includes('row-dev/later'));
});

test('a run whose step is not on the drawing opens a list that says so', async t => {
  const { press, text } = await screen(t, async () => shown);
  press('runs-open');
  press('row-dev/bare');
  assert.match(text('runs-title'), /沒有步驟/);
  assert.match(text('runs-off-page'), /沒有這一步/);
  assert.match(text('runs-body'), /Task bare/);
});

test('a read that fails is said, and the last good counts stay', async t => {
  let good = false;
  const { session, draw, text } = await screen(t, async () => (good ? shown : { state: 'failed' }));
  assert.match(text('runs-line'), /讀不到進行中的工作/);
  assert.equal(ids(draw(), 'count-').length, 0);
  good = true;
  await session.loadRuns();
  good = false;
  await session.loadRuns();
  assert.match(text('runs-stale'), /上一次/);
  assert.match(text('count-build'), /共 2/);
});

test('the server reads the runs through the command, once in 30 seconds, and keeps the tool’s words', async t => {
  const folder = await scratch(t);
  const log = join(folder, 'calls');
  const tool = join(folder, 'de');
  const printed = { root: folder, watched: true, stopped_minutes: 30, workflows: ['dev'], runs: [held[0]], failed: ['dev:x: secret words'] };
  await writeFile(tool, `#!/bin/sh\necho "$*" >> '${log}'\ncat <<'OUT'\n${JSON.stringify(printed)}\nOUT\n`);
  await chmod(tool, 0o755);
  const runs = new RunsCommand(async () => ({ de: tool }));
  const [first, second] = [await runs.read(folder), await runs.read(folder)];
  assert.deepEqual(first, { state: 'shown', watched: true, limit: 30, runs: [held[0]], unread: 1 });
  assert.equal(second, first);
  assert.deepEqual((await readFile(log, 'utf8')).trim().split(' '), ['flow', 'runs', '--json', '--root', folder]);
  assert.deepEqual(await new RunsCommand(async () => ({ why: 'gone' })).read(folder), { state: 'failed' });
});

test('counts and words', () => {
  assert.deepEqual(countsOf(held, 'dev').build, { total: 2, stuck: 1 });
  assert.equal(spanWord(1500), '1 天 1 小時');
  assert.equal(reasonWord({ code: 'gate' }, 30), '停在關卡，等你決定');
});

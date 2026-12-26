import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import { fleetLedger } from '../shared/ledger.ts';
import { fleetTools } from './fleet-harness.ts';

const page = (...fields: string[]) => ['---', ...fields, '---', ''].join('\n');

test('the ledger read carries every closed card of every workflow under docs/ with its seat, and counts the rows without one', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'demo-ledger-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const project = join(folder, 'project');
  const write = async (path: string, body: string) => {
    await mkdir(dirname(join(project, path)), { recursive: true });
    await writeFile(join(project, path), body);
  };
  for (const workflow of ['dev', 'learn']) {
    await write(
      `docs/${workflow}/README.md`,
      page(
        'entity-type: demo',
        'id-style: slug',
        'trunk: main',
        workflow === 'learn' ? '"stages":' : 'stages:',
        '  states:',
        '    - name: build',
        '      initial: true',
        '    - name: done',
        '      terminal: true',
      ),
    );
  }
  await write('docs/notes/README.md', '# not a workflow\n');
  await write(
    'docs/dev/seated.md',
    page(
      'title: Seated goal',
      'status: done',
      'owner: seat-a',
      'completed: 2026-01-02T03:00:00Z',
      'pr: "7"',
      'verdict: PASSED',
    ),
  );
  await write(
    'docs/dev/_archive/old.md',
    page('title: Old goal', 'status: done', 'completed: 2026-01-01', 'verdict: REJECTED'),
  );
  await write('docs/dev/open.md', page('title: Open goal', 'status: build', 'owner: seat-a'));
  await write('docs/learn/lesson.md', page('title: Lesson', 'status: done', 'completed: 2026-01-03T03:00:00Z'));
  const git = (...args: string[]) => execFileSync('git', ['-C', project, ...args], { stdio: 'pipe' });
  git('init', '-b', 'main');
  git('add', '.');
  git(
    '-c',
    'user.name=Demo',
    '-c',
    'user.email=demo@example.test',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-m',
    'demo',
  );

  await fleetTools(t);
  await write('watcher/.watcher-preview', 'synthetic\n');
  await write('watcher/alerts.log', '');
  const previous = process.env.WATCHER_PREVIEW_FIXTURES;
  process.env.WATCHER_PREVIEW_FIXTURES = join(project, 'watcher');
  t.after(() => {
    if (previous === undefined) delete process.env.WATCHER_PREVIEW_FIXTURES;
    else process.env.WATCHER_PREVIEW_FIXTURES = previous;
  });
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  contribute({
    handle: (contract: unknown, fn: (input: object, context: object) => Promise<unknown>) => handlers.set(contract, fn),
  } as unknown as PluginServerContext);
  const context = {
    paseo: { workspaces: { list: async () => ({ entries: [{ id: 'one', projectRootPath: project }] }) } },
  };
  const ledger = fleetLedger.output.parse(await handlers.get(fleetLedger)!({ workspaceId: 'one' }, context));

  const cli = JSON.parse(
    execFileSync(
      'spacedock',
      [
        'status',
        '--workflow-dir',
        'docs/learn',
        '--archived',
        '--where',
        'completed!=',
        '--fields',
        'slug,title,owner,completed,pr,verdict',
        '--json',
      ],
      { cwd: project, encoding: 'utf8' },
    ),
  );
  assert.deepEqual(
    cli.entities.map((card: { slug: string }) => card.slug),
    ['lesson'],
  );
  assert.deepEqual(
    ledger.rows.map(row => [row.workflow, row.slug, row.completed, row.seat, row.goal, row.pr]),
    [
      ['learn', 'lesson', '2026-01-03T03:00:00Z', undefined, 'Lesson', undefined],
      ['dev', 'seated', '2026-01-02T03:00:00Z', 'seat-a', 'Seated goal', '7'],
      ['dev', 'old', '2026-01-01', undefined, 'Old goal', undefined],
    ],
  );
  assert.equal(ledger.noSeat, 2);
  assert.deepEqual(ledger.failed, []);
});

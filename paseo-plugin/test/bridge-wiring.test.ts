import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
import { bridgeCards } from '../shared/bridge.ts';

async function project(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'bridge-wiring-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (...args: string[]) => execFileSync('git', ['-C', root, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.test', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  git('init', '-b', 'main');
  await mkdir(join(root, 'docs', 'dev'), { recursive: true });
  await writeFile(join(root, 'docs', 'dev', 'README.md'), ['---', 'entity-type: demo', 'id-style: slug', 'trunk: main', 'stages:', '  states:',
    '    - name: intake', '      initial: true', '    - name: build', '    - name: done', '      terminal: true', '---', ''].join('\n'));
  await writeFile(join(root, 'docs', 'dev', 'w.md'), '---\ntitle: W\nstatus: build\nwaiting: a reply until 2099-01-01T00:00:00Z\n---\n');
  git('add', '.');
  git('commit', '-m', 'Record');
  return root;
}

async function endpoint(t: TestContext, root: string) {
  const state = await mkdtemp(join(tmpdir(), 'bridge-state-'));
  t.after(() => rm(state, { recursive: true, force: true }));
  await writeFile(join(state, '.watcher-preview'), 'synthetic\n');
  await writeFile(join(state, 'service-notices.jsonl'), '');
  const previous = process.env.WATCHER_PREVIEW_FIXTURES;
  process.env.WATCHER_PREVIEW_FIXTURES = state;
  t.after(() => { if (previous === undefined) delete process.env.WATCHER_PREVIEW_FIXTURES; else process.env.WATCHER_PREVIEW_FIXTURES = previous; });
  const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
  contribute({ handle: (contract: unknown, fn: (input: object, context: object) => Promise<unknown>) => handlers.set(contract, fn) } as unknown as PluginServerContext);
  const context = { paseo: { workspaces: { list: async () => ({ entries: [{ id: 'one', projectRootPath: root }] }) }, agents: { list: async () => ({ entries: [], pageInfo: {} }) } } };
  const call = async () => bridgeCards.output.parse(await handlers.get(bridgeCards)!({ workspaceId: 'one', all: false }, context));
  const publish = (value: unknown) => writeFile(join(state, 'waiting-decisions.json'), JSON.stringify(value));
  return { call, publish };
}

test('the bridge endpoint hands the panel the watcher decision, the project listing error, and the panel-level cause when no decision exists', async t => {
  const root = await project(t);
  const { call, publish } = await endpoint(t, root);
  const at = () => new Date().toISOString();
  const entry = async () => { const read = await call(); return { card: read.cards.find(card => card.slug === 'w')!, missing: read.missing }; };

  assert.deepEqual((await call()).missing.waiting, { cause: 'notWritten' });
  assert.deepEqual((await entry()).card.waitingUnknown, { cause: 'notWritten' });

  await publish({ decided_at: at(), projects: [{ root, listed: false, error: 'status failed' }], cards: [] });
  const unlisted = await entry();
  assert.equal(unlisted.missing.waiting, undefined);
  assert.deepEqual(unlisted.card.waitingUnknown, { cause: 'notListed', detail: 'status failed' });
  assert.equal(unlisted.card.stalled, false);

  await publish({ decided_at: at(), projects: [], cards: [] });
  assert.deepEqual((await entry()).card.waitingUnknown, { cause: 'absent' });

  await publish({ decided_at: at(), projects: [{ root, listed: true }], cards: [{ root, workflow: 'dev', slug: 'w', state: 'unreadable', cause: 'containment', reason: 'outside' }] });
  assert.deepEqual((await entry()).card.waitingUnknown, { cause: 'containment', detail: 'outside' });

  const until = '2099-01-01T00:00:00+00:00';
  await publish({ decided_at: at(), projects: [{ root, listed: true }], cards: [{ root, workflow: 'dev', slug: 'w', state: 'waiting', reason: 'a reply', until }] });
  const held = await entry();
  assert.equal(held.card.waitingUnknown, undefined);
  assert.equal(held.card.stalled, false);
});

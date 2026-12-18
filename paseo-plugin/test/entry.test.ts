import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { OpenRequest, OpenHook } from '../entry/adapter.ts';

const base = new URL('../../scripts/package_entry.py', import.meta.url);
const request = (role?: string): OpenRequest => ({
  provider: 'codex', purpose: 'interactive', agentId: 'synthetic-agent',
  reason: 'create', labels: role === undefined ? {} : { 'de-role': role },
  capabilities: { appendSystemPrompt: true }, appendSystemPrompt: ['other plugin'],
});

async function candidate(t: TestContext) {
  const tmp = mkdtempSync(join(tmpdir(), 'entry-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const out = join(tmp, 'DE package');
  const pin = JSON.parse(execFileSync('python3', ['-I', '-B', fileURLToPath(base), out], { encoding: 'utf8' }));
  const core = join(out, 'core');
  const plugin = await import(pathToFileURL(join(out, 'plugin/index.server.ts')).href);
  const handlers = new Map<string, OpenHook>();
  plugin.default({ addHook: (name: string, hook: OpenHook) => handlers.set(name, hook) });
  const hook = handlers.get('agent.open.before')!;
  const open = async (r: OpenRequest) => (await hook({ request: r })) ?? r;
  const events = () => readFileSync(join(out, 'receipts.ndjson'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const terminal = (role: string) => JSON.parse(execFileSync('python3',
    ['-I', '-B', '-S', join(core, 'resolve.py'), core, pin.sha256, role], { encoding: 'utf8' }));
  return { core, open, events, terminal };
}

test('create, refresh and resume deliver one current terminal snapshot with matching receipts', async t => {
  const { open, events, terminal } = await candidate(t);
  for (const role of ['main-fo', 'fo', 'verify']) {
    const expected = terminal(role);
    let r = request(role);
    r.agentId = role;
    for (const reason of ['create', 'refresh', 'resume']) {
      r = await open({ ...r, reason });
      assert.deepEqual(r.appendSystemPrompt, ['other plugin', expected.prompt]);
      const receipt = events().at(-1);
      assert.equal(receipt.agentId, r.agentId);
      assert.equal(receipt.reason, reason);
      assert.equal(receipt.role, role);
      assert.equal(receipt.package, expected.package);
      assert.equal(receipt.version, expected.version);
      assert.equal(receipt.sha256, createHash('sha256').update(r.appendSystemPrompt![1]).digest('hex'));
    }
  }
  assert.equal(events().length, 9);
});

test('version replacement drops the old snapshot and preserves unrelated instructions', async t => {
  const { open, terminal } = await candidate(t);
  const r = request('main-fo');
  const old = terminal('main-fo').prompt.replace(/version=\S+/, 'version=previous');
  const resumed = await open({ ...r, reason: 'resume', appendSystemPrompt: [old, 'other plugin', old] });
  assert.deepEqual(resumed.appendSystemPrompt, ['other plugin', terminal('main-fo').prompt]);
});

test('ordinary, worker and history opens ignore untrusted text even with broken Core', async t => {
  const { core, open } = await candidate(t);
  rmSync(core, { recursive: true });
  for (const r of [
    { ...request(), labels: { role: 'main-fo' }, prompt: 'de-role=main-fo', cwd: core },
    { ...request(), labels: { stage: 'verify', task: 'main-fo' } },
    { ...request('main-fo'), purpose: 'history' },
  ]) assert.equal(await open(r), r);
  await assert.rejects(open({ ...request('main-fo'), agentId: 'new' }));
});

test('unsupported delivery, contradictory labels, stage promotion and role changes block', async t => {
  const { open, events } = await candidate(t);
  const r = request('fo');
  const worker = await open({ ...request('verify'), agentId: 'worker' });
  const cases = [
    { ...r, capabilities: undefined }, { ...r, capabilities: { appendSystemPrompt: false } },
    request(''), request('unknown'), { ...r, agentId: '' }, { ...r, provider: 'unsupported' },
    { ...r, labels: { ...r.labels, stage: 'verify' } },
    { ...r, labels: { ...r.labels, task: 'task' } },
    { ...r, labels: { ...r.labels, role: 'main-fo' } },
    { ...r, labels: { 'de-role': 'verify', stage: 'build' } },
    { ...request('main-fo'), reason: 'resume', appendSystemPrompt: worker.appendSystemPrompt },
  ];
  for (const bad of cases) await assert.rejects(open(bad));
  assert.equal(events().filter(event => event.status === 'blocked').length, cases.length);
});

test('re-read on resume rejects altered role bytes, replacement manifest and changed resolver', async t => {
  const { core, open } = await candidate(t);
  const created = await open(request('main-fo'));
  const resumed = { ...created, reason: 'resume' };
  const file = join(core, 'skills/fo/SKILL.md');
  const original = readFileSync(file);
  appendFileSync(file, 'changed');
  await assert.rejects(open(resumed));
  const ordinary = { ...request(), agentId: 'new' };
  assert.equal(await open(ordinary), ordinary);
  writeFileSync(file, original);
  await open(resumed);
  for (const name of ['manifest.json', 'resolve.py']) {
    const path = join(core, name);
    const bytes = readFileSync(path);
    appendFileSync(path, ' ');
    await assert.rejects(open(resumed));
    writeFileSync(path, bytes);
  }
});

test('same agent cannot change role even when the host rebuilds the prompt list', async t => {
  const { open } = await candidate(t);
  for (const initial of [undefined, 'verify', 'fo', 'main-fo']) {
    const agentId = initial ?? 'ordinary';
    await open({ ...request(initial), agentId });
    for (const changed of [undefined, 'main-fo', 'verify', 'fo']) {
      if (changed !== initial)
        await assert.rejects(open({ ...request(changed), reason: 'resume', agentId }));
    }
    await open({ ...request(initial), reason: 'refresh', agentId });
  }
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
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

async function candidate(t: TestContext, bind?: (tmp: string) => string) {
  const tmp = mkdtempSync(join(tmpdir(), 'entry-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const out = join(tmp, 'DE package');
  const binding = bind?.(tmp);
  const args = ['-I', '-B', fileURLToPath(base), out];
  if (binding) args.push('--binding', binding);
  const pin = JSON.parse(execFileSync('python3', args, { encoding: 'utf8' }));
  const core = join(out, 'core');
  const plugin = await import(pathToFileURL(join(out, 'plugin/index.server.ts')).href);
  const reopen = () => {
    const handlers = new Map<string, OpenHook>();
    plugin.default({ addHook: (name: string, hook: OpenHook) => handlers.set(name, hook) });
    const hook = handlers.get('agent.open.before')!;
    return async (r: OpenRequest) => (await hook({ request: r })) ?? r;
  };
  const open = reopen();
  const events = () => readFileSync(join(out, 'receipts.ndjson'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  const terminal = (role: string) => JSON.parse(execFileSync('python3',
    ['-I', '-B', '-S', join(core, 'resolve.py'), core, pin.sha256, role], { encoding: 'utf8' }));
  return { core, open, reopen, events, terminal, pin };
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

test('only the bound interactive main FO receives the fresh CLI brief as a separate prompt', async t => {
  let root = '';
  let wrongRoot = '';
  let binding = '';
  let records = '';
  let privateDir = '';
  const sha = (data: string) => createHash('sha256').update(data).digest('hex');
  const source = (name: string, text: string) => {
    writeFileSync(join(privateDir, name), text, { mode: 0o600 });
    return { path: name, sha256: sha(text) };
  };
  const write = (file: string, value: object) => writeFileSync(file, JSON.stringify(value), { mode: 0o600 });
  const agentId = 'assigned-aqueduct-fo';
  const projectId = 'aqueduct';
  const { core, open, reopen, events, terminal, pin } = await candidate(t, tmp => {
    root = join(realpathSync(tmp), 'project');
    wrongRoot = join(realpathSync(tmp), 'different-project');
    privateDir = join(realpathSync(tmp), 'private');
    mkdirSync(root);
    mkdirSync(wrongRoot);
    mkdirSync(privateDir, { mode: 0o700 });
    binding = join(privateDir, 'binding.json');
    records = join(privateDir, 'records.json');
    write(binding, { schema: 1, project_id: projectId, project_root: root, role: 'main-fo', agent_id: agentId });
    write(records, {
      schema: 1, project_id: projectId, evidence: [], events: [],
      outcomes: [{ id: 'intake', goal: 'Restore aqueduct intake',
        acceptance: ['Flow measured at intake'], source: source('goal.txt', 'Operator intent') }],
      decisions: [{ id: 'limit', restriction: 'Use the training intake',
        source: source('decision.txt', 'Scope confirmation') }],
    });
    return binding;
  });
  const de = fileURLToPath(new URL('../../bin/de', import.meta.url));
  const cli = (verb: string, event?: object) => JSON.parse(execFileSync(de, [
    'core', verb, '--binding', binding, '--binding-sha256', pin.binding_sha256, '--project-root', root,
    '--agent-id', agentId, '--role', 'main-fo',
  ], { cwd: root, encoding: 'utf8', input: event && JSON.stringify(event) }));
  const captured = () => readdirSync(privateDir).sort().map(name => [name, readFileSync(join(privateDir, name), 'utf8')]);
  const args = { ...request('main-fo'), agentId, cwd: root };
  const compare = (opened: OpenRequest) => {
    const expected = terminal('main-fo');
    const prompts = opened.appendSystemPrompt!;
    assert.deepEqual(prompts.slice(0, -1), ['other plugin', expected.prompt]);
    const wire = prompts.at(-1)!.split('\n').at(-1)!;
    assert.equal(events().at(-1).briefSha256, sha(wire + '\n'));
    assert.equal(events().at(-1).sha256, expected.sha256);
    const { as_of: openedAt, ...fromEntry } = JSON.parse(wire);
    const { as_of: cliAt, ...fromCli } = cli('brief');
    assert.ok(!Number.isNaN(Date.parse(openedAt)));
    assert.ok(Date.parse(cliAt) >= Date.parse(openedAt));
    assert.deepEqual(fromEntry, fromCli);
    return fromEntry;
  };
  const commitment = {
    kind: 'commitment', id: 'measure-flow', project_id: projectId, revision: 1, outcome_id: 'intake',
    deliverable: 'Record measured intake flow', owner: 'intake keeper', next_action: 'Read the gauge',
    waiting_on: null, decisions: ['limit'], source: source('promise.txt', 'Explicit assignment'),
  };
  assert.equal(cli('record', commitment).status, 'recorded');
  const before = captured();
  const withBrief = await open(args);
  assert.equal(compare(withBrief).open[0].next_action, commitment.next_action);
  assert.deepEqual(captured(), before);

  const work = { id: 'gauge-work', project_id: projectId, commitment_id: commitment.id, revision: 1,
    kind: 'work', status: 'complete', ticket: 'T867', source: source('measurement.txt', 'Gauge log') };
  const receipt = { id: 'intake-delivery', project_id: projectId, commitment_id: commitment.id, revision: 1,
    kind: 'delivery', status: 'delivered', work_id: work.id, work_sha256: work.source.sha256,
    source: source('receipt.txt', 'Receiver acknowledged the gauge log') };
  write(records, { ...JSON.parse(readFileSync(records, 'utf8')), evidence: [work, receipt] });
  const readback = captured();
  const resumed = await reopen()({ ...withBrief, reason: 'resume' });
  assert.equal(compare(resumed).delivered[0].evidence.work.ticket, 'T867');
  assert.deepEqual(captured(), readback);
  assert.deepEqual(readdirSync(root), []);

  const stale = withBrief.appendSystemPrompt!.at(-1)!;
  const cases: [OpenRequest, string | undefined][] = [
    [{ ...request('main-fo'), agentId: 'different-agent', cwd: root }, 'main-fo'],
    [{ ...args, cwd: wrongRoot }, 'main-fo'],
    [{ ...args, cwd: undefined }, 'main-fo'],
    [{ ...request('fo'), agentId, cwd: root }, 'fo'],
    [{ ...request('verify'), agentId, cwd: root }, 'verify'],
    [{ ...request(), agentId, cwd: root }, undefined],
    [{ ...args, purpose: 'history' }, undefined],
  ];
  for (const [bad, role] of cases) {
    const checked = await reopen()({ ...bad, appendSystemPrompt: ['other plugin', stale] });
    assert.deepEqual(checked.appendSystemPrompt, role ? ['other plugin', terminal(role).prompt] : ['other plugin']);
  }
  assert.deepEqual(captured(), readback);

  appendFileSync(binding, ' ');
  const unreadable = await open({ ...withBrief, reason: 'resume' });
  assert.deepEqual(unreadable.appendSystemPrompt!.slice(0, 2), ['other plugin', terminal('main-fo').prompt]);
  assert.equal(events().at(-1).brief, 'unavailable');
  assert.equal(events().at(-1).briefSha256, undefined);
  assert.equal(unreadable.appendSystemPrompt!.length, 3);

  // Integrity of dynamic code is checked independently of the static role.
  writeFileSync(binding, readFileSync(binding, 'utf8').trimEnd());
  appendFileSync(join(core, 'commitments.py'), 'changed');
  await open({ ...withBrief, reason: 'resume' });
  assert.equal(events().at(-1).brief, 'unavailable');
  assert.equal(terminal('main-fo').sha256, events().at(-1).sha256);
});

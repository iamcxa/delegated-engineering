import assert from 'node:assert/strict';
import { execFile, type ExecFileOptions, type ExecFileException } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { AgentToolContext, PluginSessionOpenRequest, PluginServerContext } from '@getpaseo/plugin/server';
import { DeTool } from '../server/de.ts';
import contribute from '../index.server.ts';
import { compiled } from './compiled.ts';
import { setEnv } from './fleet-harness.ts';

type Open = (
  event: { request: PluginSessionOpenRequest },
  context: object,
) => Promise<PluginSessionOpenRequest | undefined>;
const names = [
  'progress_show',
  'progress_start',
  'progress_ticket_add',
  'progress_ticket_update',
  'progress_question_ask',
  'progress_question_answer',
  'progress_deliverable_add',
  'progress_activity_add',
  'progress_ticker',
  'progress_finish',
  'paseo_progress',
];
const privateText = '-leaf "fern"\n$(echo not-a-command)';
const cli = `
const args = process.argv.slice(2);
const env = process.env;
require('node:fs').appendFileSync('calls', JSON.stringify({ args, cwd: process.cwd(), id: env.PASEO_AGENT_ID,
  folder: env.PASEO_AGENT_CWD, workspace: env.PASEO_WORKSPACE_ID }) + '\\n');
if (args.includes('slow') || args.includes('partial')) {
  if (args.includes('partial')) process.stdout.write('Writing');
  setTimeout(() => {}, 30000);
}
else if (args.includes('fail')) { console.error('Record unavailable'); process.exitCode = 1; }
else console.log('Recorded');
`;

async function fixture(t: TestContext, register: (server: PluginServerContext) => () => void = contribute) {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'record-test-')));
  t.after(() => rm(path, { recursive: true, force: true }));
  const cwd = join(path, 'garden');
  const dir = join(path, 'dist', 'server');
  await mkdir(dir, { recursive: true });
  await mkdir(cwd);
  await writeFile(join(dir, 'cli.js'), cli);
  await writeFile(join(path, 'paseo-plugin.json'), JSON.stringify({ id: 'progress' }));
  setEnv(t, {
    HOME: path,
    PASEO_HOME: join(path, 'host'),
    TMPDIR: path,
    PASEO_PROGRESS_PLUGIN_DIR: '',
    PASEO_WORKSPACE_ID: 'other',
  });
  const de = join(path, 'de');
  const reply = (line: string | null) => writeFile(join(cwd, 'reply'), JSON.stringify({ line }));
  await reply(null);
  await writeFile(
    de,
    `#!/bin/sh
test -s calls || exit 1
echo "$@" >> reads
cat reply
`,
    { mode: 0o700 },
  );
  const lookup = t.mock.method(DeTool.prototype, 'tool', async () => ({ de }));
  const errors: unknown[][] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => errors.push(args));
  let hook: Open | undefined;
  let afterTurn: ((event: object, context: object) => Promise<unknown>) | undefined;
  const off = register({
    handle() {},
    addHook(name: string, run: Open) {
      if (name === 'agent.open.before') hook = run;
      if (name === 'agent.turn.after') afterTurn = run as typeof afterTurn;
      return () => {
        if (hook === run) hook = undefined;
      };
    },
  } as never);
  t.after(off);
  const progress = { source: 'directory', enabled: false, path };
  const config = { plugins: { progress }, mcp: { enabled: true, injectIntoAgents: true } };
  const request = {
    tools: [],
    purpose: 'interactive',
    provider: 'codex',
    appendSystemPrompt: ['base'],
  } as unknown as PluginSessionOpenRequest;
  const open = async (settings: unknown = config, change: Partial<PluginSessionOpenRequest> = {}) => {
    assert.ok(hook, 'Watch registered the open hook');
    const input = { ...request, ...change };
    const paseo = {
      config: {
        get: async () => {
          if (settings instanceof Error) throw settings;
          return { config: await settings };
        },
      },
    };
    return (await hook({ request: input }, { paseo })) ?? input;
  };
  const parents = async (links: Record<string, string>) => {
    assert.ok(afterTurn);
    const entries = Object.entries(links).map(([id, parent]) => ({
      agent: { id, status: 'idle', labels: { 'paseo.parent-agent-id': parent }, pendingPermissions: [] },
    }));
    const agents = { list: async () => ({ entries, pageInfo: { hasMore: false } }), subscribe: () => () => {} };
    await afterTurn({ agent: { id: 'writer' }, outcome: { kind: 'completed' } }, { paseo: { agents } });
    await new Promise(resolve => setImmediate(resolve));
  };
  const agent = { id: 'writer', cwd, parentAgentId: null as string | null, workspaceId: 'wks_1234567890abcdef' };
  const call = async (name: string, args: object) => {
    const tool = (await open()).tools.find(x => x.name === name);
    assert.ok(tool);
    return tool.execute(tool.input.parse(args), { agent, signal: new AbortController().signal } as AgentToolContext);
  };
  const calls = async () =>
    (await readFile(join(cwd, 'calls'), 'utf8'))
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));
  return { config, progress, request, open, call, agent, calls, errors, dir, parents, reply, lookup, de };
}

test('only an explicitly disabled installation supplies tools and the interactive note', async t => {
  const { open, config, progress, request, dir } = await fixture(t);
  for (const entry of [
    undefined,
    { ...progress, enabled: true },
    { ...progress, enabled: undefined },
    { ...progress, path: '' },
  ]) {
    assert.deepEqual(await open({ ...config, plugins: { progress: entry } }), request);
  }
  assert.deepEqual(await open({}), request);
  const first = await open();
  assert.deepEqual(
    first.tools.map(tool => tool.name),
    names,
  );
  assert.equal(first.appendSystemPrompt?.length, 2);
  assert.ok(first.appendSystemPrompt?.[1].includes('progress_start'));
  const raw = first.tools.find(tool => tool.name === 'paseo_progress');
  assert.ok(raw);
  assert.equal(raw.input.safeParse({ args: [] }).success, false);
  for (const change of [{ background: true }, { provider: 'zcode' }, { purpose: 'history' as const }])
    assert.deepEqual((await open(config, change)).appendSystemPrompt, ['base']);
  assert.deepEqual((await open({ ...config, mcp: { enabled: false, injectIntoAgents: true } })).appendSystemPrompt, [
    'base',
  ]);
  await rm(join(dir, 'cli.js'));
  assert.deepEqual(await open(), request);
});

test('a failed config read leaves the agent free to open and logs only the operation', async t => {
  const { open, request, errors } = await fixture(t);
  assert.deepEqual(await open(new Error(privateText)), request);
  assert.match(errors.flat().join(' '), /config/i);
  assert.ok(!errors.flat().join(' ').includes('fern'));
});

test('the command receives the calling agent and literal arguments, including repeated flags', async t => {
  const { call, calls, agent } = await fixture(t);
  const result = await call('progress_question_ask', {
    title: privateText,
    question: privateText,
    options: [
      { letter: 'A', label: 'Leaf', consequence: 'Green' },
      { letter: 'B', label: 'Root', consequence: 'Brown' },
    ],
    recommend: 'B',
    files: [{ target: 'plant.png', label: 'Plant' }],
    background: privateText,
  });
  assert.ok(!result.isError);
  assert.match(result.text ?? '', /Recorded\n.*progress_question_answer/);
  assert.deepEqual(await calls(), [
    {
      cwd: agent.cwd,
      folder: agent.cwd,
      id: agent.id,
      workspace: agent.workspaceId,
      args: [
        'question',
        'ask',
        '--option=A=Leaf | Green',
        '--option=B=Root | Brown',
        '--recommend=B',
        '--background=' + privateText,
        '--file=plant.png=Plant',
        '--',
        privateText,
        privateText,
      ],
    },
  ]);
});

test('a refused command returns its own words once and keeps question text out of logs', async t => {
  const { call, calls, errors } = await fixture(t);
  const result = await call('progress_question_answer', { id: 'sample', choice: 'fail', words: privateText });
  assert.equal(result.isError, true);
  assert.equal(result.text, 'Record unavailable');
  assert.equal((await call('paseo_progress', { args: ['install-launcher'] })).isError, true);
  assert.equal((await call('progress_start', { title: '--help' })).isError, true);
  assert.equal((await calls()).length, 1);
  assert.ok(!errors.flat().join(' ').includes('fern'));
});

for (const title of ['slow', 'partial']) {
  test(`a ${title} write that times out warns to check the record before retrying`, async t => {
    const { attachRecordTools } = await import('../server/record-tools.ts');
    const { call, calls } = await fixture(t, server =>
      attachRecordTools(server, { command: new DeTool(), parentOf: () => undefined }, 2000),
    );
    const result = await call('progress_start', { title });
    assert.equal(result.isError, true);
    assert.equal((await calls()).length, 1);
    if (title === 'partial') assert.ok(result.text?.startsWith('Writing\n'));
    assert.match(result.text ?? '', /timed out.*may have been recorded.*progress_show.*before/i);
  });
}

test('an unresponsive host cannot hold up opening an agent until the hook deadline', async t => {
  const { open, request, errors } = await fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let opened = false;
  const result = open(new Promise(() => {})).then(value => {
    opened = true;
    return value;
  });
  t.mock.timers.tick(5000);
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(opened);
  assert.deepEqual(await result, request);
  assert.match(errors.flat().join(' '), /config/i);
});

const timing = 'Bet "Orchard": day 2 of 4, ends 2032-04-10.';
const working = { id: 'sample', status: 'working' };

test('typed and raw milestones append the timing after all existing words', async t => {
  const { call, reply, lookup } = await fixture(t);
  await reply(timing);
  const expected = `Recorded\n${timing}`;
  assert.equal((await call('progress_ticket_add', { title: 'Plant', status: 'working' })).text, expected);
  assert.equal((await call('progress_ticket_update', { ...working, status: 'done' })).text, expected);
  const asked = await call('progress_question_ask', {
    title: 'Plant',
    question: 'When?',
    options: [],
    recommend: 'Spring',
  });
  assert.match(asked.text ?? '', /Recorded\n.*progress_question_answer/);
  assert.ok(asked.text?.endsWith(`\n${timing}`));
  for (const args of [
    ['question', 'ask', 'Plant', 'When?'],
    ['ticket', 'add', 'Plant', '--status', 'working'],
    ['ticket', 'update', 'sample', '--status=done'],
    ['ticket update', '--status=done', 'sample'],
    ['question ask', 'Plant', 'When?'],
  ])
    assert.equal((await call('paseo_progress', { args })).text, expected);
  assert.equal(lookup.mock.callCount(), 8);
});

test('one read after the write follows the known parents in order and stops at a cycle', async t => {
  const { agent, parents, call, reply } = await fixture(t);
  agent.parentAgentId = 'branch';
  await parents({ branch: 'trunk', trunk: 'branch' });
  await reply(timing);
  assert.equal((await call('progress_ticket_update', working)).text, `Recorded\n${timing}`);
  assert.deepEqual((await readFile(join(agent.cwd, 'reads'), 'utf8')).trim().split(' '), [
    'bet',
    'show',
    '--json',
    '--agent',
    'writer',
    '--agent',
    'branch',
    '--agent',
    'trunk',
  ]);
});

test('other commands, help, positional text and failed writes never look up a bet', async t => {
  const { call, lookup } = await fixture(t);
  await call('progress_start', { title: 'Start' });
  await call('progress_ticket_update', { id: 'sample', stage: 'working' });
  await call('progress_question_answer', { id: 'sample', choice: 'yes' });
  for (const args of [
    ['question', 'ask', '--help'],
    ['ticket', 'add', '--', '--status=done'],
    ['ticket', 'update', 'sample', '--status', 'blocked'],
    ['question', 'answer', 'sample', 'yes'],
  ])
    await call('paseo_progress', { args });
  assert.equal((await call('progress_ticket_update', { ...working, id: 'fail' })).isError, true);
  assert.equal(lookup.mock.callCount(), 0);
});

test('a missing link, damaged register or failed lookup cannot spoil a successful act', async t => {
  const { call, lookup, de, calls, errors, reply } = await fixture(t);
  const unchanged = { text: 'Recorded', isError: false };
  assert.deepEqual(await call('progress_ticket_update', working), unchanged);
  await reply(timing);
  await writeFile(de, '#!/bin/sh\necho "cut-off last line" >&2\ncat reply\n');
  assert.deepEqual(await call('progress_ticket_update', working), unchanged);
  lookup.mock.mockImplementation(async () => {
    throw Error(privateText);
  });
  assert.deepEqual(await call('progress_ticket_update', working), unchanged);
  assert.equal(lookup.mock.callCount(), 3);
  assert.equal((await calls()).length, 3);
  assert.deepEqual(errors, []);
});

test('even locating the command is inside the two-second budget', async t => {
  const { call, lookup, calls } = await fixture(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let notify!: () => void;
  const started = new Promise<void>(resolve => {
    notify = resolve;
  });
  lookup.mock.mockImplementation(() => {
    notify();
    return new Promise<never>(() => {});
  });
  const result = call('progress_ticket_update', working);
  await Promise.race([started, result]);
  assert.equal(lookup.mock.callCount(), 1);
  t.mock.timers.tick(2000);
  assert.deepEqual(await result, { text: 'Recorded', isError: false });
  assert.equal((await calls()).length, 1);
});

test('a bet timeout stops a hanging git child and leaves the write alone', async t => {
  const { agent, de, call, calls } = await fixture(t);
  await writeFile(join(agent.cwd, 'git'), '#!/bin/sh\necho $$ > git.pid\nexec sleep 20\n', { mode: 0o700 });
  await writeFile(de, '#!/bin/sh\n./git worktree list\nexit $?\n');
  const result = await call('progress_ticket_update', working);
  const pid = Number(await readFile(join(agent.cwd, 'git.pid'), 'utf8'));
  assert.ok(Number.isInteger(pid) && pid > 1);
  const alive = () => {
    try {
      return process.kill(pid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
      return false;
    }
  };
  try {
    for (let i = 0; i < 20 && alive(); i++) await delay(25);
    assert.equal(alive(), false);
    assert.deepEqual(result, { text: 'Recorded', isError: false });
    assert.equal((await calls()).length, 1);
  } finally {
    if (alive()) process.kill(pid, 'SIGKILL');
  }
});

test('the command limit stops a child that ignores a request to terminate', async () => {
  const { run } = compiled('../../server/de.ts', {
    'node:child_process': {
      execFile(
        file: string,
        args: string[],
        options: ExecFileOptions,
        done: (error: ExecFileException | null) => void,
      ) {
        assert.equal(options.timeout, 90_000);
        return execFile(file, args, { ...options, timeout: 600 }, done);
      },
    },
  }) as typeof import('../server/de.ts');
  const stubborn = "process.on('SIGTERM', () => {}); setTimeout(() => process.exit(0), 2500)";
  await assert.rejects(run(process.execPath, ['-e', stubborn]), { signal: 'SIGKILL' });
});

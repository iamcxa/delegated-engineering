import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { AgentToolContext, PluginSessionOpenRequest, PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../index.server.ts';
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
if (args.includes('slow')) setTimeout(() => {}, 30000);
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
  const errors: unknown[][] = [];
  t.mock.method(console, 'error', (...args: unknown[]) => errors.push(args));
  let hook: Open | undefined;
  const off = register({
    handle() {},
    addHook(name: string, run: Open) {
      if (name === 'agent.open.before') hook = run;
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
  const agent = { id: 'writer', cwd, workspaceId: 'wks_1234567890abcdef' };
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
  return { config, progress, request, open, call, agent, calls, errors, dir };
}

test('only an explicitly disabled installation supplies tools and the interactive note once', async t => {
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
  const again = await open(config, first);
  assert.deepEqual(
    again.tools.map(tool => tool.name),
    names,
  );
  assert.deepEqual(again.appendSystemPrompt, first.appendSystemPrompt);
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

test('the server stops a slow write without trying a second time', async t => {
  const { attachRecordTools } = await import('../server/record-tools.ts');
  const { call, calls } = await fixture(t, server => attachRecordTools(server, 2000));
  const result = await call('progress_start', { title: 'slow' });
  assert.equal(result.isError, true);
  assert.match(result.text ?? '', /timed out/);
  assert.equal((await calls()).length, 1);
});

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

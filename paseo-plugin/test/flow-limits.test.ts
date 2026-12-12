import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { FlowSession, type FlowRpc } from '../client/flow-session.ts';
import { installedPluginFolder } from '../server/flow.ts';
import { all, byId, de, installedAt, loadView, panelServer, pluginFolder, readable, scratch } from './flow-harness.ts';

const command = /\bde\s+flow\b|--[a-z]/;
const pressable = (drawn: unknown) => all(drawn, element => typeof element.props.onPress === 'function' || element.type === 'TextInput');

async function project(t: TestContext, prepare?: (root: string) => void) {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  prepare?.(root);
  await installedAt(t, folder, pluginFolder);
  return { folder, root, real: panelServer(root), view: await loadView() };
}
const pluginList = (entries: object[]) => writeFile(process.env.PASEO_CLI!, `#!/bin/sh\ncat <<'LIST'\n${JSON.stringify(entries)}\nLIST\n`);
const lined = (root: string) => { de(root, 'add', 'release'); de(root, 'stage', 'add', 'release', 'check'); de(root, 'loop', 'release', 'check', '--back-to', 'start'); };
const stored = (root: string) => JSON.parse(de(root, 'show', '--json', '--keep-going')).workflows[0].stages[1] as Record<string, unknown>;
const digits = async (root: string) => /rounds: ([0-9]+)\n/.exec(await readFile(join(root, 'docs', 'release', 'README.md'), 'utf8'))?.[1];
async function atLine(real: FlowRpc) {
  const session = new FlowSession(real);
  await session.load();
  await session.open('release');
  await session.pickLoop('check');
  return session;
}

test('a plugin list that cannot be read, or holds no single copy, draws a fixed sentence and nothing to press', async t => {
  const { folder, real, view } = await project(t);
  const other = join(folder, 'other');
  await mkdir(other);
  await writeFile(join(other, 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  const drawn: string[] = [];
  for (const [list, why] of [['#!/bin/sh\nkill -TERM $$\n', 'list'], ['#!/bin/sh\necho not-json\n', 'list'], [[], 'copies'], [[other, pluginFolder], 'copies']] as const) {
    if (typeof list === 'string') await writeFile(process.env.PASEO_CLI!, list);
    else await pluginList(list.map(path => ({ path, enabled: true })));
    assert.deepEqual(await real.read(), { state: 'no-tool', why });
    const session = new FlowSession(real);
    await session.load();
    const screen = view(session);
    assert.equal(byId(screen, 'flow-no-tool').length, 1);
    assert.doesNotMatch(readable(screen), command);
    assert.doesNotMatch(readable(screen), /plugin|json|copies|SIGTERM/);
    assert.deepEqual(pressable(screen), []);
    drawn.push(readable(screen));
  }
  assert.deepEqual([drawn[0] === drawn[1], drawn[2] === drawn[3], drawn[0] === drawn[2]], [true, true, false]);
});

test('a manifest that does not parse beside the one copy of this plugin is passed over', async t => {
  const { folder } = await project(t);
  const other = join(folder, 'other');
  await mkdir(other);
  await writeFile(join(other, 'paseo-plugin.json'), '{');
  await pluginList([{ enabled: true, path: other }, { enabled: true, path: pluginFolder }]);
  assert.equal(await installedPluginFolder(), await installedPluginFolder(process.env.PASEO_CLI));
  assert.ok((await installedPluginFolder()).length > 0);
  await pluginList([{ enabled: true, path: other }]);
  await assert.rejects(installedPluginFolder());
});

test('check lines that carry a command or a usage line are not drawn as the tool wrote them', async t => {
  const { real, view } = await project(t, lined);
  const usage = `usage: de flow check <workflow> [root]`;
  const optioned = `docs/release/README.md: stage check: give --rounds`;
  const session = new FlowSession({ ...real, check: async () => ({ exit: 2, lines: [usage, optioned] }) });
  await session.load();
  await session.open('release');
  const screen = readable(view(session));
  assert.equal(byId(view(session), 'flow-problem').length, 1);
  assert.doesNotMatch(screen, command);
});

test('a write whose answer is lost is reported by what the file read back holds', async t => {
  const { root, real, view } = await project(t);
  const lost = new FlowSession({ ...real, act: async action => { await real.act(action); throw new Error('reply lost'); } });
  await lost.load();
  lost.setName('release');
  await lost.submitName();
  assert.equal(JSON.parse(de(root, 'show', '--json')).workflows[0].name, 'release');
  assert.deepEqual([byId(view(lost), 'flow-note-written').length, byId(view(lost), 'flow-note-refused').length, byId(view(lost), 'flow-note-unknown').length, lost.locked], [1, 0, 0, false]);
  assert.equal(byId(view(lost), 'flow-card-release').length, 1);

  de(root, 'stage', 'add', 'release', 'check');
  de(root, 'loop', 'release', 'check', '--back-to', 'start', '--rounds', '2');
  let reads = 0;
  const blind = new FlowSession({ ...real,
    read: async () => { reads += 1; if (reads === 3) throw new Error('no reading'); return real.read(); },
    act: async action => { await real.act(action); throw new Error('reply lost'); } });
  await blind.load();
  await blind.open('release');
  await blind.pickLoop('check');
  await blind.pickLimit('ask');
  assert.equal(stored(root)['on-limit'], 'ask');
  assert.deepEqual([byId(view(blind), 'flow-note-unknown').length, byId(view(blind), 'flow-note-refused').length, byId(view(blind), 'flow-note-written').length, byId(view(blind), 'flow-stale').length, blind.locked],
    [1, 0, 0, 1, true]);
  await blind.reread();
  assert.deepEqual([blind.locked, byId(view(blind), 'flow-limit-ask')[0].props['aria-checked']], [false, true]);

  const never = new FlowSession({ ...real, act: async () => { throw new Error('never sent'); } });
  await never.load();
  await never.open('release');
  await never.pickLoop('check');
  await never.pickLimit('close-rejected');
  assert.equal(stored(root)['on-limit'], 'ask');
  assert.deepEqual([byId(view(never), 'flow-note-unknown').length, byId(view(never), 'flow-note-refused').length, byId(view(never), 'flow-note-written').length, never.locked], [1, 0, 0, false]);
});

test('a workflow name, a rounds value and a message the tool takes are taken by the screen too', async t => {
  const long = 'w'.repeat(101);
  const { root, real, view } = await project(t, root => { de(root, 'add', long); });
  const named = new FlowSession(real);
  await named.load();
  await named.open(long);
  assert.deepEqual([named.ui.view, named.locked, byId(view(named), 'flow-unchecked').length], [long, false, 0]);
  await named.back();
  assert.equal(named.ui.view, null);

  await writeFile(join(root, 'docs', long, 'README.md'), '');
  lined(root);
  const session = await atLine(real);
  const beyond = '9007199254740993';
  session.setRounds(beyond);
  await session.commitRounds();
  assert.deepEqual([byId(view(session), 'flow-rounds')[0].props.value, byId(view(session), 'flow-note-written').length], [beyond, 1]);
  assert.equal(await digits(root), beyond);
  session.nudgeRounds(1);
  await session.commitRounds();
  assert.equal(await digits(root), '9007199254740994');
  session.nudgeRounds(-1);
  session.nudgeRounds(-1);
  await session.commitRounds();
  assert.equal(await digits(root), '9007199254740992');

  const message = 'x'.repeat(2001);
  session.setTell(message);
  await session.commitTell();
  assert.deepEqual([stored(root).tell, byId(view(session), 'flow-tell')[0].props.value, byId(view(session), 'flow-note-written').length], [message, message, 1]);
});

test('a check that gives no answer leaves the workflow open, says so, and locks nothing', async t => {
  const { root, real, view } = await project(t, lined);
  const session = new FlowSession({ ...real, check: async () => { throw new Error('no answer'); } });
  await session.load();
  await session.open('release');
  assert.deepEqual([session.ui.view, session.locked, byId(view(session), 'flow-stale').length, byId(view(session), 'flow-unchecked').length], ['release', false, 0, 1]);
  await session.pickLoop('check');
  await session.pickLimit('ask');
  assert.deepEqual([stored(root)['on-limit'], byId(view(session), 'flow-note-written').length, session.locked], ['ask', 1, false]);
  await session.back();
  assert.deepEqual([session.ui.view, byId(view(session), 'flow-card-release').length, byId(view(session), 'flow-unchecked').length], [null, 1, 0]);
});

import assert from 'node:assert/strict';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { FlowSession, type FlowRpc } from '../client/flow-session.ts';
import { installedPluginFolder } from '../server/flow.ts';
import { all, byId, de, installedAt, loadView, panelServer, pluginFolder, readable, realDe, scratch, toolAt } from './flow-harness.ts';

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
  const torn = join(folder, 'torn');
  await mkdir(torn);
  await writeFile(join(torn, 'paseo-plugin.json'), '{');
  for (const [list, why] of [['#!/bin/sh\nkill -TERM $$\n', 'list'], ['#!/bin/sh\necho not-json\n', 'list'], [[], 'copies'], [[other, pluginFolder], 'copies'],
    [[torn], 'unsure'], [[torn, other, pluginFolder], 'copies']] as const) {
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
  assert.deepEqual([drawn[0] === drawn[1], drawn[2] === drawn[3], drawn[3] === drawn[5], new Set(drawn).size], [true, true, true, 3]);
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
  const session = new FlowSession({ ...real, check: async () => ({ exit: 1, lines: [usage, optioned] }) });
  await session.load();
  await session.open('release');
  const screen = readable(view(session));
  assert.equal(byId(view(session), 'flow-problem').length, 1);
  assert.doesNotMatch(screen, command);
});

test('a tool file that is there but cannot be run is told apart from one that is not there', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await toolAt(t, folder, '', 0o644);
  const real = panelServer(root);
  const view = await loadView();
  const draw = async () => { const session = new FlowSession(real); await session.load(); return readable(view(session)); };
  assert.deepEqual(await real.read(), { state: 'no-tool', why: 'unusable' });
  const there = await draw();
  await chmod(join(folder, 'package', 'bin', 'de'), 0o755);
  await writeFile(join(folder, 'package', 'bin', 'de'), `#!/bin/sh\nexec '${realDe}' "$@"\n`);
  assert.equal((await real.read()).state, 'shown');
  const { rm } = await import('node:fs/promises');
  await rm(join(folder, 'package', 'bin', 'de'));
  assert.deepEqual(await real.read(), { state: 'no-tool', why: 'absent' });
  assert.notEqual(await draw(), there);
});

test('a write whose answer is lost is never called written or refused, and the screen shows what was read back', async t => {
  const { root, real, view } = await project(t);
  const notes = (session: FlowSession) => ['written', 'refused', 'unknown'].map(kind => byId(view(session), `flow-note-${kind}`).length);
  const lost = new FlowSession({ ...real, act: async action => { await real.act(action); throw new Error('reply lost'); } });
  await lost.load();
  lost.setName('release');
  await lost.submitName();
  assert.equal(JSON.parse(de(root, 'show', '--json')).workflows[0].name, 'release');
  assert.deepEqual([notes(lost), lost.locked, byId(view(lost), 'flow-card-release').length], [[0, 0, 1], false, 1]);

  de(root, 'stage', 'add', 'release', 'check');
  de(root, 'loop', 'release', 'check', '--back-to', 'start', '--rounds', '2', '--on-limit', 'ask');
  const never = new FlowSession({ ...real, act: async () => { throw new Error('never sent'); } });
  await never.load();
  await never.open('release');
  await never.pickLoop('check');
  await never.startDraw('check');
  await never.pickStage('start');
  assert.deepEqual([notes(never), never.locked], [[0, 0, 1], false]);
  never.nudgeRounds(1);
  await never.pickLimit('close-rejected');
  assert.deepEqual([notes(never), stored(root)['on-limit'], String(stored(root).rounds)], [[0, 0, 1], 'ask', '2']);

  let reads = 0;
  const blind = new FlowSession({ ...real,
    read: async () => { reads += 1; if (reads === 3) throw new Error('no reading'); return real.read(); },
    act: async action => { await real.act(action); throw new Error('reply lost'); } });
  await blind.load();
  await blind.open('release');
  await blind.pickLoop('check');
  const fresh = readable(byId(view(blind), 'flow-rounds-state'));
  blind.setRounds('3');
  await blind.commitRounds();
  assert.equal(String(stored(root).rounds), '3');
  assert.deepEqual([notes(blind), byId(view(blind), 'flow-stale').length, blind.locked, byId(view(blind), 'flow-rounds')[0].props.value], [[0, 0, 1], 1, true, '2']);
  const old = readable(byId(view(blind), 'flow-rounds-state'));
  assert.notEqual(old, fresh);
  await blind.reread();
  assert.deepEqual([notes(blind), blind.locked, byId(view(blind), 'flow-rounds')[0].props.value], [[0, 0, 0], false, '3']);
  assert.notEqual(readable(byId(view(blind), 'flow-rounds-state')), old);
});

test('a refusal whose reading back fails says nothing about what the file holds now', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  lined(root);
  await toolAt(t, folder, `#!/bin/sh\ncase "$2" in show|check) exec '${realDe}' "$@" ;; esac\nexit 2\n`);
  const real = panelServer(root);
  const view = await loadView();
  const refused = async (fail: boolean) => {
    const session: FlowSession = new FlowSession({ ...real, read: async () => { if (fail && session.ui.busy) throw new Error('no reading'); return real.read(); } });
    await session.load();
    await session.open('release');
    await session.pickLoop('check');
    await session.pickLimit('ask');
    assert.deepEqual([byId(view(session), 'flow-note-refused').length, byId(view(session), 'flow-stale').length], [1, fail ? 1 : 0]);
    return readable(byId(view(session), 'flow-note-refused'));
  };
  const [read, unread] = [await refused(false), await refused(true)];
  assert.ok(read !== unread && !unread.includes(read.trim().slice(-12)), unread);
});

test('only the tool\'s documented exits are read: another exit after a write is not a refusal, and a check that never ran lists nothing', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  lined(root);
  de(root, 'loop', 'release', 'check', '--rounds', '2');
  await toolAt(t, folder, `#!/bin/sh\ncase "$2" in show) exec '${realDe}' "$@" ;; check) echo said-by-nobody; echo said-by-nobody >&2; exit 127 ;; esac\n'${realDe}' "$@" || exit $?\nexit 70\n`);
  const real = panelServer(root);
  const view = await loadView();
  assert.deepEqual(await real.check('release'), { exit: 127, lines: [] });
  const session = await atLine(real);
  assert.deepEqual([byId(view(session), 'flow-unchecked').length, byId(view(session), 'flow-problem').length, session.locked], [1, 0, false]);
  session.nudgeRounds(1);
  await session.pickLimit('ask');
  assert.deepEqual([await digits(root), stored(root)['on-limit'], byId(view(session), 'flow-rounds')[0].props.value], ['3', undefined, '3']);
  assert.deepEqual(['written', 'refused', 'unknown'].map(kind => byId(view(session), `flow-note-${kind}`).length), [0, 0, 1]);
});

test('a refusal is told by its whole line and its action: a page that cannot be written, a page that cannot be read, and the rest', async t => {
  const { root, real, view } = await project(t, lined);
  const page = join(root, 'docs', 'release', 'README.md');
  const sound = await readFile(page, 'utf8');
  const rounds = { kind: 'rounds', workflow: 'release', stage: 'check', rounds: '3' } as const;
  await chmod(page, 0o444);
  const session = await atLine(real);
  session.setRounds('3');
  await session.commitRounds();
  const locked = readable(byId(view(session), 'flow-note-refused'));
  assert.deepEqual([await real.act(rounds), await readFile(page, 'utf8') === sound], [{ exit: 2, refusal: 'locked' }, true]);
  await chmod(page, 0o644);
  await writeFile(page, sound.replace('    - name: start', '    someone has no feedback-to'));
  assert.deepEqual(await real.act(rounds), { exit: 2, refusal: 'other' });
  await writeFile(page, sound.replace('### `check`', '### `checked`'));
  assert.deepEqual(await real.act(rounds), { exit: 2, refusal: 'other' });
  session.setRounds('4');
  await session.commitRounds();
  const other = readable(byId(view(session), 'flow-note-refused'));
  assert.ok(locked !== other && !other.includes(join('docs', 'release')), other);
  await writeFile(page, sound);
  assert.deepEqual([await real.act({ kind: 'stage', workflow: 'release', stage: 'check' }), await real.act({ kind: 'back-to', workflow: 'release', stage: 'check', to: 'done' }),
    await real.act({ kind: 'tell', workflow: 'release', stage: 'start', text: 'x' })].map(answer => answer.refusal), ['taken', 'forward', 'no-line']);
});

test('with docs closed to writing or to reading, a refused write names the access to docs and keeps the last reading on the screen', async t => {
  const { root, real, view } = await project(t, lined);
  de(root, 'loop', 'release', 'check', '--rounds', '2');
  const docs = join(root, 'docs');
  const notes = (session: FlowSession) => ['written', 'refused', 'unknown'].map(kind => byId(view(session), `flow-note-${kind}`).length);
  try {
    await chmod(docs, 0o555);
    const adding = new FlowSession(real);
    await adding.load();
    adding.openNaming();
    adding.setName('other');
    await adding.submitName();
    assert.deepEqual([notes(adding), await real.act({ kind: 'add', workflow: 'other' })], [[0, 1, 0], { exit: 2, refusal: 'locked' }]);
    assert.equal(readable(byId(view(adding), 'flow-note-refused')).includes('README'), false);
    await chmod(docs, 0o755);

    const session = await atLine(real);
    await chmod(docs, 0);
    assert.deepEqual([(await real.read()).state, await real.act({ kind: 'rounds', workflow: 'release', stage: 'check', rounds: '3' })], ['refused', { exit: 2, refusal: 'locked' }]);
    session.nudgeRounds(1);
    await session.commitRounds();
    assert.deepEqual([notes(session), session.ui.view, byId(view(session), 'flow-stale').length, byId(view(session), 'flow-reread').length, byId(view(session), 'flow-rounds')[0].props.value, session.locked],
      [[0, 1, 0], 'release', 1, 1, '2', true]);
    await session.reread();
    assert.deepEqual([session.locked, byId(view(session), 'flow-form').length], [true, 1]);
    await chmod(docs, 0o755);
    await session.reread();
    assert.deepEqual([session.locked, byId(view(session), 'flow-stale').length, byId(view(session), 'flow-rounds')[0].props.value], [false, 0, '2']);
  } finally {
    await chmod(docs, 0o755);
  }
});

test('a listing keeps only pages under docs, and a listing that was not obtained says only that', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  const away = join(folder, 'elsewhere', 'README.md');
  const listed = { workflows: [{ name: 'release', path: away, stages: [], lines: [] }, { name: 'dev', path: 'docs/dev/README.md', stages: [], lines: [] }],
    unreadable: [{ path: away, line: 'x' }, { path: 'docs/../README.md', line: 'x' }, { path: 'docs/learn/README.md', line: 'docs/learn/README.md:7: x' }] };
  await toolAt(t, folder, `#!/bin/sh\ncase "$2" in show) cat <<'LIST'\n${JSON.stringify(listed)}\nLIST\n;; esac\n`);
  const real = panelServer(root);
  const read = await real.read();
  assert.ok(read.state === 'shown');
  assert.deepEqual([read.workflows.map(flow => flow.path), read.unreadable], [['docs/dev/README.md'], [{ path: 'docs/learn/README.md', row: 7 }]]);
  await writeFile(join(folder, 'package', 'bin', 'de'), `#!/bin/sh\nPATH=/nonexistent exec '${realDe}' "$@"\n`);
  assert.deepEqual(await real.read(), { state: 'refused', project: 'project' });
});

test('a tool file whose folder cannot be looked into is not said to be there', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await toolAt(t, folder, '');
  const bin = join(folder, 'package', 'bin');
  const { rm } = await import('node:fs/promises');
  await rm(join(bin, 'de'));
  await chmod(bin, 0);
  const read = await panelServer(root).read();
  await chmod(bin, 0o755);
  assert.deepEqual(read, { state: 'no-tool', why: 'unusable' });
});

test('nothing a tool, an error, the plugin list or a page\'s own line says is drawn; only the panel\'s sentences, names and values', async t => {
  const marker = 'zz--hostile-zz';
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  lined(root);
  de(root, 'add', 'broken');
  const mode = join(folder, 'mode');
  await writeFile(mode, 'write');
  await toolAt(t, folder, `#!/bin/sh\nmode=$(cat '${mode}')\ncase "$mode:$2" in listing:show) ;; *:show|*:check) exec '${realDe}' "$@" ;; esac\necho '${marker}' >&2\nexit 2\n`);
  const view = await loadView();
  const real = panelServer(root);
  const drawn: [string, string][] = [];
  const keep = (what: string, session: FlowSession) => { for (const width of [1280, 900]) drawn.push([what, readable(view(session, width))]); };

  const page = join(root, 'docs', 'broken', 'README.md');
  await writeFile(page, (await readFile(page, 'utf8')).replace('    - name: start', `    ${marker}`));
  const session = new FlowSession(real);
  await session.load();
  assert.deepEqual([session.unreadable.length, byId(view(session), 'flow-unreadable-line-broken').length], [1, 1]);
  assert.match(readable(byId(view(session), 'flow-unreadable-line-broken')), /[0-9]/);
  keep('a page with a line of its own that cannot be read', session);
  await session.open('release');
  await session.pickLoop('check');
  await session.pickLimit('ask');
  assert.equal(byId(view(session), 'flow-note-refused').length, 1);
  keep('a write the tool refuses', session);

  await writeFile(mode, 'listing');
  const listing = new FlowSession(real);
  await listing.load();
  assert.equal(byId(view(listing), 'flow-refused').length, 1);
  keep('a listing the tool refuses', listing);
  await writeFile(mode, 'write');

  const thrown = async () => { throw new Error(marker); };
  for (const [what, rpc] of [['read', { ...real, read: thrown }], ['check', { ...real, check: thrown }], ['act', { ...real, act: thrown }]] as const) {
    const rejected = new FlowSession(rpc);
    await rejected.load();
    keep(`a ${what} call rejected before a reading`, rejected);
    await rejected.open('release');
    await rejected.pickLoop('check');
    await rejected.pickLimit('close-rejected');
    keep(`a ${what} call rejected with a workflow open`, rejected);
  }
  const late = new FlowSession({ ...real, read: async () => { if (late.ui.busy) throw new Error(marker); return real.read(); } });
  await late.load();
  await late.open('release');
  await late.pickLoop('check');
  await late.pickLimit('close-rejected');
  assert.equal(byId(view(late), 'flow-stale').length, 1);
  keep('a reading rejected after a write', late);

  const named = join(folder, marker, 'paseo-plugin');
  await mkdir(named, { recursive: true });
  await writeFile(join(named, 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  for (const list of [`cat <<'LIST'\n${JSON.stringify([{ path: named, enabled: true }])}\nLIST`, `echo '${marker}' >&2; exit 3`, `echo '${marker}'`]) {
    await writeFile(process.env.PASEO_CLI!, `#!/bin/sh\n${list}\n`);
    const absent = new FlowSession(panelServer(root));
    await absent.load();
    assert.equal(byId(view(absent), 'flow-no-tool').length, 1);
    keep('a plugin lookup that ends without a tool', absent);
  }
  const plain = 'zzneverstartedzz';
  for (const [failing, mark] of [['show', 'flow-refused'], ['check', 'flow-unchecked'], ['loop', 'flow-note-unknown']]) {
    await toolAt(t, join(folder, failing), `#!/bin/sh\nif [ "$2" = ${failing} ]; then echo '${plain}'; echo '${plain}' >&2; exit 127; fi\nexec '${realDe}' "$@"\n`);
    const launcher = new FlowSession(panelServer(root));
    await launcher.load();
    keep(`a ${failing} that never started, before a workflow is open`, launcher);
    await launcher.open('release');
    await launcher.pickLoop('check');
    launcher.setTell(`told when ${failing} fails`);
    await launcher.commitTell();
    assert.deepEqual([byId(view(launcher), mark).length, byId(view(launcher), 'flow-note-refused').length], [1, 0]);
    keep(`a ${failing} that never started`, launcher);
  }
  assert.ok(drawn.length >= 36);
  assert.deepEqual(drawn.filter(([, text]) => text.includes(marker) || text.includes(plain) || command.test(text)).map(([what]) => what), []);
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

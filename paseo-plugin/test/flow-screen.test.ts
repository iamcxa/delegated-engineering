import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { FlowSession } from '../client/flow-session.ts';
import { all, byId, de, ids, installedAt, loadView, panelServer, pluginFolder, readable, realDe, scratch, tree } from './flow-harness.ts';

async function opened(t: TestContext, prepare?: (root: string) => void | Promise<void>) {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  await prepare?.(root);
  await installedAt(t, folder, pluginFolder);
  const session = new FlowSession(panelServer(root));
  await session.load();
  const view = await loadView();
  const draw = (width?: number) => view(session, width);
  const press = (id: string) => (byId(draw(), id)[0].props.onPress as () => unknown)();
  const type = async (id: string, value: string, then: 'onSubmitEditing' | 'onBlur' = 'onSubmitEditing') => {
    (byId(draw(), id)[0].props.onChangeText as (value: string) => void)(value);
    await (byId(draw(), id)[0].props[then] as () => unknown)();
  };
  const field = (id: string) => byId(draw(), id)[0]?.props.value;
  return { root, session, draw, press, type, field };
}

const lineUnder = (root: string) => { de(root, 'add', 'release'); de(root, 'stage', 'add', 'release', 'check'); de(root, 'loop', 'release', 'check', '--back-to', 'start'); };
const refusal = (root: string, ...args: string[]) => spawnSync(realDe, ['flow', ...args], { cwd: root, encoding: 'utf8' });
const undecodable = (root: string, name: string) => writeFile(join(root, 'docs', name, 'README.md'), Buffer.from([0x2d, 0x2d, 0x2d, 0x0a, 0xff, 0x0a]));
const command = /\bde\s+flow\b|--[a-z]/;
const everyRefusal = `
import ast, json, sys
out = ["cannot do it: x"]
def text(node):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        return "".join(part.value if isinstance(part, ast.Constant) else "x" for part in node.values)
for node in ast.walk(ast.parse(open(sys.argv[1], encoding="utf-8").read())):
    if isinstance(node, ast.Call) and getattr(node.func, "id", None) in ("Refuse", "PageError"):
        out += [found for found in map(text, node.args) if found]
    if isinstance(node, ast.Constant) and isinstance(node.value, str) and node.value.startswith("usage: "):
        out.append(node.value)
print(json.dumps(out))
`;
const withoutSection = async (root: string) => {
  const page = join(root, 'docs', 'release', 'README.md');
  await writeFile(page, (await readFile(page, 'utf8')).replace('### `check`', '### `checked`'));
};

test('an empty project draws no card and goes straight to the name field', async t => {
  const { draw } = await opened(t);
  assert.equal(byId(draw(), 'flow-empty').length, 1);
  assert.equal(byId(draw(), 'flow-name').length, 1);
  assert.deepEqual(ids(draw(), 'flow-card-'), []);
});

test('five workflows are five cards that wrap instead of being cut', async t => {
  const names = ['council', 'dev', 'learn', 'plan', 'review'];
  const { draw, press, session } = await opened(t, root => names.forEach(name => de(root, 'add', name)));
  for (const width of [1280, 900]) {
    assert.deepEqual(ids(draw(width), 'flow-card-'), names.map(name => `flow-card-${name}`));
    assert.equal((byId(draw(width), 'flow-cards')[0].props.style as { flexWrap: string }).flexWrap, 'wrap');
  }
  assert.equal(byId(draw(), 'flow-name').length, 0);
  await press('flow-card-dev');
  assert.equal(session.ui.view, 'dev');
  assert.deepEqual(ids(draw(), 'flow-stage-'), ['flow-stage-start', 'flow-stage-done']);
});

test('nine stages with two lines to one target scroll sideways and neither stage nor line shares a place', async t => {
  const added = ['prepare', 'build', 'a-very-long-stage-name-for-ellipsis', 'test', 'lint', 'check', 'publish'];
  const { draw, session } = await opened(t, root => {
    de(root, 'add', 'release');
    for (const stage of added) de(root, 'stage', 'add', 'release', stage);
    de(root, 'loop', 'release', 'lint', '--back-to', 'prepare');
    de(root, 'loop', 'release', 'check', '--back-to', 'prepare');
  });
  await session.open('release');
  const drawn = draw();
  const stages = ids(drawn, 'flow-stage-').filter(id => id !== 'flow-stage-name');
  assert.deepEqual(stages, ['start', ...added, 'done'].map(name => `flow-stage-${name}`));
  const lefts = [...stages, 'flow-slot'].map(id => (byId(drawn, id)[0].props.style as { left: number; width: number }));
  const sorted = lefts.map(style => style.left).sort((a, b) => a - b);
  assert.ok(sorted.every((left, index) => index === 0 || left - sorted[index - 1] >= lefts[0].width));
  assert.equal(byId(drawn, 'flow-stages')[0].props.horizontal, true);
  assert.deepEqual(ids(drawn, 'flow-line-hit-'), ['flow-line-hit-lint', 'flow-line-hit-check']);
  const [inner, outer] = ['lint', 'check'].map(name => byId(drawn, `flow-line-hit-${name}`)[0].props.style as { left: number; height: number });
  assert.notEqual(inner.left, outer.left);
  assert.ok(outer.height > inner.height);
});

test('a page the tool cannot read is a card beside the others with the tool\'s line, and cannot be opened', async t => {
  const { draw, root } = await opened(t, async root => {
    for (const name of ['dev', 'learn', 'plan']) de(root, 'add', name);
    await undecodable(root, 'learn');
  });
  const said = refusal(root, 'show', '--json');
  assert.equal(said.status, 2);
  assert.ok(said.stderr.trim().split(': ').length >= 2);
  for (const width of [1280, 900]) {
    const cards = byId(draw(width), 'flow-cards')[0];
    assert.deepEqual(ids(cards, 'flow-').filter(id => id !== 'flow-cards' && !id.includes('-line-')), ['flow-card-dev', 'flow-unreadable-learn', 'flow-card-plan']);
    assert.equal(readable(byId(cards, 'flow-unreadable-line-learn')).trim(), said.stderr.trim());
    assert.deepEqual(all(byId(cards, 'flow-unreadable-learn'), element => typeof element.props.onPress === 'function'), []);
  }
});

test('the form shows the message the page holds, and a new one replaces it', async t => {
  const first = 'fix what "check" found';
  const { draw, root, press, type, field } = await opened(t, root => { lineUnder(root); de(root, 'loop', 'release', 'check', '--tell', first); });
  await press('flow-card-release');
  await press('flow-line-label-check');
  assert.equal(field('flow-tell'), first);
  const told = readable(byId(draw(), 'flow-tell-state'));
  (byId(draw(), 'flow-tell')[0].props.onChangeText as (value: string) => void)(first + ' and more');
  assert.notEqual(readable(byId(draw(), 'flow-tell-state')), told);
  assert.equal(byId(draw(), 'flow-tell-how').length, 1);
  (byId(draw(), 'flow-tell')[0].props.onChangeText as (value: string) => void)(first);
  assert.deepEqual([readable(byId(draw(), 'flow-tell-state')), byId(draw(), 'flow-tell-how').length], [told, 0]);
  const before = await tree(root);
  await type('flow-tell', '', 'onBlur');
  assert.equal(byId(draw(), 'flow-tell-error').length, 1);
  assert.deepEqual([field('flow-tell'), await tree(root)], [first, before]);
  await type('flow-tell', 'ask the builder first', 'onBlur');
  assert.equal(field('flow-tell'), 'ask the builder first');
  assert.equal(JSON.parse(de(root, 'show', '--json')).workflows[0].stages[1].tell, 'ask the builder first');
});

test('a tell field stored on a stage is not a written message, whatever its type, and hides no card', async t => {
  const stored = async (root: string, name: string, value: string, bullet?: (line: string) => string) => {
    de(root, 'add', name);
    de(root, 'stage', 'add', name, 'check');
    de(root, 'loop', name, 'check', '--back-to', 'start');
    const page = join(root, 'docs', name, 'README.md');
    const text = await readFile(page, 'utf8');
    const field = '      feedback-to: start\n';
    const written = text.split('\n').find(line => line.startsWith('- **feedback-to:**'));
    assert.ok(text.includes(field) && written);
    await writeFile(page, text.replace(field, field + value).replace(written + '\n', bullet ? bullet(written) : written + '\n'));
  };
  const custom = 'send it back with the log';
  const { draw, press, field, session } = await opened(t, async root => {
    await stored(root, 'plain', '');
    await stored(root, 'text', '      tell: original\n');
    await stored(root, 'number', '      tell: 2\n');
    await stored(root, 'bare', '      tell: original\n', () => '');
    await stored(root, 'both', '      tell: original\n', () => '- **feedback-to:** `start`: ' + custom + '\n');
    await stored(root, 'odd', '      rounds: two\n      on-limit: 3\n');
    await stored(root, 'aimless', '', () => '');
    const aimless = join(root, 'docs', 'aimless', 'README.md');
    await writeFile(aimless, (await readFile(aimless, 'utf8')).replace('feedback-to: start', 'feedback-to: 2'));
  });
  const names = ['aimless', 'bare', 'both', 'number', 'odd', 'plain', 'text'];
  assert.deepEqual(session.unreadable, []);
  assert.deepEqual(ids(draw(), 'flow-card-').filter(id => !id.includes('-open-')), names.map(name => `flow-card-${name}`));
  const seen: Record<string, unknown[]> = {};
  for (const name of ['plain', 'text', 'number', 'bare', 'both', 'odd']) {
    await press(`flow-card-${name}`);
    await press('flow-line-label-check');
    seen[name] = [field('flow-tell'), readable(byId(draw(), 'flow-tell-state'))];
    await session.back();
  }
  assert.equal(seen.plain[0], '');
  assert.deepEqual([seen.text, seen.number, seen.bare, seen.odd], [seen.plain, seen.plain, seen.plain, seen.plain]);
  assert.equal(seen.both[0], custom);
  assert.notEqual(seen.both[1], seen.plain[1]);
  await press('flow-card-odd');
  await press('flow-line-label-check');
  assert.equal(byId(draw(), 'flow-missing').length, 1);
  await session.back();
  await press('flow-card-aimless');
  assert.deepEqual(ids(draw(), 'flow-line-hit-'), []);
});

test('a line with no limit is marked on the canvas and on its card, with the check\'s lines on the line they name', async t => {
  const { draw, root, session, press } = await opened(t, lineUnder);
  assert.equal(byId(draw(), 'flow-card-open-release').length, 1);
  await press('flow-card-release');
  const found = refusal(root, 'check', 'release');
  assert.equal(found.status, 1);
  assert.deepEqual(byId(draw(), 'flow-line-problem-check').map(line => readable(line).trim()), found.stdout.trim().split('\n'));
  await press('flow-line-label-check');
  assert.equal(byId(draw(), 'flow-missing').length, 1);
  await session.pickLimit('ask');
  session.setRounds('2');
  await session.commitRounds();
  assert.deepEqual([byId(draw(), 'flow-missing').length, byId(draw(), 'flow-line-problem-check').length], [0, 0]);
  await session.back();
  assert.equal(byId(draw(), 'flow-card-open-release').length, 0);
});

test('a click that lands while a write is still running is written after it, not lost', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  lineUnder(root);
  await installedAt(t, folder, pluginFolder);
  const real = panelServer(root);
  const calls: unknown[] = [];
  const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  const session = new FlowSession({ ...real, act: async action => { calls.push(action); await pause(1500); return real.act(action); } });
  await session.load();
  const view = await loadView();
  const press = (id: string) => (byId(view(session), id)[0].props.onPress as () => unknown)();
  await session.open('release');
  await press('flow-stage-check');
  const idle = readable(byId(view(session), 'flow-rounds-state'));
  await press('flow-rounds-more');
  await pause(800);
  assert.equal(calls.length, 1);
  await press('flow-rounds-more');
  void press('flow-limit-ask');
  const message = 'send it back with the log';
  (byId(view(session), 'flow-tell')[0].props.onChangeText as (value: string) => void)(message);
  void (byId(view(session), 'flow-tell')[0].props.onSubmitEditing as () => unknown)();
  assert.notEqual(readable(byId(view(session), 'flow-rounds-state')), idle);
  assert.equal(byId(view(session), 'flow-busy').length, 1);
  const settle = async (count: number) => {
    for (let waited = 0; (session.ui.busy || calls.length < count) && waited < 20000; waited += 100) await pause(100);
    await pause(700);
  };
  await settle(4);
  const stage = JSON.parse(de(root, 'show', '--json')).workflows[0].stages[1];
  assert.deepEqual([stage.rounds, stage['on-limit'], stage.tell], [2, 'ask', message]);
  assert.deepEqual(calls.map(call => (call as { kind: string; rounds?: number }).rounds ?? (call as { kind: string }).kind).sort(), [1, 2, 'on-limit', 'tell']);
  assert.deepEqual([byId(view(session), 'flow-rounds')[0].props.value, byId(view(session), 'flow-tell')[0].props.value], ['2', message]);
  assert.equal(byId(view(session), 'flow-busy').length, 0);

  const type = async (name: string) => {
    if (byId(view(session), 'flow-slot').length) await press('flow-slot');
    (byId(view(session), 'flow-stage-name')[0].props.onChangeText as (value: string) => void)(name);
    return (byId(view(session), 'flow-stage-name')[0].props.onSubmitEditing as () => Promise<unknown>)();
  };
  await press('flow-rounds-more');
  await pause(800);
  const both = [type('build'), type('lint')];
  await Promise.all(both);
  await settle(7);
  assert.deepEqual(JSON.parse(de(root, 'show', '--json')).workflows[0].stages.map((item: { name: string }) => item.name).sort(), ['build', 'check', 'done', 'lint', 'start']);
});

test('a refusal stays on the screen when a waiting write follows it', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  lineUnder(root);
  await installedAt(t, folder, pluginFolder);
  const real = panelServer(root);
  const reason = 'docs/release/README.md: refused for this test';
  let count = 0;
  const session = new FlowSession({ ...real, act: async action => {
    count += 1;
    await new Promise(resolve => setTimeout(resolve, 300));
    return count === 1 ? { exit: 2, line: reason } : real.act(action);
  } });
  await session.load();
  const view = await loadView();
  await session.open('release');
  session.pickLoop('check');
  const first = session.pickLimit('ask');
  session.setRounds('2');
  await Promise.all([first, session.commitRounds()]);
  assert.equal(count, 2);
  assert.equal(JSON.parse(de(root, 'show', '--json')).workflows[0].stages[1].rounds, 2);
  assert.ok(readable(byId(view(session), 'flow-note-refused')).includes(reason));
});

test('picking a stage that has a return line opens its form, and its button draws the line again to another stage', async t => {
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  de(root, 'add', 'release');
  for (const stage of ['build', 'check']) de(root, 'stage', 'add', 'release', stage);
  de(root, 'loop', 'release', 'check', '--back-to', 'build', '--rounds', '2', '--on-limit', 'ask', '--tell', 'fix it first');
  await installedAt(t, folder, pluginFolder);
  const real = panelServer(root);
  const calls: unknown[] = [];
  const session = new FlowSession({ ...real, act: action => { calls.push(action); return real.act(action); } });
  await session.load();
  const view = await loadView();
  const press = (id: string) => (byId(view(session), id)[0].props.onPress as () => unknown)();
  await session.open('release');
  await press('flow-stage-build');
  const first = readable(byId(view(session), 'flow-draw-start'));
  assert.equal(byId(view(session), 'flow-form').length, 0);
  await press('flow-stage-check');
  assert.deepEqual([byId(view(session), 'flow-form').length, byId(view(session), 'flow-panel-line').length], [1, 0]);
  const again = readable(byId(view(session), 'flow-draw-start'));
  assert.ok(again.trim() && again !== first);
  await press('flow-draw-start');
  await press('flow-stage-build');
  const kept = session.ui.note?.text ?? '';
  assert.equal(byId(view(session), 'flow-tell')[0].props.value, 'fix it first');
  calls.length = 0;
  await press('flow-draw-start');
  await press('flow-stage-start');
  assert.deepEqual(calls, [{ kind: 'back-to', workflow: 'release', stage: 'check', to: 'start' }]);
  assert.ok(kept && (session.ui.note?.text ?? '').split('；').length > kept.split('；').length);
  const stage = JSON.parse(de(root, 'show', '--json', '--keep-going')).workflows[0].stages[2];
  assert.deepEqual(stage, { name: 'check', 'feedback-to': 'start', rounds: 2, 'on-limit': 'ask' });
  assert.equal(byId(view(session), 'flow-form').length, 1);
  assert.deepEqual([byId(view(session), 'flow-rounds')[0].props.value, byId(view(session), 'flow-tell')[0].props.value], ['2', '']);
  assert.doesNotMatch(readable(view(session)), command);
});

test('a refusal shows the tool\'s line with a next step, changes no file, and the form shows the file\'s value again', async t => {
  const { draw, root, session, press, type, field } = await opened(t, root => {
    lineUnder(root);
    de(root, 'loop', 'release', 'check', '--rounds', '2', '--on-limit', 'ask');
  });
  await press('flow-card-release');
  await press('flow-line-label-check');
  const heldBefore = readable(byId(draw(), 'flow-rounds-state'));
  await withoutSection(root);
  const before = await tree(root);
  await type('flow-rounds', '3');
  const said = refusal(root, 'loop', 'release', 'check', '--rounds', '3');
  assert.equal(said.status, 2);
  assert.equal(session.ui.note?.kind, 'refused');
  const shown = readable(byId(draw(), 'flow-note-refused'));
  const [toolLine, nextStep] = shown.split(said.stderr.trim());
  assert.ok(nextStep !== undefined && toolLine.length > 0);
  assert.ok(nextStep.trim().split('。').filter(Boolean).length >= 2);
  assert.deepEqual(await tree(root), before);
  assert.equal(field('flow-rounds'), '2');
  for (const width of [1280, 900]) {
    assert.equal(readable(draw(width)).split(said.stderr.trim()).length, 2, `the tool's line is on the screen once at ${width}`);
    for (const cell of ['flow-rounds-state', 'flow-limit-state']) assert.notEqual(readable(byId(draw(width), cell)), heldBefore);
  }
});

test('a return line taken out of the file under its open form is refused with the reason and a step on the screen', async t => {
  const { draw, root, session, press, type } = await opened(t, root => { de(root, 'add', 'release'); de(root, 'stage', 'add', 'release', 'check'); });
  const page = join(root, 'docs', 'release', 'README.md');
  const noLine = await readFile(page);
  de(root, 'loop', 'release', 'check', '--back-to', 'start', '--rounds', '2', '--on-limit', 'ask');
  await session.load();
  await press('flow-card-release');
  await press('flow-line-label-check');
  await writeFile(page, noLine);
  await type('flow-rounds', '3');
  const said = refusal(root, 'loop', 'release', 'check', '--rounds', '3');
  assert.equal(said.status, 2);
  assert.match(said.stderr, command);
  const reason = said.stderr.trim().split(':')[0];
  assert.deepEqual(await readFile(page), noLine);
  for (const width of [1280, 900]) {
    const note = readable(byId(draw(width), 'flow-note-refused'));
    assert.ok(note.includes(reason), note);
    assert.doesNotMatch(readable(draw(width)), command);
    assert.equal(byId(draw(width), 'flow-form').length, 0);
  }
  const note = readable(byId(draw(), 'flow-note-refused'));
  await press('flow-stage-check');
  const control = readable(byId(draw(), 'flow-draw-start')).trim();
  assert.ok(control && note.includes(control), note);
  await press('flow-draw-start');
  await press('flow-stage-start');
  assert.equal(JSON.parse(de(root, 'show', '--json')).workflows[0].stages[1]['feedback-to'], 'start');
});

test('no line the tool can refuse with puts a command on the screen', async t => {
  const lines: string[] = JSON.parse(execFileSync('python3', ['-B', '-c', everyRefusal, join(pluginFolder, '..', 'bin', 'de_flow.py')], { encoding: 'utf8' }));
  assert.ok(lines.length > 30 && lines.filter(line => command.test(line)).length >= 8, String(lines.length));
  const folder = await scratch(t);
  const root = join(folder, 'project');
  await mkdir(root);
  lineUnder(root);
  await installedAt(t, folder, pluginFolder);
  let line = '';
  const real = panelServer(root);
  const [read, checked] = [await real.read(), await real.check('release')];
  const session = new FlowSession({ read: async () => read, check: async () => checked, act: async () => ({ exit: 2, line }) });
  await session.load();
  const view = await loadView();
  await session.open('release');
  session.pickLoop('check');
  const shown: string[] = [];
  for (line of lines) {
    await session.pickLimit('ask');
    assert.equal(session.ui.note?.kind, 'refused');
    for (const width of [1280, 900]) shown.push(readable(view(session, width)));
  }
  for (line of lines) {
    const listing = new FlowSession({ read: async () => ({ state: 'refused' as const, project: 'project', line }), check: real.check, act: real.act });
    await listing.load();
    assert.equal(byId(view(listing), 'flow-refused-line').length, 1);
    shown.push(readable(view(listing)));
  }
  assert.deepEqual(shown.filter(text => command.test(text)), []);
  const plain = lines.find(text => !command.test(text) && !text.startsWith('usage'))!;
  line = plain;
  await session.pickLimit('ask');
  assert.ok(readable(byId(view(session), 'flow-note-refused')).includes(plain));
});

test('with no de beside the plugin the screen names the missing file and has nothing to press', async t => {
  const folder = await scratch(t);
  const [root, plugin] = [join(folder, 'project'), join(folder, 'package', 'paseo-plugin')];
  await mkdir(root);
  await mkdir(plugin, { recursive: true });
  await writeFile(join(plugin, 'paseo-plugin.json'), JSON.stringify({ id: 'watcher-activity' }));
  await installedAt(t, folder, plugin);
  const session = new FlowSession(panelServer(root));
  await session.load();
  const drawn = (await loadView())(session);
  assert.ok(readable(byId(drawn, 'flow-no-tool')).includes(join(plugin, '..', 'bin', 'de')));
  assert.deepEqual(all(drawn, element => typeof element.props.onPress === 'function' || element.type === 'TextInput'), []);
});

test('what the screen checks itself never reaches the tool', async t => {
  const { draw, root, session, press, type } = await opened(t, lineUnder);
  const before = await tree(root);
  await press('flow-new');
  for (const name of ['', 'Bad Name', 'a', '-x', 'release']) {
    await type('flow-name', name);
    assert.equal(byId(draw(), 'flow-name-error').length, 1, name);
  }
  session.cancel();
  await press('flow-card-release');
  await press('flow-slot');
  await type('flow-stage-name', 'Bad Name');
  assert.equal(byId(draw(), 'flow-stage-error').length, 1);
  session.cancel();
  await press('flow-stage-check');
  await press('flow-draw-start');
  await press('flow-stage-done');
  assert.equal(byId(draw(), 'flow-draw-error').length, 1);
  session.cancel();
  await press('flow-line-label-check');
  await type('flow-rounds', '0');
  assert.equal(byId(draw(), 'flow-rounds-error').length, 1);
  for (const broken of ['two\u2028lines', 'two\flines', 'two\nlines']) {
    await type('flow-tell', broken);
    assert.equal(byId(draw(), 'flow-tell-error').length, 1, JSON.stringify(broken));
  }
  assert.equal(session.ui.note, null);
  assert.deepEqual(await tree(root), before);
});

test('no state of the acceptance list shows a command', async t => {
  const { draw, root, session, press, type } = await opened(t);
  const seen: string[] = [];
  const look = (state: string) => {
    for (const width of [1280, 900]) seen.push(`${state} at ${width}: ${readable(draw(width))}`);
  };
  look('empty project');
  session.setName('release');
  look('name field');
  await session.submitName();
  await press('flow-card-release');
  look('new workflow open');
  await press('flow-slot');
  look('stage slot open');
  await type('flow-stage-name', 'Bad Name');
  look('stage name refused');
  await type('flow-stage-name', 'check');
  assert.equal(byId(draw(), 'flow-draw-start').length, 0);
  look('stages and nothing picked');
  await press('flow-stage-check');
  assert.equal(byId(draw(), 'flow-draw-start').length, 1);
  look('a stage with no return line yet');
  await press('flow-draw-start');
  assert.equal(byId(draw(), 'flow-draw').length, 1);
  look('choosing where the line goes back to');
  await press('flow-stage-start');
  look('return line drawn and not complete');
  await type('flow-rounds', '2');
  await press('flow-limit-ask');
  look('complete');
  await type('flow-tell', 'fix what the check found, then send it back', 'onBlur');
  assert.equal(session.ui.note?.kind, 'written');
  look('message written');
  await session.back();
  await press('flow-card-release');
  await press('flow-stage-check');
  assert.equal(byId(draw(), 'flow-form').length, 1);
  look('a stage with a line picked');
  await withoutSection(root);
  await type('flow-rounds', '3');
  assert.equal(session.ui.note?.kind, 'refused');
  look('a refusal');
  await session.back();
  for (const name of ['council', 'dev', 'learn', 'plan']) de(root, 'add', name);
  await session.load();
  look('five workflows');
  await press('flow-new');
  assert.equal(byId(draw(), 'flow-name').length, 1);
  look('new workflow among the others');
  session.cancel();
  for (const stage of ['prepare', 'build', 'test', 'lint', 'verify', 'publish', 'announce']) de(root, 'stage', 'add', 'dev', stage);
  await session.open('dev');
  look('nine stages');
  await undecodable(root, 'learn');
  await session.back();
  assert.equal(byId(draw(), 'flow-unreadable-learn').length, 1);
  look('a page that cannot be read');
  assert.equal(seen.length, 34);
  assert.deepEqual(seen.filter(text => command.test(text)), []);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { batch } from '../writer/actions.mjs';
import { read } from '../writer/document.mjs';
import { problems } from '../writer/problems.mjs';
import { graphOf } from '../src/model.ts';

const page = 'docs/sample/README.md';
const other = 'docs/target/README.md';
const act = (kind, extra = {}) => ({ kind, workflow: 'sample', stage: 'inspect', ...extra });
const initial = batch({
  pages: { [page]: null, [other]: null },
  actions: [act('add'), act('stage'), act('add', { workflow: 'target' })],
}).pages;

test('batch refuses the whole edit after a link and keeps its caller’s input', () => {
  const input = structuredClone(initial);
  const actions = [act('link', { to: 'target' }), act('title', { stage: 'missing', text: 'New' })];
  assert.throws(() => batch({ pages: input, actions }));
  assert.deepEqual(input, initial);
  const cli = fileURLToPath(new URL('../writer/cli.mjs', import.meta.url));
  const run = spawnSync(process.execPath, [cli], { input: JSON.stringify({ pages: input, actions }) });
  assert.equal(run.status, 2);
  assert.equal(run.stdout.byteLength, 0);
  assert.equal(Number(run.stderr.toString().split(':', 1)[0]), 1);
});

test('loop counts keep their digits and stage titles belong to the page being drawn', () => {
  for (const eol of ['\n', '\r\n']) {
    const pages = { [page]: initial[page].replaceAll('\n', eol) };
    const { pages: changed } = batch({
      pages,
      actions: [
        act('back-to', { to: 'start' }),
        act('rounds', { rounds: '900719925474099312345' }),
        act('title', { text: 'First project' }),
      ],
    });
    const view = (text) => read({ path: page, text });
    const first = view(changed[page]);
    assert.equal(first.stages[1].rounds, '900719925474099312345');
    const second = view(
      batch({ pages: changed, actions: [act('title', { text: 'Second project' })] }).pages[page],
    );
    assert.equal(graphOf(second).steps.find((s) => s.id === 'inspect').title, 'Second project');
    assert.equal(graphOf(first).steps.find((s) => s.id === 'inspect').title, 'First project');
    assert.deepEqual(
      batch({ pages: changed, actions: [act('rounds', { rounds: '900719925474099312345' })] }),
      { pages: {} },
    );
  }
});

test('inserting and removing a named result updates the actual transition', () => {
  const text = initial[page].replace(
    '\n---\n',
    '\n  transitions:\n    - from: start\n      to: inspect\n      label: READY\n---\n',
  );
  const { pages } = batch({
    pages: { [page]: text },
    actions: [act('insert', { stage: 'audit', after: 'start', reach: [{ from: 'start', label: 'READY' }] })],
  });
  const after = read({ path: page, text: pages[page] });
  assert.equal(after.lines.find((line) => line.label === 'READY').to, 'audit');
  const removed = batch({
    pages,
    actions: [
      act('delete', {
        stage: 'audit',
        routes: { 'order:start': 'inspect', 'result:start:READY': 'inspect' },
        hand: null,
      }),
    ],
  });
  assert.equal(removed.pages[page], text);
});

test('a caller can be checked against either version of its receiver', () => {
  const { pages } = batch({ pages: initial, actions: [act('link', { to: 'target' })] });
  assert.deepEqual(problems({ ...initial, [page]: pages[page] }, 'sample'), [
    { path: page, code: 'missing-opener', stage: 'inspect', target: 'target' },
  ]);
  assert.deepEqual(problems(pages, 'sample'), []);
});

test('a loop edit ignores fenced examples and refuses duplicate active clauses', () => {
  const edits = [act('back-to', { to: 'start' }), act('rounds', { rounds: '2' })];
  const base = batch({ pages: initial, actions: edits }).pages[page];
  const example = ['~~~md', '- **rounds:** `8`: example', '~~~', ''].join('\n');
  const before = base.replace('### `inspect`\n', '### `inspect`\n' + example);
  const change = (text, action) => batch({ pages: { [page]: text }, actions: [action] }).pages[page];
  const update = act('rounds', { rounds: '3' });
  const after = change(before, update);
  assert.equal(after, change(base, update).replace('### `inspect`\n', '### `inspect`\n' + example));
  assert.equal(
    change(before, act('no-loop')),
    change(base, act('no-loop')).replace('### `inspect`\n', '### `inspect`\n' + example),
  );
  assert.throws(() =>
    change(base.replace('### `inspect`\n', '### `inspect`\n- **rounds:** extra\n'), update),
  );
});

test('unlink removes a quoted opener from both declarations and preserves its neighbours', () => {
  const linked = batch({ pages: initial, actions: [act('link', { to: 'target' })] }).pages;
  const source = linked[other]
    .replace(
      'stages:',
      [
        'on:',
        '  workflow_call:',
        '    from:',
        '      - flow: "sample"',
        '        step: "inspect"',
        '      - any',
        'stages:',
      ].join('\n'),
    )
    .replace('["sample/inspect"]', '["sample/inspect", "any"]');
  const { pages } = batch({ pages: { ...linked, [other]: source }, actions: [act('unlink')] });
  const target = read({ path: other, text: pages[other] });
  assert.deepEqual(target['input-from'], ['any']);
  assert.deepEqual(target.on.workflow_call.from, ['any']);
});

test('a hand-off at EOF leaves the final prose line intact', () => {
  const caller = initial[page].trimEnd();
  const linked = batch({ pages: { ...initial, [page]: caller }, actions: [act('link', { stage: 'done', to: 'target' })] }).pages;
  assert.ok(linked[page].includes(caller.split('\n').at(-1) + '\n- **hands to:**'));
});

test('unlink restores inferred openers and an existing empty workflow_call', () => {
  for (const declaration of ['', 'on:\n  workflow_call: {}\n']) {
    const target = initial[other].replace('stages:', declaration + 'stages:');
    const pages = { ...initial, [other]: target };
    const linked = batch({ pages, actions: [act('link', { to: 'target' })] }).pages;
    assert.equal(batch({ pages: linked, actions: [act('unlink')] }).pages[other], target);
  }
});

test('instructions cannot introduce an active heading, fence or generated clause', () => {
  for (const text of ['~~~sh\nls', '### `done`', '- **rounds:** two']) {
    assert.throws(() => batch({ pages: initial, actions: [act('how', { text })] }));
  }
  const broken = initial[page].replace('### `inspect`\n', '### `inspect`\n~~~\n');
  const fixed = batch({ pages: { [page]: broken }, actions: [act('how', { text: 'Repaired.' })] });
  assert.ok(fixed.pages[page].includes('### `done`'));
  assert.equal(problems(fixed.pages, 'sample').length, 0);
});

test('how refuses mixed line endings', () => {
  assert.throws(() => batch({ pages: { [page]: initial[page].replace('\n', '\r\n') }, actions: [act('how', { text: 'Changed.' })] }));
});

test('rerouting a return keeps the sentence about it', () => {
  const pages = batch({ pages: initial, actions: [
    act('stage', { stage: 'later', after: 'inspect' }),
    act('back-to', { stage: 'later', to: 'inspect' }),
    act('tell', { stage: 'later', text: 'Recheck the signed decision.' })
  ] }).pages;
  const deleted = batch({ pages, actions: [act('delete', { routes: { 'order:start': 'later', 'return:later': 'start' }, hand: null })] });
  assert.ok(deleted.pages[page].includes('- **feedback-to:** `start`: Recheck the signed decision.'));
});

test('a missing receiver is an identified refusal', () => {
  assert.throws(() => batch({ pages: { ...initial, [other]: null }, actions: [act('link', { to: 'target' })] }), { kind: 'gone' });
});

test('editing a page preserves its scalar end', () => {
  const pages = { [page]: initial[page].replace('stages:', 'end: archived\nstages:') };
  assert.ok(batch({ pages, actions: [act('title', { text: 'Check' })] }).pages[page].includes('\nend: archived\n'));
});

test('moving or dropping a hand-off refuses an attached comment, even after the last input', () => {
  const linked = batch({pages:initial, actions:[act('link',{to:'target', with:{name:'value'}})]}).pages;
  for(const hand of [null,'start']) {
    for(const text of [linked[page].replace('      with:', '      with:\n        # belongs to the input'), linked[page].replace(/(        name: [^\n]+)/, '$1\n        # keep this explanation')]) {
      assert.notEqual(text,linked[page]);
      assert.throws(()=>batch({pages:{...linked,[page]:text},actions:[act('delete',{routes:{'order:start':'done'},hand})]}), /comment/);
    }
  }
});

test('an open fence cannot hide a new stage or loop clause', () => {
  for (const eol of ['\n', '\r\n']) {
    const text = initial[page].replace('### `inspect`\n', '### `inspect`\n~~~sh\n').replaceAll('\n', eol);
    const pages = { [page]: text };
    for (const action of [act('stage', { stage: 'audit' }), act('back-to', { to: 'start' })])
      assert.throws(() => batch({ pages, actions: [action] }));
    assert.deepEqual(batch({ pages, actions: [act('no-loop')] }).pages, {});
  }
});

test('loop edits before an open fence leave the fenced example alone', () => {
  const loop = batch({ pages: initial, actions: [act('back-to', { to: 'start' })] }).pages[page];
  const tail = '```md\n- **feedback-to:** `sample`\n';
  const pages = { [page]: loop.replace('### `done`', tail + '### `done`') };
  const updated = batch({ pages, actions: [act('tell', { text: 'Try again.' })] }).pages;
  const removed = batch({ pages: updated, actions: [act('no-loop')] }).pages;
  assert.equal(removed[page], initial[page].replace('### `done`', tail + '### `done`'));
});

for (const raw of ['0', '2.0']) {
  test('invalid rounds ' + raw + ' survives unrelated edits until explicitly corrected', () => {
    const text = initial[page].replace('    - name: inspect\n',
      '    - name: inspect\n      feedback-to: start\n      rounds: ' + raw + '\n');
    const pages = { [page]: text };
    assert.equal(read({ path: page, text }).stages[1].rounds, undefined);
    assert.deepEqual(problems(pages, 'sample'), [{ path: page, stage: 'inspect', code: 'rounds', value: raw }]);
    const title = act('title', { text: 'Check' });
    const renamed = batch({ pages, actions: [title] }).pages;
    assert.equal(renamed[page].split('      rounds: ')[1].split('\n')[0], raw);
    const clause = '- **rounds:** `' + raw + '`: original limit';
    const withClause = text.replace('### `inspect`\n', '### `inspect`\n' + clause + '\n');
    const revised = batch({ pages: { [page]: withClause }, actions: [act('how', { text: 'Read.' })] });
    assert.ok(revised.pages[page].includes(clause));
    const fixed = batch({ pages, actions: [act('rounds', { rounds: '2' })] }).pages;
    assert.deepEqual(problems(fixed, 'sample'), []);
    assert.equal(read({ path: page, text: fixed[page] }).stages[1].rounds, '2');
  });
}

test('the CLI enforces the Node patch level before accepting writes', () => {
  const cli = new URL('../writer/cli.mjs', import.meta.url);
  for (const version of ['18.20.8', '20.18.9', '20.19.5', '20.19.6', '22.0.0']) {
    const start = `Object.defineProperty(process.versions, 'node', {value: '${version}'}); await import('${cli.href}')`;
    const input = JSON.stringify({ pages: { [page]: null }, actions: [act('add')] });
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', start, '--', '--json-errors'], { input });
    if (version === '20.19.6' || version === '22.0.0') {
      assert.equal(run.status, 0);
      assert.ok(JSON.parse(run.stdout).pages[page]);
    } else {
      assert.equal(run.status, 2);
      assert.equal(run.stdout.byteLength, 0);
      assert.equal(JSON.parse(run.stderr).kind, 'node');
    }
  }
});

test('delete transfers the hand-off inputs intact and cannot skip the next step', () => {
  const linked = batch({ pages: initial, actions: [act('link', { to: 'target', with: { id: '007' } })] }).pages;
  const block = '      with:\n        id: "007"\n        count: 900719925474099312345\n';
  const pages = { ...linked, [page]: linked[page].replace('      with:\n        id: "007"\n', block) };
  const remove = to => batch({ pages, actions: [act('delete', { routes: { 'order:start': to }, hand: 'start' })] });
  assert.throws(() => remove('start'));
  const changed = remove('done').pages;
  assert.ok(changed[page].includes(block));
  const first = read({ path: page, text: changed[page] }).stages[0];
  assert.equal(first.calls, 'target');
  assert.equal(first.with.id, '007');
  assert.equal(first.with.count, 900719925474099312345n);
  assert.deepEqual(read({ path: other, text: changed[other] })['input-from'], ['sample/start']);
});

test('how keeps the return, limit and hand-off clauses verbatim', () => {
  const pages = batch({ pages: initial, actions: [
    act('back-to', { to: 'start' }), act('tell', { text: 'Keep the original notes.' }),
    act('rounds', { rounds: '2' }), act('on-limit', { value: 'ask' }), act('link', { to: 'target' }),
  ] }).pages;
  const after = batch({ pages, actions: [act('how', { text: 'New instructions.' })] }).pages;
  const clauses = text => text.split('\n').filter(row => row.startsWith('- **'));
  assert.equal(clauses(pages[page]).length, 4);
  assert.deepEqual(clauses(after[page]), clauses(pages[page]));
  assert.equal(after[other], undefined);
});

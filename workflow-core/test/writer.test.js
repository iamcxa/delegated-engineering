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

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { batch } from '../writer/actions.mjs';
import { read } from '../writer/document.mjs';
import { problems } from '../writer/problems.mjs';
import { graphOf } from '../src/model.ts';
import { refusalText } from '../editor/draft-fields.mjs';
import { ZH } from '../editor/words.mjs';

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

// The five shipped pages that state their openers, inputs and outputs twice.
const shipped = Object.fromEntries(['council', 'dev', 'learn', 'plan', 'review'].map((name) => [name,
  readFileSync(new URL('../../docs/' + name + '/README.md', import.meta.url), 'utf8').replaceAll('\r\n', '\n')]));
const pathFor = (name) => 'docs/' + name + '/README.md';
function edit(name, text, kind, fields) {
  const path = pathFor(name);
  return batch({ pages: { [path]: text }, actions: [{ kind, workflow: name, ...fields }] }).pages[path] ?? text;
}
// The comparison `de flow check` makes, as restated_problems in bin/de_flow.py does it.
function disagreements(name, text) {
  const m = read({ path: pathFor(name), text });
  const plain = (value) => (Array.isArray(value) ? value.map(String).sort() : value);
  const openers = m.on && [
    ...(m.on.workflow_call?.from ?? []).map((who) => (typeof who === 'string' ? who : who.flow + '/' + who.step)),
    ...(m.on.schedule ?? []).map((who) => 'outside: ' + (who.name ?? who.cron)),
    ...('workflow_dispatch' in m.on ? ['person'] : []),
  ];
  return [['input-from', openers], ['input-carries', m.inputs && Object.keys(m.inputs)],
    ['output-results', m.outputs?.results], ['output-hands-back', m.outputs?.description]]
    .filter(([key, said]) => said !== undefined && key in m && JSON.stringify(plain(m[key])) !== JSON.stringify(plain(said)))
    .map(([key]) => key);
}
const flat = { carries: 'input-carries', from: 'input-from', results: 'output-results', handsBack: 'output-hands-back' };

for (const [name, source] of Object.entries(shipped)) {
  test('io and openers on the shipped ' + name + ' page keep both forms agreeing', () => {
    const now = read({ path: pathFor(name), text: source });
    const changes = [];
    for (const [field, extra, fresh] of [['carries', 'owner', 'topic'], ['results', 'DROPPED', 'MERGED'], ['from', 'outside: mail', 'review/repair']]) {
      const have = now[flat[field]];
      for (const wanted of [[...have, extra], have.slice(1), [fresh], []]) {
        if (field !== 'from' || wanted.length) changes.push(['io', { [field]: wanted }]);
        if (field === 'from') changes.push(['openers', { from: wanted }]);
      }
    }
    for (const from of [['any'], ['person'], ['person', 'any', 'dev/scope', 'outside: a "quoted" place']])
      changes.push(['io', { from }], ['openers', { from }]);
    changes.push(['io', { handsBack: 'a different "thing": here' }]);
    assert.deepEqual(disagreements(name, source), []);
    for (const eol of ['\n', '\r\n'])
      for (const [kind, fields] of changes) {
        const out = edit(name, source.replaceAll('\n', eol), kind, fields);
        const what = kind + ' ' + JSON.stringify(fields);
        assert.deepEqual(disagreements(name, out.replaceAll('\r\n', '\n')), [], what);
        for (const [field, value] of Object.entries(fields))
          assert.deepEqual(read({ path: pathFor(name), text: out })[flat[field]], value, what);
        if (eol === '\r\n') assert.ok(!/[^\r]\n/.test(out), what);
        // Undoing the request leaves nothing to disagree about either.
        const back = edit(name, out, kind === 'openers' || fields.from ? 'openers' : 'io',
          Object.fromEntries(Object.keys(fields).map((field) => [field, now[flat[field]]])));
        assert.deepEqual(disagreements(name, back.replaceAll('\r\n', '\n')), [], 'undo ' + what);
      }
  });
}

test('a block is patched line by line, and what stays is not touched', () => {
  const learn = shipped.learn.replace('  rests_on:\n', '  # about the next one\n  rests_on:\n');
  assert.equal(edit('learn', learn, 'io', { carries: ['title', 'expects', 'owner'] }), learn
    .replace('input-carries: ["title", "rests_on", "expects"]', 'input-carries: ["title", "expects", "owner"]')
    .replace('  rests_on:\n    description: "The LEARNING.md entries or cards it starts from."\n', '')
    .replace('    description: "One number and its direction."\n', '    description: "One number and its direction."\n  owner: {}\n'));
  assert.equal(edit('learn', learn, 'io', { results: ['REJECTED', 'DROPPED'], handsBack: 'a note' }), learn
    .replace('output-results: ["PASSED", "REJECTED"]', 'output-results: ["REJECTED", "DROPPED"]')
    .replace('  results: ["PASSED", "REJECTED"]', '  results: ["REJECTED", "DROPPED"]')
    .replace(/^output-hands-back: .*$/m, 'output-hands-back: "a note"')
    .replace(/^ {2}description: "the change kept.*$/m, '  description: "a note"'));

  const dev = shipped.dev.replace('      - flow: learn\n        step: closed\n', '      # why learn\n      - flow: learn\n        step: closed\n        via: card\n');
  assert.equal(edit('dev', dev, 'openers', { from: ['learn/closed', 'learn/proposed', 'review/repair', 'any', 'outside: mail'] }), dev
    .replace(/^input-from: .*$/m, 'input-from: ["learn/closed", "learn/proposed", "review/repair", "any", "outside: mail"]')
    .replace('      - flow: plan\n        step: filed\n', '')
    .replace('        step: repair\n  workflow_dispatch: {}\n', '        step: repair\n      - any\n  schedule:\n    - name: "mail"\n'));
});

test('a block patch reads inline and block forms, and fills or empties either', () => {
  const page = (block) => shipped.plan.replace(/^on:\n(?:  .*\n)+inputs:\n(?:  .*\n)+outputs:\n(?: {2}.*\n)+/m, block)
    .replace(/^input-carries: .*$/m, 'input-carries: []').replace(/^input-from: .*$/m, 'input-from: []')
    .replace(/^output-results: .*$/m, 'output-results: []');
  const cases = [
    ['on: {}\ninputs: {}\noutputs:\n  results: []\n',
      { carries: ['title'], from: ['learn/proposed', 'outside: mail'], results: ['PASSED'], handsBack: 'x' },
      'on:\n  workflow_call:\n    from:\n      - flow: learn\n        step: proposed\n  schedule:\n    - name: "mail"\ninputs:\n  title: {}\noutputs:\n  results: ["PASSED"]\n'],
    ['on:\n  workflow_call: {}\n  schedule: []\noutputs:\n  description: "y"\n',
      { from: ['any', 'outside: mail'], results: ['PASSED'] },
      'on:\n  workflow_call:\n    from:\n      - any\n  schedule:\n    - name: "mail"\noutputs:\n  description: "y"\n'],
    ['on:\n  workflow_call:\n    from: [any]\noutputs:\n  results:\n    # first\n    - PASSED\n    - REJECTED\n',
      { from: ['any', 'dev/scope'], results: ['REJECTED', 'DROPPED'] },
      'on:\n  workflow_call:\n    from: ["any", "dev/scope"]\noutputs:\n  results:\n    # first\n    - REJECTED\n    - "DROPPED"\n'],
  ];
  for (const [before, fields, after] of cases)
    for (const eol of ['\n', '\r\n']) {
      const out = edit('plan', page(before).replaceAll('\n', eol), 'io', fields);
      assert.ok(out.replaceAll('\r\n', '\n').includes('\n' + after + 'stages:\n'), out);
    }
  const full = page('on:\n    workflow_call:\n        from:\n            - flow: learn\n              step: proposed\n    schedule:\n        - name: mail\ninputs:\n    title:\n        description: t\noutputs:\n    results:\n        - PASSED\n')
    .replace('input-carries: []', 'input-carries: ["title"]').replace('input-from: []', 'input-from: ["learn/proposed", "outside: mail"]')
    .replace('output-results: []', 'output-results: ["PASSED"]');
  const emptied = edit('plan', edit('plan', full, 'io', { carries: [], results: [] }), 'openers', { from: [] });
  assert.ok(emptied.includes('\non:\n    workflow_call: {}\ninputs: {}\noutputs:\n    results: []\nstages:\n'), emptied);
});

test('an outputs block is not given a field it does not state', () => {
  for (const [line, fields] of [['results', { results: ['DROPPED'] }], ['description', { handsBack: 'a note' }]]) {
    const source = shipped.plan.replace(new RegExp('^  ' + line + ': .*\\n', 'm'), '');
    assert.notEqual(source, shipped.plan);
    const key = Object.keys(fields)[0] === 'results' ? 'output-results' : 'output-hands-back';
    const value = Object.values(fields)[0];
    const flatLine = key + ': ' + (Array.isArray(value) ? '["DROPPED"]' : '"a note"');
    assert.equal(edit('plan', source, 'io', fields), source.replace(new RegExp('^' + key + ': .*$', 'm'), flatLine));
  }
});

test('a block that already disagrees ends up agreeing with what was asked', () => {
  const stale = shipped.plan
    .replace('  title:\n    description: "The goal, in one line."\n', '  stale: {}\n')
    .replace('  results: ["PASSED"]', '  results: ["OLD"]')
    .replace(/^ {2}description: "the tasks filed.*$/m, '  description: "old"')
    .replace('  workflow_dispatch: {}\n', '');
  assert.equal(disagreements('plan', stale).length, 4);
  const now = read({ path: pathFor('plan'), text: stale });
  const fields = Object.fromEntries(Object.entries(flat).map(([field, key]) => [field, now[key]]));
  assert.deepEqual(disagreements('plan', edit('plan', stale, 'io', fields)), []);
});

test('a page without the block gets only its flat line', () => {
  const bare = shipped.plan.replace(/^(?:on|inputs|outputs):\n(?:  .*\n)+/gm, '');
  assert.doesNotMatch(bare, /^(?:on|inputs|outputs):/m);
  for (const [kind, field, value, key] of [
    ['io', 'carries', ['title', 'owner'], 'input-carries'],
    ['io', 'from', ['person'], 'input-from'],
    ['openers', 'from', [], 'input-from'],
    ['io', 'results', ['DROPPED'], 'output-results'],
    ['io', 'handsBack', 'a note', 'output-hands-back'],
  ]) {
    const line = key + ': ' + (Array.isArray(value) ? '[' + value.map((v) => JSON.stringify(v)).join(', ') + ']' : JSON.stringify(value));
    for (const eol of ['\n', '\r\n'])
      assert.equal(edit('plan', bare.replaceAll('\n', eol), kind, { [field]: value }),
        bare.replace(new RegExp('^' + key + ': .*$', 'm'), line).replaceAll('\n', eol));
  }
});

test('an opener with settings or a comment the writer cannot place is not removed', () => {
  const schedule = (entry) => shipped.plan.replace('  workflow_dispatch: {}\n', '  workflow_dispatch: {}\n  schedule:\n' + entry)
    .replace('"learn/proposed"]', '"learn/proposed", "outside: mail"]');
  const marked = schedule('    - name: mail\n');
  // Each page next to the same page without what stops the removal.
  const cases = [
    [schedule('    - name: mail\n      cron: "0 9 * * 1"\n'), marked],
    [schedule('    - name: mail\n      # weekly\n      zone: utc\n'), marked],
    [shipped.plan.replace('        step: proposed\n', '        step: proposed\n        via: card\n'), shipped.plan],
    [shipped.plan.replace('        step: proposed\n', '        # the gate\n        step: proposed\n'), shipped.plan],
    [shipped.plan.replace('  workflow_dispatch: {}', '  workflow_dispatch:\n    inputs: {}'), shipped.plan],
  ];
  for (const [source, cleaned] of cases) {
    const pages = { [pathFor('plan')]: source };
    const keep = read({ path: pathFor('plan'), text: source })['input-from'];
    const remove = (text, kind) => batch({ pages: { [pathFor('plan')]: text }, actions: [
      { kind: 'io', workflow: 'plan', carries: ['other'] },
      { kind, workflow: 'plan', from: ['any'] },
    ] }).pages[pathFor('plan')];
    for (const kind of ['io', 'openers']) {
      assert.throws(() => remove(source, kind));
      const removed = remove(cleaned, kind);
      assert.deepEqual(read({ path: pathFor('plan'), text: removed })['input-from'], ['any']);
      assert.deepEqual(disagreements('plan', removed), []);
    }
    // Kept entries keep their settings.
    const added = edit('plan', source, 'openers', { from: [...keep, 'any'] });
    assert.deepEqual(disagreements('plan', added), []);
    assert.equal(added.split('\n').length, source.split('\n').length + 1);
  }
});

const scheduled = (entry) => shipped.plan.replace('  workflow_dispatch: {}\n', '  workflow_dispatch: {}\n  schedule:\n' + entry);

test('a comment ending a removed opener refuses the removal', () => {
  const mail = scheduled('    - name: mail\n      # weekly\n').replace('"learn/proposed"]', '"learn/proposed", "outside: mail"]');
  for (const [source, from] of [
    [shipped.plan.replace('        step: proposed\n', '        step: proposed\n        # after the gate\n'), ['person']],
    [shipped.plan.replace('  workflow_dispatch: {}\n', '  workflow_dispatch: {}\n    # only the captain\n'), ['learn/proposed']],
    [mail, ['person', 'learn/proposed']],
  ])
    for (const kind of ['io', 'openers']) assert.throws(() => edit('plan', source, kind, { from }), { kind: 'comment' });
  // A comment level with the opener belongs to what follows it.
  const after = shipped.plan.replace('        step: proposed\n', '        step: proposed\n      # next\n');
  assert.match(edit('plan', after, 'openers', { from: ['person'] }), /      # next\n/);
});

test('a comment inside a removed input refuses the removal', () => {
  const carried = edit('plan', shipped.plan, 'io', { carries: ['title'] });
  for (const entry of ['  title:\n    # why\n    description: "a"\n', '  title:\n    description: "a"\n    # why\n', '  title: {}\n    # why\n']) {
    const source = carried.replace(/^inputs:\n(?: .*\n)+/m, 'inputs:\n' + entry);
    assert.throws(() => edit('plan', source, 'io', { carries: ['other'] }), { kind: 'comment' });
    assert.match(edit('plan', source, 'io', { carries: ['title', 'other'] }), /# why/);
  }
});

test('a flow or step name a reader would not take as text is quoted', () => {
  for (const who of ['2fa/scope', 'dev/2nd', 'on/scope', 'true/scope']) {
    const [flow, step] = who.split('/');
    for (const kind of ['io', 'openers']) {
      const text = edit('plan', shipped.plan, kind, { from: ['person', who] });
      assert.deepEqual(read({ path: pathFor('plan'), text }).on.workflow_call.from.map((e) => [e.flow, e.step]), [[flow, step]]);
      assert.deepEqual(disagreements('plan', text), []);
    }
  }
  assert.match(edit('plan', shipped.plan, 'openers', { from: ['dev/scope'] }), /      - flow: dev\n        step: scope\n/);
});

test('a link from a flow whose name needs quotes writes it quoted', () => {
  const target = 'docs/target/README.md';
  const base = batch({
    pages: { 'docs/on/README.md': null, [target]: null },
    actions: [{ kind: 'add', workflow: 'on' }, { kind: 'stage', workflow: 'on', stage: 'inspect' }, { kind: 'add', workflow: 'target' }],
  }).pages;
  const pages = { ...base, [target]: base[target].replace('stages:', 'on:\n  workflow_dispatch: {}\nstages:') };
  const linked = batch({ pages, actions: [{ kind: 'link', workflow: 'on', stage: 'inspect', to: 'target' }] }).pages;
  assert.match(linked[target], /- flow: "on"\n        step: inspect\n/);
});

test('a schedule entry with only a cron is named by it and keeps its lines', () => {
  const source = scheduled('    - cron: "0 9 * * 1"\n').replace('  workflow_dispatch: {}\n', '')
    .replace('"learn/proposed"]', '"learn/proposed", "outside: 0 9 * * 1"]');
  const text = edit('plan', source, 'openers', { from: ['learn/proposed', 'outside: 0 9 * * 1', 'person'] });
  assert.match(text, /    - cron: "0 9 \* \* 1"\n/);
  assert.match(text, /  workflow_dispatch: \{\}\n/);
  assert.deepEqual(disagreements('plan', text), []);
});

test('a refused opener and a comment in the way have their own translated messages', () => {
  const text = (kind, action) => refusalText(kind, { kind: action }, (word) => word);
  const general = text('other', 'unlink');
  const own = [text('other', 'openers'), text('comment', 'openers')];
  assert.equal(text('comment', 'io'), own[1]);
  assert.equal(new Set([general, ...own]).size, 3);
  for (const word of own) assert.ok(ZH[word]);
});

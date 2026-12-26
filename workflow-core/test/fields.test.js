import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batch } from '../writer/actions.mjs';
import { read } from '../writer/document.mjs';
import { problems } from '../writer/problems.mjs';

const path = 'docs/sample/README.md';
const at = (kind, extra = {}) => ({ kind, workflow: 'sample', ...extra });
const on = (kind, extra = {}) => at(kind, { stage: 'build', ...extra });
// What `make` wrote before new pages started with the empty blocks.
const older = `---
commissioned-by: de flow add
title: "Demo"
entity-type: task
id-style: slug
stages:
  states:
    - name: build
      title: "Build"
      initial: true
    - name: done
      terminal: true
---

# Demo

## Stages

### \`build\`

Work.

### \`done\`

End.
`;
const apply = (text, ...actions) => batch({ pages: { [path]: text }, actions }).pages[path] ?? text;
const refuses = (text, action, kind = 'other') =>
  assert.throws(() => apply(text, action), (error) => error.kind === kind, JSON.stringify(action));
// Run the case on LF and on CRLF; the CRLF page must stay CRLF throughout.
const bothEndings = (run) => {
  for (const eol of ['\n', '\r\n'])
    run((text) => text.replaceAll('\n', eol), (text) => {
      if (eol === '\r\n') assert.doesNotMatch(text, /(?<!\r)\n/);
      return text.replaceAll('\r\n', '\n');
    });
};
const view = (text) => read({ path, text });
const build = (text) => view(text).stages[0];
const front = (text) => text.split('\n---\n')[0].split('\n');
const topKeys = (text) => front(text).slice(1).filter((row) => /^[a-z]/.test(row)).map((row) => row.split(':')[0]);
const odd = ['true', '2fa', 'null', '.github/x.md', '.inf', 'a: b', 'say "hi"', "it's", '$HOME', '# not a comment', 'back\\slash', 'a\tb'];

test('page adds each absent field where the shipped pages keep it', () => {
  bothEndings((eol, lf) => {
    const text = lf(apply(eol(older), at('page', {
      description: 'Ship one thing.',
      load: [{ file: '${{ plugin }}/PROTOCOL.md' }, { skill: 'team:build' }],
      state: '.spacedock-state',
      trunk: 'main',
      entityType: 'change',
      entityLabel: 'change',
      entityLabelPlural: 'changes',
      concurrency: 2,
      worktree: false,
    })));
    assert.deepEqual(topKeys(text), ['commissioned-by', 'title', 'entity-type', 'id-style', 'entity-label',
      'entity-label-plural', 'trunk', 'state', 'description', 'load', 'stages']);
    for (const row of ['entity-type: change', 'entity-label-plural: changes', 'trunk: main', 'state: .spacedock-state'])
      assert.ok(front(text).includes(row), row);
    assert.equal(view(text).description, 'Ship one thing.');
    assert.deepEqual(JSON.parse(JSON.stringify(view(text).load)),
      [{ file: '${{ plugin }}/PROTOCOL.md' }, { skill: 'team:build' }]);
    assert.deepEqual({ ...view(text).defaults }, { concurrency: 2, worktree: false });
  });
});

test('page changes only the named fields and keeps the comments beside them', () => {
  const start = apply(older, at('page', { description: 'Old.', trunk: 'main', concurrency: 1, worktree: true, load: [{ skill: 'a' }] }))
    .replace('trunk:', '# where it merges\ntrunk:')
    .replace('load:', '# read first\nload:')
    .replace('    concurrency:', '    # how many\n    concurrency:');
  bothEndings((eol, lf) => {
    const text = lf(apply(eol(start), at('page', { trunk: 'develop', concurrency: 3 })));
    assert.equal(text, start.replace('trunk: main', 'trunk: develop').replace('concurrency: 1', 'concurrency: 3'));
    assert.equal(lf(apply(eol(start), at('page', { description: 'Old.', worktree: true }))), start);
    const listed = lf(apply(eol(start), at('page', { load: [{ skill: 'b' }, { skill: 'c' }] })));
    assert.equal(listed, start.replace('  - skill: a\n', '  - skill: b\n  - skill: c\n'));
  });
});

test('page quotes what a reader would take for something else', () => {
  for (const value of odd) {
    const text = apply(older, at('page', { description: value, trunk: value, load: [{ file: value }] }));
    assert.equal(view(text).description, value);
    assert.equal(view(text).load[0].file, value);
    // A leading-dot path is text to YAML as it stands; everything else odd is quoted.
    const trunk = front(text).find((row) => row.startsWith('trunk:')).slice(7);
    assert.equal(value === '.github/x.md' ? trunk : JSON.parse(trunk), value);
  }
  for (const value of ['.inf', '.nan', '.5'])
    assert.ok(front(apply(older, at('page', { state: value }))).includes('state: "' + value + '"'), value);
});

test('page refuses what would lose a comment or unknown settings, and bad values', () => {
  const listed = apply(older, at('page', { load: [{ skill: 'a' }], trunk: 'main' }));
  bothEndings((eol) => {
    refuses(eol(listed.replace('  - skill: a', '  # why\n  - skill: a')), at('page', { load: [{ skill: 'b' }] }), 'comment');
    refuses(eol(listed.replace('  - skill: a', '  - skill: a\n    when: always')), at('page', { load: [{ skill: 'b' }] }));
    refuses(eol(listed.replace('trunk: main', 'trunk: main # why')), at('page', { trunk: 'other' }), 'comment');
  });
  refuses(older, at('page'));
  refuses(older, at('page', { concurrency: 0 }));
  refuses(older, at('page', { load: [{ url: 'x' }] }));
  refuses(older, at('page', { trunk: '' }));
  refuses(older, at('page', { description: 'two\nlines' }), 'line-break');
  refuses(older, at('page', { trunk: 'a\u0001b' }));
});

test('fresh and worktree are written, removed, and left alone when already so', () => {
  bothEndings((eol, lf) => {
    const set = apply(eol(older), on('fresh', { on: true }), on('worktree', { on: true }));
    assert.equal(build(lf(set)).fresh, true);
    assert.equal(build(lf(set)).worktree, true);
    assert.equal(lf(apply(set, on('fresh', { on: false }), on('worktree', { on: false }))), older);
    assert.equal(lf(apply(eol(older), on('fresh', { on: false }), on('worktree', { on: false }))), older);
    const noted = eol(older.replace('      initial: true', '      initial: true\n      # alone'));
    assert.equal(lf(apply(noted, on('fresh', { on: true }), on('fresh', { on: false }))), lf(noted));
  });
  const defaulted = apply(older, at('page', { worktree: true }));
  assert.equal(build(apply(defaulted, on('worktree', { on: false }))).worktree, false);
  refuses(older, on('fresh', {}));
  refuses(older, on('worktree', { on: 'yes' }));
});

test('results are written, replaced and removed', () => {
  bothEndings((eol, lf) => {
    const set = apply(eol(older), on('results', { results: ['PASSED', 'ON'] }));
    assert.deepEqual(build(lf(set)).results, ['PASSED', 'ON']);
    assert.deepEqual(build(lf(apply(set, on('results', { results: ['NO'] })))).results, ['NO']);
    assert.equal(lf(apply(set, on('results'))), older);
    assert.equal(lf(apply(eol(older), on('results'))), older);
  });
  refuses(older, on('results', { results: ['A B'] }));
});

test('joins are written as the stage steps, replaced and removed', () => {
  const joins = [{ extension: 'product-map', point: 'before-archive' }, { extension: 'on', point: 'before-report' }];
  bothEndings((eol, lf) => {
    const set = apply(eol(older), on('joins', { joins }));
    assert.deepEqual(JSON.parse(JSON.stringify(build(lf(set)).steps)), [
      { uses: 'product-map', if: 'extensions.product-map', at: 'before-archive' },
      { uses: 'on', if: 'extensions.on', at: 'before-report' },
    ]);
    assert.deepEqual(build(lf(apply(set, on('joins', { joins: [joins[0]] })))).steps.map((s) => s.uses), ['product-map']);
    assert.equal(lf(apply(set, on('joins', { joins: [] }))), older);
    assert.equal(lf(apply(set, on('joins', { joins }))), lf(set));
  });
  const set = apply(older, on('joins', { joins: [joins[0]] }));
  for (const [from, to, kind] of [
    ['        - uses:', '        # why\n        - uses:', 'comment'],
    ['          at: before-archive', '          at: before-archive\n          with: x', 'other'],
    ['if: "extensions.product-map"', 'if: "a ui task"', 'other'],
  ]) {
    assert.ok(set.includes(from), from);
    refuses(set.replace(from, to), on('joins', { joins: [] }), kind);
    refuses(set.replace(from, to), on('joins', { joins: [joins[1]] }), kind);
  }
  refuses(older, on('joins', { joins: [{ extension: 'A B', point: 'x' }] }));
  refuses(older, on('joins', { joins: [joins[0], joins[0]] }));
});

test('make ends at the named stage and starts the blocks that io and openers fill', () => {
  const made = batch({ pages: { [path]: null }, actions: [at('make', { stage: 'build', title: 'Demo', firstTitle: 'Build' })] }).pages[path];
  assert.deepEqual(view(made).stages.map((s) => s.name), ['build', 'done']);
  for (const key of ['on', 'inputs', 'outputs']) assert.deepEqual({ ...view(made)[key] }, {}, key);
  assert.deepEqual(problems({ [path]: made }, 'sample'), []);
  for (const last of ['closed', 'sent-2']) {
    const named = batch({ pages: { [path]: null }, actions: [at('make', { stage: 'build', title: 'Demo', firstTitle: 'Build', lastStage: last })] }).pages[path];
    assert.equal(view(named).stages[1].name, last);
    assert.equal(view(named).stages[1].terminal, true);
    assert.ok(named.includes('### `' + last + '`'), last);
  }
  for (const lastStage of ['build', 'A', '', 'true', '2fa'])
    assert.throws(() => batch({ pages: { [path]: null }, actions: [at('make', { stage: 'build', title: 'D', firstTitle: 'B', lastStage })] }));
});

test('io fills the empty blocks of a new page, with the results and what they hand back', () => {
  const made = batch({ pages: { [path]: null }, actions: [at('make', { stage: 'build', title: 'Demo', firstTitle: 'Build' })] }).pages[path];
  bothEndings((eol, lf) => {
    const full = lf(apply(eol(made), at('io', { carries: ['task'], from: ['person'], results: ['DONE'], handsBack: 'Report', inputs: { task: 'The task: one line.' } })));
    assert.deepEqual([...view(full).outputs.results], ['DONE']);
    assert.equal(view(full).outputs.description, 'Report');
    assert.equal(view(full).inputs.task.description, 'The task: one line.');
    assert.ok(view(full).on.workflow_dispatch);
    assert.deepEqual(problems({ [path]: full }, 'sample'), []);
    for (const [first, second] of [[{ results: ['DONE'] }, { handsBack: 'Report' }], [{ handsBack: 'Report' }, { results: ['DONE'] }]]) {
      const after = lf(apply(eol(made), at('io', first), at('io', second)));
      assert.deepEqual([...view(after).outputs.results], ['DONE']);
      assert.equal(view(after).outputs.description, 'Report');
      assert.deepEqual(problems({ [path]: after }, 'sample'), []);
    }
  });
});

test('io --input writes the description of an input the card carries', () => {
  const page = older.replace('stages:\n', 'input-carries: ["task", "pr"]\ninputs:\n  task: {}\n  pr:\n    # the number\n    description: "Old."\n    required: true\nstages:\n');
  bothEndings((eol, lf) => {
    const text = lf(apply(eol(page), at('io', { inputs: { task: 'New: one.' } })));
    assert.equal(text, page.replace('  task: {}\n', '  task:\n    description: "New: one."\n'));
    assert.equal(lf(apply(eol(page), at('io', { inputs: { pr: 'Newer.' } }))), page.replace('"Old."', '"Newer."'));
    assert.equal(lf(apply(eol(page), at('io', { inputs: { pr: 'Old.' } }))), page);
  });
  for (const value of odd) assert.equal(view(apply(page, at('io', { inputs: { task: value } }))).inputs.task.description, value);
  refuses(page, at('io', { inputs: { other: 'x' } }));
  refuses(page, at('io', { carries: ['pr'], inputs: { task: 'x' } }));
  refuses(older, at('io', { inputs: { task: 'x' } }));
  assert.throws(() => apply(page.replace('"Old."', '"Old." # why'), at('io', { inputs: { pr: 'x' } })));
});

test('a page without the empty blocks gains none from io', () => {
  const text = apply(older, at('io', { carries: ['task'], from: ['person'], results: ['DONE'], handsBack: 'Report' }));
  for (const key of ['on', 'inputs', 'outputs']) assert.equal(view(text)[key], undefined, key);
});

const blankPage = (top) => older.replace('stages:\n', top + 'stages:\n');

test('filling an empty outputs block takes the half not given from the flat line', () => {
  bothEndings((eol, lf) => {
    for (const [line, given, expected] of [
      ['output-hands-back: "a report"\n', { results: ['DONE'] }, [['DONE'], 'a report']],
      ['output-results: ["DONE"]\n', { handsBack: 'a report' }, [['DONE'], 'a report']],
    ]) {
      const text = lf(apply(eol(blankPage(line + 'outputs: {}\n')), at('io', given)));
      assert.deepEqual([[...view(text).outputs.results], view(text).outputs.description], expected);
      assert.deepEqual(problems({ [path]: text }, 'sample'), []);
    }
  });
});

test('an added page key never lands inside the block above it', () => {
  for (const above of [
    'extensions:\n  - progress\n  # - anchor\n',
    'notes: |\n  one\n  # two\n',
    'extensions:\n  - progress\n\n  # - anchor\n',
  ]) {
    bothEndings((eol, lf) => {
      const page = blankPage(above + 'description: "d"\n');
      for (const action of [at('page', { state: 'x' }), at('page', { trunk: 'x' })])
        assert.ok(lf(apply(eol(page), action)).includes(above), above);
      assert.ok(lf(apply(eol(blankPage(above + 'on: {}\n')), at('page', { description: 'hi' }))).includes(above), above);
    });
  }
});

test('a key added in a stage, the defaults or an input follows the comments indented under the entry above', () => {
  const stage = older.replace('      initial: true\n', '      initial: true\n      skills:\n        - "a:b"\n        # keep\n');
  const defaults = older.replace('  states:\n', '  defaults:\n    concurrency: 2\n      # keep\n  states:\n');
  const inputs = blankPage('inputs:\n  task:\n    required: true\n      # keep\n');
  bothEndings((eol, lf) => {
    assert.ok(lf(apply(eol(stage), on('fresh', { on: true }))).includes('        - "a:b"\n        # keep\n      fresh: true\n'));
    assert.ok(lf(apply(eol(defaults), at('page', { worktree: true }))).includes('    concurrency: 2\n      # keep\n    worktree: true\n'));
    assert.ok(lf(apply(eol(inputs), at('io', { inputs: { task: 'T' } }))).includes('    required: true\n      # keep\n    description: "T"\n'));
  });
});

test('page quotes a text the page holds as a number, a boolean or null', () => {
  bothEndings((eol, lf) => {
    for (const value of ['5', 'true', 'null', '2026', '1.0'])
      for (const [field, key] of [['description', 'description'], ['trunk', 'trunk'], ['entityType', 'entity-type'], ['state', 'state']]) {
        // A bare null description is already a line neither reader accepts.
        if (value === 'null' && field === 'description') continue;
        const page = older.replace('entity-type: task\n', '').replace('stages:\n', key + ': ' + value + '\nstages:\n');
        const text = lf(apply(eol(page), at('page', { [field]: value })));
        assert.ok(front(text).includes(key + ': "' + value + '"'), key + ' ' + value);
      }
    const quoted = blankPage('trunk: "main"\n');
    const text = lf(apply(eol(quoted), at('page', { trunk: '"main"' })));
    assert.equal(JSON.parse(front(text).find((row) => row.startsWith('trunk:')).slice(7)), '"main"');
    for (const [line, value] of [['trunk: "main"', 'main'], ["trunk: 'main'", 'main'], ['trunk: main', 'main'],
      ['state: .spacedock-state', '.spacedock-state'], ['description: Ship it.', 'Ship it.']]) {
      const page = blankPage(line + '\n');
      const field = line.split(':')[0];
      assert.equal(lf(apply(eol(page), at('page', { [field]: value }))), page, line);
    }
  });
});

test('a comment after a value that holds an apostrophe is refused', () => {
  bothEndings((eol) => {
    refuses(eol(blankPage("trunk: kent's # don't rename\n")), at('page', { trunk: 'main' }), 'comment');
    refuses(eol(blankPage("trunk: 'a' # it's\n")), at('page', { trunk: 'main' }), 'comment');
  });
});

test('a list or flag with a comment indented after its last line is not replaced', () => {
  const steps = '      steps:\n        - uses: roborev\n          if: "extensions.roborev"\n          at: before-report\n';
  const under = (lines, comment = '          # note\n') => older.replace('      initial: true\n', '      initial: true\n' + lines + comment);
  bothEndings((eol) => {
    for (const comment of ['          # note\n', '\n        # note\n'])
      for (const joins of [[], [{ extension: 'map', point: 'x' }]])
        refuses(eol(under(steps, comment)), on('joins', { joins }), 'comment');
    for (const results of [undefined, ['B']])
      refuses(eol(under('      results: ["A"]\n', '        # note\n')), on('results', { results }), 'comment');
    refuses(eol(under('      fresh: true\n', '        # note\n')), on('fresh', { on: false }), 'comment');
    refuses(eol(under('      worktree: true\n', '        # note\n')), on('worktree', { on: false }), 'comment');
  });
  // The next stage's own comment is not this stage's.
  const next = under(steps, '    # the end\n');
  bothEndings((eol, lf) => assert.ok(lf(apply(eol(next), on('joins', { joins: [] }))).includes('    # the end\n    - name: done\n')));
});

test('a page key with further lines under it is not replaced', () => {
  bothEndings((eol) => {
    for (const [field, key] of [['trunk', 'trunk'], ['state', 'state'], ['entityLabel', 'entity-label']])
      refuses(eol(blankPage(key + ': >\n  main\n')), at('page', { [field]: 'x' }));
  });
});

test('concurrency has one upper limit', () => {
  assert.equal(view(apply(older, at('page', { concurrency: 999999999 }))).defaults.concurrency, 999999999);
  refuses(older, at('page', { concurrency: 1000000000 }));
});

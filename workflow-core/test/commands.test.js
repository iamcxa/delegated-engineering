import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { batch, problems } from '../dist/writer.mjs';
import schema from '../writer/actions.json' with { type: 'json' };
import { workflowOf } from '../editor/pages.mjs';
import { joinStandard, splitStandard } from '../editor/standard.mjs';

const de = fileURLToPath(new URL('../../bin/de', import.meta.url));
const flow = (cwd, args, input) => execFileSync(de, ['flow', ...args], { cwd, input, encoding: 'utf8' });
function project(t) {
  const dir = mkdtempSync(join(tmpdir(), 'flow-commands-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('every documented writer command produces the browser edit, then apply reproduces both pages', t => {
  const root = project(t), copy = project(t);
  const pages = { 'docs/sample/README.md': null, 'docs/receiver/README.md': null };
  const base = { ...pages }, actions = [];
  const help = flow(root, ['apply', '--help']);
  const commands = new Map([...help.matchAll(/^  ([a-z-]+) \(([a-z-]+(?: add)?).*?\)  (.+)$/gm)]
    .map(([, kind, command]) => [kind, command.split(' ')]));
  const edit = (kind, fields, ...args) => {
    const { workflow = 'sample', stage } = fields;
    const action = { kind, workflow, ...fields };
    flow(root, [...commands.get(kind), workflow, ...(stage ? [stage] : []), ...args]);
    actions.push(action);
    Object.assign(pages, batch({ pages, actions: [action] }).pages);
    for (const [path, text] of Object.entries(pages))
      if (text !== null) assert.deepEqual(readFileSync(join(root, path)), Buffer.from(text), kind);
  };

  edit('add', { workflow: 'receiver' });
  edit('io', { workflow: 'receiver', results: ['OK'] }, '--results', 'OK');
  edit('make', { stage: 'plan', title: 'Draft', firstTitle: 'Plan' }, '--title', 'Draft', '--first-title', 'Plan');
  edit('workflow-title', { text: 'Release' }, '--text', 'Release');
  edit('purpose', { text: 'Publish a reviewed change.' }, '--text', 'Publish a reviewed change.');
  edit('openers', { from: [] }, '--none');
  edit('openers', { from: ['person'] }, '--from', 'person');
  edit('io', { carries: ['task'], results: ['DONE'], handsBack: 'Report' },
    '--carries', 'task', '--results', 'DONE', '--hands-back', 'Report');
  edit('io', { inputs: { task: 'The task: one line.' } }, '--input', 'task=The task: one line.');
  edit('page', { description: 'Ship: one thing.', entityType: 'change', entityLabel: 'change', entityLabelPlural: 'changes',
    trunk: 'main', load: [{ file: '${{ plugin }}/PROTOCOL.md' }, { skill: 'team:build' }],
    concurrency: 2, worktree: false },
    '--description', 'Ship: one thing.', '--entity-type', 'change', '--entity-label', 'change', '--entity-label-plural', 'changes',
    '--trunk', 'main', '--load', 'file:${{ plugin }}/PROTOCOL.md', '--load', 'skill:team:build',
    '--default-concurrency', '2', '--no-default-worktree');
  edit('stage', { stage: 'build', after: 'plan' }, '--after', 'plan');
  const stage = 'inspect';
  edit('stage', { stage });
  edit('title', { stage, text: 'Inspect' }, '--text', 'Inspect');
  edit('describe', { stage, text: 'Check the change.' }, '--description', 'Check the change.');
  const text = joinStandard(splitStandard(''), { Inputs: 'Draft', Outputs: 'Report', Good: 'Reproducible', Bad: 'Missing proof' });
  edit('how', { stage, text }, '--text', text);
  edit('skills', { stage, skills: [{ name: 'sample-check', if: '  when ready  ' }] }, '--skill', 'sample-check=  when ready  ');
  edit('gate', { stage, on: true }, '--gate');
  edit('fresh', { stage, on: true }, '--fresh');
  edit('worktree', { stage, on: true }, '--worktree');
  edit('results', { stage, results: ['PASSED', 'RETRY'] }, '--results', 'PASSED,RETRY');
  edit('results', { stage }, '--no-results');
  edit('joins', { stage, joins: [{ extension: 'roborev', point: 'before-report' }] }, '--join', 'roborev@before-report');
  edit('joins', { stage, joins: [] }, '--no-joins');
  edit('if', { stage, text: 'when ready' }, '--if', 'when ready');
  edit('back-to', { stage, to: 'plan' }, '--back-to', 'plan');
  edit('no-loop', { stage }, '--none');
  edit('back-to', { stage, to: 'plan' }, '--back-to', 'plan');
  edit('tell', { stage, text: 'Try again.' }, '--tell', 'Try again.');
  edit('return-to', { stage, to: 'build' }, '--to', 'build');
  edit('rounds', { stage, rounds: '2' }, '--rounds', '2');
  edit('on-limit', { stage, value: 'ask' }, '--on-limit', 'ask');
  edit('result', { stage, label: 'RETRY', to: 'plan' }, '--label', 'RETRY', '--to', 'plan');
  edit('result', { stage, label: 'RETRY', to: 'build' }, '--label', 'RETRY', '--to', 'build');
  edit('result', { stage, label: 'RETRY', to: null }, '--label', 'RETRY', '--none');
  edit('result', { stage: 'plan', label: 'GO', to: 'build' }, '--label', 'GO', '--to', 'build');
  edit('branch', { stage: 'plan', to: 'build', text: 'READY' }, '--to', 'build', '--if', 'READY');
  edit('insert', { stage: 'extra', after: 'plan', reach: [{ from: 'plan', label: 'READY' }] },
    '--after', 'plan', '--reach', 'plan=READY');
  edit('delete', { stage: 'extra', routes: { 'order:plan': 'build', 'result:plan:READY': 'build' }, hand: null },
    '--route', 'order:plan=build', '--route', 'result:plan:READY=build', '--hand', 'none');
  edit('link', { stage, to: 'receiver', wait: true, on: ['OK=plan'], with: { task: 'Review' } },
    '--to', 'receiver', '--wait', '--on', 'OK=plan', '--with', 'task=Review');
  edit('result', { stage, label: 'OK', to: 'done' }, '--label', 'OK', '--end');
  edit('unlink', { stage });
  edit('link', { stage, to: 'receiver', wait: true }, '--to', 'receiver', '--wait');
  edit('call', { stage, to: 'receiver', wait: true, on: ['OK=next'] }, '--to', 'receiver', '--wait', '--on', 'OK=next');

  assert.deepEqual(new Set(actions.map(a => a.kind)), new Set(Object.keys(schema)));
  flow(copy, ['apply'], JSON.stringify({ base, actions }));
  const bundled = batch({ pages: base, actions }).pages;
  assert.deepEqual(bundled, pages);
  const sample = workflowOf(bundled, 'sample');
  assert.equal(sample.title, 'Release');
  assert.equal(sample.purpose, 'Publish a reviewed change.');
  const step = sample.steps.find(s => s.id === stage);
  assert.equal(step.gate, true);
  assert.equal(step.rounds, '2');
  assert.equal(step['feedback-to'], 'build');
  assert.equal(step.calls, 'receiver');
  assert.deepEqual(splitStandard(step.how).rows.slice(0, 4).map(r => r.value),
    ['Draft', 'Report', 'Reproducible', 'Missing proof']);
  for (const [path, text] of Object.entries(bundled)) {
    const name = path.split('/')[1];
    flow(root, ['check', name]);
    execFileSync('spacedock', ['status', '--validate', '--workflow-dir', 'docs/' + name], { cwd: root });
    assert.deepEqual(readFileSync(join(root, path)), Buffer.from(text));
    assert.deepEqual(readFileSync(join(copy, path)), Buffer.from(text));
  }
});

for (const [name, initial, fields, args] of [
  ['skill condition whitespace', '', {kind:'skills', skills:[{name:'sample-check',if:'  first  pass \t'}]}, ['set','--skill','sample-check=  first  pass \t']],
  ['typed inputs', '      with:\n        count: 5\n        ratio: 1.5\n        enabled: true\n',
    {kind:'link', to:'receiver', wait:true, with:{count:5,ratio:1.5,enabled:true,note:'new'}},
    ['link','--to','receiver','--wait','--with','count=5','--with','ratio=1.5','--with','enabled=true','--with','note=new']],
  ['empty answers', '      on-result: []\n', {kind:'link',to:'receiver',wait:true,on:[],with:{note:'new'}},
    ['link','--to','receiver','--wait','--with','note=new']],
]) test('browser, apply and command agree on '+name,t=>{
  const root=project(t),copy=project(t),path='docs/sample/README.md',receiver='docs/receiver/README.md';
  const pages=batch({pages:{[path]:null,[receiver]:null},actions:[{kind:'add',workflow:'sample'},{kind:'add',workflow:'receiver'}]}).pages;
  if(initial)pages[path]=pages[path].replace('      initial: true\n','      initial: true\n      calls: receiver\n      wait: true\n'+initial);
  const base={};
  for(const [key,text] of Object.entries(pages)){
    for(const dir of [root,copy]){
      mkdirSync(dirname(join(dir,key)),{recursive:true});
      writeFileSync(join(dir,key),text);
    }
    base[key]=createHash('sha256').update(text).digest('hex');
  }
  const actions=[{workflow:'sample',stage:'start',...fields}];
  const expected={...pages,...batch({pages,actions}).pages};
  flow(root,[args[0],'sample','start',...args.slice(1)]);
  flow(copy,['apply'],JSON.stringify({base,actions}));
  for(const [key,text] of Object.entries(expected)){
    for(const dir of [root,copy])assert.deepEqual(readFileSync(join(dir,key)),Buffer.from(text));
  }
  if(initial)assert.ok(expected[path].includes(initial.trimEnd()));
  else assert.ok(expected[path].includes('if: "first  pass"'));
});

// Apart from the page above: `check` asks for the state folder's checkout wherever a page names one.
test('browser, apply and command agree on --last-stage and --state', t => {
  const root = project(t), copy = project(t), path = 'docs/sample/README.md';
  const actions = [
    { kind: 'make', workflow: 'sample', stage: 'plan', title: 'Draft', firstTitle: 'Plan', lastStage: 'published' },
    { kind: 'page', workflow: 'sample', state: '.spacedock-state' },
  ];
  flow(root, ['make', 'sample', 'plan', '--title', 'Draft', '--first-title', 'Plan', '--last-stage', 'published']);
  flow(root, ['page', 'sample', '--state', '.spacedock-state']);
  flow(copy, ['apply'], JSON.stringify({ base: { [path]: null }, actions }));
  const expected = Buffer.from(batch({ pages: { [path]: null }, actions }).pages[path]);
  for (const dir of [root, copy]) assert.deepEqual(readFileSync(join(dir, path)), expected);
});

test('the bundled writer recognises a hand-off id between Chinese characters', () => {
  const path = 'docs/sample/README.md';
  const pages = batch({ pages: { [path]: null, 'docs/ship/README.md': null }, actions: [
    { kind: 'add', workflow: 'sample' }, { kind: 'add', workflow: 'ship' },
    { kind: 'link', workflow: 'sample', stage: 'start', to: 'ship' },
  ] }).pages;
  const check = note => problems({ ...pages, [path]: pages[path].replace(/Open a card in ship.*/, note) }, 'sample');
  assert.deepEqual(check('交給ship處理。'), []);
  assert.deepEqual(check('交給Xship、ship2、ship_next 或 pre-ship 處理。'), [{ path, code: 'hand-text', stage: 'start' }]);
});

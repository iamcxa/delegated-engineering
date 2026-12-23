import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {workflowOf,pathOf} from '../editor/pages.mjs';
import {allWorkflows,workflowColumns} from '../editor/workflows.mjs';

const page = (...calls) => ({title:'Sample',allSteps:calls.map((calls,i) => ({id:'s'+i,title:'Step '+i,calls}))});
const render = models => allWorkflows(models,{
  T:(key,...args) => key.replace(/\{(\d+)\}/g,(_,i) => args[i]),esc:String,dirty:new Set()
});

test('the six project pages follow the calls including the terminal hand-offs',() => {
  const models = {};
  for (const f of ['council','dev','docs','learn','plan','review']) {
    const path = pathOf(f);
    models[f] = workflowOf({[path]:readFileSync(new URL('../../'+path,import.meta.url),'utf8')},f);
  }
  assert.deepEqual(workflowColumns(models),[['plan','learn'],['dev','council'],['review','docs']]);
  const html = render(models);
  assert.equal(html.match(/class="fstep/g).length,22);
  assert.equal(html.match(/class="hand"/g).length,5);
  assert.match(html,/data-arg="dev\/scope" data-source="plan\/filed"/);
  assert.match(html,/data-arg="dev\/scope" data-source="learn\/closed"/);
  assert.doesNotMatch(html,/review\/closed/);
});

test('a rootless cycle retains the return jump',() => {
  const models = {c:page('a'),a:page('b'),b:page('c')};
  assert.deepEqual(workflowColumns(models),[['a'],['b'],['c']]);
  assert.match(render(models),/data-arg="a\/s0" data-source="c\/s0"/);
});

test('unconnected workflows stay together and follow linked ones',() => {
  const pair = {b:page(null),a:page(null)};
  assert.deepEqual(workflowColumns(pair),[['a','b']]);
  assert.deepEqual(workflowColumns({...pair,x:page('y'),y:page(null)}),[['x'],['y','a','b']]);
});

test('an unreadable target has a name but no line or jump',() => {
  const models = {a:page('unavailable')};
  assert.deepEqual(workflowColumns(models),[['a']]);
  assert.match(render(models),/unavailable \(not included here\)/);
  assert.doesNotMatch(render(models),/class="hand"/);
});

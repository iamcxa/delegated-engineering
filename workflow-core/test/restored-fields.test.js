import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {batch} from '../writer/actions.mjs';
import {workflowOf} from '../editor/pages.mjs';
import {compareSnapshots} from '../editor/compare.mjs';
import {sameField,entryDetails,pathsChanged,refusalText} from '../editor/draft-fields.mjs';
import {extensionState,resultTargets,workerText} from '../editor/step-fields.mjs';
const pages={};
for(const id of ['dev','plan','learn','docs','review']) {
  const path='docs/'+id+'/README.md';
  pages[path]=readFileSync(new URL('../../'+path,import.meta.url),'utf8');
}
const flow=workflowOf(pages,'dev'), step=id=>flow.allSteps.find(s=>s.id===id);
const T=(s,...args)=>s.replace(/\{(\d+)\}/g,(_,i)=>args[i]);
const act=(kind,stage,data={})=>({kind,stage,workflow:'dev',...data});

test('a step condition clears through the writer and restores the original bytes',()=>{
  const changed=batch({pages,actions:[act('if','build',{text:'on request'})]}).pages;
  assert.equal(workflowOf(changed,'dev').steps.find(s=>s.id==='build').if,'on request');
  assert.equal(batch({pages:changed,actions:[act('if','build')]}).pages[flow.path],pages[flow.path]);
});
test('changing a return target updates only the target in a custom instruction',()=>{
  const source=pages[flow.path]+'\n';
  const told=batch({pages:{...pages,[flow.path]:source},actions:[act('tell','verify',{text:'Keep this explanation.'})]}).pages;
  const changed=batch({pages:told,actions:[act('return-to','verify',{to:'scope'})]}).pages;
  assert.ok(changed[flow.path].includes('`scope`: Keep this explanation.'));
  const removed=batch({pages:changed,actions:[act('no-loop','verify')]}).pages;
  assert.equal(workflowOf(removed,'dev').steps.find(s=>s.id==='verify')['feedback-to'],undefined);
});
test('terminal hand-offs in the real plan and learn pages retain their stage identities',()=>{
  for(const [id,name] of [['plan','filed'],['learn','closed']]){
    const flow=workflowOf(pages,id);
    assert.equal(flow.allSteps.at(-1).id,name);assert.equal(flow.allSteps.at(-1).calls,'dev');
  }
});
test('the real verify step has a fresh worker and a working copy',()=>{
  assert.equal(workerText(step('verify'),id=>id,T),'A new worker · in its own working copy');
});
test('extension rows distinguish unconfigured, enabled and disabled joins',()=>{
  const join={uses:'example',at:'before',if:'ready'};
  assert.equal(extensionState(join,['example'],T),'example · On · Before the step · Runs only if ready');
  assert.match(extensionState(join,[],T),/Off/);assert.match(extensionState(join,undefined,T),/Setting unknown/);
});
test('the unsaved drawer names the workflow, step, field and proposed value',()=>{
  const a=act('describe','build',{text:'Keep my words.'});
  assert.equal(entryDetails({actions:[a],label:'What it does'},{dev:flow},T),'Development workflow · build · What it does · Keep my words.');
  assert.equal(entryDetails({actions:[act('if','build',{text:'Ready'})],label:'build · 只在這個條件下執行'},{dev:flow},T),'Development workflow · build · 只在這個條件下執行 · Ready');
  assert.equal(sameField(pages,a),false);
  assert.equal(sameField(pages,{...a,text:''}),true);
});
test('writer refusals are rendered as field instructions',()=>{
  assert.equal(refusalText('other',act('rounds','verify'),T),'Enter a whole number greater than zero.');
});
test('a waited answer offers the next stage or an earlier stage',()=>{
  const review=step('review');
  const options=resultTargets(flow,review,review.results.find(r=>r.name==='REJECTED')).map(x=>x.id);
  assert.ok(options.includes('build') && options.includes('learn'));
  assert.ok(!options.includes('done') && !options.includes('review'));
});
test('page differences identify added, removed and updated files',()=>{
  assert.deepEqual(pathsChanged({a:'old',b:'same',d:'old'},{a:'new',b:'same',c:'new'}),['a','d','c']);
});
test('an unreadable page cannot appear as a deletion, new page or a change; sound pages still compare',()=>{
  const before={pages,version:'1'};
  const {['docs/plan/README.md']:lost,...sound}=pages;
  const after={pages:{...sound,...batch({pages:sound,actions:[act('describe','build',{text:'Changed.'})]}).pages},unreadable:[{path:'docs/plan/README.md',reason:'encoding'}],version:'2'};
  for(const [a,b] of [[before,after],[after,before]])assert.deepEqual(compareSnapshots(a,b).map(r=>r.stage),['build']);
});

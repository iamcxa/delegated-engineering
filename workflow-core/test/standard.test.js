import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {workflowOf,pathOf} from '../editor/pages.mjs';
import {joinStandard,splitStandard} from '../editor/standard.mjs';
import {batch} from '../writer/actions.mjs';

for(const workflow of ['plan','dev','docs','council','learn','review']){
  test(workflow+' preserves every other byte on a single section edit',()=>{
    const path=pathOf(workflow),file=readFileSync(new URL('../../'+path,import.meta.url),'utf8'),pages={[path]:file};
    for(const stage of workflowOf(pages,workflow).allSteps){
      const model=splitStandard(stage.how);
      const write=text=>batch({pages,actions:[{kind:'how',workflow,stage:stage.id,text}]}).pages[path]??file;
      assert.equal(joinStandard(model),stage.how);
      assert.equal(write(joinStandard(model)),file);
      for(const row of model.rows){
        const changed=joinStandard(model,{[row.key]:'Sample'});
        assert.equal(write(changed),file.replace(stage.how,()=>changed));
        if(row.raw)assert.equal(changed,stage.how.replace(row.raw,()=>row.raw.replace(row.value,row.label && !/\s$/.test(row.before)?' Sample':'Sample')));
        else assert.equal(splitStandard(changed).rows.find(r=>r.label===row.label).value,'Sample');
      }
    }
  });
}
test('nested bullets, fenced labels, duplicate labels, CRLF and separate paragraphs',()=>{
  const text='Intro\r\n- **Good:** a\r\n  - nested\r\n  ~~~\r\n- **Bad:** sample\r\n  ~~~\r\n- **Bad:** b\r\n- **Bad:** c\r\n\r\nOther\r\n';
  const model=splitStandard(text);
  assert.equal(joinStandard(model),text);
  assert.equal(joinStandard(model,{Bad:'two'}),text.replace('** b','** two'));
  assert.match(joinStandard(model,{Inputs:'x',Outputs:'y'}),/Inputs:.*\r\n- \*\*Outputs:.*\r\n- \*\*Good:/);
  assert.equal(model.rows.filter(r=>r.label==='Bad').length,2);
});
test('missing items are added in template order',()=>{
  const model=splitStandard('Intro\n\n- **Walk:** a');
  assert.equal(joinStandard(model,{Good:'x\nmore',Bad:'b',Inputs:'i'}),'Intro\n\n- **Inputs:** i\n- **Good:** x\n  more\n- **Bad:** b\n- **Walk:** a');
});

import {omitted} from '../editor/step-panel.mjs';
test('the coverage note accounts for custom return text, unknown keys and hidden extensions',()=>{
  const stage={name:'try',gate:true,'feedback-to':'build',tell:'Explain why',model:'sample',steps:[{uses:'sample'}]};
  assert.deepEqual(omitted(stage,true),['tell','model']);
  assert.deepEqual(omitted(stage,false),['tell','model','steps']);
  for(const workflow of ['plan','dev','docs','council','learn','review']){
    const path=pathOf(workflow);
    const model=workflowOf({[path]:readFileSync(new URL('../../'+path,import.meta.url),'utf8')},workflow);
    for(const step of model.stages)assert.deepEqual(omitted(step,true),[]);
  }
});

test('every standard part can begin with a fenced block on new and existing rows',()=>{
  const path=pathOf('sample');
  const pages=batch({pages:{[path]:null},actions:[{kind:'add',workflow:'sample'}]}).pages;
  for(const key of ['Inputs','Good','Bad','Outputs'])for(const source of ['','- **'+key+':** old\n- **Other:** keep']){
    const value='```sh\n# heading\ncommand\n```';
    const text=joinStandard(splitStandard(source),{[key]:value});
    const after=batch({pages,actions:[{kind:'how',workflow:'sample',stage:'start',text}]}).pages;
    const read=splitStandard(workflowOf(after,'sample').steps[0].how);
    assert.equal(read.rows.find(row=>row.key===key).value.replace(/\n  /g,'\n'),value);
    assert.equal(joinStandard(read),read.text);
    const edited=joinStandard(read,{[key]:value.replace('command','example')});
    assert.equal(edited,read.text.replace('command','example'));
    assert.doesNotMatch(edited,/\*\* +\r?\n/);
  }
});

import {carry} from '../editor/pages.mjs';
test('continuing merges individual parts and reports only collisions',()=>{
  const path=pathOf('sample'),workflow='sample';
  const pages=batch({pages:{[path]:null},actions:[{kind:'add',workflow}]}).pages;
  const how=text=>({kind:'how',workflow,stage:'start',text});
  const write=text=>batch({pages,actions:[how(text)]}).pages;
  const base=write('First.\n\n- **Good:** before\n- **Bad:** before');
  const latest=write('First.\n\n- **Inputs:** added\n- **Good:** other\n- **Bad:** before');
  const [merged]=carry(base,latest,[how('First.\n\n- **Good:** before\n- **Bad:** mine')]);
  assert.equal(merged.conflict,undefined);
  assert.equal(merged.action.text,'First.\n\n- **Inputs:** added\n- **Good:** other\n- **Bad:** mine');
  const [collision]=carry(base,latest,[how('First.\n\n- **Good:** mine\n- **Bad:** second')]);
  assert.deepEqual(collision.conflict.parts.map(({label,mine,theirs})=>[label,mine,theirs]),[['Good','mine','other']]);
  assert.ok(collision.action.text.includes('- **Bad:** second'));
});

test('Continue keeps either paragraph cleared and never assigns its edit to its neighbour',()=>{
  const workflow='sample',path=pathOf(workflow);
  const source='First.\n\n- **Good:** old\n\nLast.';
  const doc=splitStandard(source);
  const actions=edits=>[{kind:'how',workflow,stage:'start',text:joinStandard(doc,edits)}];
  const base=batch({pages:{[path]:null},actions:[{kind:'add',workflow},...actions({})]}).pages;
  const resume=(mine,theirs)=>{
    const current=batch({pages:base,actions:actions(theirs)}).pages;
    return carry(base,current,actions(mine))[0];
  };
  for(const key of ['body0','body2']){
    const clear={[key]:''},change={Good:'new'};
    for(const [mine,theirs] of [[clear,change],[change,clear]]){
      const result=resume(mine,theirs);
      assert.equal(result.conflict,undefined);
      assert.equal(result.action.text.trim(),joinStandard(doc,{...clear,...change}).trim());
    }
    const other=key==='body0'?'body2':'body0';
    for(const mine of [{[other]:'Kept.'},{[key]:'My replacement.'}]){
      const result=resume(mine,clear);
      assert.deepEqual(result.conflict.parts,[{whole:true,mine:joinStandard(doc,mine).trim(),theirs:joinStandard(doc,clear).trim()}]);
    }
  }
});

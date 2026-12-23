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
        if(row.raw)assert.equal(changed,stage.how.replace(row.raw,()=>row.raw.replace(row.value,'Sample')));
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

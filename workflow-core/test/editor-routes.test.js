import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,readdirSync,mkdirSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test,after} from 'node:test';
import {canvas} from '../editor/canvas.mjs';
import {workflowOf,pathOf} from '../editor/pages.mjs';
import {problems} from '../writer/problems.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const project=mkdtempSync(join(tmpdir(),'de-real-pages-'));
after(()=>rmSync(project,{recursive:true,force:true}));
const de=(...args)=>execFileSync(root+'bin/de',['flow',...args,project],{encoding:'utf8'});
const git=(...args)=>execFileSync('git',['-C',project,...args],{stdio:'pipe'});
git('init','-q');
git('-c','user.name=Test','-c','user.email=test@localhost','-c','commit.gpgSign=false','commit','-q','--allow-empty','-m','Scratch project');
const pages={};
for(const entry of readdirSync(root+'docs',{withFileTypes:true})){
  if(!entry.isDirectory())continue;
  const path=pathOf(entry.name);
  try {
    const text=readFileSync(root+path,'utf8');
    if(/^stages:/m.test(text.split('\n---\n')[0])){
      pages[path]=text;
      mkdirSync(join(project,'docs',entry.name),{recursive:true});
      git('worktree','add','-q','-b','spacedock-state/'+entry.name,join(project,'docs',entry.name,'.spacedock-state'));
      writeFileSync(join(project,path),text);
    }
  } catch(error){if(error.code!=='ENOENT')throw error;}
}
for(const path of Object.keys(pages)){
  const name=path.split('/')[1];
  test(name+' shows the same destinations as de flow route',()=>{
    const model=workflowOf(pages,name);
    const notes=join(project,'dispatch-notes.txt');
    for(const step of model.steps){
      de('route',name,step.id,'--notes',notes);
      const destinations=[...readFileSync(notes,'utf8').matchAll(/^- (.*?) -> (?:next stage|back to stage|stage) `([^`]+)`/gm)].map(([,label,target])=>[label,target]);
      assert.deepEqual(step.results.map(r=>[r.name,r.to==='end'?model.terminal:r.to]),destinations,step.id);
    }
    assert.equal(de('check',name).trim(),'ok');
    assert.deepEqual(problems(pages,name),[]);
    for(const mobile of [false,true]){
      const drawing=canvas({flow:()=>model,phone:()=>mobile,innerWidth:mobile?390:1280,locked:()=>false,stepName:s=>s,T:s=>s,esc:s=>s,S:{},host:{},issues:[],flag:()=>'',titleOf:s=>s});
      assert.ok(!drawing.includes('no result leads here yet'),name);
    }
  });
}

test('the open result selects just its own diagram path, retaining the saved labels',()=>{
  const model=workflowOf(pages,'dev');
  const draw=(part,mobile=false)=>canvas({flow:()=>model,phone:()=>mobile,innerWidth:1280,locked:()=>false,
    stepName:s=>s,T:s=>s,esc:s=>s,S:{panel:{t:'step',s:'verify',part}},host:{},issues:[],flag:()=>'',titleOf:s=>s});
  assert.match(draw('route:REJECTED'),/class="back lit"/);
  assert.match(draw('route:PASSED'),/class=" lit"/);
  assert.equal(draw('route:REJECTED').match(/ lit" marker-end/g).length,1);
  assert.doesNotMatch(draw(),/ lit"/);
  for(const mobile of [false,true]){
    assert.match(draw('',mobile),/Rejected/);
    assert.match(draw('',mobile),/Passed/);
    assert.doesNotMatch(draw('',mobile),/REJECTED|PASSED/);
  }
  assert.deepEqual(model.steps.find(s=>s.id==='verify').results.map(r=>r.name),['PASSED','REJECTED']);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {batch} from '../writer/actions.mjs';
import {batch as bundled} from '../dist/writer.mjs';
import {workflowOf} from '../editor/pages.mjs';

const path = 'docs/plan/README.md';
const original = readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const result = (label,to) => ({kind:'result',workflow:'plan',stage:'cut',label,to});
const routes = (actions,text=original) => {
  const {pages} = batch({pages:{[path]:text},actions});
  return workflowOf(pages,'plan').steps.find(s=>s.id==='cut').results.map(r=>[r.name,r.to]);
};

const de = fileURLToPath(new URL('../../bin/de',import.meta.url));
for (const [workflow,stage,next,to,back,listed] of [
  ['plan','cut','try','intent'],
  ['dev','verify','review','scope','build'],
  ['plan','try','filed','intent','cut'],
  ['docs','verify','done','claim','run'],
  ['dev','verify','review','review','build'],
  ['plan','cut','try','intent',null,true],
  ['plan','cut','try','try',null,true],
]) {
  test(`${workflow}/${stage} keeps PASSED on adding and removing X → ${to}${listed?' with listed PASSED':''}`,t=>{
    const root = mkdtempSync(join(tmpdir(),'first-result-'));
    t.after(()=>rmSync(root,{recursive:true,force:true}));
    const file = 'docs/'+workflow+'/README.md';
    mkdirSync(join(root,'docs',workflow),{recursive:true});
    let text = readFileSync(new URL('../../'+file,import.meta.url),'utf8');
    if (listed) text = text.replace('name: '+stage,'name: '+stage+'\n      results: ["PASSED"]');
    writeFileSync(join(root,file),text);
    const readRoutes = () => {
      const output = execFileSync(de,['flow','route',workflow,stage,root],{encoding:'utf8'});
      return [...output.matchAll(/^- (.+?) -> [^`]*`([^`]+)`/gm)].map(([,word,target])=>[word,target]).sort();
    };
    function apply(destination) {
      const actions = [{kind:'result',workflow,stage,label:'X',to:destination}];
      const pages = {[file]:text};
      const base = {[file]:createHash('sha256').update(text).digest('hex')};
      execFileSync(de,['flow','apply',root],{input:JSON.stringify({actions,base})});
      text = readFileSync(join(root,file),'utf8');
      assert.equal(text,batch({pages,actions}).pages[file]);
      assert.equal(text,bundled({pages,actions}).pages[file]);
    }
    const forward = [['PASSED',next]];
    if (back) forward.push(['REJECTED',back]);
    assert.deepEqual(readRoutes(),back || listed ? forward : []);
    apply(to);
    assert.deepEqual(readRoutes(),[...forward,['X',to]]);
    if (listed) assert.match(text,/results: \["PASSED","X"\]/);
    apply(null);
    assert.deepEqual(readRoutes(),forward);
  });
}

test('keep the default only once and include it in an explicit empty results list',()=>{
  const actions = [result('X','intent'),result('Y','filed')];
  for (const text of [original,original.replace('name: cut','name: cut\n      results: []').replaceAll('\n','\r\n')]) {
    assert.deepEqual(routes(actions,text),[['X','intent'],['PASSED','try'],['Y','end']]);
  }
});

test('a direct path, explicit PASSED, or existing named route does not gain another route',()=>{
  assert.deepEqual(routes([result('go ahead','try')]),[['go ahead','try']]);
  assert.deepEqual(routes([result('PASSED','intent')]),[['PASSED','intent']]);
  assert.deepEqual(routes([result('go ahead','try'),result('X','intent')]),[['go ahead','try'],['X','intent']]);
});

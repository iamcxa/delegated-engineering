import {test} from 'node:test';
import assert from 'node:assert/strict';
import {skillRows,skillNote,skillError,firstSentence} from '../editor/skills.mjs';
import {importSkill,importLimit} from '../../paseo-plugin/shared/skill-metadata.mjs';

const skills=[
  {name:'a-project',description:'Read the sample.',source:'project'},
  {name:'a-user',description:'Inspect a sample.',source:'user'},
  {name:'demo:check',description:'Inspect a box.',source:'plugin'}
];
const catalog={complete:true,skills};
test('skill notes require complete machine coverage and distinguish user-only names',()=>{
  for(const [name,note] of [['a-user','Only on your computer'],['other','Not found on this computer'],['demo:check',''],['a-project','']]){
    assert.equal(skillNote(name,catalog),note);
    assert.equal(skillNote(name,{...catalog,complete:false}),'');
    assert.equal(skillNote(name,{...catalog,uncertainNames:[name]}),'');
  }
});
test('empty search groups all available skills; search includes names and descriptions from all scopes',()=>{
  const rows=q=>skillRows(catalog,new Set(['old','a-user','a-project']),[],q);
  assert.deepEqual(rows('').map(s=>s.name),['a-project','a-user','old','demo:check']);
  assert.deepEqual(rows('INSPECT').filter(s=>s.source!=='typed').map(s=>s.name),['a-user','demo:check']);
  assert.equal(rows('demo:check')[0].name,'demo:check');
  assert.deepEqual(rows('fresh'),[{name:'fresh',description:'',source:'typed'}]);
});
test('typed names follow the writer rules and a duplicate is explained',()=>{
  assert.equal(skillError('new:example-1',[]),undefined);
  assert.ok(skillError('invalid name',[]));
  assert.equal(skillError('existing',['existing']),'This step already uses that skill.');
});
test('import extracts only scalars from UTF-8 front matter and seeds one sentence',()=>{
  const skill=importSkill('---\r\nname: sample-one\r\ndescription: >-\r\n  First condition.\r\n  Another sentence.\r\n---\r\nPrivate instructions.');
  assert.deepEqual(skill,{name:'sample-one',description:'First condition. Another sentence.',source:'import'});
  assert.equal(firstSentence(skill.description),'First condition.');
  assert.equal(firstSentence('需要時。下一句。'),'需要時。');
  for(const bad of ['---\nname: invalid name\n---','not front matter','x'.repeat(importLimit+1),'---\nname: ok\n---\n\u0000'])assert.throws(()=>importSkill(bad));
});

test('LOST 19: a bare project lists plugin and personal skills, with name matches ahead of description matches',()=>{
  const skills=[{name:'one',source:'user',description:'target'},{name:'target-x',source:'plugin',description:''},{name:'x-target',source:'user',description:''},{name:'target',source:'user',description:''}];
  const empty=skillRows({skills},new Set(['one']),[],'');
  assert.deepEqual(empty.map(s=>s.group),['Used in a workflow','Installed plugins','Yours','Yours']);
  assert.deepEqual(skillRows({skills},new Set(),[],'target').map(s=>s.name),['target','target-x','x-target','one']);
});

import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as standard from '../editor/standard.mjs';

const flat=text=>text.replace(/\s+/g,' ').trim();

test('clearing a paragraph and adding a label survive an unrelated edit',()=>{
  const source='First.\n\n- **Good:** quick\n\nLast.';
  for(const mine of [source.slice(0,-5).trim(),source.slice(6).trim(),source+'\n\n- **Note:** Keep.']){
    const result=standard.mergeStandard(source,mine,source.replace('quick','safe'));
    assert.deepEqual(result.parts,[]);
    assert.equal(result.text,mine.replace('quick','safe'));
  }
});

test('one reorder is used and different changes to the rest offer both whole texts',()=>{
  const base='- **Good:** a\n- **Bad:** b\n\nMore.';
  const moved='- **Bad:** b\n\nMore.\n- **Good:** a';
  const edited=base.replace('Good:** a','Good:** edited');
  assert.equal(standard.mergeStandard(base,edited,moved).text,moved.replace('Good:** a','Good:** edited'));
  whole(base,moved,base+'\n- **Note:** c');
});

test('seeded three-way merges preserve untouched and one-sided parts and ask for every collision',t=>{
  let asked=0;
  let seed=109;
  const random=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);
  const names=['Good','Bad','Note'];
  const keys=['intro',...names.flatMap(label=>[label,'after '+label])];
  const render=values=>[values.intro,...names.flatMap(label=>['- **'+label+':** '+values[label],values['after '+label]])].filter(Boolean).join('\n\n').trim();
  for(let i=0;i<3000;i++){
    const base={},mine={},theirs={},expected={},conflicts=[];
    for(const key of keys){
      const old=base[key]=random(5)?'base '+key:'';
      const edit=side=>[old,old,'',side+' '+key,'same '+key][random(5)];
      const m=mine[key]=edit('mine'),t=theirs[key]=edit('theirs');
      expected[key]=m===old?t:m;
      if(['Good','Bad'].includes(key) && m!==old && t!==old && m!==t)conflicts.push(key);
    }
    const result=standard.mergeStandard(render(base),render(mine),render(theirs));
    if(result.parts.length)asked++;
    const [before,a,b]=[base,mine,theirs].map(side=>JSON.stringify(keys.filter(k=>!['Good','Bad'].includes(k)).map(k=>side[k])));
    if(a!==before && b!==before && a!==b){
      whole(render(base),render(mine),render(theirs));
      continue;
    }
    assert.equal(flat(result.text),flat(render(expected)),'Keep mine, case '+i);
    assert.deepEqual(result.parts.map(p=>[p.mine,p.theirs]).sort(),conflicts.map(k=>[mine[k],theirs[k]]).sort(),'questions, case '+i);
    let text=result.text;
    for(const part of result.parts)text=standard.useTheirs(text,part,render(theirs));
    for(const key of conflicts)expected[key]=theirs[key];
    assert.equal(flat(text),flat(render(expected)),'Use theirs, case '+i);
  }
  t.diagnostic(JSON.stringify({total:3000,asked}));
});

test('adding a standard item preserves an edit or deletion of the following paragraph',()=>{
  const base='- **Good:** fast\n\nTail.';
  const moved=base.replace('Tail.','- **Bad:** slow\n\nTail.');
  assert.deepEqual(standard.mergeStandard('Only.','',''),{text:'',parts:[]});
  for(const text of ['','Other.']){
    const edit=base.replace('Tail.',text).trim();
    for(const [mine,theirs] of [[edit,moved],[moved,edit]]){
      assert.deepEqual(standard.mergeStandard(base,mine,theirs),{text:text?moved.replace('Tail.',text):'- **Good:** fast\n- **Bad:** slow',parts:[]});
    }
    whole(base,edit,moved.replace('Tail.','Changed.'));
  }
});

// Keep the original draw order, including duplicates and edits to missing labels.
test('disjoint edits across changing layouts never lose or restore text',t=>{
  let seed=7;
  const random=n=>{
    seed=(seed+0x6D2B79F5)|0;
    let x=Math.imul(seed^(seed>>>15),1|seed);
    x=(x+Math.imul(x^(x>>>7),61|x))^x;
    return ((x^(x>>>14))>>>0)%n;
  };
  const labels=['Inputs','Outputs','Good','Bad'];
  const samples=[
    ['','Intro para.\n\n'],['Inputs','in\n'],['Good','g1\n'],['Bad','b1\n'],
    ['Outputs','out\n'],['Note','n1\n'],['','\nMiddle para.\n\n'],['','\nTail para.\n'],
  ];
  const line=(label,value)=>label?'- **'+label+':** '+value:value;
  let total=0,asked=0,wrong=0,required=0;
  for(let i=0;i<60000;i++){
    const blocks=[],keys=[...labels],missing=new Set(labels);
    for(let n=2+random(6);n;n--){
      const [label,value]=samples[random(samples.length)];
      if(!label && blocks.at(-1)?.label===''){
        blocks.at(-1).value+=value;
        continue;
      }
      const key=missing.delete(label)?label:'body'+blocks.length;
      if(key!==label)keys.push(key);
      blocks.push({key,label,value});
    }
    if(blocks.every(b=>b.label))keys.splice(4,0,'intro');
    function edit(side){
      const edits={};
      for(const key of keys){
        if(random(4))continue;
        const change=random(3)===2?'':side+' '+key;
        if(change || blocks.some(b=>b.key===key))edits[key]=change;
      }
      return edits;
    }
    const a=edit('mine'),b=edit('theirs');
    if(!Object.keys(a).length || !Object.keys(b).length || Object.keys(a).some(k=>k in b))continue;
    total++;
    const base=blocks.map(r=>(!r.label && !r.value.startsWith('\n')?'\n':'')+line(r.label,r.value)).join('').trim();
    const doc=standard.splitStandard(base);
    const mine=standard.joinStandard(doc,a).trim(),theirs=standard.joinStandard(doc,b).trim();
    const result=standard.mergeStandard(base,mine,theirs);
    const repeated=labels.filter(label=>blocks.filter(b=>b.label===label).length>1);
    const changesRest=edits=>Object.keys(edits).some(key=>!labels.includes(key)||repeated.includes(key));
    if(!changesRest(a) || !changesRest(b)){
      required++;
      assert.deepEqual(result.parts,[],'independent edits, draw '+i);
    }
    if(result.parts.length){
      asked++;
      assert.deepEqual(result.parts,[{whole:true,mine,theirs}]);
      assert.equal(result.text,mine);
      assert.equal(standard.useTheirs(result.text,result.parts[0],theirs),theirs);
      continue;
    }
    // Construct the answer from the generated blocks and edit log alone.
    const edits={...a,...b},expected=[edits.intro];
    const slots=blocks.map(r=>labels.indexOf(r.key));
    const last=slots.findLastIndex(rank=>rank>=0);
    const firstLabel=blocks.findIndex(r=>r.label);
    const fallback=last>=0?last+1:firstLabel<0?blocks.length:firstLabel;
    for(let j=0;j<=blocks.length;j++){
      for(const label of missing){
        const next=slots.findIndex(rank=>rank>labels.indexOf(label));
        if(edits[label] && j===(next<0?fallback:next))expected.push(line(label,edits[label]));
      }
      const row=blocks[j];
      if(row)expected.push(line(row.label,edits[row.key]??row.value));
    }
    separated(result.text);
    if(flat(result.text)!==flat(expected.join(' ')))wrong++;
  }
  t.diagnostic(JSON.stringify({total,asked,wrong,required}));
  assert.equal(total,20525);
  assert.equal(wrong,0);
});

test('different additions are combined and shared additions ask only about different values',()=>{
  const good='- **Good:** Local',bad='- **Bad:** Late';
  for(const [mine,theirs] of [[good,bad],[bad,good]]){
    assert.deepEqual(standard.mergeStandard('',mine,theirs),{text:good+'\n'+bad,parts:[]});
  }
  const shared=standard.mergeStandard('',good,'- **Good:** Remote');
  assert.deepEqual(shared.parts.map(p=>[p.label,p.mine,p.theirs]),[['Good','Local','Remote']]);
  const mine='- **Inputs:** Start\n- **Good:** Local';
  const theirs='- **Good:** Remote\n- **Bad:** Late';
  const result=standard.mergeStandard('',mine,theirs);
  assert.deepEqual(result.parts.map(p=>[p.label,p.mine,p.theirs]),[['Good','Local','Remote']]);
  assert.equal(result.text,mine+'\n- **Bad:** Late');
  assert.equal(standard.useTheirs(result.text,result.parts[0],theirs),'- **Inputs:** Start\n'+theirs);
});

function separated(text){
  assert.doesNotMatch(text,/^- \*\*[^*]+\*\*[^\n]*\n(?!- \*\*)\S/m);
}

function whole(base,mine,theirs){
  const result=standard.mergeStandard(base,mine,theirs);
  assert.deepEqual(result.parts,[{whole:true,mine,theirs}]);
  assert.equal(result.text,mine);
  assert.equal(standard.useTheirs(result.text,result.parts[0],theirs),theirs);
}

test('P1 deleting versus moving a paragraph never restores it silently',()=>{
  const g='- **Good:** g.',b='- **Bad:** b.',x='X para.';
  whole(g+'\n\n'+x+'\n\n'+b,g+'\n'+b,g+'\n'+b+'\n\n'+x);
  const removal=standard.mergeStandard(g+'\n'+b+'\n\n'+x,g+'\n\n'+x,g);
  if(!removal.parts.length)assert.equal(removal.text,g);
  else assert.ok(removal.parts[0].whole);
});

test('P1 moving the same paragraph to two places offers the two originals once',()=>{
  const i='- **Inputs:** i.',g='- **Good:** g.',b='- **Bad:** b.',x='X para.';
  whole([i,g,'',x,'',b].join('\n'),[i,'',x,'',g,b].join('\n'),[i,g,b,'',x].join('\n'));
});

test('P2 an added paragraph stays outside Inputs when Inputs changes',()=>{
  const base='- **Inputs:** i.\n- **Good:** g.';
  const added=base.replace('\n','\n\nX para theirs.\n\n');
  const edit=base.replace('i.','i mine.');
  for(const [mine,theirs] of [[edit,added],[added,edit]]){
    const result=standard.mergeStandard(base,mine,theirs);
    assert.deepEqual(result,{text:added.replace('i.','i mine.'),parts:[]});
  }
});

test('P2 inserting an item before free text leaves a blank line',()=>{
  for(const nl of ['\n','\r\n']){
    const base='- **Inputs:** i.'+nl+nl+'X para.';
    const text=standard.joinStandard(standard.splitStandard(base),{Good:'Ready.'});
    assert.ok(text.endsWith('- **Good:** Ready.'+nl+nl+'X para.'));
  }
});

test('P3 an unindented fence stays verbatim between separately edited values',()=>{
  const base='- **Good:** g.\n\n~~~sh\nrun\n~~~\n\n- **Bad:** b.';
  const mine=base.replace('g.','new.'),theirs=base.replace('b.','other.');
  assert.deepEqual(standard.mergeStandard(base,mine,theirs),{text:mine.replace('b.','other.'),parts:[]});
});

test('P5 keeping a changed paragraph against a move never keeps two copies',()=>{
  const base='- **Bad:** b.\n\nX para.';
  whole(base,base+'\nMine.','X para.\n\n- **Bad:** updated.');
});

test('removing versus editing a standard item asks about that item alone',()=>{
  const base='- **Good:** old\n- **Bad:** b.',removed='- **Bad:** b.',edited=base.replace('old','new');
  for(const [mine,theirs] of [[removed,edited],[edited,removed]]){
    const result=standard.mergeStandard(base,mine,theirs);
    assert.deepEqual(result.parts.map(p=>p.label),['Good']);
    assert.equal(result.text,mine);
    assert.equal(standard.useTheirs(result.text,result.parts[0],theirs),theirs);
  }
});

test('P2 replacing the last item keeps a following paragraph separate',()=>{
  const base='- **Bad:** old',mine='- **Good:** new',theirs=base+'\n\nFree.';
  assert.deepEqual(standard.mergeStandard(base,mine,theirs),{text:mine+'\n\nFree.',parts:[]});
});

test('P1 removing Inputs and changing the opening both keep the paragraph between items',()=>{
  const base='Opening.\n\n- **Inputs:** i.\n\nX para.\n\n- **Good:** g.';
  const edited=base.replace('Opening.','Opening mine.'),removed=base.replace('- **Inputs:** i.\n\n','');
  for(const [mine,theirs] of [[edited,removed],[removed,edited]]){
    const result=standard.mergeStandard(base,mine,theirs);
    if(result.parts.length)whole(base,mine,theirs);
    else assert.equal(result.text,removed.replace('Opening.','Opening mine.'));
  }
});

test('seeded moves, removals, reorders and repeated labels keep every surviving sentence once',t=>{
  let seed=7919,asked=0;
  const pick=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n;
  const render=rows=>rows.join('\n\n');
  const tokens=text=>text.match(/word\d+/g)?.sort()??[];
  for(let i=0;i<3000;i++){
    const rows=['- **Inputs:** word1','- **Good:** word2','word3','- **Note:** word4','- **Bad:** word5','- **Outputs:** word6'];
    if(pick(2))rows.push('- **Good:** word7');
    const base=render(rows);
    const edit=side=>{
      const copy=[...rows];
      switch(pick(6)){
        case 0: copy.splice(2,1);break;
        case 1: copy.splice(3,1);break;
        case 2: copy.splice(pick(2)?0:4,0,...copy.splice(2,1));break;
        case 3: [copy[0],copy[4]]=[copy[4],copy[0]];break;
        case 4: copy[2]='word'+side;break;
        case 5: copy.push('- **Good:** word'+side);break;
      }
      return render(copy);
    };
    const a=edit(8),onlyStandard=pick(2);
    const b=onlyStandard?base.replace('word6','word9'):edit(9);
    const [mine,theirs]=pick(2)?[a,b]:[b,a];
    const result=standard.mergeStandard(base,mine,theirs);
    if(onlyStandard){
      assert.deepEqual(result,{parts:[],text:a.replace('word6','word9')});
    }else if(a!==b){
      whole(base,mine,theirs);
      asked++;
      continue;
    }
    const kept=tokens(base).filter(word=>a.includes(word) && b.includes(word));
    const added=tokens(a+' '+b).filter(word=>!base.includes(word));
    assert.deepEqual(tokens(result.text),[...kept,...added].sort());
    separated(result.text);
  }
  t.diagnostic(JSON.stringify({total:3000,asked}));
});

test('clearing and removing the same section takes the removal without two blank choices',()=>{
  for(const key of ['Inputs','Outputs','Good','Bad']){
    const item='- **'+key+':**';
    const base='Opening.\n\n'+item+' ready\n- **Note:** keep';
    const cleared=base.replace(' ready',''),removed=base.replace(item+' ready\n','');
    for(const [mine,theirs] of [[cleared,removed],[removed,cleared]]){
      assert.deepEqual(standard.mergeStandard(base,mine,theirs),{text:removed,parts:[]});
    }
  }
});

test('removing the first repeated label while it is edited keeps both versions available',()=>{
  const base='- **Good:** a\n- **Good:** b';
  whole(base,'- **Good:** b',base.replace('a','a2'));
});

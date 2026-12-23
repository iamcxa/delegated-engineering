import {test} from 'node:test';
import assert from 'node:assert/strict';
import {batch} from '../writer/actions.mjs';
import {problems} from '../writer/problems.mjs';

const path='docs/demo/README.md', other='docs/other/README.md';
const edit=(pages,...actions)=>batch({pages,actions:actions.map(a=>({workflow:'demo',...a}))}).pages;
const base=edit({[path]:null,[other]:null},{kind:'add'},{kind:'stage',stage:'build'},{kind:'add',workflow:'other'});

test('purpose refuses an open fence or a real heading',()=>{
  for(const text of ['Example:\n```\ncommand','~~~sh\ncommand','## Section','---'])
    assert.throws(()=>edit(base,{kind:'purpose',text}));
});
test('purpose keeps a comment inside a closed fence',()=>{
  const text='Example:\n```sh\n# comment\ncommand\n```';
  const pages=edit(base,{kind:'purpose',text});
  assert.ok(pages[path].includes(text));
  assert.deepEqual(problems(pages,'demo'),[]);
});
test('editing instructions preserves and reports a later duplicate section',()=>{
  const duplicate='### `start`\n\nAnother paragraph.\n\n';
  const pages=edit({[path]:base[path].replace('### `done`',duplicate+'### `done`')},
    {kind:'how',stage:'build',text:'New instructions.'});
  assert.ok(pages[path].includes(duplicate));
  assert.deepEqual(problems(pages,'demo'),[{path,stage:'start',code:'section'}]);
});
test('workflow title and purpose report an absent workflow',()=>{
  for(const kind of ['workflow-title','purpose'])
    assert.throws(()=>edit({[path]:null},{kind,text:'Example'}),{kind:'gone',index:0});
});
test('a terminal step cannot send a result',()=>{
  assert.throws(()=>edit(base,{kind:'result',stage:'done',label:'GO',to:'start'}));
});

const unlink={kind:'unlink',stage:'build'};
for(const [operation,actions,pattern] of [
  ['remove',[unlink],/calls:/],
  ['replace',[unlink,{kind:'link',stage:'build',to:'other',wait:true}],/calls: "other"/],
  ['stop waiting',[{kind:'link',stage:'build',to:'ghost',wait:false}],/wait: true/],
  ['delete step',[{kind:'delete',stage:'build',routes:{'order:start':'done'},hand:null}],/name: build/],
  ['route result',[{kind:'result',stage:'build',label:'GO',to:'done'}],/label: "GO"/],
])test('missing hand-off target: '+operation,()=>{
  const broken=base[path].replace('- name: build','- name: build\n      calls: ghost\n      wait: true');
  for(const missing of [{},{'docs/ghost/README.md':null}]){
    const pages=edit({...base,...missing,[path]:broken},...actions);
    assert.equal(pattern.test(pages[path]),operation==='replace'||operation==='route result');
    assert.ok(!Object.hasOwn(pages,'docs/ghost/README.md'));
  }
});

test('purpose allows a separator inside a fenced example',()=>{
  const text='Example:\n~~~yaml\n---\n# comment\n~~~';
  assert.ok(edit(base,{kind:'purpose',text})[path].includes(text));
});

test('a new return leaves a closing fence tab on its original line',()=>{
  const text='Example\n```\ntext\n```\t';
  const pages=edit(base,{kind:'how',stage:'build',text});
  assert.ok(edit(pages,{kind:'back-to',stage:'build',to:'start'})[path].includes(text+'\n'));
});

for(const separator of ['\u0085','\u2028','\u2029'])test('one-line fields reject U+'+separator.codePointAt(0).toString(16),()=>{
  const text='one'+separator+'two';
  for(const fields of [{kind:'describe',text},{kind:'skills',skills:[{name:'sample',if:text}]},
    {kind:'io',handsBack:text},{kind:'workflow-title',text},{kind:'title',text},{kind:'if',text},
    {kind:'link',to:'other',with:{note:text}},{kind:'result',label:text,to:'done'}]){
    const action={stage:'build',...fields};
    if(['io','workflow-title'].includes(action.kind))delete action.stage;
    assert.throws(()=>edit(base,action),{kind:'line-break'},fields.kind);
  }
});

test('changing the hand-off keeps authored wording and updates only generated wording',()=>{
  const link={kind:'link',stage:'build',to:'other',wait:true};
  const pages=edit(base,link);
  const original=pages[path].split('\n').find(line=>line.startsWith('- **hands to:**'));
  const custom=original+' Keep this sentence.  ';
  const authored={...pages,[path]:pages[path].replace(original,custom)};
  const text=edit(authored,{...link,with:{note:'Ready'}})[path];
  assert.deepEqual(text.split('\n').filter(line=>line.startsWith('- **hands to:**')),[custom]);
  const changed=edit(authored,{...link,wait:false})[path];
  assert.ok(changed.includes(custom.replace('Wait for its result.','Do not wait for it.')));
  assert.ok(!changed.includes(original));
  assert.ok(changed.includes('Do not wait for it.'));
});

test('removing and replacing a hand-off keeps the note without the obsolete opening',()=>{
  const third='docs/third/README.md';
  const link={kind:'link',stage:'build',to:'other',wait:true};
  const linked=edit({...base,[third]:null},{kind:'add',workflow:'third'},link);
  const note='Give it the measurements.  ';
  linked[path]=linked[path].replace('Wait for its result.','Wait for its result. '+note);
  for(const actions of [[unlink],[unlink,{...link,to:'third'}]]){
    const changed=edit(linked,...actions);
    assert.ok(changed[path].includes(note));
    assert.ok(!changed[path].includes('Open a card in other'));
    assert.equal(changed[path].includes('Open a card in third'),actions.length===2);
    assert.deepEqual(problems({...linked,...changed},'demo'),[]);
  }
});

test('an unrecognised hand-off sentence survives with a problem on its step',()=>{
  const pages=edit(base,{kind:'link',stage:'build',to:'other',wait:true});
  const sentence='Please ask `other` and copy `third`.';
  pages[path]=pages[path].replace(/Open a card in other.*/,sentence);
  const third='docs/third/README.md';
  const changed=edit({...pages,[third]:null},{kind:'add',workflow:'third'},unlink,{kind:'link',stage:'build',to:'third',wait:true});
  assert.ok(changed[path].includes(sentence));
  assert.deepEqual(problems(changed,'demo'),[{path,code:'hand-text',stage:'build'}]);
});

test('unlink recognises the generated opening after call changed the wait flag',()=>{
  const linked=edit(base,{kind:'link',stage:'build',to:'other',wait:true});
  const page=edit(linked,{kind:'call',stage:'build',to:'other',wait:false},unlink)[path];
  assert.ok(!page.includes('hands to'));
});

test('hand-off notes name the current folder, with no backticked reference to another workflow',()=>{
  const pages=edit({...base,'docs/third/README.md':null},{kind:'add',workflow:'third'},
    {kind:'link',stage:'build',to:'other',wait:true});
  const original=pages[path];
  for(const [note,problem] of [
    ['Send to other. Mention third and `missing`.',false],
    ['Open a card in Delivery (`other`). Give it the scope.',false],
    ['交給other處理。',false],
    ['Use other-team or another.',true],
    ['交給other2、other_extra 或 Xother 處理。',true],
    ['See `other` and `third`.',true],
    ['Use `third`.',true],
  ]){
    pages[path]=original.replace(/Open a card in other.*/,note);
    assert.deepEqual(problems(pages,'demo'),problem?[{path,stage:'build',code:'hand-text'}]:[],note);
  }
  assert.equal(problems(edit(pages,unlink),'demo')[0].code,'hand-text');
});

const waitText=wait=>wait?'Wait for its result.':'Do not wait for it.';
for(const operation of ['wait','switch','call switch','remove']){
  test('a wait sentence after the inputs follows the setting on '+operation,()=>{
    const stage='build',line='- **hands to:** Open a card in Delivery Team (`other`). Give it: ';
    for(const [input,tail] of [['the approved scope.',''],['the recorded scope.',' Ready: go to Draft. Changed: go to Check.']]){
      for(const nl of ['\n','\r\n'])for(const wait of [false,true]){
        const link={kind:'link',stage,to:'other',wait};
        const pages=edit({...base,'docs/third/README.md':null},{kind:'add',workflow:'third'},{...link,wait:!wait});
        const source=line+input+' '+waitText(!wait)+tail;
        pages[path]=pages[path].replace(/- \*\*hands to:\*\* .*/,source).replaceAll('\n',nl);
        const next={...link,to:'third'};
        const actions={wait:[link],switch:[unlink,next],'call switch':[{...next,kind:'call'}],remove:[unlink]};
        const text=edit(pages,...actions[operation])[path];
        assert.deepEqual(text.match(/Wait for its result\.|Do not wait for it\./g)??[],operation==='remove'?[]:[waitText(wait)]);
        const note='Give it: '+input+(operation==='wait'||operation==='call switch'?' '+waitText(wait):'')+tail;
        assert.equal(text.split(note+nl).length,2);
        assert.doesNotMatch(text.split(nl).join(''),/[\r\n]/);
      }
    }
  });
}

test('repeating a hand-off repairs the first wait sentence and drops later ones',()=>{
  for(const kind of ['link','call'])for(const wait of [false,true]){
    const link={kind:'link',stage:'build',to:'other',wait};
    const pages=edit(base,link);
    const before='Give it the scope.  '+waitText(!wait)+' Keep this. '+waitText(wait)+' And this.  ';
    pages[path]=pages[path].replace(waitText(wait),before);
    const expected=pages[path].replace(before,'Give it the scope.  '+waitText(wait)+' Keep this. And this.  ');
    const result=edit(pages,{...link,kind});
    assert.equal(result[path],expected);
    assert.equal(edit({...pages,...result},{...link,kind})[path],undefined);
  }
});

test('changing wait keeps the space after an already correct sentence',()=>{
  const link={kind:'link',stage:'build',to:'other',wait:true};
  const pages=edit(base,link);
  pages[path]=pages[path].replace(waitText(true),waitText(false)+' Keep this.');
  assert.equal(edit(pages,{...link,wait:false})[path],pages[path].replace('wait: true','wait: false'));
});

test('unlink removes two hand-off lines once, including the one before a note',()=>{
  const pages=edit(base,{kind:'link',stage:'build',to:'other',wait:true});
  pages[path]=pages[path].replace(/- \*\*hands to:\*\* .*/,line=>line+'\n'+line+' Keep this.');
  const text=edit(pages,unlink)[path];
  assert.equal(text.split('Keep this.').length,2);
  assert.doesNotMatch(text,/hands to|Wait for its result/);
});

test('unlink refuses a missing, repeated or unclosed step section',()=>{
  const pages=edit(base,{kind:'link',stage:'build',to:'other',wait:true});
  for(const replacement of ['','### `build`\n### `build`','### `build`\n~~~']){
    const broken=pages[path].replace('### `build`',replacement);
    assert.throws(()=>edit({...pages,[path]:broken},unlink),{kind:'clauses'});
  }
});

for(const operation of ['link','call','switch','unlink']){
  test(operation+' changes only plain wait sentences before the first wrapper',()=>{
    const link={kind:'link',stage:'build',to:'other',wait:false};
    const pages=edit({...base,'docs/third/README.md':null},{kind:'add',workflow:'third'},link);
    const source=pages[path],lead='Open a card in other (`other`). ';
    const action=operation==='unlink'?unlink:{...link,kind:operation==='link'?'link':'call',wait:true,
      to:operation==='switch'?'third':'other'};
    const opening=operation==='switch'?lead.replaceAll('other','third'):lead;
    function check(input,changed,removed,found){
      const page={...pages,[path]:source.replace(waitText(false),input)};
      const text=edit(page,action)[path];
      const added=operation==='switch'&&!found?waitText(true)+' ':'';
      const expected=operation==='unlink'?removed:'- **hands to:** '+opening+added+changed;
      assert.ok(text.split('\n').includes(expected),expected);
      if(operation==='link'||operation==='call')assert.equal(edit(page,{...action,wait:false})[path],undefined);
    }
    check('請交付範圍。'+waitText(false)+'然後繼續。','請交付範圍。'+waitText(true)+'然後繼續。','請交付範圍。然後繼續。',true);
    for(const sentence of [waitText(false),waitText(true)]){
      for(const note of [
        'Tell them "Stay calm. '+sentence+'" today.', '「先等。'+sentence+'」', '**Note. '+sentence+'**',
        'Say “All done. '+sentence+'” to them.', 'Tell them: "Ready. '+sentence+'" Then stop.',
        '(Ready. '+sentence+')', '[Ready. '+sentence+'](ref).',
        '把範圍交給它。**'+sentence+'**然後結束。', '把範圍交給它。_'+sentence+'_然後結束。',
        '告訴他們。"'+sentence+'"然後結束。', "告訴他們。'"+sentence+"'然後結束。",
        'Write \\\\`x. '+sentence+'` End.', 'Write \\``x. '+sentence+'` End.',
        'Tell them "Stay calm. '+sentence+' Then go." today.', '**Note. '+sentence+' Then go.**',
        '(Ready. '+sentence+' Then go.)', '[Ready. '+sentence+' Then go.](ref)',
        '「先等。'+sentence+'然後走。」','告訴他們。"'+sentence+' 然後走。"',
        'Tell them " Stay calm. '+sentence+' " today.', '<!-- Give it. '+sentence+' -->',
        'Use \\` and `x. '+sentence+' y` too.', 'Go. '+sentence+', please.', 'Go. '+sentence+'—later.', 'Go. '+sentence+'…',
        ...['~~ ~~','<b> </b>','« »','｢ ｣','＂ ＂','〝 〞','［ ］','„ “','＜ ＞'].map(pair=>pair.replace(' ','Go. '+sentence)),
        ...['**Give it the scope.**','(See the scope.)','“Ready?”',"It's ready.",'Use `x`.'].map(prefix=>prefix+' '+sentence),
      ]){
        check(note,note,note,false);
        check(waitText(false)+' '+note,waitText(true)+' '+note,note,true);
      }
    }
  });
}

test('switching a target adds the missing wait sentence and keeps the note',()=>{
  const link={kind:'link',stage:'build',to:'other',wait:false};
  const pages=edit({...base,'docs/third/README.md':null},{kind:'add',workflow:'third'},link);
  pages[path]=pages[path].replace(waitText(false),'Give it the scope.');
  const text=edit(pages,{...link,kind:'call',to:'third',wait:true})[path];
  assert.ok(text.includes('Open a card in third (`third`). Wait for its result. Give it the scope.'));
});

test('a wrapped sentence or one followed by a letter, digit or another stop is note text',()=>{
  const link={kind:'link',stage:'build',to:'other',wait:false};
  const pages=edit(base,link);
  for(const note of ['**Wait for its result.**','_Wait for its result._','“Wait for its result.”','[Wait for its result.](ref)',
    ...[...'aZé9.!?。！？'].map(end=>waitText(false)+end)]){
    const source=pages[path].replace(waitText(false),note);
    assert.ok(edit({...pages,[path]:source},unlink)[path].split('\n').includes(note),note);
  }
});

test('free wording keeps its spaces and only whole wait sentences change',()=>{
  const link={kind:'link',stage:'build',to:'other',wait:true},pages=edit(base,link);
  const words='  Send to other.  Please Wait for its result. Do not wait for it...';
  const source=pages[path];
  for(const note of [words,words+' '+waitText(true)]){
    pages[path]=source.replace(/Open a card in other.*/,note);
    const text=edit(pages,unlink)[path];
    assert.ok(text.includes('- **hands to:** '+words+'\n'));
  }
});

test('wait edits skip lookalikes, code spans and fenced hand-off examples',()=>{
  const link={kind:'link',stage:'build',to:'other',wait:true},pages=edit(base,link);
  const note='Please Wait for its result. Do not wait for it... `A. Wait for its result. B` and ``B. Do not wait for it. `C` inside``.';
  const example='~~~\n- **hands to:** Open a card in other (`other`). Wait for its result.\n~~~';
  pages[path]=pages[path].replace(waitText(true),note+' '+waitText(true)+'\n\n'+example);
  assert.ok(edit(pages,{...link,wait:false})[path].includes(note+' '+waitText(true)+'\n\n'+example));
  assert.ok(edit(pages,unlink)[path].includes(note+' '+waitText(true)+'\n\n'+example));
});

test('P4 changing wait for the same hand-off updates the opening and preserves the note',()=>{
  const link={kind:'link',stage:'build',to:'other',wait:false};
  for(const kind of ['link','call'])for(const nl of ['\n','\r\n'])for(const title of ['other','Delivery Team']){
    const pages=edit(base,link);
    const note=' Tell them about the budget.  ';
    pages[path]=pages[path].replace('in other','in '+title).replace('Do not wait for it.','Do not wait for it.'+note).replaceAll('\n',nl);
    const changed=edit(pages,{...link,kind,wait:true});
    assert.ok(changed[path].includes('in '+title+' (`other`). Wait for its result.'+note+nl));
    assert.ok(!changed[path].includes('Do not wait for it.'));
    assert.equal(edit({...pages,...changed},{...link,kind})[path],pages[path]);
  }
});

for(const kind of ['link','call'])for(const operation of ['switch','remove','change wait']){
  test(kind+' '+operation+' keeps the note without a stale wait sentence on a titled hand-off',()=>{
    const third='docs/third/README.md',stage='build';
    for(const wait of [false,true])for(const note of ['',' Give it the scope.  '])for(const nl of ['\n','\r\n']){
      const pages=edit({...base,[third]:null},{kind:'add',workflow:'third'},{kind:'link',stage,to:'other',wait});
      pages[path]=pages[path].replace(/Open a card in other.*/,line=>line.replace('in other','in Delivery')+note).replaceAll('\n',nl);
      const target=operation==='switch'?'third':'other';
      const remove=kind==='link'?unlink:{kind,stage,none:true};
      const set={kind,stage,to:target,wait:!wait};
      const actions=operation==='remove'?[remove]:operation==='switch' && kind==='link'?[unlink,set]:[set];
      const text=edit(pages,...actions)[path];
      assert.deepEqual(text.match(/Wait for its result\.|Do not wait for it\./g)??[],
        operation==='remove'?[]:[wait?'Do not wait for it.':'Wait for its result.']);
      assert.deepEqual(text.match(/\(`[^\n`]+`\)\./g)??[],operation==='remove'?[]:['(`'+target+'`).']);
      assert.equal(text.includes('Open a card in Delivery'),operation==='change wait');
      assert.equal(text.split('Give it the scope.  '+nl).length,note?2:1);
      assert.doesNotMatch(text.split(nl).join(''),/[\r\n]/);
    }
  });
}

for(const mark of ['_', '~~']){
  test('a wait sentence inside '+mark+' stays in the hand-off note',()=>{
    const link={kind:'link',stage:'build',to:'other',wait:false};
    const pages=edit(base,link),note=mark+'Go. Do not wait for it. Then stop.'+mark;
    pages[path]=pages[path].replace(waitText(false),waitText(false)+' '+note);
    assert.ok(edit(pages,{...link,wait:true})[path].includes(waitText(true)+' '+note+'\n'));
    assert.ok(edit(pages,unlink)[path].split('\n').includes(note));
  });
}

test('a mark immediately after the sentence keeps it in the note',()=>{
  const link={kind:'link',stage:'build',to:'other',wait:false},pages=edit(base,link);
  const note='Go. Do not wait for it.*';
  pages[path]=pages[path].replace(waitText(false),note);
  assert.ok(edit(pages,unlink)[path].split('\n').includes(note));
});

test('dropping a repeat keeps the author spacing on both sides',()=>{
  const link={kind:'link',stage:'build',to:'other',wait:false},pages=edit(base,link);
  const before=waitText(false)+' Keep this. \t  '+waitText(false)+'  Then stop.  ';
  pages[path]=pages[path].replace(waitText(false),before);
  assert.equal(edit(pages,link)[path],pages[path].replace(before,waitText(false)+' Keep this.\t    Then stop.  '));
});

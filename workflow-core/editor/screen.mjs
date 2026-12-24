import {icon} from './icons.mjs';
import {splitStandard,joinStandard,sectionFor,mineFor,useTheirs,wholeStep} from './standard.mjs';
import {layers} from './layers.mjs';
import {reader} from './reader.mjs';
import {entryDetails,fieldSelector,pathsChanged,refusalText,sameField} from './draft-fields.mjs';
import {issueWords} from './step-fields.mjs';
import {skillError, skillNote, firstSentence} from './skills.mjs';
import {mountSkillPicker} from './skill-picker.mjs';
import {compareSnapshots} from './compare.mjs';
import {allWorkflows,freeId,layoutWorkflows} from './workflows.mjs';
import css from './editor.css';
import {canvas} from './canvas.mjs';
import {cardOpeners,outsideName,english,reviewWord,ZH} from './words.mjs';
import {stepPanel} from './step-panel.mjs';
import {pathOf, workflowOf, carry} from './pages.mjs';
import {batch, changedPages} from '../writer/actions.mjs';
import {problems} from '../writer/problems.mjs';

const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const options = (items, current) => items.map(([key,label]) => `<option value="${esc(key)}" ${key === current ? 'selected' : ''}>${esc(label)}</option>`).join('');
const button = (act, label, arg = '', disabled = false, style = '') => `<button class="btn ${style}" data-act="${act}" data-arg="${esc(arg)}" ${disabled ? 'disabled' : ''}>${esc(label)}</button>`;
const changeLabels = {
  title:'Name',what:'What it does',how:'How it is done',ask:'Gate: wait for your decision',
  call:'Hands to another workflow',results:'Where results go',from:'Who opens a card here',
  skills:'Skills',order:'Step order',purpose:'What it is for',description:'What it does',
  brings:'What a card must bring',inputs:'What a card must bring',on:'Who opens a card here',
  leaves:'What it leaves',outputs:'What it leaves',end:'How a card finishes',rounds:'Try again up to',
  'feedback-to':'When it goes wrong','on-limit':'When it goes wrong',initial:'Start',terminal:'End',
  steps:'How it is done',defaults:'Workflow defaults',load:'Workflow settings'
};
const optionList = values => values.map(v => [v,v]);
const printable = value => JSON.stringify(value, (_,v)=>typeof v==='bigint'?String(v):v);
const equal = (a,b) => printable(a) === printable(b);

export function mountWorkflowEditor(element, host) {
  const frame = element.ownerDocument.createElement('iframe');
  frame.title = /^zh/i.test(host.language) && host.kind==='paseo'?ZH['Workflow editor']:'Workflow editor';
  // WebKit needs allow-scripts for host listeners. The frame's own scripts are blocked by its policy.
  frame.setAttribute('sandbox', 'allow-same-origin allow-scripts');
  frame.style.cssText = 'width:100%;height:100%;border:0;display:block;flex:1';
  element.replaceChildren(frame);
  const doc = frame.contentDocument, win = frame.contentWindow;
  const policy = doc.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = "script-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
  doc.head.prepend(policy);
  const style = doc.createElement('style'); style.textContent = css; doc.head.append(style);
  doc.body.innerHTML = '<div class="app"><div class="body"><main class="main"><header></header><div class="state" role="status"></div><div class="mid"><div class="cv"></div><div class="reader" hidden></div><div class="connector" hidden></div><div class="grip" role="separator" aria-orientation="vertical" tabindex="0"></div><aside class="side"></aside></div><footer></footer></main><aside class="fbcol"></aside></div></div>';
  const $ = q => doc.querySelector(q);
  // A new frame can report a zero viewport while its host already has a size.
  const editorWidth = () => frame.clientWidth || element.clientWidth;
  const phone = () => editorWidth() < 760;
  const zh = host.kind === 'paseo' && /^zh/i.test(host.language);
  let pages, issues, flow, models, unreadable;
  const versionOf = snapshot => snapshot.versionNumber ?? (snapshot.version===host.snapshot.version ? host.versionNumber : undefined) ?? Number(snapshot.version);
  let versionNumber=versionOf(host.snapshot);
  const review = host.kind==='review';
  const T = (key,...args) => {
    const word = review ? reviewWord(key,versionNumber) : key;
    return (zh ? ZH[word] ?? word : english(word,flow)).replace(/\{(\d+)\}/g, (_,i) => args[i]);
  };
  doc.documentElement.lang = zh ? 'zh-Hant' : 'en';
  const theme = win.matchMedia('(prefers-color-scheme: dark)');
  const color = () => {doc.documentElement.className = (host.kind === 'review' ? 'review ' : 'de ') + (theme.matches ? 'dark' : 'light');};
  color(); theme.addEventListener('change',color);
  const layout=layers(doc);
  const grip=$('.grip'),sidePanel=$('.side');
  grip.setAttribute('aria-label',T('Stage panel width'));
  const storage=()=>element.ownerDocument.defaultView.localStorage;
  const widthKey='workflow.panel.width';
  let width=460;
  try{width=Number(storage().getItem(widthKey))||width;}catch{}
  function fitPanel(value){
    const max=layout.maxPanelWidth();
    const size=Math.max(320,Math.min(max,value??width));
    grip.hidden=sidePanel.hidden || phone() || max<320;
    $('.mid').classList.toggle('stacked',phone() || max<320);
    if(grip.hidden){layout.fit();return;}
    sidePanel.style.width=size+'px';
    layout.fit();
    for(const [attr,n] of Object.entries({min:320,max,now:size}))grip.setAttribute('aria-value'+attr,n);
    if(value!==undefined){
      width=size;
      try{storage().setItem(widthKey,String(size));}catch{}
    }
  }
  let start;
  grip.onpointerdown=e=>{
    grip.setPointerCapture(e.pointerId);
    start=e.clientX+sidePanel.offsetWidth;
  };
  grip.onpointermove=e=>{if(grip.hasPointerCapture(e.pointerId))fitPanel(start-e.clientX);};
  grip.onkeydown=e=>{
    const delta={ArrowLeft:16,ArrowRight:-16,Home:-Infinity,End:Infinity}[e.key];
    if(delta){e.preventDefault();fitPanel(sidePanel.offsetWidth+delta);}
  };
  let removal;
  let confirmDiscard=false, stalePaths=[], saveError, unknownPaths=[];
  let base = host.snapshot, entries = [], workflow = host.initialWorkflow ?? Object.keys(base.pages)[0]?.split('/')[1],
    panel = null, drawer = '', busy = false, stale, uncertain = false, notice = '', destroyed = false, confirmUndo;
  const draftKey = (host.canEdit || host.onFeedback) && host.draftKey ? 'de.workflow.draft.1.' + host.kind + '.' + host.draftKey : null;
  const placeKey = review && host.draftKey ? 'de.workflow.place.1.review.'+host.draftKey : null;
  function rememberPlace(version){
    if(!placeKey)return;
    try{
      const storage=element.ownerDocument.defaultView.sessionStorage;
      const place={version,workflow};
      if(panel?.t==='step')Object.assign(place,{stage:panel.s,section:panel.wide?.key});
      else if(['workflow','start','end'].includes(panel?.t))place.panel=panel.t;
      storage.setItem(placeKey,JSON.stringify(place));
    }catch{}
  }
  function savedPlace(){
    if(!placeKey)return;
    try{
      const storage=element.ownerDocument.defaultView.sessionStorage;
      const value=storage.getItem(placeKey);
      storage.removeItem(placeKey);
      const place=JSON.parse(value);
      if(place?.version!==base.version)return;
      if(place.workflow===null)return {workflow:null};
      const model=models[place.workflow];
      if(model && (!place.stage || model.allSteps.some(s=>s.id===place.stage)))return place;
    }catch{}
  }
  let offered, storedDraft, storageError = '', formDrafts = {};
  const formKey = (field) => [workflow, panel?.s, field].join('/');
  const formValue = (field) => esc(formDrafts[formKey(field)] ?? '');
  try {
    if(draftKey){
      storedDraft=element.ownerDocument.defaultView.localStorage.getItem(draftKey);
      offered=JSON.parse(storedDraft);
    }
  } catch { storageError='The local draft could not be read.'; }
  const store = () => {
    if(!draftKey || offered)return;
    try {
      const storage=element.ownerDocument.defaultView.localStorage;
      if(entries.length || feedbackDraft || Object.keys(formDrafts).length){
        const draft=JSON.stringify({base,entries,feedbackDraft,formDrafts,workflow,panel,uncertain});
        storage.setItem(draftKey,draft);
        storedDraft=draft;
      }else if(storedDraft){
        if(storage.getItem(draftKey)===storedDraft)storage.removeItem(draftKey);
        storedDraft=null;
      }
      storageError='';
    }catch{storageError=zh?'無法保留本機草稿，請先不要關閉。':'Local storage is unavailable. Keep this editor open.';}
  };
  let composer=false;
  let previous = host.previous, feedbackDraft, sending = false, changes = [], feedbackOpen = false, more = false;
  const comments = [...(host.feedback ?? [])];
  let catalog={skills:[],complete:false}, loadingSkills=!!host.loadSkills, refreshPicker;
  const importedSkills=new Map(), pickerStates=new Map();
  function noteText(name){const note=skillNote(name,catalog);return note==='Not found on this computer'?T(note)+' · '+T('Checked this project, your own skills and installed plugins.'):note?T(note):'';}
  function skillMark(name){return '<div class="skill-note" data-skill-note="'+esc(name)+'">'+esc(noteText(name))+'</div>';}
  const selectPlace = (f,s) => {
    if (!models[f] || (s && !['@start','@end','@wf'].includes(s) && !models[f].allSteps.some(step=>step.id===s))) return false;
    workflow = f;
    panel = !s ? null : s.startsWith('@') ? {t:({'@wf':'workflow','@start':'start','@end':'end'})[s]} : {t:'step',s};
    feedbackOpen=false;render();return true;
  };

  const locked = () => !!offered || busy || !!stale || uncertain || !host.canEdit;
  const stepName = id => {
    if(id===flow?.endId)return T('End');
    const index=flow?.allSteps.findIndex(s=>s.id===id);
    const title=flow?.allSteps[index]?.title || id;
    return title===T('End') ? title+' · '+T('Step {0}',index+1) : title;
  };
  const targets = excluded => [...(flow?.steps ?? []).filter(s => s.id !== excluded).map(s => [s.id,stepName(s.id)]), ...(flow?.terminal ? [[flow.endId,T('End')]] : [])];
  const flag = id => entries.some(({actions}) => actions.some(a => a.workflow === workflow && a.stage === id)) ? 'Not saved yet' : '';
  const canMake=host.kind==='paseo' && host.canEdit;
  const workflowId=title=>freeId(title,[...Object.keys(models),...(base.skipped??[]),...unreadable.map(f=>f.path.split('/')[1])],'workflow');
  function originalPages(){
    const initial={...base.pages};
    for(const e of entries)for(const a of e.actions)if(a.kind==='make')initial[pathOf(a.workflow)]??=null;
    return initial;
  }
  const draftValue=(key,fallback)=>entries.findLast(e=>e.key===workflow+'/'+panel?.s+'/'+key)?.raw ?? fallback;
  const otherOptions=()=>Object.entries(models).filter(([f])=>f!==workflow).map(([id,m])=>[id,m.title]);
  const destinations=()=>[...otherOptions(),...(canMake?[['+new',T('New workflow…')]]:[])];
  const keptRoutes = new Map();
  const returnPart=step=>step.results.some(r=>r.key?.startsWith('return:'))?'route:REJECTED':'return';
  function derive() {
    keptRoutes.clear();
    changes=compareSnapshots(previous,base);
    pages = originalPages();
    for (const e of entries) {
      e.error = '';
      if (e.conflict) continue;
      try { Object.assign(pages,batch({pages,actions:e.actions},(action,next)=>keptRoutes.set(action,next)).pages); } catch (err) { e.error = refusalText(err.kind,e.actions[err.index??0],T);e.errorAction=err.index??0; }
    }
    models = Object.create(null); unreadable = [...(base.unreadable??[])];
    for (const [path,text] of Object.entries(pages)) {
      if (text == null) continue;
      const name = path.split('/')[1];
      try { models[name] = workflowOf(pages,name,host.runMarks?.[name]); } catch { unreadable.push({path,reason:'parse'}); }
    }
    flow = models[workflow];
    issues = flow ? issuesFor(workflow,flow) : Object.entries(models).flatMap(([id,model])=>issuesFor(id,model));
  }
  function issuesFor(workflow,flow){
    const issues = problems(pages,workflow).map(p => ({workflow,s:p.stage,code:p.code,value:p.value, part:p.result?'route:'+p.result:p.code==='section'?'how':['rounds','return-target'].includes(p.code)?returnPart(flow.allSteps.find(s=>s.id===p.stage)):'link',
      field:p.result?'[data-result]':p.code==='section'?'[data-field=how]':p.code==='rounds'?'[data-rounds]':p.code==='return-target'?'[data-back]':'#step-link', text:T(issueWords(p.code),p.result??p.target??'')}));
    for (const s of flow?.allSteps ?? []) {
      s.displayResults=[...s.results];
      if(s.wait)for(const name of models[s.calls]?.results??[]){
        if(!s.displayResults.some(r=>r.name===name))s.displayResults.push({name,answer:true});
      }
      s.roundsProblem=issues.find(p=>p.s===s.id && p.code==='rounds');
      if(s['feedback-to'] && s.rounds==null && !s.roundsProblem)issues.push({workflow,s:s.id,part:returnPart(s),field:'[data-rounds]',note:true,text:T('This return has no limit.')});
      for (const r of s.results) if (!r.to) issues.push({workflow,s:s.id,part:'route:'+r.name,field:'[data-result]',text:T('No line says where “{0}” goes.',r.name)});
      s.difference = changes.find(c=>c.workflow===workflow && c.stage===s.id);
      s.feedbackCount = comments.filter(f => f.workflow === workflow && f.version === base.version && f.stage === s.id).length;
    }
    return issues;
  }
  let recovery;
  function writing(stage){
    const entry=entries.find(e=>e.key===formKey('how'));
    const source=entry?.source??entry?.actions[0].text??stage.how;
    return {source,document:splitStandard(source),changes:entry?.edits??{}};
  }
  function changeText(key,value,revert=false,typing=false){
    const {source,document,changes}=writing(flow.allSteps.find(s=>s.id===panel.s));
    const edits={...changes},row=document.rows.find(r=>r.key===key);
    if(revert || row.value===value)delete edits[key];else edits[key]=value;
    const text=joinStandard(document,edits);
    panel.wide.edit=key;
    panel.wide.key=key;
    if(revert)recovery={key,value:changes[key],stage:formKey('how')};
    add(T('How'),[action('how',{text})],formKey('how'),typing,{source,edits,last:key},revert);
  }
  function jumpText(key,origin){
    const switching=!!panel.wide;
    const open=()=>{
      panel.part='';
      panel.wide={key,focus:true};
      render();
      if(!origin && !phone())layout.active()?.scrollIntoView({block:'nearest'});
      layout.position();
    };
    if(!switching && origin)layout.change(()=>$('.reader'),origin,open);
    else{open();if(switching)layout.swap($('.reading'));}
  }
  function backText(){
    const key=sectionFor(panel.wide.key);
    const row=()=>$('.side [data-act=read][data-arg="'+key+'"]');
    layout.change(row,$('.reader'),()=>{
      delete panel.wide;
      render();
      row()?.focus({preventScroll:true});
      if(phone())row()?.scrollIntoView({block:'nearest'});
    });
  }
  function closeStep(){
    const id=panel.s;
    const node=()=>[...doc.querySelectorAll('.node')].find(el=>el.dataset.arg===id);
    layout.change(node,sidePanel,()=>{
      panel=null;render();
      node()?.focus({preventScroll:true});
    });
  }
  function visit(id,origin){
    const index=key=>flow.allSteps.findIndex(s=>s.id===key);
    const direction=panel?.t==='step'?Math.sign(index(id)-index(panel.s)):0;
    if(panel?.t==='step' && !direction){closeStep();return;}
    const open=()=>{
      panel={t:'step',s:id};
      render();
      $('.node.on')?.scrollIntoView({block:'nearest'});
      $('.step-title [data-act=close]')?.focus({preventScroll:true});
    };
    if(!direction)layout.change(()=>sidePanel,origin,open);
    else{open();layout.swap($('.panel-body'),direction);}
  }
  function add(label, actions, key, typing = false,details={},reverting=false) {
    if (locked()) return;
    removal=undefined;
    if(!reverting)recovery=undefined;
    const e = { ...details,label, actions, key, part:panel?.t==='step'?panel.part:undefined };
    let i = key ? entries.findLastIndex(item => item.key === key) : -1;
    if(i>=0 && actions[0].kind==='link' && entries.slice(i+1).some(item=>item.actions.some(a=>
      a.workflow===actions[0].workflow && a.stage===actions[0].stage && (a.kind==='link'||a.kind==='unlink'))))i=-1;
    saveError=null;
    if(key && actions.length===1){
      const before=originalPages();
      for(const prior of entries.slice(0,i<0?entries.length:i)){
        if(!prior.error && !prior.conflict)Object.assign(before,batch({pages:before,actions:prior.actions}).pages);
      }
      if(sameField(before,actions[0])){
        if(i>=0)entries.splice(i,1);notice='';render(typing);return;
      }
    }
    if (i >= 0) entries[i] = {...e,conflict:entries[i].conflict}; else entries.push(e);
    // Paired structural edits (such as link then unlink) can also cancel out.
    if(!key && entries.every(x=>!x.conflict && !x.error)){
      try{
        const baseline=originalPages(), last=entries.length-1;
        const replay=lines=>batch({pages:baseline,actions:lines.flatMap(x=>x.actions)}).pages;
        const result=replay(entries);
        if(!Object.keys(result).length)entries=[];
        else if(equal(replay(entries.slice(0,last)),result))entries.pop();
        else for(let n=last-1;n>=0;n--){
          if(entries[n].actions[0]?.workflow!==actions[0]?.workflow || entries[n].actions[0]?.stage!==actions[0]?.stage)continue;
          const remaining=entries.filter((_,i)=>i!==n && i!==last);
          try{if(equal(replay(remaining),result)){entries=remaining;break;}}catch{/* These edits depend on each other. */}
        }
      }catch{/* Keep the draft and show the writer's refusal beside the field. */}
    }
    notice = ''; render(typing);
  }
  const field = (kind,label,value,long = false) => {
    const e = entries.findLast(e => e.key === workflow+'/'+panel?.s+'/'+kind);
    const current = e?.actions[0]?.text ?? value;
    return `<label class="field"><span class="lab">${esc(T(label))}</span>${long ? `<textarea rows="${kind === 'how' ? 5 : 2}" data-field="${kind}" ${kind==='how'?'placeholder="'+T('Describe how to do this step.')+'"':''}>${esc(current)}</textarea>` : `<input data-field="${kind}" value="${esc(current)}">`}</label>`;
  };
  function panelHtml() {
    if (!panel) return '';
    const s = flow?.allSteps.find(s => s.id === panel.s), head = (title, sub='') => `<div class="phead"><div class="row"><h2 class="grow">${esc(title)}</h2>${button('close',T('Close'))}</div><span class="dim">${esc(sub)}</span></div>`;
    const section = (title,body) => `<div class="sec"><div class="lab">${esc(T(title))}</div>${body}</div>`;
    if(panel.t==='new')return head(T('New workflow'))+
      `<label class="field"><span class="lab">${T('Workflow name')}</span><input data-new="title" value="${esc(panel.title||'')}"></label><label class="field"><span class="lab">${T('First step')}</span><input data-new="first" value="${esc(panel.first||'')}"></label><p id="new-path" class="dim"></p>`+button('create',T('Create'))+button('close',T('Cancel'));
    if(!flow)return '';
    const input=(id,label,value)=>`<label class="field"><span class="lab">${T(label)}</span><input data-io="${id}" value="${esc(draftValue(id,value))}"></label>`;
    if(panel.t==='cards' && s) return head(s.title,T('Show the card')) + (host.runMarks?.[workflow]?.[s.id]?.cards??[]).map(c=>section(c.title||c.slug,esc(c.slug)+' · '+esc(c.blocked ? T('Blocked') : (zh?'進行中':'In progress')))).join('');
    if(panel.t==='deleted')return head(panel.title,'Deleted')+section('How it is done',esc(panel.body));
    if(panel.t==='start'){
      const sources=otherOptions().flatMap(([f])=>models[f].allSteps.filter(s=>!s.calls).map(s=>[f+'/'+s.id,models[f].title+' · '+s.title]));
      const openers=cardOpeners(flow);
      const from=openers.map(k=>{
        const [f,id]=k.split('/'),source=models[f]?.allSteps.find(s=>s.id===id);
        const label=source?models[f].title+' · '+source.title:k==='person'?T('A person'):
          !flow['input-from'] && k.startsWith('outside:')?outsideName(flow,k,T):k;
        const removable=k==='person' || source && (flow['input-from'] || source.calls===workflow);
        return `<div class="row item"><span class="grow">${esc(label)}</span>${!locked() && removable?button('unsource','×',k,false,'x'):''}</div>`;
      }).join('');
      return head(T('Start'),T('Where cards come from'))+section('Who opens a card here',from+(!locked()?
        (!openers.includes('person')?button('person',T('A person')):'')+`<label class="field"><span class="lab">${T('Connect a step of another workflow')}</span><select id="source">${options([['',T('Choose')],...sources],'')}</select></label>`:''))+
        (locked()?section('What a card must bring',esc(flow['input-carries']?.join(', '))):input('carries','What a card must bring',(flow['input-carries']??[]).join(', ')));
    }
    if(panel.t==='end'){
      const last=flow.allSteps.find(step=>step.id===flow.terminal);
      const hand=last?.calls;
      const finish=typeof flow.end==='object'?[flow.end.good,...(flow.end.bad??[]).map(e=>[e.when,e.at,e.resume].join(' → '))].filter(Boolean).join(' · '):flow.end||flow.terminal;
      return head(T('End'))+section('How a card finishes',esc(finish))+
      (last?section(hand?'The last step hands to':'Last step',button('step',last.title+(hand?' → '+(models[hand]?.title??hand):''),last.id)):'')+
      (locked()?section('Results it can end with',esc(flow.results.join(', ')))+section('What it leaves',esc(flow['output-hands-back'])):
      input('results','Results it can end with',flow.results.join(', '))+input('handsBack','What it leaves',flow['output-hands-back']??'')+
      section('Go on to another workflow',`<select id="end-link">${options([['',T('Choose a workflow')],...destinations()],'')}</select><p class="dim">${T('Adds one last step before End that opens the new card.')}</p>`));
    }
    if(panel.t==='workflow')return head(flow.title)+(locked()?section('What it is for',esc(flow.purpose)):field('workflow-title','Workflow name',flow.title)+field('purpose','What it is for',flow.purpose,true));
    if (!s) return '';
    const i = flow.allSteps.indexOf(s), next = flow.allSteps[i+1];
    if (panel.t === 'add') return head(T('Add a step'), T('Between {0} and {1}',s.title,next?.title ?? T('End'))) +
      `<label class="field"><span class="lab">${T('Name')}</span><input id="name" value="${formValue('name')}"></label>` + section('Which results lead to the new step?',s.results.map((r,j) => `<label class="check"><input type="checkbox" data-reach="${j}" ${r.to === (next?.id ?? 'end') ? 'checked' : ''}>${esc(r.name)}</label>`).join('')) + button('insert',T('Add'));
    if (panel.t === 'del') {
      const incoming = flow.steps.flatMap(x => x.results.filter(r => !r.implied && r.key && r.to === s.id).map(r => ({...r, source:x.title})));
      const mentions = flow.steps.filter(x => x.id !== s.id && (x.how.includes(s.id) || x.what.includes(s.id)));
      return head(T('Delete “{0}”?',s.title)) + section('Choose where each result goes instead.',incoming.map(r => `<label class="field">${esc(r.source)} · ${esc(r.name)}<select data-route-key="${esc(r.key)}">${options([['',T('Choose a step')],...targets(s.id)],'')}</select></label>`).join('') || esc(T('Nothing leads here by name. The card goes on to {0}.', next?.title ?? T('End')))) +
        (s.calls ? section(T('{0} gets its cards from this step. Who hands to it instead?',s.calls),`<select id="hand">${options([['',T('Choose')],['-',T('None: it gets no cards from here')],...flow.steps.filter(x=>x.id!==s.id&&!x.calls).map(x=>[x.id,x.title])],'')}</select>`) : '') +
        (mentions.length ? `<p class="warnrow">${zh?'這些步驟的文字仍提到它':'These steps still mention it'} · ${esc(mentions.map(x=>x.title).join(', '))}</p>` : '') + button('delete',T('Delete step'),' ',false,'dang');
    }
    const fb = host.kind==='review' && host.onFeedback ? (composer && host.feedbackInRoom && !phone()?'':button('compose','Give feedback on this stage')) : '';
    const cards=host.kind==='paseo' && s.cards?button('cards',T('Show the card'),s.id):'';
    return stepPanel({s,flow,models,panel,host,...writing(s),extensions:base.extensions?.[workflow]??(base.extensions?[]:undefined),
      locked:locked(),feedbackButton:fb,cardsButton:cards,canUndo:removal?.key===formKey('undo'),
      T,esc,button,field,options,formValue,destinations,targets,stepName,skillMark,
      draft:key=>entries.findLast(e=>e.key===formKey(key))?.actions[0]});
  }
  function togglePart(key,badge=false) {
    const closing=key===panel.part;
    if(!closing)panel.badge=badge;
    panel.part=closing?'':key;
    render();
    const trigger=layout.trigger(key,panel.badge);
    const opened=$('.side .part-card');
    const focus=closing?trigger:key==='menu'?$('.step-menu button'):
      opened?.querySelector('input:not([disabled]),textarea,select')??opened?.querySelector('button')??trigger;
    focus?.focus({preventScroll:true});
    if(opened)layout.swap(opened);
  }
  const popupSize=new win.ResizeObserver(()=>layout.position());
  function revealPart(){
    layout.position(true);
    popupSize.disconnect();
    const card=$('.part-card');
    if(card)popupSize.observe(card);
  }
  function removePart(apply) {
    const before=entries.slice(), part=panel.part;
    apply();
    if(entries.some(e=>e.error && !before.includes(e)))return;
    removal={key:formKey('undo'),before,part};
    panel.part=undefined;
    render();
    const undo=$('.step-undo');
    undo?.scrollIntoView({block:'nearest'});
    undo?.querySelector('button').focus({preventScroll:true});
  }
  function setReturn(to){
    if(!to)entries=entries.filter(e=>!['rounds','on-limit'].some(k=>e.key===formKey(k)));
    add(T('Goes back to'),[to?action('return-to',{to}):action('no-loop',{})],formKey('back'));
    if(to && !entries.some(e=>e.error)){
      panel.part=returnPart(flow.allSteps.find(s=>s.id===panel.s));
      panel.back=false;render();
    }
  }
  function partFor(a,entry,step) {
    switch(a.kind){
      case 'gate':return step.displayResults.length?'gate':'done';
      case 'link':case 'unlink':return 'link';
      case 'rounds':case 'on-limit':case 'return-to':case 'no-loop':return step['feedback-to']?returnPart(step):'result';
      case 'skills':return entry?.part?.startsWith('skill:') && step.skills?.[Number(entry.part.slice(6))]?entry.part:'skill';
      case 'result':return step.results.some(r=>r.name===a.label)?'route:'+a.label:'result';
      default:return a.kind;
    }
  }
  const layoutMap = () => {
    const map = $('.flows');
    if(map && map.dataset.width!==String(map.parentElement.clientWidth)){
      layoutWorkflows(map);
      map.dataset.width=map.parentElement.clientWidth;
    }
  };
  let fitReader;
  // Fitting the panel can resize the observed canvas during the same delivery.
  const observer = new win.ResizeObserver(()=>win.requestAnimationFrame(()=>{
    if(destroyed)return;
    fitPanel();layoutMap();fitReader?.();
  }));
  observer.observe($('.cv'));
  observer.observe($('.reader'));
  function render(typing=false) {
    if (destroyed) return;
    derive();
    const selected = flow?.allSteps.find(s=>s.id===panel?.s);
    const errors=entries.filter(e=>e.error).map(e=>({entry:e,action:e.actions[e.errorAction??0],message:e.error}));
    if(saveError?.action)errors.push({...saveError,entry:entries.find(e=>e.actions.includes(saveError.action))});
    for(const error of errors){
      const a=error.action;
      if(selected && panel.t==='step' && a.workflow===workflow && a.stage===selected.id){
        error.part=partFor(a,error.entry,selected);
        if(panel.part===undefined && error.part!=='how')panel.part=error.part;
      }
    }
    store();
    $('header').innerHTML = `<div class="row">${button('all',T('All workflows'))}${flow ? `<select class="big" id="flow">${options(Object.entries(models).map(([id,model])=>[id,model.title]),workflow)}</select>${button('workflow',host.canEdit?T('Edit workflow'):T('Workflow details'))}` : ''}</div>`;
    if(!flow)$('header').innerHTML='<div class="row"><h1 class="grow">'+T('All workflows')+'</h1>'+(canMake && !locked() && Object.keys(models).length?button('new',T('New workflow')):'')+'</div>';
    if(phone() && flow){
      $('header').innerHTML=`<div class="row">${more?'':button('all',T('All workflows'))}<select id="flow">${options(Object.entries(models).map(([id,model])=>[id,model.title]),workflow)}</select><button class="btn" data-act="more" aria-label="${T('More')}">${icon('ellipsis')}</button></div>`+
        (more?`<div class="sheet">${button('more',T('Close'))}${button('all',T('All workflows'))}${button('workflow',T('Workflow details'))}${host.kind==='review'?button('feedback','Feedback')+button('download','Download this workflow'):''}</div>`:'');
    }
    const changed = Object.keys(changedPages(originalPages(),pages));
    $('.state').innerHTML = `<span class="grow">${esc(notice || (host.writerUnavailable ? T('The workflow writer is unavailable. This workflow is read-only.') : stale ? T('Changed since you opened it: {0}. Your edits are kept.',(stalePaths.length?stalePaths:pathsChanged(base.pages,stale.pages)).join(', ')||T('workflow pages')) : uncertain ? T('Save receipt missing. It is unknown whether these pages were saved: {0}.', (unknownPaths.length?unknownPaths:changed).join(', ')) : [host.canEdit?T('Editing'):(zh?'唯讀':'Read-only'), host.kind==='review' ? (host.canEdit?'based on version '+(versionNumber||base.version)+' · everyone with the link sees the version you save':'version '+(versionNumber||base.version)+' · you do not have edit access') : flow && host.canEdit && T('saves to {0}',changed.join(', ')||flow.path)].filter(Boolean).join(' · ')))}</span>${stale ? button('continue',T('Continue on the new file')) : uncertain ? button('reload',T('Read again')) : ''}`;
    $('.state').hidden=!!(!notice && !host.writerUnavailable && !stale && !uncertain && !offered && !storageError && host.canEdit && host.kind==='paseo');
    if (offered) $('.state').innerHTML = esc(zh?'這個專案有一份本機草稿。':'There is a local draft for this project.') + button('restore',zh?'接續草稿':'Resume draft') + button('discard-local',T('Drop'));
    if (storageError) $('.state').append(doc.createTextNode(storageError));
    const mapTop=$('.cv').scrollTop;
    const draw=(compact,size)=>canvas({flow:()=>flow,phone:()=>compact,innerWidth:size,locked,stepName,T,esc,S:{panel},host:{runs:host.kind==='paseo',feedback:host.kind==='review'},issues:issues.filter(p=>!p.note),flag,titleOf:f=>models[f]?.title??f});
    layout.setMap(flow?draw:null);
    $('.cv').innerHTML = flow ? draw(phone(),editorWidth()) : (!Object.keys(models).length && unreadable.length?'':allWorkflows(models,{T,esc,button,canMake:canMake&&!locked(),dirty:new Set(changed.map(p=>p.split('/')[1]))}));
    $('.cv').scrollTop=mapTop;
    for(const file of unreadable){
      const row=doc.createElement('div');row.className='warnrow unreadable';
      row.textContent=file.path+' · '+T(({encoding:'This file is not valid UTF-8.',unreadable:'This file could not be opened.',parse:'The workflow page could not be parsed.'})[file.reason]);
      row.insertAdjacentHTML('beforeend',' '+button('reread',T('Read again'),'',busy));
      $('.cv').prepend(row);
    }
    const side = $('.side'),wide=selected && panel.wide;
    const root=$('.reader');
    root.hidden=!wide;
    $('.mid').classList.toggle('reading-text',!!wide);
    if(wide){
      fitReader=reader({root,stage:selected,wide,...writing(selected),restore:recovery?.stage===formKey('how')?recovery:null,
        editable:host.canEdit,locked:locked(),T,esc,typing})??fitReader;
    }else{
      fitReader=undefined;
      root.replaceChildren();
    }
    if(flow){
      const bar=$('header .row');
      bar.querySelector('[data-act=all]')?.insertAdjacentHTML('afterbegin',icon('chevron-left'));
      bar.querySelector('[data-act=workflow]')?.insertAdjacentHTML('afterbegin',icon('pencil'));
      if(host.kind==='paseo')bar.insertAdjacentHTML('beforeend','<span class="filename">'+esc(T('File: {0}',changed.join(', ')||flow.path))+'</span>');
    }
    side.classList.toggle('step-panel',panel?.t==='step');
    if (!typing || doc.activeElement?.hasAttribute('data-text')) {
      const place=workflow+'/'+panel?.t+'/'+panel?.s;
      const pos=side.dataset.place===place?side.scrollTop:0;
      side.dataset.place=place;side.innerHTML=panelHtml();refreshPicker=null;
      const clear=side.querySelector('[data-act=clear-if]');
      if(clear)clear.hidden=!side.querySelector('[data-field=if]').value.trim();
      const picker=side.querySelector('.skill-picker');
      if(picker){
        const key=formKey('skill'), state=pickerStates.get(key)??{};
        pickerStates.set(key,state);
        refreshPicker=mountSkillPicker(picker,{
          T,state,query:formDrafts[key]??'',catalog:()=>catalog,loading:()=>loadingSkills,imports:importedSkills,
          used:()=>new Set(Object.values(models).flatMap(m=>m.allSteps.flatMap(step=>(step.skills??[]).map(k=>typeof k==='string'?k:k.skill)))),
          canImport:host.kind==='review' && host.allowSkillImport===true && !locked(),
          onQuery:value=>{if(value)formDrafts[key]=value;else delete formDrafts[key];store();},
          onPick:skill=>{
            if(locked())return 'This step cannot be edited now.';
            const selected=skillList(),error=skillError(skill.name,selected.map(s=>s.name));
            if(error)return error;
            selected.push({name:skill.name,if:skill.source==='import'?firstSentence(skill.description):undefined});
            delete formDrafts[key];pickerStates.delete(key);panel.part=undefined;setSkills(selected);
          }
        });
      }
      side.scrollTop=pos;}
    for(const node of doc.querySelectorAll('.field-error'))node.remove();
    for(const node of side.querySelectorAll('[aria-invalid]'))node.removeAttribute('aria-invalid');
    for(const {action:a,message,part,entry} of errors){
      if(a.workflow!==workflow || a.stage && a.stage!==panel?.s)continue;
      if(part==='how'){
        const key=entry?.last??'body0';
        const anchor=root.querySelector('[data-section="'+key+'"]')??side.querySelector('[data-act=read][data-arg="'+sectionFor(key)+'"]');
        if(anchor){
          const note=doc.createElement('p');
          note.className='bad field-error';note.role='status';note.textContent=message;
          if(root.contains(anchor))anchor.append(note);else anchor.after(note);
          continue;
        }
      }
      const field=part==='result'?'#result':part?.startsWith('skill:')?'[data-when]':fieldSelector(a);
      const closed=part && part!==panel?.part;
      const metadata=closed && (part==='title' || part==='describe');
      const target=part==='gate'?side.querySelector('[data-gate],[data-act=ask]'):
        closed?[...side.querySelectorAll('[data-act=part]')].find(b=>b.dataset.arg===part):side.querySelector(field);
      const el=metadata?side.querySelector('.phead'):target??side.querySelector(closed?'.phead':'.part-card fieldset');
      if(el){
        const mark=target??(metadata && side.querySelector('[data-arg=menu]'));
        if(mark)mark.setAttribute('aria-invalid','true');
        const note=doc.createElement('p');note.className='bad field-error';note.role='status';note.textContent=message;
        (el.closest('label')??el).after(note);
      }
    }
    side.hidden=!panel || !side.innerHTML;fitPanel();
    if (host.kind==='review') {
      $('.app').classList.toggle('fbon',feedbackOpen);

    }
    const failed = entries.some(e=>e.conflict||e.error);
    const rows = drawer==='changes' ? entries.map((e,i)=>e.conflict?.parts?partConflict(e,i):`<div class="row"><span class="grow">${esc(entryDetails(e,models,T,keptRoutes))} ${esc(e.error || '')}${e.conflict ? '<br>'+esc(e.conflict.reason ? T('This change no longer fits the current page.') : T('You and the other save both changed this. Theirs: “{0}”',printable(e.conflict.theirs))) + '<br>'+esc(entryDetails(e,models,T,keptRoutes)) : ''}</span>${e.conflict?.choices ? `<select data-repair="${i}">${options([['',T('Choose')],...optionList(e.conflict.choices)],'')}</select>` : e.conflict && !e.conflict.reason ? button('mine',T('Keep mine'),i,busy):''}${button('undo',T(e.conflict?'Drop':'Undo'),i,busy)}</div>`).join('') : drawer==='since' ? changes.map((c,i)=>button('place', (models[c.workflow]?.title??c.workflow)+' · '+c.title+' · '+(c.kind==='changed'?'Changed: '+[...new Set(c.parts.map(p=>p==='results' && c.stage==='@end'?'Results it can end with':changeLabels[p]??'Workflow settings'))].join(', '):c.kind==='new'?'New step':'Deleted'),i)).join('') : drawer==='problems' ? issues.map((p,i)=>`<div>${button('issue',flow?stepName(p.s)||workflow:models[p.workflow].title+' · '+(models[p.workflow].allSteps.find(s=>s.id===p.s)?.title??p.s),i)} ${esc(p.text)}</div>`).join('') : '';
    const discard=(drawer==='changes'||stale||uncertain||saveError) && entries.length ?
      (confirmDiscard?'<div role="alertdialog">'+esc(T('Discard all {0} unsaved changes?',entries.length))+' '+button('confirm-discard',T('Discard all'))+button('cancel-discard',T('Keep them'))+'</div>':button('discard-all',T('Discard all changes'))):'';
    $('footer').innerHTML = discard+(confirmUndo != null ? `<div role="alertdialog">${T('These go too:')} ${esc(undoGroup(confirmUndo).map(i=>entries[i].label).join(' · '))} ${button('drop',T('Remove them'))}${button('keep',T('Keep them'))}</div>`:'') + (rows ? '<div class="drawer">'+rows+'</div>':'') +
      `<div class="row wrap barrow">${issues.length?button('problems',T('Problems: {0}',issues.length)):'<span class="dim">'+T('No problems')+'</span>'}<span class="dot">·</span>${entries.length?button('changes',T('Not saved yet: {0}',entries.length)):'<span class="dim">'+T('All saved')+'</span>'}<span class="sp"></span>${previous?button('since','Changed since version '+previous.version+': '+changes.length):''}${host.canEdit?button('save',busy?T('Saving…'):host.kind==='review'?(Number.isFinite(versionNumber)?'Save as version '+(versionNumber+1):'Save as new version'):T('Save to file'),'',!entries.length||locked()||failed||!!feedbackDraft,'pri'):''}</div>`;
    if(host.kind==='review' && flow && !phone())$('header .row').insertAdjacentHTML('beforeend',button('download','Download this workflow'));
    if (host.kind==='review' && !typing) {
      $('.fbcol').replaceChildren();const heading=doc.createElement('div');heading.className='row';$('.fbcol').append(heading);
      const h=doc.createElement('h3'); h.textContent='Feedback on version '+base.version; h.className='grow';heading.append(h);
      if(phone())heading.insertAdjacentHTML('beforeend',button('feedback','Back'));
      for(const f of comments.filter(f=>f.workflow===workflow && f.version===base.version)){
        const link=doc.createElement('button');link.className='fb';const tag=doc.createElement('span');tag.className='tag';tag.textContent=models[f.workflow]?.allSteps.find(s=>s.id===f.stage)?.title??f.stage??'Whole workflow';
        const body=doc.createElement('span');body.textContent=f.text;link.append(tag,body);
        if(f.author){const by=doc.createElement('span');by.className='dim';by.textContent=f.author;link.append(by);}
        link.onclick=()=>selectPlace(f.workflow,f.stage);$('.fbcol').append(link);
      }
      const inPanel=host.feedbackInRoom && !phone();
      $('.fbcol').hidden=inPanel;
      if(host.onFeedback && flow && (!inPanel||composer)) {
        const label=doc.createElement('label'),input=doc.createElement('textarea'),send=doc.createElement('button');
        const address=feedbackDraft ?? {workflow,stage:selected?.id,version:base.version};
        label.textContent='About '+(models[address.workflow]?.allSteps.find(s=>s.id===address.stage)?.title??address.stage??'the whole workflow');input.value=feedbackDraft?.text??'';input.disabled=sending;
        input.oninput=()=>{feedbackDraft=input.value?{...address,text:input.value}:undefined; render(true);};
        label.append(input);send.className='btn pri';send.textContent='Send feedback';send.disabled=sending;
        send.onclick=async()=>{
          if(!feedbackDraft?.text.trim()||sending)return;
          const entry=feedbackDraft;sending=true;render();
          try{await host.onFeedback(entry);comments.push(entry);feedbackDraft=undefined;composer=false;}catch(error){notice=error.message;}
          finally{sending=false;render();}
        };const area=doc.createElement('div');area.className='compose';area.append(label,send);if(inPanel)$('.side .phead')?.after(area);else $('.fbcol').append(area);
      }
    }
    fitReader?.();
    layout.fit();
    if(!typing && panel?.t==='step')revealPart();
    if(!typing && side.querySelector('.part-card .field-error'))side.querySelector('.part-card .field-error').scrollIntoView({block:'nearest'});
    layoutMap();
  }
  const target = value => value===flow.endId?flow.terminal:value;
  const action = (kind,extra) => ({kind,workflow,...(kind==='workflow-title'||kind==='purpose'?{}:{stage:panel.s}),...extra});
  function linkTo(f,stage,to){
    const prev=models[f].allSteps.find(s=>s.id===stage)?.calls, actions=[];
    if(prev && prev!==to)actions.push({kind:'unlink',workflow:f,stage});
    if(to)actions.push({kind:'link',workflow:f,stage,to,wait:true});
    if(actions.length)add(T('Hands to another workflow'),actions);
  }
  function endLink(f,to){
    const w=models[f], last=w.steps.at(-1), title=T('Hand to {0}',models[to].title);
    const stage=freeId(title,w.stages.map(s=>s.name),'hand-off');
    const actions=[{kind:'stage',workflow:f,stage,after:last.id},{kind:'title',workflow:f,stage,text:title}];
    for(const step of w.steps)for(const r of step.results)if(r.to===w.endId&&!r.implied)actions.push({kind:'result',workflow:f,stage:step.id,label:r.name,to:stage});
    actions.push({kind:'link',workflow:f,stage,to,wait:false});
    workflow=f;panel={t:'step',s:stage};add(title,actions);
  }
  const skillList=()=>(flow.allSteps.find(s=>s.id===panel.s)?.skills??[]).map(k=>typeof k==='string'?{name:k}:{name:k.skill,if:k.if});
  const setSkills=(skills,typing=false)=>add(T('Skills'),[action('skills',{skills:skills.map(k=>k.if?{name:k.name,if:k.if}:{name:k.name})})],workflow+'/'+panel.s+'/skills',typing);
  function undoGroup(index) {
    const workflows = new Set(), stages = new Set(), indices = [];
    for(let i=index;i<entries.length;i++){
      const actions=entries[i].actions;
      const depends=actions.some(a=>workflows.has(a.workflow) || a.kind==='link' && workflows.has(a.to) ||
        [a.stage,a.after,a.hand,...Object.values(a.routes??{}),...(['result','back-to','return-to'].includes(a.kind)?[a.to]:[])].some(id=>stages.has(a.workflow+'/'+id)));
      if(i!==index && !depends)continue;
      indices.push(i);
      for(const a of actions){
        if(a.kind==='make')workflows.add(a.workflow);
        if(['stage','insert','make'].includes(a.kind))stages.add(a.workflow+'/'+a.stage);
      }
    }
    return indices;
  }
  function partConflict(entry,index){
    const part=entry.conflict.parts[0],a=entry.actions[0];
    let mine=mineFor(a.text,part),theirs=part.theirs;
    if(part.whole){
      const left=mine.split('\n'),right=theirs.split('\n');
      let start=0;
      while(start<left.length && left[start]===right[start])start++;
      while(left.length>start && right.length>start && left.at(-1)===right.at(-1)){left.pop();right.pop();}
      mine=left.slice(start).join('\n');
      theirs=right.slice(start).join('\n');
    }
    const title=[models[a.workflow].title,models[a.workflow].allSteps.find(s=>s.id===a.stage).title,T(part.label||'How')].join(' · ');
    const choices=button('mine',T('Keep mine'),index)+button('theirs',T('Use theirs'),index);
    return `<div>${choices}<div class="comparison">${esc(title)}<br>${esc(T('Theirs: “{0}”',theirs))}<br>${esc(T('Mine: “{0}”',mine))}</div></div>`;
  }
  function resolvePart(index,keepMine){
    const entry=entries[index],a=entry.actions[0],{parts,theirs}=entry.conflict;
    const part=parts.shift();
    if(!keepMine){
      const text=useTheirs(a.text,part,theirs);
      if(text===null){
        entry.conflict.parts=wholeStep(a.text,theirs).parts;
        return;
      }
      if(text===theirs && !parts.length)entries.splice(index,1);
      else {
        a.text=text;
        entry.source=text;
        entry.edits={};
      }
    }
    if(!parts.length)delete entry.conflict;
  }
  function cancelEntry(i) {
    removal=undefined;
    const group=new Set(undoGroup(i));
    entries=entries.filter((_,n)=>!group.has(n));
    confirmUndo=null;render();
  }
  function snapshotFrom(reply) {
    if(typeof reply?.version!=='string' || !reply.pages || typeof reply.pages!=='object' || Array.isArray(reply.pages) ||
       Object.values(reply.pages).some(text=>text!==null && typeof text!=='string'))throw Error('Incomplete snapshot');
    return reply;
  }
  const readAgain=async()=>snapshotFrom(await host.reload());
  function acceptSave(current) {
    if(host.kind==='review' && current.version!==base.version){
      previous=base;versionNumber=current.versionNumber??(Number(current.version)||versionNumber+1);
    }
    rememberPlace(current.version);
    recovery=undefined;removal=undefined;base=current;entries=[];saveError=null;drawer='';
  }
  async function save(){
    if(locked()||entries.some(e=>e.error||e.conflict))return;
    busy=true;render();
    const actions=entries.flatMap(e=>e.actions), changed=changedPages(originalPages(),pages);
    try {
      const reply=await host.save({base:{...base,pages:originalPages()},actions,pages:changed});
      if(reply.status==='stale' && reply.current?.pages) {stale=snapshotFrom(reply.current);stalePaths=reply.changedPaths??pathsChanged(base.pages,stale.pages);notice='';}
      else if(reply.status==='saved' && reply.current?.pages){const current=snapshotFrom(reply.current);
        if(!Object.entries(changed).every(([p,text])=>current.pages[p]===text))throw Error('Unconfirmed pages');
        const paths=Object.keys(changed);
        acceptSave(current);notice=T('Saved: {0}',(paths.length?paths:[...new Set(actions.map(a=>pathOf(a.workflow)))]).join(', '));}
      else if(reply.status==='refused'){
        const a=actions[reply.actionIndex];
        const message=host.kind==='review' && reply.reason ? reply.reason : refusalText(reply.kind,a,T);
        saveError={action:a,message};notice=[reply.path,message].filter(Boolean).join(' · ');drawer='changes';
        if(a?.stage && models[a.workflow]?.allSteps.some(s=>s.id===a.stage)){workflow=a.workflow;panel={t:'step',s:a.stage};}
      }else throw Error();
    } catch {uncertain=true;unknownPaths=Object.keys(changed);notice='';}
    finally{busy=false;render();}
  }
  doc.addEventListener('input',e=>{
    if(e.target.dataset.text && !locked()){
      changeText(e.target.dataset.text,e.target.value,false,true);return;
    }
    const kind=e.target.dataset.field;
    if(kind==='if')$('[data-act=clear-if]').hidden=!e.target.value.trim();
    if(removal && e.target.closest('.side')){
      removal=undefined;$('.step-undo')?.remove();
    }
    if(e.target.hasAttribute('data-rounds') && !locked()){
      add(T('Try again up to'),[action('rounds',{rounds:e.target.value})],workflow+'/'+panel.s+'/rounds',true);return;
    }
    if(e.target.hasAttribute('data-give') && !locked()){
      const step=flow.allSteps.find(s=>s.id===panel.s);
      const values={...step.with,[e.target.dataset.give]:e.target.value};
      add(T('Hands to another workflow'),[action('link',{to:step.calls,wait:step.wait,on:step['on-result'],with:values})],workflow+'/'+panel.s+'/with',true);return;
    }
    if(['name','result'].includes(e.target.id)){
      const key=formKey(e.target.id);
      if(e.target.value)formDrafts[key]=e.target.value;else delete formDrafts[key];
      store();return;
    }
    if(e.target.hasAttribute('data-when') && !locked()){
      const skills=skillList();skills[Number(e.target.dataset.when)].if=e.target.value;
      setSkills(skills,true);return;
    }
    if(e.target.dataset.new){panel[e.target.dataset.new]=e.target.value;if(panel.title||panel.first)formDrafts.new={...panel};else delete formDrafts.new;store();$('#new-path').textContent=T('Will be saved as {0}',pathOf(workflowId(panel.title||'')));return;}
    if(e.target.dataset.io && !locked()){
      const k=e.target.dataset.io,raw=e.target.value;
      const key=workflow+'/'+panel?.s+'/'+k;
      add(T({carries:'What a card must bring',results:'Results it can end with',handsBack:'What it leaves'}[k]),[{kind:'io',workflow,[k]:k==='handsBack'?raw:raw.split(',').map(x=>x.trim()).filter(Boolean)}],key,true);
      const stored=entries.findLast(e=>e.key===key);if(stored)stored.raw=raw;store();return;
    }
    if(kind==='if' && !locked() && !e.target.value.trim() && flow.allSteps.find(s=>s.id===panel.s)?.if){
      const prior={key:formKey('undo'),before:entries.slice(),part:'if'};
      add(T('Runs only if'),[action('if',{})],formKey('if'),true);
      removal=prior;
      render();$('[data-field=if]')?.focus();return;
    }
    if(kind && !locked())add(T({describe:'What it does',how:'How it is done',title:'Name',if:'Runs only if','workflow-title':'Workflow name',purpose:'What it is for'}[kind]),[action(kind,{text:kind==='if' && !e.target.value.trim()?undefined:e.target.value})],workflow+'/'+panel.s+'/'+kind,true);
  });
  doc.addEventListener('change',e=>{
    const el=e.target;
    if(el.hasAttribute('data-repair') && el.value && !locked()){
      const entry=entries[Number(el.dataset.repair)];
      entry.actions=entry.actions.map(a=>a.kind==='result' && a.label===entry.conflict.label ? {...a,label:el.value}:a);
      delete entry.conflict;render();return;
    }
    if(el.id==='jump'){jumpText(el.value);return;}
    if(el.id==='flow'){workflow=el.value;panel=null;render();return;}
    if(locked()||!panel)return;
    if(el.name==='kind'){panel.back=el.value==='back';render();$('.part-card input:checked')?.focus();return;}
    if(el.id==='dest'){panel.dest=el.value;store();return;}
    if(['source','end-link','step-link'].includes(el.id)){
      const dest=el.value;
      if(dest==='+new'){panel={t:'new',title:'',first:'',attach:{workflow,stage:panel.s,end:el.id==='end-link'}};render();return;}
      if(el.id==='source' && dest){const [f,stage]=dest.split('/');add(T('Connect a step of another workflow'),[{kind:'link',workflow:f,stage,to:workflow,wait:false}]);}
      if(el.id==='end-link' && dest)endLink(workflow,dest);
      if(el.id==='step-link'){
        if(dest)linkTo(workflow,panel.s,dest);
        else removePart(()=>linkTo(workflow,panel.s,''));
      }
      return;
    }
    if(el.id==='wait'){
      const step=flow.allSteps.find(s=>s.id===panel.s), wait=el.checked;
      add(T('Hands to another workflow'),[action('link',{to:step.calls,wait,on:wait?step['on-result']:undefined})]);return;
    }
    if(el.hasAttribute('data-back')){
      if(el.value)setReturn(el.value);else removePart(()=>setReturn(''));
      return;
    }
    if(el.hasAttribute('data-limit') && el.value)add(T('When it goes wrong'),[action('on-limit',{value:el.value})],workflow+'/'+panel.s+'/on-limit');
    if(el.hasAttribute('data-gate'))removePart(()=>add(T('Gate: wait for your decision'),[action('gate',{on:el.checked})],workflow+'/'+panel.s+'/gate'));
    if(el.dataset.result && el.value)add(el.dataset.result,[action('result',{label:el.dataset.result,to:target(el.value)})],workflow+'/'+panel.s+'/result/'+el.dataset.result);
  });
  doc.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.isComposing)return;
    if(event.key==='Escape'){
      if(confirmDiscard)confirmDiscard=false;else if(confirmUndo!=null)confirmUndo=null;else if(more)more=false;
      else if(panel?.t==='step' && panel.part && !drawer && !feedbackOpen){
        event.preventDefault();togglePart(panel.part);return;
      }
      else if(drawer)drawer='';else if(feedbackOpen)feedbackOpen=false;else if(panel?.wide){event.preventDefault();backText();return;}
      else if(panel?.t==='step'){event.preventDefault();closeStep();return;}
      else if(panel)panel=null;else return;
      event.preventDefault();render();return;
    }
    if(event.key==='Enter' && event.target.tagName==='INPUT' && !locked()){
      const act=event.target.id==='name'?'insert':event.target.id==='result'?'route':event.target.dataset.new?'create':null;
      if(act){event.preventDefault();doc.querySelector('[data-act="'+act+'"]')?.click();}
      else if(event.target.dataset.field || event.target.dataset.io || event.target.hasAttribute('data-rounds')){event.preventDefault();event.target.blur();}
    }
  });
  doc.addEventListener('click',async event=>{
    const b=event.target.closest('[data-act]');
    if(panel?.part && event.target.closest('.mid') && !event.target.closest('.part-card,.step-menu,[data-act=part],[data-act=dismiss],[data-act=badge]')){
      panel.part='';
      if(!b){
        // A click in the text field must keep its selection and the current composition.
        if(event.target.matches('textarea[data-text]')){render(true);return;}
        render();return;
      }
      $('.part-card')?.remove();
      $('.step-menu')?.remove();
    }
    if(!b||b.disabled)return;
    const {act,arg}=b.dataset;
    if(act==='sources'){panel={t:'start'};render();return;}
    if(act==='badge'){togglePart(arg,true);return;}
    if(act==='dismiss'){togglePart(panel.part);return;}
    if(act==='visit' || act==='step'){visit(arg,b);return;}
    if(act==='close' && panel?.t==='step'){closeStep();return;}
    if(act==='read' && panel.wide && sectionFor(panel.wide.key)===arg){backText();return;}
    if(act==='read' || act==='jump-text'){
      const key=arg==='how'?writing(flow.allSteps.find(s=>s.id===panel.s)).document.rows[4].key:arg;
      jumpText(key,act==='read'?b:null);return;
    }
    if(act==='back-text'){backText();return;}
    if((act==='edit-text'||act==='edit-prose') && !locked()){
      if(b.classList.contains('prose') && win.getSelection()?.toString())return;
      Object.assign(panel.wide,{edit:arg,key:arg,focus:true});render();return;
    }
    if(act==='revert-text' && !locked()){changeText(arg,'',true);return;}
    if(act==='recover-text' && !locked()){changeText(arg,recovery.value);return;}
    if(act==='part' && panel?.t==='step'){togglePart(arg);return;}
    if(act==='more'){more=!more;render();return;}
    more=false;
    if(act==='download' && flow){const url=URL.createObjectURL(new Blob([pages[flow.path]],{type:'text/markdown'}));const link=element.ownerDocument.createElement('a');link.href=url;link.download=workflow+'-README.md';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
    if(act==='issue'){const issue=issues[Number(arg)];if(issue){selectPlace(issue.workflow,issue.s);if(panel?.t==='step'){if(issue.part==='how'){drawer='';jumpText(writing(flow.allSteps.find(s=>s.id===panel.s)).document.rows[4].key);return;}panel.part=issue.part;}drawer='';render();if(issue.field)$(issue.field)?.focus();}return;}
    if(act==='place'){const c=changes[Number(arg)];if(c.kind==='deleted'){workflow=c.workflow;const old=workflowOf(previous.pages,c.workflow);panel={t:'deleted',title:c.title,body:old.allSteps.find(s=>s.id===c.stage)?.how??''};}else{selectPlace(c.workflow,c.stage);return;}}
    else if(act==='feedback'){feedbackOpen=!feedbackOpen;composer=feedbackOpen;}
    else if(act==='changes'||act==='problems'||act==='since') drawer=drawer===act?'':act;
    else if(act==='all'){workflow=null;panel=null;}
    else if(act==='flow'){workflow=arg;panel=null;}
    else if(act==='goto'){const [f,s]=arg.split('/');selectPlace(f,s);return;}
    else if(act==='cards'||act==='start'||act==='end'||act==='workflow'){panel={t:act,s:arg};}
    else if(act==='close'){panel=null;}
    else if(busy)return;
    else if(act==='compose'){composer=true;feedbackOpen=phone();render();doc.querySelector('.compose textarea')?.focus();return;}
    else if(act==='restore' && offered){
      const saved=offered;offered=null;entries=saved.entries;formDrafts=saved.formDrafts??{};feedbackDraft=saved.feedbackDraft;composer=!!feedbackDraft;workflow=saved.workflow;panel=saved.panel;
      if(!equal(saved.base.pages,base.pages) || saved.base.version!==base.version){stale=base;base=saved.base;versionNumber=versionOf(base);}
      uncertain=!stale && saved.uncertain;render();return;
    }
    else if(act==='discard-local' && offered){
      if(!offered.confirm){offered.confirm=true;b.textContent=zh?'確認放棄草稿':'Confirm discard';return;}
      offered=null;render();return;
    }
    else if(act==='discard-all'){confirmDiscard=true;render();return;}
    else if(act==='cancel-discard'){confirmDiscard=false;render();return;}
    else if(act==='confirm-discard'){
      if(!confirmDiscard)return;
      busy=true;render();
      try{
        if(uncertain)base=await readAgain();else if(stale)base=stale;
        versionNumber=versionOf(base);
        recovery=undefined;removal=undefined;entries=[];formDrafts={};pickerStates.clear();uncertain=false;stale=null;saveError=null;notice='';drawer='';confirmUndo=null;
      }catch{notice=T('The pages could not be read. Your edits are kept.');}
      finally{confirmDiscard=false;busy=false;render();}return;
    }
    else if(act==='save'){await save();return;}
    else if(act==='continue' && stale){
      removal=undefined;
      const pending=entries.map(entry=>({...entry}));
      const rebased=carry(base.pages,stale.pages,pending.flatMap(e=>e.actions));
      let at=0;
      entries=pending.map(e=>{
        const group=rebased.slice(at,at+=e.actions.length);
        const [first]=group;
        if(first.source!==undefined)return {...e,actions:[first.action],source:first.source,edits:{},conflict:first.conflict};
        return {...e,conflict:group.find(r=>r.conflict)?.conflict};
      });
      base=stale;versionNumber=versionOf(base);stale=null;drawer='changes';notice='';
      if(feedbackDraft && feedbackDraft.version!==base.version){
        feedbackDraft={...feedbackDraft,version:base.version};
        notice=T('Your feedback will go to the new version.');
      }
      render();return;
    }
    else if(act==='reread'){
      busy=true;render();
      try{const current=await readAgain();
        if(entries.length && pathsChanged(base.pages,current.pages).length){stale=current;stalePaths=pathsChanged(base.pages,current.pages);}
        else {base=current;versionNumber=versionOf(base);}
        notice='';
      }catch{notice=T('The pages could not be read. Your edits are kept.');}
      finally{busy=false;render();}return;
    }
    else if(act==='reload'){
      busy=true;
      try{
        const latest=await readAgain(), changed=changedPages(originalPages(),pages);
        const confirmed=Object.entries(changed).every(([p,t])=>latest.pages[p]===t);
        if(confirmed)acceptSave(latest);
        else if(pathsChanged(base.pages,latest.pages).length){stale=latest;stalePaths=pathsChanged(base.pages,latest.pages);}
        else {base=latest;versionNumber=versionOf(base);}
        uncertain=false;
        notice=confirmed?T('Saved: {0}',Object.keys(changed).join(', ')||unknownPaths.join(', ')):'';
      }catch{notice=T('The pages could not be read. Your edits are kept.');}
      finally{busy=false;render();}return;
    }
    else if(locked())return;
    else if(act==='new' && canMake){panel={...formDrafts.new,t:'new',title:formDrafts.new?.title??'',first:formDrafts.new?.first??''};}
    else if(act==='create' && canMake){
      const title=panel.title.trim(),first=panel.first.trim();
      if(!title || !first || /^(?:start|end|done)$/i.test(first) || Object.values(models).some(w=>w.title.toLowerCase()===title.toLowerCase())){
        $('.state').textContent=T(!title?'Give the workflow a name.':!first?'Give the step a name.':/^(?:start|end|done)$/i.test(first)?'Every workflow already uses this name.':'Another workflow has this name.');return;
      }
      delete formDrafts.new;
      const attach=panel.attach, f=workflowId(title), stage=freeId(first,['done']);
      workflow=f;panel={t:'step',s:stage};
      add(T('New workflow “{0}”',title),[{kind:'make',workflow:f,stage,title,firstTitle:first},{kind:'io',workflow:f,from:['person'],results:['done']}]);
      if(attach){workflow=attach.workflow;if(attach.end)endLink(workflow,f);else{panel={t:'step',s:attach.stage};linkTo(workflow,attach.stage,f);}}return;
    }
    else if(act==='person'||act==='unsource'){
      if(arg && arg!=='person'){const [f,stage]=arg.split('/');add(T('Who opens a card here'),[{kind:'unlink',workflow:f,stage}]);}
      else {
        const from=cardOpeners(flow);
        add(T('Who opens a card here'),[{kind:'openers',workflow,from:act==='person'?[...from,'person']:from.filter(v=>v!=='person')}]);
      }
      return;
    }
    else if((act==='mine'||act==='theirs') && entries[Number(arg)].conflict?.parts)resolvePart(Number(arg),act==='mine');
    else if(act==='mine'){delete entries[Number(arg)].conflict;}
    else if(act==='undo'){confirmUndo=Number(arg);}
    else if(act==='drop'){cancelEntry(confirmUndo);return;}
    else if(act==='keep'){confirmUndo=null;}
    else if(act==='plus'||act==='del')panel={t:act==='plus'?'add':'del',s:arg,after:arg};
    else if(act==='restore-part' && removal?.key===formKey('undo')){
      entries=removal.before;panel.part=removal.part;removal=undefined;render();$('.part-card button')?.focus();return;
    }else if(act==='clear-if'){
      removePart(()=>add(T('Runs only if'),[action('if',{})],formKey('if')));return;
    }else if(act==='no-loop'){
      removePart(()=>setReturn(''));return;
    }else if(act==='unlink'){
      removePart(()=>linkTo(workflow,panel.s,''));return;
    }else if(act==='ask'){
      add(T('Gate: wait for your decision'),[action('gate',{on:true})],formKey('gate'));return;
    }else if(act==='unskill'){
      const skills=skillList();skills.splice(Number(arg),1);removePart(()=>setSkills(skills));return;
    }else if(act==='insert'){
      const title=$('#name').value.trim();if(!title){notice=T('Give the step a name.');$('.state').textContent=notice;return;}
      const stage=freeId(title,flow.stages.map(s=>s.name));
      const after=panel.s, source=flow.allSteps.find(s=>s.id===after);
      const reach=[...doc.querySelectorAll('[data-reach]:checked')].map(el=>source.results[Number(el.dataset.reach)]);
      if(source.results.length && !reach.length){$('.state').textContent=T('Pick at least one result. Otherwise no card reaches this step.');return;}
      const actions=[{kind:'stage',workflow,stage,after},{kind:'title',workflow,stage,text:title},...reach.map(r=>({kind:'result',workflow,stage:after,label:r.name,to:stage}))];
      delete formDrafts[formKey('name')];
      panel={t:'step',s:stage}; add(T('Added step “{0}”',title),actions);return;
    }else if(act==='delete'){
      const i=flow.steps.findIndex(s=>s.id===panel.s);
      const routes={['order:'+flow.steps[i-1].id]:flow.steps[i+1]?.id??flow.terminal};
      for(const el of doc.querySelectorAll('[data-route-key]')){if(!el.value){$('.state').textContent=T('Choose every line first.');return;}routes[el.dataset.routeKey]=target(el.value);}
      if($('#hand') && !$('#hand').value){$('.state').textContent=T('Choose every line first.');return;}
      const a=action('delete',{routes,hand:$('#hand')?.value==='-'?null:$('#hand')?.value??null});
      panel=null;add(T('Deleted step “{0}”',a.stage),[a]);return;
    }else if(act==='route'||act==='unroute'){
      const label=act==='route'?$('#result').value.trim():arg;if(!label)return;
      if(act==='unroute'){removePart(()=>add(label,[action('result',{label,to:null})]));return;}
      const to=target($('#dest').value);
      entries=entries.filter(e=>!(e.error && e.part==='result' && e.actions[0].kind==='result' && e.actions[0].workflow===workflow && e.actions[0].stage===panel.s));
      add(label,[action('result',{label,to})]);
      if(!entries.some(e=>e.error)){
        delete formDrafts[formKey('result')];panel.part=undefined;delete panel.dest;render();
      }
      return;
    }
    render();
  });
  derive();
  const place=savedPlace();
  if(place){
    workflow=place.workflow;
    panel=place.stage?{t:'step',s:place.stage}:place.panel?{t:place.panel}:null;
  }else if(flow && !phone() && flow.steps.length)panel={t:'step',s:flow.steps[0].id};
  const resize=()=>{
    if($('.flows'))layoutMap();
    else render(doc.activeElement?.matches('input,textarea'));
  };
  win.addEventListener('resize',resize);
  if(place?.section){
    const stage=models[workflow].allSteps.find(s=>s.id===panel.s);
    const index=writing(stage).document.rows.findIndex(r=>r.key===place.section);
    if(index>=0){
      jumpText(place.section);

    }else render();
  }else render();
  if(host.loadSkills) element.ownerDocument.defaultView.requestAnimationFrame(()=>setTimeout(async()=>{
    if(destroyed)return;
    try{
      const result=await host.loadSkills();
      if(destroyed)return;
      catalog=result;
      doc.querySelectorAll('[data-skill-note]').forEach(node=>{node.textContent=noteText(node.dataset.skillNote);});
    }catch{/* Continue with workflow names and typed skills. */}
    finally {loadingSkills=false;if(!destroyed && refreshPicker){refreshPicker();revealPart();}}
  },0));
  return {openStep:selectPlace,pending:()=>!!(offered || entries.length || Object.keys(formDrafts).length || [...pickerStates.values()].some(s=>s.paste || s.file) || feedbackDraft || busy || sending),destroy(){popupSize.disconnect();observer.disconnect();store();destroyed=true;theme.removeEventListener('change',color);win.removeEventListener('resize',resize);frame.remove();}};
}

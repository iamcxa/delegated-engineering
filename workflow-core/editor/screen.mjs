import {comparePages} from './compare.mjs';
import css from './editor.css';
import {canvas} from './canvas.mjs';
import {ZH} from './words.mjs';
import {pathOf, workflowOf, carry} from './pages.mjs';
import {batch, changedPages} from '../writer/actions.mjs';
import {problems} from '../writer/problems.mjs';

const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const options = (items, current) => items.map(([key,label]) => `<option value="${esc(key)}" ${key === current ? 'selected' : ''}>${esc(label)}</option>`).join('');
const button = (act, label, arg = '', disabled = false, style = '') => `<button class="btn ${style}" data-act="${act}" data-arg="${esc(arg)}" ${disabled ? 'disabled' : ''}>${esc(label)}</button>`;
const optionList = values => values.map(v => [v,v]);
const printable = value => JSON.stringify(value, (_,v)=>typeof v==='bigint'?String(v):v);
const equal = (a,b) => printable(a) === printable(b);

export function mountWorkflowEditor(element, host) {
  const frame = element.ownerDocument.createElement('iframe');
  frame.title = 'Workflow editor';
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.style.cssText = 'width:100%;height:100%;border:0;display:block;flex:1';
  element.replaceChildren(frame);
  const doc = frame.contentDocument, win = frame.contentWindow;
  const style = doc.createElement('style'); style.textContent = css; doc.head.append(style);
  doc.body.innerHTML = '<div class="app"><div class="body"><main class="main"><header></header><div class="state" role="status"></div><div class="mid"><div class="cv"></div><aside class="side"></aside></div><footer></footer></main><aside class="fbcol"></aside></div></div>';
  const $ = q => doc.querySelector(q);
  const phone = () => win.innerWidth < 760;
  const zh = host.kind === 'paseo' && /^zh/i.test(host.language);
  const T = (key,...args) => (zh ? ZH[key] ?? key : key).replace(/\{(\d+)\}/g, (_,i) => args[i]);
  doc.documentElement.lang = zh ? 'zh-Hant' : 'en';
  const theme = win.matchMedia('(prefers-color-scheme: dark)');
  const color = () => {doc.documentElement.className = (host.kind === 'review' ? 'review ' : 'de ') + (theme.matches ? 'dark' : 'light');};
  color(); theme.addEventListener('change',color);
  let base = host.snapshot, entries = [], workflow = host.initialWorkflow ?? Object.keys(base.pages)[0]?.split('/')[1],
    panel = null, drawer = '', busy = false, stale, uncertain = false, notice = '', destroyed = false, confirmUndo;
  const draftKey = (host.canEdit || host.onFeedback) && host.draftKey ? 'de.workflow.draft.1.' + host.kind + '.' + host.draftKey : null;
  let offered, storageError = '';
  try { if(draftKey) offered=JSON.parse(element.ownerDocument.defaultView.localStorage.getItem(draftKey)); }
  catch { storageError='The local draft could not be read.'; }
  const store = () => {
    if(!draftKey || offered)return;
    try {
      const storage=element.ownerDocument.defaultView.localStorage;
      if(entries.length || feedbackDraft)storage.setItem(draftKey,JSON.stringify({base,entries,feedbackDraft,workflow,panel,uncertain}));
      else storage.removeItem(draftKey);
      storageError='';
    }catch{storageError=zh?'無法保留本機草稿，請先不要關閉。':'Local storage is unavailable. Keep this editor open.';}
  };
  let versionNumber=host.versionNumber ?? Number(base.version), composer=false;
  let previous = host.previous, feedbackDraft, sending = false, changes = [], feedbackOpen = false, more = false;
  const comments = [...(host.feedback ?? [])];
  const selectPlace = (f,s) => {
    if (!models[f] || (s && !['@start','@end','@wf'].includes(s) && !models[f].steps.some(step=>step.id===s))) return false;
    workflow = f;
    panel = !s ? null : s.startsWith('@') ? {t:({'@wf':'workflow','@start':'start','@end':'end'})[s]} : {t:'step',s};
    feedbackOpen=false;render();return true;
  };
  let pages, issues, flow, models, unreadable;
  const locked = () => !!offered || busy || !!stale || uncertain || !host.canEdit;
  const stepName = id => id === 'end' ? T('End') : flow?.steps.find(s => s.id === id)?.title || id;
  const targets = excluded => [...(flow?.steps ?? []).filter(s => s.id !== excluded).map(s => [s.id,s.title]), ...(flow?.terminal ? [['end',T('End')]] : [])];
  const flag = id => entries.some(({actions}) => actions.some(a => a.workflow === workflow && a.stage === id)) ? 'Edited, not saved' : '';
  function derive() {
    changes = previous ? comparePages(previous.pages,base.pages) : [];
    pages = {...base.pages};
    for (const e of entries) {
      e.error = '';
      if (e.conflict) continue;
      try { Object.assign(pages,batch({pages,actions:e.actions}).pages); } catch (err) { e.error = err.message; }
    }
    models = {}; unreadable = [];
    for (const [path,text] of Object.entries(pages)) {
      if (text == null) continue;
      const name = path.split('/')[1];
      try { models[name] = workflowOf(pages,name,host.runMarks?.[name]); } catch { unreadable.push(path); }
    }
    flow = models[workflow];
    issues = flow ? problems(pages,workflow).map(p => ({s:p.stage, text:[p.code,p.target,p.result].filter(Boolean).join(' · ')})) : [];
    for (const s of flow?.steps ?? []) {
      for (const r of s.results) if (!r.to) issues.push({s:s.id,text:T('No line says where “{0}” goes.',r.name)});
      s.difference = changes.find(c=>c.workflow===workflow && c.stage===s.id);
      s.feedbackCount = comments.filter(f => f.workflow === workflow && f.version === base.version && f.stage === s.id).length;
    }
  }
  function add(label, actions, key, typing = false) {
    if (locked()) return;
    const e = { label, actions, key };
    const i = key ? entries.findIndex(item => item.key === key && !item.conflict) : -1;
    if (i >= 0) entries[i] = e; else entries.push(e);
    notice = ''; render(typing);
  }
  const field = (kind,label,value,long = false) => {
    const e = entries.findLast(e => e.key === workflow+'/'+panel?.s+'/'+kind);
    const current = e?.actions[0]?.text ?? value;
    return `<label class="field"><span class="lab">${esc(T(label))}</span>${long ? `<textarea rows="${kind === 'how' ? 5 : 2}" data-field="${kind}">${esc(current)}</textarea>` : `<input data-field="${kind}" value="${esc(current)}">`}</label>`;
  };
  function panelHtml() {
    if (!panel || !flow) return '';
    const s = flow.steps.find(s => s.id === panel.s), head = (title, sub='') => `<div class="phead"><div class="row"><h2 class="grow">${esc(title)}</h2>${button('close',T('Close'))}</div><span class="dim">${esc(sub)}</span></div>`;
    const section = (title,body) => `<div class="sec"><div class="lab">${esc(T(title))}</div>${body}</div>`;
    if(panel.t==='cards' && s) return head(s.title,T('Show the card')) + (host.runMarks?.[workflow]?.[s.id]?.cards??[]).map(c=>section(c.title||c.slug,esc(c.slug)+' · '+esc(c.blocked ? (zh?'卡住':'Blocked') : (zh?'進行中':'In progress')))).join('');
    if(panel.t==='deleted')return head(panel.title,'Deleted')+section('How it is done',esc(panel.body));
    if (panel.t === 'start') return head(T('Start')) + section('Who opens a card here',esc(flow.from.join(', '))) + section('What a card must bring',esc(flow['input-carries']?.join(', ')));
    if (panel.t === 'end') return head(T('End')) + section('How a card finishes',esc(typeof flow.end === 'object' ? JSON.stringify(flow.end,null,2) : flow.end || flow.terminal)) + section('Results it can end with',esc(flow.results.join(', ')));
    if (panel.t === 'workflow') return head(flow.title) + section('What it is for',esc(flow.description)) + section('Start',esc(flow.path));
    if (!s) return '';
    const i = flow.steps.indexOf(s), next = flow.steps[i+1];
    if (panel.t === 'add') return head(T('Add a step'), T('Between {0} and {1}',s.title,next?.title ?? T('End'))) +
      `<label class="field">${T('Name')}<input id="name"></label>` + section('Which results lead to the new step?',s.results.map((r,j) => `<label class="check"><input type="checkbox" data-reach="${j}" ${r.to === (next?.id ?? 'end') ? 'checked' : ''}>${esc(r.name)}</label>`).join('')) + button('insert',T('Add'));
    if (panel.t === 'del') {
      const incoming = flow.steps.flatMap(x => x.results.filter(r => !r.implied && r.key && r.to === s.id).map(r => ({...r, source:x.title})));
      const mentions = flow.steps.filter(x => x.id !== s.id && (x.how.includes(s.id) || x.what.includes(s.id)));
      return head(T('Delete “{0}”?',s.title)) + section('Choose where each result goes instead.',incoming.map(r => `<label class="field">${esc(r.source)} · ${esc(r.name)}<select data-route-key="${esc(r.key)}">${options([['',T('Choose a step')],...targets(s.id)],'')}</select></label>`).join('') || esc(T('Nothing leads here by name. The card goes on to {0}.', next?.title ?? T('End')))) +
        (s.calls ? section(T('{0} gets its cards from this step. Who hands to it instead?',s.calls),`<select id="hand">${options([['',T('Choose')],['-',T('None: it gets no cards from here')],...flow.steps.filter(x=>x.id!==s.id&&!x.calls).map(x=>[x.id,x.title])],'')}</select>`) : '') +
        (mentions.length ? `<p class="warnrow">${zh?'這些步驟的文字仍提到它':'These steps still mention it'} · ${esc(mentions.map(x=>x.title).join(', '))}</p>` : '') + button('delete',T('Delete step'),' ',false,'dang');
    }
    const fb = host.kind==='review' && host.onFeedback ? button('compose','Give feedback on this step') : '';
    if(!host.canEdit) return head(s.title,T('Step {0}',i+1))+fb+
      section('What it does',esc(s.what||'—'))+section('How it is done','<div style="white-space:pre-wrap">'+esc(s.how)+'</div>')+
      section('Skills',esc((s.skills??[]).map(k=>typeof k==='string'?k:k.skill+' · '+(k.if??T('always'))).join(', ')||'—'))+
      section('Hands to another workflow',esc(models[s.calls]?.title??s.calls??T('Not handed over')))+section('Who does it (set by Spacedock)',esc(s.calls??T('The worker already on this card')))+
      section('Where results go',s.results.map(r=>esc(r.name)+' → '+esc(stepName(r.to))).join('<br>')||T('No stated results. The card goes to the next step.'))+
      section('When it goes wrong',esc([s['feedback-to'],s.rounds,s['on-limit']].filter(Boolean).join(' · ')||'—'));
    return head(s.title,T('Step {0}',i+1)) + fb + `<fieldset style="border:0;padding:0;margin:0" ${locked()?'disabled':''}>` +
      (s.cards?button('cards',T('Show the card'),s.id):'') + field('title','Name',s.title) + field('describe','What it does',s.what,true) + field('how','How it is done',s.how,true) +
      section('Skills',(s.skills??[]).map((k,i)=>`<div class="skill"><div class="row"><b class="grow">${esc(typeof k==='string'?k:k.skill)}</b>${button('unskill','×',i,false,'x')}</div><label class="field">${T('When to use it')}<input data-when="${i}" placeholder="${T('always')}" value="${esc(k.if)}"></label></div>`).join('')+`<div class="row"><input class="mini" id="skill" aria-label="${T('Skill name')}" placeholder="${T('Skill name')}">${button('skill',T('Add'))}</div>`) +
      section('Hands to another workflow',esc(models[s.calls]?.title ?? s.calls ?? T('Not handed over'))) +
      section('Who does it (set by Spacedock)',esc(s.calls ? T('{0}, through its own steps',s.calls) : T('The worker already on this card'))) +
      section('Where results go',s.results.map(r=>`<label class="row res"><span class="grow">${esc(r.name)}</span>→<select data-result="${esc(r.name)}">${options([['',T('Choose a step')],...targets(s.id)],r.to)}</select>${button('unroute','×',r.name)}</label>`).join('') +
        `<div class="row wrap"><input class="mini" id="result" aria-label="${T('Result name')}" placeholder="${T('Result name')}"><select id="dest" aria-label="${T('Choose a step')}">${options(targets(s.id),next?.id??'end')}</select>${button('route',T('Add a result'),'',false,'s')}</div>`) +
      section('',`<label class="check"><input type="checkbox" data-gate ${s.gate?'checked':''}>${T('Ask me before the card goes on')}</label>`) +
      section('When it goes wrong', `<label>${T('Try again up to')} <input type="number" min="1" data-rounds value="${esc(s.rounds??'')}" ${!s['feedback-to']?'disabled':''}></label> <label>${T('times, then')} <select data-limit ${!s['feedback-to']?'disabled':''}>${options([['ask',T('ask me')],['rethink',T('think again from the start')],['close-rejected',T('stop the card')]],s['on-limit']||'ask')}</select></label>`) +
      button('del',T('Delete step'),s.id,!i||!!s.cards,'dang') + '</fieldset>';
  }
  function render(typing=false) {
    if (destroyed) return;
    store();derive();
    const selected = flow?.steps.find(s=>s.id===panel?.s);
    $('header').innerHTML = `<div class="row">${button('all',T('All workflows'))}${flow ? `<select class="big" id="flow">${options(Object.entries(models).map(([id,model])=>[id,model.title]),workflow)}</select>${button('workflow',T('Edit workflow'))}` : ''}</div>`;
    if(phone() && flow){
      $('header').innerHTML=`<div class="row"><select id="flow">${options(Object.entries(models).map(([id,model])=>[id,model.title]),workflow)}</select>${button('more',T('More'))}</div>`+
        (more?`<div class="sheet">${button('more',T('Close'))}${button('all',T('All workflows'))}${button('workflow',T('Workflow details'))}${host.kind==='review'?button('feedback','Feedback')+button('download','Download this workflow'):''}</div>`:'');
    }
    const changed = Object.keys(changedPages(base.pages,pages));
    $('.state').innerHTML = `<span class="grow">${esc(notice || (stale ? T('the file changed on disk. Your changes are kept: {0}.',entries.length) : uncertain ? T('the file could not be written. Your changes are kept: {0}.',entries.length) : [host.canEdit?T('Editing'):(zh?'唯讀':'Read-only'), host.kind==='review' ? (host.canEdit?'based on version '+(versionNumber||base.version)+' · everyone with the link sees the version you save':'version '+(versionNumber||base.version)+' · you do not have edit access') : flow && host.canEdit && T('saves to {0}',changed.join(', ')||flow.path)].filter(Boolean).join(' · ')))}</span>${stale ? button('continue',T('Continue on the new file')) : uncertain ? button('reload',T('Try again')) : ''}`;
    if (offered) $('.state').innerHTML = esc(zh?'這個專案有一份本機草稿。':'There is a local draft for this project.') + button('restore',zh?'接續草稿':'Resume draft') + button('discard-local',T('Drop'));
    if (storageError) $('.state').append(doc.createTextNode(storageError));
    $('.cv').innerHTML = flow ? canvas({flow:()=>flow,phone,innerWidth:win.innerWidth,locked,stepName,T,esc,S:{panel},host:{runs:host.kind==='paseo',feedback:host.kind==='review'},issues,flag,titleOf:f=>models[f]?.title??f}) : `<div class="flows">${Object.keys(models).map(f=>button('flow',models[f].title,f,false,'fcard')).join('') || esc(T('No workflows in this project'))}</div>${unreadable.map(p=>`<p>${T('This page cannot be read')} · ${esc(p)}</p>`).join('')}`;
    const side = $('.side');
    if (!typing) {const pos=side.scrollTop;side.innerHTML=panelHtml();side.scrollTop=pos;}
    side.hidden=!panel || !flow || !side.innerHTML;
    if (host.kind==='review') {
      $('.app').classList.toggle('fbon',feedbackOpen);

    }
    const failed = entries.some(e=>e.conflict||e.error);
    const rows = drawer==='changes' ? entries.map((e,i)=>`<div class="row"><span class="grow">${esc(e.label)} ${esc(e.error || '')}${e.conflict ? '<br>'+esc(e.conflict.reason ?? T('You and the other save both changed this. Theirs: “{0}”',printable(e.conflict.theirs))) + '<br>'+esc(JSON.stringify(e.actions)) : ''}</span>${e.conflict?.choices ? `<select data-repair="${i}">${options([['',T('Choose')],...optionList(e.conflict.choices)],'')}</select>` : e.conflict && !e.conflict.reason ? button('mine',T('Keep mine'),i,busy):''}${button('undo',T(e.conflict?'Drop':'Undo'),i,busy)}</div>`).join('') : drawer==='since' ? changes.map((c,i)=>button('place',c.title+' · '+c.kind+' '+c.parts.join(', '),i)).join('') : drawer==='problems' ? issues.map(p=>`<div>${button('step',stepName(p.s)||workflow,p.s)} ${esc(p.text)}</div>`).join('') : '';
    $('footer').innerHTML = (confirmUndo != null ? `<div role="alertdialog">${T('These go too:')} ${esc(entries[confirmUndo]?.label)} ${button('drop',T('Remove them'))}${button('keep',T('Keep them'))}</div>`:'') + (rows ? '<div class="drawer">'+rows+'</div>':'') +
      `<div class="row wrap barrow">${issues.length?button('problems',T('Problems: {0}',issues.length)):'<span class="dim">'+T('No problems')+'</span>'}${entries.length?button('changes',T('Unsaved changes: {0}',entries.length)):'<span class="dim">'+T('No unsaved changes')+'</span>'}<span class="sp"></span>${previous?button('since','Changed since version '+previous.version+' · '+changes.length):''}${host.canEdit?button('save',busy?T('Saving…'):host.kind==='review'?(Number.isFinite(versionNumber)?'Save as version '+(versionNumber+1):'Save as new version'):T('Save to file'),'',!entries.length||locked()||failed||!!feedbackDraft,'pri'):''}</div>`;
    if(host.kind==='review' && flow && !phone())$('header .row').insertAdjacentHTML('beforeend',button('download','Download this workflow'));
    if (host.kind==='review' && !typing) {
      $('.fbcol').replaceChildren();
      const h=doc.createElement('h3'); h.textContent='Feedback on version '+base.version; $('.fbcol').append(h);
      if(phone())$('.fbcol').insertAdjacentHTML('beforeend',button('feedback','Back'));
      for(const f of comments.filter(f=>f.workflow===workflow && f.version===base.version)){
        const link=doc.createElement('button');link.className='fb';link.textContent=[f.stage,f.text].filter(Boolean).join(' · ');
        link.onclick=()=>selectPlace(f.workflow,f.stage);$('.fbcol').append(link);
      }
      const inPanel=host.feedbackInRoom && !phone();
      $('.fbcol').hidden=inPanel;
      if(host.onFeedback && flow && (!inPanel||composer)) {
        const label=doc.createElement('label'),input=doc.createElement('textarea'),send=doc.createElement('button');
        const address=feedbackDraft ?? {workflow,stage:selected?.id,version:base.version};
        label.textContent='About '+(address.stage??'the whole workflow');input.value=feedbackDraft?.text??'';input.disabled=sending;
        input.oninput=()=>{feedbackDraft=input.value?{...address,text:input.value}:undefined; render(true);};
        label.append(input);send.className='btn pri';send.textContent='Send feedback';send.disabled=sending;
        send.onclick=async()=>{
          if(!feedbackDraft?.text.trim()||sending)return;
          const entry=feedbackDraft;sending=true;render();
          try{await host.onFeedback(entry);comments.push(entry);feedbackDraft=undefined;}catch(error){notice=error.message;}
          finally{sending=false;render();}
        };const area=doc.createElement('div');area.className='compose';area.append(label,send);(inPanel ? $('.side .phead')??$('.side') : $('.fbcol')).append(area);
      }
    }
  }
  const target = value => value==='end'?flow.terminal:value;
  const action = (kind,extra) => ({kind,workflow,stage:panel.s,...extra});
  const skillList=()=>(flow.steps.find(s=>s.id===panel.s)?.skills??[]).map(k=>typeof k==='string'?{name:k}:{name:k.skill,if:k.if});
  const setSkills=(skills,typing=false)=>add(T('Skills'),[action('skills',{skills:skills.map(k=>k.if?{name:k.name,if:k.if}:{name:k.name})})],workflow+'/'+panel.s+'/skills',typing);
  function cancelEntry(i) {entries.splice(i,1);confirmUndo=null;render();}
  async function save(){
    if(locked()||entries.some(e=>e.error||e.conflict))return;
    busy=true;render();
    const actions=entries.flatMap(e=>e.actions), changed=changedPages(base.pages,pages);
    try {
      const reply=await host.save({base,actions,pages:changed});
      if(reply.status==='stale') {stale=reply.current;notice='';}
      else if(reply.status==='saved'){if(host.kind==='review'){previous=base;versionNumber=Number(reply.current.version)||versionNumber+1;}base=reply.current;entries=[];drawer='';notice=T('Saved: {0}',Object.keys(changed).join(', '));}
      else notice=reply.reason;
    } catch {uncertain=true;notice='';}
    finally{busy=false;render();}
  }
  doc.addEventListener('input',e=>{
    const kind=e.target.dataset.field;
    if(e.target.hasAttribute('data-when') && !locked()){
      const skills=skillList();skills[Number(e.target.dataset.when)].if=e.target.value;
      setSkills(skills,true);return;
    }
    if(kind && !locked())add(stepName(panel.s)+' · '+T({describe:'What it does',how:'How it is done',title:'Name'}[kind]),[action(kind,{text:e.target.value})],workflow+'/'+panel.s+'/'+kind,true);
  });
  doc.addEventListener('change',e=>{
    const el=e.target;
    if(el.hasAttribute('data-repair') && el.value && !locked()){
      const entry=entries[Number(el.dataset.repair)];
      entry.actions=entry.actions.map(a=>a.kind==='result' && a.label===entry.conflict.label ? {...a,label:el.value}:a);
      delete entry.conflict;render();return;
    }
    if(el.id==='flow'){workflow=el.value;panel=null;render();return;}
    if(locked()||!panel)return;
    if(el.hasAttribute('data-rounds'))add(T('Try again up to'),[action('rounds',{rounds:el.value})],workflow+'/'+panel.s+'/rounds');
    if(el.hasAttribute('data-limit'))add(T('When it goes wrong'),[action('on-limit',{value:el.value})],workflow+'/'+panel.s+'/on-limit');
    if(el.hasAttribute('data-gate'))add(T('Ask me before the card goes on'),[action('gate',{on:el.checked})],workflow+'/'+panel.s+'/gate');
    if(el.hasAttribute('data-skills'))add(T('Skills'),[action('skills',{skills:el.value.split(',').map(s=>s.trim()).filter(Boolean).map(s=>{const [name,...rest]=s.split('=');return rest.length?{name,if:rest.join('=')}:{name};})})],workflow+'/'+panel.s+'/skills');
    if(el.dataset.result && el.value)add(el.dataset.result,[action('result',{label:el.dataset.result,to:target(el.value)})]);
  });
  doc.addEventListener('click',async event=>{
    const b=event.target.closest('[data-act]');if(!b||b.disabled||busy)return;
    const {act,arg}=b.dataset;
    if(act==='more'){more=!more;render();return;}
    more=false;
    if(act==='compose'){composer=true;feedbackOpen=phone();render();doc.querySelector('.compose textarea')?.focus();return;}
    if(act==='download' && flow){const url=URL.createObjectURL(new Blob([pages[flow.path]],{type:'text/markdown'}));const link=element.ownerDocument.createElement('a');link.href=url;link.download=workflow+'-README.md';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;}
    if(act==='restore' && offered){
      const saved=offered;offered=null;entries=saved.entries;feedbackDraft=saved.feedbackDraft;workflow=saved.workflow;panel=saved.panel;
      if(!equal(saved.base.pages,base.pages) || saved.base.version!==base.version){stale=base;base=saved.base;}
      uncertain=!stale && saved.uncertain;render();return;
    }
    if(act==='discard-local' && offered){
      if(!offered.confirm){offered.confirm=true;b.textContent=zh?'確認放棄草稿':'Confirm discard';return;}
      offered=null;render();return;
    }
    if(act==='save'){await save();return;}
    if(act==='continue' && stale){
      const pending=entries.map(entry=>({...entry}));
      const rebased=carry(base.pages,stale.pages,pending.flatMap(e=>e.actions));
      let at=0;
      entries=pending.map(e=>({...e,conflict:rebased.slice(at,at+=e.actions.length).find(r=>r.conflict)?.conflict}));
      base=stale;stale=null;drawer='changes';notice='';render();return;
    }
    if(act==='reload'){busy=true;try{const latest=await host.reload(); if(Object.entries(changedPages(base.pages,pages)).every(([p,t])=>latest.pages[p]===t)){entries=[];base=latest;}else stale=latest;uncertain=false;notice='';}catch{notice=T('Try again');}finally{busy=false;render();}return;}
    if(act==='place'){const c=changes[Number(arg)];if(c.kind==='deleted'){workflow=c.workflow;const old=workflowOf(previous.pages,c.workflow);panel={t:'deleted',title:c.title,body:old.steps.find(s=>s.id===c.stage)?.how??''};}else{selectPlace(c.workflow,c.stage);return;}}
    else if(act==='feedback'){feedbackOpen=!feedbackOpen;composer=feedbackOpen;}
    else if(act==='changes'||act==='problems'||act==='since') drawer=drawer===act?'':act;
    else if(act==='all'){workflow=null;panel=null;}
    else if(act==='flow'){workflow=arg;panel=null;}
    else if(act==='cards'||act==='step'||act==='start'||act==='end'||act==='workflow'){panel={t:act,s:arg};}
    else if(act==='close'){panel=null;}
    else if(locked())return;
    else if(act==='mine'){delete entries[Number(arg)].conflict;}
    else if(act==='undo'){confirmUndo=Number(arg);}
    else if(act==='drop'){cancelEntry(confirmUndo);return;}
    else if(act==='keep'){confirmUndo=null;}
    else if(act==='plus'||act==='del')panel={t:act==='plus'?'add':'del',s:arg,after:arg};
    else if(act==='skill'||act==='unskill'){
      const skills=skillList();
      if(act==='unskill')skills.splice(Number(arg),1);else{const name=$('#skill').value.trim();if(!name || skills.some(k=>k.name===name))return;skills.push({name});}
      setSkills(skills);return;
    }else if(act==='insert'){
      const title=$('#name').value.trim();if(!title){notice=T('Give the step a name.');$('.state').textContent=notice;return;}
      const id=title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'') || 'step';
      let stage=id.length<2?'step':id, n=2;while(flow.stages.some(s=>s.name===stage))stage=id+'-'+n++;
      const after=panel.s, source=flow.steps.find(s=>s.id===after);
      const reach=[...doc.querySelectorAll('[data-reach]:checked')].map(el=>source.results[Number(el.dataset.reach)]);
      if(source.results.length && !reach.length){$('.state').textContent=T('Pick at least one result. Otherwise no card reaches this step.');return;}
      const actions=[{kind:'stage',workflow,stage,after},{kind:'title',workflow,stage,text:title},...reach.map(r=>({kind:'result',workflow,stage:after,label:r.name,to:stage}))];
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
      add(label,[action('result',{label,to:act==='route'?target($('#dest').value):null})]);return;
    }
    render();
  });
  derive(); if(flow && !phone() && flow.steps.length) panel={t:'step',s:flow.steps[0].id};
  const resize=()=>render();win.addEventListener('resize',resize);
  render();
  return {openStep:selectPlace,pending:()=>!!(offered || entries.length || feedbackDraft || busy || sending),destroy(){store();destroyed=true;theme.removeEventListener('change',color);win.removeEventListener('resize',resize);frame.remove();}};
}

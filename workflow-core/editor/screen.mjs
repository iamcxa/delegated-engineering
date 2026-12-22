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
const equal = (a,b) => JSON.stringify(a) === JSON.stringify(b);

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
  const draftKey = host.canEdit && host.draftKey ? 'de.workflow.draft.1.' + host.kind + '.' + host.draftKey : null;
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
  let previous = host.previous, feedbackDraft, sending = false, changes = [], feedbackOpen = false;
  const comments = [...(host.feedback ?? [])];
  const selectPlace = (f,s) => {
    workflow = f;
    panel = !s ? null : s.startsWith('@') ? {t:({'@wf':'workflow','@start':'start','@end':'end'})[s]} : {t:'step',s};
    feedbackOpen=false;render();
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
    if (panel.t === 'start') return head(T('Start')) + section('Who opens a card here',esc(flow.from.join(', '))) + section('What a card must bring',esc(flow['input-carries']?.join(', ')));
    if (panel.t === 'end') return head(T('End')) + section('How a card finishes',esc(typeof flow.end === 'object' ? JSON.stringify(flow.end,null,2) : flow.end || flow.terminal)) + section('Results it can end with',esc(flow.results.join(', ')));
    if (panel.t === 'workflow') return head(workflow) + section('What it is for',esc(flow.description)) + section('Start',esc(flow.path));
    if (!s) return '';
    const i = flow.steps.indexOf(s), next = flow.steps[i+1];
    if (panel.t === 'add') return head(T('Add a step'), T('Between {0} and {1}',s.title,next?.title ?? T('End'))) +
      `<label class="field">${T('Name')}<input id="name"></label>` + section('Which results lead to the new step?',s.results.map((r,j) => `<label class="check"><input type="checkbox" data-reach="${j}" ${r.to === (next?.id ?? 'end') ? 'checked' : ''}>${esc(r.name)}</label>`).join('')) + button('insert',T('Add'));
    if (panel.t === 'del') {
      const incoming = flow.steps.flatMap(x => x.results.filter(r => r.to === s.id).map(r => ({...r, source:x.title})));
      const mentions = flow.steps.filter(x => x.id !== s.id && (x.how.includes(s.id) || x.what.includes(s.id)));
      return head(T('Delete “{0}”?',s.title)) + section('Choose where each result goes instead.',incoming.map(r => `<label class="field">${esc(r.source)} · ${esc(r.name)}<select data-route-key="${esc(r.key)}">${options([['',T('Choose a step')],...targets(s.id)],'')}</select></label>`).join('') || esc(T('Nothing leads here by name. The card goes on to {0}.', next?.title ?? T('End')))) +
        (s.calls ? section(T('{0} gets its cards from this step. Who hands to it instead?',s.calls),`<select id="hand">${options([['',T('Choose')],['-',T('None: it gets no cards from here')],...flow.steps.filter(x=>x.id!==s.id&&!x.calls).map(x=>[x.id,x.title])],'')}</select>`) : '') +
        (mentions.length ? `<p class="warnrow">${zh?'這些步驟的文字仍提到它':'These steps still mention it'} · ${esc(mentions.map(x=>x.title).join(', '))}</p>` : '') + button('delete',T('Delete step'),' ',false,'dang');
    }
    return head(s.title,T('Step {0}',i+1)) + `<fieldset style="border:0;padding:0;margin:0" ${locked()?'disabled':''}>` +
      field('title','Name',s.title) + field('describe','What it does',s.what,true) + field('how','How it is done',s.how,true) +
      section('Skills',`<input data-skills value="${esc((s.skills??[]).map(k=>typeof k==='string'?k:k.skill+(k.if?'='+k.if:'')).join(', '))}">`) +
      section('Hands to another workflow',esc(s.calls ?? T('Not handed over'))) +
      section('Who does it (set by Spacedock)',esc(s.calls ? T('{0}, through its own steps',s.calls) : T('The worker already on this card'))) +
      section('Where results go',s.results.map(r=>`<label class="row res"><span class="grow">${esc(r.name)}</span>→<select data-result="${esc(r.name)}">${options([['',T('Choose a step')],...targets(s.id)],r.to)}</select>${button('unroute','×',r.name)}</label>`).join('') +
        `<div class="row"><input id="result" aria-label="${T('Result name')}" placeholder="${T('Result name')}"><select id="dest" aria-label="${T('Choose a step')}">${options(targets(s.id),next?.id??'end')}</select>${button('route',T('Add a result'))}</div>`) +
      section('',`<label class="check"><input type="checkbox" data-gate ${s.gate?'checked':''}>${T('Ask me before the card goes on')}</label>`) +
      section('When it goes wrong',esc([s['feedback-to'],s.rounds,s['on-limit']].filter(Boolean).join(' · ') || '—')) +
      button('del',T('Delete step'),s.id,!i||!!s.cards,'dang') + '</fieldset>';
  }
  function render(typing=false) {
    if (destroyed) return;
    store();derive();
    const selected = flow?.steps.find(s=>s.id===panel?.s);
    $('header').innerHTML = `<div class="row">${button('all',T('All workflows'))}${flow ? `<select class="big" id="flow">${options(optionList(Object.keys(models)),workflow)}</select>${button('workflow',T('Edit workflow'))}` : ''}</div>`;
    const changed = Object.keys(changedPages(base.pages,pages));
    $('.state').innerHTML = `<span class="grow">${esc(notice || (stale ? T('the file changed on disk. Your changes are kept: {0}.',entries.length) : uncertain ? T('the file could not be written. Your changes are kept: {0}.',entries.length) : [T(host.canEdit?'Editing':'Workflow details'), flow && T('saves to {0}',changed.join(', ')||flow.path)].filter(Boolean).join(' · ')))}</span>${stale ? button('continue',T('Continue on the new file')) : uncertain ? button('reload',T('Try again')) : ''}`;
    if (offered) $('.state').innerHTML = esc(zh?'這個專案有一份本機草稿。':'There is a local draft for this project.') + button('restore',zh?'接續草稿':'Resume draft') + button('discard-local',T('Drop'));
    if (storageError) $('.state').append(doc.createTextNode(storageError));
    $('.cv').innerHTML = flow ? canvas({flow:()=>flow,phone,innerWidth:win.innerWidth,locked,stepName,T,esc,S:{panel},host:{runs:host.kind==='paseo',feedback:host.kind==='review'},issues,flag}) : `<div class="flows">${Object.keys(models).map(f=>button('flow',f,f,false,'fcard')).join('') || esc(T('No workflows in this project'))}</div>${unreadable.map(p=>`<p>${T('This page cannot be read')} · ${esc(p)}</p>`).join('')}`;
    const side = $('.side');
    if (!typing) {const pos=side.scrollTop;side.innerHTML=panelHtml();side.scrollTop=pos;}
    side.hidden=!panel || !flow || !side.innerHTML;
    if (host.kind==='review') {
      $('.app').classList.toggle('fbon',feedbackOpen);
      if(phone()) $('header .row').insertAdjacentHTML('beforeend',button('feedback','Feedback'));
    }
    const failed = entries.some(e=>e.conflict||e.error);
    const rows = drawer==='changes' ? entries.map((e,i)=>`<div class="row"><span class="grow">${esc(e.label)} ${esc(e.error || '')}${e.conflict ? '<br>'+esc(e.conflict.reason ?? T('You and the other save both changed this. Theirs: “{0}”',JSON.stringify(e.conflict.theirs))) + '<br>'+esc(JSON.stringify(e.actions)) : ''}</span>${e.conflict && !e.conflict.reason ? button('mine',T('Keep mine'),i,busy):''}${button('undo',T(e.conflict?'Drop':'Undo'),i,busy)}</div>`).join('') : drawer==='since' ? changes.map((c,i)=>button('place',c.title+' · '+c.kind+' '+c.parts.join(', '),i)).join('') : drawer==='problems' ? issues.map(p=>`<div>${button('step',stepName(p.s)||workflow,p.s)} ${esc(p.text)}</div>`).join('') : '';
    $('footer').innerHTML = (confirmUndo != null ? `<div role="alertdialog">${T('These go too:')} ${esc(entries[confirmUndo]?.label)} ${button('drop',T('Remove them'))}${button('keep',T('Keep them'))}</div>`:'') + (rows ? '<div class="drawer">'+rows+'</div>':'') +
      `<div class="row wrap barrow">${button('problems',issues.length?T('Problems: {0}',issues.length):T('No problems'))}${button('changes',entries.length?T('Unsaved changes: {0}',entries.length):T('No unsaved changes'))}<span class="sp"></span>${host.canEdit?button('save',busy?T('Saving…'):host.kind==='review'?'Save as new version':T('Save to file'),'',!entries.length||locked()||failed||!!feedbackDraft,'pri'):''}</div>`;
    if (host.kind==='review' && !typing) {
      $('.fbcol').replaceChildren();
      const h=doc.createElement('h3'); h.textContent='Feedback on version '+base.version; $('.fbcol').append(h);
      if(phone())$('.fbcol').insertAdjacentHTML('beforeend',button('feedback','Back'));
      for(const f of comments.filter(f=>f.workflow===workflow && f.version===base.version)){
        const link=doc.createElement('button');link.className='fb';link.textContent=[f.stage,f.text].filter(Boolean).join(' · ');
        link.onclick=()=>selectPlace(f.workflow,f.stage);$('.fbcol').append(link);
      }
      if(host.onFeedback && flow) {
        const label=doc.createElement('label'),input=doc.createElement('textarea'),send=doc.createElement('button');
        const address=feedbackDraft ?? {workflow,stage:selected?.id,version:base.version};
        label.textContent='About '+(address.stage??'the whole workflow');input.value=feedbackDraft?.text??'';input.disabled=sending;
        input.oninput=()=>{feedbackDraft=input.value?{...address,text:input.value}:undefined; render(true);};
        label.append(input);send.textContent='Send feedback';send.disabled=sending;
        send.onclick=async()=>{
          if(!feedbackDraft?.text.trim()||sending)return;
          const entry=feedbackDraft;sending=true;render();
          try{await host.onFeedback(entry);comments.push(entry);feedbackDraft=undefined;}catch(error){notice=error.message;}
          finally{sending=false;render();}
        };$('.fbcol').append(label,send);
      }
    }
  }
  const target = value => value==='end'?flow.terminal:value;
  const action = (kind,extra) => ({kind,workflow,stage:panel.s,...extra});
  function cancelEntry(i) {entries.splice(i,1);confirmUndo=null;render();}
  async function save(){
    if(locked()||entries.some(e=>e.error||e.conflict))return;
    busy=true;render();
    const actions=entries.flatMap(e=>e.actions), changed=changedPages(base.pages,pages);
    try {
      const reply=await host.save({base,actions,pages:changed});
      if(reply.status==='stale') {stale=reply.current;notice='';}
      else if(reply.status==='saved'){if(host.kind==='review')previous=base;base=reply.current;entries=[];drawer='';notice=T('Saved: {0}',Object.keys(changed).join(', '));}
      else notice=reply.reason;
    } catch {uncertain=true;notice='';}
    finally{busy=false;render();}
  }
  doc.addEventListener('input',e=>{
    const kind=e.target.dataset.field;
    if(kind && !locked())add(stepName(panel.s)+' · '+T({describe:'What it does',how:'How it is done',title:'Name'}[kind]),[action(kind,{text:e.target.value})],workflow+'/'+panel.s+'/'+kind,true);
  });
  doc.addEventListener('change',e=>{
    const el=e.target;
    if(el.id==='flow'){workflow=el.value;panel=null;render();return;}
    if(locked()||!panel)return;
    if(el.hasAttribute('data-gate'))add(T('Ask me before the card goes on'),[action('gate',{on:el.checked})],workflow+'/'+panel.s+'/gate');
    if(el.hasAttribute('data-skills'))add(T('Skills'),[action('skills',{skills:el.value.split(',').map(s=>s.trim()).filter(Boolean).map(s=>{const [name,...rest]=s.split('=');return rest.length?{name,if:rest.join('=')}:{name};})})],workflow+'/'+panel.s+'/skills');
    if(el.dataset.result && el.value)add(el.dataset.result,[action('result',{label:el.dataset.result,to:target(el.value)})]);
  });
  doc.addEventListener('click',async event=>{
    const b=event.target.closest('[data-act]');if(!b||b.disabled||busy)return;
    const {act,arg}=b.dataset;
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
    if(act==='place'){const c=changes[Number(arg)];if(c.kind==='deleted'){notice='Deleted · '+c.title;panel=null;workflow=c.workflow;}else{selectPlace(c.workflow,c.stage);return;}}
    else if(act==='feedback')feedbackOpen=!feedbackOpen;
    else if(act==='changes'||act==='problems'||act==='since') drawer=drawer===act?'':act;
    else if(act==='all'){workflow=null;panel=null;}
    else if(act==='flow'){workflow=arg;panel=null;}
    else if(act==='step'||act==='start'||act==='end'||act==='workflow'){panel={t:act,s:arg};}
    else if(act==='close'){panel=null;}
    else if(locked())return;
    else if(act==='mine'){delete entries[Number(arg)].conflict;}
    else if(act==='undo'){confirmUndo=Number(arg);}
    else if(act==='drop'){cancelEntry(confirmUndo);return;}
    else if(act==='keep'){confirmUndo=null;}
    else if(act==='plus'||act==='del')panel={t:act==='plus'?'add':'del',s:arg,after:arg};
    else if(act==='insert'){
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
  const resize=()=>render(true);win.addEventListener('resize',resize);
  render();
  return {pending:()=>!!(offered || entries.length || feedbackDraft || busy || sending),destroy(){store();destroyed=true;theme.removeEventListener('change',color);win.removeEventListener('resize',resize);frame.remove();}};
}

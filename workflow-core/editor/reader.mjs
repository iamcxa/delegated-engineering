import {icon} from './icons.mjs';
import {sectionIcons,rich} from './step-panel.mjs';

export function reader({root,header,stage,wide,document,changes,restore,editable,locked,T,esc,typing}){
  const {rows}=document;
  const label=r=>r.key in sectionIcons?T(r.key):r.label||T('Instructions');
  const button=(act,key,name,symbol)=>`<button class="btn" data-act="${act}" data-arg="${key}" ${locked?'disabled':''}>${icon(symbol)}${esc(T(name))}</button>`;
  const mark=key=>`<span class="tag ask" data-mark="${key}" ${key in changes?'':'hidden'}>${T('Not saved yet')}</span>`;
  const tools=key=>{
    if(!editable)return '';
    const row=rows.find(r=>r.key===key);
    const edit=wide.edit===key?'':button('edit-text',key,row.value?'Edit':'Write this section',row.value?'pencil':'plus');
    return edit+(key in changes?button('revert-text',key,'Revert to file','undo-2'):
      restore?.key===key?button('recover-text',key,'Bring back my text','undo-2'):'');
  };
  const resize=()=>{
    const field=root.querySelector('textarea');
    if(!field)return;
    const list=field.closest('.reading'),top=list.scrollTop;
    field.style.height='0px';
    field.style.height=field.scrollHeight+2+'px';
    list.scrollTop=top;
  };
  const activate=key=>{
    wide.key=key;
    header.querySelector('b').textContent=label(rows.find(r=>r.key===key));
    header.querySelector('select').value=key;
    for(const link of root.querySelectorAll('nav button'))link.setAttribute('aria-current',String(link.dataset.arg===key));
  };
  header.innerHTML=`<div class="row"><button class="btn" data-act="back-text">${icon('chevron-left')}${esc(T('Return to {0}',stage.title))}</button><b></b>
    <select id="jump" aria-label="${T('Jump to')}">${rows.map(r=>`<option value="${r.key}">${esc(label(r))}</option>`).join('')}</select></div>`;
  if(typing && root.querySelector('.reading')){
    for(const tag of root.querySelectorAll('[data-mark]'))tag.hidden=!(tag.dataset.mark in changes);
    for(const el of root.querySelectorAll('[data-tools]'))el.innerHTML=tools(el.dataset.tools);
    activate(wide.key);
    resize();
    return;
  }
  const emblem=r=>sectionIcons[r.key]?icon(sectionIcons[r.key]):'';
  root.innerHTML=`<nav>${rows.map((r,i)=>`${i===0||i===4?'<h3>'+T(i?'How':'Standard')+'</h3>':''}
    <button class="part" data-act="jump-text" data-arg="${r.key}">${emblem(r)}<span class="grow">${esc(label(r))}</span>${mark(r.key)}</button>`).join('')}
    <small>${T('All stage text is here. See the panel for the worker and routes.')}</small></nav>
    <div class="reading">${rows.map(r=>{
      const value=changes[r.key]??r.value;
      const edit=wide.edit===r.key && editable;
      return `<article tabindex="-1" data-section="${r.key}"><div class="row wrap">${emblem(r)}<h3>${esc(label(r))}</h3>${mark(r.key)}
        <div class="row wrap" data-tools="${r.key}">${tools(r.key)}</div></div>
        ${edit?`<textarea aria-label="${esc(label(r))}" data-text="${r.key}" ${locked?'disabled':''}>${esc(value)}</textarea>
        <small>${T('The worker doing this stage will read this section.')}</small>`:
        value?'<div class="prose">'+rich(value,esc)+'</div>':'<p class="dim">'+T(r.key in sectionIcons?'Not written separately. It may be in How.':'Nothing written here yet.')+'</p>'}</article>`;
    }).join('')}</div>`;
  const list=root.querySelector('.reading');
  const articles=[...list.children];
  const current=articles.find(el=>el.dataset.section===wide.key)??articles[0];
  activate(current.dataset.section);
  resize();
  root.querySelector('nav').scrollTop=wide.index??0;
  root.querySelector('nav').onscroll=e=>{if(e.target.isConnected)wide.index=e.target.scrollTop;};
  if(wide.focus){
    (current.querySelector('textarea')??current).focus({preventScroll:true});
    delete wide.focus;
  }
  let height,width,extent;
  const fit=()=>{
    if(!list.isConnected || !list.clientHeight)return;
    if(height===list.clientHeight && width===list.clientWidth && extent===list.scrollHeight)return;
    height=list.clientHeight;
    width=list.clientWidth;
    extent=list.scrollHeight;
    const chosen=articles.find(el=>el.dataset.section===wide.key);
    const start=chosen.offsetTop,end=start+chosen.offsetHeight;
    let top=wide.top??(wide.key.startsWith('body')?start-8:0);
    if(chosen.offsetHeight>height){
      if(top<start || top>=end)top=start-8;
    }else{
      top=Math.min(start,Math.max(top,end+12-height));
    }
    list.scrollTop=top;
    wide.top=list.scrollTop;
  };
  list.onscroll=()=>{
    if(!list.isConnected || !list.clientHeight)return;
    fit();
    if(wide.top===list.scrollTop)return;
    wide.top=list.scrollTop;
    const active=articles.findLast(el=>el.offsetTop<=list.scrollTop+28)??articles[0];
    activate(active.dataset.section);
  };
  return fit;
}

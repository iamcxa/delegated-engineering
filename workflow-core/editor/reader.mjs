import {icon} from './icons.mjs';
import {sectionIcons,rich} from './step-panel.mjs';
import {sections,sectionFor} from './standard.mjs';

export function reader({root,stage,wide,document,changes,restore,editable,locked,T,esc,typing}){
  const section=sectionFor(wide.key),how=section==='how';
  const rows=document.rows.filter(r=>sectionFor(r.key)===section);
  const name=key=>T(key==='how'?'How':key);
  const emblem=key=>icon(sectionIcons[key]??'file-text');
  const label=r=>!how?name(section):r.label||T(r===rows[0]?'Instructions':'More instructions');
  const button=(act,key,text,symbol)=>`<button class="btn" data-act="${act}" data-arg="${key}" aria-label="${esc(T(text))}" ${locked?'disabled':''}>${icon(symbol)}<span>${esc(T(text))}</span></button>`;
  const mark=key=>`<span class="tag ask" data-mark="${key}" ${key in changes?'':'hidden'}>${T('Not saved yet')}</span>`;
  const tools=key=>{
    if(!editable)return '';
    const value=changes[key]??rows.find(r=>r.key===key).value;
    const edit=wide.edit===key?'':button('edit-text',key,value?'Edit':'Write this section',value?'pencil':'plus');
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
  if(typing && root.querySelector('.reading')){
    for(const tag of root.querySelectorAll('[data-mark]'))tag.hidden=!(tag.dataset.mark in changes);
    for(const el of root.querySelectorAll('[data-tools]'))el.innerHTML=tools(el.dataset.tools);
    resize();
    return;
  }
  const nav=(key,body)=>key?`<button class="part" data-act="jump-text" data-arg="${key}" aria-current="${key===section}">${body}</button>`:'<span></span>';
  const index=sections.indexOf(section);
  const neighbour=(key,text)=>key?nav(key,T(text)+' <b>'+name(key)+'</b>'):'<span></span>';
  const actions=key=>mark(key)+`<div class="row" data-tools="${key}">${tools(key)}</div>`;
  const names=how && rows.length>1?`<div class="subsections">${rows.map(r=>nav(r.key,esc(label(r)))).join('')}</div>`:'';
  root.innerHTML=`<div class="mini-flow">${sections.map(key=>nav(key,emblem(key)+name(key))).join('')}</div>
    <div class="row reader-title"><button class="btn" data-act="back-text" aria-label="${esc(T('Return to {0}',stage.title))}">${icon('chevron-left')}<span>${esc(stage.title)}</span></button>
    <h3>${emblem(section)}${name(section)}</h3>${how?'':actions(section)}</div>${names}
    <div class="reading">${rows.map(r=>{
      const value=changes[r.key]??r.value;
      const edit=wide.edit===r.key && editable;
      return `<article tabindex="-1" data-section="${r.key}">
        ${how?`<div class="row wrap"><h3>${esc(label(r))}</h3>${actions(r.key)}</div>`:''}
        ${edit?`<textarea aria-label="${esc(label(r))}" data-text="${r.key}" ${locked?'disabled':''}>${esc(value)}</textarea>
        <small>${T('One sentence is enough.')} ${T('Your text is kept when you close this. Save to file to write it.')}</small>`:
        value?`<div class="prose" ${editable&&!locked?'data-act="edit-prose" data-arg="'+r.key+'"':''}>${rich(value,esc)}</div>`:
        '<p class="dim">'+T(how?'Nothing written here yet.':'Not written separately. It may be in How.')+'</p>'}</article>`;
    }).join('')}</div>
    <div class="neighbours">${neighbour(sections[index-1],'Previous:')}${neighbour(sections[index+1],'Next:')}</div>`;
  const list=root.querySelector('.reading'),articles=[...list.children];
  const current=articles.find(el=>el.dataset.section===wide.key)??articles[0];
  const activate=article=>{
    wide.key=article.dataset.section;
    for(const link of root.querySelectorAll('.subsections button'))link.setAttribute('aria-current',String(link.dataset.arg===wide.key));
  };
  resize();
  list.scrollTop=wide.top??(current.offsetTop-20);
  activate(current);
  if(wide.focus){
    (current.querySelector('textarea')??current).focus({preventScroll:true});
    delete wide.focus;
  }
  list.onscroll=()=>{
    if(!list.isConnected || !list.clientHeight || wide.top===list.scrollTop)return;
    wide.top=list.scrollTop;
    const bottom=list.scrollTop+list.clientHeight>=list.scrollHeight-1;
    activate(bottom?articles.at(-1):articles.findLast(el=>el.offsetTop<=list.scrollTop+28)??articles[0]);
  };
  return resize;
}

import {icon} from './icons.mjs';
import {cardSources,resultWord} from './words.mjs';
import {workerText,resultTargets,extensionState} from './step-fields.mjs';

export function stepPanel({s,flow,models,panel,host,extensions,locked,hostButtons,canUndo,
  T,esc,button,options,field,formValue,draft,destinations,targets,stepName,skillMark}) {
  const edit=host.canEdit, part=panel.part;
  const i=flow.allSteps.indexOf(s), next=flow.allSteps[i+1];
  const titleOf=id=>models[id]?.title??id;
  const small=text=>text?`<small>${esc(text)}</small>`:'';
  const stage=(symbol,title,body)=>`<section class="phase">
    <span class="phase-icon">${icon(symbol)}</span><div class="grow"><h3>${T(title)}</h3>${body}</div></section>`;
  const control=(key,body,style='',disabled=false)=>`<button class="part ${style}" ${disabled?'disabled':''} data-act="part" data-arg="${esc(key)}" aria-expanded="${part===key}">${body}</button>`;
  const add=(key,label)=>edit && part!==key?control(key,icon('plus')+T(label),'add-part',locked):'';
  const adds=(...items)=>items.some(Boolean)?`<div class="step-adds">${items.filter(Boolean).join('')}</div>`:'';
  const remove=(act,label,arg='')=>button(act,T(label),arg,false,'text-action remove');
  const card=(key,symbol,title,body,close='Done')=>`<div class="part-card" data-open="${esc(key)}">
    <div class="row">${icon(symbol)}<b class="grow">${esc(title)}</b>${control(key,T(close),'text-action')}</div>
    ${edit?`<fieldset ${locked?'disabled':''}>${body}</fieldset>`:body}</div>`;
  function line(key,symbol,summary,title,body) {
    if(key && part===key)return card(key,symbol,title,body);
    const content=icon(symbol)+'<span class="grow">'+summary+'</span>';
    return key?control(key,content+icon('chevron-down'),'step-line'):'<div class="step-line">'+content+'</div>';
  }

  const menu=edit?`<button class="part icon-button" data-act="part" data-arg="menu" aria-label="${T('Step options')}" aria-expanded="${part==='menu'}">${icon('ellipsis')}</button>`:'';
  const header=`<div class="phead"><div class="row"><div class="grow"><h2>${esc(s.title)}</h2>${small(s.what)}${small(T('Step {0}',i+1))}</div>
    ${menu}<button class="part icon-button" data-act="close" aria-label="${T('Close')}">${icon('x')}</button></div>
    ${edit && part==='menu'?`<div class="step-menu">${control('title',T('Rename'),'',locked)}${control('describe',T('One-line description'),'',locked)}
      ${button('del',T('Delete step'),s.id,locked||!i||s.terminal||!!s.cards,'text-action remove')}</div>`:''}
    ${hostButtons}</div>`;
  const metadata=edit && (part==='title'||part==='describe')?
    card(part,'file-text',T(part==='title'?'Rename':'One-line description'),part==='title'?field('title','Name',s.title):field('describe','What it does',s.what,true)):'';
  const begins=i?T('After {0}',flow.allSteps[i-1].title):cardSources(flow,titleOf,T);
  const condition=edit && part==='if'?card('if','funnel',T('Only under a condition'),
    field('if','Condition',s.if??'')+small(T('When it is not met, this step is skipped.'))+remove('clear-if','Remove condition'))
    :s.if?line(edit?'if':'','funnel',esc(T('Only if {0}',s.if))+small(T('Otherwise it is skipped'))):adds(add('if','Only under a condition'));
  const start=stage('log-in','When it starts','<div class="predecessor">'+esc(begins)+'</div>'+condition);

  const copy=s.worktree?T('in its own working copy'):'';
  const worker=line('','user-round',esc(workerText({...s,worktree:false},titleOf,T))+small(copy));
  function handoff() {
    const name=T('Handed to {0}',titleOf(s.calls));
    const inputs=Object.keys(models[s.calls]?.inputs??s.with??{});
    const values=inputs.map(k=>{
      const label=esc(T('What the new card gets ({0})',k)), value=esc(s.with?.[k]);
      return edit?`<label class="field">${label}<input data-give="${esc(k)}" value="${value}"></label>`:`<p>${label} · ${value}</p>`;
    }).join('');
    const choose=`<select id="step-link" aria-label="${T('Choose a workflow')}">${options([['',T('Not handed over')],
      ...(s.calls && !models[s.calls]?[[s.calls,T('{0} (missing)',s.calls)]]:[]),...destinations()],s.calls??'')}</select>`;
    const wait=`<label class="check"><input id="wait" type="checkbox" ${s.wait?'checked':''}>${T('Wait, and use its result')}</label>`;
    const body=edit?choose+(s.calls?wait+values+remove('unlink','Remove hand-off'):''):small(T(s.wait?'Wait, and use its result':'Do not wait'))+values;
    const detail=[T(s.wait?'waits for the result':'does not wait'),copy].filter(Boolean).join(' · ');
    return s.calls?line('link','workflow',esc(name)+small(detail),name,body):card('link','workflow',T('Hand to another workflow'),body,'Cancel');
  }
  const how=line('how','file-text',T('How it is done')+`<span class="how-preview">${esc(s.how||T('Nothing says how it is done.'))}</span>`,
    T('How it is done'),edit?field('how','How it is done',s.how,true):`<div class="how-text">${esc(s.how||'—')}</div>`);
  const skills=(s.skills??[]).map((skill,index)=>{
    const name=typeof skill==='string'?skill:skill.skill;
    const when=draft('skills')?.skills[index]?.if??skill.if;
    const form=`<label class="field">${T('When to use it')}<input data-when="${index}" placeholder="${T('always')}" value="${esc(when)}"></label>`;
    return line(edit?'skill:'+index:'','puzzle','<b>'+esc(name)+'</b>'+small(when||T('always'))+skillMark(name),name,skillMark(name)+form+remove('unskill','Remove skill',index));
  }).join('');
  const ext=host.kind==='paseo' && s.steps?.length?line('','puzzle',T('Extensions')+s.steps.map(join=>small(extensionState(join,extensions,T))).join('')):'';
  const picker=edit && part==='skill'?card('skill','puzzle',T('Add a skill'),'<div class="skill-picker"></div>','Cancel'):'';
  const work=stage('play','Do this step',(s.calls?handoff():worker)+how+skills+ext+picker+
    (edit && !s.calls && part==='link'?handoff():'')+(picker?'':adds(add('skill','Use a skill'),!s.calls && add('link','Hand to another workflow'))));

  const called=s.wait && models[s.calls];
  const results=[...s.displayResults];
  const previous=flow.allSteps.slice(0,i);
  const back=s['feedback-to'];
  const destination=next && !next.terminal?next.title:T('End');
  const help=T('Whoever does this step reports the result when it happens and the card goes that way.');
  const waiting=s.wait && s.calls;
  const noAnswers=called && !results.length;
  const callHelp=text=>'<p class="call-help">'+esc(text)+'</p>';
  const limitNames=[['',T('Not chosen yet')],['ask',T('Ask me')],['rethink',T('The lead agent decides')],['close-rejected',T('Stop this card')]];
  const returnSelect=`<label class="row">${T('Where to')}<select data-back aria-label="${T('Goes back to')}">${options([['',T(back?'Nowhere':'Choose a step')],...previous.map(x=>[x.id,T('Back to {0}',x.title)])],back??'')}</select></label>`;
  const rounds=draft('rounds')?.rounds??s.rounds??'';
  function returnSummary() {
    if(!rounds)return T('This return has no limit.');
    const limit={ask:'Up to {0} times, then ask me',rethink:'Up to {0} times, then the lead agent decides',
      'close-rejected':'Up to {0} times, then stop this card'}[s['on-limit']];
    return T(limit??'Up to {0} times',rounds);
  }
  function returnForm() {
    if(!edit)return small(rounds?T('Up to {0} times',rounds):T('This return has no limit.'))+small(limitNames.find(([key])=>key===(s['on-limit']??''))?.[1]);
    return returnSelect+`<label class="row">${T('Try again up to')}<input type="number" min="1" data-rounds value="${esc(rounds)}">${T('times')}</label>
      <label class="row">${T('Then')}<select data-limit>${options(limitNames,s['on-limit']??'')}</select></label>`+remove('no-loop','Remove this result');
  }
  const rank=r=>r.name==='PASSED'?0:r.name==='REJECTED'?1:2;
  results.sort((a,b)=>rank(a)-rank(b));
  function route(r) {
    const returning=r.key?.startsWith('return:'), ask=s.gate && !r.name;
    const key=r.extra?'return':r.name?'route:'+r.name:'done';
    const name=r.name?resultWord(r.name,T,results):T('Done');
    const label=ask?T('Once you agree'):name;
    const to=returning?T('Back to {0}',stepName(back)):!r.name?destination:r.to?stepName(r.to):T('Not chosen yet');
    const symbol=returning||r.name==='REJECTED'?'undo-2':ask?'hand':!r.name||r.name==='PASSED'?'circle-check':'circle-help';
    const summary=esc(label)+' '+icon('arrow-right')+' <b>'+esc(to)+'</b>'+(returning?small(returnSummary()):'');
    let body=ask && edit?`<label class="check"><input type="checkbox" data-gate checked>${T('Ask me before the card goes on')}</label>`:'';
    if(returning)body+=returnForm();
    else if(r.name && edit){
      const choices=resultTargets(flow,s,r).map(x=>[x.terminal?'end':x.id,x.terminal?T('End'):x.title]);
      body+=`<label class="row">${T('Where to')}<select data-result="${esc(r.name)}">${options([['',T('Choose a step')],...choices],r.to)}</select></label>`+remove('unroute','Remove this result',r.name);
    }else if(r.name || waiting)body+=`<p>${esc(to)}</p>`;
    if(!waiting && !returning)body+=small(help);
    if(!r.name && !waiting)body+=small(T('No results listed: when it is done the card goes to “{0}”',destination));
    return line(key,symbol,summary,name,body);
  }
  function newResult() {
    const canReturn=!back && previous.length;
    const choose=canReturn?`<label class="check"><input type="radio" name="kind" value="back" ${panel.back?'checked':''}>${T('Not passed: send back to an earlier step')}</label>
      <label class="check"><input type="radio" name="kind" value="other" ${!panel.back?'checked':''}>${T('Another situation')}</label>`:'';
    const other=`<label class="field">${T('What happens')}<input id="result" value="${formValue('result')}" aria-label="${T('Result name')}" placeholder="${T('For example: not enough data')}"></label>
      <small>${help}</small><label class="row">${T('Where to')}<select id="dest" aria-label="${T('Choose a step')}">${options(targets(s.id),panel.dest??next?.id??'end')}</select></label>`+button('route',T('Add'));
    return card('result','circle-help',T('Add a result'),choose+(canReturn && panel.back?returnSelect:other),'Cancel');
  }
  let routes=waiting && !noAnswers?callHelp(T('When “{0}” ends, it reports one of these results and the card follows it. The names come from its end.',titleOf(s.calls))):'';
  if(waiting && !called && !results.length)routes+='<p>'+esc(T('No results listed: when it is done the card goes to “{0}”',destination))+'</p>';
  if(s.gate && results.length){
    const text=T('Whatever the result, the card waits for your approval.');
    routes+=edit?`<label class="check step-line"><input type="checkbox" data-gate checked ${locked?'disabled':''}>${text}</label>`:line('','hand',text);
  }
  routes+=results.length?results.map(route).join(''):route({});
  if(noAnswers)routes+=callHelp(T('“{0}” does not say how it can end.',called.title));
  if(back && !results.some(r=>r.key?.startsWith('return:')))routes+=route({name:'REJECTED',key:'return:'+s.id,extra:true});
  const adding=edit && part==='result';
  const ask=edit && !s.gate?`<button class="part add-part" data-act="ask" ${locked?'disabled':''}>${icon('plus')}${T('Ask me first')}</button>`:'';
  const end=stage('flag','Where it goes',routes+(adding?newResult()+adds(ask):adds(add('result','Add a result'),ask)));
  const undo=edit && canUndo?`<div class="step-undo" role="status">${T('Removed')} ${button('restore-part',T('Undo'),'',locked,'text-action')}</div>`:'';
  return header+metadata+start+work+end+undo;
}

import {standard,splitStandard} from './standard.mjs';
import {icon} from './icons.mjs';
import {cardSources,resultWord} from './words.mjs';
import {resultTargets,extensionState} from './step-fields.mjs';

const shown=new Set('name title description skills if gate fresh worktree initial terminal feedback-to rounds on-limit calls wait on-result results with steps'.split(' '));
export function omitted(stage,extensions){
  return Object.keys(stage).filter(key=>!shown.has(key) || (key==='steps' && !extensions) ||
    (['with','wait','on-result'].includes(key) && !stage.calls) ||
    (['rounds','on-limit'].includes(key) && !stage['feedback-to']));
}

export const sectionIcons={Inputs:'package-open',Outputs:'package-check',Good:'circle-check',Bad:'circle-x'};
export function rich(value,esc){
  return esc(value).replace(/`([^`\n]+)`/g,'<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>');
}

export function stepPanel({s,flow,models,panel,host,document=splitStandard(s.how),changes={},extensions,locked,feedbackButton,cardsButton,canUndo,
  T,esc,button,options,field,formValue,draft,destinations,targets,stepName,skillMark}) {
  const edit=host.canEdit, part=panel.part;
  const i=flow.allSteps.indexOf(s), next=flow.allSteps[i+1];
  const titleOf=id=>models[id]?.title??id;
  const small=text=>text?`<small>${esc(text)}</small>`:'';
  const stage=(symbol,title,body)=>`<section class="phase">
    <div class="grow"><h3>${icon(symbol)}${T(title)}</h3>${body}</div></section>`;
  const control=(key,body,style='',disabled=false)=>`<button class="part ${style}" ${disabled?'disabled':''} data-act="part" data-arg="${esc(key)}" aria-expanded="${part===key}">${body}</button>`;
  const add=(key,label)=>edit && part!==key?control(key,icon(({skill:'puzzle',link:'workflow'})[key]??'plus')+T(label),'add-part',locked):'';
  const adds=(...items)=>items.some(Boolean)?`<div class="step-adds">${items.filter(Boolean).join('')}</div>`:'';
  const remove=(act,label,arg='')=>button(act,T(label),arg,false,'text-action remove');
  const card=(key,symbol,title,body,close='Collapse')=>`<div class="part-card" data-open="${esc(key)}">
    <div class="row">${icon(symbol)}<b class="grow">${esc(title)}</b>${control(key,T(close),'text-action')}</div>
    ${edit?`<fieldset ${locked?'disabled':''}>${body}</fieldset>`:body}</div>`;
  function line(key,symbol,summary,title,body) {
    if(key && part===key)return card(key,symbol,title,body);
    const content=icon(symbol)+'<span class="grow">'+summary+'</span>';
    return key?control(key,content+icon('chevron-down'),'step-line'):'<div class="step-line">'+content+'</div>';
  }

  const menu=edit?`<button class="part icon-button" data-act="part" data-arg="menu" aria-label="${T('Step options')}" aria-expanded="${part==='menu'}">${icon('ellipsis')}</button>`:'';
  const badge=s.gate?'<span class="tag ask">'+icon('hand')+T('Gate')+'</span>':'';
  const actions=feedbackButton?`<div class="row stage-actions">${badge}${feedbackButton}</div>`:badge;
  const header=`<div class="phead"><div class="row"><small class="grow">${T('Step {0}',i+1)}</small>
    ${menu}<button class="part icon-button" data-act="close" aria-label="${T('Close')}">${icon('x')}</button></div>
    <h2>${esc(s.title)}</h2>${small(s.what)}${actions}
    ${edit && part==='menu'?`<div class="step-menu">${control('title',T('Rename'),'',locked)}${control('describe',T('One-line description'),'',locked)}
      ${button('del',T('Delete step'),s.id,locked||!i||s.terminal||!!s.cards,'text-action remove')}</div>`:''}
    ${cardsButton}</div>`;
  const metadata=edit && (part==='title'||part==='describe')?
    card(part,'file-text',T(part==='title'?'Rename':'One-line description'),part==='title'?field('title','Name',s.title):field('describe','What it does',s.what,true)):'';
  const begins=i?T('After {0}',flow.allSteps[i-1].title):cardSources(flow,titleOf,T);
  const condition=edit && part==='if'?card('if','funnel',T('Only under a condition'),
    field('if','Condition',s.if??'')+small(T('This condition is not guaranteed to be followed.'))+remove('clear-if','Remove condition'))
    :s.if?line(edit?'if':'','funnel',esc(T('Only if {0}',s.if))+small(T('This condition is not guaranteed to be followed.'))):'';
  const start=stage('log-in','When it starts','<div class="predecessor">'+esc(begins)+'</div>'+condition);

  const fresh=!i || s.fresh;
  const copy=s.worktree?T('works in a separate copy, leaving the main one alone'):'';
  const note=T(fresh?'Has not seen the earlier conversation':'Knows the earlier work. A new worker takes over if unavailable.');
  const heading=(symbol,label,hint='',dirty=false)=>`<span class="topic">${icon(symbol)}${esc(label)}
    ${dirty?'<span class="tag ask">'+T('Not saved yet')+'</span>':''}<span class="hint">${hint}</span></span>`;
  const worker=`<div class="surface"><div class="piece">${heading('user-round',T('Who'),T('View only here'))}
    <div class="excerpt">${T(fresh?'A new worker':'The previous worker continues')}</div>${small([note,copy].filter(Boolean).join(T('; ')))}</div></div>`;
  function handoff() {
    const name=T('Handed to {0}',titleOf(s.calls));
    const target=models[s.calls];
    const inputs=[...new Set([...Object.keys(target?.inputs??{}),...Object.keys(s.with??{})])];
    const carries=target?.['input-carries']??[];
    const values=inputs.map(k=>{
      const label=esc(T('What the new card gets ({0})',k)), value=esc(s.with?.[k]);
      return edit?`<label class="field">${label}<input data-give="${esc(k)}" value="${value}"></label>`:`<p>${label} · ${value}</p>`;
    }).join('');
    const choose=`<select id="step-link" aria-label="${T('Choose a workflow')}">${options([['',T('Not handed over')],
      ...(s.calls && !models[s.calls]?[[s.calls,T('{0} (missing)',s.calls)]]:[]),...destinations()],s.calls??'')}</select>`;
    const wait=`<label class="check"><input id="wait" type="checkbox" ${s.wait?'checked':''}>${T('Wait, and use its result')}</label>`;
    const received=inputs.length?values:small(carries.length?T('{0} receives {1}',titleOf(s.calls),carries.join(T(', '))):'')+small(T('There are no separate fields to fill in.'));
    const body=edit?choose+(s.calls?wait+received+remove('unlink','Remove hand-off'):''):small(T(s.wait?'Wait, and use its result':'Do not wait'))+received;
    const detail=[T(s.wait?'waits for the result':'does not wait'),copy].filter(Boolean).join(' · ');
    return s.calls?line('link','workflow',esc(name)+small(detail)+small(T('{0} uses its own stages',titleOf(s.calls))),name,body):card('link','workflow',T('Hand to another workflow'),body);
  }
  function piece(key,label,value,dirty,more=''){
    const hint=(value || key==='how'?'':T('Not written separately'))+icon('chevron-right');
    return `<button class="piece part" data-act="read" data-arg="${key}" aria-label="${esc(T('Open {0} in the wide view',label))}">
      ${heading(sectionIcons[key]??'file-text',label,hint,dirty)}
      ${value?'<span class="excerpt">'+rich(value.replace(/^#+ /,'').replace(/\s+/g,' '),esc)+'</span>':''}${more}</button>`;
  }
  const standards='<div class="standard">'+T('Standard')+'</div><div class="surface">'+document.rows.slice(0,4)
    .map(r=>piece(r.key,T(r.key),changes[r.key]??r.value,r.key in changes)).join('')+'</div>';
  const other=document.rows.slice(4);
  const prose=other.filter(r=>!r.label).map(r=>changes[r.key]??r.value).join(' ').trim();
  const extras=other.filter(r=>r.label).map(r=>r.label);
  const how='<div class="surface">'+piece('how',T('How'),prose||T('Nothing says how it is done.'),other.some(r=>r.key in changes),
    extras.length?'<small class="also">'+esc(T('Also: {0}',extras.join(T(', '))))+'</small>':'')+'</div>';
  const skills=(s.skills??[]).map((skill,index)=>{
    const name=typeof skill==='string'?skill:skill.skill;
    const when=draft('skills')?.skills[index]?.if??skill.if;
    const form=`<label class="field">${T('When to use it')}<input data-when="${index}" placeholder="${T('always')}" value="${esc(when)}"></label>`;
    return line(edit?'skill:'+index:'','puzzle','<b>'+esc(name)+'</b>'+small(when||T('always'))+skillMark(name),name,skillMark(name)+form+remove('unskill','Remove skill',index));
  }).join('');
  const ext=host.kind==='paseo' && s.steps?.length?line('','puzzle',T('Extensions')+s.steps.map(join=>small(extensionState(join,extensions,T))).join('')):'';
  const picker=edit && part==='skill'?card('skill','puzzle',T('Add a skill'),'<div class="skill-picker"></div>'):'';
  const work=stage('play','Do this step',standards+how+ext+
    (s.calls?'<div class="surface">'+handoff()+'</div>':worker)+skills+picker+
    (edit && !s.calls && part==='link'?handoff():'')+(picker?'':!s.calls?adds(add('link','Hand to another workflow'),add('skill','Use a skill')):''));

  const called=s.wait && models[s.calls];
  const results=[...s.displayResults];
  const previous=flow.allSteps.slice(0,i);
  const back=s['feedback-to'];
  const destination=next && !next.terminal?next.title:T('End');
  const help=T('Whoever does this step reports the result when it happens and the card goes that way.');
  const waiting=s.wait && s.calls;
  const noAnswers=called && !results.length;
  const callHelp=text=>'<p class="call-help">'+esc(text)+'</p>';
  const limitNames=[['',T('Not chosen yet')],['ask',T('Ask me')],['rethink',T('The first officer decides')],['close-rejected',T('Stop this card')]];
  const returnSelect=`<label class="row">${T('Where to')}<select data-back aria-label="${T('Goes back to')}">${options([['',T(back?'Nowhere':'Choose a step')],...previous.map(x=>[x.id,T('Back to {0}',x.title)])],back??'')}</select></label>`;
  const rounds=draft('rounds')?.rounds??s.rounds??'';
  function returnSummary() {
    if(!rounds)return T('This return has no limit.');
    const limit={ask:'Up to {0} times, then ask me',rethink:'Up to {0} times, then the first officer decides',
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
    const label=ask?T('Gate: you approve'):name;
    const to=returning?T('Back to {0}',stepName(back)):!r.name?destination:r.to?stepName(r.to):T('Not chosen yet');
    const symbol=returning||r.name==='REJECTED'?'undo-2':ask?'hand':!r.name||r.name==='PASSED'?'circle-check':'circle-help';
    const summary=esc(label)+' '+icon('arrow-right')+' <b>'+esc(to)+'</b>'+(returning?small(returnSummary()):'');
    let body=ask && edit?`<label class="check"><input type="checkbox" data-gate checked>${T('Gate: wait for your decision')}</label>`:'';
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
    const choose=canReturn?`<label class="check"><input type="radio" name="kind" value="back" ${panel.back?'checked':''}>${T('Rejected: send back to an earlier step')}</label>
      <label class="check"><input type="radio" name="kind" value="other" ${!panel.back?'checked':''}>${T('Another situation')}</label>`:'';
    const other=`<label class="field">${T('What happens')}<input id="result" value="${formValue('result')}" aria-label="${T('Result name')}" placeholder="${T('For example: not enough data')}"></label>
      <small>${help}</small><label class="row">${T('Where to')}<select id="dest" aria-label="${T('Choose a step')}">${options(targets(s.id),panel.dest??next?.id??'end')}</select></label>`+button('route',T('Add'));
    return card('result','circle-help',T('Add a result'),choose+(canReturn && panel.back?returnSelect:other));
  }
  let routes=waiting && !noAnswers?callHelp(T('When “{0}” ends, it reports one of these results and the card follows it. The names come from its end.',titleOf(s.calls))):'';
  if(waiting && !called && !results.length)routes+='<p>'+esc(T('No results listed: when it is done the card goes to “{0}”',destination))+'</p>';
  if(s.gate && results.length){
    const text=T('Gate: the card waits for your decision on every result.');
    routes+=edit?`<label class="check step-line"><input type="checkbox" data-gate checked ${locked?'disabled':''}>${text}</label>`:line('','hand',text);
  }
  routes+=results.length?results.map(route).join(''):route({});
  if(noAnswers)routes+=callHelp(T('“{0}” does not say how it can end.',called.title));
  if(back && !results.some(r=>r.key?.startsWith('return:')))routes+=route({name:'REJECTED',key:'return:'+s.id,extra:true});
  const adding=edit && part==='result';
  const ask=edit && !s.gate?`<button class="part add-part" data-act="ask" ${locked?'disabled':''}>${icon('hand')}${T('Add a gate')}</button>`:'';
  const end=stage('flag','Where it goes','<div class="surface">'+routes+'</div>'+(adding?newResult()+adds(ask):adds(add('result','Add a result'),ask)));
  const undo=edit && canUndo?`<div class="step-undo" role="status">${T('Removed')} ${button('restore-part',T('Undo'),'',locked,'text-action')}</div>`:'';
  const missing=omitted(flow.stages[i],host.kind==='paseo').map(k=>k==='tell'?T('Return instructions'):k);
  const message=missing.length?T('See {0} in {1}',missing.join(T(', ')),flow.path):
    T(edit?'All of this stage’s page text is here. Open any part to read or edit':'All of this stage’s page text is here. Open any part to read');
  return header+'<div class="panel-body">'+metadata+start+work+end+undo+
    '<small class="coverage">'+icon(missing.length?'circle-help':'circle-check')+esc(message)+'</small></div>';
}

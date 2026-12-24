import {splitStandard,sectionFor} from './standard.mjs';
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
  const stage=(title,body)=>`<section class="phase" aria-label="${T(title)}">${body}</section>`;
  const control=(key,body,style='',disabled=false,act='part')=>`<button class="part ${style}" ${disabled?'disabled':''} data-act="${act}" data-arg="${esc(key)}" aria-expanded="${part===key && (act==='badge')===!!panel.badge}">${body}</button>`;
  const add=(key,label)=>edit?control(key,icon(({skill:'puzzle',link:'workflow'})[key]??'plus')+T(label),'add-part',locked):'';
  const adds=(...items)=>items.some(Boolean)?`<div class="step-adds">${items.filter(Boolean).join('')}</div>`:'';
  const remove=(act,label,arg='')=>button(act,T(label),arg,false,'text-action remove');
  let popup='';
  function card(key,symbol,title,body){
    if(key===part)popup=`<div class="part-card" data-badge="${!!panel.badge}" role="dialog" aria-label="${esc(title)}" data-open="${esc(key)}">
      <div class="row">${icon(symbol)}<b class="grow">${esc(title)}</b>
      <button class="part icon-button" data-act="dismiss" aria-label="${T('Close')}">${icon('x')}</button></div>
      ${edit?`<fieldset ${locked?'disabled':''}>${body}</fieldset>`:body}</div>`;
  }
  function line(key,symbol,summary,title,body) {
    if(key)card(key,symbol,title,body);
    const content=icon(symbol)+'<span class="grow">'+summary+'</span>';
    return key?control(key,content+icon('chevron-down'),'step-line'):'<div class="step-line">'+content+'</div>';
  }

  const menu=edit?`<button class="part icon-button" data-act="part" data-arg="menu" aria-label="${T('Step options')}" aria-expanded="${part==='menu'}">${icon('ellipsis')}</button>`:'';
  const badge=s.gate?control(s.displayResults.length?'gate':'done',icon('hand')+T('Gate'),'tag ask',false,'badge'):'';
  const actions=feedbackButton+cardsButton;
  const header=`<div class="phead"><div class="row step-title"><small>${T('Step {0}',i+1)}</small>
    <h2 title="${esc(s.title)}">${esc(s.title)}</h2>${badge}<span class="sp"></span>${menu}
    <button class="part icon-button" data-act="close" aria-label="${T('Close')}">${icon('x')}</button></div>
    ${small(s.what)}${actions?`<div class="row stage-actions">${actions}</div>`:''}
    ${edit && part==='menu'?`<div class="step-menu">${control('title',T('Rename'),'',locked)}${control('describe',T('One-line description'),'',locked)}
      ${button('del',T('Delete step'),s.id,locked||!i||s.terminal||!!s.cards,'text-action remove')}</div>`:''}
    </div>`;
  if(edit && (part==='title'||part==='describe'))
    card(part,'file-text',T(part==='title'?'Rename':'One-line description'),part==='title'?field('title','Name',s.title):field('describe','What it does',s.what,true));
  const jump=(id,text)=>`<button class="part stop" data-act="visit" data-arg="${esc(id)}">${text}</button>`;
  const incoming=[];
  if(!i)incoming.push(`<div class="branch"><button class="part stop predecessor" data-act="sources">${T('Start')}${small(cardSources(flow,titleOf,T))}</button></div>`);
  for(const [index,source] of flow.steps.entries()){
    const matches=source.results.filter(r=>r.to===(s.terminal?flow.endId:s.id));
    const returned=source['feedback-to']===s.id;
    if(!matches.length && !returned && (source.results.length || index!==i-1))continue;
    if(returned && !matches.some(r=>r.key?.startsWith('return:')))matches.push({name:'REJECTED'});
    const label=matches.map(r=>resultWord(r.name,T,source.results)).join(T(', '));
    const back=index>=i;
    incoming.push(`<div class="branch ${back?'returning':''}">${jump(source.id,esc(source.title))}
      ${label?`<span class="tag">${esc(label)}</span>`:''}</div>`);
  }
  const warning=small(T('This condition is not guaranteed to be followed.'));
  const condition=s.if || part==='if'?line(edit?'if':'','funnel',esc(T('Only if {0}',s.if??''))+warning,T('Only under a condition'),
    field('if','Condition',s.if??'')+warning+remove('clear-if','Remove condition')):'';
  const sources='<div class="branches">'+incoming.join('')+'</div>'+condition;

  const fresh=!i || s.fresh;
  const copy=s.worktree?T('works in a separate copy, leaving the main one alone'):'';
  const note=T(fresh?'Has not seen the earlier conversation':'Knows the earlier work. A new worker takes over if unavailable');
  const heading=(symbol,label,hint='',dirty=false)=>`<span class="topic">${icon(symbol)}${esc(label)}
    ${dirty?'<span class="tag ask">'+T('Not saved yet')+'</span>':''}<span class="hint">${hint}</span></span>`;
  const worker=`<div class="piece">${heading('user-round',T('Who'),T('View only here'))}
    <div class="excerpt">${T(fresh?'A new worker':'The previous worker continues')}</div>${small([note,copy].filter(Boolean).join(T('; ')))}</div>`;
  function handoff() {
    const name=T('Handed to {0}',titleOf(s.calls));
    const target=models[s.calls];
    const inputs=[...new Set([...Object.keys(target?.inputs??{}),...Object.keys(s.with??{})])];
    const carries=target?.['input-carries']??[];
    const names={title:'title',pr:'pull request',asked_by:'the card that asked',rests_on:'supporting evidence',expects:'expected change'};
    const fieldName=k=>Object.hasOwn(names,k)?T(names[k]):k.replace(/[-_]+/g,' ').replace(/([a-z])([A-Z])/g,'$1 $2');
    const values=inputs.map(k=>{
      const label=esc(T('What the new card gets ({0})',fieldName(k))), value=esc(s.with?.[k]);
      return edit?`<label class="field">${label}<input data-give="${esc(k)}" value="${value}"></label>`:`<p>${label} · ${value}</p>`;
    }).join('');
    const choose=`<label class="row">${T('Handed to')}<select id="step-link">${options([['',T('Not handed over')],
      ...(s.calls && !models[s.calls]?[[s.calls,T('{0} (missing)',s.calls)]]:[]),...destinations()],s.calls??'')}</select></label>`;
    const wait=`<label class="check"><input id="wait" type="checkbox" ${s.wait?'checked':''}>${T('Wait, and use its result')}</label>`;
    const reviewFields=carries.length===2 && carries.includes('title') && carries.includes('pr');
    const received=inputs.length?values:small(reviewFields?T("It receives this stage's {0} and its pull request",'card'):
      carries.length?T('It receives {0}',carries.map(fieldName).join(T(', '))):T('There are no separate fields to fill in.'));
    const body=edit?choose+(s.calls?wait+received+remove('unlink','Remove hand-off'):''):small(T(s.wait?'Wait, and use its result':'Do not wait'))+received;
    const detail=[T(s.wait?'waits for the result':'does not wait'),copy].filter(Boolean).join(' · ');
    card('link','workflow',T(s.calls?'Who':'Hand to another workflow'),body+
      (s.calls?small(T('{0} uses its own stages',titleOf(s.calls))):''));
    return s.calls?control('link',heading('workflow',T('Who'),icon('chevron-down'))+
      '<span class="handoff">'+esc(name)+'</span>'+small(detail),'piece'):'';
  }
  const current=panel.wide && sectionFor(panel.wide.key);
  function piece(key,label,value,dirty,more=''){
    const open=current===key;
    const hint=open?T('Collapse'):!value && key!=='how'?T('Not written separately')+(edit?' · '+T('Write'):''):T('Full text');
    return `<button class="piece part" data-act="read" data-arg="${key}" aria-expanded="${open}" aria-label="${esc(label+' · '+hint)}">
      ${heading(sectionIcons[key]??'file-text',label,hint+icon(open?'chevron-right':'chevron-left'),dirty)}
      ${value?'<span class="excerpt">'+rich(value.replace(/^#+ /,'').replace(/\s+/g,' '),esc)+'</span>':''}${more}</button>`;
  }
  const standard=key=>{
    const row=document.rows.find(r=>r.key===key);
    return piece(key,T(key),changes[key]??row.value,key in changes);
  };
  const start=stage('When it starts',sources+'<div class="surface">'+standard('Inputs')+'</div>');
  const other=document.rows.slice(4);
  const prose=other.filter(r=>!r.label).map(r=>changes[r.key]??r.value).join(' ').trim();
  const extras=other.filter(r=>r.label).map(r=>r.label);
  const how=piece('how',T('How'),prose||T('Nothing says how it is done.'),other.some(r=>r.key in changes),
    extras.length?'<small class="also">'+esc(T('Also: {0}',extras.join(T(', '))))+'</small>':'');
  const skills=(s.skills??[]).map((skill,index)=>{
    const name=typeof skill==='string'?skill:skill.skill;
    const when=draft('skills')?.skills[index]?.if??skill.if;
    const form=`<label class="field">${T('When to use it')}<input data-when="${index}" placeholder="${T('always')}" value="${esc(when)}"></label>`;
    return line(edit?'skill:'+index:'','puzzle','<b>'+esc(name)+'</b>'+small(when||T('always'))+skillMark(name),name,skillMark(name)+form+remove('unskill','Remove skill',index));
  }).join('');
  const ext=host.kind==='paseo' && s.steps?.length?line('','puzzle',T('Extensions')+s.steps.map(join=>small(extensionState(join,extensions,T))).join('')):'';
  if(edit && part==='skill')card('skill','puzzle',T('Add a skill'),'<div class="skill-picker"></div>');
  const who=(handoff()||worker)+s.handText.map(text=>'<p>'+esc(text)+'</p>').join('');
  const work=stage('Do this step','<div class="surface">'+standard('Good')+standard('Bad')+how+who+skills+ext+
    (!s.calls?adds(add('link','Hand to another workflow'),add('skill','Use a skill')):'')+'</div>');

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
  const problem=s.roundsProblem;
  const rounds=draft('rounds')?.rounds??s.rounds??problem?.value??'';
  const roundsWarning=problem && problem.value+' · '+problem.text;
  function returnSummary() {
    if(problem)return roundsWarning;
    if(!rounds)return T('This return has no limit.');
    const limit={ask:'Up to {0} times, then ask me',rethink:'Up to {0} times, then the first officer decides',
      'close-rejected':'Up to {0} times, then stop this card'}[s['on-limit']];
    return T(limit??'Up to {0} times',rounds);
  }
  function returnForm() {
    if(!edit && problem)return small(roundsWarning);
    if(!edit)return small(rounds?T('Up to {0} times',rounds):T('This return has no limit.'))+small(limitNames.find(([key])=>key===(s['on-limit']??''))?.[1]);
    return returnSelect+`<label class="row">${T('Try again up to')}<input type="number" min="1" data-rounds value="${esc(rounds)}">${T('times')}</label>${small(roundsWarning)}
      <label class="row">${T('Then')}<select data-limit>${options(limitNames,s['on-limit']??'')}</select></label>`+remove('no-loop','Remove this result');
  }
  const rank=r=>r.name==='PASSED'?0:r.name==='REJECTED'?1:r.to===flow.endId?3:2;
  results.sort((a,b)=>rank(a)-rank(b));
  function route(r) {
    const returning=r.key?.startsWith('return:'), ask=s.gate && !r.name;
    const key=r.extra?'return':r.name?'route:'+r.name:'done';
    const name=r.name?resultWord(r.name,T,results):T('Done');
    const label=ask?T('Gate: you approve'):name;
    const to=returning?T('Back to {0}',stepName(back)):!r.name?destination:r.to?stepName(r.to):T('Not chosen yet');
    const symbol=returning||r.name==='REJECTED'?'undo-2':ask?'hand':!r.name||r.name==='PASSED'?'circle-check':'circle-help';
    const id=returning?back:r.name?r.to:next?.terminal?flow.endId:next?.id??flow.endId;
    const reverse=id!==flow.endId && previous.some(step=>step.id===id);
    const stop=flow.steps.some(step=>step.id===id)?jump(id,(reverse?icon('undo-2'):'')+esc(stepName(id))):
      '<span class="stop dim">'+esc(to)+'</span>';
    const limit=returning && rounds?' · '+esc(problem?problem.value:T('Up to {0} times',rounds)):'';
    const summary=(ask?icon('hand'):'')+esc(label)+limit+icon('chevron-down');
    let body=ask?gateControl:'';
    if(returning)body+=returnForm();
    else if(r.name && edit){
      const choices=resultTargets(flow,s,r).map(x=>[x.terminal?flow.endId:x.id,x.terminal?T('End'):stepName(x.id)]);
      body+=`<label class="row">${T('Where to')}<select data-result="${esc(r.name)}">${options([['',T('Choose a step')],...choices],r.to)}</select></label>`+remove('unroute','Remove this result',r.name);
    }else if(r.name || waiting)body+=`<p>${esc(to)}</p>`;
    if(r.name && !waiting && !returning)body+=small(help);
    if(!r.name && !waiting)body+=small(T('No results listed: when it is done the card goes to “{0}”',destination));
    card(key,symbol,label,body);
    return `<div class="branch ${reverse?'returning':''}" title="${esc(returning?returnSummary():to)}">
      ${control(key,summary,'tag'+(ask?' ask':''))}${stop}</div>`;
  }
  function newResult() {
    const canReturn=!back && previous.length;
    const choose=canReturn?`<label class="check"><input type="radio" name="kind" value="back" ${panel.back?'checked':''}>${T('Rejected: send back to an earlier step')}</label>
      <label class="check"><input type="radio" name="kind" value="other" ${!panel.back?'checked':''}>${T('Another situation')}</label>`:'';
    const other=`<label class="field">${T('What happens')}<input id="result" value="${formValue('result')}" aria-label="${T('Result name')}" placeholder="${T('For example: not enough data')}"></label>
      <small>${help}</small><label class="row">${T('Where to')}<select id="dest" aria-label="${T('Choose a step')}">${options(targets(s.id),panel.dest??(next && !next.terminal?next.id:flow.endId))}</select></label>`+button('route',T('Add'));
    card('result','circle-help',T('Add a result'),choose+(canReturn && panel.back?returnSelect:other));
  }
  let routes=waiting && !noAnswers?callHelp(T('When “{0}” ends, it reports one of these results and the card follows it. The names come from its end.',titleOf(s.calls))):'';
  if(waiting && !called && !results.length)routes+='<p>'+esc(T('No results listed: when it is done the card goes to “{0}”',destination))+'</p>';
  const gateText=T(results.length?'Gate: the card waits for your decision on every result.':'Gate: wait for your decision');
  const gateControl=edit?`<label class="check"><input type="checkbox" data-gate checked>${gateText}</label>`:small(gateText);
  let gate='';
  if(s.gate && results.length){
    card('gate','hand',T('Gate'),gateControl);
    gate=control('gate',icon('hand')+gateText,'step-line');
  }
  let branches=results.length?results.map(route).join(''):route({});
  if(back && !results.some(r=>r.key?.startsWith('return:')))branches+=route({name:'REJECTED',key:'return:'+s.id,extra:true});
  if(noAnswers)routes+=callHelp(T('“{0}” does not say how it can end.',called.title));
  if(edit && part==='result')newResult();
  const ask=edit && !s.gate?`<button class="part add-part" data-act="ask" ${locked?'disabled':''}>${icon('hand')}${T('Add a gate')}</button>`:'';
  const end=stage('Where it goes','<div class="surface">'+standard('Outputs')+'</div>'+gate+
    '<div class="branches exits">'+branches+'</div>'+adds(add('result','Add a result'),ask)+routes);
  const undo=edit && canUndo?`<div class="step-undo" role="status">${T('Removed')} ${button('restore-part',T('Undo'),'',locked,'text-action')}</div>`:'';
  const missing=omitted(flow.stages[i],host.kind==='paseo').map(k=>k==='tell'?T('Return instructions'):k);
  const message=missing.length?T('See {0} in {1}',missing.join(T(', ')),flow.path):
    T('Everything written for this step is here');
  return header+'<div class="panel-body">'+start+work+end+
    '<small class="coverage">'+icon(missing.length?'circle-help':'circle-check')+esc(message)+'</small></div>'+undo+popup;
}

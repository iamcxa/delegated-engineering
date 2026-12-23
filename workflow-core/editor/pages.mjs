import { read, sections, clauses, handOffSentence, instructions } from '../writer/document.mjs';
import { mergeStandard, wholeStep } from './standard.mjs';
import { batch } from '../writer/actions.mjs';

export const pathOf = workflow => 'docs/' + workflow + '/README.md';
export function workflowOf(pages, workflow, marks = {}) {
  const path = pathOf(workflow), text = pages[path];
  const model = read({ path, text });
  const lines = text.replaceAll('\r\n', '\n').split('\n'), spans = sections(lines.join('\n'));
  const terminal = model.stages.find(s => s.terminal)?.name;
  const endId = model.stages.some(s=>!s.terminal && s.name==='end') ? '@end' : 'end';
  const allSteps = model.stages.map(s => {
    const span = spans.find(section => section.name === s.name);
    const body = span ? lines.slice(span.start + 1, span.end) : [];
    const rules = clauses(body.join('\n'));
    const working = new Set(rules.map(c => c.index));
    const handText = rules.filter(c => c.key === 'hands to' && (!s.calls || c.value !== handOffSentence(s.calls,s.wait))).map(c=>c.value);
    const index = model.stages.indexOf(s), next = model.stages[index+1]?.name;
    const transitions = model.lines.filter(l=>l.kind==='transition' && l.from===s.name);
    // Match routes_of() in bin/de_flow.py: implied order/return, then labels, then waited-for answers.
    const destinations = new Map();
    if(!transitions.length)destinations.set('PASSED',{to:next,implied:true});
    if(s['feedback-to'])destinations.set('REJECTED',{to:s['feedback-to'],key:'return:'+s.name});
    const words=s['feedback-to']?[...destinations.keys()]:[];
    for(const l of transitions) if(typeof l.label==='string'){
      words.push(l.label);destinations.set(l.label,{to:l.to,key:'result:'+s.name+':'+l.label});
    }
    if(s.calls && s.wait) for(const pair of s['on-result']??[]){
      const [name,to]=pair.split('=');words.push(name);destinations.set(name,{to:to==='next'?next:to,key:'answer:'+s.name+':'+name});
    }
    const routes=[...new Set(s.results??words)].map(name=>({name,...destinations.get(name)}));
    const prose=body.filter((_,i)=>!working.has(i)).join('\n').trim();
    const filler = prose === instructions;
    const how = filler ? '' : prose;
    const firstSentence=how.replace(/^#+\s+/,'').split(/(?<=[.!?])\s|(?<=[。！？])|\n/)[0]?.trim();
    return { ...s, id: s.name, title: s.title || s.name, what: s.description || '',
      how, handText, filler, excerpt:s.description || firstSentence, ask:s.gate,
      results: routes.map(r => ({ ...r, to: terminal && r.to === terminal ? endId : r.to })),
      call: s.calls ? {to: s.calls} : null, cards: marks[s.name]?.total, blocked: marks[s.name]?.blocked };
  });
  const header = lines.slice(1,lines.findIndex((l,i)=>i>0 && /^---[ \t]*$/.test(l)));
  const titleLine=header.find(l=>l.startsWith('title:'))?.slice(6).trim();
  let title=titleLine;
  if(titleLine?.startsWith('"')) {try{title=JSON.parse(titleLine);}catch{title=undefined;}}
  else if(titleLine?.startsWith("'"))title=titleLine.slice(1,-1).replaceAll("''","'");
  const heading=spans.find(s=>/^# /.test(lines[s.start]));
  const noun=key=>header.find(line=>line.startsWith(key+':'))?.match(/:\s*["']?([a-zA-Z][a-zA-Z -]*?)["']?\s*$/)?.[1];
  const entity=noun('entity-label')??'card',plural=noun('entity-label-plural')??entity+'s';
  return {...model, entity,plural,purpose:heading?lines.slice(heading.start+1,heading.end).join('\n').trim():'', title:title || (heading && lines[heading.start].slice(2).trim()) || workflow, allSteps, steps:allSteps.filter(s=>!s.terminal), terminal, endId, from: model['input-from'] ?? [], results: model['output-results'] ?? []};
}
const printable = v => JSON.stringify(v, (_,n)=>typeof n === 'bigint'?String(n):n);
const same = (a,b) => printable(a) === printable(b);
// Compare what each edit reads against the state immediately before it in each replay.
function context(pages, a) {
  if(a.kind==='make')return pages[pathOf(a.workflow)]??null;
  const flow = workflowOf(pages, a.workflow), s = flow.allSteps.find(x => x.id === a.stage);
  if (a.kind==='stage' || a.kind==='insert') return s ?? {after:a.after,next:flow.stages[flow.stages.findIndex(s=>s.name===a.after)+1]?.name};
  if(a.kind==='workflow-title')return flow.title;
  if(a.kind==='purpose')return flow.purpose;
  if(a.kind==='openers')return [flow.from,flow.on?.workflow_dispatch];
  if(a.kind==='io')return Object.fromEntries(Object.entries({from:'input-from',carries:'input-carries',results:'output-results',handsBack:'output-hands-back'}).filter(([k])=>k in a).map(([k,key])=>[k,flow[key]]));
  if(a.kind==='link'||a.kind==='unlink'){
    const target=a.to??s?.calls;
    const other=target && workflowOf(pages,target);
    return {calls:s?.calls,wait:s?.wait,with:s?.with,answers:s?.['on-result'],inputs:other?.inputs,results:other?.results,admitted:other?.from.includes(a.workflow+'/'+a.stage)};
  }
  if (!s) return null;
  if(a.kind==='if')return s.if??'';
  if(a.kind==='return-to' || a.kind==='no-loop')return [s['feedback-to'],s.rounds,s['on-limit'],s.tell];
  if (a.kind === 'how') return s.how;
  if (a.kind === 'describe') return s.what;
  if (a.kind === 'gate') return !!s.gate;
  if (a.kind === 'title') return s.title;
  if (a.kind === 'result') return s.results.find(r => r.name === a.label) ?? null;
  if (a.kind === 'rounds') return s.rounds ?? null;
  if (a.kind === 'on-limit') return s['on-limit'] ?? null;
  if (a.kind === 'skills') return s.skills ?? [];
  return pages[pathOf(a.workflow)];
}
export function carry(base, current, actions) {
  let old = {...base}, live = {...current};
  return actions.map(action => {
    let theirs;
    try {
      if(action.kind==='make'){
        old[pathOf(action.workflow)]??=null;live[pathOf(action.workflow)]??=null;
      }
      const before = old;
      theirs = context(live,action);
      old = {...old, ...batch({pages:old, actions:[action]}).pages};
      const original = context(before, action), mine = context(old, action);
      if (action.kind==='how' && theirs===null) return {action,conflict:{reason:'step removed'}};
      if (action.kind==='how' && original!==theirs) {
        const {parts,text}=mergeStandard(original,mine,theirs);
        const merged={...action,text};
        const written={...live,...batch({pages:live,actions:[merged]}).pages};
        if(context(written,merged)!==text)throw Error('instructions changed on readback');
        if(!parts.length)live=written;
        return {action:merged,source:text,conflict:parts.length?{parts,theirs}:undefined};
      }
      if (!same(original, theirs) && !same(mine, theirs)) {
        const choices = action.kind==='result' && original && !theirs ? workflowOf(live,action.workflow).steps.find(s=>s.id===action.stage)?.results.map(r=>r.name) : undefined;
        return { action, conflict: { mine, theirs, choices, label:action.label } };
      }
      live = {...live, ...batch({pages:live, actions:[action]}).pages};
      return { action };
    } catch (error) {
      if(action.kind==='how' && typeof theirs==='string'){
        const {parts}=wholeStep(action.text,theirs);
        return {action,source:action.text,conflict:{parts,theirs}};
      }
      return {action, conflict:{ reason:error.message }};
    }
  });
}

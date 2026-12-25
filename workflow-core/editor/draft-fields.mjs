import {workflowOf} from './pages.mjs';
export const pathsChanged=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].filter(p=>a[p]!==b[p]);

export function sameField(pages,a) {
  let f;
  try { f=workflowOf(pages,a.workflow); }catch{return false;}
  const s=f.allSteps.find(s=>s.id===a.stage);
  switch(a.kind){
    case 'workflow-title':return a.text===f.title;
    case 'purpose':return a.text===f.purpose;
    case 'describe':return a.text===s?.what;
    case 'how':return a.text===s?.how;
    case 'title':return a.text===s?.title;
    case 'if':return (a.text??'')===(s?.if??'');
    case 'gate':return a.on===!!s?.gate;
    case 'rounds':return String(a.rounds)===s?.rounds;
    case 'on-limit':return a.value===s?.['on-limit'];
    case 'return-to':return a.to===s?.['feedback-to'];
    case 'no-loop':return !s?.['feedback-to'];
    case 'result':{const r=s?.results.find(r=>r.name===a.label);return a.to===(r?.to===f.endId?f.terminal:r?.to??null);}
    case 'skills':return JSON.stringify(a.skills)===JSON.stringify((s?.skills??[]).map(k=>typeof k==='string'?{name:k}:{name:k.skill,if:k.if}));
    case 'io':return Object.entries({from:'input-from',results:'output-results',handsBack:'output-hands-back',carries:'input-carries'}).every(([k,field])=>!(k in a)||JSON.stringify(a[k])===JSON.stringify(f[field]??(k==='handsBack'?'':[])));
    default:return false;
  }
}

const kindWords={comment:'This entry has a comment in the file. Edit the file to remove it.','line-break':'Remove the line break. This field takes one line.','no-line':'Choose a return destination first.',forward:'Choose an earlier step for this return.',taken:'That name is already in use or unavailable.',gone:'The workflow or step is missing. Read the pages again.',clauses:'Check the section headings, code fences and working clauses.',locked:'This file cannot be written. Check its permissions.',node:'Writing requires Node.js 20.19.6 or later.',tool:'The workflow writer is unavailable.'};
export function refusalText(kind,action,T) {
  const word=kindWords[kind]??({rounds:'Enter a whole number greater than zero.',describe:'Enter a description on one line.',title:'Enter a name on one line.',if:'Enter a condition on one line.',how:'Enter instructions with complete code fences and no stage heading or working clause.',result:'Choose a valid result and destination.',io:'Use valid, distinct names for these inputs or results.',skills:'Choose a valid skill name and use it only once.',openers:'This opener has extra settings in the file. Edit the file to remove it.'})[action?.kind]??'The writer could not apply this change. Check the value and try again.';
  return T(word);
}
export function fieldSelector(a) {
  return ({'return-to':'[data-back]','no-loop':'[data-back]',rounds:'[data-rounds]','on-limit':'[data-limit]',skills:'.skill-picker',gate:'[data-gate]',link:'#step-link',unlink:'#step-link',result:'[data-result]',io:'[data-io]',stage:'#name',make:'[data-new=title]'})[a.kind]??('[data-field="'+a.kind+'"]');
}
export function entryDetails(entry,models,T,keptRoutes) {
  return entry.actions.map(a=>{
    const f=models[a.workflow],step=f?.allSteps.find(s=>s.id===a.stage);
    const next=keptRoutes?.get(a);
    if(next && !entry.error){
      const title=id=>f?.allSteps.find(s=>s.id===id)?.title??id;
      return [f?.title??a.workflow,step?.title??a.stage,a.label.trim()+' → '+title(a.to),'PASSED → '+title(next)].join(' · ');
    }
    const value=a.text??a.to??a.value??a.rounds??a.firstTitle??a.after??(a.skills?a.skills.map(s=>s.name+(s.if?' ('+s.if+')':'')).join(', '):a.on===true?T('On'):a.on===false?T('Off'):undefined)??a.from?.join(', ')??a.results?.join(', ')??a.carries?.join(', ')??a.handsBack;
    const place=step?.title??f?.title;
    const field=place && entry.label.startsWith(place+' · ')?entry.label.slice(place.length+3):entry.label;
    return [f?.title??a.workflow,step?.title??a.stage,field,a.label,value||T('None')].filter(Boolean).join(' · ');
  }).join('\n');
}

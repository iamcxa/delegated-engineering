export function workerText(step,titleOf,T) {
  const who=step.calls ? T('{0}, through its own steps',titleOf(step.calls))
    : step.fresh ? T('A new worker') : T('The worker already on this card');
  return step.worktree ? who+' · '+T('in its own working copy') : who;
}

export function resultTargets(flow,step,result){
  const waiting=step.wait && (result.key?.startsWith('answer:') || result.answer);
  const returning=result.key?.startsWith('return:');
  if(!waiting && !returning)return flow.allSteps.filter(s=>s.id!==step.id);
  const index=flow.allSteps.indexOf(step);
  return flow.allSteps.filter((_,i)=>i<index || waiting && i===index+1);
}

export function issueWords(code) {
  return ({
    section:'This step needs one matching section in the page.',
    'return-target':'Choose an earlier step for this return.',
    rounds:'Enter a whole number greater than zero.',
    'unexpected-results':'Choose a workflow to wait for before routing its answers.',
    'missing-workflow':'The workflow “{0}” is missing.',
    'unreadable-workflow':'The workflow “{0}” cannot be read.',
    'missing-opener':'The receiving workflow does not list this step as an opener.',
    input:'The hand-off and the receiving workflow specify different inputs.',
    'unknown-result':'The receiving workflow does not declare “{0}”.',
    'unanswered-result':'Choose where “{0}” goes after the hand-off.',
    'unreadable-page':'This page cannot be read.'
  })[code]??'Review this step before saving.';
}
export function extensionState(join,enabled,T) {
  return [join.uses,enabled===undefined?T('Setting unknown'):enabled.includes(join.uses)?T('On'):T('Off'),
    join.at==='before-report'?T('Before reporting'):join.at==='before-archive'?T('Before archiving'):join.at==='before'?T('Before the step'):join.at==='after'?T('After the step'):join.at||T('During the step'),
    join.if?T('Runs only if')+' '+join.if:''].filter(Boolean).join(' · ');
}

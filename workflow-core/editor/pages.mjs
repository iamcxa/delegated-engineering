import { read, sections, clauses } from '../writer/document.mjs';
import { batch } from '../writer/actions.mjs';

export const pathOf = workflow => 'docs/' + workflow + '/README.md';
export function workflowOf(pages, workflow, marks = {}) {
  const path = pathOf(workflow), text = pages[path];
  const model = read({ path, text });
  const lines = text.replaceAll('\r\n', '\n').split('\n'), spans = sections(lines.join('\n'));
  const terminal = model.stages.find(s => s.terminal)?.name;
  const steps = model.stages.filter(s => !s.terminal).map(s => {
    const span = spans.find(section => section.name === s.name);
    const body = span ? lines.slice(span.start + 1, span.end) : [];
    const working = new Set(clauses(body.join('\n')).map(c => c.index));
    const routes = model.lines.filter(l => l.kind === 'transition' && l.from === s.name && l.label)
      .map(l => ({ name: l.label, to: l.to, key: 'result:' + s.name + ':' + l.label }));
    for (const pair of s['on-result'] ?? []) {
      const [name, dest] = pair.split('=');
      const to = dest === 'next' ? model.stages[model.stages.indexOf(s) + 1]?.name : dest;
      routes.push({name, to, key: 'answer:' + s.name + ':' + name});
    }
    if (s['feedback-to']) routes.push({name: 'REJECTED', to: s['feedback-to'], key: 'return:' + s.name});
    for (const name of s.results ?? []) if (!routes.some(r => r.name === name)) routes.push({name, to: ''});
    return { ...s, id: s.name, title: s.title || s.name, what: s.description || '',
      how: body.filter((_, i) => !working.has(i)).join('\n').trim(), ask: s.gate,
      results: routes.map(r => ({ ...r, to: terminal && r.to === terminal ? 'end' : r.to })),
      call: s.calls ? {to: s.calls} : null, cards: marks[s.name]?.total, blocked: marks[s.name]?.blocked };
  });
  return {...model, steps, terminal, from: model['input-from'] ?? [], results: model['output-results'] ?? []};
}
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
// Compare what each edit reads against the state immediately before it in each replay.
function context(pages, a) {
  const flow = workflowOf(pages, a.workflow), s = flow.steps.find(x => x.id === a.stage);
  if (!s) return null;
  if (a.kind === 'how') return s.how;
  if (a.kind === 'describe') return s.what;
  if (a.kind === 'gate') return !!s.gate;
  if (a.kind === 'title') return s.title;
  if (a.kind === 'result') return s.results.find(r => r.name === a.label) ?? null;
  if (a.kind === 'skills') return s.skills ?? [];
  return pages[pathOf(a.workflow)];
}
export function carry(base, current, actions) {
  let old = {...base}, live = {...current};
  return actions.map(action => {
    try {
      const before = old;
      old = {...old, ...batch({pages:old, actions:[action]}).pages};
      const original = context(before, action), theirs = context(live, action), mine = context(old, action);
      if (!same(original, theirs) && !same(mine, theirs)) return { action, conflict: { mine, theirs } };
      live = {...live, ...batch({pages:live, actions:[action]}).pages};
      return { action };
    } catch (error) {
      return {action, conflict:{ reason:error.message }};
    }
  });
}

import { frontmatter } from './frontmatter.mjs';
import { sections, clauses } from './document.mjs';

function wrongHandOff(pages, target, text) {
  if (!target || !text.split(/[^A-Za-z0-9_-]+/).includes(target)) return true;
  for (const [, name] of text.matchAll(/`([^`]+)`/g)) {
    if (name !== target && typeof pages[`docs/${name}/README.md`] === 'string') return true;
  }
  return false;
}

// A host can inspect pages without publishing them or spawning the DE CLI.
// Check structural problems and edges that can be resolved in this page set.
export function problems(pages, workflow) {
  const path = `docs/${workflow}/README.md`;
  const issues = [];
  const report = (code, fields = {}) => issues.push({ path, code, ...fields });
  try {
    const text = pages[path].replaceAll('\r\n', '\n');
    const header = frontmatter(text);
    const headings = sections(text), lines = text.split('\n');
    const stages = header.stages.states;
    for (const [i, state] of stages.entries()) {
      const stage = state.name;
      const spans = headings.filter(h => h.name === stage);
      if (spans.length !== 1) report('section', { stage });
      if (spans.length) {
        const {start, end} = spans[0];
        const body = lines.slice(start + 1, end).join('\n');
        if (clauses(body).some(c => c.key === 'hands to' && wrongHandOff(pages, state.calls, c.value)))
          report('hand-text', {stage});
      }
      if ('feedback-to' in state && !stages.slice(0, i).some((s) => s.name === state['feedback-to']))
        report('return-target', { stage, target: state['feedback-to'] });
      if (
        'rounds' in state &&
        !((typeof state.rounds === 'bigint' || Number.isInteger(state.rounds)) && state.rounds > 0)
      )
        report('rounds', { stage, value: state.rounds });
      if (state['on-result'] && !(state.calls && state.wait)) report('unexpected-results', { stage });
      if (!state.calls) continue;
      const target = state.calls;
      const called = pages[`docs/${target}/README.md`];
      if (typeof called !== 'string') {
        report('missing-workflow', { stage, target });
        continue;
      }
      let other;
      try {
        other = frontmatter(called.replaceAll('\r\n', '\n'));
      } catch {
        report('unreadable-workflow', { stage, target });
        continue;
      }
      const valid = other['input-from'] ?? [];
      if (!valid.includes('any') && !valid.includes(workflow + '/' + stage))
        report('missing-opener', { stage, target });
      if (state.with && other.inputs) {
        for (const key of new Set([...Object.keys(state.with), ...Object.keys(other.inputs)]))
          if (Object.hasOwn(state.with, key) !== Object.hasOwn(other.inputs, key))
            report('input', { stage, target, key });
      }
      const results = other['output-results'] ?? [];
      const answers = (state['on-result'] ?? []).map((pair) => pair.split('=')[0]);
      for (const result of answers)
        if (!results.includes(result)) report('unknown-result', { stage, target, result });
      if (state.wait)
        for (const result of results)
          if (!answers.includes(result)) report('unanswered-result', { stage, target, result });
    }
  } catch {
    report('unreadable-page');
  }
  return issues;
}

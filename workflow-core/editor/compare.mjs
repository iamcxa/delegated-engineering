// Compare the public parts of workflow pages. Keep path and step identities even
// for deletions, so Review can open their original version.
import { read, sections } from '../writer/document.mjs';

const stable = value => JSON.stringify(value, (_, item) => {
  if (typeof item === 'bigint') return String(item);
  if (item && typeof item === 'object' && !Array.isArray(item))
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  return item;
});

function parts(path, text) {
  if (text == null) return new Map();
  const flow = read({ path, text });
  const rows = text.replaceAll('\r\n', '\n').split('\n');
  const spans = sections(rows.join('\n'));
  const sectionText = span => rows.slice(span.start + 1, span.end).join('\n').trim();
  const heading = spans.find(span => /^# /.test(rows[span.start]));
  const items = new Map([
    ['@start', { from: flow['input-from'], brings: flow['input-carries'], inputs: flow.inputs, on: flow.on }],
    ['@end', { results: flow['output-results'], leaves: flow['output-hands-back'], outputs: flow.outputs, end: flow.end }],
    ['@wf', { title: heading && rows[heading.start].slice(2), purpose: heading && sectionText(heading), description: flow.description, load: flow.load, defaults: flow.defaults }],
  ]);
  for (const stage of flow.stages) {
    const span = spans.find(item => item.name === stage.name);
    const { name, title, description, skills, gate, calls, wait, with: give, results, 'on-result': back, ...rest } = stage;
    const routes = flow.lines.filter(line => line.kind === 'transition' && line.from === name);
    items.set(name, { title, what: description, how: span && sectionText(span), skills, ask: gate,
      call: { calls, wait, give }, results: { results, back, routes }, ...rest });
  }
  return items;
}

export function comparePages(previous, current) {
  const changes = [];
  for (const path of new Set([...Object.keys(previous), ...Object.keys(current)])) {
    if (previous[path] === current[path]) continue;
    const before = parts(path, previous[path]), after = parts(path, current[path]);
    const oldOrder = [...before.keys()].filter(key => !key.startsWith('@') && after.has(key));
    const newOrder = [...after.keys()].filter(key => !key.startsWith('@') && before.has(key));
    for (const stage of new Set([...after.keys(), ...before.keys()])) {
      const was = before.get(stage), now = after.get(stage);
      const row = { path, workflow: path.split('/')[1], stage, title: (now ?? was).title ?? stage };
      if (!was || !now) {
        changes.push({ ...row, kind: now ? 'new' : 'deleted', parts: [] });
        continue;
      }
      const changed = [...new Set([...Object.keys(was), ...Object.keys(now)])]
        .filter(part => stable(was[part]) !== stable(now[part]));
      if (oldOrder.indexOf(stage) !== newOrder.indexOf(stage)) changed.push('order');
      if (changed.length) changes.push({ ...row, kind: 'changed', parts: changed });
    }
  }
  return changes;
}


export function compareSnapshots(previous,current) {
  if(!previous)return [];
  const damaged=new Set([...(previous.unreadable??[]),...(current.unreadable??[])].map(file=>file.path));
  const changes=[];
  for(const path of new Set([...Object.keys(previous.pages),...Object.keys(current.pages)])){
    if(damaged.has(path)||previous.pages[path]===current.pages[path])continue;
    try {changes.push(...comparePages({[path]:previous.pages[path]},{[path]:current.pages[path]}));}
    catch { /* The damaged-page notice names parse failures. */ }
  }
  return changes;
}

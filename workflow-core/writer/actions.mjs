import { read, write, sections, clauses, itemRange } from './document.mjs';

const pathOf = (name) => `docs/${name}/README.md`;
const namePattern = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
const legacy = new Set(
  'add stage io call describe if gate skills branch back-to rounds on-limit tell no-loop'.split(' '),
);

function requireEdit(condition, message) {
  if (!condition) throw Error(message);
}
function name(value) {
  requireEdit(typeof value === 'string' && namePattern.test(value), 'invalid workflow or stage name');
  return value;
}
function oneLine(value) {
  requireEdit(
    typeof value === 'string' && value.trim() && !/[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]/.test(value),
    'expected one line',
  );
  return value.trim();
}
// Bounds of the nested entries of a block, excluding following comments and blanks.
function blockEnd(rows, start, indent) {
  let end = start + 1;
  for (let i = end; i < rows.length; i++) {
    if (!rows[i].trim() || rows[i].trimStart().startsWith('#')) continue;
    if (rows[i].search(/\S/) <= indent) break;
    end = i + 1;
  }
  return end;
}
class DocumentSet {
  constructor(pages) {
    this.pages = { ...pages };
  }
  page(workflow) {
    const path = pathOf(name(workflow));
    requireEdit(Object.hasOwn(this.pages, path), 'missing base page ' + path);
    return this.pages[path];
  }
  model(workflow) {
    return read({ path: pathOf(workflow), text: this.page(workflow) });
  }
  patch(workflow, pattern, replacement) {
    const original = this.page(workflow);
    const text = original.replaceAll('\r\n', '\n');
    requireEdit(pattern.test(text), 'cannot locate lines to edit in ' + pathOf(workflow));
    const after = text.replace(pattern, replacement);
    this.pages[pathOf(workflow)] = original.includes('\r\n') ? after.replaceAll('\n', '\r\n') : after;
  }
  section(workflow, stage, replace) {
    const page = this.page(workflow);
    const newline = page.includes('\r\n') ? '\r\n' : '\n';
    const rows = page.split(newline);
    const spans = sections(rows.join('\n')).filter((s) => s.name === stage);
    requireEdit(spans.length === 1 && !spans[0].openFence, 'missing, duplicated or unclosed stage section');
    const { start, end } = spans[0];
    const tail = rows.slice(end).join(newline);
    const body = rows.slice(start + 1, end).join('\n') + (end < rows.length ? '\n' : '');
    const text = replace(null, rows[start] + '\n', body);
    this.pages[pathOf(workflow)] =
      rows.slice(0, start).join(newline) + newline + text.replaceAll('\n', newline) + tail;
  }
  item(workflow, table, index, update) {
    const page = this.page(workflow);
    const newline = page.includes('\r\n') ? '\r\n' : '\n';
    const rows = page.split(newline);
    const [start, end] = itemRange(rows, table, index);
    rows.splice(start, end - start, ...update(rows.slice(start, end)));
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  field(action) {
    const path = pathOf(action.workflow);
    this.pages[path] = write({ path, text: this.page(action.workflow), action });
  }
  opener(target, workflow, stage, admit) {
    const key = workflow + '/' + stage;
    const model = this.model(target);
    const listed = model.on?.workflow_call?.from ?? [];
    requireEdit(Array.isArray(listed), 'invalid workflow_call.from');
    const keys = listed.map((entry) => (typeof entry === 'string' ? entry : entry.flow + '/' + entry.step));
    const from = model['input-from'] ?? [
      ...keys,
      ...(model.on?.schedule ?? []).map((entry) => 'outside: ' + entry.name),
      ...(model.on && Object.hasOwn(model.on, 'workflow_dispatch') ? ['person'] : []),
    ];
    if (from.includes(key) !== admit || (!model['input-from'] && admit)) {
      const keep = from.filter((entry) => entry !== key);
      this.field({ kind: 'io', workflow: target, from: admit ? [...keep, key] : keep });
    }
    if (!model.on || keys.includes(key) === admit) return;

    const page = this.page(target);
    const newline = page.includes('\r\n') ? '\r\n' : '\n';
    const rows = page.split(newline);
    const on = rows.findIndex((line) => /^on:/.test(line));
    const find = (start, indent, pattern) => {
      const end = blockEnd(rows, start, indent);
      return rows.findIndex((line, i) => i > start && i < end && pattern.test(line));
    };
    const call = find(on, 0, /^  workflow_call:/);
    const openers = call < 0 ? -1 : find(call, 2, /^    from:/);
    const pair = ['      - flow: ' + workflow, '        step: ' + stage];
    if (call < 0) {
      rows[on] = 'on:';
      rows.splice(on + 1, 0, '  workflow_call:', '    from:', ...pair);
    } else if (openers < 0) {
      rows[call] = '  workflow_call:';
      rows.splice(call + 1, 0, '    from:', ...pair);
    } else if (/^    from: +\[/.test(rows[openers])) {
      const remaining = keys.filter((who) => who !== key);
      // Inline lists have only scalar entries in the page grammar.
      if (admit) remaining.push(key);
      rows[openers] = '    from: [' + remaining.map((who) => JSON.stringify(who)).join(', ') + ']';
    } else if (admit) {
      rows.splice(blockEnd(rows, openers, 4), 0, ...pair);
    } else if (keys.length === 1) {
      const onlyCallKey = Object.keys(model.on.workflow_call).length === 1;
      const first = onlyCallKey ? call : openers;
      rows.splice(first, blockEnd(rows, openers, 4) - first);
      if (onlyCallKey && Object.keys(model.on).length === 1) rows[on] = 'on: {}';
    } else {
      const end = blockEnd(rows, openers, 4);
      const entries = [];
      for (let i = openers + 1; i < end; i++) if (/^      - /.test(rows[i])) entries.push(i);
      requireEdit(entries.length === keys.length, 'cannot locate workflow_call.from entries');
      const first = entries[keys.indexOf(key)];
      rows.splice(first, blockEnd(rows, first, 6) - first);
    }
    this.pages[pathOf(target)] = rows.join(newline);
  }
  link(action, state) {
    const { workflow, stage, to } = action;
    const linking = action.kind === 'link';
    if (linking) {
      name(to);
      requireEdit(
        to !== workflow && (!state.calls || state.calls === to),
        'unlink the existing target first',
      );
      this.opener(to, workflow, stage, true);
    } else if (state.calls) this.opener(state.calls, workflow, stage, false);
    this.field(linking ? { ...action, kind: 'call' } : { kind: 'call', workflow, stage, none: true });
    this.section(workflow, stage, (_, heading, body) => {
      const rows = body.split('\n');
      for (const { index } of clauses(body)
        .filter((c) => c.key === 'hands to')
        .reverse())
        rows.splice(index, rows[index + 1] === '' ? 2 : 1);
      const kept = rows.join('\n');
      if (!linking) return heading + kept;
      const clause = `- **hands to:** Open a card in ${to} (\`${to}\`). ${action.wait ? 'Wait for its result.' : 'Do not wait for it.'}\n\n`;
      return heading + kept + clause;
    });
  }
  route(workflow, edge, destination) {
    const transitions = this.model(workflow).lines.filter((line) => line.kind === 'transition');
    const at = transitions.findIndex(
      (line) => line.from === edge.from && line.to === edge.to && line.label === edge.label,
    );
    requireEdit(at >= 0, 'incoming result disappeared');
    this.item(workflow, 'transitions', at, (rows) =>
      rows.map((row) => (row.slice(6).startsWith('to:') ? row.slice(0, 6) + 'to: ' + destination : row)),
    );
  }
  remove(action, model, state) {
    const { workflow, stage, routes, hand } = action;
    requireEdit(
      hand === null || (hand !== stage && model.stages.some((s) => s.name === hand && !s.calls)),
      'choose a surviving stage without a hand-off',
    );
    requireEdit(!state.initial && !state.terminal, 'cannot delete an initial or terminal stage');
    const names = model.stages.map((s) => s.name);
    const at = names.indexOf(stage);
    const destination = (key) => {
      const to = routes?.[key];
      requireEdit(names.includes(to) && to !== stage, 'missing destination for ' + key);
      return to;
    };
    requireEdit(
      destination('order:' + names[at - 1]) === names[at + 1],
      'order must lead to surviving successor',
    );
    if (state.calls) {
      // Copy the existing with block verbatim. Re-encoding its nested values can
      // change their scalar types, significant digits, comments or quoting.
      const rows = this.page(workflow).split(/\r?\n/);
      const [first, last] = itemRange(rows, 'states', at);
      const withAt = rows.findIndex((line, i) => i >= first && i < last && line.slice(6).startsWith('with:'));
      const passed = [];
      if (withAt >= 0) {
        passed.push('      ' + rows[withAt].slice(6));
        for (let i = withAt + 1; i < last; i++) {
          if (rows[i].trim() && !rows[i].trimStart().startsWith('#') && !rows[i].startsWith('        '))
            break;
          passed.push(rows[i]);
        }
      }
      this.link({ kind: 'unlink', workflow, stage }, state);
      if (hand) {
        this.apply({
          kind: 'link',
          workflow,
          stage: hand,
          to: state.calls,
          wait: state.wait,
          on: state['on-result'],
        });
        if (passed.length) this.item(workflow, 'states', names.indexOf(hand), (rows) => [...rows, ...passed]);
      }
    }
    for (const edge of model.lines.filter((line) => line.kind === 'transition' && line.to === stage))
      this.route(workflow, edge, destination('result:' + edge.from + ':' + edge.label));
    for (const s of model.stages) {
      if (s['feedback-to'] === stage)
        this.field({ kind: 'back-to', workflow, stage: s.name, to: destination('return:' + s.name) });
      if (s['on-result']?.some((item) => item.endsWith('=' + stage))) {
        const on = s['on-result'].map((item) => {
          const [result, to] = item.split('=');
          return to === stage ? result + '=' + destination('answer:' + s.name + ':' + result) : item;
        });
        this.field({ kind: 'call', workflow, stage: s.name, to: s.calls, wait: s.wait, on });
      }
    }
    this.item(workflow, 'states', at, () => []);
    this.section(workflow, stage, () => '');
    const transitions = model.lines.filter((e) => e.kind === 'transition');
    for (let i = transitions.length - 1; i >= 0; i--)
      if (transitions[i].from === stage) this.item(workflow, 'transitions', i, () => []);
    if (transitions.length && transitions.every((edge) => edge.from === stage))
      this.patch(workflow, /^  transitions:[ \t]*$/m, () => '  transitions: []');
  }
  apply(action) {
    const { workflow, stage, kind } = action;
    this.page(workflow);
    if (legacy.has(kind)) {
      // The public io command supplies one --from per opener.
      this.field(kind === 'io' && action.from?.length === 0 ? { ...action, from: undefined } : action);
      return;
    }
    name(stage);
    if (kind === 'make') {
      const title = oneLine(action.title),
        first = oneLine(action.firstTitle);
      requireEdit(stage !== 'done', 'first stage cannot also be done');
      this.field({ kind: 'add', workflow });
      this.patch(workflow, /name: start/, () => 'name: ' + stage + '\n      title: ' + JSON.stringify(first));
      this.patch(workflow, /### `start`/, () => '### `' + stage + '`');
      this.patch(workflow, /^# .*$/m, () => '# ' + title);
      this.patch(workflow, /^entity-type:/m, () => 'title: ' + JSON.stringify(title) + '\nentity-type:');
      return;
    }
    const model = this.model(workflow);
    if (kind === 'insert') {
      requireEdit(action.reach?.length, 'name incoming results');
      this.field({ ...action, kind: 'stage' });
      for (const result of action.reach) {
        const edges = model.lines.filter(
          (e) => e.kind === 'transition' && e.from === result.from && e.label === result.label,
        );
        requireEdit(edges.length === 1, 'incoming result missing or ambiguous');
        this.route(workflow, edges[0], stage);
      }
      return;
    }
    const state = model.stages.find((s) => s.name === stage);
    requireEdit(state, 'step gone');
    if (kind === 'title') {
      const line = '      title: ' + JSON.stringify(oneLine(action.text));
      this.item(workflow, 'states', model.stages.indexOf(state), (rows) => {
        const at = rows.findIndex((row) => row.slice(6).startsWith('title:'));
        if (at < 0) rows.splice(1, 0, line);
        else rows[at] = rows[at].slice(0, 6) + line.slice(6);
        return rows;
      });
    } else if (kind === 'how') {
      requireEdit(typeof action.text === 'string' && action.text.trim(), 'expected stage instructions');
      this.section(workflow, stage, (_, head, body) => {
        const kept = clauses(body).map(({ row }) => row + '\n');
        return (
          head +
          '\n' +
          action.text.replace(/\r\n?/g, '\n') +
          '\n\n' +
          kept.join('') +
          (kept.length ? '\n' : '')
        );
      });
    } else if (kind === 'link' || kind === 'unlink') this.link(action, state);
    else if (kind === 'delete') this.remove(action, model, state);
    else throw Error('unknown action');
  }
}

export function changedPages(before, after) {
  return Object.fromEntries(Object.entries(after).filter(([path, text]) => text !== before[path]));
}

export function batch({ pages, actions }) {
  requireEdit(
    pages && typeof pages === 'object' && !Array.isArray(pages) && Array.isArray(actions),
    'invalid edit request',
  );
  const docs = new DocumentSet(pages);
  for (const [index, action] of actions.entries()) {
    try {
      docs.apply(action);
      for (const [path, text] of Object.entries(docs.pages)) {
        if (text !== pages[path]) read({ path, text });
      }
    } catch (error) {
      throw Error(index + ': ' + error.message);
    }
  }
  return { pages: changedPages(pages, docs.pages) };
}

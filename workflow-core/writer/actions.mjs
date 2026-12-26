import { read, write, sections, clauses, itemRange, hasSeparator, handOffSentence, reservedName } from './document.mjs';
import { frontmatter, scalar } from './frontmatter.mjs';
import actions from './actions.json' with { type: 'json' };

export { read };
export { problems } from './problems.mjs';

const pathOf = (name) => `docs/${name}/README.md`;
const namePattern = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
const legacy = new Set(
  'add stage io call describe if gate skills branch back-to rounds on-limit tell no-loop'.split(' '),
);

function requireEdit(condition, message, kind = 'other') {
  if (!condition) throw Object.assign(Error(message), { kind });
}
function name(value) {
  requireEdit(typeof value === 'string' && namePattern.test(value), 'invalid workflow or stage name');
  return value;
}
function singleSection(text) {
  const probe = sections('---\n---\n### `probe`\n' + text);
  return probe.length === 1 && !probe[0].openFence;
}
function checkLineBreaks(value) {
  if (typeof value === 'string')
    requireEdit(!/[\r\n\v\f\x1c-\x1e\x85\u2028\u2029]/.test(value), 'remove the line break from this one-line field', 'line-break');
  else if (value && typeof value === 'object') Object.values(value).forEach(checkLineBreaks);
}
function oneLine(value) {
  requireEdit(typeof value === 'string' && value.trim(), 'expected one line');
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
const indentOf = (row) => row.length - row.trimStart().length;
// A comment inside the entry at rows[first], or indented under it after its last line.
function commented(rows, first) {
  const indent = indentOf(rows[first]);
  const end = blockEnd(rows, first, indent);
  const isComment = (row) => row.trimStart().startsWith('#');
  if (rows.slice(first, end).some(isComment)) return true;
  for (let i = end; i < rows.length; i++) {
    if (!rows[i].trim()) continue;
    if (!isComment(rows[i])) return false;
    if (indentOf(rows[i]) > indent) return true;
  }
  return false;
}
// Quoted where either reader would not take the bare word as text.
const plain = (word) =>
  /^[A-Za-z][A-Za-z0-9_./-]*$/.test(word) && !/^(?:true|false|yes|no|on|off|null|nan|inf|y|n)$/i.test(word)
    ? word
    : JSON.stringify(word);
const timer = (entry) => 'outside: ' + (entry.name ?? entry.cron);
const quoted = (items) => '[' + items.map((item) => JSON.stringify(item)).join(', ') + ']';
const sameItems = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
function freeText(value) {
  requireEdit(!/[\x00-\x08\x0e-\x1f\x7f]/.test(oneLine(value)), 'remove the control character');
  return value.trim();
}
// A quote opens quoted text only where the value starts with it.
const commentAfter = (row) => /(?:^|\s)#/.test(row.replace(/^([^:]*:\s*)(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/, '$1'));
// The text a written value reads as, or undefined where it is not text.
function textOf(source) {
  try {
    const value = scalar(source, false);
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}
// Where a line indented `indent` goes at or after rows[at]: past the comments that belong to the entry above.
function past(rows, at, indent) {
  for (let i = at; i < rows.length; i++) {
    if (!rows[i].trim()) continue;
    if (!rows[i].trimStart().startsWith('#') || indentOf(rows[i]) <= indent) break;
    at = i + 1;
  }
  return at;
}
// The front matter keys in the order the shipped pages have them: where an absent one is added.
const pageKeys = ['commissioned-by', 'title', 'entity-type', 'id-style', 'entity-label', 'entity-label-plural',
  'trunk', 'adr-path', 'migrations-path', 'extensions', 'state', 'generated-from', 'input-carries', 'input-from',
  'output-results', 'output-hands-back', 'description', 'load', 'on', 'inputs', 'outputs', 'stages'];
const pageFields = { description: 'description', entityType: 'entity-type', entityLabel: 'entity-label',
  entityLabelPlural: 'entity-label-plural', trunk: 'trunk', state: 'state' };
const extensionName = /^[a-z][a-z0-9-]*$/;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// The direct entries of the map or list opened on rows[at], and where a new one goes.
function children(rows, at) {
  const end = blockEnd(rows, at, indentOf(rows[at]));
  const nested = [];
  for (let i = at + 1; i < end; i++)
    if (rows[i].trim() && !rows[i].trimStart().startsWith('#')) nested.push(i);
  const indent = nested.length ? indentOf(rows[nested[0]]) : indentOf(rows[at]) + 2;
  return { end, pad: ' '.repeat(indent), lines: nested.filter((i) => indentOf(rows[i]) === indent) };
}
const keyed = (rows, at, key) => children(rows, at).lines.find((i) => rows[i].trimStart().startsWith(key + ':'));
function openKey(rows, at, key) {
  let i = keyed(rows, at, key);
  if (i === undefined) {
    const { pad, end } = children(rows, at);
    rows.splice((i = end), 0, pad + key + ':');
  } else rows[i] = rows[i].replace(/: *\{\} *$/, ':');
  return i;
}
// Neither reader accepts a key with nothing under it.
function closeEmpty(rows, at, empty = ' {}') {
  if (rows[at].trimEnd().endsWith(':') && !children(rows, at).lines.length) rows[at] += empty;
}
// Make the list on rows[at], read as `present`, hold `wanted`. An entry that stays keeps its lines.
function relist(rows, at, present, wanted, { lines, key = (entry) => entry, known = [] }) {
  if (/^[^:]*: *\[/.test(rows[at])) {
    rows[at] = rows[at].replace(/\[.*$/, () => quoted(wanted));
    return;
  }
  const starts = children(rows, at).lines;
  requireEdit(starts.length === present.length, 'cannot locate list entries');
  const missing = new Set(wanted);
  const dropped = present.flatMap((entry, n) => (missing.delete(key(entry)) ? [] : [[entry, starts[n]]]));
  for (const [entry, first] of dropped.reverse()) {
    requireEdit(
      typeof entry !== 'object' || Object.keys(entry).every((k) => known.includes(k)),
      'the opener ' + key(entry) + ' has additional settings',
    );
    requireEdit(!commented(rows, first), 'move the comment before removing ' + key(entry), 'comment');
    rows.splice(first, blockEnd(rows, first, indentOf(rows[first])) - first);
  }
  const { end, pad } = children(rows, at);
  rows.splice(end, 0, ...[...missing].flatMap(lines).map((line) => pad + line));
}
class DocumentSet {
  constructor(pages) {
    this.pages = { ...pages };
  }
  page(workflow) {
    const path = pathOf(name(workflow));
    requireEdit(Object.hasOwn(this.pages, path), 'missing base page ' + path);
    const text = this.pages[path];
    requireEdit(text == null || typeof text === 'string' && !(text.includes('\r') && /\r(?!\n)|(?<!\r)\n/.test(text)), 'invalid page or mixed line endings');
    return text;
  }
  model(workflow) {
    const text = this.page(workflow);
    requireEdit(typeof text === 'string', 'workflow ' + workflow + ' does not exist', 'gone');
    return read({ path: pathOf(workflow), text });
  }
  patch(workflow, pattern, replacement) {
    const original = this.page(workflow);
    const text = original.replaceAll('\r\n', '\n');
    requireEdit(pattern.test(text), 'cannot locate lines to edit in ' + pathOf(workflow));
    const after = text.replace(pattern, replacement);
    this.pages[pathOf(workflow)] = original.includes('\r\n') ? after.replaceAll('\n', '\r\n') : after;
  }
  section(workflow, stage, replace, repair = false) {
    const page = this.page(workflow);
    const newline = page.includes('\r\n') ? '\r\n' : '\n';
    const rows = page.split(newline);
    const spans = sections(rows.join('\n')).filter((s) => s.name === stage);
    requireEdit(spans.length === 1 && (repair || !spans[0].openFence), 'missing, duplicated or unclosed stage section', 'clauses');
    if (repair && spans[0].openFence) {
      const next = rows.findIndex((line, i) => i > spans[0].start && /^ {0,3}#{1,3}\s/.test(line));
      if (next >= 0) spans[0].end = next;
    }
    const { start, end } = spans[0];
    const tail = rows.slice(end).join(newline);
    const body = rows.slice(start + 1, end).join('\n') + (end < rows.length ? '\n' : '');
    const text = replace(spans[0], rows[start] + '\n', body);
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
  // A page may state these fields a second time in blocks (docs/adr/0012); `check` compares the two.
  restate(workflow, action) {
    const model = this.model(workflow);
    const page = this.page(workflow);
    const newline = page.includes('\r\n') ? '\r\n' : '\n';
    const rows = page.split(newline);
    const said = (field, key) => (action[field] === undefined ? undefined : model[key]);
    const carries = said('carries', 'input-carries'), from = said('from', 'input-from'),
      results = said('results', 'output-results'), handsBack = said('handsBack', 'output-hands-back');
    const block = (key, value, update) => {
      if (value === undefined || !model[key]) return;
      const at = rows.findIndex((row) => row.startsWith(key + ':'));
      rows[at] = rows[at].replace(/: *\{\} *$/, ':');
      update(at);
      closeEmpty(rows, at);
    };
    block('inputs', carries, (at) => {
      for (const key of Object.keys(model.inputs)) {
        if (carries.includes(key)) continue;
        const first = keyed(rows, at, key);
        requireEdit(!commented(rows, first), 'move the comment before removing ' + key, 'comment');
        rows.splice(first, blockEnd(rows, first, indentOf(rows[first])) - first);
      }
      for (const key of carries) {
        if (Object.hasOwn(model.inputs, key)) continue;
        const { end, pad } = children(rows, at);
        rows.splice(end, 0, pad + key + ': {}');
      }
    });
    block('on', from, (at) => {
      const manual = keyed(rows, at, 'workflow_dispatch');
      if (from.includes('person') && manual === undefined)
        rows.splice(at + 1, 0, children(rows, at).pad + 'workflow_dispatch: {}');
      else if (!from.includes('person') && manual !== undefined) {
        requireEdit(!Object.keys(model.on.workflow_dispatch ?? {}).length, 'this manual opener has additional settings');
        requireEdit(!commented(rows, manual), 'move the comment before removing person', 'comment');
        rows.splice(manual, 1);
      }

      const calls = from.filter((who) => who !== 'person' && !who.startsWith('outside: '));
      const listed = model.on.workflow_call?.from ?? [];
      requireEdit(Array.isArray(listed), 'invalid workflow_call.from');
      const caller = (entry) => (typeof entry === 'string' ? entry : entry.flow + '/' + entry.step);
      if (!sameItems(listed.map(caller), calls)) {
        const call = openKey(rows, at, 'workflow_call');
        const list = openKey(rows, call, 'from');
        relist(rows, list, listed, calls, {
          key: caller,
          known: ['flow', 'step'],
          lines: (who) => {
            const [flow, step] = who.split('/');
            return step ? ['- flow: ' + plain(flow), '  step: ' + plain(step)] : ['- ' + plain(who)];
          },
        });
        if (rows[list].trimEnd().endsWith(':') && !children(rows, list).lines.length) rows.splice(list, 1);
        closeEmpty(rows, call);
      }

      const outside = from.filter((who) => who.startsWith('outside: '));
      const timed = model.on.schedule ?? [];
      requireEdit(Array.isArray(timed) && timed.every((entry) => typeof entry === 'object'), 'invalid on.schedule');
      if (!sameItems(timed.map(timer), outside)) {
        const list = openKey(rows, at, 'schedule');
        rows[list] = rows[list].replace(/: *\[ *\] *$/, ':');
        relist(rows, list, timed, outside, {
          key: timer,
          known: ['name'],
          lines: (who) => ['- name: ' + JSON.stringify(who.slice('outside: '.length))],
        });
        if (!children(rows, list).lines.length) rows.splice(list, 1);
      }
    });
    block('outputs', results ?? handsBack, (at) => {
      // An empty block gets both halves (docs/adr/0027); the one not given is what the page's line says.
      if (!Object.keys(model.outputs).length) {
        const { end, pad } = children(rows, at);
        rows.splice(end, 0, pad + 'results: ' + quoted(model['output-results'] ?? []),
          pad + 'description: ' + JSON.stringify(model['output-hands-back'] ?? ''));
        return;
      }
      // `check` compares a field only where the block states it, so none is added.
      const stated = (key, value) => value !== undefined && Object.hasOwn(model.outputs, key);
      const put = (key, text) => {
        const i = keyed(rows, at, key);
        requireEdit(blockEnd(rows, i, indentOf(rows[i])) === i + 1, 'outputs.' + key + ' has additional settings');
        rows[i] = rows[i].replace(/:.*$/, () => ': ' + text);
      };
      if (stated('results', results)) {
        const present = model.outputs.results;
        if (!Array.isArray(present)) put('results', quoted(results));
        else if (!sameItems(present, results)) {
          const list = keyed(rows, at, 'results');
          relist(rows, list, present, results, { lines: (result) => ['- ' + JSON.stringify(result)] });
          closeEmpty(rows, list, ' []');
        }
      }
      if (stated('description', handsBack) && model.outputs.description !== handsBack)
        put('description', JSON.stringify(handsBack));
    });
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  // see docs/adr/0027-a-command-may-write-any-field-of-a-workflow-page.md
  pageFields(workflow, action) {
    const model = this.model(workflow);
    const page = this.page(workflow);
    const newline = page.includes('\r\n') ? '\r\n' : '\n';
    const rows = page.split(newline);
    const header = () => rows.findIndex((row, i) => i > 0 && /^---[ \t]*$/.test(row));
    const rowOf = (key) => rows.findIndex((row, i) => i < header() && row.startsWith(key + ':'));
    // A comment indented deeper than the next key belongs to what is above it.
    const above = (at) => {
      const indent = indentOf(rows[at]);
      while (rows[at - 1]?.trimStart().startsWith('#') && indentOf(rows[at - 1]) <= indent) at--;
      return at;
    };
    const add = (key, lines) => {
      const next = pageKeys.slice(pageKeys.indexOf(key) + 1).map(rowOf).find((at) => at >= 0) ?? header();
      rows.splice(above(next), 0, ...lines);
    };
    const named = [...Object.keys(pageFields), 'load', 'concurrency', 'worktree'];
    requireEdit(named.some((field) => action[field] !== undefined), 'name a field');

    for (const [field, key] of Object.entries(pageFields)) {
      if (action[field] === undefined) continue;
      const value = freeText(action[field]);
      // Neither reader parses these other keys, so a folder such as .spacedock-state stays bare.
      const hidden = /^\.[A-Za-z][A-Za-z0-9_./-]*$/.test(value) && !/^\.(?:nan|inf)$/i.test(value);
      const line = key + ': ' + (key === 'description' ? JSON.stringify(value) : hidden ? value : plain(value));
      const at = rowOf(key);
      if (at < 0) {
        add(key, [line]);
        continue;
      }
      const old = rows[at].slice(key.length + 1).trim();
      if (old === line.slice(key.length + 2) || textOf(old) === value) continue;
      requireEdit(!commentAfter(rows[at]), 'move the comment before changing ' + key, 'comment');
      requireEdit(blockEnd(rows, at, 0) === at + 1, key + ' has additional settings');
      rows[at] = line;
    }

    if (action.load !== undefined) {
      requireEdit(Array.isArray(action.load) && action.load.length, 'name what the page loads');
      const entries = action.load.map((entry) => {
        const [kind, ...more] = Object.keys(entry ?? {});
        requireEdit(!more.length && (kind === 'file' || kind === 'skill'), 'a load entry is a file or a skill');
        return [kind, freeText(entry[kind])];
      });
      const lines = ['load:', ...entries.map(([kind, value]) => '  - ' + kind + ': ' + plain(value))];
      const present = model.load === undefined ? undefined
        : [model.load].flat().map((entry) => Object.entries(entry));
      const at = rowOf('load');
      if (at < 0) add('load', lines);
      else if (!same(present, entries.map((entry) => [entry]))) {
        requireEdit(!commented(rows, at) && !commentAfter(rows[at]), 'move the comment before changing load', 'comment');
        requireEdit(present.every((keys) => keys.length === 1 && ['file', 'skill'].includes(keys[0][0])),
          'load has additional settings');
        rows.splice(at, blockEnd(rows, at, 0) - at, ...lines);
      }
    }

    const defaults = ['concurrency', 'worktree'].filter((key) => action[key] !== undefined);
    if (defaults.length) {
      requireEdit(action.concurrency === undefined || Number.isSafeInteger(action.concurrency) && action.concurrency > 0 && action.concurrency <= 999999999,
        'concurrency is a whole number from 1 to 999999999');
      requireEdit(action.worktree === undefined || typeof action.worktree === 'boolean', 'expected a boolean worktree');
      const stages = rowOf('stages');
      let at = rows.findIndex((row, i) => i > stages && row.startsWith('  defaults:'));
      if (at < 0 || at > header()) {
        const states = rows.findIndex((row, i) => i > stages && row.startsWith('  states:'));
        rows.splice((at = above(states)), 0, '  defaults:');
      }
      rows[at] = rows[at].replace(/: *\{\} *$/, ':');
      for (const key of defaults) {
        if (model.defaults?.[key] === action[key]) continue;
        const i = keyed(rows, at, key);
        const line = key + ': ' + action[key];
        if (i === undefined) {
          const { end, pad } = children(rows, at);
          rows.splice(past(rows, end, pad.length), 0, pad + line);
        } else rows[i] = ' '.repeat(indentOf(rows[i])) + line;
      }
    }
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  // Replace one key of a stage entry with `lines`, or remove it. The whole page is searched, so that a
  // comment indented under the stage's last line is seen.
  stageKey(workflow, index, key, lines = []) {
    const page = this.page(workflow);
    const newline = page.includes('\r\n') ? '\r\n' : '\n';
    const rows = page.split(newline);
    const [start, end] = itemRange(rows, 'states', index);
    const at = rows.findIndex((row, i) => i >= start && i < end && row.slice(6).startsWith(key + ':'));
    if (at < 0) rows.splice(past(rows, end, 6), 0, ...lines);
    else {
      requireEdit(indentOf(rows[at]) === 6, 'move ' + key + ' below the stage name');
      requireEdit(!commented(rows, at), 'move the comment before changing ' + key, 'comment');
      rows.splice(at, blockEnd(rows, at, 6) - at, ...lines);
    }
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  stageField(action, model, state) {
    const { kind, workflow } = action;
    const write = (key, lines) => this.stageKey(workflow, model.stages.indexOf(state), key, lines);
    const flag = (key, value) => {
      if (state[key] !== value) write(key, value === undefined ? [] : ['      ' + key + ': ' + value]);
    };
    if (kind === 'fresh' || kind === 'worktree') {
      requireEdit(typeof action.on === 'boolean', 'expected a boolean ' + kind);
      if (action.on) flag(kind, true);
      else if (kind === 'fresh') flag(kind, undefined);
      // Where stages default to a worktree, only an explicit false turns it off.
      else if (model.defaults?.worktree === true) flag(kind, false);
      else if (state[kind] === true) flag(kind, undefined);
      return;
    }
    if (kind === 'results') {
      const results = action.results;
      requireEdit(results === undefined || Array.isArray(results) && new Set(results).size === results.length &&
        results.every((word) => typeof word === 'string' && /^[A-Za-z][A-Za-z0-9_-]*$/.test(word)), 'invalid names');
      if (!same(state.results, results)) write('results', results && ['      results: ' + quoted(results)]);
      return;
    }
    const { joins } = action;
    requireEdit(Array.isArray(joins) && joins.every((join) =>
      extensionName.test(join?.extension ?? '') && extensionName.test(join.point ?? '')), 'name each extension and point');
    requireEdit(new Set(joins.map((join) => join.extension + '@' + join.point)).size === joins.length, 'duplicate join');
    const present = [state.steps ?? []].flat();
    const wanted = joins.map((join) => [join.extension, 'extensions.' + join.extension, join.point]);
    if (same(present.map((step) => [step.uses, step.if, step.at]), wanted) && present.every((step) => Object.keys(step).length === 3))
      return;
    requireEdit(present.every((step) => Object.keys(step).every((key) => ['uses', 'if', 'at'].includes(key)) &&
      step.if === 'extensions.' + step.uses), 'steps has settings this command cannot write');
    write('steps', wanted.length ? ['      steps:', ...wanted.flatMap(([uses, when, point]) =>
      ['        - uses: ' + plain(uses), '          if: ' + JSON.stringify(when), '          at: ' + plain(point)])] : []);
  }
  describeInputs(workflow, texts) {
    const model = this.model(workflow);
    const page = this.page(workflow);
    const newline = page.includes('\r\n') ? '\r\n' : '\n';
    const rows = page.split(newline);
    requireEdit(model.inputs, 'the page has no inputs block');
    const top = rows.findIndex((row) => row.startsWith('inputs:'));
    for (const [name, given] of Object.entries(texts)) {
      requireEdit(Object.hasOwn(model.inputs, name), name + ' is not an input of ' + workflow);
      const text = freeText(given);
      const entry = model.inputs[name];
      requireEdit(typeof entry === 'object', 'input ' + name + ' is not a map');
      if (entry.description === text) continue;
      const at = openKey(rows, top, name);
      const line = 'description: ' + JSON.stringify(text);
      const i = keyed(rows, at, 'description');
      if (i === undefined) {
        const { end, pad } = children(rows, at);
        rows.splice(past(rows, end, pad.length), 0, pad + line);
      } else {
        requireEdit(blockEnd(rows, i, indentOf(rows[i])) === i + 1, 'description has additional settings');
        rows[i] = ' '.repeat(indentOf(rows[i])) + line;
      }
    }
    this.pages[pathOf(workflow)] = rows.join(newline);
  }
  opener(target, workflow, stage, admit) {
    const key = workflow + '/' + stage;
    const model = this.model(target);
    const listed = model.on?.workflow_call?.from ?? [];
    requireEdit(Array.isArray(listed), 'invalid workflow_call.from');
    const keys = listed.map((entry) => (typeof entry === 'string' ? entry : entry.flow + '/' + entry.step));
    const from = model['input-from'] ?? [
      ...keys,
      ...(model.on?.schedule ?? []).map(timer),
      ...(model.on && Object.hasOwn(model.on, 'workflow_dispatch') ? ['person'] : []),
    ];
    const marker = '# de flow: inferred input-from';
    const original = this.page(target);
    if (from.includes(key) !== admit || (!model['input-from'] && admit)) {
      const keep = from.filter((entry) => entry !== key);
      this.field({ kind: 'io', workflow: target, from: admit ? [...keep, key] : keep });
      if (!model['input-from']) this.patch(target, /^input-from:/m, () => marker + ' ' + JSON.stringify(from) + '\ninput-from:');
      if (!admit && original.split(/\r?\n/).includes(marker + ' ' + JSON.stringify(keep))) {
        const inferred = [...keys.filter(who => who !== key), ...(model.on?.schedule ?? []).map(timer), ...(model.on && 'workflow_dispatch' in model.on ? ['person'] : [])];
        if (keep.every(who => inferred.includes(who)) && inferred.every(who => keep.includes(who))) {
          this.patch(target, /^# de flow: inferred input-from [^\n]*\ninput-from:[^\n]*\n/m, () => '');
        }
      }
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
    const pair = ['      - flow: ' + plain(workflow), '        step: ' + plain(stage)];
    if (call < 0) {
      rows[on] = 'on:';
      rows.splice(on + 1, 0, '  # de flow: inferred workflow_call', '  workflow_call:', '    from:', ...pair);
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
      const first = openers;
      rows.splice(first, blockEnd(rows, openers, 4) - first);
      if (onlyCallKey && rows[call - 1] === '  # de flow: inferred workflow_call') {
        rows.splice(call - 1, 2);
        if (Object.keys(model.on).length === 1) rows[on] = 'on: {}';
      } else if (onlyCallKey) rows[call] = '  workflow_call: {}';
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
      if (state.calls !== to || this.pages[pathOf(to)] != null) this.opener(to, workflow, stage, true);
    } else if (state.calls && this.pages[pathOf(state.calls)] != null) {
      this.opener(state.calls, workflow, stage, false);
    }
    this.field(linking ? { ...action, kind: 'call' } : { kind: 'call', workflow, stage, none: true });
    this.section(workflow, stage, (_, heading, body) => {
      if (!linking || clauses(body).some(c => c.key === 'hands to')) return heading + body;
      const clause = '- **hands to:** ' + handOffSentence(to, action.wait) + '\n\n';
      return heading + body + (body && !body.endsWith('\n') ? '\n' : '') + clause;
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
  result(action, model, state) {
    requireEdit(!state.terminal, 'a terminal stage cannot send a result');
    const {workflow, stage, to} = action, label = oneLine(action.label);
    requireEdit(to == null || model.stages.some(s => s.name === to), 'choose a surviving step');
    const transitions = model.lines.filter(l => l.kind === 'transition');
    const matches = transitions.filter(l => l.from === stage && l.label === label);
    let keptNext;
    requireEdit(matches.length <= 1, 'result has more than one line');
    const answer = state['on-result']?.some(p => p.split('=')[0] === label);
    if (answer || state.wait && this.pages[pathOf(state.calls)] != null && this.model(state.calls)['output-results']?.includes(label)) {
      const on = (state['on-result'] ?? []).filter(p => p.split('=')[0] !== label);
      if (to != null) on.push(label + '=' + (model.stages[model.stages.indexOf(state)+1]?.name === to ? 'next' : to));
      this.field({kind:'call', workflow, stage, to:state.calls, wait:true, on});
    } else if (label === 'REJECTED' && state['feedback-to'] && !matches.length) {
      requireEdit(to != null, 'choose where a rejected card returns');
      this.rerouteReturn(workflow, state, to);
    } else if (matches.length && to != null) this.route(workflow, matches[0], to);
    else if (matches.length) {
      this.item(workflow, 'transitions', transitions.indexOf(matches[0]), rows => {
        requireEdit(!rows.some(r => r.trimStart().startsWith('#')), 'move the comment before removing the result');
        return [];
      });
      if (transitions.length === 1) this.patch(workflow, /^  transitions:[ \t]*$/m, () => '  transitions: []');
    } else if (to != null) {
      const next = model.stages[model.stages.indexOf(state)+1]?.name;
      // routes_of stops inferring PASSED as soon as any transition leaves this step.
      const named = state.results ? state.results.length > 0 : !!state['feedback-to'];
      if (next && (named || to !== next) && label !== 'PASSED' && !state.terminal && !state.wait &&
          !transitions.some(l => l.from === stage)) {
        keptNext = next;
      }
      const route = (word, target) => ['    - from: ' + stage, '      to: ' + target, '      label: ' + JSON.stringify(word)];
      const rows = route(label,to);
      if (keptNext) rows.push(...route('PASSED',keptNext));
      if (transitions.length) this.item(workflow, 'transitions', transitions.length-1, last => [...last, ...rows]);
      else if (/^  transitions: *\[\] *$/m.test(this.page(workflow))) this.patch(workflow, /^  transitions: *\[\] *$/m, () => '  transitions:\n' + rows.join('\n'));
      else this.patch(workflow, /^stages:[ \t]*$/m, () => 'stages:\n  transitions:\n' + rows.join('\n'));
    }
    if (state.results) {
      const results = to == null ? state.results.filter(r => r !== label) : [...state.results];
      if (to != null && !results.includes(label)) results.push(label);
      if (keptNext && !results.includes('PASSED')) results.push('PASSED');
      if (results.length === state.results.length) return keptNext;
      this.item(workflow, 'states', model.stages.indexOf(state), rows => {
        const i = rows.findIndex(line => line.slice(6).startsWith('results:'));
        requireEdit(i >= 0 && rows[i].includes('['), 'cannot locate inline results');
        rows[i] = rows[i].slice(0,6) + 'results: ' + JSON.stringify(results);
        return rows;
      });
    }
    return keptNext;
  }
  rerouteReturn(workflow, state, to) {
    const stage = state['feedback-to'];
    const body = this.page(workflow).replaceAll('\r\n', '\n').split('\n');
    const span = sections(body.join('\n')).find(part => part.name === state.name);
    const clause = span && clauses(body.slice(span.start, span.end).join('\n')).find(c => c.key === 'feedback-to');
    if (clause) {
      const prefix = '`' + stage + '`';
      requireEdit(clause.value.startsWith(prefix), 'review the return clause before rerouting it');
      this.section(workflow, state.name, (_, heading, text) => {
        const lines = text.split('\n');
        const line = clauses(text).find(c => c.key === 'feedback-to');
        lines[line.index] = '- **feedback-to:** `' + to + '`' + clause.value.slice(prefix.length);
        return heading + lines.join('\n');
      });
    }
    this.field({ kind: 'back-to', workflow, stage: state.name, to });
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
        for (let i = withAt + 1; i < rows.length; i++) {
          if (i >= last && !rows[i].startsWith('        ') && rows[i].trim()) break;
          if (rows[i].trim() && !rows[i].trimStart().startsWith('#') && !rows[i].startsWith('        '))
            break;
          requireEdit(!rows[i].trimStart().startsWith('#'), 'move the comment in the with block before deleting the step');
          if (i < last) passed.push(rows[i]);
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
      if (s['feedback-to'] === stage) {
        const to = destination('return:' + s.name);
        this.rerouteReturn(workflow, s, to);
      }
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
    requireEdit(Object.hasOwn(actions, kind), 'unknown action');
    for (const [key, value] of Object.entries(action)) {
      if (key === 'text' && (kind === 'purpose' || kind === 'how')) continue;
      checkLineBreaks(value);
    }
    this.page(workflow);
    if (legacy.has(kind)) {
      // The public io command supplies one --from per opener.
      const sent = kind === 'io' && action.from?.length === 0 ? { ...action, from: undefined } : action;
      const described = kind === 'io' && action.inputs !== undefined;
      if (!described || [sent.carries, sent.from, sent.results, sent.handsBack].some((value) => value !== undefined)) {
        this.field(sent);
        if (kind === 'io') this.restate(workflow, sent);
      }
      if (described) this.describeInputs(workflow, action.inputs);
      return;
    }
    if (kind === 'page') return this.pageFields(workflow, action);
    if (kind === 'openers') {
      this.field({ ...action, kind: 'io' });
      this.restate(workflow, action);
      return;
    }
    if (kind === 'workflow-title' || kind === 'purpose') {
      const text=this.page(workflow);
      requireEdit(text != null, 'workflow ' + workflow + ' does not exist', 'gone');
      const newline=text.includes('\r\n')?'\r\n':'\n', rows=text.split(newline);
      const header=rows.findIndex((row,i)=>i>0 && /^---[ \t]*$/.test(row));
      const heading=sections(rows.join('\n')).find(span=>/^# /.test(rows[span.start]));
      requireEdit(header>0 && heading,'cannot locate workflow heading');
      if(kind==='workflow-title'){
        const title=oneLine(action.text);rows[heading.start]='# '+title;
        const at=rows.findIndex((r,i)=>i<header && /^title:/.test(r));
        if(at>=0)rows[at]='title: '+JSON.stringify(title);
      }else{
        requireEdit(typeof action.text==='string','expected purpose text');
        const purpose=action.text.replace(/\r\n?/g,'\n');
        requireEdit(singleSection(purpose) && !hasSeparator(purpose),'purpose contains a section heading, open fence or separator','clauses');
        const first=heading.start+1, end=heading.end;
        rows.splice(first,end-first,'',...purpose.split('\n'),'');
      }
      this.pages[pathOf(workflow)]=rows.join(newline);return;
    }
    name(stage);
    if (kind === 'make') {
      const title = oneLine(action.title),
        first = oneLine(action.firstTitle);
      const last = action.lastStage === undefined ? 'done' : name(action.lastStage);
      requireEdit(stage !== last, 'first stage cannot also be the last');
      // As `stage add` refuses them: a later line naming the stage would be written bare.
      requireEdit(!reservedName.test(last), 'stage name is not unquoted text', 'taken');
      this.field({ kind: 'add', workflow });
      this.patch(workflow, /name: done/, () => 'name: ' + last);
      this.patch(workflow, /### `done`/, () => '### `' + last + '`');
      this.patch(workflow, /^stages:/m, () => 'on: {}\ninputs: {}\noutputs: {}\nstages:');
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
    if (['fresh', 'worktree', 'results', 'joins'].includes(kind)) return this.stageField(action, model, state);
    if (kind==='return-to' && state['feedback-to']) this.rerouteReturn(workflow,state,action.to);
    else if (kind==='return-to') this.field({...action,kind:'back-to'});
    else if (kind === 'result') return this.result(action, model, state);
    else if (kind === 'title') {
      const line = '      title: ' + JSON.stringify(oneLine(action.text));
      this.item(workflow, 'states', model.stages.indexOf(state), (rows) => {
        const at = rows.findIndex((row) => row.slice(6).startsWith('title:'));
        if (at < 0) rows.splice(1, 0, line);
        else rows[at] = rows[at].slice(0, 6) + line.slice(6);
        return rows;
      });
    } else if (kind === 'how') {
      requireEdit(typeof action.text === 'string' && action.text.trim(), 'expected stage instructions');
      const instructions = action.text.replace(/\r\n?/g, '\n');
      requireEdit(singleSection(instructions) && !clauses(instructions).length, 'instructions contain a section heading, open fence or working clause', 'clauses');
      const fields = frontmatter(this.page(workflow).replaceAll('\r\n', '\n')).stages.states[model.stages.indexOf(state)];
      this.section(workflow, stage, (span, head, body) => {
        // In a previously broken fence the old writer's working clauses are
        // hidden from Markdown. Recover only rows matching this state's fields.
        const candidates = span.openFence ? body.split('\n').flatMap(row => clauses(row)) : clauses(body);
        const kept = [];
        for (const clause of candidates) {
          const key = clause.key, value = key === 'hands to' ? fields.calls : fields[key];
          if (key === 'hands to' && (!value || clause.value !== handOffSentence(value, fields.wait))) {
            kept.push(clause.row + '\n');
            continue;
          }
          if (value === undefined) continue;
          const peers = candidates.filter(c => c.key === key);
          if (peers.length > 1 || span.openFence) {
            if (!clause.value.includes('`' + value + '`')) continue;
            requireEdit(!kept.some(row => row.startsWith('- **' + key + ':**')), 'ambiguous working clauses', 'clauses');
          }
          kept.push(clause.row + '\n');
        }
        return (
          head +
          '\n' +
          instructions +
          '\n\n' +
          kept.join('') +
          (kept.length ? '\n' : '')
        );
      }, true);
    } else if (kind === 'link' || kind === 'unlink') this.link(action, state);
    else if (kind === 'delete') this.remove(action, model, state);
    else throw Error('unknown action');
  }
}

export function changedPages(before, after) {
  return Object.fromEntries(Object.entries(after).filter(([path, text]) => text !== before[path]));
}

export function batch({ pages, actions }, onKeptRoute) {
  requireEdit(
    pages && typeof pages === 'object' && !Array.isArray(pages) && Array.isArray(actions),
    'invalid edit request',
  );
  const docs = new DocumentSet(pages);
  for (const [index, action] of actions.entries()) {
    try {
      const keptNext = docs.apply(action);
      if (keptNext) onKeptRoute?.(action,keptNext);
      for (const [path, text] of Object.entries(docs.pages)) {
        if (text !== pages[path]) read({ path, text });
      }
    } catch (error) {
      throw Object.assign(Error(index + ': ' + error.message), { index, kind: error.kind ?? 'other' });
    }
  }
  return { pages: changedPages(pages, docs.pages) };
}

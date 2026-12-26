import {validSkillName} from './skill-name.mjs';
import { frontmatter as split } from './frontmatter.mjs';
const q = (value) => JSON.stringify(value, (_, v) => (typeof v === 'bigint' ? { integer: String(v) } : v));
function no(message, kind = 'other') {
  throw Object.assign(Error(message), { kind });
}
const io = ['input-carries', 'input-from', 'output-results', 'output-hands-back'];
const validName = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]*[a-z0-9]$/.test(s);
// A stage name a reader would take for something other than text when written bare.
export const reservedName = /^(?:true|false|yes|no|on|off|null|nan|inf|[0-9].*)$/i;
export function read({ path, text }) {
  const name = path.split('/')[1],
    page = text.replaceAll('\r\n', '\n');
  const h = split(page),
    stages = h.stages.states;
  for (const s of stages) {
    if ('rounds' in s) {
      const n = s.rounds;
      if (((typeof n === 'number' && Number.isSafeInteger(n)) || typeof n === 'bigint') && n > 0)
        s.rounds = String(n);
      else delete s.rounds;
    }
    if (!s['feedback-to'] || s.tell) continue;
    const body = section(page, s.name);
    const line = clauses(body).find((c) => c.key === 'feedback-to')?.value;
    if (line) {
      const tell = line.replace(/^\x60[^\x60]*\x60:?\s*/, '');
      if (tell !== 'work rejected at \x60' + s.name + '\x60 goes back here.') s.tell = tell;
    }
  }
  const lines = stages.slice(1).map((s, i) => ({
    from: stages[i].name,
    to: s.name,
    kind: 'order',
  }));
  for (const s of stages)
    if (s['feedback-to'])
      lines.push({
        from: s.name,
        to: s['feedback-to'],
        kind: 'feedback-to',
      });
  for (const m of h.stages.transitions || [])
    lines.push({
      ...m,
      kind: 'transition',
    });
  return {
    name,
    path: 'docs/' + name + '/README.md',
    ...Object.fromEntries(
      [...io, 'description', 'load', 'on', 'inputs', 'outputs', 'end']
        .filter((k) => k in h)
        .map((k) => [k, h[k]]),
    ),
    ...(h.stages.defaults
      ? {
          defaults: h.stages.defaults,
        }
      : {}),
    stages,
    lines,
  };
}
// A fenced example is never a stage heading or a working clause.
function visitBody(rows, first, visit) {
  let fence;
  for (let i = first; i < rows.length; i++) {
    const marker = rows[i].match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim())
        fence = undefined;
    } else if (marker) fence = marker[1];
    else visit(rows[i], i);
  }
  return fence;
}
export function hasSeparator(text) {
  let found = false;
  visitBody(text.split('\n'), 0, row => { if (row === '---') found = true; });
  return found;
}
const waitSentence = wait => wait ? 'Wait for its result.' : 'Do not wait for it.';
const handOffLead = to => `Open a card in ${to} (\`${to}\`).`;
export function handOffSentence(to, wait) {
  return handOffLead(to) + ' ' + waitSentence(wait);
}
function updateHandOff(value, target, action) {
  const match = /^Open a card in .+? \(`([^`]+)`\)\./.exec(value);
  const lead = match && match[1] === target ? match[0] : '';
  const rest = value.slice(lead.length);
  const [plain] = rest.split(/[\p{Quotation_Mark}\p{Ps}\p{Pe}\p{Pi}\p{Pf}ʼʻ՚*_~<>＜＞`]/u, 1);
  let found = false;
  const sentence = /(?:^|(?<=[.!?。！？]))([ \t]*)(?:Wait for its result\.|Do not wait for it\.)(?=$|[ \t]|(?!\p{Script=Latin})\p{L})/gu;
  const note = plain.replace(sentence, (text, gap, start) => {
    if (start + text.length === plain.length && plain !== rest) return text;
    if (action.none || found) return gap.slice(1);
    found = true;
    return gap + waitSentence(action.wait);
  }) + rest.slice(plain.length);
  if (action.none) return lead ? { note: note.replace(/^ /, ''), detach: true } : { note };
  const opening = !lead || action.to === target ? lead :
    found ? handOffLead(action.to) : handOffSentence(action.to, action.wait);
  return { note: opening + note };
}
export function sections(page) {
  const rows = page.split('\n');
  const header = rows.findIndex((row, index) => index > 0 && /^---[ \t]*$/.test(row));
  const result = [];
  const fence = visitBody(rows, header + 1, (row, i) => {
    if (/^ {0,3}#{1,3}[ \t]/.test(row)) {
      if (result.length) result.at(-1).end = i;
      result.push({ name: row.match(/^### `([^`]+)`[ \t]*$/)?.[1], start: i, end: rows.length });
    }
  });
  if (fence && result.length) result.at(-1).openFence = true;
  return result;
}
export function clauses(body) {
  const result = [];
  visitBody(body.split('\n'), 0, (row, index) => {
    const match = /^- \*\*(hands to|feedback-to|rounds|on-limit):\*\* (.*)$/.exec(row);
    if (match) result.push({ index, key: match[1], value: match[2], row });
  });
  return result;
}
function section(page, stage, strict = false) {
  const matches = sections(page).filter((s) => s.name === stage);
  if (strict && matches.length !== 1)
    no('missing or duplicated stage section', matches.length === 0 ? 'other' : 'clauses');
  if (!matches.length) return '';
  return page.split('\n').slice(matches[0].start, matches[0].end).join('\n');
}
export const instructions = 'Write here what a worker does in this stage and what it hands on.';
export function write({ path, text, action }) {
  if (!validName(action.workflow) || path !== 'docs/' + action.workflow + '/README.md')
    no('workflow path mismatch');
  if (text !== null && (typeof text !== 'string' || (text.includes('\r') && /\r(?!\n)|(?<!\r)\n/.test(text))))
    no('invalid page or mixed line endings');
  const out = edit(text === null ? null : text.replaceAll('\r\n', '\n'), action);
  return text?.includes('\r\n') ? out.replaceAll('\n', '\r\n') : out;
}
// Locate an item by its position in the parsed states or transitions list.
export function itemRange(rows, table, index) {
  const begin = rows.findIndex((row) => row.trimEnd() === '  ' + table + ':');
  let seen = -1;
  for (let i = begin + 1; begin >= 0 && i < rows.length; i++) {
    if (!rows[i].trim() || rows[i].trimStart().startsWith('#')) continue;
    if (!rows[i].startsWith('    ')) break;
    if (!rows[i].startsWith('    - ') || ++seen !== index) continue;
    let end = i + 1;
    for (let j = end; j < rows.length; j++) {
      if (!rows[j].trim() || rows[j].trimStart().startsWith('#')) continue;
      if (!rows[j].startsWith('      ')) break;
      end = j + 1;
    }
    return [i, end];
  }
  throw Error('cannot locate ' + table + ' entry');
}

function edit(page, a) {
  const { kind, workflow } = a,
    path = 'docs/' + workflow + '/README.md';
  if (kind === 'add') {
    if (page !== null) no(path + ' exists', 'taken');
    return (
      '---\ncommissioned-by: de flow add\nentity-type: task\nid-style: slug\nstages:\n  states:\n    - name: start\n      initial: true\n    - name: done\n      terminal: true\n---\n\n# ' +
      workflow +
      '\n\n## Stages\n\n### \x60start\x60\n\n' +
      instructions +
      '\n\n### \x60done\x60\n\nThe end of the workflow: nothing more is done here.\n'
    );
  }
  if (page === null) no('no workflow ' + workflow + ' under docs/', 'gone');
  const eol = page.includes('\r\n') ? '\r\n' : '\n',
    rows = page.split(eol),
    h = split(page),
    states = h.stages.states,
    names = states.map((s) => s.name);
  const one = (text) => (text.trim() && !/[\n\r]/.test(text) ? text.trim() : no('expected one line'));
  const loc = (re) => rows.findIndex((s) => re.test(s));
  const src = () => rows.join(eol);
  if (kind === 'io') {
    const values = [a.carries, a.from, a.results, a.handsBack];
    if (values.every((v) => v === undefined)) no('no input or output selected');
    for (const [items, pattern] of [
      [a.carries, /^[A-Za-z_][A-Za-z0-9_-]*$/],
      [a.results, /^[A-Za-z][A-Za-z0-9_-]*$/],
    ]) {
      if (
        items !== undefined &&
        (!Array.isArray(items) ||
          items.some((item) => typeof item !== 'string' || !pattern.test(item)) ||
          new Set(items).size !== items.length)
      )
        no('invalid names');
    }
    if (a.from !== undefined) {
      if (!Array.isArray(a.from) || new Set(a.from).size !== a.from.length) no('invalid openers');
      for (const who of a.from) {
        if (typeof who !== 'string') no('invalid opener');
        if (['any', 'person'].includes(who) || (/^outside: [^\r\n]+$/.test(who) && who.slice(9).trim()))
          continue;
        const names = who.split('/');
        if (names.length !== 2 || !names.every(validName)) no('invalid opener');
      }
    }
    for (let j = 0; j < 4; j++) {
      const v = values[j];
      if (v === undefined || q(v) === q(h[io[j]])) continue;
      const ix = io.map((k) => rows.findIndex((r) => r.startsWith(k + ':')));
      const at =
        ix[j] >= 0
          ? ix[j]
          : (ix.slice(j + 1).find((i) => i >= 0) ??
            (ix
              .slice(0, j)
              .filter((i) => i >= 0)
              .pop() ?? loc(/^stages:/) - 1) + 1);
      rows.splice(
        at,
        Number(ix[j] >= 0),
        io[j] + ': ' + (Array.isArray(v) ? '[' + v.map((x) => q(x)).join(', ') + ']' : q(one(v))),
      );
    }
    return src();
  }
  const stage = a.stage,
    idx = names.indexOf(stage);
  const range = (i) => itemRange(rows, 'states', i);
  if (kind === 'stage') {
    if (!validName(stage) || reservedName.test(stage))
      no('stage name is not unquoted text', 'taken');
    if (idx >= 0) no('stage ' + stage + ' exists in ' + path, 'taken');
    const p = a.after ? names.indexOf(a.after) + 1 : states.findIndex((s) => s.terminal);
    if (a.after && (!p || states[p - 1].terminal)) no('invalid after');
    const pos = p < 0 ? names.length : p;
    const spans = sections(page);
    if (spans.some((item) => item.name === stage)) no('stage ' + stage + ' exists in ' + path, 'taken');
    if (a.after) section(page, a.after, true);
    const next = spans.filter((item) => item.name === names[pos] && item.name);
    const prev = spans.filter((item) => item.name === names[pos - 1] && item.name);
    if (next.length > 1 || (!next.length && prev.length !== 1)) no('expected one neighbouring stage section');
    if (!next.length && prev[0].openFence) no('new stage would be inside a code fence', 'clauses');
    const anchor = next[0]?.start ?? prev[0].end;
    const block = ['### `' + stage + '`', '', instructions];
    if (anchor < rows.length && (rows[anchor] || anchor < rows.length - 1)) block.push('');
    if (rows[anchor - 1]?.trim()) block.unshift('');
    if (anchor === rows.length && rows.at(-1) === '') block.push('');
    rows.splice(anchor, 0, ...block);
    rows.splice(pos ? range(pos - 1)[1] : range(0)[0], 0, '    - name: ' + stage);
    return src();
  }
  if (kind === 'branch') {
    const tx = h.stages.transitions || [],
      ix = tx.findIndex((t) => t.from === stage && t.to === a.to);
    if (ix < 0) no('no transition', 'gone');
    if (tx[ix].label === a.text) return page;
    const [start, end] = itemRange(rows, 'transitions', ix);
    const at = rows.findIndex((row, i) => i >= start && i < end && row.slice(6).startsWith('label:'));
    const lead = at === start ? '    - ' : '      ';
    rows.splice(at < 0 ? end : at, Number(at >= 0), lead + 'label: ' + q(one(a.text)));
    return src();
  }
  if (idx < 0) no('no stage ' + stage + ' in ' + path, 'gone');
  const s = states[idx],
    patch = (k, lines) => {
      const [start, end] = range(idx);
      let i = rows.findIndex((r, j) => j >= start && j < end && r.slice(6).startsWith(k + ':'));
      if (i < 0) i = end;
      let j = i < end ? i + 1 : i;
      while (j < end && /^        /.test(rows[j])) j++;
      const first = i === start && rows[i].startsWith('    - ');
      rows.splice(i, j - i, ...(lines || []));
      if (first) {
        let lead = i;
        while (!rows[lead]?.trim() || rows[lead].trimStart().startsWith('#')) lead++;
        rows[lead] = '    - ' + rows[lead].trimStart();
      }
    };
  const field = (k, v, encoding = q(v)) => {
    if (q(s[k]) !== q(v)) patch(k, v === undefined ? null : ['      ' + k + ': ' + encoding]);
  };
  if (kind === 'describe') field('description', one(a.text));
  if (kind === 'if') field('if', a.text === undefined ? undefined : one(a.text));
  if (kind === 'gate') {
    if (typeof a.on !== 'boolean') no('expected a boolean gate');
    if (a.on || s.gate === true) field('gate', a.on || undefined);
  }
  if (kind === 'skills') {
    const items = a.skills.map((x) => x.name);
    if (items.some((x) => !validSkillName(x))) no('invalid skill name');
    if (new Set(items).size !== items.length) no('duplicate skill');
    if (a.skills.some((x) => x.if !== undefined))
      patch('skills', [
        '      skills:',
        ...a.skills.flatMap((x) =>
          x.if === undefined
            ? ['        - ' + q(x.name)]
            : ['        - skill: ' + q(x.name), '          if: ' + q(one(x.if))],
        ),
      ]);
    else field('skills', items.length ? items : undefined, '[' + items.map((x) => q(x)).join(', ') + ']');
  }
  if (kind === 'call') {
    if ((!a.none && !validName(a.to)) || (a.wait !== undefined && typeof a.wait !== 'boolean'))
      no('invalid hand-off');
    if (a.on?.length && !a.wait) no('on needs wait');
    const answers = new Set();
    for (const answer of a.on ?? []) {
      const parts = /^([A-Za-z][A-Za-z0-9_-]*)=(.+)$/.exec(answer);
      if (!parts || answers.has(parts[1]) || (parts[2] !== 'next' && !names.slice(0, idx).includes(parts[2])))
        no('invalid answer');
      answers.add(parts[1]);
    }
    const span = sections(page).find(row => row.name === s.name);
    if (span) {
      const body = rows.slice(span.start + 1, span.end).join('\n');
      for (const { key, value, index } of clauses(body).reverse()) {
        if (key !== 'hands to') continue;
        const { note, detach } = updateHandOff(value, s.calls, a);
        const i = span.start + 1 + index;
        if (!note && a.none) rows.splice(i, rows[i + 1] === '' ? 2 : 1);
        else rows[i] = detach ? note : '- **hands to:** ' + note;
      }
    }
    const vals = {
      calls: a.none ? undefined : a.to,
      wait: a.none ? undefined : !!a.wait,
      'on-result': a.on ?? (a.wait && s.calls === a.to && s['on-result']?.length === 0 ? [] : undefined),
    };
    const [start, end] = range(idx);
    const pos = (k) => rows.findIndex((r, i) => i >= start && i < end && r.slice(6).startsWith(k + ':'));
    const kept = Object.keys(vals).filter((k) => vals[k] !== undefined && pos(k) >= 0);
    const at = kept.length ? Math.max(...kept.map(pos)) + 1 : end,
      inserts = new Map(),
      replaces = new Map();
    const insert = (i, line) => inserts.set(i, [...(inserts.get(i) || []), line]);
    for (const [k, v] of Object.entries(vals)) {
      if (q(s[k]) === q(v)) continue;
      const i = pos(k),
        line = '      ' + k + ': ' + (Array.isArray(v) ? '[' + v.map((x) => q(x)).join(', ') + ']' : q(v));
      if (i < 0) {
        if (v !== undefined) insert(at, line);
      } else replaces.set(i, v === undefined ? [] : [rows[i].slice(0, 6) + line.slice(6)]);
    }
    if (a.none || a.noWith || a.with) {
      const inputs = a.with && Object.fromEntries(Object.entries(a.with).map(([key, value]) => {
        const old = s.with?.[key];
        return [key, old != null && String(old) === value ? old : value];
      }));
      const block = inputs
        ? ['      with:', ...Object.entries(inputs).map(([k, v]) => '        ' + k + ': ' + (typeof v === 'bigint' ? String(v) : q(v)))]
        : [];
      const i = pos('with');
      if (i < 0) block.forEach((line) => insert(end, line));
      else if (q(s.with) !== q(inputs)) {
        replaces.set(i, block);
        for (let j = i + 1; j < rows.length; j++) {
          if (!rows[j].trim()) continue;
          if (/^ {8,}#/.test(rows[j])) no('move the comment in the with block before changing the hand-off');
          if (j >= end) break;
          if (rows[j].trimStart().startsWith('#')) continue;
          if (!/^        /.test(rows[j])) break;
          replaces.set(j, []);
        }
      }
    }
    for (const i of [...new Set([...inserts.keys(), ...replaces.keys()])].sort((a, b) => b - a))
      rows.splice(i, Number(replaces.has(i)), ...(inserts.get(i) || []), ...(replaces.get(i) || []));
    if (!rows[start].startsWith('    - ')) {
      const first = rows.findIndex(
        (row, index) => index >= start && row.trim() && !row.trimStart().startsWith('#'),
      );
      rows[first] = '    - ' + rows[first].trimStart();
    }
  }
  const loop = ['back-to', 'rounds', 'on-limit', 'tell', 'no-loop'].includes(kind);
  if (loop) {
    const current = sections(page).find((span) => span.name === stage);
    const old = section(page, stage, kind !== 'no-loop' || current),
      target = kind === 'back-to' ? a.to : s['feedback-to'];
    if (kind !== 'no-loop' && !target) no('stage ' + stage + ' has no feedback-to: give --back-to', 'no-line');
    if (kind === 'back-to' && (names.indexOf(target) < 0 || names.indexOf(target) >= idx))
      no('--back-to ' + target + ' is not earlier than ' + stage, 'forward');
    let next = old;
    if (kind === 'no-loop') {
      for (const k of [
        'feedback-to',
        'rounds',
        'on-limit',
        ...(Object.hasOwn(s, 'feedback-to') ? ['tell'] : []),
      ])
        patch(k, null);
      const lines = old.split('\n');
      const gone = new Set(
        clauses(old)
          .filter((c) => c.key !== 'hands to')
          .map((c) => c.index),
      );
      for (const first of [...gone]) {
        if (first <= 1 || gone.has(first - 1) || lines[first - 1].trim()) continue;
        let last = first;
        while (gone.has(last + 1)) last++;
        if (!lines[last + 1]?.trim()) gone.add(first - 1);
      }
      next = lines.filter((_, i) => !gone.has(i)).join('\n');
    } else {
      const k = kind === 'rounds' ? 'rounds' : kind === 'on-limit' ? 'on-limit' : 'feedback-to',
        v = kind === 'rounds' ? String(a.rounds) : kind === 'on-limit' ? a.value : target;
      if (kind === 'on-limit' && !['ask', 'rethink', 'close-rejected'].includes(v)) no('invalid on-limit');
      if (kind === 'rounds' && (typeof a.rounds !== 'string' || !/^[1-9][0-9]*$/.test(v)))
        no('invalid rounds');
      if (kind === 'rounds') {
        const number = BigInt(v);
        field(k, Number.isSafeInteger(Number(number)) ? Number(number) : number, v);
      } else if (kind !== 'tell') field(k, v, String(v));
      const message =
        kind === 'tell'
          ? one(a.text)
          : k === 'feedback-to'
            ? 'work rejected at \x60' + stage + '\x60 goes back here.'
            : k === 'rounds'
              ? 'at most ' + v + ' returns; after that \x60on-limit\x60 applies.'
              : v === 'ask'
                ? 'when the returns are used up, stop and ask before any further return.'
                : v === 'close-rejected'
                  ? 'when the returns are used up, close the card as rejected without asking.'
                  : "when the returns are used up, answer PROTOCOL 10's three questions on the card, then run one last round on findings that each name their fix, re-align the scope, ask (the council first, PROTOCOL 12) or close the card as rejected.";
      const line = '- **' + k + ':** `' + v + '`: ' + message;
      const found = clauses(old).filter((c) => c.key === k);
      if (found.length > 1) no('duplicate ' + k + ' clauses', 'clauses');
      if (found.length) {
        const { index, value } = found[0];
        const lead = value.match(/^`([^`]*)`/);
        const holds = lead ? lead[1] === String(v) : value.split(/[^\w-]+/).includes(String(v));
        if (kind === 'tell' || !holds) {
          const lines = old.split('\n');
          lines[index] = line;
          next = lines.join('\n');
        }
      } else {
        if (current.openFence)
          no('new clause would be inside a code fence', 'clauses');
        const body = old.replace(/\n+$/, '');
        next =
          body +
          (body.split('\n').at(-1).startsWith('- ') ? '\n' : '\n\n') +
          line +
          (old.slice(body.length) || '\n');
      }
    }
    if (!old || old === next) return src();
    const span = sections(src()).find((item) => item.name === stage);
    rows.splice(span.start, span.end - span.start, ...next.split('\n'));
    return src();
  }
  return src();
}

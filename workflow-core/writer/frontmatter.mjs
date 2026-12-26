// Workflow pages use the line grammar documented by de flow, including a
// restricted set of scalar values. Top-level project metadata stays opaque.
const keyValue = /^([\p{L}\p{N}_-]+):(?: +(.*))?$/u;
const named = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/;
const reserved = /^(?:true|false|yes|no|on|off|null|nan|inf|y|n)$/i;
const io = ['input-carries', 'input-from', 'output-results', 'output-hands-back'];
const blocks = ['description', 'load', 'on', 'inputs', 'outputs', 'end'];
const maps = ['on', 'inputs', 'outputs', 'end', 'with'];
const strings = (value) => Array.isArray(value) && value.every((item) => typeof item === 'string');

function requireValue(ok, source) {
  if (!ok) throw Error('invalid workflow field: ' + source);
}
export function scalar(source, list = true) {
  const text = source.trim();
  if (list && text.startsWith('[') && text.endsWith(']')) {
    const inside = text.slice(1, -1);
    if (!inside.trim()) return [];
    const tokens = inside.match(/(?:[^,"']|"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')+/g) ?? [];
    requireValue(tokens.join(',') === inside, source);
    return tokens.map((token) => scalar(token, false));
  }
  if (text === 'true' || text === 'false') return text === 'true';
  if (/^-?(?:0|[1-9][0-9]*)$/.test(text)) {
    const value = Number(text);
    return Number.isSafeInteger(value) ? value : BigInt(text);
  }
  if (/^-?(?:0|[1-9][0-9]*)\.[0-9]+$/.test(text)) {
    const value = Number(text);
    requireValue(Number.isFinite(value), text);
    const normalized = value.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 21 });
    const trim = (v) =>
      v
        .replace(/(\.\d*?)0+$/, '$1')
        .replace(/\.$/, '')
        .replace(/^-0$/, '0');
    requireValue(trim(text) === trim(normalized), text);
    return value;
  }
  if (/^"(?:[^"\\]|\\["\\nt])*"$/.test(text))
    return text.slice(1, -1).replace(/\\(["\\nt])/g, (_, c) => ({ n: '\n', t: '\t' })[c] ?? c);
  if (/^'(?:[^']|'')*'$/.test(text)) return text.slice(1, -1).replaceAll("''", "'");
  requireValue(/^[A-Za-z][A-Za-z0-9 _./-]*$/.test(text) && !reserved.test(text), source);
  return text;
}

function inline(text) {
  return text.trim() === '{}' ? Object.create(null) : scalar(text);
}

function parseBlock(rows, cursor) {
  const { indent, body } = rows[cursor.at];
  const listed = body.startsWith('- ');
  const result = listed ? [] : Object.create(null);
  while (cursor.at < rows.length && rows[cursor.at].indent >= indent) {
    const row = rows[cursor.at];
    requireValue(row.indent === indent && row.body.startsWith('- ') === listed, row.body);
    if (listed) {
      const element = row.body.slice(2);
      if (keyValue.test(element)) {
        rows[cursor.at] = { indent: indent + 2, body: element };
        result.push(parseBlock(rows, cursor));
      } else {
        result.push(inline(element));
        cursor.at++;
      }
    } else {
      const pair = keyValue.exec(row.body);
      requireValue(pair && !Object.hasOwn(result, pair[1]), row.body);
      cursor.at++;
      if (pair[2] !== undefined) result[pair[1]] = inline(pair[2]);
      else {
        requireValue(rows[cursor.at]?.indent > indent, row.body);
        result[pair[1]] = parseBlock(rows, cursor);
      }
    }
  }
  return result;
}

export function frontmatter(page) {
  const header = /^---\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(page);
  requireValue(header?.index === 0, 'front matter');
  const rows = header[1].split('\n').filter((row) => row.trim() && !row.trimStart().startsWith('#'));
  const data = Object.create(null);
  let section,
    item,
    inStages = false,
    empty;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i],
      body = row.trim(),
      indent = row.length - row.trimStart().length;
    let pair = keyValue.exec(body);
    if (indent === 0) {
      if (!pair) {
        requireValue(!inStages && ![...io, ...blocks].includes(body.split(':')[0]), row);
        continue;
      }
      inStages = pair[1] === 'stages';
      if (inStages) {
        requireValue(!data.stages && pair[2] === undefined, row);
        data.stages = Object.create(null);
        continue;
      }
      if (![...io, ...blocks].includes(pair[1])) continue;
      requireValue(!Object.hasOwn(data, pair[1]), row);
    } else if (inStages) {
      requireValue(!row.slice(0, indent).includes('\t'), row);
      if (indent === 2) {
        requireValue(
          pair &&
            ['states', 'defaults', 'transitions'].includes(pair[1]) &&
            !Object.hasOwn(data.stages, pair[1]),
          row,
        );
        section = pair[1];
        empty = pair[2] === '[]';
        requireValue(pair[2] === undefined || (empty && section !== 'defaults'), row);
        data.stages[section] = section === 'defaults' ? Object.create(null) : [];
        item = undefined;
        continue;
      }
      requireValue(section && !empty, row);
      if (section === 'defaults') {
        requireValue(indent === 4 && pair && !Object.hasOwn(data.stages.defaults, pair[1]), row);
        data.stages.defaults[pair[1]] = scalar(pair[2] ?? '');
        continue;
      }
      if (indent === 4 && body.startsWith('- ')) {
        item = Object.create(null);
        data.stages[section].push(item);
        pair = keyValue.exec(body.slice(2));
      } else requireValue(indent === 6 && item, row);
      requireValue(pair && !Object.hasOwn(item, pair[1]), row);
    } else continue;
    const [, key, text] = pair;
    const target = inStages ? item : data;
    const isBlock = !inStages
      ? blocks.includes(key)
      : section === 'states' && (key === 'with' || (['steps', 'skills'].includes(key) && text === undefined));
    if (isBlock) {
      const nested = [];
      const threshold = inStages ? 6 : 0;
      while (i + 1 < rows.length && rows[i + 1].length - rows[i + 1].trimStart().length > threshold) {
        const child = rows[++i],
          depth = child.length - child.trimStart().length;
        requireValue(!child.slice(0, depth).includes('\t'), child);
        nested.push({ indent: depth, body: child.trim() });
      }
      requireValue((text === undefined) === !!nested.length, row);
      const cursor = { at: 0 };
      target[key] = nested.length ? parseBlock(nested, cursor) : inline(text);
      requireValue(cursor.at === nested.length, row);
      if (maps.includes(key) && !(key === 'end' && typeof target[key] === 'string'))
        requireValue(target[key] && typeof target[key] === 'object' && !Array.isArray(target[key]), row);
      if (['skills', 'steps'].includes(key)) requireValue(Array.isArray(target[key]), row);
    } else {
      target[key] = scalar(text ?? '');
      // A decimal such as 2.0 loses its spelling when converted to a JS number.
      if (inStages && section === 'states' && key === 'rounds' && !/^[1-9][0-9]*$/.test(text))
        target[key] = text.trim();
      if (!inStages)
        requireValue(
          key === 'output-hands-back' ? typeof target[key] === 'string' : strings(target[key]),
          row,
        );
    }
  }
  requireValue(Array.isArray(data.stages?.states), 'states');
  for (const state of data.stages.states) {
    requireValue(typeof state.name === 'string' && named.test(state.name), 'stage name');
    if ('calls' in state) requireValue(typeof state.calls === 'string' && named.test(state.calls), 'calls');
    if ('wait' in state) requireValue(typeof state.wait === 'boolean', 'wait');
    if ('on-result' in state)
      requireValue(
        strings(state['on-result']) &&
          state['on-result'].every((x) => /^[A-Za-z][A-Za-z0-9_-]*=[a-z0-9][a-z0-9-]*$/.test(x)),
        'on-result',
      );
    if ('results' in state) requireValue(strings(state.results), 'results');
  }
  for (const move of data.stages.transitions ?? [])
    requireValue('from' in move && 'to' in move, 'transition');
  return data;
}

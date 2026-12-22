import {validSkillName} from '../writer/skill-name.mjs';
export function skillError(name, selected) {
  if (!validSkillName(name)) return 'Use letters, digits, underscores, periods, colons or hyphens. Start with a letter, digit or underscore.';
  if (selected.includes(name)) return 'This step already uses that skill.';
}

export function skillNote(name, catalog) {
  if (!catalog.complete || catalog.uncertainNames?.includes(name)) return '';
  const match = catalog.skills.find(skill => skill.name === name);
  if (!match) return 'Not found on this computer';
  return match.source === 'user' ? 'Only on your computer' : '';
}

export function skillRows(catalog, used, imports, query) {
  const known = new Map();
  for (const s of catalog.skills) known.set(s.name, s);
  for (const s of imports) known.set(s.name, s);
  for (const name of used) if (!known.has(name)) known.set(name, {name, source:'workflow', description:''});
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const rows = [...known.values()].filter(s => terms.length
    ? terms.every(t => (s.name+' '+s.description).toLowerCase().includes(t))
    : s.source === 'project' || s.source === 'import' || used.has(s.name));
  const group = s => s.source === 'project' || s.source === 'import' ? 0 : 1;
  rows.sort((a,b) => group(a)-group(b) || a.name.localeCompare(b.name));
  const name = query.trim();
  if (name && !known.has(name)) rows.push({name, source:'typed', description:''});
  return rows;
}

export function firstSentence(description) {
  const value = description.trim();
  return new Intl.Segmenter(undefined,{granularity:'sentence'}).segment(value)[Symbol.iterator]().next().value?.segment.trim() ?? '';
}

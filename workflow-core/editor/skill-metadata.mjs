import {parseDocument} from 'yaml';
import {validSkillName} from '../writer/skill-name.mjs';

export const importLimit = 256 * 1024;
export function skillMetadata(text) {
  const front = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m.exec(text);
  if (!front || front.index !== 0) return null;
  const doc = parseDocument(front[1],{prettyErrors:false,logLevel:'silent'});
  if (doc.errors.length) return null;
  const name=doc.get('name'), description=doc.get('description');
  if (!validSkillName(name) || (description != null && typeof description !== 'string')) return null;
  return {name,description:(description ?? '').trim()};
}
export function importSkill(text) {
  if (new TextEncoder().encode(text).length > importLimit) throw Error('Choose text no larger than 256 KB.');
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) throw Error('Choose a UTF-8 text file.');
  const skill=skillMetadata(text);
  if (!skill) throw Error('Use a SKILL.md with a valid name in its front matter.');
  return {...skill,source:'import'};
}

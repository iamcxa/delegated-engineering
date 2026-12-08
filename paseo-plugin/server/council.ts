import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CouncilCard } from '../shared/council.ts';

// Cards live in the split-root state checkout when the project has one, else beside the workflow page.
const FOLDERS = ['docs/council/.spacedock-state', 'docs/council'];
const FENCE = /^[ \t]*(`{3,}|~{3,})[\s\S]*?^[ \t]*\1[`~]*[ \t]*$/gmu;
const OPTION = /^[ \t]*[-*][ \t]+(?:\*\*)?([A-Z])[.)](?:\*\*)?[ \t]*(.*?)[ \t]*$/gmu;

// The one-line scalars of workflow_check.scalar: quoted text kept whole, a comment after an unquoted value dropped.
function scalar(raw: string): string | undefined {
  const text = raw.trim();
  const single = /^'((?:[^']|'')*)'/u.exec(text);
  if (single) return single[1].replaceAll("''", "'") || undefined;
  const double = /^"((?:[^"\\]|\\.)*)"/u.exec(text);
  if (double) return double[1].replaceAll('\\"', '"') || undefined;
  const plain = text.startsWith('#') ? '' : text.split(/[ \t]#/u)[0].trim();
  return plain === '' || plain === 'null' || plain === '~' ? undefined : plain;
}

function frontmatter(text: string): Record<string, string | undefined> | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/u.exec(text);
  if (!match) return null;
  const fields: Record<string, string | undefined> = {};
  for (const line of match[1].split(/\r?\n/u)) {
    const field = /^([A-Za-z_][\w-]*):[ \t]*(.*)$/u.exec(line);
    if (field) fields[field[1]] = scalar(field[2]);
  }
  return fields;
}

function optionText(text: string, choice: string | undefined): string | undefined {
  if (!choice) return undefined;
  const question = /^## Question\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/mu.exec(text.replace(FENCE, ''));
  for (const option of question?.[1].matchAll(OPTION) ?? []) {
    if (option[1] === choice) return option[2].replace(/^\*\*[ \t]*/u, '') || undefined;
  }
  return undefined;
}

const instant = (decided: string | undefined) => {
  const time = decided === undefined ? NaN : Date.parse(decided);
  return Number.isNaN(time) ? -Infinity : time;
};

/** Every finished council card of the project at `root`, newest decision first; null when the project has no council. */
export async function readCouncil(root: string): Promise<{ cards: CouncilCard[]; unreadable: number } | null> {
  const claimed = new Set<string>();
  const cards: CouncilCard[] = [];
  let adopted = false;
  let unreadable = 0;
  for (const folder of FOLDERS) {
    let names: string[];
    try {
      names = await readdir(join(root, folder));
    } catch {
      continue;
    }
    adopted = true;
    for (const name of names.filter(name => name.endsWith('.md') && name !== 'README.md').sort()) {
      const slug = name.slice(0, -3);
      if (claimed.has(slug)) continue;
      claimed.add(slug);
      let text: string;
      try {
        text = await readFile(join(root, folder, name), 'utf8');
      } catch {
        unreadable++;
        continue;
      }
      const fields = frontmatter(text);
      if (!fields) { unreadable++; continue; }
      const verdict = fields.verdict;
      if (fields.status !== 'done' || (verdict !== 'ruled' && verdict !== 'his' && verdict !== 'unavailable')) continue;
      cards.push({
        slug, verdict,
        title: fields.title,
        decided: fields.decided,
        askedBy: fields.asked_by,
        choice: fields.choice,
        choiceText: optionText(text, fields.choice),
        appliedTo: fields.applied_to,
      });
    }
  }
  if (!adopted) return null;
  cards.sort((a, b) => instant(b.decided) - instant(a.decided) || (b.decided ?? '').localeCompare(a.decided ?? '') || a.slug.localeCompare(b.slug));
  return { cards, unreadable };
}

import { execFile } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { Ledger } from '../shared/ledger.ts';

// see docs/adr/0006-the-fleet-log-is-read-from-the-cards.md

const run = promisify(execFile);
const query = ['--archived', '--where', 'completed!=', '--fields', 'slug,title,owner,completed,pr,verdict', '--json'];
const reply = z.object({
  entities: z.array(z.object({
    slug: z.string(), title: z.string().optional(), owner: z.string().optional(),
    completed: z.string(), pr: z.string().optional(), verdict: z.string().optional(),
  })),
});

async function workflowsOf(root: string) {
  const entries = await readdir(join(root, 'docs'), { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(entries.filter(entry => entry.isDirectory()).map(async entry => {
    const page = await readFile(join(root, 'docs', entry.name, 'README.md'), 'utf8').catch(() => '');
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/u.exec(page)?.[1] ?? '';
    return /^(?:stages|"stages"|'stages'):/mu.test(frontmatter) ? entry.name : undefined;
  }));
  return found.filter((name): name is string => !!name);
}

export async function readLedger(projects: readonly { root: string; key: string }[]): Promise<Ledger> {
  const rows: Ledger['rows'] = [];
  const failed: string[] = [];
  await Promise.all(projects.map(async ({ root, key }) => {
    await Promise.all((await workflowsOf(root)).map(async workflow => {
      try {
        const { stdout } = await run('spacedock', ['status', '--workflow-dir', `docs/${workflow}`, ...query],
          { cwd: root, timeout: 15_000, maxBuffer: 16 * 1024 * 1024 });
        for (const card of reply.parse(JSON.parse(stdout)).entities) {
          rows.push({
            projectKey: key, workflow, slug: card.slug, completed: card.completed, goal: card.title || card.slug,
            seat: card.owner?.trim() || undefined, pr: card.pr || undefined, verdict: card.verdict || undefined,
          });
        }
      } catch (error) {
        console.warn(`Ledger: docs/${workflow} unavailable: ${error instanceof Error ? error.message : String(error)}`);
        failed.push(`docs/${workflow}`);
      }
    }));
  }));
  rows.sort((a, b) => (Date.parse(b.completed) || 0) - (Date.parse(a.completed) || 0)
    || a.workflow.localeCompare(b.workflow) || a.slug.localeCompare(b.slug));
  return { rows, noSeat: rows.filter(row => !row.seat).length, failed: failed.sort() };
}

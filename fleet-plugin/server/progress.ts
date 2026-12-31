import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const event = z.object({
  type: z.string(), ws: z.string().optional(), id: z.string().optional(),
  title: z.string().optional(), ts: z.string().optional(),
});
type Question = { title: string | null; since: string | null };
type Run = { active: Map<string, Question>; finished: boolean };

export function pendingQuestions(log: string, workspaces: ReadonlySet<string>) {
  const folder: Run = { active: new Map(), finished: false };
  const runs = new Map<string, Run>();
  let unread = false;
  for (const line of log.split('\n')) {
    if (!line.trim()) continue;
    try {
      const { type, ws, id, title, ts } = event.parse(JSON.parse(line));
      if (ws && !workspaces.has(ws)) continue;
      // Like Progress, the first scoped event forks the folder history up to that line.
      const run = ws ? runs.get(ws) ?? { active: new Map(folder.active), finished: folder.finished } : folder;
      if (ws) runs.set(ws, run);
      if (type === 'run.start') {
        run.active.clear();
        run.finished = false;
      } else if (type === 'run.finish') {
        run.active.clear();
        run.finished = true;
      }
      if (run.finished || !id) continue;
      if (type === 'question.ask') {
        run.active.set(id, { title: title ?? null, since: ts ?? null });
      } else if (type === 'question.answer' || type === 'question.remove') {
        run.active.delete(id);
      } else if (type === 'question.update' && title) {
        if (run.active.has(id)) run.active.set(id, { ...run.active.get(id)!, title });
      }
    } catch {
      unread = true;
    }
  }
  const pending = new Map<string, Map<string, Question>>();
  for (const [ws, run] of runs) if (run.active.size) pending.set(ws, run.active);
  return { pending, unread };
}

// A Progress event's workspace ID is the join key. Question IDs are local to each log.
export async function readProgress(workspaces: ReadonlySet<string>, root = join(homedir(), '.local', 'state', 'paseo-progress')) {
  const questions = new Map<string, Question>();
  let unread = false;
  try {
    const directories = await readdir(root, { withFileTypes: true });
    const logs = await Promise.allSettled(directories.filter(dir => dir.isDirectory()).map(async dir => {
      const log = await readFile(join(root, dir.name, 'progress.jsonl'), 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      return pendingQuestions(log, workspaces);
    }));
    for (const log of logs) {
      if (log.status === 'rejected') {
        unread = true;
        continue;
      }
      unread ||= log.value.unread;
      for (const [ws, open] of log.value.pending) {
        for (const question of open.values()) {
          const current = questions.get(ws);
          if (!current || (question.since ?? '') < (current.since ?? '')) questions.set(ws, question);
        }
      }
    }
  } catch (error) {
    unread = (error as NodeJS.ErrnoException).code !== 'ENOENT';
  }
  return { questions, unread };
}

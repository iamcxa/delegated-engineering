import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const event = z.object({
  type: z.string(), ws: z.string().optional(), id: z.string().optional(),
  title: z.string().optional(), ts: z.string().optional(),
});
type Question = { title: string | null; since: string | null };

export function pendingQuestions(log: string, workspaces: ReadonlySet<string>) {
  const active = new Map<string, Question & { ws: string }>();
  let unread = false;
  let finished = false;
  for (const line of log.split('\n')) {
    if (!line.trim()) continue;
    try {
      const { type, ws, id, title, ts } = event.parse(JSON.parse(line));
      if (type === 'run.start') {
        active.clear();
        finished = false;
      } else if (type === 'run.finish') {
        active.clear();
        finished = true;
      }
      if (finished || !id) continue;
      if (type === 'question.ask') {
        if (ws && workspaces.has(ws)) active.set(id, { ws, title: title ?? null, since: ts ?? null });
        else active.delete(id);
      } else if (type === 'question.answer' || type === 'question.remove') {
        if (!ws || active.get(id)?.ws === ws) active.delete(id);
      } else if (type === 'question.update' && title) {
        const question = active.get(id);
        if (question && (!ws || question.ws === ws)) question.title = title;
      }
    } catch {
      unread = true;
    }
  }
  const pending = new Map<string, Map<string, Question>>();
  for (const [id, { ws, ...question }] of active) {
    const questions = pending.get(ws) ?? new Map<string, Question>();
    questions.set(id, question);
    pending.set(ws, questions);
  }
  return { pending, unread };
}

// A Progress event's workspace ID is the join key. Question IDs are local to each log.
export async function readProgress(workspaces: ReadonlySet<string>) {
  const root = join(homedir(), '.local', 'state', 'paseo-progress');
  const questions = new Map<string, Question>();
  let unread = false;
  try {
    const directories = await readdir(root, { withFileTypes: true });
    const logs = await Promise.allSettled(directories.filter(dir => dir.isDirectory()).map(async dir =>
      pendingQuestions(await readFile(join(root, dir.name, 'progress.jsonl'), 'utf8'), workspaces),
    ));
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
  } catch {
    unread = true;
  }
  return { questions, unread };
}

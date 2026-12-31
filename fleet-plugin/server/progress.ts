import { readdir, readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { inTimeline, type FleetEvent } from '../shared/events.ts';

const event = z.object({
  type: z.string(), ws: z.string().optional(), id: z.string().optional(),
  title: z.string().optional(), ts: z.string().optional(), outcome: z.string().optional(),
});
type Question = { title: string | null; since: string | null };
type Run = { active: Map<string, Question>; finished: boolean };
type ProgressEvent = FleetEvent & { workspaceId: string };

export function pendingQuestions(log: string, workspaces: ReadonlySet<string>, now = new Date(), logId = '') {
  const folder: Run = { active: new Map(), finished: false };
  const runs = new Map<string, Run>();
  const answerTimes: number[] = [];
  const events: ProgressEvent[] = [];
  function addEvent(kind: FleetEvent['kind'], ws: string, at: string | undefined, title: string, ref?: string) {
    if (!at || !inTimeline(at, now)) return;
    events.push({ id: JSON.stringify([logId, ws, kind, at, ref]), kind, at, title, ref, workspaceId: ws });
  }
  let unread = false;
  for (const line of log.split('\n')) {
    if (!line.trim()) continue;
    try {
      const { type, ws, id, title, ts, outcome } = event.parse(JSON.parse(line));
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
        if (ws) addEvent('finished', ws, ts, outcome || '完成執行');
      }
      if (type === 'deliverable.add' && ws && title) addEvent('deliverable', ws, ts, title, id);
      if (run.finished || !id) continue;
      if (type === 'question.ask') {
        run.active.set(id, { title: title ?? null, since: ts ?? null });
        if (ws) addEvent('ask', ws, ts, title || '提出問題', id);
      } else if (type === 'question.answer' || type === 'question.remove') {
        const question = run.active.get(id);
        if (ws && question && type === 'question.answer') {
          const elapsed = Date.parse(ts ?? '') - Date.parse(question.since ?? '');
          if (Number.isFinite(elapsed) && elapsed >= 0) answerTimes.push(elapsed);
          addEvent('answer', ws, ts, question.title || '回答問題', id);
        }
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
  return { pending, unread, answerTimes, events };
}

export function answerSummary(times: number[]) {
  if (!times.length) return null;
  const ordered = times.slice().sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  const median = ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
  return { total: ordered.length, median, p90: ordered[Math.ceil(ordered.length * 0.9) - 1] };
}

// A Progress event's workspace ID is the join key. Question IDs are local to each log.
export async function readProgress(workspaces: ReadonlySet<string>, root = join(homedir(), '.local', 'state', 'paseo-progress')) {
  const questions = new Map<string, Question>();
  const answerTimes: number[] = [];
  const events: ProgressEvent[] = [];
  const now = new Date();
  let unread = false;
  try {
    const directories = await readdir(root, { withFileTypes: true });
    const logs = await Promise.allSettled(directories.filter(dir => dir.isDirectory()).map(async dir => {
      const log = await readFile(join(root, dir.name, 'progress.jsonl'), 'utf8').catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return '';
        throw error;
      });
      return pendingQuestions(log, workspaces, now, dir.name);
    }));
    for (const log of logs) {
      if (log.status === 'rejected') {
        unread = true;
        continue;
      }
      unread ||= log.value.unread;
      for (const time of log.value.answerTimes) answerTimes.push(time);
      for (const event of log.value.events) events.push(event);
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
  return { questions, unread, answers: unread ? null : answerSummary(answerTimes), events };
}

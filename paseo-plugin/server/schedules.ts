import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { schedule, run, type ScheduleResult } from '../shared/schedules.ts';

export async function readSchedules(home: string | undefined, zone = Intl.DateTimeFormat().resolvedOptions().timeZone): Promise<ScheduleResult> {
  const configured = Boolean(home?.trim());
  const result: ScheduleResult = { state: 'complete', source: configured ? 'configured' : 'default', zone, incomplete: false, items: [] };
  try { new Intl.DateTimeFormat('en', { timeZone: zone }); } catch { return { ...result, state: 'unreadable' }; }
  if (!zone || (configured && !isAbsolute(home!.trim()))) return { ...result, state: 'unreadable' };
  const directory = join(configured ? home!.trim() : join(homedir(), '.paseo'), 'schedules');
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch (error) { return { ...result, state: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'unreadable' }; }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    try {
      const file = await open(join(directory, entry.name), constants.O_RDONLY | constants.O_NOFOLLOW);
      let raw: string;
      try {
        if (!(await file.stat()).isFile()) { result.incomplete = true; continue; }
        raw = await file.readFile('utf8');
      } finally { await file.close(); }
      const record = schedule.parse(JSON.parse(raw));
      const runs = record.runs.map(value => {
        const parsed = run.safeParse(value);
        if (!parsed.success) return parsed;
        const date = parsed.data.scheduledFor ?? parsed.data.startedAt;
        return date && Number.isFinite(Date.parse(date)) ? parsed : { success: false as const };
      });
      result.items.push({ ...record, runs: runs.flatMap(item => item.success ? [item.data] : []), incompleteRuns: runs.some(item => !item.success) });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') result.incomplete = true;
    }
  }
  if (result.incomplete && !result.items.length) result.state = 'unreadable';
  return result;
}

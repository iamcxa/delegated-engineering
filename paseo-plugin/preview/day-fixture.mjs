import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const counts = [[6, 55], [5, 812], [4, 625], [3, 603], [2, 510], [1, 345], [30, 650], [29, 615], [28, 655], [27, 630]];
export const selected = '2026-12-05';
export const makeLine = (iso, name) => iso + ' CHANNEL-WAKE ' + name + '\n';

export async function seedDays(directory) {
  const log = counts.slice().reverse().flatMap(([day, count]) => Array.from({ length: count }, (_, i) => {
    // 16:00Z on the preceding date is midnight in Asia/Singapore.
    const stamp = new Date(Date.UTC(2026, day > 6 ? 10 : 11, day - 1, 16, 0, i))
      .toISOString().replace('.000Z', 'Z');
    return makeLine(stamp, 'synthetic-' + day + '-' + i);
  })).join('');
  await writeFile(join(directory, 'alerts.log'), log);
  await writeFile(join(directory, 'service-notices.jsonl'), '');
}

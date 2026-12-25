import { randomUUID } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function seedScheduleFixtures(home, now = Date.now()) {
  if (!home) throw new Error('Expected synthetic preview home');
  const dir = join(home, 'schedules');
  await mkdir(dir, { recursive: true });
  const target = randomUUID();
  const otherTarget = randomUUID();
  const newAgent = { type: 'new-agent', config: { provider: 'claude', cwd: join(dirname(home), 'workspace') } };
  const at = minutes => new Date(now + minutes * 60000).toISOString();
  const taipeiNow = new Date(now + 8 * 3600000);
  let midnight =
    Date.UTC(taipeiNow.getUTCFullYear(), taipeiNow.getUTCMonth(), taipeiNow.getUTCDate() + 1, 0, 15) - 8 * 3600000;
  if (midnight - now < 3600000) midnight += 86400000;
  const stale = '2099-01-01T00:00:00.000Z';
  const base = {
    createdAt: at(-1440),
    updatedAt: at(-10),
    pausedAt: null,
    expiresAt: null,
    prompt: 'Synthetic schedule prompt for the isolated preview.',
    cadence: { type: 'cron', expression: '*/30 * * * *', timezone: 'UTC' },
    nextRunAt: at(120),
    lastRunAt: null,
    maxRuns: null,
    runs: [],
  };
  const run = (id, startedAt, status) => ({
    id,
    scheduledFor: startedAt,
    startedAt,
    endedAt: status === 'running' ? null : startedAt,
    status,
    agentId: null,
    workspaceId: null,
    output: null,
    error: null,
  });
  const fixtures = [
    {
      ...base,
      id: 'sample-heartbeat-a',
      name: 'Preview heartbeat A',
      target: { type: 'agent', agentId: target },
      status: 'active',
      nextRunAt: at(150),
    },
    {
      ...base,
      id: 'sample-heartbeat-b',
      name: 'Preview heartbeat B',
      target: { type: 'agent', agentId: target },
      status: 'paused',
      nextRunAt: at(120),
      cadence: { type: 'cron', expression: '0 */2 * * *', timezone: 'UTC' },
    },
    {
      ...base,
      id: 'sample-heartbeat-d',
      name: 'Preview heartbeat D',
      target: { type: 'agent', agentId: target },
      status: 'active',
      nextRunAt: at(55),
      cadence: { type: 'cron', expression: '0 9 * * *', timezone: 'Asia/Singapore' },
    },
    {
      ...base,
      id: 'sample-heartbeat-c',
      name: 'Preview heartbeat C',
      target: { type: 'agent', agentId: otherTarget },
      status: 'active',
      nextRunAt: at(180),
      cadence: { type: 'cron', expression: '0 9 * * 1', timezone: 'Asia/Singapore' },
    },
    {
      ...base,
      id: 'sample-once',
      name: 'Preview one-time',
      target: newAgent,
      status: 'active',
      maxRuns: 1,
      nextRunAt: new Date(midnight).toISOString(),
    },
    {
      ...base,
      id: 'sample-capped',
      name: 'Preview capped',
      target: newAgent,
      status: 'paused',
      maxRuns: 3,
      nextRunAt: at(180),
      cadence: { type: 'cron', expression: '0 0 1 1 *', timezone: 'UTC' },
    },
    {
      ...base,
      id: 'sample-days',
      name: 'Preview days',
      target: newAgent,
      status: 'active',
      nextRunAt: at(3 * 1440),
      cadence: { type: 'every', everyMs: 900000 },
    },
    {
      ...base,
      id: 'sample-far',
      name: 'Preview date only',
      target: newAgent,
      status: 'active',
      nextRunAt: at(30 * 1440),
    },
    {
      ...base,
      prompt:
        'Synthetic schedule prompt for the isolated preview.\n' +
        'A long synthetic line for scrolling.\n'.repeat(35) +
        'End of synthetic prompt.',
      id: 'sample-ended',
      name: 'Preview ended',
      target: { type: 'agent', agentId: target },
      status: 'completed',
      lastRunAt: '2026-01-01T00:00:00.000Z',
      nextRunAt: stale,
      runs: [
        run('run-1', '2026-01-01T00:00:00.000Z', 'succeeded'),
        run('run-2', '2025-12-31T00:00:00.000Z', 'failed'),
        run('run-3', '2025-12-30T00:00:00.000Z', 'running'),
      ],
    },
    {
      ...base,
      id: 'sample-ended-fallback',
      name: 'Preview ended fallback',
      target: { type: 'agent', agentId: target },
      status: 'completed',
      nextRunAt: stale,
      runs: [run('fallback-run', '2026-01-02T00:00:00.000Z', 'succeeded')],
    },
    {
      ...base,
      id: 'sample-ended-empty',
      name: 'Preview ended without time',
      target: newAgent,
      status: 'completed',
      nextRunAt: stale,
    },
    {
      ...base,
      id: 'sample-foreign-daily',
      name: 'Preview foreign daily',
      target: newAgent,
      status: 'active',
      nextRunAt: at(40 * 1440),
      cadence: { type: 'cron', expression: '0 9 * * *', timezone: 'America/New_York' },
    },
    {
      ...base,
      id: 'sample-foreign-weekly',
      name: 'Preview foreign weekly',
      target: newAgent,
      status: 'active',
      nextRunAt: at(41 * 1440),
      cadence: { type: 'cron', expression: '0 9 * * 1', timezone: 'Europe/London' },
    },
  ];
  fixtures.push(
    ...Array.from({ length: 8 }, (_, index) => ({
      ...base,
      id: `sample-long-${index}`,
      name: `Long synthetic schedule title for scrolling and wrapping ${index}`,
      target: newAgent,
      status: 'paused',
      nextRunAt: at(300 + index * 30),
    })),
  );
  for (const item of fixtures) {
    const file = join(dir, `${item.id}.json`);
    await writeFile(file + '.tmp', JSON.stringify(item));
    await rename(file + '.tmp', file);
  }
  await writeFile(
    join(dir, 'ignored.json.tmp'),
    JSON.stringify({ ...fixtures[0], id: 'temporary-sentinel', name: 'Temporary sentinel' }),
  );
  return fixtures;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await seedScheduleFixtures(process.argv[2]);

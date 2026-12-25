import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const directory = process.argv[2];
if (!directory) throw new Error('Pass a new synthetic fixture directory');
await mkdir(directory);
await writeFile(join(directory, 'catalog.json'), '[]');
await mkdir(join(directory, 'config'));
await writeFile(join(directory, 'config', 'projects.json'), '[]');
const scenario = process.env.PREVIEW_HEALTH_SCENARIO ?? 'fresh';
const scenarios = ['fresh', 'stale', 'degraded', 'missing', 'unreadable', 'reason', 'unknown'];
if (!scenarios.includes(scenario)) throw new Error('Unknown PREVIEW_HEALTH_SCENARIO');
const fixtureNow = Math.floor(Date.now() / 60_000) * 60_000;
const stamp = minutes => new Date(fixtureNow - minutes * 60_000).toISOString();
if (scenario !== 'missing') {
  const heartbeat =
    scenario === 'unreadable'
      ? '{'
      : JSON.stringify({
          finished: stamp(scenario === 'stale' ? 42 : 2),
          result: scenario === 'degraded' ? 'error' : 'ok',
        });
  await writeFile(join(directory, 'heartbeat.json'), heartbeat);
}
await writeFile(join(directory, 'gap.json'), JSON.stringify({ from: stamp(45), to: stamp(26), minutes: 19 }));
await writeFile(join(directory, '.watcher-preview'), 'synthetic\n');

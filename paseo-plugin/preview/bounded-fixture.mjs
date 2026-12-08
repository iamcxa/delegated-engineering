import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function stamp(seconds) {
  return new Date(Date.UTC(2026, 11, 2, 0, 0, seconds)).toISOString().replace('.000Z', 'Z');
}

export const newestFixtureMarker = 'synthetic-live-poll-row';
export function addedLine() {
  return stamp(7000) + ' CHANNEL-WAKE ' + newestFixtureMarker + '\n';
}

export async function seedBounded(directory, size = 5500) {
  await mkdir(join(directory, 'watches'), { recursive: true });
  const countJournal = size === 5500 ? 1500 : 0;
  const countLog = size - countJournal;
  const log = Array.from({ length: countLog }, (_, i) => {
    const tail = i === 0 ? ' oldest-synthetic-event' : i === countLog - 51 ? ' synthetic-page-two-only' : '';
    const date = stamp(size > 200 ? i : i * 3600);
    const message = size > 200 ? ' ' + 'x'.repeat(430) : '';
    if (i === countLog - 51 || i === countLog - 1) return date + ' ACK watch=w-a1b2c3 ' + tail + message + '\n';
    return date + ' CHANNEL-WAKE synthetic-' + i + tail + message + '\n';
  }).join('');
  const journal = Array.from({ length: countJournal }, (_, i) => JSON.stringify({
    source: 'watcher', id: (i + 1).toString(16).padStart(32, '0'), status: 'logged',
    time: stamp(i), kind: 'waiting', message: 'Synthetic notice ' + 'j'.repeat(275),
    recipient: 'synthetic', recipient_host: 'synthetic.invalid',
  }) + '\n').join('');
  await Promise.all([
    writeFile(join(directory, '.watcher-preview'), 'synthetic\n'),
    writeFile(join(directory, 'alerts.log'), log),
    writeFile(join(directory, 'service-notices.jsonl'), journal),
    writeFile(join(directory, 'catalog.json'), JSON.stringify([
      { host: 'local', id: 'synthetic-subject', title: { en: 'Synthetic subject', 'zh-Hant': '合成對象' }, labels: {} },
      { host: 'local', id: 'synthetic-registrar', title: { en: 'Synthetic registrar', 'zh-Hant': '合成登記代理' }, labels: {} },
    ])),
    writeFile(join(directory, 'watches', 'w-a1b2c3.json'), JSON.stringify({
      id: 'w-a1b2c3', created_at: stamp(-60), target: 'synthetic-subject', host: 'local',
      alert_to: 'synthetic-registrar', alert_to_host: 'local', status: 'active',
    })),
    writeFile(join(directory, 'heartbeat.json'), JSON.stringify({ finished: new Date().toISOString(), result: 'ok' })),
  ]);
}

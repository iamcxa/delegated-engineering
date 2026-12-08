import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Identity } from '../shared/activity.ts';

const digest = (seed: string) => createHash('sha256').update(seed).digest('hex');
export const watchId = (seed: string) => 'w-' + digest(seed).slice(0, 6);
const agent = (seed: string) => digest('shared').slice(0, 8) + digest(seed).slice(8, 32);
const host = (seed: string) => 'ssh://' + digest(seed).slice(0, 8) + '.invalid';
const first = { id: agent('first'), host: 'local' };
const second = { id: agent('second'), host: host('second') };
const inbox = { id: agent('inbox'), host: host('inbox') };
const peer = { id: agent('peer'), host: host('peer') };

export async function writeFixture(stateDir: string, idleSubject = first) {
  const folder = join(stateDir, 'watches');
  await mkdir(folder);
  const before = '2000-01-01T00:00:00Z';
  const time = '2000-01-02T00:00:00Z';
  const after = '2000-01-03T00:00:00Z';
  const impossibleDate = '2000-02-30T00:00:00Z';
  const file = (seed: string) => join(folder, watchId(seed) + '.json');
  const save = async (seed: string, subject: Identity, overrides: Record<string, string> = {}) => {
    await writeFile(file(seed), JSON.stringify({
      id: watchId(seed), target: subject.id, host: subject.host, status: 'stopped', created_at: before,
      alert_to: inbox.id, alert_to_host: inbox.host, ...overrides,
    }));
  };
  await save('first', idleSubject, { created_at: time });
  await save('second', second);
  await save('stale', second, { created_at: after });
  await save('mismatched', second, { id: watchId('first') });
  await save('invalid-date', second, { created_at: impossibleDate });
  await save('no-subject', second, { host: '' });
  await save('no-recipient', second, { alert_to_host: '' });
  await save('seat', second, { alert_to: 'seat' });
  await writeFile(file('bad-record'), '{');
  await mkdir(file('unreadable'));

  const arrow = `${inbox.id.slice(0, 8)}@${inbox.host}`;
  const alert = (seed: string, condition: string, route = arrow, text = 'same title') =>
    `${time} ALERT watch=${watchId(seed)} cond=${condition} -> ${route}: ${text}`;
  const waitFor = (seed: string, details: string) =>
    `${time} WAIT watch=${watchId(seed)} id=fixture for=${details} every=1 box=2`;
  const idle = alert('first', 'idle');
  const wait = waitFor('second', `${peer.id} on ${peer.host} watch=${watchId('first')}`);
  const unresolved = ['absent', 'stale', 'mismatched', 'invalid-date', 'bad-record', 'unreadable']
    .map(seed => waitFor(seed, seed));
  const unknownRecipient = [
    alert('seat', 'idle'),
    alert('first', 'idle', `${inbox.id.slice(0, 8)}@${second.host}`),
    alert('first', 'idle', `${digest('different').slice(0, 8)}@${inbox.host}`),
    alert('first', 'end-notice'),
    waitFor('no-recipient', 'missing route host'),
  ];
  const unknownSubject = waitFor('no-subject', 'missing subject host');
  const malformed = [
    'malformed row',
    wait.replace(' watch=', ' watch=prefix-'),
    wait.replace(watchId('second'), watchId('second') + 'a'),
    `${time} NOTE ${idle}`,
    idle.slice(0, idle.indexOf(' ->')),
    idle.replace(time, impossibleDate),
    '',
  ];
  const long = waitFor('second', `${'長內容'.repeat(60000)}\u2028END`);
  const lines = [idle, wait, idle, ...unresolved, ...unknownRecipient, unknownSubject, ...malformed, long, idle];
  await writeFile(join(stateDir, 'alerts.log'), lines.join('\n') + '\n');
  return { first: idleSubject, second, inbox, time, arrow, idle, wait, unresolved, unknownRecipient, unknownSubject, malformed, long, lines };
}

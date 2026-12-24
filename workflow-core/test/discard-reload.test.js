import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FlowSession } from '../src/session.ts';

const digest = ch => ch.repeat(64);
const shown = (rounds, d) => ({
  state: 'shown',
  project: 'demo',
  unreadable: [],
  committed: [],
  digests: { 'docs/dev/README.md': digest(d) },
  workflows: [{
    name: 'dev',
    path: 'docs/dev/README.md',
    lines: [],
    stages: [
      { name: 'build', initial: true },
      { name: 'verify', 'feedback-to': 'build', rounds, 'on-limit': 'ask' },
      { name: 'done', terminal: true },
    ],
  }],
});

test('reloading after discarding a stale draft still flags an unseen concurrent change', async () => {
  const readings = [shown('2', 'a'), shown('5', 'b')];
  let reads = 0;
  const saved = [];
  const session = new FlowSession({
    read: async () => readings[Math.min(reads++, readings.length - 1)],
    save: async (changes, digests) => {
      if (saved.length === 0) {
        saved.push('refused');
        return { state: 'refused-changed', pages: [{ path: 'docs/dev/README.md', text: 'x' }] };
      }
      saved.push(changes);
      return { state: 'saved', problems: [] };
    },
  });
  await session.load();
  session.openFlow('dev', 'verify');
  session.setRounds('3');
  await session.save();
  session.discard();
  session.openFlow('dev', 'verify');
  session.setRounds('4');
  await session.reload();
  assert.notEqual(session.conflict(0), undefined, 'reload after discard must not erase conflict check against unseen value');
  assert.equal(session.canSave, false);
});

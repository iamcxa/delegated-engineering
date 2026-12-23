// Golden bytes come from de flow v5 (fbec6f5a). Each fingerprint covers a
// sequence of exit codes and complete pages, including pages left by refusals.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { batch } from '../writer/actions.mjs';

const path = 'docs/trial/README.md';
const base = [
  '---',
  'entity-type: task',
  'stages:',
  '  states:',
  '    - name: start',
  '      initial: true',
  '    - name: inspect',
  '    - name: done',
  '      terminal: true',
  '  transitions:',
  '    - from: start',
  '      to: inspect',
  '      label: READY',
  '---',
  '### `start`',
  '',
  '### `inspect`',
  '',
  '### `done`',
  '',
].join('\n');
const action = (kind, fields = {}) => ({ kind, workflow: 'trial', stage: 'inspect', ...fields });
const words = 'Compare "計畫" and #2.';
const sequences = [
  [action('add'), action('add')],
  [action('stage', { stage: 'audit', after: 'inspect' }), action('stage', { stage: 'audit' })],
  [
    action('branch', { stage: 'start', to: 'inspect', text: 'OK' }),
    action('branch', { to: 'start', text: 'OK' }),
  ],
  [action('describe', { text: words }), action('describe', { text: words })],
  [action('if', { text: 'allowed' }), action('if')],
  [action('gate', { on: true }), action('gate', { on: false })],
  [
    action('skills', { skills: [{ name: 'one' }, { name: 'two', if: words }] }),
    action('skills', { skills: [] }),
  ],
  [
    action('call', { to: 'other', wait: true, on: ['OK=start'], with: { task: words } }),
    action('call', { none: true }),
  ],
  [
    action('io', { carries: ['task'], results: ['OK'], handsBack: words, from: ['person'] }),
    action('io', { from: [] }),
  ],
  [
    action('rounds', { rounds: '3' }),
    action('back-to', { to: 'start' }),
    action('rounds', { rounds: '90071992547409931234' }),
    action('on-limit', { value: 'ask' }),
    action('tell', { text: words }),
    action('no-loop'),
  ],
];

for (const [eol, golden] of [
  ['\n', 'c758e0b75fbc9a8ba369584396ac8ab833dd12e967948da5dfe8a1ca92dee879'],
  ['\r\n', '49332a425bed6322bd530dc257181056ad58965603588d54fbac8f90e60902f8'],
]) {
  test('v5 decisions and page bytes on ' + (eol === '\n' ? 'LF' : 'CRLF'), () => {
    const hash = createHash('sha256');
    for (const sequence of sequences) {
      let text = sequence[0].kind === 'add' ? null : base.replaceAll('\n', eol);
      for (const edit of sequence) {
        let code = 0;
        try {
          text = batch({ pages: { [path]: text }, actions: [edit] }).pages[path] ?? text;
        } catch {
          code = 2;
        }
        hash.update(JSON.stringify([code, text]) + '\n');
      }
    }
    assert.equal(hash.digest('hex'), golden);
  });
}

test('each legacy sequence reproduces the v5 refusal count and complete page bytes', async () => {
  const { readFileSync } = await import('node:fs');
  const { core, replay } = await import('./legacy-replay.mjs');
  const expected = JSON.parse(readFileSync(new URL('./legacy-v5.json', import.meta.url), 'utf8'));
  assert.deepEqual(await replay(core), expected);
});

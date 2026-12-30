import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as practice from '../shared/practices.ts';
import { compiled } from './compiled.ts';
import { FlowTool } from '../server/flow.ts';
import { Practices } from '../server/practices.ts';
import { holdFor } from '../shared/answer.ts';
import { agentText, projectPractices, titleOfPractice, type PracticeRequest } from '../shared/practices.ts';
import { de, endpoint } from './fleet-harness.ts';

const read = { action: 'read' } as const;
const one = { id: 'P1', rev: 1 };
const tick = async () => {
  await new Promise(resolve => setImmediate(resolve));
};
test('practice presses use the shared hold, expose no edit early and never replay on cleanup', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  for (const action of ['remove', 'restore', 'rewrite'] as const) {
    const calls: { args: string[]; input?: string }[] = [];
    const book = new Practices(async (args, input) => {
      if (args[0] !== 'list') calls.push({ args, input });
      return { exit: 0, stdout: '[]' };
    });
    const words = action === 'rewrite' ? '每盤都標時間。' : undefined;
    const press = { ...one, action, words, press: 'first' };
    const held = await book.handle(press);
    assert.equal(held.changes[0].due - held.now, holdFor);
    t.mock.timers.tick(holdFor - 1);
    assert.deepEqual(calls, []);
    await book.handle({ action: 'cancel', press: 'first' });
    t.mock.timers.tick(holdFor);
    assert.deepEqual(calls, []);
    await book.handle({ ...press, press: 'second' });
    assert.equal((await book.handle({ ...press, press: 'third' })).refused, true);
    await book.handle({ action: 'cancel', press: 'first' });
    t.mock.timers.tick(holdFor);
    await tick();
    assert.deepEqual(calls, [{ args: [action, one.id, '--if-rev', '1', ...(words ? ['--stdin'] : [])], input: words }]);
    assert.equal((await book.handle(read)).changes[0].state, 'sent');
    assert.equal((await book.handle({ action: 'look', press: 'late' })).refused, true);
    assert.equal((await book.handle({ ...press, press: 'late' })).refused, true);
    await book.handle({ ...press, press: 'last' });
    book.stop();
    t.mock.timers.tick(holdFor);
    assert.equal(calls.length, 1);
  }
});

test('real practice RPC and command share a temporary project, reject a stale press and keep other projects separate', {
  timeout: 60_000,
}, async t => {
  const home = await mkdtemp(join(tmpdir(), 'practice-demo-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const roots = ['a', 'b'].map(name => join(home, name));
  for (const root of roots) execFileSync('git', ['init', '-q', root]);
  const dir = join(roots[0], '.git', 'de-practice');
  await mkdir(dir);
  await writeFile(join(dir, 'lines.md'), 'Label trays.\n');
  t.mock.method(FlowTool.prototype, 'tool', async () => ({ de }));
  const rpc = endpoint(roots);
  const call = (request: PracticeRequest, workspaceId = 'ws0') => rpc(projectPractices, { workspaceId, request });
  assert.equal((await call(read, 'ws1')).rows.length, 0);
  await assert.rejects(call(read, 'missing'));
  const { rows } = await call(read);
  assert.deepEqual(
    rows.map(r => [r.id, r.seen, r.source]),
    [['P1', true, null]],
  );
  const cli = (...args: string[]) => execFileSync(de, ['practice', ...args], { cwd: roots[0] });
  cli('remove', 'P1');
  assert.ok((await call(read)).rows[0].removedAt);
  cli('restore', 'P1');
  assert.equal((await call(read)).rows[0].active, true);
  await call({ action: 'seen', ids: ['P1'] });
  assert.equal(await readFile(join(dir, 'undone.md'), 'utf8'), '');
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  await call({ ...one, action: 'remove', press: 'stale' });
  t.mock.timers.tick(holdFor);
  let result = await call(read);
  while (result.changes[0].state === 'sending') result = await call(read);
  assert.equal(result.changes[0].state, 'failed');
  assert.equal(result.rows[0].active, true);
  assert.equal(await readFile(join(dir, 'lines.md'), 'utf8'), agentText(rows[0]) + '\n');
});

test('only opening the page asks for missing Chinese and the old English remains readable during a rewrite', async () => {
  const version = { at: null, zh: null, en: 'Mark the tray.' };
  const old = { ...one, source: null, seen: true, active: true, removedAt: null, versions: [version] };
  const pending = { ...old, id: 'P2', versions: [version, { at: null, zh: '每盤記下時間。', en: null }] };
  const failed = { ...old, id: 'P3', versions: [{ ...version, translation: 'failed' }] };
  const calls: string[][] = [];
  const book = new Practices(async args => {
    if (args[0] !== 'list') calls.push(args);
    return { exit: 0, stdout: JSON.stringify([old, pending, failed]) };
  });
  const { rows } = await book.handle(read);
  assert.deepEqual(calls, []);
  assert.deepEqual(rows.map(titleOfPractice), [version.en, pending.versions[1].zh, version.en]);
  assert.equal(agentText(rows[1]), version.en);
  await book.handle({ action: 'open' });
  assert.deepEqual(calls, [['translate', 'P1', '--missing']]);
  await book.handle({ action: 'seen', ids: ['P1', 'P2'] });
  assert.deepEqual(calls.at(-1), ['seen', 'P1', 'P2']);
});

test('leaving the list marks its displayed new IDs and an edit keeps the revision the person began with', async () => {
  const row = {
    ...one,
    active: true,
    seen: false,
    versions: [{ zh: '標好時間。', en: 'Label the time.', at: null }],
    removedAt: null,
    source: null,
  };
  const readRows = [row, { ...row, id: 'P2', active: false }, { ...row, id: 'P3', seen: true }];
  const actions: PracticeRequest[] = [];
  const books = (await compiled('practice-book.ts', {
    '@tanstack/react-query': {
      useQuery: () => ({ data: { rows: readRows, changes: [] } }),
      useQueryClient: () => ({ setQueryData: () => {} }),
    },
    '@getpaseo/plugin/client': {
      useRpc:
        () =>
        ({ request }: { request: PracticeRequest }) =>
          actions.push(request),
    },
    './answering.tsx': {
      timed: async (call: () => unknown) => call(),
      usePresses: () => ({
        goingOf: () => undefined,
        press: (_key: string, _act: unknown, way: { send: (id: string) => void }) => way.send('press'),
      }),
    },
  })) as typeof import('../client/work/practice-book.ts');
  const book = books.usePracticeBook('host', 'ws', true);
  let leave: () => void = () => {};
  let draft: unknown;
  const screen = { practices: book, say: (key: string) => key, work: { at: '' } };
  const page = (await compiled('practices.tsx', {
    'react/jsx-runtime': jsx,
    react: {
      useRef: (current: unknown) => ({ current }),
      useEffect: (enter: () => () => void) => {
        leave = enter();
      },
      useState: () => [
        draft,
        (next: unknown) => {
          draft = next;
        },
      ],
    },
    './parts.tsx': { useScreen: () => screen },
    './away.tsx': { useRemoval: () => ({}) },
    './frame.tsx': { besideOf: () => undefined },
    '../../shared/practices.ts': practice,
  })) as typeof import('../client/work/practices.tsx');
  page.PracticesPage({ book });
  assert.deepEqual(actions, [{ action: 'open' }]);
  assert.deepEqual(
    book.active.map(r => r.id),
    ['P1', 'P3'],
  );
  const detail = () => {
    const element = page.PracticeView({ id: 'P1' });
    return element?.type(element.props).props;
  };
  detail().foot.act.props.onPress();
  assert.equal(detail().above.props.box.value, row.versions[0].zh);
  detail().above.props.box.onChange('每盤都要標時間。');
  row.rev = 2;
  detail().above.props.send();
  assert.deepEqual(actions.at(-1), { ...one, action: 'rewrite', press: 'press', words: '每盤都要標時間。' });
  leave();
  assert.deepEqual(actions.at(-1), { action: 'seen', ids: ['P1'] });
});

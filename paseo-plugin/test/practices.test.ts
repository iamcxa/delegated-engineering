import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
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
  await call({ action: 'open' }, 'ws1');
  assert.equal((await readdir(join(roots[1], '.git'))).includes('de-practice'), false);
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
  const interrupted = { ...old, id: 'P4', versions: [{ ...version, translation: 'pending' }] };
  const calls: string[][] = [];
  const book = new Practices(async args => {
    if (args[0] !== 'list') calls.push(args);
    return { exit: 0, stdout: JSON.stringify([old, pending, failed, interrupted]) };
  });
  const { rows } = await book.handle(read);
  assert.deepEqual(calls, []);
  assert.deepEqual(rows.map(titleOfPractice), [version.en, pending.versions[1].zh, version.en, version.en]);
  assert.equal(agentText(rows[1]), version.en);
  await book.handle({ action: 'open' });
  await tick();
  assert.deepEqual(calls, [
    ['translate', 'P1', '--missing'],
    ['translate', 'P4', '--missing'],
  ]);
  await book.handle({ action: 'seen', ids: ['P1', 'P2'] });
  assert.deepEqual(calls.at(-1), ['seen', 'P1', 'P2']);
});

test('a poll spanning delivery cannot pair the old list with a sent removal', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let deliver = false;
  const row = {
    ...one,
    source: null,
    seen: true,
    active: true,
    removedAt: null,
    versions: [{ at: null, zh: null, en: 'Label trays.' }],
  };
  const book = new Practices(async args => {
    if (args[0] === 'remove') row.active = false;
    const stdout = JSON.stringify([row]);
    if (args[0] === 'list' && deliver) {
      deliver = false;
      t.mock.timers.tick(holdFor);
      await tick();
    }
    return { exit: 0, stdout };
  });
  await book.handle({ ...one, action: 'remove', press: 'first' });
  deliver = true;
  const during = await book.handle(read);
  assert.equal(during.rows[0].active, true);
  assert.equal(during.changes[0].state, 'held');
  const after = await book.handle(read);
  assert.equal(after.changes[0].state, 'sent');
  assert.equal(after.rows[0].active, false);
});

test('a saved rewrite survives translation failure and retry while a stale change fails', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const words = '每盤都標時間。';
  const version = { at: null, en: 'Label trays.', zh: null };
  const row = {
    ...one,
    source: null,
    seen: true,
    active: true,
    removedAt: null,
    versions: [version] as practice.Practice['versions'],
  };
  const book = new Practices(async args => {
    if (args[0] === 'list') return { exit: 0, stdout: JSON.stringify([row]) };
    if (row.rev === 1) {
      row.versions.push({ at: null, zh: words, en: null, translation: 'failed' });
      row.rev++;
    }
    return { exit: 1, stdout: '' };
  });
  const state = async () => (await book.handle(read)).changes[0].state;
  const send = async (press: string, text: string) => {
    await book.handle({ ...one, action: 'rewrite', words: text, press });
    t.mock.timers.tick(holdFor);
    await tick();
    return state();
  };
  assert.equal(await send('first', words), 'sent');
  row.versions[1] = { at: null, zh: words, en: 'Label each tray with the time.' };
  assert.equal(await state(), 'sent');
  assert.equal(await send('second', '每盤都要編號。'), 'failed');
});

async function practiceScreen() {
  let refuse = false;
  const changes: { key: string; press: string; state: string; said: string; words: string }[] = [];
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
  const { usePracticeBook: createBook } = (await compiled('practice-book.ts', {
    react: { useRef: (current: unknown) => ({ current }) },
    '@tanstack/react-query': {
      useQuery: () => ({ data: { rows: readRows, changes } }),
      useQueryClient: () => ({ setQueryData: () => {} }),
    },
    '@getpaseo/plugin/client': {
      useRpc:
        () =>
        ({ request }: { request: PracticeRequest }) => {
          actions.push(request);
          if (request.action === 'cancel') changes.length = 0;
          return { refused: false };
        },
    },
    './answering.tsx': {
      leftBy: () => 4,
      timed: async (call: () => unknown) => call(),
      usePresses: () => ({
        goingOf: () => undefined,
        press: (_key: string, _act: unknown, way: { send: (id: string) => void; back: (saved: boolean) => void }) =>
          refuse ? way.back(false) : way.send('press'),
      }),
    },
  })) as typeof import('../client/work/practice-book.ts');
  const book = createBook('host', 'ws', true);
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
  const detail = () => {
    const element = page.PracticeView({ id: 'P1' });
    return element?.type(element.props).props;
  };
  return {
    page,
    detail,
    book,
    actions,
    row,
    changes,
    leave,
    refuse: () => {
      refuse = true;
    },
  };
}

test('discarding a reopened rewrite clears the taken-back words', async () => {
  const { page, row, changes, detail } = await practiceScreen();
  const words = '標明順序。';
  changes.push({ key: row.id, press: 'press', state: 'held', said: 'rewrite', words });
  const count = detail().children[1].props.children;
  page.PracticeCount(count.props)!.props.back.press();
  await tick();
  assert.equal(detail().above.props.box.value, words);
  detail().foot.act.props.cancel();
  detail().foot.act.props.onPress();
  assert.equal(detail().above.props.box.value, row.versions[0].zh);
});

test('rewrite recovers words taken back on a row or refused by the host', async t => {
  for (const mode of ['cancel', 'refused'])
    await t.test(mode, async () => {
      const { page, row, changes, detail, refuse } = await practiceScreen();
      const words = '每條都標示。';
      if (mode === 'refused') refuse();
      detail().foot.act.props.onPress();
      detail().above.props.box.onChange(words);
      detail().above.props.send();
      if (mode === 'cancel') {
        changes.push({ key: row.id, press: 'press', state: 'held', said: 'rewrite', words });
        page.PracticeCount({ row })!.props.back.press();
        await tick();
      }
      detail().foot.act.props.onPress();
      assert.equal(detail().above.props.box.value, words);
    });
});

test('leaving the list marks its displayed new IDs and an edit keeps the revision the person began with', async () => {
  const { detail, actions, row, book, leave } = await practiceScreen();
  assert.deepEqual(actions, [{ action: 'open' }]);
  assert.deepEqual(
    book.active.map(r => r.id),
    ['P1', 'P3'],
  );
  detail().foot.act.props.onPress();
  assert.equal(detail().above.props.box.value, row.versions[0].zh);
  detail().above.props.box.onChange('每盤都要標時間。');
  row.rev = 2;
  detail().above.props.send();
  assert.deepEqual(actions.at(-1), { ...one, action: 'rewrite', press: 'press', words: '每盤都要標時間。' });
  leave();
  assert.deepEqual(actions.at(-1), { action: 'seen', ids: ['P1'] });
});

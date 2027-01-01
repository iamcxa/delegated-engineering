import { onlineManager, QueryClient, QueryObserver, type QueryObserverOptions } from '@tanstack/react-query';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import { sayIn } from '../client/work/words.ts';
import { loneOf, purposeOf, stepOf, workOf } from './work-harness.ts';
import * as practice from '../shared/practices.ts';
import { compiled } from './compiled.ts';
import { DeTool } from '../server/de.ts';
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
  t.mock.method(DeTool.prototype, 'tool', async () => ({ de }));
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
  assert.equal(await readFile(join(dir, 'lines.md'), 'utf8'), `${agentText(rows[0])}\n`);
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

test('a saved rewrite with trailing newlines survives translation failure and retry while a stale change fails', async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const words = '每盤都標時間。\n保留空格。 ';
  let submitted: string | undefined;
  const version = { at: null, en: 'Label trays.', zh: null };
  const row = {
    ...one,
    source: null,
    seen: true,
    active: true,
    removedAt: null,
    versions: [version] as practice.Practice['versions'],
  };
  const book = new Practices(async (args, input) => {
    if (args[0] === 'list') return { exit: 0, stdout: JSON.stringify([row]) };
    if (row.rev === 1) {
      submitted = input;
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
  assert.equal(await send('first', `${words}\r\n\n`), 'sent');
  assert.equal(submitted, words);
  row.versions[1] = { at: null, zh: words, en: 'Label each tray with the time.' };
  assert.equal(await state(), 'sent');
  assert.equal(await send('second', '每盤都要編號。'), 'failed');
});

async function practiceScreen(chinese = true, observe?: (options: QueryObserverOptions) => unknown) {
  let refuse = false;
  const changes: { key: string; press: string; state: string; said: string; words: string }[] = [];
  const row: practice.Practice = {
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
    react: { useRef: (current: unknown) => ({ current }), useReducer: () => [0, () => {}] },
    '@tanstack/react-query': {
      useQuery: observe ?? (() => ({ data: { rows: readRows, changes } })),
      useQueryClient: () => ({ setQueryData: () => {} }),
    },
    '@getpaseo/plugin/client': {
      useRpc:
        () =>
        ({ request }: { request: PracticeRequest }) => {
          actions.push(request);
          if (request.action === 'read') return { rows: readRows, changes };
          if (request.action === 'cancel') changes.length = 0;
          return { refused: false };
        },
    },
    './answering.tsx': {
      lookAgain: () => false,
      leftBy: () => 4,
      timed: async (call: () => unknown) => call(),
      usePresses: () => ({
        lostOf: () => false,
        goingOf: () => undefined,
        press: (_key: string, _act: unknown, way: { send: (id: string) => void; back: (saved: boolean) => void }) =>
          refuse ? way.back(false) : way.send('press'),
      }),
    },
  })) as typeof import('../client/work/practice-book.ts');
  const current = () => createBook('host', 'ws', true);
  const book = current();

  let draft: unknown;
  const screen = { practices: book, say: sayIn(chinese), work: workOf() };
  const page = (await compiled('practices.tsx', {
    'react/jsx-runtime': jsx,
    react: {
      useRef: (current: unknown) => ({ current }),
      useEffect: (enter: () => void) => enter(),
      useState: () => [
        draft,
        (next: unknown) => {
          draft = next;
        },
      ],
    },
    './parts.tsx': { useScreen: () => screen },
    './model.ts': model,
    './answering.tsx': { useAnswering: () => ({}) },
    './away.tsx': { useRemoval: () => ({}) },
    './frame.tsx': { besideOf: () => undefined },
    '../../shared/practices.ts': practice,
  })) as typeof import('../client/work/practices.tsx');
  const list = page.PracticesPage({ book });
  const detail = () => {
    const element = page.PracticeView({ id: 'P1' });
    return element?.type(element.props).props;
  };
  const state = () => {
    const current = detail().children[1].props.children;
    return current.type(current.props).props.children;
  };
  return {
    page,
    screen,
    list,
    current,
    state,
    detail,
    book,
    actions,
    row,
    changes,
    refuse: () => {
      refuse = true;
    },
  };
}

test('opening Practices offline reads the local rows and leaves the loading state', async t => {
  const online = onlineManager.isOnline();
  const client = new QueryClient();
  let observer: QueryObserver | undefined;
  t.after(() => {
    observer?.destroy();
    client.clear();
    onlineManager.setOnline(online);
  });
  onlineManager.setOnline(false);
  const { list, actions, current, page, screen } = await practiceScreen(false, options => {
    if (!observer) {
      observer = new QueryObserver(client, options);
      observer.subscribe(() => {});
    }
    return observer.getCurrentResult();
  });
  assert.ok(JSON.stringify(list).includes(screen.say('practiceLoading')));
  await tick();
  const book = current();
  assert.deepEqual(
    actions.filter(request => request.action === 'read'),
    [read],
  );
  assert.deepEqual(
    book.active.map(row => row.id),
    ['P1', 'P3'],
  );
  const shown = JSON.stringify(page.PracticesPage({ book }));
  assert.ok(shown.includes(screen.say('practiceIntro')));
  assert.ok(!shown.includes(screen.say('practiceLoading')));
});

test('translation retry uses the project command once while a request is in flight', async () => {
  const calls: string[][] = [];
  const book = new Practices(async args => {
    if (args[0] !== 'list') calls.push(args);
    await tick();
    return { exit: 0, stdout: '[]' };
  });
  const retry = { action: 'translate', id: one.id } as const;
  await Promise.all([book.handle(retry), book.handle(retry)]);
  assert.deepEqual(calls, [['translate', one.id]]);
  await book.handle(retry);
  assert.equal(calls.length, 2);
});

for (const chinese of [true, false]) {
  test(`failed English shows the old wording warning and one retry in ${chinese ? 'Chinese' : 'English'}`, async () => {
    const { row, page, state, actions } = await practiceScreen(chinese);
    row.versions.push({ at: null, zh: '標示時間。', en: null, translation: 'failed' });
    const warning = chinese ? '英文還沒改好，代理讀到的還是舊的' : 'Agents still read the previous English';
    const retry = () =>
      state().find((child: React.ReactElement<{ testID: string }>) => child?.props?.testID === 'practice-retry')?.props;
    const shown = () => JSON.stringify(page.PracticeRow({ row }).props);
    assert.ok(shown().includes(warning));
    assert.ok(JSON.stringify(state()).includes(warning));
    assert.ok(!JSON.stringify(state()).includes('de practice'));
    const button = retry();
    assert.equal(button.short, chinese ? '再試一次' : 'Try again');
    button.onPress();
    button.onPress();
    assert.equal(retry().off, true);
    assert.deepEqual(
      actions.filter(a => a.action === 'translate'),
      [{ action: 'translate', id: one.id }],
    );
    await tick();
    assert.ok(!retry().off);
    row.versions[1].translation = 'pending';
    assert.ok(shown().includes(warning));
    assert.ok(retry(), 'An interrupted translation remains retryable after the request ends');
    row.versions[1] = { ...row.versions[1], en: 'Note the time.', translation: undefined };
    assert.ok(!shown().includes(warning));
    assert.equal(retry(), undefined);
  });
}

for (const chinese of [true, false]) {
  test(`closing work names its board step without quoting anyone in ${chinese ? 'Chinese' : 'English'}`, async () => {
    const { screen, row, list, detail, page } = await practiceScreen(chinese);
    const slug = 'kitchen-count';
    const card = `dev/${slug}`;
    const name = chinese ? '盤點烤盤' : 'Count the trays';
    const fallback = chinese ? '來自一件做完的工作' : 'From a completed task';
    const intro = chinese ? '從你說過的話和做完的工作自動整理' : 'what you said and completed work';
    const from = () => page.PracticeRow({ row }).props.bits[0];
    const headings = () => {
      const versions = detail().children[2];
      return JSON.stringify(versions.type(versions.props).props.children);
    };
    assert.ok(headings().includes(screen.say('practiceSaid')));
    row.source = { kind: 'close', slug };
    assert.equal(from(), fallback);
    assert.ok(!headings().includes(screen.say('practiceSaid')));
    assert.ok(headings().includes(screen.say('practiceEnglish')));
    screen.work.boards.tickets = [loneOf('T13', 'done', { card, name, title: slug })];
    assert.ok(from().includes('T13') && from().includes(name) && !from().includes(slug));
    screen.work.boards.tickets = [loneOf('T13', 'done', { card, title: `docs/dev/${slug}/index.md` })];
    assert.equal(from(), fallback);
    screen.work.boards.tickets = [];
    screen.work.boards.purposes = [purposeOf('bread', [stepOf('done', { id: 'T14', card, title: name })])];
    assert.ok(from().includes('T14') && from().includes(name));
    screen.work.boards.purposes = [
      purposeOf('bread', [stepOf('done', { id: 'T15', title: name })], { pieces: [card] }),
    ];
    assert.ok(from().includes('T15') && from().includes(name));
    screen.work.boards.purposes[0].steps[0].card = 'dev/other';
    assert.equal(from(), fallback);
    assert.ok(JSON.stringify(list.props.children[1]).includes(intro));
  });
}

test('the removed list interleaves all kinds by time, unknown practice dates last', async () => {
  const { screen, book, row } = await practiceScreen();
  const removed = [
    { ...row, id: 'P2', removedAt: null },
    { ...row, id: 'P4', removedAt: '2026-01-01T10:05:00.100000+00:00' },
    { ...row, id: 'P3', removedAt: '2026-01-01T10:02:00.000000+00:00' },
  ];
  const away = ['piece', 'question', 'talk'].map((kind, i) => ({
    kind,
    key: kind,
    at: `2026-01-01T18:0${4 - i}:00.050+08:00`,
  }));
  const mod = (await compiled('away.tsx', {
    'react/jsx-runtime': jsx,
    './parts.tsx': { useScreen: () => ({ ...screen, practices: { ...book, removed } }) },
    './taking.tsx': { useTaking: () => ({ away, back: [] }) },
    '../../shared/away.ts': { nameOfThing: ({ key }: { key: string }) => key },
  })) as typeof import('../client/work/away.tsx');
  const items = mod
    .AwayView()
    .props.children.flat()
    .filter((child: React.ReactElement) => child?.key);
  assert.deepEqual(
    items.map((child: React.ReactElement) => child.key),
    ['P4', 'piece', 'question', 'talk', 'P3', 'P2'],
  );
});

for (const chinese of [true, false]) {
  test(`restart advice follows a rewrite or restore only in ${chinese ? 'Chinese' : 'English'}`, async () => {
    const { row, state } = await practiceScreen(chinese);
    const advice = chinese
      ? '已經在工作的代理要等下次開始才會讀到變更'
      : 'Running agents keep the old wording until they restart';
    const includesAdvice = () => JSON.stringify(state()).includes(advice);
    assert.equal(includesAdvice(), false);
    row.rev = 3;
    assert.equal(includesAdvice(), true);
    row.active = false;
    assert.equal(includesAdvice(), false);
    row.active = true;
    row.versions.push({ at: null, zh: '標示烤盤。', en: 'Label trays.' });
    assert.equal(includesAdvice(), true);
  });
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

test('opening one practice marks only that practice and edits keep the original revision', async () => {
  const { detail, actions, row, book } = await practiceScreen();
  assert.deepEqual(actions, [{ action: 'open' }]);
  assert.deepEqual(
    book.active.map(r => r.id),
    ['P1', 'P3'],
  );
  book.fresh.push({ ...row, id: 'P4' });
  detail().foot.act.props.onPress();
  assert.deepEqual(actions.at(-1), { action: 'seen', ids: ['P1'] });
  row.seen = true;
  assert.equal(detail().above.props.box.value, row.versions[0].zh);
  detail().above.props.box.onChange('每盤都要標時間。');
  row.rev = 2;
  detail().above.props.send();
  assert.deepEqual(actions.at(-1), { ...one, action: 'rewrite', press: 'press', words: '每盤都要標時間。' });
  assert.equal(actions.filter(a => a.action === 'seen').length, 1);
});

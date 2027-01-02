import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { environmentManager, QueryClient, QueryObserver, type QueryObserverOptions } from '@tanstack/react-query';
import * as jsx from 'react/jsx-runtime';
import type { Box } from '../client/work/answering.tsx';
import * as answers from '../shared/answer.ts';
import { compiled, paneHooks } from './compiled.ts';
import { question, workOf } from './work-harness.ts';

const turn = () => new Promise(resolve => setImmediate(resolve));
const q = question();
const box = answers.boxOf(q);
const keys = {
  answer: box,
  pick: answers.optionOf(box),
  follow: 'garden',
  work: JSON.stringify(['garden', 'spring', 'pots', null]),
};
type Target = keyof typeof keys;
type Editor = {
  boxOf: (key: string | typeof q) => Box;
  unsavedOf: (key: string | typeof q) => boolean;
  unsaved: (key: string) => boolean;
  pick: (row: typeof q, value: string) => void;
  pickOf: (row: typeof q) => string;
};
type Provider = (props: object) => { props: { value: Editor } };

type Save = 'lost' | 'failed' | 'slow';
function drafts(t: TestContext, kind: Target, saves: Save[] = [], loaded = true) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
  const server = environmentManager.isServer();
  environmentManager.setIsServer(() => false);
  const client = new QueryClient();
  let observer: QueryObserver | undefined;
  t.after(() => {
    observer?.destroy();
    client.clear();
    environmentManager.setIsServer(() => server);
  });
  const key = keys[kind];
  const target = kind === 'answer' ? q : key;
  let saved = kind === 'pick' ? 'A' : 'old';
  const record = () => ({ given: [], rows: [], drafts: { [key]: saved }, now: Date.now() });
  const first = record();
  let resume!: () => void;
  const pending = new Promise<void>(resolve => {
    resume = resolve;
  });
  const release = () => {
    resume();
    return turn();
  };
  let reads = 0;
  const writes: string[] = [];
  const rpc = async ({ text }: { text?: string }) => {
    if (text === undefined && ++reads === 1) {
      await pending;
      return first;
    }
    if (text !== undefined) {
      writes.push(text);
      const result = saves.shift();
      if (result === 'slow' || result === 'failed') await turn();
      if (result === 'failed') throw new Error('offline');
      saved = text;
      if (result === 'lost') throw new Error('lost reply');
    }
    return record();
  };
  const observe = (options: QueryObserverOptions) => {
    if (options.enabled === false) return {};
    if (!observer) {
      if (loaded) client.setQueryData(options.queryKey, first);
      observer = new QueryObserver(client, options);
      observer.subscribe(() => {});
    }
    return observer.getCurrentResult();
  };
  function pane() {
    const { react, begin } = paneHooks();
    let cleanup: (() => void) | undefined;
    const effect = (start: () => (() => void) | undefined) => {
      cleanup ??= start();
    };
    const modules = {
      react: { ...react, useEffect: effect, useCallback: (fn: unknown) => fn },
      'react/jsx-runtime': jsx,
      '@tanstack/react-query': { useQuery: observe, useQueryClient: () => client },
      '@getpaseo/plugin/client': { useRpc: () => rpc },
      './parts.tsx': { useScreen: () => ({ work: workOf() }), useAway: () => {} },
      '../../shared/answer.ts': answers,
    };
    const answering = compiled('answering.tsx', modules);
    const { AnsweringProvider } = answering as { AnsweringProvider: Provider };
    const common = { ...modules, './answering.tsx': answering };
    const { useWorkRounds: rounds } = compiled('work-rounds.ts', common) as { useWorkRounds: () => Editor };
    const { useThreads: threads, FollowingProvider } = compiled('following.tsx', {
      ...common,
      './work-rounds.ts': { useWorkRounds: () => ({}) },
    }) as { useThreads: () => unknown; FollowingProvider: Provider };
    const render = () => {
      begin();
      if (kind === 'follow') return FollowingProvider({ threads: threads() }).props.value;
      if (kind === 'work') return rounds();
      return AnsweringProvider({}).props.value;
    };
    const field = () => render().boxOf(target);
    return {
      field,
      unmount: () => cleanup?.(),
      failed: () => (kind === 'work' ? render().unsaved(key) : render().unsavedOf(target)),
      value: () => (kind === 'pick' ? render().pickOf(q) : field().value),
      write: (text: string) => {
        if (kind === 'pick') {
          render().pick(q, text);
          t.mock.timers.tick(400);
        } else {
          const draft = field();
          draft.onOpen?.();
          draft.onChange?.(text);
          draft.onLeave?.();
        }
        return turn();
      },
    };
  }
  const read = async (text: string) => {
    saved = text;
    await observer?.refetch();
  };
  return { pane, release, reads: () => reads, writes, read, saved: () => saved };
}

for (const kind of ['answer', 'pick', 'follow', 'work'] as const) {
  test(`a late read cannot replace a saved ${kind} draft and polling continues`, async t => {
    const host = drafts(t, kind);
    const page = host.pane();
    const newer = kind === 'pick' ? 'B' : 'Clay pots';
    page.value();
    assert.equal(host.reads(), 1);
    await page.write(newer);
    assert.deepEqual(host.writes, [newer]);
    assert.equal(page.value(), newer);
    await host.release();
    assert.equal(page.value(), newer, 'after the earlier read returns');
    t.mock.timers.tick(kind === 'follow' || kind === 'work' ? 20000 : 5000);
    await turn();
    assert.equal(host.reads(), 2);
    assert.equal(page.value(), newer);
  });

  const [first, next, last] = kind === 'pick' ? ['B', 'C', 'D'] : ['Old pot', 'New pot', 'Tall pot'];
  for (const [order, writes] of [
    ['AB', [first, next]],
    ['AB retry', [first, next, next]],
    ['ABA retry', [first, next, last, last]],
    ['AB unmount', [first, next, next, next]],
  ] as const) {
    test(`only the latest ${kind} edit retries across providers: ${order}`, async t => {
      const host = drafts(t, kind, Array(writes.length - 1).fill('failed'));
      const a = host.pane();
      const b = host.pane();
      a.value();
      await host.release();
      await a.write(first);
      await b.write(next);
      if (order === 'ABA retry') await a.write(last);
      if (order === 'AB unmount') b.unmount();
      await turn();
      t.mock.timers.tick(5000);
      await turn();
      const peer = order === 'AB unmount' ? host.pane() : b;
      assert.deepEqual(host.writes, writes);
      assert.equal(host.saved(), writes.at(-1));
      assert.equal(a.value(), host.saved());
      assert.equal(peer.value(), host.saved());
    });
  }
}

for (const kind of ['answer', 'follow'] as const) {
  test(`a failed ${kind} save before the first read retries after it arrives`, async t => {
    const host = drafts(t, kind, ['failed'], false);
    const page = host.pane();
    await page.write('New pot');
    assert.ok(page.failed());
    await host.release();
    t.mock.timers.tick(5000);
    await turn();
    assert.deepEqual(host.writes, ['New pot', 'New pot']);
    assert.equal(page.value(), 'New pot');
    assert.equal(host.saved(), 'New pot');
    assert.ok(!page.failed());
  });
}

function retryCase(kind: Target, first: Save, read: string, closed: boolean) {
  const saves: Save[] = closed ? [first, 'failed', 'failed'] : [first, 'failed'];
  test(`${kind} retry after ${first} save, read ${read}, box ${closed ? 'closed' : 'open'}`, async t => {
    const host = drafts(t, kind, saves);
    const page = host.pane();
    const box = page.field();
    await host.release();
    box.onOpen?.();
    box.onChange?.('one');
    t.mock.timers.tick(400);
    if (first !== 'slow') await turn();
    box.onChange?.('one two');
    t.mock.timers.tick(400);
    await turn();
    assert.ok(page.failed());
    if (closed) box.onLeave?.();
    await turn();
    await host.read(read);
    const attempts = host.writes.length;
    t.mock.timers.tick(5000);
    await turn();
    assert.deepEqual(host.writes.slice(attempts), ['one two']);
    assert.equal(host.saved(), 'one two');
    assert.equal(page.value(), 'one two');
    assert.ok(!page.failed());
    if (!closed) box.onLeave?.();
    page.field().onOpen?.();
    assert.equal(page.value(), host.saved());
  });
}

for (const kind of ['answer', 'follow', 'work'] as const) {
  for (const first of ['lost', 'failed', 'slow'] as const) {
    for (const read of ['old', 'one', 'other']) {
      for (const closed of [false, true]) retryCase(kind, first, read, closed);
    }
  }
}

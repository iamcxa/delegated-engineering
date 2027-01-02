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
  pick: (row: typeof q, value: string) => void;
  pickOf: (row: typeof q) => string;
};
type Provider = (props: object) => { props: { value: Editor } };

function drafts(t: TestContext, kind: Target, failFirst = false) {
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
  let saved = kind === 'pick' ? 'A' : 'old';
  const record = () => ({ given: [], rows: [], drafts: { [key]: saved }, now: Date.now() });
  const first = record();
  let release!: () => void;
  const pending = new Promise<void>(resolve => {
    release = resolve;
  });
  let reads = 0;
  const writes: string[] = [];
  const rpc = async ({ text }: { text?: string }) => {
    if (text === undefined) {
      if (++reads === 1) {
        await pending;
        return first;
      }
    } else {
      writes.push(text);
      if (failFirst && writes.length === 1) throw new Error('offline');
      saved = text;
    }
    return record();
  };
  const observe = (options: QueryObserverOptions) => {
    if (options.enabled === false) return {};
    if (!observer) {
      client.setQueryData(options.queryKey, first);
      observer = new QueryObserver(client, options);
      observer.subscribe(() => {});
    }
    return observer.getCurrentResult();
  };
  function pane() {
    const { react, begin } = paneHooks();
    const modules = {
      react: { ...react, useCallback: (fn: unknown) => fn },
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
    const field = () => render().boxOf(kind === 'answer' ? q : key);
    return {
      value: () => (kind === 'pick' ? render().pickOf(q) : field().value),
      write: (text: string) => {
        if (kind === 'pick') {
          render().pick(q, text);
          t.mock.timers.tick(400);
          return;
        }
        const draft = field();
        draft.onOpen?.();
        draft.onChange?.(text);
        draft.onLeave?.();
      },
    };
  }
  return { pane, release, reads: () => reads, writes };
}

for (const kind of ['answer', 'pick', 'follow', 'work'] as const) {
  test(`a late read cannot replace a saved ${kind} draft and polling continues`, async t => {
    const host = drafts(t, kind);
    const page = host.pane();
    const newer = kind === 'pick' ? 'B' : 'Clay pots';
    page.value();
    assert.equal(host.reads(), 1);
    page.write(newer);
    await turn();
    assert.deepEqual(host.writes, [newer]);
    assert.equal(page.value(), newer);
    host.release();
    await turn();
    assert.equal(page.value(), newer, 'after the earlier read returns');
    t.mock.timers.tick(kind === 'follow' || kind === 'work' ? 20000 : 5000);
    await turn();
    assert.equal(host.reads(), 2);
    assert.equal(page.value(), newer);
  });
}

test('a failed box does not retry over the same draft saved by another provider', async t => {
  const host = drafts(t, 'answer', true);
  const first = host.pane();
  first.value();
  host.release();
  await turn();
  first.write('Old pot');
  await turn();
  const other = host.pane();
  const newer = 'New pot';
  other.write(newer);
  await turn();
  t.mock.timers.tick(5000);
  await turn();
  assert.deepEqual(host.writes, ['Old pot', newer]);
  assert.equal(first.value(), newer);
  assert.equal(other.value(), newer);
});

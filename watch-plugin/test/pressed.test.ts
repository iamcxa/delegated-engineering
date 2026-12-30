import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import * as reaches from '../client/work/reach.ts';
import * as jsx from 'react/jsx-runtime';
import * as answers from '../shared/answer.ts';
import * as followUps from '../shared/follow-up.ts';
import { compiled } from './compiled.ts';
import { at, question, workOf } from './work-harness.ts';

const turn = () => new Promise(resolve => setImmediate(resolve));
const said = 'As dark as you can';
const row = question();
const box = answers.boxOf(row);
type Given = { given: object[]; drafts: Record<string, string> };
type Rows = { rows: object[]; drafts: Record<string, string> };
type Shown = { unheard?: true; said: string } | undefined;
type Pane = Record<string, (...given: unknown[]) => unknown>;

// Each of the two places he sends from: its provider, its calls, and what the host says it has.
const places = {
  answer: {
    ...{ file: 'answering.tsx', provider: 'AnsweringProvider', send: answers.giveAnswer, look: answers.lookForAnswer },
    none: { given: [], drafts: {} } as Given,
    kept: (id: string): Given => ({
      given: [{ key: row.key, asked: row.asked, said, at: id, state: 'held', due: 0 }],
      drafts: {},
    }),
    press: (pane: Pane) => pane.give(row, { choice: null, words: said }),
    pressed: (pane: Pane) => pane.pressedOf(row) as Shown,
    seen: (pane: Pane) => ({ lost: pane.lostOf(row), box: pane.draftOf(row) }),
  },
  'follow-up': {
    ...{ file: 'following.tsx', provider: 'FollowingProvider', send: followUps.followAsk, look: followUps.followLook },
    none: { rows: [], drafts: {} } as Rows,
    kept: (id: string): Rows => ({
      rows: [{ id, key: box, said, sent: at(1), state: 'held', answer: null }],
      drafts: {},
    }),
    press: (pane: Pane) => pane.ask({ kind: 'question', key: box }, said),
    pressed: (pane: Pane) => pane.askingOf(box) as Shown,
    seen: (pane: Pane) => ({ lost: pane.lostOf(box), box: pane.draftOf(box) }),
  },
};

// The real provider in one pane, with its state held here instead of by React. `look`: what each look at the host gives.
async function paneAt(t: TestContext, place: (typeof places)[keyof typeof places], look: (() => object)[]) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const held: unknown[] = [];
  let next = 0;
  const slotFor = (first: unknown) => {
    const slot = next++;
    if (!(slot in held)) held[slot] = first;
    return slot;
  };
  const react = {
    ...{ createContext: () => ({ Provider: 'Provider' }), useEffect: () => {} },
    useRef: (current: unknown) => held[slotFor({ current })],
    useState: (first: unknown) => {
      const slot = slotFor(first);
      return [
        held[slot],
        (change: unknown) => (held[slot] = typeof change === 'function' ? change(held[slot]) : change),
      ];
    },
  };
  const host = { data: place.none as object };
  const presses: string[] = [];
  const modules = {
    ...{ react, 'react/jsx-runtime': jsx, './reach.ts': reaches },
    './parts.tsx': { useAway: () => {}, useScreen: () => ({ work: workOf({}) }) },
    './work-rounds.ts': { useWorkRounds: () => ({ rows: [] }) },
    ...{ '../../shared/answer.ts': answers, '../../shared/follow-up.ts': followUps },
    '@tanstack/react-query': {
      useQueryClient: () => ({
        setQueryData: (_: unknown, data: object | ((old: object) => object)) =>
          (host.data = typeof data === 'function' ? data(host.data) : data),
        invalidateQueries: async () => {},
      }),
      useQuery: () => ({ data: host.data }),
    },
    '@getpaseo/plugin/client': {
      useRpc: (rpc: unknown) => async (input: { press: string }) => {
        if (rpc === place.send) presses.push(input.press);
        if (rpc === place.send) throw new Error('the line broke');
        if (rpc !== place.look) return host.data;
        presses.push(input.press);
        const said = look.shift();
        if (!said) throw new Error('no line');
        return said();
      },
    },
  };
  const own = await compiled('answering.tsx', modules);
  const views =
    place.file === 'answering.tsx' ? own : await compiled(place.file, { ...modules, './answering.tsx': own });
  const pane = () => {
    next = 0;
    const { [place.provider]: provider } = views as Record<string, (props: object) => { props: { value: Pane } }>;
    return provider({ hostId: 'host', workspaceId: 'w' }).props.value;
  };
  return { pane, host, presses };
}

for (const [name, place] of Object.entries(places)) {
  const missing = () => ({ ...place.none, refused: true });
  const here = () => ({ ...place.kept('one'), refused: false });

  test(`${name}: while the host cannot be asked what became of a press, that is said, with his words`, async t => {
    const look: (() => object)[] = [];
    const { pane, host, presses } = await paneAt(t, place, look);
    place.press(pane());
    assert.deepEqual([place.pressed(pane())?.said, place.pressed(pane())?.unheard], [said, undefined]);
    await turn();
    assert.deepEqual([place.pressed(pane())?.said, place.pressed(pane())?.unheard], [said, true]);
    assert.deepEqual(place.seen(pane()), { lost: false, box: '' });
    look.push(missing);
    t.mock.timers.tick(3000);
    await turn();
    assert.equal(place.pressed(pane()), undefined);
    assert.deepEqual(place.seen(pane()), { lost: true, box: said });
    assert.deepEqual([presses.length, new Set(presses).size, !!presses[0]], [3, 1, true]);
    host.data = place.kept('from another pane');
    assert.equal(place.seen(pane()).lost, false);
  });

  test(`${name}: a press that the host has is shown as it stands there, and not as lost`, async t => {
    const { pane, host } = await paneAt(t, place, [here]);
    place.press(pane());
    await turn();
    assert.equal(place.pressed(pane()), undefined);
    const { since: _, ...shown } = host.data as { since?: number };
    assert.deepEqual([place.seen(pane()), shown], [{ lost: false, box: '' }, here()]);
  });
}

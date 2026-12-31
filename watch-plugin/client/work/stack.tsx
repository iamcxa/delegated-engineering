import { createContext, useContext, useState, type RefObject } from 'react';
import { keyOf, type Pop } from './parts.tsx';

// `kept` is what he had chosen inside a pop-up, for when he comes back to it.
export type Entry = { id: number; pop: Pop; kept: Record<string, unknown> };
type Keep = (name: string, value: unknown) => void;
const KeptContext = createContext<{ kept: Record<string, unknown>; keep: Keep }>({ kept: {}, keep: () => {} });
export const KeptProvider = KeptContext.Provider;

// The picture that stands large over this pop-up is kept under this name.
export const large = 'picture';

// What he pressed for it, to lead him back there: one page may have a row and a block for the same step.
export const leftAt = (pop: Pop) => (pop.kind === 'step' && pop.block ? `block ${keyOf(pop)}` : keyOf(pop));

const none: Entry[] = [];
const change = (entries: Entry[], next: (last: Entry) => Entry) =>
  entries.map((entry, index) => (index === entries.length - 1 ? next(entry) : entry));
const deep = 3;
// A page that stands open already is gone back to, never opened twice, whatever way he comes to it.
function backTo(entries: Entry[], pop: Pop): Entry[] | undefined {
  const at = entries.findIndex(entry => keyOf(entry.pop) === keyOf(pop));
  return at < 0 ? undefined : change(entries.slice(0, at + 1), last => ({ ...last, pop }));
}
// One pop-up more; with more than two ways back the oldest falls out.
export function opened(entries: Entry[], pop: Pop, y = 0): Entry[] {
  const back = backTo(entries, pop);
  if (back) return back;
  const left = change(entries, last => ({ ...last, kept: { ...last.kept, row: leftAt(pop), y } }));
  const at = pop.kind === 'work' && pop.atStep;
  const kept = at ? { row: leftAt({ kind: 'step', board: at.board, id: at.id }), finished: at.done } : {};
  return [...left, { id: (entries.at(-1)?.id ?? 0) + 1, pop, kept }].slice(-deep);
}

// Another one in the place of this: the way back stays what it was.
export const turnedTo = (entries: Entry[], pop: Pop): Entry[] =>
  backTo(entries, pop) ??
  change(entries, last => {
    const sameList =
      pop.kind === 'question' && pop.among && last.pop.kind === 'question' && last.pop.among === pop.among;
    return { ...last, pop, kept: sameList && last.kept.limit ? { limit: last.kept.limit } : {} };
  });
// He is done with this one: the next takes its place, and what it stood on stays. Without a next one he is back there;
// the list of what waits stands there only while it has something to show (`left`).
export const wentOn = (entries: Entry[], pop: Pop | null, left = false): Entry[] =>
  pop ? turnedTo(entries, pop) : entries.slice(0, -1).filter(entry => left || entry.pop.kind !== 'asks');

// The pop-ups of one turn; a new turn begins with none. Something that comes to the front beside the pane would lie
// under them, so they step `aside` and wait there until he comes back to them, opens another page or puts them away.
// `scrolled`: how far down the one on top is.
export function useStack(turn: number, scrolled: RefObject<number>) {
  const [held, setHeld] = useState({ turn, stack: none });
  const [aside, setAside] = useState(none);
  const now = (state: typeof held) => (state.turn === turn ? state.stack : none);
  const setStack = (next: (entries: Entry[]) => Entry[]) => setHeld(state => ({ turn, stack: next(now(state)) }));
  return {
    stack: now(held),
    aside,
    open: (pop: Pop | null) => {
      const y = scrolled.current;
      if (pop) setAside(none);
      setStack(entries => (pop ? opened(entries, pop, y) : []));
    },
    // `row`: what he pressed for that.
    stepAside: (row?: string) => {
      const y = scrolled.current;
      const stack = now(held);
      if (stack.length) setAside(change(stack, last => ({ ...last, kept: { ...last.kept, row, y } })));
      setStack(() => none);
    },
    comeBack: () => {
      setStack(() => aside);
      setAside(none);
    },
    putAway: () => setAside(none),
    turnTo: (pop: Pop) => setStack(entries => turnedTo(entries, pop)),
    back: () => setStack(entries => entries.slice(0, -1)),
    goOn: (pop: Pop | null, left: boolean) =>
      setHeld(state =>
        state.turn === turn && state.stack.at(-1)?.pop === held.stack.at(-1)?.pop
          ? { turn, stack: wentOn(state.stack, pop, left) }
          : state,
      ),
    keep: ((name, value) =>
      setStack(entries =>
        change(entries, last => ({ ...last, kept: { ...last.kept, [name]: value } })),
      )) satisfies Keep as Keep,
  };
}

// What he opened from this pop-up: its row comes into sight again when he is back.
export const useLeft = () => useKept<string | null>('row', null)[0];

// State of a pop-up that is still there when he comes back to it.
export function useKept<Value>(name: string, initial: Value): [Value, (value: Value) => void] {
  const { kept, keep } = useContext(KeptContext);
  return [name in kept ? (kept[name] as Value) : initial, value => keep(name, value)];
}

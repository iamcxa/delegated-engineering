import { createContext, useContext, useState } from 'react';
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
// One pop-up more. What he came from is not opened a second time: that is the way back.
export function opened(entries: Entry[], pop: Pop): Entry[] {
  const before = entries.at(-2);
  if (before && keyOf(before.pop) === keyOf(pop)) return entries.slice(0, -1);
  const left = change(entries, last => ({ ...last, kept: { ...last.kept, row: leftAt(pop) } }));
  return [...left, { id: (entries.at(-1)?.id ?? 0) + 1, pop, kept: {} }];
}

// The pop-ups of one turn; a new turn begins with none.
export function useStack(turn: number) {
  const [held, setHeld] = useState({ turn, stack: none });
  const now = (state: typeof held) => (state.turn === turn ? state.stack : none);
  const setStack = (next: (entries: Entry[]) => Entry[]) => setHeld(state => ({ turn, stack: next(now(state)) }));
  return {
    stack: now(held),
    open: (pop: Pop | null) => setStack(entries => (pop ? opened(entries, pop) : [])),
    // Another one in the place of this: the way back stays what it was.
    turnTo: (pop: Pop) => setStack(entries => change(entries, last => ({ ...last, pop, kept: {} }))),
    back: () => setStack(entries => entries.slice(0, -1)),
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

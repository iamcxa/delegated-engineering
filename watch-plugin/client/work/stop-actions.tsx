import { usePaseo } from '@getpaseo/plugin/client';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { holdFor } from '../../shared/answer.ts';
import type { Halt } from './halts.ts';
import { pressAllowed, pressGap, readStop, sendStop, type StopAction, type StopText } from './stop-press.ts';

type Surface = 'waiting' | 'progress';
type Phase = 'ready' | 'holding' | 'checking' | 'changed' | 'gone' | 'sent' | 'failed';
type Entry = {
  text: StopText;
  phase: Phase;
  previous?: StopText;
  whole?: boolean;
  action?: StopAction;
  until?: number;
};
type Card = { entries: Entry[]; unread?: boolean };
type Open = { row: Halt; surface: Surface };

export function stopActions(paseo: ReturnType<typeof usePaseo>, hostId: string) {
  const agent = (id: string) => paseo.agents.ref({ kind: 'agent', hostId, id, key: JSON.stringify([hostId, id]) });
  const cards = new Map<string, Card>();
  const reads = new Map<string, object>();
  const known = new Map<string, string>();
  const timers = new Map<Entry, ReturnType<typeof setTimeout>>();
  const notices = new Map<string, ReturnType<typeof setTimeout>>();
  const listeners = new Set<() => void>();
  let open: Open | undefined;
  let touched = -Infinity;
  let version = 0;
  let generation = 0;
  const tell = () => {
    version++;
    for (const listen of listeners) listen();
  };
  const subscribe = (listen: () => void) => {
    listeners.add(listen);
    return () => {
      listeners.delete(listen);
    };
  };
  const set = (id: string, card: Card) => {
    cards.set(id, card);
    tell();
  };
  const entries = (id: string) => cards.get(id)?.entries ?? [];
  const put = (id: string, old: Entry, entry: Entry) => {
    set(id, { entries: entries(id).map(row => (row === old ? entry : row)) });
  };
  const busy = (entry: Entry) => entry.phase === 'holding' || entry.phase === 'checking';
  const retain = (entry: Entry) => ['checking', 'changed', 'gone', 'failed'].includes(entry.phase);

  function cancel(entry: Entry) {
    clearTimeout(timers.get(entry));
    timers.delete(entry);
  }

  async function read(row: Halt, initial = false) {
    const { id, why } = row;
    const key = why + row.since;
    if (initial && known.get(id) === key) return;
    known.set(id, key);
    const token = {};
    reads.set(id, token);
    const texts = await readStop(agent(id), why);
    if (reads.get(id) !== token) return;
    reads.delete(id);
    const before = entries(id);
    if (!texts) {
      if (before.some(busy)) notice(id);
      for (const entry of before) cancel(entry);
      set(id, { entries: [], unread: true });
      return;
    }
    const next = texts.map(text => {
      const previous = before.find(entry => entry.text.id === text.id);
      if (!previous) return { text, phase: 'ready' as const };
      if (previous.text.mark === text.mark || previous.phase === 'checking') return previous;
      cancel(previous);
      return { text, phase: 'changed' as const, previous: previous.text };
    });
    const missing = before.filter(entry => !texts.some(text => text.id === entry.text.id));
    const keep = missing.flatMap(entry => {
      if (retain(entry)) return [entry];
      if (entry.phase === 'holding') notice(id);
      const gone = entry.phase === 'holding' || (open?.row.id === id && entry.phase === 'ready');
      cancel(entry);
      return gone ? [{ ...entry, phase: 'gone' as const }] : [];
    });
    set(id, { entries: [...next, ...keep] });
  }

  function toggle(row: Halt, surface: Surface) {
    touched = Date.now();
    if (open?.row.id === row.id && open.surface === surface) {
      const es = entries(row.id);
      if (es.some(entry => entry.phase === 'gone'))
        set(row.id, { entries: es.filter(entry => entry.phase !== 'gone') });
      open = undefined;
    } else {
      open = { row, surface };
      void read(row);
    }
    tell();
  }

  function notice(id: string) {
    clearTimeout(notices.get(id));
    notices.set(
      id,
      setTimeout(() => {
        notices.delete(id);
        tell();
      }, 3500),
    );
  }

  async function finish(id: string, held: Entry, stamp: number) {
    timers.delete(held);
    if (stamp !== generation || !entries(id).includes(held) || !held.action) return;
    const checking: Entry = { ...held, phase: 'checking' };
    put(id, held, checking);
    const active = () => generation === stamp && entries(id).includes(checking);
    const result = await sendStop(agent(id), held.text, held.action, active);
    if (!active() || result.state === 'canceled') return;
    if (result.state === 'unread') {
      notice(id);
      return set(id, { entries: [], unread: true });
    }
    if (result.state === 'changed')
      return put(id, checking, { text: result.text, previous: held.text, phase: 'changed' });
    if (result.state === 'gone') notice(id);
    put(id, checking, { ...checking, phase: result.state });
  }

  function start(id: string, entry: Entry, action: StopAction) {
    const now = Date.now();
    if (!entries(id).includes(entry) || (entry.phase !== 'ready' && entry.phase !== 'failed')) return;
    if (!pressAllowed(entry.text, action, !!entry.whole, now, touched)) return;
    touched = now;
    const stamp = generation;
    const held: Entry = { ...entry, action, phase: 'holding', until: now + holdFor };
    put(id, entry, held);
    timers.set(
      held,
      setTimeout(() => void finish(id, held, stamp), holdFor),
    );
  }

  function undo(id: string, held: Entry) {
    if (!held.until || Date.now() >= held.until || Date.now() - touched < pressGap || !timers.has(held)) return;
    touched = Date.now();
    cancel(held);
    put(id, held, { text: held.text, whole: held.whole, phase: 'ready' });
  }

  return {
    subscribe,
    version: () => version,
    close() {
      generation++;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      for (const timer of notices.values()) clearTimeout(timer);
      notices.clear();
      cards.clear();
      reads.clear();
      known.clear();
      open = undefined;
    },
    holds: (id: string) => open?.row.id === id || entries(id).some(busy) || notices.has(id),
    hidesWent: (id: string) => entries(id).some(busy) || notices.has(id),
    reads: (id: string) => known.has(id),
    card: (id: string) => cards.get(id),
    open: () => open,
    keeping: () => !!open || [...cards.values()].some(card => card.entries.some(busy)),
    toggle,
    read,
    start,
    undo,
    whole(id: string, entry: Entry) {
      touched = Date.now();
      put(id, entry, { ...entry, whole: true });
    },
    reconsider(id: string, entry: Entry) {
      touched = Date.now();
      put(id, entry, { text: entry.text, whole: entry.whole, phase: 'ready' });
    },
    forget(id: string) {
      cards.delete(id);
      reads.delete(id);
      known.delete(id);
      if (open?.row.id === id) open = undefined;
      tell();
    },
  };
}

type Actions = ReturnType<typeof stopActions>;
const sameStop = (a: Halt, b: Halt) =>
  a.since === b.since && a.why === b.why && a.detail === b.detail && a.command === b.command;
const Context = createContext<Actions | null>(null);
const noSubscribe = () => () => {};
const zero = () => 0;

export function StopActions({ hostId, stopped, children }: { hostId: string; stopped: Halt[]; children: ReactNode }) {
  const paseo = usePaseo();
  const actions = useMemo(() => stopActions(paseo, hostId), [paseo, hostId]);
  useLayoutEffect(() => () => actions.close(), [actions]);
  const previous = useMemo(() => new Map<string, Halt>(), []);
  useEffect(() => {
    const current = new Map(stopped.map(row => [row.id, row]));
    for (const [id, before] of previous) {
      const now = current.get(id);
      if (!actions.reads(id) || (now && sameStop(now, before))) continue;
      if (now || actions.holds(id)) void actions.read(now ?? before);
      else actions.forget(id);
    }
    previous.clear();
    for (const [id, row] of current) previous.set(id, row);
  }, [actions, previous, stopped]);
  return <Context.Provider value={actions}>{children}</Context.Provider>;
}

export function useStopActions() {
  const actions = useContext(Context);
  useSyncExternalStore(actions?.subscribe ?? noSubscribe, actions?.version ?? zero);
  return actions;
}

export function useStopCard({ id, why, since, workspaceId, name }: Halt) {
  const actions = useStopActions();
  useEffect(() => {
    void actions?.read({ id, why, since, workspaceId, name }, true);
  }, [actions, id, why, since, workspaceId, name]);
  return actions;
}

export type { Entry, Surface };

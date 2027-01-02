import type { useResting } from './resting.ts';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import {
  boxOf as nameOf,
  checkQueue,
  idIn,
  draftAnswer,
  giveAnswer,
  guessFor,
  lookAtWork,
  lookForAnswer,
  optionOf,
  readAnswers,
  settling,
  takeAnswerBack,
  type Given,
  type Kept,
  type QueuedPress,
} from '../../shared/answer.ts';
import type { Question, Step } from '../../shared/work.ts';
import type { FollowUp } from '../../shared/follow-up.ts';
import type { Round } from '../../shared/work-talks.ts';
import { whoOf } from './model.ts';
import { watch } from './stopped.ts';
import { awaitingReply, isBack, reachIn, takenUp, lateReply } from './reach.ts';
import { useAway, useScreen } from './parts.tsx';

// An option, his own words, or both.
type Own = { ask?: boolean; change?: string; choice: string | null; words: string };
const kindOf = (question: Question, ask?: boolean): Given['kind'] =>
  question.by ? (ask ? 'ask' : 'answer') : undefined;
type Asked = Pick<Question, 'key' | 'asked'>;
type Answering = {
  resting: ReturnType<typeof useResting>;
  historyOf: (question: Asked) => Given[];
  of: (question: Question) => Given | undefined;
  paused: (row: Pick<Given, 'press'>) => boolean;
  // What he wrote and the option he chose, not sent yet.
  draftOf: (question: Asked) => string;
  pickOf: (question: Asked) => string;
  // Those he can still take back.
  held: Given[];
  // How long until then by the host's clock, in milliseconds.
  leftOf: (due: number) => number;
  readAt?: number;
  // The questions he answered from this panel, as they were then, in that order. `see`: he looks at what became of one.
  here: Question[];
  see: (question: Asked) => void;
  // A busy agent can be reading his message or still finishing an earlier turn.
  isAtWork: (question: Question) => boolean | 'queued' | 'checking';
  // What he just sent, until it is known whether the host has it.
  pressedOf: (question: Asked) => (Given & Pressed) | undefined;
  // His answer never reached the host; it stands again as he left it.
  lostOf: (question: Asked) => boolean;
  changedOf: (question: Asked) => string | undefined;
  // What he wrote or chose is not with the host yet, and is tried again.
  unsavedOf: (question: Asked) => boolean;
  give: (question: Question, answer: Own, to?: string, after?: () => void, missing?: () => void) => void;
  takeBack: (given: Given) => void;
  // The box he writes in.
  boxOf: (question: Asked) => Box;
  pick: (question: Asked, choice: string) => void;
  openAgent?: (agentId: string) => void;
};
const AnsweringContext = createContext<Answering | null>(null);
export const AnsweringCarrier = AnsweringContext.Provider;
export function useAnswering() {
  const answering = useContext(AnsweringContext);
  if (!answering) throw new Error('This part stands outside the work panel');
  return answering;
}

type Moment = 'onOpen' | 'onSave' | 'onLeave';
type Notify = () => void;
export type Box = {
  name?: string;
  subscribe?: (notify: Notify) => Notify;
  value: string;
  onChange?: (text: string) => void;
} & Partial<Record<Moment, () => void>>;
type Edit = { text: string; sent?: Set<string>; retryFrom?: string; timer?: ReturnType<typeof setTimeout> };

function superseded(edit: Edit, saved?: string) {
  return saved !== undefined && edit.retryFrom !== undefined && edit.retryFrom !== saved && !edit.sent?.has(saved);
}

// What he is writing, by what it is for: on the screen at once, with the host a moment later or as soon as he leaves the
// box. An open box keeps what stood in it when it opened, also nothing while the host has not answered yet; what comes
// from the host (`hosted`) stands in the next one that opens.
export function useTyped(
  save: (key: string, text: string) => Promise<unknown>,
  hosted?: Record<string, string>,
  current = () => hosted,
) {
  const [typed, setTyped] = useState<Record<string, { text: string; failed?: boolean }>>({});
  const host = useRef({
    save,
    flush: () => {},
    edits: new Map<string, Edit>(),
    open: new Set<string>(),
    listeners: new Map<string, Set<Notify>>(),
  }).current;
  const { edits, open, listeners } = host;
  host.save = save;
  const show = (key: string, text: string, failed?: boolean) =>
    setTyped(before => ({ ...before, [key]: { text, failed: failed ?? before[key]?.failed } }));
  const drop = (key: string) => setTyped(({ [key]: _, ...rest }) => rest);
  const send = (key: string, edit: Edit) => {
    clearTimeout(edit.timer);
    edit.timer = undefined;
    const drafts = current();
    const saved = drafts && (drafts[key] ?? '');
    if (superseded(edit, saved)) {
      edits.delete(key);
      if (!open.has(key)) drop(key);
      return;
    }
    const settled = (failed: boolean) => {
      if (edits.get(key) !== edit) return;
      if (failed) {
        edit.retryFrom ??= saved;
        edit.timer = setTimeout(() => send(key, edit), 5000);
      } else edits.delete(key);
      if (failed || open.has(key)) show(key, edit.text, failed);
      else drop(key);
    };
    // A later read may bring back our own earlier save even if its reply never reached us.
    edit.sent ??= new Set();
    edit.sent.add(edit.text);
    host.save(key, edit.text).then(
      () => settled(false),
      () => settled(true),
    );
  };
  const flush = () => {
    for (const [key, edit] of edits) if (edit.timer) send(key, edit);
  };
  const type = (key: string, text: string, typing = false) => {
    const previous = edits.get(key);
    const edit: Edit = { text, sent: previous?.sent };
    clearTimeout(previous?.timer);
    edit.timer = setTimeout(() => send(key, edit), 400);
    edits.set(key, edit);
    if (typing) {
      for (const notify of listeners.get(key) ?? []) notify();
    } else show(key, text);
  };
  const of = (key: string) => edits.get(key)?.text ?? typed[key]?.text ?? hosted?.[key] ?? '';
  host.flush = flush;
  useEffect(() => () => host.flush(), [host]);
  return {
    typed,
    restore: (key: string, text: string) => setTyped(before => ({ [key]: { text }, ...before })),
    of,
    flush,
    show,
    type,
    // `beside`: what else he leaves as it is while he is at this box.
    boxOf: (key: string, ...beside: string[]) => ({
      name: key,
      get value() {
        return of(key);
      },
      subscribe: (notify: Notify) => {
        const set = listeners.get(key) ?? new Set<Notify>();
        listeners.set(key, set);
        set.add(notify);
        return () => {
          set.delete(notify);
          if (!set.size) listeners.delete(key);
        };
      },
      onChange: (text: string) => type(key, text, true),
      onOpen: () => {
        for (const name of [key, ...beside]) {
          open.add(name);
          setTyped(before => ({ [name]: { text: hosted?.[name] ?? '' }, ...before }));
        }
      },
      onSave: flush,
      onLeave: () => {
        flush();
        for (const name of [key, ...beside]) {
          open.delete(name);
          if (!edits.has(name)) drop(name);
        }
      },
    }),
    // He sends them: the host has them as his draft first, and the answer goes on with them.
    forget: (...keys: string[]) => {
      flush();
      for (const key of keys) {
        clearTimeout(edits.get(key)?.timer);
        edits.delete(key);
        drop(key);
      }
    },
  };
}

// `unheard`: the press got no reply, so nobody knows yet whether the host has it.
export type Pressed = { unheard?: true };
type Outcome<Data> = Data & { refused: boolean; changed?: string };
type Press<Data> = {
  linked?: boolean;
  // Both name the press. `look` asks what became of it, and one that is not there then never comes in.
  send: (press: string) => Promise<Outcome<Data>>;
  look: (press: string) => Promise<Outcome<Data>>;
  take: (data: Data) => void;
  // It is not on its way: his words go back into the box. `saved`: the host has them there already.
  back: (saved: boolean) => void;
};
// What he pressed, by its box, until it is known what became of it; and what is known not to have gone out, until
// another one stands there. `standing`: the last one that stands there.
export function replyPress(source: Pick<Crypto, 'getRandomValues'> | null = globalThis.crypto) {
  const bytes = new Uint8Array(16);
  if (source?.getRandomValues) source.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
export function usePresses<Shown, Data>(
  hosted: Data | undefined,
  standing: (data: Data, key: string) => string | undefined,
) {
  const [going, setGoing] = useState<Record<string, Shown & Pressed>>({});
  const [lost, setLost] = useState<Record<string, { at?: string; changed?: string }>>({});
  const follow = async (key: string, { send, look, take, back, linked }: Press<Data>) => {
    const press = linked ? replyPress() : String(Date.now()) + ' ' + Math.random();
    const answered = await send(press).catch(() => undefined);
    let known = answered;
    if (!known) setGoing(before => ({ ...before, [key]: { ...before[key], unheard: true } }));
    while (!known) {
      known = await look(press).catch(() => undefined);
      if (!known) await new Promise(resolve => setTimeout(resolve, 3000));
    }
    const data = known;
    take(data);
    if (data.refused) {
      back(!!answered);
      setLost(before => ({ ...before, [key]: { at: standing(data, key), changed: data.changed } }));
    }
    setGoing(({ [key]: _, ...rest }) => rest);
  };
  return {
    goingOf: (key: string) => going[key] as (Shown & Pressed) | undefined,
    lostOf: (key: string) => key in lost && (!hosted || standing(hosted, key) === lost[key].at),
    changedOf: (key: string) => lost[key]?.changed,
    press: (key: string, shown: Shown & Pressed, call: Press<Data>) => {
      setLost(({ [key]: _, ...rest }) => rest);
      setGoing(before => ({ ...before, [key]: shown }));
      void follow(key, call);
    },
  };
}

// How soon to read again: while something is on its way it changes by itself.
export const lookAgain = (rows: { state: string }[] = []) =>
  rows.some(({ state }) => state === 'held' || state === 'sending') ? 1000 : 10_000;

// `now`: what the host's clock said in a read that he asked for at `since`.
export const leftBy = (due: number, now = Date.now(), since = Date.now()) => due - now - (Date.now() - since);
// What the host says, with when it was asked. A slow reply then only makes his seconds shorter, never longer than they are.
export async function timed<Data>(call: () => Promise<Data>) {
  const since = Date.now();
  return { ...(await call()), since };
}
export type Timed<Data> = Data & { since: number };

// Whether the agent he wrote back to at `due` seems to be at that. What Paseo said of it counts, and before it said
// anything the first seconds do; either for a while only, however late a reply comes. One that it cannot tell of is not.
function useAtWork(hostId: string, given: Given[], leftOf: (due: number) => number) {
  const { work } = useScreen();
  const look = useRpc(lookAtWork);
  const may = (due: number) => leftOf(due) + guessFor >= 0;
  const rows = work.boards.questions.flatMap(question => {
    const box = nameOf(question);
    const row = given.find(one => nameOf(one) === box);
    const agent = row?.to ?? question.by;
    return row && !row.kind && agent && row.state === 'sent' && isBack(question, row) && may(row.due)
      ? [{ box, agent, since: row.due }]
      : [];
  });
  // It ends at its moment, whether anything is read then or not.
  const next = rows.length ? Math.min(...rows.map(({ since }) => since)) : undefined;
  const [ended, setEnded] = useState(0);
  const left = useRef(leftOf);
  left.current = leftOf;
  useEffect(() => {
    if (next === undefined) return;
    const timer = setTimeout(() => setEnded(ended + 1), left.current(next) + guessFor + 1);
    return () => clearTimeout(timer);
  }, [next, ended]);
  const query = useQuery({
    networkMode: 'always',
    queryKey: ['work-at-work', hostId, rows],
    queryFn: async () => {
      const { at } = await look({ sent: rows.map(({ agent, since }) => ({ agent, since })) });
      return Object.fromEntries(rows.map(({ box, since }, index) => [`${box} ${since}`, at[index]]));
    },
    enabled: rows.length > 0,
    placeholderData: before => before,
    retry: false,
    refetchInterval: 5000,
  });
  return (box: string, due: number) =>
    may(due) && !query.isError && (query.data?.[`${box} ${due}`] ?? (leftOf(due) > -settling && ('checking' as const)));
}

function followOn(q: Question, row: FollowUp): Given {
  return {
    key: q.key,
    asked: q.asked,
    kind: 'ask',
    state: 'sent',
    press: row.press,
    said: row.said,
    at: row.sent,
    due: Date.parse(row.sent),
    choice: null,
    words: null,
    to: null,
  };
}

function talkPresses(threads: FollowUp[], rounds: Round[]) {
  const sent: QueuedPress[] = [];
  // Talks share the queue read, but never enter a question's history or count.
  for (const { agent, press } of threads) if (agent && press) sent.push({ agent, press });
  for (const { agent, press, state, reply } of rounds) if (state === 'sent' && !reply) sent.push({ agent, press });
  return sent;
}

// A record older than the send still stands above a paused correction or follow-up.
function usePaused(hostId: string, kept?: Kept, threads: FollowUp[] = [], rounds: Round[] = []) {
  const { work } = useScreen();
  const check = useRpc(checkQueue);
  const questions = new Map(work.boards.questions.map(q => [nameOf(q), q]));
  const follows = threads.flatMap(row => {
    const q = row.press && !row.agent && questions.get(row.key);
    return q ? [followOn(q, row)] : [];
  });
  const history = kept?.history ?? kept?.given ?? [];
  const candidates = [...history, ...follows];
  const sent = candidates.flatMap(row => {
    if (!row.press || row.state !== 'sent' || row.linked) return [];
    const q = questions.get(nameOf(row));
    if (!q || (q.answer && Date.parse(q.answer.at) >= row.due)) return [];
    const agent = row.to ?? q.by;
    return agent ? [{ agent, press: row.press }] : [];
  });
  sent.push(...talkPresses(threads, rounds));
  const query = useQuery({
    networkMode: 'always',
    queryKey: ['work-paused', hostId, sent],
    queryFn: () => check({ sent }),
    enabled: sent.length > 0,
    placeholderData: before => before,
    retry: false,
    refetchInterval: 5000,
  });
  const current = new Set(sent.map(row => row.press));
  const ids = new Set(sent.length && !query.isError ? query.data?.paused : []);
  const paused = ({ press }: Pick<Given, 'press'>) => !!press && current.has(press) && ids.has(press);
  const latest = new Map(kept?.given.map(row => [nameOf(row), row]));
  for (const row of candidates.filter(paused)) {
    const key = nameOf(row);
    const prior = latest.get(key);
    if (!prior || prior.due < row.due) latest.set(key, row);
  }
  const of = (question: Question) => {
    const row = latest.get(nameOf(question));
    return row && paused(row) ? { ...row, unsure: true as const } : row;
  };
  const exchanges = [...(kept?.history ?? []), ...follows.filter(paused)];
  return { paused, of, historyOf: (q: Asked) => exchanges.filter(row => nameOf(row) === nameOf(q)) };
}

export function AnsweringProvider({
  threads,
  rounds,
  resting,
  hostId,
  workspaceId,
  openAgent,
  children,
}: {
  threads?: FollowUp[];
  rounds?: Round[];
  hostId: string;
  workspaceId: string;
  resting: Answering['resting'];
  openAgent?: Answering['openAgent'];
  children: ReactNode;
}) {
  const client = useQueryClient();
  const queryKey = ['work-answers', hostId];
  const read = useRpc(readAnswers);
  const giveCall = useRpc(giveAnswer);
  const lookCall = useRpc(lookForAnswer);
  const backCall = useRpc(takeAnswerBack);
  const draftCall = useRpc(draftAnswer);
  const [here, setHere] = useState<Question[]>([]);
  const without = (box: string) => (rows: Question[]) => {
    const rest = rows.filter(row => nameOf(row) !== box);
    return rest.length === rows.length ? rows : rest;
  };
  const take = (data: Timed<Kept>) => client.setQueryData(queryKey, data);
  const ask = () => timed(() => read({}));
  // How long is left, asked once more after a reply that took long. Nothing waits for it, and what was asked later stays.
  const askAgain = () =>
    void ask().then(
      data => client.setQueryData<Timed<Kept>>(queryKey, old => (old && old.since > data.since ? old : data)),
      () => {},
    );
  const query = useQuery({
    networkMode: 'always',
    queryKey,
    queryFn: ask,
    // While an answer is on its way its state changes by itself.
    refetchInterval: state =>
      state.state.data?.given.some(row => row.state === 'held' || row.state === 'sending') ? 1000 : 5000,
  });
  const kept = query.data;
  const { paused, of: givenTo, historyOf } = usePaused(hostId, kept, threads, rounds);
  const leftOf = (due: number) => leftBy(due, kept?.now, kept?.since);
  const atWork = useAtWork(hostId, kept?.given ?? [], leftOf);
  const { typed, of, type, show, restore, boxOf, forget, flush } = useTyped(
    async (box, text) => {
      const data = await timed(() => draftCall({ box, text }));
      await client.cancelQueries({ queryKey, exact: true });
      take(data);
    },
    kept?.drafts,
    () => client.getQueryData<Kept>(queryKey)?.drafts,
  );
  useAway(flush);
  const { goingOf, lostOf, changedOf, press } = usePresses<
    Given,
    Timed<Kept> & { missing?: boolean; refused?: boolean }
  >(kept, ({ given }, box) => given.filter(row => nameOf(row) === box).map(row => idIn(box, row))[0]);
  const answering: Answering = {
    resting,
    paused,
    of: givenTo,
    historyOf,
    isAtWork: question => {
      const due = givenTo(question)?.due;
      return due !== undefined && atWork(nameOf(question), due);
    },
    draftOf: question => of(nameOf(question)),
    pickOf: question => of(optionOf(nameOf(question))),
    held: kept?.given.filter(row => row.state === 'held') ?? [],
    leftOf,
    readAt: kept?.since,
    here,
    see: question => setHere(without(nameOf(question))),
    give: (question, { choice, words, ask, change }, to, after, missing) => {
      const { key, asked } = question;
      const box = nameOf(question);
      setHere(rows => [...without(box)(rows), question]);
      const own = words.trim() ? words : undefined;
      if (ask) forget(box);
      else forget(box, optionOf(box));
      const kind = kindOf(question, ask);
      const said = choice === null ? words : (question.options.find(row => row.letter === choice)?.label ?? choice);
      const row = { key, asked, choice, said, words: choice === null ? null : (own ?? null), to: to ?? null };
      const at = new Date().toISOString();
      const answer = choice === null ? { words } : { choice, words: own };
      const pressed = { kind, change, workspaceId, key, asked, answer, to: to ?? null };
      press(
        box,
        { ...row, kind, at, due: 0, state: 'held' },
        {
          linked: !!(ask || change),
          send: id => timed(() => giveCall({ ...pressed, press: id })),
          // A lookup confirms refusal without the original reason. Keep the version he tried
          // so the editor can advance if a later board read shows a newer answer.
          look: async id => {
            const result = await timed(() => lookCall({ ...pressed, press: id }));
            return result.refused && change ? { ...result, changed: change } : result;
          },
          take: data => {
            take(data);
            askAgain();
            if (data.missing) missing?.();
            else if (!data.refused) after?.();
          },
          back: saved => {
            const put = saved ? (change ? restore : show) : type;
            put(box, words);
            if (!ask) put(optionOf(box), choice ?? '');
          },
        },
      );
    },
    pressedOf: question => goingOf(nameOf(question)),
    lostOf: question => lostOf(nameOf(question)),
    changedOf: question => changedOf(nameOf(question)),
    unsavedOf: question => [nameOf(question), optionOf(nameOf(question))].some(box => typed[box]?.failed),
    takeBack: given => {
      flush();
      void timed(() => backCall({ id: idIn(nameOf(given), given) })).then(take, () => query.refetch());
    },
    boxOf: question => boxOf(nameOf(question), optionOf(nameOf(question))),
    pick: (question, choice) => type(optionOf(nameOf(question)), choice),
    openAgent,
  };
  return <AnsweringContext.Provider value={answering}>{children}</AnsweringContext.Provider>;
}

export function useReach() {
  const { work } = useScreen();
  const { isAtWork, of, pressedOf, resting, historyOf, leftOf, readAt, paused } = useAnswering();
  return (question: Question) => {
    const pressed = pressedOf(question);
    if (pressed)
      return { rest: undefined, given: pressed, reach: pressed.unheard ? ('unheard' as const) : ('taking' as const) };
    const given = of(question);
    const asking = given?.kind === 'ask';
    const late = asking && lateReply(given, historyOf(question));
    const activity = asking
      ? !late && !!question.by && awaitingReply(watch.isRunning(question.by, readAt), leftOf(given.due))
      : isAtWork(question);
    return {
      rest: resting.of(question),
      given,
      paused: given && paused?.(given),
      activity,
      late,
      reach: reachIn(work, question, given, !!activity),
    };
  };
}

// What he wrote here is kept word for word; for other answers there is only what the agent noted.
export function useOwnWords() {
  const reachOf = useReach();
  return (question: Question) => {
    const { given, reach } = reachOf(question);
    if (reach !== 'received') return undefined;
    return given?.choice === null ? given.said : (given?.words ?? undefined);
  };
}

// The agent that has to act next, once he has answered everything a step waited for.
export function useNext() {
  const { work, say } = useScreen();
  const reach = useReach();
  return (step: Pick<Step, 'state' | 'questions'>) => {
    const asked = work.boards.questions.filter(row => row.waits && step.questions.includes(row.key));
    const taken = takenUp(
      step.state,
      asked.map(row => ({ by: row.by, ...reach(row) })),
    );
    return taken && (whoOf(work, taken.given?.to ?? taken.by) ?? say('anAgent'));
  };
}

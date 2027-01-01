import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { byProgram, quietOf, reasonOf, whyOf } from './halts.ts';
import { nameOfNeed, needOf } from '../../shared/need.ts';
import { hasLeft, type Step } from '../../shared/work.ts';
import { useAnswering, useNext } from './answering.tsx';
import {
  ago,
  calledOf,
  dayTime,
  doneAt,
  isOver,
  lastDoing,
  lastOf,
  lasted,
  nameOf,
  overWord,
  ownersOf,
  signersOf,
  stepOwner,
  handlingBy,
  stageName,
  stepAt,
  type Unit,
} from './model.ts';
import { useNeeding } from './needing.tsx';
import { useScreen, type Tone } from './parts.tsx';
import { Pulse } from './pulse.tsx';
import type { Bit } from './rows.tsx';
import { askedBy, isHalted, movesOf, type Piece, type State } from './view.ts';
import type { Stopped } from './stopped.ts';
import { useAsked } from './waiting-list.tsx';
import type { Word } from './words.ts';

// An agent as a small line names it, and that it is gone where it is; nothing where no record names one.
export function useCalled() {
  const { say, work } = useScreen();
  return (by: string | null) => {
    if (!by) return undefined;
    const name = calledOf(work, by, say);
    if (work.boards.agents[by]) return name ?? say('unnamed');
    if (!work.boards.agents_read) return name ?? say('agentsUnread');
    return name ? say('awayNow', { name }) : say('moverGone');
  };
}
// The one that holds a piece of work, else those that were at it: two by name, and that there were more.
export function useSigners() {
  const { work } = useScreen();
  const called = useCalled();
  return (unit: Unit) => {
    const { holds, signers } = ownersOf(work, unit.row);
    const names = (holds ? [holds] : signers).map(called);
    return names.length ? `${names.slice(0, 2).join('、')}${names.length > 2 ? '…' : ''}` : undefined;
  };
}
// The numbers of the questions with these keys, as he reads them.
export function useIds() {
  const { work } = useScreen();
  return (keys: string[]) =>
    keys.map(key => work.boards.questions.find(row => row.key === key)?.id ?? key.split('#').at(-1)).join('、');
}
// The number of a step of some work (`whole`) or of a piece of work, with the word for which it is: both count alike.
export function useNumbered() {
  const { say, work } = useScreen();
  return (whole: boolean, id: string, board: string) => {
    if (!whole) return `${say('piece')} ${id}`;
    const found = stepAt(work, board, id);
    const n = found && 'steps' in found.at.row ? found.at.row.steps.indexOf(found.step) + 1 : undefined;
    return n ? `${say('step')} ${n}` : say('step');
  };
}
// What has to be done before a step can go on, by its number.
export function useBehind() {
  const { say, work } = useScreen();
  const numbered = useNumbered();
  return (board: string, { waits_for: name, waits_for_id: id }: Step) => {
    if (!name) return undefined;
    const found = stepAt(work, board, id);
    return say('waitsFor', { name: found ? numbered(found.at.whole, found.step.id, board) : name });
  };
}

// What is done on it now, in the words of the one who does it.
function useDoing() {
  const { chinese, say } = useScreen();
  const { asks, halted } = useAsked();
  return ({ unit, steps }: Piece) => {
    const { newest, stuck } = movesOf(
      steps.filter(step => !isHalted(step, halted)),
      asks,
    );
    const at = newest ?? stuck;
    const stage = at?.stage ? stageName(at.stage, chinese) : undefined;
    const now = unit.kind === 'purpose' ? unit.row.now?.text : undefined;
    const what = stage ?? now ?? (at && unit.kind === 'purpose' ? nameOf(at) : undefined);
    return newest ? what : lastDoing(what, say);
  };
}

// How it stands with an agent that cannot go on.
const haltWord: Record<Stopped['why'], Word> = { permission: 'haltPermission', error: 'haltError' };

// How something stands, in the order every row has it: the state, who, when, and what else is known.
import { recordedWords } from './record-words.ts';
export type Stands = { state: Bit; who?: string; when?: string | false; more: Bit[] };
export const asBits = ({ state, who, when, more }: Stands): Bit[] => [state, who, when, ...more];

// Of a step that needs him while nobody has asked him.
function useNeedStands() {
  const { say, work } = useScreen();
  const { of, told } = useNeeding();
  return (board: string, step: Step): Stands | undefined => {
    const need = needOf(board, step);
    if (!need) return undefined;
    const went = told.has(nameOfNeed(need));
    const when = ago(went ? (of(need)?.at ?? work.at) : need.since, work.at, say);
    const unsure = of(need)?.state === 'unsure' && { text: say('unsureRow'), tone: 'danger' as const };
    return { state: went ? say('toldToAsk') : { text: say('needsYou'), tone: 'his' }, when, more: [unsure] };
  };
}
export function useStepStands() {
  const { chinese, say, work } = useScreen();
  const resting = useRestStands();
  const { asks, halted, isDropped, isTold, notedIn } = useAsked();
  const [idsOf, called, behind, next] = [useIds(), useCalled(), useBehind(), useNext()];
  const loud = (text: string, tone: Tone): Bit => ({ text, tone });
  const needStands = useNeedStands();
  return (board: string, step: Step): Stands => {
    const { ended, eta, note, stage, started, state, state_since: since, updated, waits_for_stuck } = step;
    const who = called(stepOwner(work, step));
    const long = since ? ago(since, work.at, say) : undefined;
    const doing = stage ? stageName(stage, chinese) : (note ?? undefined);
    const need = needStands(board, step);
    if (need) return { ...need, who };
    // One that needs him stands as that, not as stuck.
    const stuckAhead = waits_for_stuck && !stepAt(work, board, step.waits_for_id)?.step.needs;
    const held: Bit[] = [behind(board, step), stuckAhead && loud(say('thatIsStuck'), 'danger')];
    const stop = halted?.get(step);
    if (stop)
      return {
        state: loud(say(haltWord[stop.why]), 'his'),
        who: called(stop.id),
        when: ago(stop.since, work.at, say),
        more: [whyOf(stop, say), stop.command ?? stop.parent?.command],
      };
    const waiting = (): Stands => {
      const taken = next(step);
      if (isDropped(step)) return { state: say('youDropped'), who, more: [say('goesOn')] };
      if (isTold(step)) return { state: say('youAnswered'), who, more: [taken && say('goesOn')] };
      const noted = notedIn([step]);
      if (noted) return { state: say(noted), who, more: [] };
      const asked = askedBy([step], asks);
      const text = asked.length ? say('waitsForAnswer', { id: idsOf(asked) }) : say('waiting');
      return { state: loud(text, 'his'), who, when: long, more: [] };
    };
    const over = (word: Bit): Stands => ({
      ...{ state: word, who, when: ended ? dayTime(ended, work.at, say) : undefined },
      more: [started && ended && say('stageTook', { time: lasted(started, ended, say) })],
    });
    return {
      waiting: () => resting([step], who) ?? waiting(),
      stuck: () => ({
        state: loud(say('stuck'), 'danger'),
        who: byProgram(step) ? undefined : called(handlingBy(work, step)),
        when: long,
        more: [...held, reasonOf(step, say), byProgram(step) && say('program')],
      }),
      working: () => ({ state: say('working'), who, more: [doing] }),
      silent: () => {
        const [quiet, last] = quietOf(step, work.at, say);
        return { state: quiet, who, more: [last] };
      },
      announced: () => ({
        state: say('announced', { time: dayTime(eta ?? updated, work.at, say) }),
        who,
        more: [doing],
      }),
      paused: () => ({ state: say('stopped'), who, when: long, more: held }),
      queued: () => ({ state: say('todo'), who, more: held }),
      todo: () => ({ state: say('todo'), who, more: held }),
      done: () => over(say('done')),
      skipped: () => over(say('skipped')),
      unfinished: () => over(say('unfinished')),
    }[state]();
  };
}

// A piece of work stands as the step does that decides it, with what is stuck in it.
export function usePieceStands() {
  const { say, work, wide } = useScreen();
  const { asks, halted, notedIn, agents = [] } = useAsked();
  const stepStands = useStepStands();
  const resting = useRestStands();
  const [idsOf, signers, doing, next] = [useIds(), useSigners(), useDoing(), useNext()];
  const lead: Partial<Record<State, Step['state'][]>> = {
    ...{ stuck: ['stuck'], silent: ['silent'], announced: ['announced'], paused: ['paused'], next: ['queued', 'todo'] },
  };
  const leadingStep = ({ state, steps }: Piece) =>
    state === 'needs' || state === 'asking'
      ? steps.find(row => row.needs && !isOver(row.state))
      : steps.find(row => (state === 'halted' ? isHalted(row, halted) : lead[state]?.includes(row.state)));
  const stopped = (stop: Stopped | undefined, who: Stands['who']): Stands => ({
    state: { text: say(stop ? haltWord[stop.why] : 'stuck'), tone: stop ? 'his' : 'danger' },
    who,
    more: [],
  });
  const absent = ({ record }: Unit) =>
    record?.place === 'doing' && record.owner && hasLeft(work.boards, record.owner) ? say('moverGone') : undefined;
  const standing = (piece: Piece): Stands => {
    const { state, steps, unit } = piece;
    const { board } = unit.row;
    const who = signers(unit) ?? absent(unit);
    if (state === 'resting') return resting(steps, who) ?? { state: say('waiting'), who, more: [] };
    const there = [...signersOf(unit.row).signers, ...ownersOf(work, unit.row).signers].some(
      by => work.boards.agents[by],
    );
    const step = leadingStep(piece);
    if (state === 'halted' && !step)
      return stopped(
        agents.find(a => a.unit?.id === unit.id),
        who,
      );
    if (step) return stepStands(board, step);
    const { held, stuck } = movesOf(steps, asks);
    const asked = askedBy(steps, asks);
    const waits: Bit = asked.length > 0 && { text: say('waitsForAnswer', { id: idsOf(asked) }), tone: 'his' };
    const since = steps.find(({ questions }) => questions.some(key => asks.has(key)))?.state_since;
    const taken = steps.some(row => next(row));
    const time = stuck && ago(stuck.state_since ?? stuck.updated, work.at, say);
    const last = dayTime(doneAt(unit) ?? lastOf(unit), work.at, say);
    return {
      moving: (): Stands => ({
        ...{ state: say('working'), who },
        more: [time && { text: say('stuckIn', { count: held, time }), tone: 'danger' as const }, doing(piece)],
      }),
      his: (): Stands => ({ state: waits, who, when: since ? ago(since, work.at, say) : undefined, more: [] }),
      lost: (): Stands => ({
        state: waits,
        who,
        when: since ? ago(since, work.at, say) : undefined,
        more: [there && say('askedGone')],
      }),
      dropped: (): Stands => ({ state: say('youDropped'), who, more: [say('goesOn')] }),
      noting: (): Stands => ({ state: say(notedIn(steps) ?? 'taking'), who, more: [] }),
      told: (): Stands => ({ state: say('youAnswered'), who, more: [taken && say('goesOn')] }),
      old: (): Stands => ({ state: say('untouched'), who, when: say('lastMove', { time: last }), more: [] }),
      done: (): Stands => ({ state: say(overWord(unit)), who, when: last, more: [] }),
      // Its steps say nothing of that state any more.
      rest: (): Stands => ({ state: say('todo'), who, more: [] }),
    }[state in { moving: 1, his: 1, lost: 1, noting: 1, told: 1, old: 1, done: 1 } ? (state as 'old') : 'rest']();
  };
  return (piece: Piece): Stands => {
    const record = piece.unit.record;
    const words = record && !(record.quiet && piece.state === 'stuck') && recordedWords(work, record, say, wide);
    if (words) return { state: words[0], more: words.slice(1) };
    const result = standing(piece);
    if (record?.requested) result.more.push(say('askedHand'));
    const block = piece.state === 'halted' && piece.steps.find(step => step.state === 'stuck');
    if (block) result.more.push(reasonOf(block, say));
    // Other steps can still be moving while one or more agents need the conversation.
    for (const agent of agents) {
      if (agent.unit?.id !== piece.unit.id) continue;
      const details = [whyOf(agent, say), agent.command ?? agent.parent?.command];
      result.more.push(...details.filter(detail => detail && !result.more.includes(detail)));
    }
    return result;
  };
}

// The mark before a state: it turns while an agent works, a sign is stuck, the point is his to move, a clock waits for a
// time.
export function signOf(state: State | Step['state'], size = 12): ReactNode {
  const marks: Partial<Record<State | Step['state'], Step['state']>> = {
    ...{ moving: 'working', working: 'working', stuck: 'stuck', his: 'waiting', lost: 'waiting', waiting: 'waiting' },
    ...{ needs: 'waiting', halted: 'waiting' },
  };
  const mark = marks[state];
  if (mark) return <Pulse state={mark} size={size} />;
  return (state === 'announced' || state === 'silent' || state === 'resting') && <Waits size={size} />;
}
function Waits({ size }: { size: number }) {
  const { colors } = useScreen();
  return (
    <View aria-hidden>
      <Icon name="Clock" size={size} color={colors.foregroundMuted} />
    </View>
  );
}

export function useRestStands() {
  const { say } = useScreen();
  const { restIn } = useAsked();
  const { resting } = useAnswering();
  return (steps: Step[], who: Stands['who']): Stands | undefined => {
    const found = restIn(steps);
    if (!found) return;
    const time = dayTime(new Date(found.rest.until).toISOString(), new Date(resting.now).toISOString(), say);
    return { state: say('waitUntil', { time }), who, more: [say('thenAsk', { id: found.question.id })] };
  };
}

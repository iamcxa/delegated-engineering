import { inOwnWords } from '../../shared/answer.ts';
import { whoOf } from '../../shared/work.ts';
import { withRecords } from './register.ts';
import type { Registered, Lone, Outcome, Piece, Purpose, Question, Step, Work } from '../../shared/work.ts';
import { ahead, isActive, isOver, urgency } from '../../shared/signers.ts';
import type { Say, Word } from './words.ts';

export { ahead, isActive, isAt, isOver, signersOf } from '../../shared/signers.ts';

type Named = { name: string | null; title: string };
export const nameOf = (row: Named) => row.name ?? row.title;
export function pieceNumber(row: Purpose | Lone, record?: Registered) {
  if (/^T[0-9]+$/.test(row.id)) return row.id;
  if (record && !record.legacy) return record.id;
  return row.piece_id ?? ('steps' in row ? row.steps.find(step => step.piece_id)?.piece_id : undefined);
}
export function pieceTitle(row: Purpose | Lone, record?: Registered) {
  return [pieceNumber(row, record), nameOf(row)].filter(Boolean).join(' ');
}

export function stepLine(steps: Step[], step: Step, say: Say, news = false) {
  const n = steps.indexOf(step) + 1;
  if (!n) return;
  return `${say('stepNumber', { n, all: steps.length })} ${(news && step.news) || nameOf(step)}`;
}
export const counted = (steps: Step[]) => {
  const kept = steps.filter(step => step.state !== 'skipped');
  return { all: kept.length, done: kept.filter(step => step.state === 'done').length, kept };
};

// The step that holds the purpose stands first: one that waits for him, then a stuck one, then the one under way.
export const underWay = (steps: Step[]) =>
  steps.filter(isActive).sort((a, b) => urgency.indexOf(a.state) - urgency.indexOf(b.state));
export const isOpen = (purpose: Purpose) => {
  const { all, done } = counted(purpose.steps);
  return !purpose.finished && done < all;
};

const two = (value: number) => String(value).padStart(2, '0');
export function clock(value: string) {
  const time = new Date(value);
  return `${time.getMonth() + 1}/${time.getDate()} ${two(time.getHours())}:${two(time.getMinutes())}`;
}
export const timeOf = (value: string) => clock(value).split(' ')[1];
export const sameDay = (a: string, b: string) => midnight(a) === midnight(b);
export const day = (value: string) => value.slice(5, 10).split('-').map(Number).join('/');
const minutesBetween = (from: string, to: string) =>
  Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 60_000));
export const daysBetween = (from: string, to: string) => Math.floor(minutesBetween(from, to) / 1440);
export function long(minutes: number, say: Say) {
  if (minutes < 1) return say('now');
  if (minutes < 60) return say('minutes', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return hours % 24 ? say('daysHours', { days, hours: hours % 24 }) : say('days', { count: days });
  }
  return minutes % 60 ? say('hoursMinutes', { hours, minutes: minutes % 60 }) : say('hours', { count: hours });
}
// How long ago, in the largest unit alone.
export function ago(from: string, to: string, say: Say) {
  const minutes = minutesBetween(from, to);
  if (minutes < 60) return long(minutes, say);
  return minutes < 1440
    ? say('hours', { count: Math.floor(minutes / 60) })
    : say('days', { count: daysBetween(from, to) });
}
// When something was, as he takes it in at once: how long ago, and the date from seven days on.
export function whenOf(at: string, now: string, say: Say) {
  const days = calendarDays(at, now);
  if (days >= 7) return clock(at);
  if (days >= 2) return say('ago', { time: say('days', { count: days }) });
  if (days === 1 && minutesBetween(at, now) >= 360) return say('yesterdayShort');
  return minutesBetween(at, now) < 1 ? say('justNow') : say('ago', { time: ago(at, now, say) });
}
const calendarDays = (at: string, now: string) => Math.round((midnight(now) - midnight(at)) / 86_400_000);
const midnight = (value: string) => new Date(value).setHours(0, 0, 0, 0);
// The day and the hour of something, the two nearest days by their names.
export function dayTime(at: string, now: string, say: Say) {
  const days = calendarDays(at, now);
  const word = days === -1 ? 'tomorrow' : (['today', 'yesterday'] as const)[days];
  return word ? say(word, { time: timeOf(at) }) : clock(at);
}
export function stepTiming(step: Step, at: string, say: Say, full = false) {
  if (step.state === 'stuck') return say('blockedFor', { time: ago(step.state_since ?? step.updated, at, say) });
  const end = step.ended ?? (!isOver(step.state) && at);
  const duration =
    step.started && end && say(step.ended ? 'stageTook' : 'elapsedNow', { time: lasted(step.started, end, say) });
  const estimate =
    step.estimate != null &&
    (!duration || full) &&
    say(duration ? 'stepEstimate' : 'shortEstimate', { time: long(step.estimate, say) });
  return [duration, estimate].filter(Boolean).join(say('comma'));
}
export const lasted = (from: string, to: string, say: Say) => long(minutesBetween(from, to), say);

export { stageName } from '../../shared/work.ts';

// The stages of the workflow a step's card goes through, when the cards say them.
export const stagesOf = (work: Work, card: string | null) =>
  [...work.outcomes.flatMap(row => row.pieces), ...work.loose].find(row => row.key === card)?.stages ?? [];

export { whoOf };
export function calledOf(work: Work, by: string | null, _say: Say) {
  return whoOf(work, by);
}

export type Unit = { record?: Registered } & (
  | { kind: 'purpose'; id: string; row: Purpose; state: Step['state'] }
  | { kind: 'lone'; id: string; row: Lone; state: Step['state'] }
);
const left = ({ state }: Step) => state === 'unfinished';
export function everyUnit(work: Work): Unit[] {
  const state = (row: Purpose) =>
    isOpen(row)
      ? (underWay(row.steps)[0]?.state ?? ahead(row.steps)[0]?.state ?? 'todo')
      : row.steps.some(left)
        ? 'unfinished'
        : row.steps.length && !counted(row.steps).all
          ? 'skipped'
          : 'done';
  return withRecords(work, [
    ...work.boards.purposes.map((row): Unit => ({ kind: 'purpose', id: row.id, row, state: state(row) })),
    ...work.boards.tickets.map((row): Unit => ({ kind: 'lone', id: `${row.board}#${row.id}`, row, state: row.state })),
  ]);
}
// Every purpose once: one with a board of its own is not told again from the shared board.
export function toldOnce(work: Work): Unit[] {
  const own = new Set(work.boards.purposes.filter(row => row.own_board && row.outcome).map(row => row.outcome));
  return everyUnit(work).filter(
    ({ kind, row, record }) => !!record || (!row.same_as && !(kind === 'lone' && row.outcome && own.has(row.outcome))),
  );
}
export const openUnits = (work: Work) => toldOnce(work).filter(unit => !isOver(unit.state));
const rank = ['waiting', 'stuck', 'working', 'silent', 'announced', 'paused', 'todo', 'queued'];
const byUrgency = (a: Unit, b: Unit) => rank.indexOf(a.state) - rank.indexOf(b.state);
// The last thing known of a step that nobody is at, told as past.
export const lastDoing = (what: string | undefined, say: Say) =>
  what && say('lastDoing', { what: what.replace(/^(?:現在)?正在\s*/, '') });
export const lastOf = (unit: Unit) => (unit.kind === 'purpose' ? unit.row.last : unit.row.updated);
export const recent = (work: Work, unit: Unit) => daysBetween(lastOf(unit), work.at) < 3;
export const stepsIn = (unit: Unit): Step[] => (unit.kind === 'purpose' ? unit.row.steps : [unit.row]);
const silent = (work: Work) => (step: Step) =>
  !['working', 'announced', 'waiting'].includes(step.state) &&
  [step.updated, step.state_since ?? step.updated].every(at => daysBetween(at, work.at) >= 3);
// Stuck work that nobody touched for three days is told with the rest that was left, not as what is stuck now.
export const leftAlone = (work: Work, unit: Unit, open: Step[]) => !recent(work, unit) && open.every(silent(work));
// Work under no outcome: under way, behind other work, and what nobody touched for three days.
export function unitsOff(work: Work) {
  const off = openUnits(work)
    .filter(unit => !unit.row.outcome)
    .sort(byUrgency);
  const isLeft = (unit: Unit) =>
    unit.state !== 'silent' &&
    leftAlone(
      work,
      unit,
      stepsIn(unit).filter(step => !isOver(step.state)),
    );
  const active = off.filter(unit => isActive(unit) && !isLeft(unit));
  const behind = off.filter(unit => !active.includes(unit));
  return {
    active,
    queued: behind.filter(unit => recent(work, unit)),
    left: behind.filter(unit => !recent(work, unit)),
  };
}
// A purpose with finished steps and none under way has stopped; it is not "not started".
export const unitWord = (unit: Unit): Word =>
  unit.kind === 'purpose' && unit.state === 'todo' && counted(unit.row.steps).done ? 'stopped' : unit.state;
// How a piece of work that is over ended.
export const overWord = ({ state }: Unit): Word =>
  state === 'skipped' ? 'notDoing' : state === 'unfinished' ? 'unfinished' : 'done';
// When a piece of work was done; nothing for one that ended without being done.
export function doneAt(unit: Unit): string | undefined {
  if (unit.record?.place === 'done' && !unit.record.legacy) return unit.record.at;
  if (overWord(unit) !== 'done' || !isOver(unit.state)) return undefined;
  const ends = stepsIn(unit).flatMap(({ ended, state }) => (state === 'done' && ended) || []);
  return ends.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
}
// The cards under no outcome that no board row already tells.
export function cardsOff(work: Work) {
  const told = new Set([
    ...work.boards.tickets.filter(row => !isOver(row.state)).map(row => row.root),
    ...work.boards.purposes.filter(isOpen).flatMap(row => [...row.pieces, row.id.split(`${row.board}/`)[1] ?? '']),
  ]);
  return work.loose.filter(row => !told.has(row.key));
}

const order = ['done', 'untried', 'moving', 'stopped', 'todo'] as const;
export const finished = (state: Piece['state']) => state === 'done' || state === 'untried';
// Every outcome with its number: by state, then the newest move first. The number is a place in this list and no name.
export const placed = (outcomes: Outcome[]) =>
  [...outcomes]
    .sort(
      (a, b) =>
        order.indexOf(a.state) - order.indexOf(b.state) || Date.parse(b.moved ?? '') - Date.parse(a.moved ?? '') || 0,
    )
    .map((outcome, index) => ({ outcome, number: index + 1 }));
export const byState = (outcomes: Outcome[]) => {
  const rows = placed(outcomes);
  return order.map(state => ({ state, rows: rows.filter(row => row.outcome.state === state) }));
};

// A circle for how much of it is done: filled for done, hollow for under way, dark for not begun. `edge` is the colour
// of what is under way; `on` what the circle stands on.
export function ring(
  { done, now, rest }: { done: number; now: number; rest: number },
  { full, edge, dark, on }: { full: string; edge: string; dark: string; on: string },
) {
  const round = 2 * Math.PI * 7;
  const all = done + now + rest;
  const least = now ? Math.max((round * now) / all, 8) : 0;
  const share = (round - least) / Math.max(1, done + rest);
  const gap = [done, now, rest].filter(Boolean).length > 1 ? 1.2 : 0;
  const arc = (from: number, size: number, color: string, width: number) =>
    `<circle cx="10" cy="10" r="7" fill="none" stroke="${color}" stroke-width="${width}" stroke-dasharray="${size.toFixed(2)} ${round.toFixed(2)}" transform="rotate(${((from / round) * 360 - 90).toFixed(1)} 10 10)"/>`;
  const begun = done * share;
  const arcs = [
    done && arc(0, begun - gap, full, 4),
    now && arc(begun, least - gap, edge, 5) + arc(begun + 1.1, least - gap - 2.2, on, 2.6),
    rest && arc(begun + least, rest * share - gap, dark, 4),
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">${arcs.filter(Boolean).join('')}</svg>`;
}

// The way from a piece of work to its steps, as recorded: all steps of one purpose, or one step among those of a plan.
export function stepsOf(work: Work, piece: string) {
  const rows = [...work.boards.purposes].sort((a, b) => Number(!!a.same_as) - Number(!!b.same_as));
  const whole = rows.find(row => row.pieces.includes(piece));
  if (whole) return { purpose: whole, count: counted(whole.steps).all };
  for (const purpose of rows) {
    const step = purpose.steps.find(row => row.card === piece);
    if (step) return { purpose, step: step.id };
  }
  const lone = work.boards.tickets.find(t => !t.same_as && (t.root === piece || t.card === piece));
  return lone ? { purpose: lone, lone: true } : undefined;
}

export type Found = { step: Step; at: { id: string; row: Purpose | Lone; whole: boolean } };
// A step by its board and number. A ticket whose own steps nobody recorded is found too.
export function stepAt(work: Work, board: string, id: string | null | undefined): Found | undefined {
  const row = work.boards.purposes.find(entry => entry.board === board && entry.steps.some(step => step.id === id));
  const step = row?.steps.find(entry => entry.id === id);
  if (row && step) return { step, at: { id: row.id, row, whole: true } };
  const lone = work.boards.tickets.find(entry => entry.board === board && entry.id === id);
  return lone && { step: lone, at: { id: `${board}#${lone.id}`, row: lone, whole: false } };
}

export function questionPiece(work: Work, { board, ticket, ticket_title }: Question) {
  const found = stepAt(work, board, ticket);
  return found ? pieceTitle(found.at.row) : ticket_title;
}

// A question where something else names it: its number first, for a line that is cut keeps its start.
export const askedName = ({ id, title }: Question) => [id, title].filter(Boolean).join(' ');

// The background as the agent wrote it, without the lines it keeps for itself: his words and the earlier question.
export const backgroundOf = (question: Question) =>
  (question.background ?? '')
    .split('\n')
    .filter(line => !/^\s*(?:His|Before|之前談過)\s*[:：]/.test(line))
    .join('\n')
    .trim();

// How a text begins: its first sentence, or its first line where that ends sooner.
export const firstOf = (text: string) => /^[^\n]*?(?:[。！？]|[.!?](?=\s))/.exec(text)?.[0] ?? text.split('\n')[0];

// Answering in his own words is a choice like the letters, and what he does when he writes and chooses nothing.
export { inOwnWords };
export const choiceOf = (picked: string, words: string) => picked || (words.trim() ? inOwnWords : '');

// What the box says of the answer as it stands: a letter, his own words or nothing chosen yet.
export function sayings(chosen: string, options: boolean): Record<'label' | 'hint', Word> {
  if (!options) return { label: 'wordsYours', hint: 'ownOnly' };
  if (!chosen) return { label: 'wordsYours', hint: 'wordsFree' };
  if (chosen === inOwnWords) return { label: 'wordsOwn', hint: 'ownOnly' };
  return { label: 'wordsBeside', hint: 'wordsMay' };
}
// What a press on the button sends (`does`), or why it cannot (`off`); the same in short, as it stands on the button;
// and what the chosen option says goes out with it.
export type Sending = { off?: true; does: Word; short: Word; goes?: Word };
export function sending(chosen: string, words: boolean, options: boolean): Sending {
  if (!chosen) {
    return options
      ? { off: true, does: 'cannotSend', short: 'sendNothing' }
      : { off: true, does: 'cannotSendEmpty', short: 'sendNoWords' };
  }
  if (chosen === inOwnWords) {
    if (!words) return { off: true, does: 'cannotSendOwn', short: 'sendNoWords', goes: 'goesNothing' };
    return { does: 'sendOwnDoes', short: 'sendOwn', goes: 'goesOwn' };
  }
  if (words) return { does: 'sendLetterBothDoes', short: 'sendLetterBoth', goes: 'goesBoth' };
  return { does: 'sendLetterDoes', short: 'sendLetter', goes: 'goesAlone' };
}

export function answerText(question: Question) {
  const { answer, options } = question;
  if (!answer) return undefined;
  const picked = options.find(option => option.letter && option.letter === answer.choice)?.label;
  // An agent often records the bare code he typed, such as "Q7 A"; that says no more than the option does.
  const bare = (text: string) => text.toLowerCase().replace(/[\s:：]/g, '');
  const code = [bare(`${question.id}${answer.choice ?? ''}`), bare(answer.choice ?? ''), bare(picked ?? '')];
  const words = answer.words && !code.includes(bare(answer.words)) ? answer.words : undefined;
  return { picked: picked ?? answer.choice ?? '', words };
}
// What the record holds of a question that is over, in one line.
export function recordIn(say: Say, question: Question) {
  const { picked, words } = answerText(question) ?? {};
  const answer = picked || words;
  if (answer) return say('youSaid', { answer: answer.split('\n')[0] });
  return say(question.answer ? 'youAnswered' : 'answeredNever');
}
// The word for a mark: on a square, on its row and in the pop-up.
export const markWord: Record<Piece['state'], Word> = {
  done: 'workDone',
  untried: 'untried',
  moving: 'moving',
  stopped: 'stopped',
  todo: 'todo',
};

import type { Question, Step } from '../../shared/work.ts';
import { calendarDays, clock, dayTime, isOver, lasted, long, timeOf, whenOf } from './model.ts';
import type { Say } from './words.ts';

const rank = {
  done: 0,
  skipped: 0,
  working: 1,
  waiting: 1,
  stuck: 1,
  silent: 2,
  announced: 2,
  paused: 2,
  unfinished: 2,
  queued: 3,
  todo: 3,
};

const orderOf = (step: Step) => (step.needs ? rank.waiting : rank[step.state]);

function timeOfStep(step: Step, group: number) {
  if (group === rank.done) return step.ended ? Date.parse(step.ended) : Infinity;
  return group === rank.silent ? -Date.parse(step.updated) : 0;
}

export function stepList(steps: Step[], wide: boolean, expanded: boolean) {
  const ordered = steps
    .map((step, index) => {
      const group = orderOf(step);
      return { step, number: index + 1, group, ahead: group === rank.todo, time: timeOfStep(step, group) };
    })
    .sort((a, b) => a.group - b.group || a.time - b.time || a.number - b.number);
  const finished = ordered.filter(row => row.group === rank.done).map(row => row.step);
  const fold = finished.length > (wide ? 3 : 1) && finished.length < steps.length;
  const rows = fold && !expanded ? ordered.slice(finished.length) : ordered;
  return { rows, finished, fold };
}

const endOf = (step: Step, now: string) => (isOver(step.state) ? step.ended : now);
export function waitMinutes(step: Step, questions: Question[], now: string) {
  const end = endOf(step, now);
  if (!step.started || !end || !step.questions.length) return 0;
  const until = Math.min(Date.parse(now), Date.parse(end));
  const spans = questions
    .filter(q => step.questions.includes(q.key))
    .map(q => ({ from: Date.parse(q.asked), to: Math.min(until, Date.parse(q.answer?.at ?? now)) }))
    .sort((a, b) => a.from - b.from);
  let through = Date.parse(step.started);
  let total = 0;
  for (const { from, to } of spans) {
    total += Math.max(0, to - Math.max(through, from));
    through = Math.max(through, to);
  }
  return total / 60000;
}

function alongside(finished: Step[], start: number, end: number) {
  return finished.filter(step => {
    if (!step.ended || step.state !== 'done') return false;
    const at = Date.parse(step.ended);
    return at > start && at < end;
  }).length;
}

export function stepDurations(
  step: Step,
  finished: Step[],
  questions: Question[],
  now: string,
  say: Say,
  stage?: string | false | null,
) {
  if (step.state === 'skipped') return [];
  const estimate = step.estimate != null && long(step.estimate, say);
  if (orderOf(step) === rank.todo) return [estimate && say('shortEstimate', { time: estimate })];
  const start = step.started;
  const end = endOf(step, now);
  const time = start && end && say(step.ended ? 'stageTook' : 'stepBegan', { time: lasted(start, end, say) });
  const wait = waitMinutes(step, questions, now);
  const others = start && step.ended ? alongside(finished, Date.parse(start), Date.parse(step.ended)) : 0;
  const waiting = step.state === 'waiting';
  const waited = wait > 0 && say(waiting ? 'waited' : 'stepWait', { time: long(Math.floor(wait), say) });
  return [
    waiting && waited,
    stage,
    start ? time : say('startMissing'),
    !waiting && waited,
    others >= 5 && say('doneAlongside', { count: others }),
    estimate && say('stepEstimate', { time: estimate }),
  ];
}

export function stepMoment(step: Step, now: string, say: Say) {
  const at = isOver(step.state) ? step.ended : step.started;
  if (!at) return;
  const days = calendarDays(at, now);
  const date = days === 1 ? say('yesterdayShort') : clock(at).split(' ')[0];
  const exact = dayTime(at, now, say);
  if (step.ended) return { word: days === 0 ? whenOf(at, now, say) : date, exact };
  const word = days === 1 ? say('sinceYesterday') : say('startedOn', { date: days === 0 ? timeOf(at) : date });
  return { word, exact: say('startedOn', { date: exact }) };
}

export function foldWords(finished: Step[], now: string, say: Say, tight: boolean) {
  const count = finished.filter(s => s.state === 'skipped').length;
  const label = say('foldedDone', { done: finished.length - count }) + (count ? say('foldedSkipped', { count }) : '');
  const starts = finished.flatMap(s => s.started ?? s.ended ?? []);
  const first = starts.sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  const last = finished.flatMap(s => s.ended ?? []).at(-1);
  if (!first || !last) return { label };
  const to = say('endedBy', { end: dayTime(last, now, say) });
  return {
    label,
    range: tight ? to : `${clock(first).split(' ')[0]} ${to}`,
    exact: `${dayTime(first, now, say)} ${to}`,
  };
}

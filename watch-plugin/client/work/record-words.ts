import type { Registered, Work } from '../../shared/work.ts';
import type { Say } from './words.ts';
import { day, daysBetween, everyUnit, pieceNumber, type Unit } from './model.ts';
const shortQuestion = (key: string) => key.slice(key.lastIndexOf('#') + 1);
export function visibleId(work: Work, id: string) {
  const known = everyUnit(work).find(u => u.record?.id === id);
  return (known && pieceNumber(known.row, known.record)) || id;
}
export function runningOf(work: Work, owner: Registered['owner'], visible?: Unit[]) {
  const records = visible?.flatMap(unit => unit.record ?? []) ?? work.register?.pieces ?? [];
  return records.filter(row => row.owner === owner && row.place === 'doing' && !row.quiet);
}
export function loadOf(rows: Registered[], say: Say) {
  const permission = rows.find(r => r.allowed)?.allowed;
  if (rows.length === 3 && permission) return say('agreedThree', { id: shortQuestion(permission) });
  return say('limitTwo');
}
type Event = NonNullable<Work['register']>['events'][number];
const ownAttempt = (action: Event, row: Registered) => action.by === (action.owner ?? row.owner);
export function refusedThird(work: Work, row: Registered, action: Event) {
  if (!ownAttempt(action, row)) return false;
  if (action.at_limit !== undefined) return action.at_limit;
  if (row.place !== 'next' || Date.parse(action.at) < Date.parse(row.at)) return false;
  return runningOf(work, row.owner).length === 2;
}
function queued(work: Work, row: Registered, say: Say) {
  if (row.requested) return say('askedHand');
  const action = work.register?.events
    .slice()
    .reverse()
    .find(e => e.id === row.id || e.swap === row.id);
  if (action && Date.parse(action.at) >= Date.parse(row.at)) {
    if (action.kind === 'refused' && ownAttempt(action, row))
      return say(refusedThird(work, row, action) ? 'thirdRefused' : 'refusedMove');
    if (action.swap === row.id) return say('swapOut', { id: visibleId(work, action.id) });
  }
  const release = row.released;
  if (release?.question)
    return say(release.reason === 'answered' ? 'afterAnswer' : 'releasedOther', {
      id: shortQuestion(release.question),
    });
  return daysBetween(row.at, work.at) >= 3 ? say('untouched') : undefined;
}
function waiting(row: Registered, say: Say) {
  const wait = row.wait;
  if (wait?.question) return say('waitsForAnswer', { id: shortQuestion(wait.question) });
  if (wait?.piece) return say('afterPiece', { id: wait.piece });
  if (wait?.day) return say('afterDay', { day: day(wait.day) });
  return say('waiting');
}
export function recordedWords(work: Work, row: Registered, say: Say, wide = true) {
  if (row.quiet) return [say('quietDays', { time: say('days', { count: daysBetween(row.at, work.at) }) })];
  if (row.place === 'next') return [say('placeNumber', { n: row.order }), queued(work, row, say)];
  if (row.place === 'waiting') return [waiting(row, say)];
  if (row.place === 'paused' && row.until) {
    const [month, date] = day(row.until).split('/');
    return [say(wide ? 'pauseUntil' : 'pauseDate', { month, date })];
  }
  return undefined;
}

// see docs/adr/0034-the-de-panel-asks-him-again-later.md
import type { Rest } from '../../shared/resting.ts';
import { settling, sameWords, type Given } from '../../shared/answer.ts';
import { isAway, type Question, type Step, type Work } from '../../shared/work.ts';

// Whether the record on the board is this answer: noted by the agent it was sent to, after it went out, with the option
// he chose and the same words. A record that says it in other words is no receipt.
function holds({ answer, by }: Question, { choice, said, words, to, due, unsure }: Given) {
  if (!answer || unsure || answer.by !== (to ?? by) || !(Date.parse(answer.at) >= due)) return false;
  if (choice === null) return sameWords(answer.words, said);
  return answer.choice === choice && (!words || sameWords(answer.words, words));
}

// Whether what he sent named no option while the records still have the question open. It may have been a question of his
// own, so the question stays among those that wait for him: `going` while it is on its way, `asking` while the agent seems
// to be at it, `back` from then on.
export const isBack = ({ waits, answer }: Question, given?: Pick<Given, 'choice' | 'kind'>) =>
  waits && !answer && given?.choice === null && given.kind !== 'answer';

// How far an answer got: Progress alone can say that the agent has it, by holding a record of it.
// `taking`: he pressed, and the host has not said yet that it holds the answer. `unheard`: its reply got lost. `otherwise`: it went out, and the board
// holds another one.
export type Reach =
  | ('open' | 'taking' | 'unheard' | 'held' | 'sent' | 'received' | 'otherwise' | 'nobody' | 'before' | 'failed')
  | ('going' | 'asking' | 'back');
// An option that the host kept back, because the question seemed over, is his to give again once that is open after all.
// `there`: whether the one it is for can still be reached. `atWork`: whether that one is still busy with it.
export function reachOf(question: Question, given: Given | undefined, there: boolean, atWork = false): Reach {
  if (!given) return 'open';
  const { state, unsure } = given;
  if (given.kind === 'ask') return askReach(given, there, atWork);
  if (given.from && given.linked && !question.answer) return 'back';
  const kept = state === 'closed' && question.waits && !question.answer;
  if (kept) return 'back';
  if (state === 'held' || state === 'failed' || !isBack(question, given)) return asAnswer(question, given, there);
  if (state === 'sending') return 'going';
  return state === 'sent' && !unsure && there && atWork ? 'asking' : 'back';
}
function asAnswer(question: Question, given: Given, there: boolean): Reach {
  const { state } = given;
  if (state === 'held') return 'held';
  if (state === 'sending') return 'sent';
  if (state === 'sent' && question.answer) return holds(question, given) ? 'received' : 'otherwise';
  if (state === 'gone' && given.from) return 'nobody';
  if (state === 'closed' || question.answer) return 'before';
  if (state === 'failed') return 'failed';
  return state === 'sent' && (there || given.unsure) ? 'sent' : 'nobody';
}

// Whether the one it is for is there, as far as anybody knows.
export const isHeard = ({ boards }: Work, question: Question, given?: Given) => !isAway(boards, question, given?.to);
export const reachIn = (work: Work, question: Question, given?: Given, atWork = false) =>
  reachOf(question, given, isHeard(work, question, given), atWork);

type Unknown = 'taking' | 'unheard';
export type Noted = Unknown | 'going' | 'asking';
export const isUnknown = (reach: Reach): reach is Unknown => reach === 'taking' || reach === 'unheard';
export const isNoted = (reach: Reach): reach is Noted => isUnknown(reach) || reach === 'going' || reach === 'asking';
// Whether nothing went wrong with it so far.
export const isMoving = ({ state, unsure }: Given) => !unsure && ['held', 'sending', 'sent'].includes(state);
export const isAnswered = (reach: Reach) => !['open', 'failed', 'back'].includes(reach);
// How a question stands, for every part that asks whether it still waits for him. `open`: his to answer. `unsure`: his
// too, but he sent an option and nobody knows whether it arrived, so nothing can be sent. `noted`: it moves without him.
// `held`: he can take his answer back. `told`: his answer went out. `over`: the board no longer has it open.
// `putOff`: the choice can be undone. `rests`: listed separately until its deadline.
type Standing = 'open' | 'unsure' | 'noted' | 'held' | 'told' | 'over' | 'putOff' | 'rests';
export function standingOf(
  { waits }: Question,
  { given, reach, rest, paused }: { given?: Given; reach: Reach; rest: Rest | undefined; paused?: boolean },
): Standing {
  if (!waits) return paused ? 'unsure' : 'over';
  if (isNoted(reach)) return 'noted';
  if (reach === 'held') return 'held';
  if (reach === 'sent' && given?.unsure) return 'unsure';
  if (isAnswered(reach) && reach !== 'nobody') return 'told';
  return rest && rest.state !== 'back' ? rest.state : 'open';
}
// Whether it stands in the lists, and in their numbers.
export const isListed = (standing: Standing) => standing !== 'told' && standing !== 'over' && standing !== 'rests';
export const isHis = (standing: Standing) => standing === 'open' || standing === 'unsure';
// What stands over his answer: that he sent it neither while the host has it nor when nobody was there to get it. One that
// went out was sent, also when the one it went to is gone since.
export function headOf({ state, choice }: Given) {
  if (state === 'gone') return 'nobodyHas';
  if (state !== 'held' && state !== 'sending') return 'youSent';
  return choice === null ? 'youWrote' : 'yourAnswer';
}
// Whether a question's pop-up is about his answer: he can give one, or one from here is on its way. `going`: it stands
// among those he goes through now, so how far his answer got comes before the record of it.
export const isOpen = ({ waits, answer }: Question, reach: Reach, going: boolean) =>
  waits || (isAnswered(reach) && (going || !answer));

const onItsWay: Reach[] = ['held', 'sent'];
// What a waiting step's agent has to go on with: the first of its questions, once he has answered every one of them.
export const takenUp = <Row extends { reach: Reach; given?: Given }>(
  state: Step['state'],
  asked: Row[],
): Row | undefined =>
  state === 'waiting' && asked.every(({ reach, given }) => given?.kind !== 'ask' && onItsWay.includes(reach))
    ? asked[0]
    : undefined;

// The agent list may still say idle while the host starts the turn.
export const awaitingReply = (running: boolean, left: number) => running || left > -settling;
function askReach({ state, linked, unsure }: Given, there: boolean, running: boolean): Reach {
  if (state === 'held' || state === 'failed') return state;
  if (state === 'gone' || state === 'closed' || linked || unsure || !there) return 'back';
  return state === 'sending' ? 'going' : running ? 'asking' : 'back';
}

export function lateReply(last: Given, history: Given[]) {
  if (last.kind !== 'ask' || last.linked || last.state !== 'sent') return;
  return history.find(
    row =>
      row.kind === 'ask' &&
      row.linked &&
      Date.parse(row.at) < Date.parse(last.at) &&
      Date.parse(row.linked.at) >= Date.parse(last.at),
  );
}

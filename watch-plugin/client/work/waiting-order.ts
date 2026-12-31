import type { Question } from '../../shared/work.ts';
import type { Halt } from './halts.ts';
import type { Piece } from './view.ts';

export type WaitTarget = Question | { key: string; stop: Halt };
type Timed = { since: string; piece?: Piece; late?: number };
type Priority = Timed & { question?: Question };
export function compareWait(a: Priority, b: Priority) {
  return (
    Number(!!b.piece) - Number(!!a.piece) ||
    (a.late ?? 0) - (b.late ?? 0) ||
    (b.question?.holds?.length ?? 0) - (a.question?.holds?.length ?? 0) ||
    Date.parse(a.since) - Date.parse(b.since) ||
    Number(!!a.question) - Number(!!b.question)
  );
}
type Item = Timed & { key: string } & ({ stop: Halt } | { question: Question });

// A step can wait while the rest of its piece carries on. An explicit wait in the register
// identifies the question even on a piece with no steps.
export function stopsPiece(piece: Piece, q: Question) {
  const record = piece.unit.record;
  if (record?.place === 'waiting') {
    const wait = record.wait;
    return wait?.question === q.key && (!wait.asked || wait.asked === q.asked);
  }
  if (record && record.place !== 'doing') return false;
  return (
    ['his', 'lost', 'noting', 'told'].includes(piece.state) &&
    piece.steps.some(s => s.state === 'waiting' && s.questions.includes(q.key))
  );
}

export function waitingItems(
  questions: Question[],
  agents: Halt[],
  pieces: Piece[],
  sent = new Set<string>(),
  late?: Map<string, number>,
  previous?: string[],
) {
  const items: Item[] = [];
  const links = new Map<string, string[]>();
  for (const question of questions) {
    const stopped = pieces.filter(p => stopsPiece(p, question));
    if (stopped.length)
      links.set(
        question.key,
        stopped.map(p => p.unit.id),
      );
    items.push({
      key: question.key,
      question,
      since: question.asked,
      piece: stopped[0],
      late: late?.get(question.key),
    });
  }
  // Insert agent stops without moving questions out of their round, including during undo.
  for (const stop of agents) {
    const piece = pieces.find(p => p.unit.id === stop.unit?.id && p.state === 'halted');
    const row = { key: stop.id, stop, since: stop.since, piece };
    let at = items.length;
    while (at && compareWait(row, items[at - 1]) < 0) at--;
    items.splice(at, 0, row);
  }
  if (previous?.length) {
    const rank = new Map(previous.map((key, i) => [key, i]));
    items.sort((a, b) => (rank.get(a.key) ?? previous.length) - (rank.get(b.key) ?? previous.length));
  }
  return { items, targets: targetsOf(items, links, sent), links };
}

function targetsOf(items: Item[], links: Map<string, string[]>, sent: Set<string>) {
  const targets = new Map<string, WaitTarget>();
  const first = (id: string, target: WaitTarget) => {
    if (!targets.has(id)) targets.set(id, target);
  };
  for (const item of items) {
    if (!item.piece) continue;
    if ('stop' in item) first(item.piece.unit.id, { key: item.key, stop: item.stop });
    else if (!sent.has(item.key)) for (const id of links.get(item.key) ?? []) first(id, item.question);
  }
  return targets;
}

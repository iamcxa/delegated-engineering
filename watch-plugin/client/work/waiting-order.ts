import type { Question } from '../../shared/work.ts';
import type { Halt } from './halts.ts';
import type { Piece } from './view.ts';

export type WaitTarget = Question | { key: string; stop: Halt };
type Item = { key: string; since: string; piece?: Piece } & ({ stop: Halt } | { question: Question });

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

export function waitingItems(questions: Question[], agents: Halt[], pieces: Piece[], sent = new Set<string>()) {
  const items: Item[] = [];
  const links = new Map<string, string[]>();
  for (const question of questions) {
    const stopped = pieces.filter(p => stopsPiece(p, question));
    if (stopped.length)
      links.set(
        question.key,
        stopped.map(p => p.unit.id),
      );
    items.push({ key: question.key, question, since: question.asked, piece: stopped[0] });
  }
  // Insert agent stops without moving questions out of their round, including during undo.
  for (const stop of agents) {
    const piece = pieces.find(p => p.unit.id === stop.unit?.id && p.state === 'halted');
    const at = items.findIndex(item => {
      if (!!piece !== !!item.piece) return !!piece;
      const age = Date.parse(item.since) - Date.parse(stop.since);
      return age > 0 || (age === 0 && 'question' in item);
    });
    items.splice(at < 0 ? items.length : at, 0, { key: stop.id, stop, since: stop.since, piece });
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

import type { Question } from '../../shared/work.ts';
import type { Halt } from './halts.ts';
import type { Piece } from './view.ts';

type Item = { key: string; since: string; piece?: Piece } & ({ stop: Halt } | { question: Question });

// A step can wait while the rest of its piece carries on. An explicit wait in the register
// identifies the question even on a piece with no steps.
function matches(piece: Piece, q: Question) {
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

export function waitingOrder(questions: Question[], agents: Halt[], pieces: Piece[], sent = new Set<string>()) {
  const items: Item[] = [];
  const targets = new Map<string, Question>();
  const links = new Map<string, string[]>();
  for (const stop of agents) {
    const piece = pieces.find(p => p.unit.id === stop.unit?.id && p.state === 'halted');
    items.push({ key: stop.id, stop, since: stop.since, piece });
  }
  for (const question of questions) {
    const stopped = pieces.filter(p => matches(p, question));
    if (stopped.length)
      links.set(
        question.key,
        stopped.map(p => p.unit.id),
      );
    for (const { unit } of stopped) {
      if (sent.has(question.key)) continue;
      const first = targets.get(unit.id);
      if (!first || Date.parse(first.asked) > Date.parse(question.asked)) targets.set(unit.id, question);
    }
    items.push({ key: question.key, question, since: question.asked, piece: stopped[0] });
  }
  items.sort((a, b) => Number(!!b.piece) - Number(!!a.piece) || Date.parse(a.since) - Date.parse(b.since));
  return { items, targets, links };
}

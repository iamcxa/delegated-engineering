import type { FollowUp } from '../../shared/follow-up.ts';

// What he can do after his last follow-up: go on, send that one again, or only take his words along, because the agent
// is gone. Nothing while it is on its way.
export function nextMove(last?: Pick<FollowUp, 'state'>) {
  if (last && ['held', 'sending', 'waiting'].includes(last.state)) return undefined;
  if (last?.state === 'failed') return 'again';
  return last?.state === 'gone' ? 'copy' : 'goOn';
}

// A talk in one row: his last word and the answer to it, or how far it is.
export function newestOf(answer: string | null, rows: Pick<FollowUp, 'said' | 'state' | 'answer'>[]) {
  const last = rows.at(-1);
  return {
    said: last?.said,
    answer: last ? last.answer : answer,
    open: last && !last.answer ? last.state : undefined,
  };
}

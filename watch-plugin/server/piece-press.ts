import { holdFor } from '../shared/answer.ts';
import type { PieceMove, PendingPiece } from '../shared/work.ts';
import { reached, type Paseo } from './send-answer.ts';
import type { Caller, Sender } from './senders.ts';
import type { WorkCommand } from './work.ts';

export class PiecePress {
  private value?: PendingPiece;
  private timer?: ReturnType<typeof setTimeout>;
  read() {
    return this.value;
  }
  undo(expected = this.value) {
    if (!this.value || !expected || this.value.id !== expected.id || this.value.until !== expected.until) return;
    if (!this.value.until && this.value.why === undefined) return;
    clearTimeout(this.timer);
    this.value = undefined;
  }
  start(move: PieceMove, perform: (move: PieceMove) => Promise<string | null>) {
    if (this.value && this.value.why === undefined) return;
    this.value = { ...move, until: Date.now() + holdFor };
    this.timer = setTimeout(async () => {
      this.value = move;
      const why = await perform(move).catch(() => '');
      this.value = why === null ? undefined : { ...move, why };
    }, holdFor);
  }
}

export class PiecePresses {
  private presses = new Map<string, PiecePress>();
  of({ origin }: Caller, workspaceId: string) {
    const key = JSON.stringify([origin?.sessionId, workspaceId]);
    const press = this.presses.get(key) ?? new PiecePress();
    this.presses.set(key, press);
    return press;
  }
  stop() {
    for (const press of this.presses.values()) press.undo();
  }
}
async function refusal(work: WorkCommand, root: string, id: string) {
  const read = await work.fresh(root);
  const register = read.ok && read.data.register;
  if (!register || register.failed.length) return 'noChange';
  const place = register.pieces.find(row => row.id === id)?.place;
  if (place === 'done') return 'alreadyDone';
  return place && place !== 'next' ? 'noLongerNext' : 'noChange';
}

export function changePiece(work: WorkCommand, root: string, paseo: Paseo, send: Sender, closed: boolean) {
  return async (move: PieceMove) => {
    const { why } = await work.move(root, move);
    if (why) return refusal(work, root, move.id);
    if (why !== null || closed) return why;
    const { id, owner, act } = move;
    const text =
      act === 'first'
        ? `The user put ${id} first. Check de piece list for the new order and work on it first.`
        : `The user asked you to hand ${id} to a dedicated agent. Check de piece list and use de piece hand for the transfer.`;
    try {
      const agent = await reached(paseo, owner);
      if (!agent) return 'recorded';
      await send(agent, text);
      return null;
    } catch {
      return 'recorded';
    }
  };
}

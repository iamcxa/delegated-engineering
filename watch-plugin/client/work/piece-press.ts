import { holdFor } from '../../shared/answer.ts';
import type { PieceMove } from '../../shared/work.ts';

type Pending = PieceMove & { until?: number; why?: string };
// Keep a press alive across a page change, but do not replay it after the client restarts.
export class PiecePress {
  private value?: Pending;
  private timer?: ReturnType<typeof setTimeout>;
  private listeners = new Set<() => void>();
  read = () => this.value;
  hear = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private set(value?: Pending) {
    this.value = value;
    for (const listener of this.listeners) listener();
  }
  undo = () => {
    if (!this.value?.until && this.value && this.value.why === undefined) return;
    clearTimeout(this.timer);
    this.set();
  };
  start(move: PieceMove, send: (m: PieceMove) => Promise<string | null>) {
    if (this.value && this.value.why === undefined) return;
    this.set({ ...move, until: Date.now() + holdFor });
    this.timer = setTimeout(async () => {
      this.set(move);
      const why = await send(move).catch(() => '');
      this.set(why === null ? undefined : { ...move, why });
    }, holdFor);
  }
}

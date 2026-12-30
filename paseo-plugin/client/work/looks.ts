import { useEffect } from 'react';

// Which steps were done when he last looked at a piece of work, for as long as the pane is loaded; nothing of it is
// stored. A look begins when the piece comes into sight or he comes back to the window, and ends when it goes or he
// leaves. The first one has nothing to compare with.
export class Looks {
  private pieces = new Map<string, { before: string[]; now: string[]; left?: string[]; open: number }>();

  // The steps done since the look before this one, in their order.
  since(piece: string, done: string[]) {
    const known = this.pieces.get(piece) ?? { before: done, now: done, open: 0 };
    known.now = done;
    this.pieces.set(piece, known);
    return done.filter(step => !known.before.includes(step));
  }

  // The same piece may stand on the page and in a pop-up over it: that is one look.
  begin(piece: string) {
    const known = this.pieces.get(piece);
    if (!known) return;
    if (known.open === 0 && known.left) Object.assign(known, { before: known.left, left: undefined });
    known.open += 1;
  }

  end(piece: string) {
    const known = this.pieces.get(piece);
    if (!known) return;
    known.open = Math.max(0, known.open - 1);
    if (known.open === 0) known.left = known.now;
  }
}

type Page = { addEventListener?: Listening; removeEventListener?: Listening };
type Listening = (name: string, then: () => void) => void;
const looks = new Looks();
export function useSince(piece: string, done: string[]) {
  const since = looks.since(piece, done);
  useEffect(() => {
    let here = false;
    const come = () => {
      if (!here) looks.begin(piece);
      here = true;
    };
    const go = () => {
      if (here) looks.end(piece);
      here = false;
    };
    come();
    const page = globalThis as Page;
    page.addEventListener?.('focus', come);
    page.addEventListener?.('blur', go);
    return () => {
      go();
      page.removeEventListener?.('focus', come);
      page.removeEventListener?.('blur', go);
    };
  }, [piece]);
  return since;
}

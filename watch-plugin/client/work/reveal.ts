import type { Say } from './words.ts';

export function stopWords(say: Say, why: string, here: boolean, name: string) {
  const allow = why === 'permission' && here;
  const short = say(allow ? 'goAllow' : 'goToShort');
  return { allow, short, word: allow ? short : say('goTo', { name }) };
}
type End = { scrollIntoView: (options: { block: 'end' }) => void; style: { scrollMarginBottom: string } };
const ends = new Map<string, End>();
type Request = { id: string; expires: number; switching: boolean };
let pending: Request | undefined;

function take(id: string) {
  const request = pending;
  if (!request || request.id !== id || !ends.has(id)) return;
  const show = () => {
    if (pending !== request) return;
    const end = ends.get(id);
    if (!end) return;
    pending = undefined;
    if (Date.now() > request.expires) return;
    // The host puts its permission cards immediately below our footer.
    end.style.scrollMarginBottom = '100vh';
    end.scrollIntoView({ block: 'end' });
  };
  // On a tab change the host restores the chat's previous position after mount.
  if (request.switching) setTimeout(show, 350);
  else show();
}
export function revealPermission(id: string, switching = false) {
  pending = { id, switching, expires: Date.now() + 4000 };
  take(id);
}
export function mountEnd(id: string, end: End) {
  ends.set(id, end);
  take(id);
  return () => {
    if (ends.get(id) === end) ends.delete(id);
  };
}

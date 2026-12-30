// Watch be919b7c3b09679d549423b2d8a3fa5e9999e1b2:
// client/work/reach.ts (standingOf/isHis) and server/parent-stops.ts (permission deadline).
// Fleet reads Progress events and permission snapshots; it holds no answer or rest state.
type Reach = 'open' | 'taking' | 'unheard' | 'held' | 'sent' | 'received' |
  'otherwise' | 'nobody' | 'before' | 'failed' | 'going' | 'asking' | 'back';

export function standingOf(
  { waits }: { waits: boolean },
  { given, reach, rest }: {
    given?: { unsure?: boolean };
    reach: Reach;
    rest?: { state: 'back' | 'putOff' | 'rests' };
  },
) {
  if (!waits) return 'over';
  if (['taking', 'unheard', 'going', 'asking'].includes(reach)) return 'noted';
  if (reach === 'held') return 'held';
  if (reach === 'sent' && given?.unsure) return 'unsure';
  if (!['open', 'failed', 'back', 'nobody'].includes(reach)) return 'told';
  return rest && rest.state !== 'back' ? rest.state : 'open';
}

export const isHis = (standing: ReturnType<typeof standingOf>) =>
  standing === 'open' || standing === 'unsure';

export function permissionIsHis(parentId: string | undefined, since: string | null, now: number) {
  return !parentId || (since !== null && now >= Date.parse(since) + 13 * 60_000);
}

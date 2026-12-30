import { useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { View } from 'react-native';
import { pieceMove, type PieceMove, type Registered, type Work } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { PiecePress } from './piece-press.ts';
import { useScreen, Words } from './parts.tsx';
import type { Say } from './words.ts';

const hosts = new Map<string, PiecePress>();
export function usePieceChanges(host: string, workspaceId: string) {
  const send = useRpc(pieceMove);
  const client = useQueryClient();
  const press = hosts.get(host) ?? new PiecePress();
  hosts.set(host, press);
  const current = useSyncExternalStore(press.hear, press.read, press.read);
  const act = (row: Registered, action: PieceMove['act']) => {
    if (!row.owner || row.legacy) return;
    press.start({ workspaceId, id: row.id, owner: row.owner, act: action }, async move => {
      try {
        return (await send(move)).why;
      } finally {
        await client.invalidateQueries({ queryKey: ['work', host] });
      }
    });
  };
  return { current, act, undo: press.undo };
}
export type Changes = ReturnType<typeof usePieceChanges>;

function pendingText(work: Work, move: PieceMove, say: Say) {
  if (move.act === 'request') return say('heldRequest');
  const running = work.register?.pieces.filter(r => r.owner === move.owner && r.place === 'doing' && !r.quiet) ?? [];
  const last = running.find(r => r.order === 2);
  return running.length === 2 && last && !last.legacy ? say('heldSwap', { id: last.id }) : say('heldFirst');
}

export function usePendingPiece() {
  const { work, changes, say } = useScreen();
  return (row: Registered) => {
    const now = changes?.current;
    if (!now || now.id !== row.id || now.why !== undefined) return;
    return now.until ? pendingText(work, now, say) : say('taking');
  };
}
export function Refusal() {
  const { changes, say } = useScreen();
  const move = changes?.current;
  if (!changes || !move || move.why === undefined) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 }}>
      <Words tone="danger" as="note" style={{ flex: 1 }}>
        {move.id} · {move.why || say('moveFailed')}
      </Words>
      <IconButton
        act="close"
        short={say('close')}
        word={say('close')}
        testID="work-dismiss-piece"
        onPress={changes.undo}
      />
    </View>
  );
}
export function canMove(work: Work, row: Registered) {
  if (row.legacy || !row.owner || row.place === 'done' || row.requested || work.register?.failed.length) return false;
  return row.place === 'next' || (work.boards.agents_read && !work.boards.agents[row.owner]);
}
export function PieceControls({ row }: { row: Registered }) {
  const { changes, say, work } = useScreen();
  if (!changes || !canMove(work, row)) return null;
  const { act, current, undo } = changes;
  const off = !!current && current.why === undefined;
  if (off && current.id === row.id)
    return current.until ? (
      <IconButton
        act="undo"
        look="row"
        testID="work-piece-undo"
        word={say('takeBack')}
        short={say('takeBack')}
        onPress={undo}
        until={current.until}
      />
    ) : null;
  const first = row.owner && work.boards.agents[row.owner] && row.place === 'next';
  return (
    <View style={{ flexDirection: 'row', gap: 4, alignItems: 'center' }}>
      {first && (
        <IconButton
          act="wake"
          look="small"
          off={off}
          testID={`work-first-${row.id}`}
          word={say('firstNamed', { id: row.id })}
          short={say('moveFirst')}
          onPress={() => act(row, 'first')}
        />
      )}
      <IconButton
        act="hand"
        look="small"
        off={off}
        testID={`work-request-${row.id}`}
        word={say('requestNamed', { id: row.id })}
        short={say('handOff')}
        onPress={() => act(row, 'request')}
      />
    </View>
  );
}

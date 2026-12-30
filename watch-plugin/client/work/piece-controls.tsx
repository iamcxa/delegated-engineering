import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { View } from 'react-native';
import {
  pieceMove,
  pieceState,
  type PendingPiece,
  type PieceMove,
  type Registered,
  type Work,
} from '../../shared/work.ts';
import { visibleId } from './record-words.ts';
import { IconButton } from './acts.tsx';

import { useScreen, Words } from './parts.tsx';
import type { Say } from './words.ts';

export function usePieceChanges(host: string, workspaceId: string) {
  const send = useRpc(pieceMove);
  const status = useRpc(pieceState);
  const client = useQueryClient();
  const queryKey = ['work-press', host, workspaceId];
  const [attempt, set] = useState<PendingPiece>();
  const refresh = () => client.invalidateQueries({ queryKey: ['work', host] });
  const query = useQuery({
    queryKey,
    networkMode: 'always',
    retry: false,
    queryFn: async () => {
      const state = await status({ workspaceId });
      const previous = client.getQueryData<PendingPiece | null>(queryKey);
      if (previous && previous.why === undefined && (!state || state.why !== undefined)) void refresh();
      return state;
    },
    refetchInterval: q => {
      const row = q.state.data;
      if (!row || row.why !== undefined) return false;
      return row.until ? Math.max(300, row.until - Date.now() + 100) : 600;
    },
  });
  const current = attempt ?? query.data;
  const perform = async (move: PendingPiece, undo = false) => {
    set(move);
    try {
      await client.cancelQueries({ queryKey });
      const result = undo ? await status({ workspaceId, undo: move }) : await send(move);
      client.setQueryData(queryKey, result);
      set(undefined);
    } catch {
      set({ ...move, until: undefined, why: '' });
    }
  };
  const act = (row: Registered, action: PieceMove['act']) => {
    if (row.owner && !row.legacy) void perform({ workspaceId, id: row.id, owner: row.owner, act: action });
  };
  const undo = () => {
    if (attempt) set(undefined);
    else if (current) void perform(current, true);
  };
  return { current, act, undo };
}
export type Changes = ReturnType<typeof usePieceChanges>;

function pendingText(work: Work, move: PieceMove, say: Say) {
  if (move.act === 'request') return say('heldRequest');
  const running = work.register?.pieces.filter(r => r.owner === move.owner && r.place === 'doing' && !r.quiet) ?? [];
  const last = running.find(r => r.order === 2);
  return running.length === 2 && last && !last.legacy
    ? say('heldSwap', { id: visibleId(work, last.id) })
    : say('heldFirst');
}

export function usePendingPiece() {
  const { work, changes, say } = useScreen();
  return (row: Registered) => {
    const now = changes?.current;
    if (!now || now.id !== row.id || now.why !== undefined) return;
    return now.until ? pendingText(work, now, say) : say('taking');
  };
}
function refusalText(work: Work, { id, why }: PendingPiece, say: Say) {
  const shown = visibleId(work, id);
  if (why === 'alreadyDone' || why === 'noLongerNext' || why === 'noChange') return say(why, { id: shown });
  return [shown, say(why === 'recorded' ? 'recordedUnconfirmed' : 'moveFailed')].join(' · ');
}
export function Refusal() {
  const { changes, say, work } = useScreen();
  const move = changes?.current;
  if (!changes || !move || move.why === undefined) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 }}>
      <Words tone="danger" as="note" style={{ flex: 1 }}>
        {refusalText(work, move, say)}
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
          look="end"
          off={off}
          testID={`work-first-${row.id}`}
          word={say('firstNamed', { id: row.id })}
          short={say('moveFirst')}
          onPress={() => act(row, 'first')}
        />
      )}
      <IconButton
        act="hand"
        look="end"
        off={off}
        testID={`work-request-${row.id}`}
        word={say('requestNamed', { id: row.id })}
        short={say('handOff')}
        onPress={() => act(row, 'request')}
      />
    </View>
  );
}

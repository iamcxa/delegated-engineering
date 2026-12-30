import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import {
  askWork,
  draftWork,
  locationKey,
  lookWork,
  missed,
  readWorkTalks,
  undoWork,
  type Aim,
  type Preview,
  type Round,
  type Rounds,
} from '../../shared/work-talks.ts';
import { leftBy, usePresses, useTyped } from './answering.tsx';
import { useAway } from './parts.tsx';

export function useWorkRounds(hostId: string, workspaceId: string) {
  const client = useQueryClient();
  const queryKey = ['work-rounds', hostId, workspaceId];
  const read = useRpc(readWorkTalks);
  const ask = useRpc(askWork);
  const look = useRpc(lookWork);
  const undo = useRpc(undoWork);
  const draft = useRpc(draftWork);
  const query = useQuery({
    queryKey,
    queryFn: () => read({ workspaceId }),
    refetchInterval: ({ state }) => {
      const rows = state.data?.rows;
      if (rows?.some(r => r.state === 'held' || r.state === 'sending')) return 1000;
      return rows?.some(r => !missed(r) && !r.reply) ? 4000 : 20_000;
    },
  });
  const take = (data: Rounds) => {
    void client.cancelQueries({ queryKey });
    client.setQueryData(queryKey, data);
  };
  const { typed, boxOf, type, forget, flush } = useTyped(async (key, text) => {
    const [board, run, piece, step] = JSON.parse(key);
    await draft({ workspaceId, where: { board, run, piece, step }, text });
    client.setQueryData<Rounds>(queryKey, data => data && { ...data, drafts: { ...data.drafts, [key]: text } });
  }, query.data?.drafts);
  useAway(flush);
  const { goingOf, lostOf, press } = usePresses<{ said: string }, Rounds>(
    query.data,
    ({ rows }, key) => rows.filter(r => locationKey(r.where) === key).at(-1)?.press,
  );
  const [seen, setSeen] = useState(new Set<string>());
  const mark = useCallback((id: string) => setSeen(old => (old.has(id) ? old : new Set(old).add(id))), []);
  return {
    ready: !!query.data,
    rows: query.data?.rows ?? [],
    boxOf,
    goingOf,
    lostOf,
    mark,
    fresh: (r: Round) => !!r.reply && !seen.has(r.press),
    unsaved: (key: string) => !!typed[key]?.failed,
    left: (r: Round) => leftBy(r.due, query.data?.now, query.dataUpdatedAt),
    send: (aim: Aim, preview: Preview, said: string) => {
      const key = locationKey(aim.where);
      forget(key);
      press(
        key,
        { said },
        {
          send: () => ask({ ...aim, ...preview, said }),
          look: () => look({ workspaceId, press: preview.press }),
          take,
          back: () => type(key, said),
        },
      );
    },
    undo: (press: string) => {
      void undo({ workspaceId, press }).then(take, () => query.refetch());
    },
  };
}

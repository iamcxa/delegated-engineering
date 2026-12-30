import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import {
  askWork,
  prepareWork,
  draftWork,
  locationKey,
  lookWork,
  missed,
  readWorkTalks,
  seenWork,
  undoWork,
  type Aim,
  type Preview,
  type Round,
  type Rounds,
} from '../../shared/work-talks.ts';
import { leftBy, usePresses, useTyped } from './answering.tsx';
import { useAway } from './parts.tsx';

// Refusal of a preset belongs to its button, independently of anything he typed in this box.
const pressKey = (key: string, preset?: boolean | string) => (preset ? `preset ${key}` : key);

export function useWorkRounds(hostId: string, workspaceId: string) {
  const client = useQueryClient();
  const queryKey = ['work-rounds', hostId, workspaceId];
  const read = useRpc(readWorkTalks);
  const seen = useRpc(seenWork);
  const ask = useRpc(askWork);
  const prepare = useRpc(prepareWork);
  const look = useRpc(lookWork);
  const undo = useRpc(undoWork);
  const draft = useRpc(draftWork);
  const query = useQuery({
    networkMode: 'always',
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
  const { goingOf, lostOf, press } = usePresses<{ said: string; preset: boolean }, Rounds>(
    query.data,
    ({ rows }, key) => rows.filter(r => pressKey(locationKey(r.where), r.preset) === key).at(-1)?.press,
  );
  const mark = useCallback(
    (press: string) => {
      void seen({ workspaceId, press }).then(
        saved => {
          if (!saved) return;
          const key = ['work-rounds', hostId, workspaceId];
          client.setQueryData<Rounds>(
            key,
            data =>
              data && {
                ...data,
                rows: data.rows.map(row => (row.press === press ? { ...row, seen: true as const } : row)),
              },
            { updatedAt: client.getQueryState(key)?.dataUpdatedAt },
          );
        },
        () => undefined,
      );
    },
    [client, hostId, workspaceId, seen],
  );
  return {
    ready: !!query.data,
    rows: query.data?.rows ?? [],
    boxOf,
    goingOf: (key: string) => goingOf(key) ?? goingOf(pressKey(key, true)),
    lostOf: (key: string, preset = false) => lostOf(pressKey(key, preset)),
    mark,
    fresh: (r: Round) => !!r.reply && !r.seen,
    unsaved: (key: string) => !!typed[key]?.failed,
    left: (r: Round) => leftBy(r.due, query.data?.now, query.dataUpdatedAt),
    send: (aim: Aim, preview: Preview | undefined, said: string) => {
      const key = locationKey(aim.where);
      const preset = !preview;
      if (!preset) forget(key);
      press(
        pressKey(key, preset),
        { said, preset },
        {
          send: async () => {
            preview ??= await prepare(aim);
            return ask({ ...aim, ...preview, said, preset: preset || undefined });
          },
          look: async () => {
            if (preview) return look({ workspaceId, press: preview.press });
            return { ...(await read({ workspaceId })), refused: true };
          },
          take,
          back: () => {
            if (!preset) type(key, said);
          },
        },
      );
    },
    undo: (press: string) => {
      void undo({ workspaceId, press }).then(take, () => query.refetch());
    },
  };
}

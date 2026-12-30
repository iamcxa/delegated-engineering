import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { boxOf } from '../../shared/answer.ts';
import { restEnd, restOf, restPut, restRead, type AllRests, type RestRow } from '../../shared/resting.ts';
import type { Question } from '../../shared/work.ts';
import { timed, type Timed } from './answering.tsx';

type Named = Pick<Question, 'key' | 'asked'>;

// Use one reading of the clock for the whole render. A timer wakes an idle screen, never decides what is due.
// After sleep even the first render before a new read accounts for the elapsed wall time.
export function clockOf(data?: Timed<AllRests>) {
  const now = data ? data.now + (Date.now() - data.since) : Date.now();
  const rows = new Map(data?.rows.map(row => [boxOf(row), row]));
  const left = (at: number) => at - now;
  const of = (question: Named) => {
    const row = rows.get(boxOf(question));
    return row && restOf(row, left);
  };
  const next = Math.min(...[...rows.values()].flatMap(({ until, due }) => [until, due ?? 0]).filter(at => at > now));
  return { now, left, of, next };
}

export function useResting(hostId: string, workspaceId: string) {
  const read = useRpc(restRead);
  const put = useRpc(restPut);
  const end = useRpc(restEnd);
  const client = useQueryClient();
  const queryKey = ['work-rest', hostId];
  const ask = () => timed(() => read({}));
  const query = useQuery({ queryKey, queryFn: ask, retry: false, refetchInterval: 5000 });
  const data = query.isError ? undefined : query.data;
  const clock = clockOf(data);
  const { next } = clock;
  const [, wake] = useState(0);
  const offset = data ? data.now - data.since : 0;
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => wake(n => n + 1), Math.min(2_147_483_647, next - offset - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [next, offset]);
  const [here, setHere] = useState<RestRow[]>([]);
  const [lost, setLost] = useState<{ name: string; begin: boolean }>();
  const change = async (row: RestRow, begin: boolean) => {
    const name = boxOf(row);
    const call = () => (begin ? put({ ...row, workspaceId }) : end(row));
    const reply = await timed(call).catch(() => undefined);
    const result = reply ?? (await ask().catch(() => undefined));
    if (result) {
      await client.cancelQueries({ queryKey });
      client.setQueryData<Timed<AllRests>>(queryKey, old => (old && old.since > result.since ? old : result));
    }
    const found = result?.rows.find(other => boxOf(other) === name);
    // A second page may have put it off first. A matching time on re-read recovers our undo after a lost reply.
    const ok = !!result && (begin ? !!found && found.until > result.now : found?.until !== row.until);
    setLost(ok ? undefined : { name, begin });
    if (ok && begin && found && (reply || found.until === row.until))
      setHere(before => [found, ...before.filter(other => boxOf(other) !== name)]);
    return ok;
  };
  return {
    ...clock,
    here,
    lost,
    put: ({ key, asked }: Named, until: number) => change({ key, asked, until }, true),
    end: ({ key, asked }: Named, until: number, due?: number) => change({ key, asked, until, due }, false),
  };
}

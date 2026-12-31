import { useEffect, useState } from 'react';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { boxOf, holdFor } from '../../shared/answer.ts';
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

type Failure = {
  id?: string;
  row: RestRow;
  name: string;
  word: 'restFailed' | 'undoRestFailed' | 'wakeFailed';
  hide: number;
};

// The pill and the question page share the failure in memory. Only the pill notice expires after five seconds.
function useFailure(hostId: string, clock: ReturnType<typeof clockOf>) {
  const client = useQueryClient();
  const queryKey = ['work-rest-failure', hostId];
  const { data } = useQuery<Failure | null>({ queryKey, queryFn: skipToken, initialData: null });
  const active = (failure: Failure) => {
    const rest = clock.of(failure.row);
    if (failure.word === 'restFailed') return !rest || rest.state === 'back';
    return rest?.until === failure.row.until && rest.state !== 'back';
  };
  const lost = data && active(data) ? data : undefined;
  const hide = lost?.word === 'undoRestFailed' && lost.hide > Date.now() ? lost.hide : undefined;
  const record = (row: RestRow, begin: boolean, ok: boolean, id?: string) => {
    const name = boxOf(row);
    const word = begin ? 'restFailed' : row.due === undefined ? 'wakeFailed' : 'undoRestFailed';
    client.setQueryData<Failure | null>(queryKey, old =>
      ok ? (old?.name === name ? null : old) : { name, row, word, id, hide: Date.now() + holdFor },
    );
  };
  const acknowledge = () => {
    if (lost?.word === 'undoRestFailed')
      client.setQueryData<Failure | null>(queryKey, old => (old === lost ? null : old));
  };
  return { lost, hide, record, acknowledge };
}

export function useResting(hostId: string, workspaceId: string) {
  const read = useRpc(restRead);
  const put = useRpc(restPut);
  const end = useRpc(restEnd);
  const client = useQueryClient();
  const queryKey = ['work-rest', hostId];
  const ask = () => timed(() => read({}));
  const query = useQuery({ networkMode: 'always', queryKey, queryFn: ask, retry: false, refetchInterval: 5000 });
  const data = query.isError ? undefined : query.data;
  const clock = clockOf(data);
  const { lost, hide, record, acknowledge } = useFailure(hostId, clock);
  const [, wake] = useState(0);
  const offset = data ? data.now - data.since : 0;
  const next = Math.min(clock.next, hide === undefined ? Infinity : hide + offset);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => wake(n => n + 1), Math.min(2_147_483_647, next - offset - Date.now() + 1));
    return () => clearTimeout(timer);
  }, [next, offset]);
  const [here, setHere] = useState<RestRow[]>([]);
  const change = async (row: RestRow, begin: boolean, id?: string) => {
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
    record(row, begin, ok, id);
    if (ok && begin && found && (reply || found.until === row.until))
      setHere(before => [found, ...before.filter(other => boxOf(other) !== name)]);
    return ok;
  };
  return {
    ...clock,
    failed: query.isError,
    loading: !data && !query.isError,
    here,
    lost,
    acknowledge,
    notice:
      hide && lost && here.some(row => boxOf(row) === lost.name && row.due === lost.row.due) ? lost.word : undefined,
    put: ({ key, asked }: Named, until: number) => change({ key, asked, until }, true),
    end: ({ key, asked, id }: Question, until: number, due?: number) => change({ key, asked, until, due }, false, id),
  };
}

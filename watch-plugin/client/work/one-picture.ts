import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { pictureRead } from '../../shared/picture.ts';
import type { Question } from '../../shared/work.ts';
import type { Attached } from './files.tsx';
import { useScreen } from './parts.tsx';

export type Picture = Attached & { size: { width: number; height: number } };
const addressOf = (bytes: Uint8Array) => {
  try {
    return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  } catch {
    return undefined;
  }
};
// One picture: read once while the question is open, then drawn wherever it stands.
export function usePicture(question: Question, index: number) {
  const { workspaceId } = useScreen();
  const { key, asked } = question;
  const read = useRpc(pictureRead);
  const { data, isError } = useQuery({
    networkMode: 'always',
    queryKey: ['work-picture', workspaceId, key, asked, index],
    queryFn: () => read({ workspaceId, key, asked, index }),
    ...{ staleTime: Number.POSITIVE_INFINITY, gcTime: 60_000, retry: 1 },
  });
  const [made, setMade] = useState<{ of: Uint8Array; source?: { uri: string } }>();
  useEffect(() => {
    if (!data) return;
    const uri = addressOf(data);
    setMade({ of: data, source: uri ? { uri } : undefined });
    return () => {
      if (uri) URL.revokeObjectURL(uri);
    };
  }, [data]);
  // Not the one before it, when another picture takes its place.
  const now = data && made?.of === data ? made : undefined;
  return { source: now?.source, bad: isError || (!!now && !now.source), spoil: () => data && setMade({ of: data }) };
}
export type Shown = ReturnType<typeof usePicture>;

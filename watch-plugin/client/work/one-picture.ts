import { useEffect, useState } from 'react';
import { Platform, type ImageErrorEvent } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { pictureRead } from '../../shared/picture.ts';
import type { Question } from '../../shared/work.ts';
import type { Attached } from './files.tsx';
import { useScreen } from './parts.tsx';

export type Picture = Attached & { size: { width: number; height: number } };
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
// Keep only one small block of characters at a time, even for a file at the limit.
function base64(bytes: Uint8Array) {
  const parts: string[] = [];
  const block: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const bits = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    block.push(
      alphabet[bits >> 18],
      alphabet[(bits >> 12) & 63],
      i + 1 < bytes.length ? alphabet[(bits >> 6) & 63] : '=',
      i + 2 < bytes.length ? alphabet[bits & 63] : '=',
    );
    if (block.length === 8192) {
      parts.push(block.join(''));
      block.length = 0;
    }
  }
  parts.push(block.join(''));
  return parts.join('');
}

// The server has checked the full signature. Share the encoding between thumbnail and viewer.
const formats: Record<number, string> = { 137: 'png', 255: 'jpeg', 71: 'gif', 82: 'webp' };
const addresses = new WeakMap<Uint8Array, string>();
function nativeAddress(bytes: Uint8Array) {
  const cached = addresses.get(bytes);
  if (cached) return cached;
  const type = formats[bytes[0]];
  if (!type) throw new Error('Unknown picture format');
  const uri = `data:image/${type};base64,${base64(bytes)}`;
  addresses.set(bytes, uri);
  return uri;
}

function failed(reason: unknown) {
  const message = reason instanceof Error ? reason.message : String(reason);
  const line = message
    .slice(0, 180)
    .split('data:image/', 1)[0]
    .replace(/[\r\n]+/g, ' ');
  console.warn(`Cannot show picture: ${line || 'Image decoder failed'}`);
}
const addressOf = (bytes: Uint8Array) => {
  try {
    if (Platform.OS !== 'web') return nativeAddress(bytes);
    return URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  } catch (error) {
    failed(error);
    return undefined;
  }
};
// One picture: read once while the question is open, then drawn wherever it stands.
export function usePicture(question: Question, index: number) {
  const { workspaceId } = useScreen();
  const { key, asked } = question;
  const read = useRpc(pictureRead);
  const { data, isError, error } = useQuery({
    networkMode: 'always',
    queryKey: ['work-picture', workspaceId, key, asked, index],
    queryFn: () => read({ workspaceId, key, asked, index }),
    ...{ staleTime: Number.POSITIVE_INFINITY, gcTime: 60_000, retry: 1 },
  });
  const [made, setMade] = useState<{ of: Uint8Array; source?: { uri: string } }>();
  useEffect(() => {
    if (error) failed(error);
  }, [error]);
  useEffect(() => {
    if (!data) return;
    const uri = addressOf(data);
    setMade({ of: data, source: uri ? { uri } : undefined });
    return () => {
      if (uri && Platform.OS === 'web') URL.revokeObjectURL(uri);
    };
  }, [data]);
  // Not the one before it, when another picture takes its place.
  const now = data && made?.of === data ? made : undefined;
  const spoil = (event: ImageErrorEvent) => {
    failed(event.nativeEvent?.error ?? '');
    if (data) setMade({ of: data });
  };
  return { source: now?.source, bad: isError || (!!now && !now.source), spoil };
}
export type Shown = ReturnType<typeof usePicture>;

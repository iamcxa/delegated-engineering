import type { QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import type { Box } from './answering.tsx';

const pending = new WeakMap<QueryClient, Map<string, object>>();

export function editsFor(client: QueryClient) {
  let edits = pending.get(client);
  if (!edits) {
    edits = new Map();
    pending.set(client, edits);
  }
  return edits;
}

const silent = () => () => {};

// Only the editor needs each character. Buttons and marks need the transition to or from empty.
export function useDraft(box?: Box) {
  return useSyncExternalStore(box?.subscribe ?? silent, () => box?.value ?? '');
}

export function useWritten(box?: Box) {
  return useSyncExternalStore(box?.subscribe ?? silent, () => !!box?.value.trim());
}

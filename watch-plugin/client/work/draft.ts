import { useSyncExternalStore } from 'react';
import type { Box } from './answering.tsx';

const silent = () => () => {};

// Only the editor needs each character. Buttons and marks need the transition to or from empty.
export function useDraft(box?: Box) {
  return useSyncExternalStore(box?.subscribe ?? silent, () => box?.value ?? '');
}

export function useWritten(box?: Box) {
  return useSyncExternalStore(box?.subscribe ?? silent, () => !!box?.value.trim());
}

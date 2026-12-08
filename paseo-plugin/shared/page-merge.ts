import type { CurrentWatch } from './recent.ts';

export function inProgress(current: CurrentWatch | undefined, waitId: string | undefined, eventTime: number): boolean {
  const wait = current?.wait;
  return current?.status === 'active' && wait?.id === waitId && !!wait?.registered_at && Date.parse(wait.registered_at) <= eventTime;
}

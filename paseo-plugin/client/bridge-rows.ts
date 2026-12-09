import type { WaitingUnknown } from '../shared/bridge';

export type UnknownNote = { testID: string; whyKey: `bridgeWaitingWhy_${WaitingUnknown['cause']}`; detail?: string };

export function unknownNote(unknown: WaitingUnknown | undefined, testID: string): UnknownNote | undefined {
  return unknown ? { testID, whyKey: `bridgeWaitingWhy_${unknown.cause}`, detail: unknown.detail } : undefined;
}

export const rowUnknownNote = (card: { slug: string; waitingUnknown?: WaitingUnknown }) => unknownNote(card.waitingUnknown, `bridge-waiting-unknown-${card.slug}`);
export const detailUnknownNote = (card: { waitingUnknown?: WaitingUnknown }) => unknownNote(card.waitingUnknown, 'bridge-detail-waiting-unknown');
export const sourceUnknownNote = (missing: { waiting?: WaitingUnknown }) => unknownNote(missing.waiting, 'bridge-source-waiting-unknown');

import type { CurrentWatch } from './recent.ts';

export type Identity = {
  id: string;
  host: string;
};

export type Recipient = Identity & {
  source: 'configured' | 'logged-and-configured';
};

export type WatchAction = 'ALERT' | 'WAIT' | 'LOOK' | 'UNWAIT' | 'STOP' | 'ACK' | 'SEND-FAILED' | 'RENEW' | 'CHANNEL';

export type Activity = {
  id: number;
  raw: string;
  message: string;
  time?: string;
  action?: WatchAction;
  condition?: string;
  watchId?: string;
  loggedWatchId?: string;
  arrow?: string;
  subject: Identity | null;
  registrar: Identity | null;
  registrarSeat?: true;
  recipient: Recipient | null;
  waitingOn: null;
  currentWatch?: CurrentWatch;
  waitId?: string;
  inProgress?: boolean;
};

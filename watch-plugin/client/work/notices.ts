import type { Work } from '../../shared/work.ts';
import { clock, timeOf } from './model.ts';
import type { Screen } from './parts.tsx';
import type { Say } from './words.ts';

export function historyStatus({ pending, historyFailed }: Screen) {
  if (historyFailed !== undefined) return 'cannotRead';
  if (pending === 'work') return 'reading';
}

function boardNotice(work: Work, say: Say, old: boolean) {
  if (old) return say('oldSince', { time: timeOf(work.at) });
  const names = (work.issues ?? []).flatMap(item => (item.kind === 'board' ? [item.name] : []));
  if (work.register?.failed.length || work.issues?.some(i => i.kind === 'register')) names.push(say('registerName'));
  if (names.length) return say('unreadableRecords', { count: names.length, names: names.join(say('listSeparator')) });
  if (!work.boards.agents_read) return say('agentsUnread');
  if (work.failed.length && !work.issues?.length) return say('partialRead');
}

export function noticeOf(work: Work, say: Say, old: boolean, historyFailed?: string | null) {
  const boards = boardNotice(work, say, old);
  if (historyFailed === undefined) return boards;
  const history = historyFailed ? say('historyLastRead', { time: clock(historyFailed) }) : say('historyUnread');
  return boards ? `${boards}\n${history}` : history;
}

export function skippedLines(work: Work, say: Say) {
  return (work.issues ?? []).flatMap(item => (item.kind === 'lines' ? [say('linesSkipped', item)] : []));
}

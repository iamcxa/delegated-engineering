import type { CardRecord, Listed, Shown } from '../shared/card.ts';

export type Layout = {
  focusedTabId: string | null;
  tabs: readonly { id: string; panelId: string; params: Readonly<Record<string, string | number | undefined>> }[];
};

// The agent whose chat is the tab in view; null while another kind of tab is.
export function focusedAgent(layout: Layout) {
  const tab = layout.tabs.find(item => item.id === layout.focusedTabId);
  return tab?.panelId === 'paseo/agent' && tab.params.agentId !== undefined ? String(tab.params.agentId) : null;
}

const settled = (status: string) => status === 'done' || status === 'skipped';

export function summary(record: Shown) {
  const counted = record.tickets.filter(ticket => ticket.status !== 'skipped');
  return {
    name: record.card.name ?? record.card.id,
    done: counted.filter(ticket => ticket.status === 'done').length,
    total: counted.length,
    skipped: record.tickets.length - counted.length,
    open: record.questions.filter(question => !question.answer),
    stuck: record.stuck,
    // A blocked ticket waiting on one that is not settled yet is waiting, which the record does not list as stuck.
    waiting: record.tickets.filter(ticket => ticket.status === 'blocked' && ticket.waitsFor !== undefined
      && record.tickets.some(other => other.id === ticket.waitsFor && !settled(other.status))),
  };
}

export type Read = { data?: CardRecord; isPending?: boolean; isError?: boolean };

// What the composer pill says for an agent: nothing with no card, and a stated text while the record is not there.
export function pill(read: Read): { label: string; title: string; ready: boolean } | null {
  if (read.isError || read.data?.state === 'unreadable') return { label: 'Blueprint ⚠ 讀不到', title: 'Blueprint：讀不到卡片', ready: false };
  if (!read.data) return read.isPending ? { label: 'Blueprint 讀取中…', title: 'Blueprint：讀取中', ready: false } : null;
  if (read.data.state !== 'record') return null;
  const { name, done, total, open, stuck } = summary(read.data.record);
  const marks = [`${done}/${total}`, open.length ? `?${open.length}` : '', stuck.length ? `▲${stuck.length}` : ''].filter(Boolean).join(' ');
  return { label: `${name} ${marks}`, title: name, ready: true };
}

export function matching(cards: readonly Listed[], search: string) {
  const needle = search.trim().toLowerCase();
  return needle ? cards.filter(card => card.text.toLowerCase().includes(needle) || card.id.toLowerCase().includes(needle)) : [...cards];
}

// The map as an outline: each card under each board that holds it, in the order the list came.
export function outline(cards: readonly Listed[]) {
  const known = new Set(cards.map(card => card.id));
  const rows: { card: Listed; depth: number }[] = [];
  const walk = (board: string | undefined, depth: number, above: readonly string[]) => {
    for (const card of cards) {
      const root = board === undefined && !card.parents.some(parent => known.has(parent));
      if (!(root || (board !== undefined && card.parents.includes(board))) || above.includes(card.id)) continue;
      rows.push({ card, depth });
      walk(card.id, depth + 1, [...above, card.id]);
    }
  };
  walk(undefined, 0, []);
  return rows;
}

export const STATUS: Record<string, string> = { not_started: '未開始', working: '進行中', blocked: '被擋', done: '完成', skipped: '略過' };
export const STUCK: Record<string, string> = { blocked: '被擋', overdue: '超時', flagged: '手動標記' };

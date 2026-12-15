import type { FlowRun } from '../shared/runs.ts';

export const RUNS_VIEW = ':runs';

export function spanWord(minutes: number) {
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60), rest = minutes % 60;
  if (days) return `${days} 天${hours ? ` ${hours} 小時` : ''}`;
  if (hours) return `${hours} 小時${rest ? ` ${rest} 分` : ''}`;
  return `${rest} 分`;
}

export function reasonWord(reason: FlowRun['reasons'][number], limit: number | null) {
  const span = reason.minutes === undefined ? '' : spanWord(reason.minutes);
  if (reason.code === 'gate') return '停在關卡，等你決定';
  if (reason.code === 'quiet') return `${span}沒有動靜${limit ? `（超過 ${limit} 分鐘就算卡住）` : ''}`;
  if (reason.code === 'notice-unsent') return `看守的提醒 ${span}了還沒送到`;
  return `提醒已送到 ${span}，沒有人處理`;
}

export function statusWord(run: FlowRun, limit: number | null) {
  if (run.stuck) return run.reasons.map(reason => reasonWord(reason, limit)).join('；');
  if (run.waiting) return '記著在等一件事';
  if (!run.started) return '還沒開始';
  return run.judged ? '進行中' : '進行中（看守沒有判斷）';
}

export function countsOf(runs: FlowRun[], workflow: string) {
  const counts: Record<string, { total: number; stuck: number }> = {};
  for (const run of runs) {
    if (run.workflow !== workflow) continue;
    const count = (counts[run.stage] ??= { total: 0, stuck: 0 });
    count.total += 1;
    if (run.stuck) count.stuck += 1;
  }
  return counts;
}

export const badgeWord = (count: { total: number; stuck: number } | undefined) =>
  !count ? '0 件' : count.stuck ? `卡住 ${count.stuck} · 共 ${count.total}` : `${count.total} 件`;

export const prWord = (run: FlowRun) => (run.pr
  ? `PR #${run.pr.number}${run.pr.state === 'merged' ? ' 已合併' : run.pr.state === 'closed' ? ' 已關閉' : run.pr.draft ? ' 草稿' : run.pr.state === 'open' ? ' 開著' : ''}`
  : run.pr_missing ? 'PR 讀不到' : '沒有 PR');

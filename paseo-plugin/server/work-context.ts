import { stageName, type Lone, type Purpose, type Step, type Work } from '../shared/work.ts';
import { locate, type Aim, type Round } from '../shared/work-talks.ts';
import { isAt, ahead } from '../shared/signers.ts';
import { workspaceOf } from '../shared/need.ts';
import { hasLeft } from './send-answer.ts';

export function recipient(work: Work, aim: Pick<Aim, 'where' | 'agent'>) {
  const found = locate(work, aim.where);
  if (found?.agent !== aim.agent || hasLeft(work.boards, aim.agent, workspaceOf(aim.where.board))) return;
  return found;
}

const states: Record<Step['state'], [string, string]> = {
  working: ['進行中', 'in progress'],
  done: ['做完', 'done'],
  stuck: ['卡住', 'stuck'],
  silent: ['沒有消息', 'no news'],
  waiting: ['等你回答', 'waiting for your answer'],
  paused: ['暫停', 'paused'],
  announced: ['等候', 'waiting'],
  queued: ['排隊中', 'queued'],
  todo: ['未開始', 'not started'],
  unfinished: ['未完成', 'unfinished'],
  skipped: ['跳過', 'skipped'],
};
function describe(stage: string, zh: boolean) {
  const key = stage === 'not_started' ? 'todo' : stage === 'blocked' ? 'stuck' : stage;
  if (Object.hasOwn(states, key)) return states[key as Step['state']][zh ? 0 : 1];
  return stageName(key, zh).replace(/[_-]/g, ' ');
}

function recent(row: Lone | Purpose | Step, steps: Step[], zh: boolean) {
  const moves = steps.flatMap(s =>
    s.line.map(move => ({
      at: move.at,
      text: [s.id, describe(move.stage, zh), ...move.notes.map(n => n.text)].join(' '),
    })),
  );
  return [...moves, ...row.activity, ...row.outputs.map(o => ({ at: o.at, text: o.title }))]
    .filter(e => e.text && Number.isFinite(Date.parse(e.at)))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 3);
}

function localClock(now: string, timeZone: string | undefined, zh: boolean) {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = (at: string) =>
    Object.fromEntries(format.formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
  const today = parts(now);
  return (at: string) => {
    const { year, month, day, hour, minute } = parts(at);
    const same = year === today.year && month === today.month && day === today.day;
    const date = same ? (zh ? '今天' : 'today') : `${month}/${day}`;
    return `${date} ${hour}:${minute}`;
  };
}

function nowOf(steps: Step[], zh: boolean, whole: boolean) {
  const current = steps.filter(isAt);
  const now = current.length ? current : ahead(steps).slice(0, 1);
  if (!now.length) now.push(...steps.slice(-1));
  return now
    .map(s => {
      const state = describe(s.state, zh);
      const stage = s.stage && describe(s.stage, zh);
      return [whole && s.id, state, stage !== state && stage, s.detail ?? s.note].filter(Boolean).join(' · ');
    })
    .join(zh ? '，' : ', ');
}

function shortened(question: string, answer: string, room: number, zh: boolean) {
  const cut = zh ? '回答已截短。' : 'Answer shortened.';
  const bytes = Math.max(0, room - Buffer.byteLength(question) - Buffer.byteLength(cut) - 2);
  // Streaming leaves a partial UTF-8 character out of the prefix.
  const prefix = new TextDecoder().decode(Buffer.from(answer).subarray(0, bytes), { stream: true });
  return `${question}\n${prefix}\n${cut}`;
}

function history(prior: Round[], zh: boolean) {
  const omitted = zh ? '更早的問答已省略。' : 'Older rounds omitted.';
  const label = zh ? '先前問過' : 'Previously asked';
  let left = 64 * 1024;
  const newest: string[] = [];
  for (let i = prior.length - 1; i >= 0; i--) {
    const { said, reply } = prior[i];
    const question = `${label} · ${said}`;
    const text = [question, reply?.answer].filter(Boolean).join('\n');
    const room = left - (i ? Buffer.byteLength(omitted) + 1 : 0);
    const length = Buffer.byteLength(text);
    if (length <= room) {
      newest.push(text);
      left -= length + 1;
      continue;
    }
    if (newest.length) return [omitted, ...newest.reverse()];
    newest.push(reply ? shortened(question, reply.answer, room, zh) : question);
    if (i) newest.push(omitted);
    break;
  }
  return newest.reverse();
}

const labels = {
  zh: { work: '工作', step: '步驟', now: '現在', owner: '負責', timeline: '時間軸', agent: '負責的代理' },
  en: { work: 'Work', step: 'Step', now: 'Now', owner: 'Owner', timeline: 'Timeline', agent: 'the agent in charge' },
};

export function enclosure(work: Work, aim: Aim, prior: Round[]) {
  const found = recipient(work, aim);
  if (!found) throw new Error('The recipient changed');
  const { row, step } = found;
  const zh = aim.language === 'zh';
  const label = labels[aim.language];
  const steps = step ? [step] : 'steps' in row ? row.steps : [row];
  const name =
    work.names[aim.agent] ?? work.boards.people[aim.agent]?.name ?? work.boards.agents[aim.agent]?.name ?? label.agent;
  const id = 'steps' in row ? '' : ` ${row.id}`;
  const whole = !step && 'steps' in row;
  const now = [whole && row.now?.text, nowOf(steps, zh, whole)].filter(Boolean).join(' · ');
  const clock = localClock(work.at, aim.timeZone, zh);
  const lines = [
    `${label.work}${id} · ${row.name ?? row.title}`,
    step && `${label.step} ${step.id} · ${step.name ?? step.title}`,
    now && `${label.now} · ${now}`,
    `${label.owner} · ${name}`,
    ...recent(step ?? row, steps, zh).map(e => `${label.timeline} ${clock(e.at)} · ${e.text}`),
    ...history(prior, zh),
  ];
  return lines.filter(Boolean).join('\n');
}

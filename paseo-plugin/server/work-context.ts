import type { Lone, Purpose, Step, Work } from '../shared/work.ts';
import { locate, type Aim, type Round } from '../shared/work-talks.ts';
import { workspaceOf } from '../shared/need.ts';
import { hasLeft } from './send-answer.ts';

export function recipient(work: Work, aim: Pick<Aim, 'where' | 'agent'>) {
  const found = locate(work, aim.where);
  if (found?.agent !== aim.agent || hasLeft(work.boards, aim.agent, workspaceOf(aim.where.board))) return;
  return found;
}

const stateNames: Record<Step['state'], string> = {
  working: '進行中',
  done: '做完',
  stuck: '卡住',
  silent: '沒有消息',
  waiting: '等你回答',
  paused: '暫停',
  announced: '等候',
  queued: '排隊中',
  todo: '未開始',
  unfinished: '未完成',
  skipped: '跳過',
};
function recent(row: Lone | Purpose | Step, steps: Step[]) {
  const moves = steps.flatMap(s =>
    s.line.map(move => ({ at: move.at, text: [s.id, move.stage, ...move.notes.map(n => n.text)].join(' ') })),
  );
  return [...moves, ...row.activity, ...row.outputs.map(o => ({ at: o.at, text: o.title }))]
    .filter(e => e.text)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 3);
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

export function enclosure(work: Work, aim: Aim, prior: Round[]) {
  const found = recipient(work, aim);
  if (!found) throw new Error('The recipient changed');
  const { row, step } = found;
  const zh = aim.language === 'zh';
  const steps = step ? [step] : 'steps' in row ? row.steps : [row];
  const name = work.boards.people[aim.agent]?.name ?? work.boards.agents[aim.agent]?.name ?? aim.agent.slice(0, 8);
  const label = 'steps' in row ? '' : ` ${row.id}`;
  const current = steps.filter(s => !['done', 'skipped'].includes(s.state));
  const now = current.length ? current : steps.slice(-1);
  const lines = [
    `${zh ? '工作' : 'Work'}${label} · ${row.name ?? row.title}`,
    step && `${zh ? '步驟' : 'Step'} ${step.id} · ${step.name ?? step.title}`,
    !step && 'steps' in row && row.now?.text,
    ...now.map(s =>
      [s.id, zh ? stateNames[s.state] : s.state === 'silent' ? 'no news' : s.state, s.stage, s.detail ?? s.note]
        .filter(Boolean)
        .join(' · '),
    ),
    `${zh ? '負責' : 'Owner'} · ${name}`,
    ...recent(step ?? row, steps).map(e => `${e.at} · ${e.text}`),
    ...history(prior, zh),
  ];
  return lines.filter(Boolean).join('\n');
}

import { setTimeout as wait } from 'node:timers/promises';
import type { AnswerTarget, Said } from '../shared/answer.ts';
import { hasReader, work, type Question, type Work } from '../shared/work.ts';
import type { Answer } from './answers.ts';
import { run } from './flow.ts';
import type { Need } from '../shared/need.ts';
import { stepInNeed } from './needs.ts';
type Tool = () => Promise<{ de: string } | { why: string }>;
type Part = 'boards' | 'work';
type Read = { ok: true; data: Work } | { ok: false; why: string };
const keep: Record<Part, number> = { boards: 10_000, work: 120_000 };
const empty = { purposes: [], tickets: [], questions: [], people: {} };

// Reads one project's work from `de fleet progress`. The boards are quick to read and change by the
// minute; the cards' history is slow and changes by the hour, so each part is kept for its own time.
export class WorkCommand {
  private tool: Tool;
  private kept = new Map<string, { until: number; read: Promise<Read> }>();
  private next = new Map<string, Promise<Read>>();

  constructor(tool: Tool) {
    this.tool = tool;
  }

  async read(root: string): Promise<Read> {
    const [boards, rest] = await Promise.all([this.part(root, 'boards'), this.part(root, 'work')]);
    if (!boards.ok) return boards;
    if (!rest.ok) return rest;
    const { outcomes, loose, failed } = rest.data;
    return { ok: true, data: { ...boards.data, outcomes, loose, failed: [...boards.data.failed, ...failed] } };
  }

  boards(root: string) {
    return this.part(root, 'boards');
  }

  forget(root: string) {
    this.kept.delete(`${root}\nboards`);
  }

  // The boards as they are now: a read that begins after this call. Calls that come together share it.
  fresh(root: string) {
    const found = this.next.get(root);
    if (found) return found;
    const going = this.kept.get(`${root}\nboards`)?.read;
    const next = Promise.all([going, wait(50)]).then(() => {
      this.next.delete(root);
      this.forget(root);
      return this.boards(root);
    });
    this.next.set(root, next);
    return next;
  }

  // The question as the board has it now, while it still waits for an answer.
  async openQuestion({ folder, key, asked }: AnswerTarget) {
    const read = await this.fresh(folder);
    if (!read.ok) throw new Error(read.why);
    return read.data.boards.questions.find(row => row.key === key && row.asked === asked && row.waits);
  }

  // The step with that need as the board has it now, while it still has it.
  async stillInNeed(root: string, need: Need) {
    const read = await this.fresh(root);
    if (!read.ok) throw new Error(read.why);
    return stepInNeed(read.data, need)?.step;
  }

  private part(root: string, part: Part) {
    const key = `${root}\n${part}`;
    const found = this.kept.get(key);
    if (found && found.until > Date.now()) return found.read;
    const read = this.command(root, part).catch(
      (error: unknown): Read => ({ ok: false, why: error instanceof Error ? error.message : String(error) }),
    );
    const entry = { until: Number.POSITIVE_INFINITY, read };
    this.kept.set(key, entry);
    void read.then(({ ok }) => {
      entry.until = ok ? Date.now() + keep[part] : 0;
    });
    return read;
  }

  private async command(root: string, part: Part): Promise<Read> {
    const tool = await this.tool();
    if (!('de' in tool)) return { ok: false, why: `the tool is not usable (${tool.why})` };
    const done = await run(tool.de, ['fleet', 'progress', '--json', '--only', part, '--root', root]);
    if (done.exit !== 0) return { ok: false, why: done.stderr.trim().split('\n').at(-1) ?? `exit ${done.exit}` };
    const raw = JSON.parse(done.stdout);
    return {
      ok: true,
      data: work.parse({ ...raw, outcomes: raw.outcomes ?? [], loose: raw.loose ?? [], boards: raw.boards ?? empty }),
    };
  }
}

// What the first view needs: every step, and the questions that wait, stand on one, are open on the screen or were
// answered from here (`also`).
export function forScreen(data: Work, also: string[] = []): Work {
  const { purposes, tickets } = data.boards;
  const steps = [...purposes.flatMap(entry => entry.steps), ...tickets];
  const tied = new Set([...also, ...steps.flatMap(step => step.questions)]);
  return {
    ...data,
    boards: {
      ...data.boards,
      questions: data.boards.questions.filter(entry => entry.waits || tied.has(entry.key)),
    },
  };
}

// What goes out for a question, taken from the board itself: the screen only names the question and his answer.
export function answerTo(
  data: Work,
  key: string,
  asked: string,
  answer: Said,
  to: string | null,
): { question: Question; target: AnswerTarget; answer: Answer } {
  const question = data.boards.questions.find(row => row.key === key && row.asked === asked);
  // The ID and the letter reach another agent as plain text, so they have to be what Progress makes them.
  if (!question || !/^Q\d+$/.test(question.id)) throw new Error('No such question on the boards');
  if (to !== null && !hasReader(data.boards.agents, question, to)) throw new Error('No such agent');
  const { id, title, folder, workspace } = question;
  const target = { key, id, title: title ?? question.question ?? id, folder, workspace, asked };
  if (!('choice' in answer)) return { question, target, answer: { said: answer.words, choice: null, words: null, to } };
  const { choice, words = null } = answer;
  const option = question.options.find(row => row.letter === choice);
  if (!option || !/^[A-Z]$/.test(choice)) throw new Error('No such option on this question');
  return { question, target, answer: { said: option.label ?? choice, choice, words, to } };
}

import { statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import type { AnswerTarget, Said } from '../shared/answer.ts';
import { hasReader, joined, work, type PieceMove, type Question, type Work } from '../shared/work.ts';
import type { Answer } from './answers.ts';
import { roster } from './roster.ts';
import type { Paseo } from './send-answer.ts';
import { run } from './de.ts';
export async function movePiece(de: string, root: string, { act, id, owner }: PieceMove, execute = run) {
  const env = { ...process.env, PASEO_AGENT_ID: owner, DE_WATCH_ACT: 'person' };
  const result = await execute(de, ['piece', act, id, '--json'], root, env);
  if (!result.exit) return null;
  const reason = result.stdout && JSON.parse(result.stdout).error;
  return typeof reason === 'string' ? reason : '';
}
type Tool = () => Promise<{ de: string } | { why: string }>;
type Part = 'boards' | 'work';
type Read = { ok: true; data: Work; root?: string } | { ok: false; why: string };
type ScreenRead = Read & { pending?: Part | 'refresh'; historyFailed?: string | null };
// Read anew no sooner than `keep` after the last time. Then only when something it was read from changed, or after
// `most`, because time passes too and the command does not name all that it looks at.
const keep: Record<Part, number> = { boards: 10_000, work: 120_000 };
const most: Record<Part, number> = { boards: 120_000, work: 900_000 };
const historyLimit = 15_000;
type Kept = { read: Promise<Read>; until: number; last: number; agents?: string; same?: () => boolean };

// How the files stand; undefined when one was written since `begun`, so that the command may have read it before that,
// and null when one cannot be looked at.
function standing(paths: string[], begun = Number.POSITIVE_INFINITY) {
  try {
    const found = paths.map(path => statSync(path, { throwIfNoEntry: false }));
    if (found.some(file => file && file.mtimeMs >= begun)) return undefined;
    return found.map(file => (file ? `${file.mtimeMs} ${file.size} ${file.mode}` : '')).join();
  } catch {
    return null;
  }
}
const empty = { purposes: [], tickets: [], questions: [], people: {} };

// Reads one project's work from `de fleet progress`. The boards are quick to read and change by the
// minute; the cards' history is slow and changes by the hour, so each part is kept for its own time.
export class WorkCommand {
  private tool: Tool;
  private kept = new Map<string, Kept>();
  // Expiring or removing a cached result cannot cancel the command that is producing it.
  private running = new Map<string, Promise<Read>>();
  private next = new Map<string, Promise<Read>>();
  private lastQuestions = new Map<string, Question[]>();
  private lastHistory = new Map<string, string>();

  private service?: Paseo['agents'];
  private settled = new Map<string, Work>();

  private records?: (root: string, data?: Work) => void;
  constructor(tool: Tool, service?: Paseo['agents'], records?: (root: string, data?: Work) => void) {
    this.records = records;
    this.tool = tool;
    this.service = service;
  }

  private start(root: string, agents?: string) {
    const start = Date.now();
    const timed = async (part: Part) => {
      const result = this.part(root, part, part === 'boards' ? agents : undefined, true);
      const current = () => this.kept.get(`${root}\n${part}`)?.read === result;
      return { read: await result, ms: Date.now() - start, current };
    };
    const boards = timed('boards');
    const history = timed('work');
    const full = Promise.all([boards, history]).then(([left, right]): ScreenRead => {
      console.info(`Watch read boards=${left.ms}ms work=${right.ms}ms`);
      if (!left.read.ok) return left.read;
      if (!right.read.ok) return { ...left.read, historyFailed: this.lastHistory.get(root) ?? null };
      const data = joined(left.read.data, right.read.data);
      if (
        left.current() &&
        right.current() &&
        !data.goals?.failed &&
        !data.failed.length &&
        data.boards.agents_read &&
        !data.register?.failed.length
      )
        this.settled.set(root, data);
      return { ok: true, data };
    });
    return { boards, history, full };
  }

  async open(root: string, agents?: string): Promise<ScreenRead> {
    const data = this.settled.get(root);
    if (data) return { ok: true, data, pending: 'refresh' };
    const { boards, history } = this.start(root, agents);
    const first = await Promise.race([
      boards.then(({ read }) => ({ ...read, pending: 'work' as const })),
      history.then(({ read }) => ({ ...read, pending: 'boards' as const })),
    ]);
    if (first.ok) return first;
    const other = await (first.pending === 'boards' ? boards : history);
    return { ...other.read, pending: first.pending === 'boards' ? 'work' : 'boards' };
  }

  async read(root: string, agents?: string, phase?: 'open' | 'refresh' | Part): Promise<ScreenRead> {
    if (phase === 'open') return this.open(root, agents);
    if (!phase || phase === 'refresh') return this.start(root, agents).full;
    const read = await this.part(root, phase, agents, true);
    return phase === 'work' && !read.ok ? { ...read, historyFailed: this.lastHistory.get(root) ?? null } : read;
  }

  boards(root: string) {
    return this.part(root, 'boards');
  }

  // Pictures can use the last successful board while its replacement is pending or failed.
  async questionForPicture(root: string, key: string, asked: string, index: number) {
    const matches = (row: Question) => row.key === key && row.asked === asked;
    const held = this.lastQuestions.get(root)?.find(matches);
    if (held?.files[index]) return held;
    const read = await this.fresh(root);
    return read.ok ? read.data.boards.questions.find(matches) : undefined;
  }

  async sameProject(root: string, other: string) {
    if (root === other) return true;
    const [page, owner] = await Promise.all([this.boards(root), this.boards(other)]);
    return page.ok && owner.ok && !!page.root && page.root === owner.root;
  }

  async link(root: string, agent: string, card: string, ownerRoot: string) {
    const tool = await this.tool();
    if ('why' in tool) return false;
    const env = { ...process.env, PASEO_AGENT_ID: agent };
    const result = await run(tool.de, ['bet', 'work', '--', card], root, env);
    if (result.exit) return false;
    await Promise.all(
      [...new Set([root, ownerRoot])].map(path => {
        this.settled.delete(path);
        const key = `${path}\nboards`;
        this.kept.delete(key);
        return this.running.get(key);
      }),
    );
    return true;
  }

  async move(root: string, input: PieceMove) {
    const tool = await this.tool();
    if ('why' in tool) throw new Error(tool.why);
    try {
      return { why: await movePiece(tool.de, root, input) };
    } finally {
      this.settled.clear();
      for (const key of this.kept.keys()) if (key.endsWith('\nboards')) this.kept.delete(key);
    }
  }

  // Has the next read look at once whether the boards changed.
  lookAgain(root: string) {
    const kept = this.kept.get(`${root}\nboards`);
    if (kept) kept.until = Math.min(kept.until, Date.now());
  }

  // The boards as they are now: a read that begins after this call. Calls that come together share it.
  fresh(root: string) {
    const found = this.next.get(root);
    if (found) return found;
    const going = this.running.get(`${root}\nboards`);
    const next = Promise.all([going, wait(50)]).then(() => {
      this.next.delete(root);
      this.kept.delete(`${root}\nboards`);
      return this.boards(root);
    });
    this.next.set(root, next);
    return next;
  }

  // The question as the board has it now, while it still waits for an answer.
  async openQuestion({ folder, key, asked }: AnswerTarget, changing = false) {
    const read = await this.fresh(folder);
    if (!read.ok) throw new Error(read.why);
    return read.data.boards.questions.find(
      row => row.key === key && row.asked === asked && (row.waits || (changing && !!row.answer)),
    );
  }

  // All callers share one deadline, including the second half of a split open.
  // The running entry keeps answering immediately until the command itself finishes.
  private waitForHistory(root: string, entry: Kept) {
    const command = entry.read;
    return new Promise<Read>(resolve => {
      const timer = setTimeout(() => {
        this.settled.delete(root);
        entry.read = command;
        resolve({ ok: false, why: '' });
      }, historyLimit);
      void command.then(read => {
        clearTimeout(timer);
        resolve(read);
      });
    });
  }

  private part(root: string, part: Part, agents?: string, display = false): Promise<Read> {
    const key = `${root}\n${part}`;
    const pending = this.running.get(key) ?? (part === 'boards' && this.next.get(root));
    if (pending) return pending;
    const now = Date.now();
    const found = this.kept.get(key);
    if (found && found.until > now) return found.read;
    if (found && found.last > now && found.agents === (agents ?? found.agents) && found.same?.()) {
      found.until = now + keep[part];
      if (part === 'work') this.lastHistory.set(root, new Date(now).toISOString());
      found.read = found.read.then(read =>
        read.ok ? { ...read, data: { ...read.data, at: new Date(now).toISOString() } } : read,
      );
      return found.read;
    }
    // Whether the next read may take this one too.
    let keeps = true;
    const entry: Kept = {
      ...{ until: Number.POSITIVE_INFINITY, last: now + most[part], agents: agents ?? found?.agents },
      read: this.command(root, part, display).then(
        ({ sources, ...read }) => {
          // Who is there may be known the next time.
          const whole = read.ok && (part === 'work' || read.data.boards.agents_read);
          const stood = sources && standing(sources, now);
          keeps =
            stood !== null &&
            read.ok &&
            !read.data.goals?.failed &&
            !read.data.failed.length &&
            !read.data.register?.failed.length;
          if (whole && keeps && sources && stood) entry.same = () => standing(sources) === stood;
          return read;
        },
        (error: unknown): Read => ({ ok: false, why: error instanceof Error ? error.message : String(error) }),
      ),
    };
    const command = entry.read;
    if (part === 'boards' && this.records) {
      void command.then(read => this.records?.(root, read.ok ? read.data : undefined));
    }
    if (part === 'work') entry.read = this.waitForHistory(root, entry);
    this.kept.set(key, entry);
    this.running.set(key, entry.read);
    void command.then(read => {
      this.running.delete(key);
      if (!read.ok || !keeps || (part === 'boards' && !read.data.boards.agents_read)) this.settled.delete(root);
      if (part === 'boards' && read.ok) this.lastQuestions.set(root, read.data.boards.questions);
      if (part === 'work' && read.ok && !read.data.failed.length) this.lastHistory.set(root, read.data.at);
      entry.until = read.ok && keeps ? Math.min(entry.until, Date.now() + keep[part]) : 0;
    });
    return entry.read;
  }

  private async command(root: string, part: Part, display = false): Promise<Read & { sources?: string[] }> {
    const agents = display && part === 'boards' && this.service ? roster(this.service) : undefined;
    const tool = await this.tool();
    if (!('de' in tool)) return { ok: false, why: `the tool is not usable (${tool.why})` };
    const args = ['fleet', 'progress', '--json', '--only', part, '--root', root];
    const env =
      part === 'boards' ? { ...process.env, DE_WATCH_BETS: '1', ...(agents && { DE_WATCH_ROSTER: '1' }) } : undefined;
    const done = await run(tool.de, args, undefined, env, agents);
    if (done.exit !== 0) return { ok: false, why: done.stderr.trim().split('\n').at(-1) ?? `exit ${done.exit}` };
    const raw = JSON.parse(done.stdout);
    return {
      ok: true,
      root: typeof raw.root === 'string' ? raw.root : undefined,
      sources: raw.sources,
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

type Poll = { session?: string; workspaceId: string; keys: string[]; token?: string; partial?: boolean };
export function screenReply(
  data: Work,
  { pending, historyFailed }: Pick<ScreenRead, 'pending' | 'historyFailed'>,
  poll: Poll,
) {
  if (
    poll.partial ||
    pending ||
    historyFailed !== undefined ||
    !data.boards.agents_read ||
    data.goals?.failed ||
    data.failed.length ||
    data.issues?.length ||
    data.register?.failed.length
  )
    return { work: data, why: null, pending, historyFailed };
  // Only the read time can advance without changing the copy on screen.
  const { session, workspaceId, keys } = poll;
  const payload = JSON.stringify([session, workspaceId, keys, { ...data, at: undefined }]);
  const token = createHash('sha256').update(payload).digest('base64url');
  return poll.token === token ? { token, checkedAt: data.at } : { token, work: data, why: null };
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

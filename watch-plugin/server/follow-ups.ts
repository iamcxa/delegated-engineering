import type { Sender } from './senders.ts';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { boxOf, given, idIn, sameWords, settling } from '../shared/answer.ts';
import type { Question } from '../shared/work.ts';
import type { Discussion, Talk } from '../shared/discussion.ts';
import { followed, type Followed, type FollowUp, type Threads } from '../shared/follow-up.ts';
import { Kept, type Deliver } from './answers.ts';
import { oneLine, tell, type Paseo } from './send-answer.ts';

// The entry the agent made of his follow-up. It stays with his words, because the record drops old entries.
const reply = z.object({
  id: z.string(),
  state: z.enum(['asking', 'answered', 'chat']),
  answer: z.string().nullable(),
});
const row = given.extend({ target: followed, reply: reply.optional() });
type Row = z.infer<typeof row>;

export const followText = ({ kind, last, ...first }: Followed, words: string) => {
  const { said, answer } = last ?? first;
  const [question, answered] = [JSON.stringify(oneLine(said)), JSON.stringify(oneLine(answer ?? '', 300))];
  const from =
    kind === 'talk' || last
      ? `He goes on from his earlier question ${question}${answer ? `, you answered ${answered}` : ''}.`
      : `He goes on from the question you asked him, ${question}${answer ? `; he answered ${answered}` : ''}.`;
  return `${words}\n\n(Sent from the DE panel. ${from})`;
};

export const sendFollowUp =
  (paseo: Paseo): Deliver<Followed> =>
  async (target, { said, press }, _had, send = tell) => {
    const agent = paseo.agents.ref(target.agent);
    // Paseo would open an archived agent again. One that moved to another workspace still gets it: what goes out quotes
    // only what that agent itself said or was told.
    if (!(await agent.refresh()) || agent.archivedAt) return 'gone';
    await send(agent, followText(target, said), false, false, press);
    return 'sent';
  };

const counts = ['asking', 'answered', 'chat'] as const;
type Counted = Talk & { state: (typeof counts)[number] };
const isCounted = (entry: Talk): entry is Counted => counts.some(state => state === entry.state);

// Which entry answers which follow-up. Only a pair that fits in no other way counts: an entry that could be the reply
// to two of them, or one of them with two such entries, is no reply yet. One that nobody knows went out gets none, and
// what could be its reply is not another's either.
function repliesOf(rows: Row[], entries: Talk[]): Map<Row, Counted> {
  const fits = rows.map(of => ({
    of,
    fit: entries
      .filter(isCounted)
      .filter(
        entry => entry.agent === of.target.agent && Date.parse(entry.asked) >= of.due && sameWords(of.said, entry.said),
      ),
  }));
  const alone = fits.filter(
    ({ of, fit }) => !of.unsure && fit.length === 1 && fits.filter(other => other.fit.includes(fit[0])).length === 1,
  );
  return new Map(alone.map(({ of, fit }) => [of, fit[0]]));
}

// The answer is there, and stays whatever becomes of its entry. Until then an agent may note other words in the same one.
const isFinal = ({ reply }: Row) => !!reply?.answer && reply.state !== 'asking';
const undelivered = (of: Row) => of.state === 'failed' || of.state === 'gone';

export class FollowUps extends Kept<Followed, Row> {
  constructor(path: string, deliver: Deliver<Followed>, now?: () => number) {
    super(path, row, deliver, now);
  }

  // It stays where it stands, with a way to send it again.
  protected lost() {}

  // Sent again, the one that went nowhere gives way to the new one.
  async rows(project?: string) {
    return this.file.given.filter(
      (of, at, all) =>
        of.target.project === project &&
        !(undelivered(of) && all.slice(at + 1).some(next => next.key === of.key && next.said === of.said)),
    );
  }

  // Whether one that went out has no answer yet, so the record is worth reading.
  async awaited() {
    return this.file.given.some(of => of.state === 'sent' && of.reply?.state !== 'answered');
  }

  // `waits`: whether the agent is still at work on the last one, so that another has to wait. Looking takes a while, and
  // counts only for what still stands after it.
  async ask(
    target: Followed,
    said: string,
    waits: (last: Row) => Promise<boolean> = async () => false,
    press?: string,
    send?: Sender,
  ) {
    const still = this.asItStood(target);
    const last = this.last(target);
    const waiting = !!last && (await waits(last));
    return this.give(target, { said }, () => !waiting, { press, still, send });
  }

  // Looks afresh in the record of one project for every reply that is not final, and keeps what it finds.
  async match(entries: Talk[], project?: string) {
    const rows = this.file.given.filter(of => project === undefined || of.target.project === project);
    const taken = new Set(rows.filter(isFinal).map(of => of.reply?.id));
    const open = rows.filter(of => of.state === 'sent' && !isFinal(of));
    const found = repliesOf(
      open,
      entries.filter(entry => !taken.has(entry.id)),
    );
    const news = open.flatMap(of => {
      const entry = found.get(of);
      const reply = entry && { id: entry.id, state: entry.state, answer: entry.answer };
      return isDeepStrictEqual(reply, of.reply) ? [] : [{ of, reply }];
    });
    if (!news.length) return;
    this.step(() => {
      for (const { of, reply } of news) of.reply = reply;
    });
  }
}

// `busy`: whether the agent is at work now.
async function standOf(of: Row, busy: (agent: string) => Promise<boolean>, now: number): Promise<FollowUp['state']> {
  if (of.state !== 'sent' && of.state !== 'closed') return of.state;
  if (of.unsure) return 'unsure';
  if (of.reply && of.reply.state !== 'asking') return of.reply.answer ? 'answered' : 'chat';
  return now - of.due < settling || (await busy(of.target.agent)) ? 'waiting' : 'unseen';
}

// The question an agent asked him, as something to go on from; nothing when no record names who asked.
export function askedAs(
  { by, asked, question, title, id, answer, options, ...row }: Question,
  project: string,
): Followed | undefined {
  const picked = options.find(({ letter }) => letter !== null && letter === answer?.choice)?.label;
  const said = [picked, answer?.words].filter(Boolean).join('. ') || (answer?.choice ?? null);
  return by
    ? {
        kind: 'question',
        key: boxOf({ ...row, asked }),
        project,
        agent: by,
        asked,
        said: question ?? title ?? id,
        answer: said,
      }
    : undefined;
}
// The entry of the record with this key, or the one the panel kept when the record dropped it.
export function talkedAs(key: string, project: string, entries: Talk[], rows: Row[]): Followed | undefined {
  const entry = entries.find(({ id }) => id === key);
  if (!entry) return rows.find(of => of.key === key)?.target;
  const { agent, asked, said, answer } = entry;
  return { kind: 'talk', key, project, agent, asked, said, answer };
}
// Where he goes on: the last of his follow-ups there that was answered, else the thing itself.
export function fromHere(target: Followed | undefined, rows: Row[]): Followed {
  if (!target) throw new Error('Nothing on record to go on from');
  const { last: _, ...first } = target;
  const before = rows.filter(of => of.key === target.key && of.reply?.answer).at(-1);
  return before?.reply?.answer ? { ...first, last: { said: before.said, answer: before.reply.answer } } : first;
}

// Whether an agent is at work now, asked once for each.
function busyIn(paseo: Paseo) {
  const asked = new Map<string, Promise<boolean>>();
  const look = async (id: string) => {
    const agent = paseo.agents.ref(id);
    return !!(await agent.refresh()) && !agent.archivedAt && ['initializing', 'running'].includes(agent.status ?? '');
  };
  return (id: string) => {
    const known = asked.get(id) ?? look(id).catch(() => false);
    asked.set(id, known);
    return known;
  };
}
export const waitsIn = (paseo: Paseo) => async (of: Row) =>
  (await standOf(of, busyIn(paseo), Date.now())) === 'waiting';

export async function threadsOf(
  kept: FollowUps,
  project: string | undefined,
  paseo: Paseo,
  now = Date.now(),
): Promise<Threads> {
  const busy = busyIn(paseo);
  const rows = await Promise.all(
    (await kept.rows(project)).map(async of => ({
      ...{ id: idIn(of.key, of), key: of.key, said: of.said, sent: new Date(of.due).toISOString() },
      ...(of.state === 'sent' &&
        !of.reply && {
          press: of.press,
          ...(of.target.kind === 'talk' && { agent: of.target.agent }),
        }),
      ...{ state: await standOf(of, busy, now), answer: of.reply?.answer ?? null },
    })),
  );
  return { rows, drafts: (await kept.read()).drafts, now: Date.now() };
}

// What the list of talks leaves to the threads: a reply stands under the entry he went on from. An entry the record
// dropped since stays while a thread hangs on it.
export function hungOn(rows: Row[], data: Discussion) {
  const talks = rows.filter(of => of.target.kind === 'talk');
  const ids = new Set(data.entries?.map(entry => entry.id));
  const lost = new Map(talks.filter(of => !ids.has(of.key)).map(of => [of.key, of.target]));
  const from = [...lost.values()].map(({ key, agent, asked, said, answer }): Talk => {
    const none = { sent: null, settled: null, about: null, before: null, error: null, number: null };
    return { ...none, id: key, agent, asked, said, answer, state: answer ? 'answered' : 'chat', via: 'chat' };
  });
  return { taken: new Set(talks.flatMap(of => of.reply?.id ?? [])), from };
}

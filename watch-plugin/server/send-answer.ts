// see docs/adr/0028-the-de-panel-may-send-answers-and-keep-words.md
import { makeDrop, workPrompt } from './replies.ts';
import type { PluginHandlerContext } from '@getpaseo/plugin/server';
import { guessFor, settling, type AnswerTarget, type Given } from '../shared/answer.ts';
import { isAway, isThere, type Question } from '../shared/work.ts';
import { Unsure, type Answer, type Deliver } from './answers.ts';

export type Paseo = PluginHandlerContext['paseo'];

// The form in which the Progress plugin sends an answer; its agents are taught to record exactly this.
export function answerText(id: string, { said, choice, words }: Answer) {
  const own = choice === null ? said : words;
  const code = choice === null ? id : `${id} ${choice}`;
  return own ? `${code}:${own.includes('\n') ? '\n' : ' '}${own}` : code;
}

export const oneLine = (text: string, most = 200) => text.replace(/\s+/g, ' ').slice(0, most);
const quoted = (text: string) => text.replace(/^/gm, '> ');
// Only the last part is his. The title and the workspace are another agent's text and say nothing the reader has to follow.
export const handOverText = ({ id, title, folder, workspace }: AnswerTarget, { said, choice, words }: Answer) =>
  [
    `The user answered question ${id} on the Progress board of ${folder}${workspace && `, workspace ${JSON.stringify(oneLine(workspace))}`}. The agent that asked it is gone, and the user gave the answer to you.`,
    `The question's title, copied from the board: ${JSON.stringify(oneLine(title))}`,
    choice === null
      ? "The user's answer, word for word:"
      : `The user chose option ${choice}. Its text was written by the agent that asked:`,
    quoted(said),
    ...(words ? ['The user also wrote, word for word:', quoted(words)] : []),
    'Read the question on that board, record this answer there, and go on from it.',
  ].join('\n\n');

type Agent = ReturnType<Paseo['agents']['ref']>;
function maySteer(agent: Agent) {
  const provider = agent.current()?.provider;
  return (provider === 'claude' || provider === 'codex') && !agent.pendingPermissions?.length;
}
// A steer can replace a turn on other providers or drop a pending permission. Use the last refreshed snapshot.
// `asker`: it is the one that asked, whoever he named. `stops`: its turn ends here, and it goes on from these words.
export async function tell(agent: Agent, text: string, asker = false, stops = false, press?: string) {
  try {
    await agent.send(text, {
      ...(press && { messageId: 'watch-' + press.replaceAll(' ', '-') }),
      activeTurnBehavior: stops ? 'interrupt' : maySteer(agent) ? 'steer' : 'queue',
    });
  } catch (cause) {
    throw new Unsure(asker, cause);
  }
}

// Whether another answer may follow one that went out: when nobody is there to have got that one, as the screen says; or
// when it named no option, since it may have been a question of his own.
export const mayFollow = (boards: Parameters<typeof isAway>[0], question: Question, last: Given) =>
  last.kind === 'ask' ||
  (!!last.from && !question.answer && !!last.linked) ||
  (!last.kind && last.choice === null) ||
  (!last.unsure && isAway(boards, question, last.to));

// A permission may have cleared since the send. The current turn alone cannot tell us whether the message joined it.
export async function isAtWork(paseo: Paseo, id: string, since: number) {
  const agent = paseo.agents.ref(id);
  if (!(await agent.refresh()) || agent.archivedAt) return false;
  if (Date.now() > since + guessFor) return false;
  if (agent.status !== 'running' || agent.pendingPermissions?.length) return false;
  const began = Date.parse(agent.activeTurn?.startedAt ?? '');
  if (began <= since) return 'queued' as const;
  return began <= since + settling;
}

// Paseo would open an archived agent again.
export async function reached(paseo: Paseo, id: string | null, workspace?: string) {
  const agent = id ? paseo.agents.ref(id) : undefined;
  return agent && (await agent.refresh()) && isThere(agent, workspace) ? agent : undefined;
}

export { hasLeft } from '../shared/work.ts';

// Sends an answer to the agent that asked, through the plugin's own Paseo session. The one he chose instead (`to`) gets
// it only while the asker cannot be reached. `openQuestion` reads the board afresh: first to learn who asked, and again
// as the last thing before it goes out, because the question may be answered or replaced while the agents are looked up.
export const sendAnswer =
  (
    paseo: Paseo,
    openQuestion: (target: AnswerTarget, changing?: boolean) => Promise<Question | undefined>,
    de?: () => Promise<string>,
  ): Deliver =>
  async (target, answer, had) => {
    const question = await openQuestion(target, !!answer.from);
    if (!question) return 'closed';
    const asker = await reached(paseo, question.by, target.workspace);
    const agent = asker ?? (await reached(paseo, answer.to));
    if (!agent) return 'gone';
    if (answer.kind === 'ask' || (answer.from && asker)) {
      return linkedAnswer(asker, question.by, target, answer, openQuestion, de);
    }
    const fresh = await openQuestion(target, !!answer.from);
    if (!fresh || conflict(fresh, answer)) return 'closed';
    return deliverAnswer(agent, target, answer, !!asker, had);
  };

async function deliverAnswer(
  agent: Agent,
  target: AnswerTarget,
  answer: Answer,
  asker: boolean,
  had: boolean,
): ReturnType<Deliver> {
  if (!asker) {
    await tell(agent, handOverText(target, answer), false, false, answer.press);
    return 'sent';
  }
  if (!had) await tell(agent, answerText(target.id, answer), true, false, answer.press);
  return 'asker';
}

// A queued send can advance lastUserMessageAt well after the host accepted it.
// Only consult message IDs on a later timestamp. No message text is used as a reply.
export async function wroteSince(timeline: Agent['timeline'], since: number) {
  const limit = 64;
  const first = await timeline.refetch({ direction: 'tail', limit });
  const result = onPage(first, since);
  if (result !== undefined || !first.startCursor) return result ?? false;
  const earlier = await timeline.refetch({ direction: 'before', cursor: first.startCursor, limit });
  return onPage(earlier, since) ?? true;
}
function onPage(page: Awaited<ReturnType<Agent['timeline']['refetch']>>, since: number) {
  if (page.error || page.staleCursor || !page.entries.length) return false;
  for (const { item, timestamp } of [...page.entries].reverse()) {
    if (Date.parse(timestamp) <= since) return false;
    if (item.type !== 'user_message') continue;
    if (!item.clientMessageId) return false;
    if (!item.clientMessageId.startsWith('watch-')) return true;
  }
  return page.hasOlder ? undefined : false;
}

function conflict({ answer: board }: Question, { from }: Answer) {
  if (!board || !from || board.at === from.at) return false;
  return board.choice !== from.choice || (!from.choice && board.words !== from.said);
}
function contextFor({ id, title }: AnswerTarget, { from: before }: Answer) {
  return before
    ? [
        'The user changed their answer to Progress question ' + id + '.',
        'Previous answer: ' +
          [before.choice, quoted(before.said), before.words && quoted(before.words)].filter(Boolean).join(' '),
        'Record the replacement on that question. Explain what needs redoing, including if you could not update the record.',
      ].join('\n')
    : 'The user asks about Progress question ' +
        id +
        ' (' +
        JSON.stringify(title) +
        '). Leave it open. This is not an answer.';
}
async function linkedAnswer(
  agent: Agent | undefined,
  by: string | null,
  target: AnswerTarget,
  answer: Answer,
  openQuestion: Parameters<typeof sendAnswer>[1],
  de?: () => Promise<string>,
): ReturnType<Deliver> {
  if (!agent || by !== target.agent) return 'gone';
  const { drop } = target;
  if (!drop || !answer.press || !de) return 'failed';
  const cmd = await de();
  const fresh = await openQuestion(target, !!answer.from);
  if (!fresh || fresh.by !== target.agent) return 'closed';
  if (conflict(fresh, answer)) return 'closed';
  const text = workPrompt(
    answer.from ? answerText(target.id, answer) : answer.said,
    contextFor(target, answer),
    cmd,
    answer.press,
  );
  makeDrop(drop);
  await tell(agent, text, true, false, answer.press);
  return 'asker';
}

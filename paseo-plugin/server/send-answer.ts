// see docs/adr/0028-the-de-panel-may-send-answers-and-keep-words.md
import type { PluginHandlerContext } from '@getpaseo/plugin/server';
import { sameWords, settling, type AnswerTarget, type Given } from '../shared/answer.ts';
import { hasReader, isThere, type Question, type Work } from '../shared/work.ts';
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
// Without a word on it Paseo interrupts a running turn. A steer joins it, but would drop a permission it waits for.
// `asker`: it is the one that asked, whoever he named.
export async function tell(agent: Agent, text: string, asker = false) {
  try {
    await agent.send(text, { activeTurnBehavior: agent.pendingPermissions?.length ? 'queue' : 'steer' });
  } catch (cause) {
    throw new Unsure(asker, cause);
  }
}

// Whether another answer may follow one that went out: when nobody is there to have got that one, as the screen says; or
// when it named no option, since it may have been a question of his own. The same words do not follow where nobody knows
// whether the first ones arrived.
export function mayFollow(people: Work['boards']['people'], question: Question, last: Given, next: Answer) {
  if (last.choice === null) return !last.unsure || next.choice !== null || !sameWords(last.said, next.said);
  return !last.unsure && !hasReader(people, question, last.to);
}

// Whether an agent is still in the turn that got what was sent to it at `since`. A turn that began later is about
// something else, and an agent that waits for a permission is not at work.
export async function isAtWork(paseo: Paseo, id: string, since: number) {
  const agent = paseo.agents.ref(id);
  if (!(await agent.refresh()) || agent.archivedAt) return false;
  if (agent.status !== 'running' || agent.pendingPermissions?.length) return false;
  return Date.parse(agent.activeTurn?.startedAt ?? '') <= since + settling;
}

// Paseo would open an archived agent again.
async function reached(paseo: Paseo, id: string | null, workspace?: string) {
  const agent = id ? paseo.agents.ref(id) : undefined;
  return agent && (await agent.refresh()) && isThere(agent, workspace) ? agent : undefined;
}

// Sends an answer to the agent that asked, through the plugin's own Paseo session. The one he chose instead (`to`) gets
// it only while the asker cannot be reached. `openQuestion` reads the board afresh: first to learn who asked, and again
// as the last thing before it goes out, because the question may be answered or replaced while the agents are looked up.
export const sendAnswer =
  (paseo: Paseo, openQuestion: (target: AnswerTarget) => Promise<Question | undefined>): Deliver =>
  async (target, answer, had) => {
    const question = await openQuestion(target);
    if (!question) return 'closed';
    const asker = await reached(paseo, question.by, target.workspace);
    const agent = asker ?? (await reached(paseo, answer.to));
    if (!agent) return 'gone';
    if (!(await openQuestion(target))) return 'closed';
    if (!asker) {
      await tell(agent, handOverText(target, answer));
      return 'sent';
    }
    if (!had) await tell(asker, answerText(target.id, answer), true);
    return 'asker';
  };

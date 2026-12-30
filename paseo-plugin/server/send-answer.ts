// see docs/adr/0028-the-de-panel-may-send-answers-and-keep-words.md
import type { PluginHandlerContext } from '@getpaseo/plugin/server';
import { guessFor, settling, type AnswerTarget, type Given } from '../shared/answer.ts';
import { isAway, isThere, type Question, type Work } from '../shared/work.ts';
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
export async function tell(agent: Agent, text: string, asker = false, stops = false) {
  try {
    await agent.send(text, { activeTurnBehavior: stops ? 'interrupt' : maySteer(agent) ? 'steer' : 'queue' });
  } catch (cause) {
    throw new Unsure(asker, cause);
  }
}

// Whether another answer may follow one that went out: when nobody is there to have got that one, as the screen says; or
// when it named no option, since it may have been a question of his own.
export const mayFollow = (boards: Parameters<typeof isAway>[0], question: Question, last: Given) =>
  last.choice === null || (!last.unsure && isAway(boards, question, last.to));

// Whether an agent seems to be at what was sent to it at `since`: it runs, waits for no permission, and its turn did not
// begin much later. That is a guess, so it holds for a while only.
export async function isAtWork(paseo: Paseo, id: string, since: number) {
  const agent = paseo.agents.ref(id);
  if (!(await agent.refresh()) || agent.archivedAt) return false;
  if (Date.now() > since + guessFor) return false;
  if (agent.status !== 'running' || agent.pendingPermissions?.length) return false;
  const began = Date.parse(agent.activeTurn?.startedAt ?? '');
  if (began <= since && !maySteer(agent)) return 'queued' as const;
  return began <= since + settling;
}

// Paseo would open an archived agent again.
export async function reached(paseo: Paseo, id: string | null, workspace?: string) {
  const agent = id ? paseo.agents.ref(id) : undefined;
  return agent && (await agent.refresh()) && isThere(agent, workspace) ? agent : undefined;
}

// Whether the agents, as a read of the boards lists them, say that this one is not in that workspace any more.
export const hasLeft = ({ agents, agents_read }: Work['boards'], id: string, workspace?: string) =>
  id in agents ? !isThere(agents[id], workspace) : agents_read;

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

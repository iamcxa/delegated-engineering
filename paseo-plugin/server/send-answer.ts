import type { PluginHandlerContext } from '@getpaseo/plugin/server';
import type { AnswerTarget } from '../shared/answer.ts';
import { isThere, type Question } from '../shared/work.ts';
import type { Answer, Deliver } from './answers.ts';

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
export const tell = (agent: Agent, text: string) =>
  agent.send(text, { activeTurnBehavior: agent.pendingPermissions?.length ? 'queue' : 'steer' });

// Sends an answer to the agent that asked, through the plugin's own Paseo session. The one he chose instead (`to`) gets
// it only while the asker cannot be reached. `openQuestion` reads the board again, because the question may have been
// answered in the ten seconds.
export const sendAnswer =
  (paseo: Paseo, openQuestion: (target: AnswerTarget) => Promise<Question | undefined>): Deliver =>
  async (target, answer, had) => {
    const question = await openQuestion(target);
    if (!question) return 'closed';
    // Paseo would open an archived agent again.
    const reached = async (id: string | null, workspace?: string) => {
      const agent = id ? paseo.agents.ref(id) : undefined;
      return agent && (await agent.refresh()) && isThere(agent, workspace) ? agent : undefined;
    };
    const asker = await reached(question.by, target.workspace);
    if (asker) {
      if (!had) await tell(asker, answerText(target.id, answer));
      return 'asker';
    }
    const other = await reached(answer.to);
    if (!other) return 'gone';
    await tell(other, handOverText(target, answer));
    return 'sent';
  };

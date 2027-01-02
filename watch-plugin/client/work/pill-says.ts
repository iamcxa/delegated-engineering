import { holdFor } from '../../shared/answer.ts';
import { stopWords } from './reveal.ts';
import type { Say } from './words.ts';

type Agent = { id: string; name: string; why: 'permission' | 'error'; here: boolean; helpers?: number };
// A piece of work: `number` where he knows it by one.
type Work = { id: string; number?: string; name: string };
type Asked = { arrival?: string; key: string; id: string; title: string };
// What the pill can undo is one particular answer or reminder. The number alone may have been reused.
export type Waits = {
  blocks: { pieces: number; stops: number; agent?: Agent; work?: Work };
  questions: { mine: Asked[]; others: Asked[] };
  takes?: { id: string; action: string };
  needs: (Work & { told?: boolean })[];
};
export type To = { kind: 'agent' | 'work' | 'question' | 'ask' | 'back'; id: string };
// `says`: what holds and how many wait, the number for this page; `does`: what a press does; `whole`: all of it with
// nothing cut. `sign`: what the colour stands on.
export type Pill = {
  sign: Agent['why'] | 'officer' | 'stuck' | 'count' | 'ask' | 'back';
  count: number;
  says: (string | number)[];
  does: string;
  whole: string;
  to: To;
};

const soon = (say: Say) => say('inSeconds', { count: holdFor / 1000 });
const cut = (name: string) => (name.length > 12 ? `${name.slice(0, 12)}…` : name);
const opens = (say: Say, { number }: Work) => (number ? say('openPiece', { id: number }) : say('openWhole'));
const joined = (parts: (string | number)[][]) =>
  parts.filter(part => part.length).flatMap((part, at) => (at ? [' · ', ...part] : part));

function stopTitle(agent: Agent, officer: string, say: Say) {
  if (agent.helpers) return say(agent.helpers > 1 ? 'officerMany' : 'officerOne', { officer, count: agent.helpers });
  return officer + say(agent.why === 'permission' ? 'haltPermission' : 'haltError');
}

function wordsOf(
  say: Say,
  { blocks: { agent, pieces }, questions: { others } }: Waits,
  count: number,
  name: (s: string) => string,
) {
  const waiting = agent || pieces ? [`${say('waiting')} `, count] : [say('waiting')];
  const stopped = agent && stopTitle(agent, name(agent.name), say);
  const stuck = pieces ? [say('pillStuck', { count: pieces })] : [];
  const rest = others.length ? [say('pillOthers', { count: others.length })] : [];
  if (stopped) return joined([waiting, [stopped], stuck, rest]);
  return joined([stuck, count ? waiting : [], rest]);
}
// For the five seconds to undo, that action comes before everything.
function takingBack(say: Say, { id, action }: NonNullable<Waits['takes']>): Pill {
  const does = say('takeBackOne', { id });
  const says = [soon(say)];
  return {
    sign: 'back',
    count: 0,
    says,
    does,
    whole: `${says}${say('comma')}${does}`,
    to: { kind: 'back', id: action },
  };
}
// Where nothing is stuck and no question waits.
function lesser(say: Say, { needs }: Waits): Pill | undefined {
  const [first] = needs;
  if (!first) return undefined;
  const says = [first.told ? soon(say) : say('needsNotAsked', { count: needs.length })];
  const one = needs.length === 1;
  const does = !one ? opens(say, first) : first.told ? say('takeBack') : say('askMe');
  const whole = say('pillSays', { says: says[0], does: one ? `${does}（${first.number ?? first.name}）` : does });
  const to: To = !one
    ? { kind: 'work', id: first.id }
    : first.told
      ? { kind: 'back', id: first.id }
      : { kind: 'ask', id: first.id };
  return { sign: first.told && one ? 'back' : 'ask', count: 0, says, does, whole, to };
}

// What the pill over the message box says; nothing where nothing waits. Its order is that of the pane.
export function pillOf(say: Say, waits: Waits): Pill | undefined {
  const {
    blocks: { stops, pieces, agent, work },
    questions,
    takes,
  } = waits;
  if (takes) return takingBack(say, takes);
  const count = questions.mine.length + stops;
  if (!count && !pieces && !questions.others.length) return lesser(say, waits);
  const question = questions.mine[0] ?? questions.others[0];
  const says = (clip: (s: string) => string) => wordsOf(say, waits, count, clip);
  const told = (does: string, more: string, to: To): Pill => ({
    ...{
      sign: agent?.helpers ? 'officer' : (agent?.why ?? (work ? 'stuck' : 'count')),
      count,
      says: says(cut),
      does,
      to,
    },
    whole: say('pillSays', { says: says(name => name).join(''), does: more }),
  });
  if (agent?.helpers) return told(say('openRecipient'), say('openRecipient'), { kind: 'agent', id: agent.id });
  if (agent) {
    const { short, word } = stopWords(say, agent.why, agent.here, agent.name);
    return told(short, word, {
      kind: 'agent',
      id: agent.id,
    });
  }
  if (work) return told(opens(say, work), `${opens(say, work)} ${work.name}`, { kind: 'work', id: work.id });
  const { id, key, title } = question;
  return told(say('pillOpen', { id }), `${say('pillOpen', { id })} ${title}`, { kind: 'question', id: key });
}

import { holdFor } from '../../shared/answer.ts';
import type { Say } from './words.ts';

type Agent = { id: string; name: string; halt: string };
// A piece of work: `number` where he knows it by one.
type Work = { id: string; number?: string; name: string };
type Asked = { key: string; id: string; title: string };
// Everything that may stand on the pill, what belongs to the open agent apart from what is of others. `takes`: the
// question he answered from here and that one answer, while he can still take it back; of the work that needs him and
// that nobody asked about, `told`: he just told its agent.
export type Waits = {
  agents: { mine: Agent[]; others: Agent[] };
  stuck: { mine: Work[]; others: Work[] };
  questions: { mine: Asked[]; others: Asked[] };
  takes?: { id: string; answer: string };
  needs: (Work & { told?: boolean })[];
};
export type To = { kind: 'agent' | 'work' | 'question' | 'ask' | 'back'; id: string };
// `says`: what holds and how many wait, a number of questions apart; `does`: what a press does; `whole`: all of it with
// nothing cut. `sign`: what the colour stands on.
export type Pill = {
  sign: 'stuck' | 'count' | 'ask' | 'back';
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

// The first thing in the order of the pane, which is where a press leads: what is stuck, the questions, both before
// those of others.
function leadOf({ agents, stuck, questions }: Waits) {
  const own = stuck.mine.length + questions.mine.length > 0;
  const agent = agents.mine[0] ?? (own ? undefined : agents.others[0]);
  const work = agent ? undefined : (stuck.mine[0] ?? (questions.mine.length ? undefined : stuck.others[0]));
  return { agent, work, question: questions.mine[0] ?? questions.others[0] };
}
function questionsIn(say: Say, { questions: { mine, others } }: Waits, led: boolean): (string | number)[] {
  const count = mine.length + others.length;
  if (!count) return [];
  if (led) return others.length ? [count, say('pillAll')] : [`${say('waiting')} `, count];
  if (!others.length) return [say('waiting')];
  return mine.length ? [`${say('waiting')} · ${say('pillOthers', { count: others.length })}`] : [say('otherAgents')];
}
// What he answered here can be taken back here alone, so for those seconds that comes before everything.
function takingBack(say: Say, { id, answer }: NonNullable<Waits['takes']>): Pill {
  const does = say('takeBackOne', { id });
  const says = [soon(say)];
  return {
    sign: 'back',
    count: 0,
    says,
    does,
    whole: `${says}${say('comma')}${does}`,
    to: { kind: 'back', id: answer },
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
  const { agents, stuck, questions, takes } = waits;
  if (takes) return takingBack(say, takes);
  const count = questions.mine.length + questions.others.length;
  const held = [agents.mine, agents.others, stuck.mine, stuck.others].reduce((sum, rows) => sum + rows.length, 0);
  if (!count && !held) return lesser(say, waits);
  const { agent, work, question } = leadOf(waits);
  const led = !!agent || !!work;
  const asked = questionsIn(say, waits, led);
  const haltedAs = (name: (name: string) => string) =>
    agent && held === 1 ? [`${name(agent.name)}${agent.halt}`] : held ? [say('pillStuck', { count: held })] : [];
  const says = (name: (name: string) => string) => joined(led ? [haltedAs(name), asked] : [asked, haltedAs(name)]);
  const told = (does: string, more: string, to: To): Pill => ({
    ...{ sign: led ? 'stuck' : 'count', count, says: says(cut), does, to },
    whole: say('pillSays', { says: says(name => name).join(''), does: more }),
  });
  if (agent) {
    const named = (name: string) => say('goTo', { name });
    return told(held > 1 ? named(cut(agent.name)) : say('goToShort'), named(agent.name), {
      kind: 'agent',
      id: agent.id,
    });
  }
  if (work) return told(opens(say, work), `${opens(say, work)} ${work.name}`, { kind: 'work', id: work.id });
  const { id, key, title } = question;
  return told(say('pillOpen', { id }), `${say('pillOpen', { id })} ${title}`, { kind: 'question', id: key });
}

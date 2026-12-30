// see docs/adr/0031-the-de-panel-asks-to-be-asked-and-takes-things-away.md
import type { Sender } from './senders.ts';
import { z } from 'zod';
import { given, idIn } from '../shared/answer.ts';
import {
  acts,
  note,
  stopsFor,
  taken,
  toldOf,
  type AllTaken,
  type Last,
  type Taken,
  type Thing,
} from '../shared/away.ts';
import type { Talk } from '../shared/discussion.ts';
import { workspaceOf } from '../shared/need.ts';
import { isOver, signersOf } from '../shared/signers.ts';
import { receiptOf, type Question, type Work } from '../shared/work.ts';
import { Kept, type Deliver } from './answers.ts';
import { hasLeft, oneLine, reached, tell, type Paseo } from './send-answer.ts';

const target = taken.extend({ asked: z.string() });
type Target = z.infer<typeof target>;
const row = given.extend({ said: acts, target, note });
type Row = z.infer<typeof row>;

type Told = Pick<Row, 'note'> & { state: 'sent' | 'gone' | 'closed' };
type Tell = (target: Target, act: Pick<Row, 'said'>, send?: Sender) => Promise<Told>;

// What he took away and put back, each with what the list says of it. Nothing of it is deleted anywhere.
export class TakenAway extends Kept<Target, Row> {
  constructor(path: string, tellOf: Tell, now?: () => number) {
    // `sent` is the row itself, and it is written right after this.
    const deliver: Deliver<Target> = async (target, sent, _had, send) => {
      const { state, note } = await tellOf(target, sent as Row, send);
      if (note) Object.assign(sent, { note });
      return state;
    };
    super(path, row, deliver, now);
  }

  protected boxOf({ key, asked }: Pick<Target, 'key' | 'asked'>) {
    return `${key} ${asked}`;
  }
  // Nothing here is his own words.
  protected restore() {}

  lastOf({ kind, key, asked }: Thing) {
    return this.file.given.filter(of => of.target.kind === kind && of.key === key && of.asked === asked).at(-1);
  }

  // The last act on each thing of one project, in the order he first did something with them.
  all(project?: string): AllTaken {
    const rows = this.file.given.filter(of => of.target.project === project);
    const last = new Map(rows.map(of => [`${of.target.kind} ${this.boxOf(of)}`, of]));
    return {
      now: Date.now(),
      rows: [...last.values()].map(
        ({ target: { project: _, ...what }, ...of }): Last => ({
          ...{ ...what, id: idIn(this.boxOf(of), of), act: of.said, at: of.at, due: of.due },
          state: of.unsure ? 'unsure' : of.state,
          note: of.note,
        }),
      ),
    };
  }

  // Once away it cannot be taken away again, nor put back twice.
  act(what: Taken, act: z.infer<typeof acts>, press: string, send?: Sender) {
    return this.give(what, { said: act }, last => last.said !== act, { press, send });
  }
}

// A number reaches an agent as plain text, so it has to be what Progress makes it.
const isNumber = (id: string) => /^[QT]\d+$/.test(id);
// What the list says of a thing, read from the records themselves.
export function aboutQuestion({ boards }: Work, { key, asked }: Thing): Omit<Taken, 'project'> | undefined {
  const found = boards.questions.find(row => row.key === key && row.asked === asked && row.waits && isNumber(row.id));
  return (
    found && {
      ...{ kind: 'question', key, asked, number: found.id, agent: found.by },
      title: found.title ?? found.question ?? found.id,
    }
  );
}
export function aboutPiece({ boards }: Work, { key }: Thing): Omit<Taken, 'project'> | undefined {
  const lone = boards.tickets.find(row => `${row.board}#${row.id}` === key && isNumber(row.id));
  const found = lone ?? boards.purposes.find(row => row.id === key);
  return (
    found && {
      ...{ kind: 'piece', key, asked: '', number: lone?.id ?? null, agent: toldOf(found) },
      title: found.name ?? found.title,
    }
  );
}
export const aboutTalk = (talk: Talk, number: number | undefined): Omit<Taken, 'project'> => ({
  ...{ kind: 'talk', key: talk.id, asked: '', number: number === undefined ? null : `C${number}` },
  ...{ title: talk.said, agent: talk.agent },
});

type Text = { target: Taken; act: 'away' | 'back'; begun?: string };
// `begun`: what he had begun to write to a question.
export function awayText({ target: { kind, number, title }, act, begun }: Text) {
  const named = `${number ? `${number}, ` : ''}${JSON.stringify(oneLine(title))}`;
  if (kind === 'question' && act === 'away')
    return `The user took away your question ${named}: he does not answer it. Remove it from the board, decide yourself how to go on, and do not ask it again.`;
  if (kind === 'question') {
    const words = begun?.trim()
      ? `\n\nWhat he had begun to write to it, word for word:\n\n${JSON.stringify(begun)}`
      : '';
    return `The user put back your question ${named}: he wants to answer it. If it is still open on the board, leave it as it is. If not, ask it again as a new question.${words}`;
  }
  return act === 'away'
    ? `The user took away the work ${named}. Stop working on it where it is and leave what is done as it is. Other work of yours goes on.`
    : `The user put back the work ${named}. Go on with it from where it stopped.`;
}

export type Sources = {
  // The boards of a project as they are now.
  fresh: (project: string) => Promise<Work>;
  // What he had begun to write to a question.
  begunOf: (question: Pick<Question, 'key' | 'asked'>) => Promise<string | undefined>;
};
// What the boards say as he acts on it. `end`: why nobody is to be told. `stops`: the agent is stopped in mid-turn.
function seenIn(work: Work, what: Target, act: Row['said']) {
  const found = (what.kind === 'question' ? aboutQuestion : aboutPiece)(work, what);
  const now = { ...what, ...found };
  const away = act === 'away';
  let end: Told | undefined;
  if (away && !found) end = { state: 'closed' };
  if (!away && isAnswered(work, what)) end = { state: 'gone', note: 'answered' };
  const stops = away && what.kind === 'piece' && !!now.agent && stopsFor(work, what.key, now.agent);
  const note = away && isUnheld(work, what) ? ('unheld' as const) : undefined;
  const workspace = workspaceIn(work, what);
  const left = !!now.agent && hasLeft(work.boards, now.agent, workspace);
  return { end, now, stops, note, workspace, left };
}
type Seen = ReturnType<typeof seenIn>;
// Tells the agent, after the seconds in which he can take it back. Nobody has to hear of a talk. The boards are read once
// more as the last thing before it goes out: while the agent was looked up, the work may have gone to another one.
export const sendAway =
  (paseo: Paseo, { fresh, begunOf }: Sources): Tell =>
  async (what, { said: act }, send = tell) => {
    if (what.kind === 'talk') return { state: 'sent' };
    const look = async () => seenIn(await fresh(what.project), what, act);
    const begun = what.kind === 'question' && act === 'back' ? await begunOf(what) : undefined;
    const go = async (first: Seen, more: number): Promise<Told> => {
      if (first.end) return first.end;
      const { now, workspace } = first;
      // An agent works on a board from its workspace alone; one that is in another is not at this any more.
      const agent = workspace ? await reached(paseo, now.agent, workspace) : undefined;
      const last = await look();
      const moved = !!last.end || last.now.agent !== now.agent || last.workspace !== workspace;
      if (moved && more > 0) return go(last, more - 1);
      if (moved || !agent || last.left) return { state: 'gone' };
      await send(agent, awayText({ target: last.now, act, begun }), false, last.stops);
      return { state: 'sent', note: last.note };
    };
    return go(await look(), 3);
  };
const workspaceIn = ({ boards }: Work, { kind, key }: Taken) =>
  (kind === 'piece' && boards.purposes.find(row => row.id === key)?.workspace) || workspaceOf(key);
const isAnswered = ({ boards }: Work, { kind, key, asked }: Taken & Thing) => {
  if (kind !== 'question') return false;
  const found = boards.questions.find(row => row.key === key && row.asked === asked);
  return !!(found ? found.answer : receiptOf(boards, { key, asked }));
};
const isUnheld = ({ boards }: Work, { kind, key }: Taken) => {
  const row = kind === 'piece' && boards.purposes.find(({ id }) => id === key);
  return !!row && !signersOf(row).holds && row.steps.some(step => !isOver(step.state));
};

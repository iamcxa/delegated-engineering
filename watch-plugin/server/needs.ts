// see docs/adr/0031-the-de-panel-asks-to-be-asked-and-takes-things-away.md
import { z } from 'zod';
import { given, idIn } from '../shared/answer.ts';
import { needOf, needsIn, workspaceOf, type AllTold, type Need } from '../shared/need.ts';
import type { Work } from '../shared/work.ts';
import { Kept, type Deliver } from './answers.ts';
import { hasLeft, reached, tell, type Paseo } from './send-answer.ts';

// `asked`: since when that is needed. `project`: the main folder of the project whose board says so.
const target = z.object({ key: z.string(), asked: z.string(), project: z.string() });
type Target = z.infer<typeof target>;
const row = given.extend({ target });

// The step with this need, as the boards have it, while nobody has asked and it has not moved on.
export const stepInNeed = (work: Work, { key, since }: Need) =>
  needsIn(work).find(({ board, step }) => {
    const need = needOf(board, step);
    // Its number reaches an agent as plain text, so it has to be what Progress makes it.
    return need?.key === key && need.since === since && /^T\d+$/.test(step.id);
  });

// He told an agent to ask him: which need, when and with which sentence. Kept, so that it goes out once, whoever looks.
export class Tellings extends Kept<Target, z.infer<typeof row>> {
  constructor(path: string, deliver: Deliver<Target>, now?: () => number) {
    super(path, row, deliver, now);
  }

  // The sentence is not his own words, so there is nothing to put back into a box.
  protected restore() {}

  async all(): Promise<AllTold> {
    const { given: rows, now } = await this.read();
    return {
      now,
      rows: rows.map(of => ({
        ...{ key: of.key, since: of.asked, said: of.said, at: of.at, due: of.due },
        ...{ id: idIn(of.key, of), state: of.unsure ? ('unsure' as const) : of.state },
      })),
    };
  }
}

// Sends the sentence to the agent that had the step when he pressed (`to`), and only while the board still says that it
// needs him. `closed`: another agent has the step now, and he decides anew whether that one is to ask.
export const sendTelling =
  (paseo: Paseo, fresh: (project: string) => Promise<Work>): Deliver<Target> =>
  async ({ key, asked, project }, { said, to }, _had, send = tell) => {
    const workspace = workspaceOf(key);
    const agent = await reached(paseo, to, workspace);
    // As the last thing before it goes out: the step or the agent may have moved on while that one was looked up.
    const work = await fresh(project);
    const found = stepInNeed(work, { key, since: asked });
    if (!found) return 'gone';
    if (found.step.by !== to) return 'closed';
    if (!agent || !to || hasLeft(work.boards, to, workspace)) return 'gone';
    await send(agent, said);
    return 'sent';
  };

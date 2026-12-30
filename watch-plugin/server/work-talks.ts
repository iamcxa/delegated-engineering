import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import { isAbsolute, join } from 'node:path';
import { z } from 'zod';
import { given, idIn } from '../shared/answer.ts';
import { workspaceOf } from '../shared/need.ts';
import {
  askWork,
  readWorkTalks,
  readWorkContext,
  seenWork,
  undoWork,
  draftWork,
  lookWork,
  location,
  locationKey,
  prepareWork,
  missed,
  unsent,
  type Aim,
  type Round,
  type Rounds,
} from '../shared/work-talks.ts';
import type { Talk } from '../shared/discussion.ts';
import type { Work, Step } from '../shared/work.ts';
import { Kept, type Deliver } from './answers.ts';
import { collectReply, dropFor, makeDrop, pressId } from './replies.ts';
import { reached, tell, type Paseo } from './send-answer.ts';
import type { TalkNumbers } from './talk-numbers.ts';
import { recipient, enclosure } from './work-context.ts';

export function workPrompt(said: string, context: string, de: string, press: string) {
  if (!isAbsolute(de) || /[\r\n]/.test(de) || !/^[a-f0-9]{32}$/.test(press)) throw new Error('Invalid reply command');
  const command = `'${de.replaceAll("'", "'\\''")}' fleet reply ${press}`;
  return [
    said,
    '',
    context,
    '',
    'Send your answer to Watch on stdin with this command:',
    command,
    'If the command cannot run, answer in this chat as usual.',
  ].join('\n');
}

const target = z.object({
  key: z.string(),
  asked: z.string(),
  where: location,
  project: z.string(),
  agent: z.string(),
  talk: z.string(),
  tiedBy: z.literal('captain'),
  along: z.string(),
  drop: z.string(),
});
const row = given.extend({ target, seen: z.literal(true).optional(), press: z.string().regex(/^[a-f0-9]{32}$/) });
type Target = z.infer<typeof target>;
type Fresh = (project: string) => Promise<Work>;

export const sendWork =
  (paseo: Paseo, fresh: Fresh): Deliver<Target> =>
  async (to, { said }) => {
    const agent = await reached(paseo, to.agent, workspaceOf(to.where.board));
    if (!agent) return 'failed';
    if (!recipient(await fresh(to.project), to)) return 'failed';
    makeDrop(to.drop);
    await tell(agent, `${said}\n\n${to.along}`);
    return 'sent';
  };

const presetOf = (choice: string | null) => (choice === 'silent' || choice === 'stuck' ? choice : undefined);
const prefix = (project: string) => `${JSON.stringify(project)} `;
const keyOf = (project: string, where: Aim['where']) => prefix(project) + locationKey(where);

const previewKey = (project: string, { workspaceId, where, agent, talk, language, timeZone }: Aim, de: string) =>
  JSON.stringify([project, workspaceId, locationKey(where), agent, talk, language, timeZone, de]);

function listed(r: z.infer<typeof row>): Talk {
  const { agent, where, along } = r.target;
  // Putting away a failed follow-up must leave the delivered talk in place.
  const failed = missed(r);
  const talk = failed ? `work-${r.press}` : r.target.talk;

  // The first line of the enclosure names the piece as it was when he saw the preview.
  const about = along.split('\n', 1)[0].replace(/^[^·]*· /, '');
  return {
    id: talk,
    where,
    about,
    agent,
    said: r.said,
    asked: r.at,
    sent: failed ? null : new Date(r.due).toISOString(),
    answer: null,
    settled: null,
    state: failed ? 'failed' : 'asking',
    via: 'bridge',
    before: null,
    error: null,
    number: null,
  };
}

export class WorkTalks extends Kept<Target, z.infer<typeof row>> {
  private previews = new Map<string, { key: string; along: string }>();
  private pane: string;
  private numbers: TalkNumbers;
  constructor(pane: string, numbers: TalkNumbers, deliver: Deliver<Target>) {
    super(join(pane, 'work-talks.json'), row, deliver);
    this.pane = pane;
    this.numbers = numbers;
    for (const item of this.file.given) collectReply(pane, item);
  }
  // The existing choice field distinguishes which preset he picked from words he typed.
  protected usesDraft({ choice }: Pick<z.infer<typeof row>, 'choice'>) {
    return choice === null;
  }
  context(project: string, press: string) {
    const found = this.file.given.find(r => r.press === press && r.target.project === project);
    return found ? { press, along: found.target.along } : null;
  }
  protected lost(file: Parameters<WorkTalks['restore']>[0], entry: z.infer<typeof row>) {
    super.lost(file, entry);
    collectReply(this.pane, entry);
  }
  hasFailures(project: string) {
    return this.file.given.some(r => r.target.project === project && missed(r));
  }
  // The put-away view can still open its original press after a successful retry.
  failures(project: string) {
    return this.file.given.filter(r => r.target.project === project && missed(r)).map(listed);
  }
  list(project: string, starts?: Work['boards']['starts']): Talk[] {
    const result = new Map<string, Talk>();
    const rows = this.file.given.filter(r => r.target.project === project);
    for (const r of rows) {
      if (r.state === 'sent' && !result.has(r.target.talk)) result.set(r.target.talk, listed(r));
    }
    if (!rows.some(missed)) return [...result.values()];
    for (const r of unsent(rows.map(r => ({ ...r, preset: presetOf(r.choice), where: r.target.where })))) {
      if (starts?.[r.where.board] === r.where.run) continue;
      const talk = listed(r);
      result.set(talk.id, talk);
    }
    return [...result.values()];
  }
  mark(project: string, press: string) {
    const entry = this.file.given.find(r => r.press === press && r.target.project === project);
    if (!entry || !collectReply(this.pane, entry)) return false;
    if (!entry.seen)
      this.step(() => {
        entry.seen = true;
      });
    return true;
  }
  async rounds(project: string, refused = false): Promise<Rounds> {
    const given = this.file.given.filter(r => r.target.project === project);
    const numbers = this.numbers.of(given.map(r => ({ id: r.target.talk, asked: r.at })));
    const rows = given.map((r): Round => {
      const {
        target: { where, agent, talk },
        press,
        said,
        due,
        state,
        unsure,
      } = r;
      return {
        where,
        agent,
        talk,
        press,
        said,
        due,
        state,
        unsure,
        preset: presetOf(r.choice),
        seen: r.seen,
        at: r.at,
        number: numbers[talk] ?? null,
        reply: collectReply(this.pane, r),
      };
    });
    const { drafts, now } = await this.read();
    const start = prefix(project);
    const mine = Object.entries(drafts)
      .filter(([k]) => k.startsWith(start))
      .map(([k, v]) => [k.slice(start.length), v]);
    return { rows, drafts: Object.fromEntries(mine), now, refused };
  }
  async preview(work: Work, project: string, aim: Aim, de: string) {
    const press = pressId();
    const prior = aim.talk
      ? (await this.rounds(project)).rows.filter(
          r =>
            r.talk === aim.talk &&
            r.agent === aim.agent &&
            !missed(r) &&
            locationKey(r.where) === locationKey(aim.where),
        )
      : [];
    if (aim.talk && !prior.length) throw new Error('No such talk here');
    const along = workPrompt('', enclosure(work, aim, prior), de, press).slice(2);
    // A box can be abandoned or split without ever sending its preview.
    const oldest = this.previews.keys().next().value;
    if (this.previews.size >= 256 && oldest) this.previews.delete(oldest);
    this.previews.set(press, { key: previewKey(project, aim, de), along });
    return { press, along };
  }
  private alreadyAsked(key: string, step: Step) {
    const since = Date.parse(step.state_since ?? step.updated);
    return this.file.given.some(
      r =>
        r.key === key &&
        r.target.agent === step.by &&
        r.choice === step.state &&
        !missed(r) &&
        Date.parse(r.at) >= since,
    );
  }
  async ask(work: Work, project: string, input: z.infer<typeof askWork.input>, de: string) {
    const { agent, where, said, press, talk } = input;
    const saved = this.previews.get(press);
    if (!saved || saved.key !== previewKey(project, input, de) || saved.along !== input.along)
      throw new Error('Unknown preview');
    const found = recipient(work, input);
    if (!found) throw new Error('The recipient changed');
    this.previews.delete(press);
    const aim = {
      key: keyOf(project, where),
      asked: where.run,
      project,
      where,
      agent,
      along: saved.along,
      talk: talk ?? `work-${press}`,
      drop: dropFor(press),
      tiedBy: 'captain' as const,
    };
    const step = found.step ?? ('steps' in found.row ? undefined : found.row);
    const choice = input.preset && step ? presetOf(step.state) : null;
    if (input.preset) {
      if (!step || !choice) return this.rounds(project, true);
      // No await between checking this stop and inserting the hold. A stale pane adopts the first receipt.
      if (this.alreadyAsked(aim.key, step)) return this.rounds(project);
    }
    const { refused } = await this.give(aim, { said, choice }, () => true, { press });
    return this.rounds(project, refused);
  }
  async undo(project: string, press: string) {
    const found = this.file.given.find(r => r.press === press && r.target.project === project);
    if (found) await this.takeBack(idIn(found.key, found));
    return this.rounds(project);
  }
}

type Tools = {
  project: (context: PluginHandlerContext, id: string) => Promise<string>;
  board: Fresh;
  fresh: Fresh;
  de: () => Promise<string>;
};
export function registerWorkTalks(server: PluginServerContext, pane: string, numbers: TalkNumbers, tools: Tools) {
  let deliver: Deliver<Target>;
  const store = new WorkTalks(pane, numbers, (...args) => deliver(...args));
  server.handle(readWorkTalks, async ({ workspaceId }, ctx) => store.rounds(await tools.project(ctx, workspaceId)));
  server.handle(draftWork, async ({ workspaceId, where, text }, ctx) => {
    await store.draft(keyOf(await tools.project(ctx, workspaceId), where), text);
    return true;
  });
  server.handle(readWorkContext, async ({ workspaceId, press }, ctx) =>
    store.context(await tools.project(ctx, workspaceId), press),
  );
  server.handle(prepareWork, async (input, ctx) => {
    const project = await tools.project(ctx, input.workspaceId);
    return store.preview(await tools.board(project), project, input, await tools.de());
  });
  server.handle(askWork, async (input, ctx) => {
    const project = await tools.project(ctx, input.workspaceId);
    deliver ??= sendWork(ctx.paseo, tools.fresh);
    return store.ask(await tools.board(project), project, input, await tools.de());
  });
  server.handle(lookWork, async ({ workspaceId, press }, ctx) => {
    const project = await tools.project(ctx, workspaceId);
    return store.rounds(project, (await store.look(press)).refused);
  });
  server.handle(seenWork, async ({ workspaceId, press }, ctx) =>
    store.mark(await tools.project(ctx, workspaceId), press),
  );
  server.handle(undoWork, async ({ workspaceId, press }, ctx) =>
    store.undo(await tools.project(ctx, workspaceId), press),
  );
  return store;
}

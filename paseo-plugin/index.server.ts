import { watchStops } from './server/stopped.ts';
import { Resting } from './server/resting.ts';
import { restRead, restPut, restEnd } from './shared/resting.ts';
import { skillCatalog } from './server/skill-catalog.ts';
import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { catalog, recent } from './shared/recent.ts';
import { Membership } from './server/membership.ts';
import { FIXED_STATE, resolveSource } from './server/state-root.ts';
import { FleetCommand, failureText, said, type Fleet, type FleetProject, type FleetRead } from './server/fleet.ts';
import { fleetLedger, type Ledger } from './shared/ledger.ts';
import { councilCard, councilCards } from './shared/council.ts';
import { bridgeCards, type BridgeCard } from './shared/bridge.ts';
import { readEditor, applyEditor, readSkills } from './shared/editor.ts';
import { editorSnapshot, applyPages } from './server/editor.ts';
import { Practices, practiceCommand } from './server/practices.ts';
import { projectPractices } from './shared/practices.ts';
import { FlowTool } from './server/flow.ts';
import { homedir } from 'node:os';
import { Answers } from './server/answers.ts';
import { isAtWork, mayFollow, sendAnswer } from './server/send-answer.ts';
import {
  boxOf,
  draftAnswer,
  giveAnswer,
  lookAtWork,
  lookForAnswer,
  readAnswers,
  takeAnswerBack,
  type PressedOn,
} from './shared/answer.ts';
import { WorkCommand, answerTo, forScreen } from './server/work.ts';
import { DiscussionCommand, talksOf } from './server/discussion.ts';
import { registerWorkTalks } from './server/work-talks.ts';
import { TalkNumbers } from './server/talk-numbers.ts';
import { Tellings, sendTelling, stepInNeed } from './server/needs.ts';
import { TakenAway, aboutPiece, aboutQuestion, aboutTalk, sendAway } from './server/away.ts';
import { awayDo, awayLook, awayRead, awayTakeBack, isAway, type Thing } from './shared/away.ts';
import { askMeText, needBack, needLook, needRead, needTell } from './shared/need.ts';
import {
  FollowUps,
  askedAs,
  fromHere,
  hungOn,
  sendFollowUp,
  talkedAs,
  threadsOf,
  waitsIn,
} from './server/follow-ups.ts';
import { followAsk, followBack, followDraft, followLook, followRead } from './shared/follow-up.ts';
import { discussionRead } from './shared/discussion.ts';
import { workRead } from './shared/work.ts';
import { pictureRead } from './shared/picture.ts';
import { pictureOf, withPictures } from './server/pictures.ts';
import { askedOf } from './server/asked.ts';
import { askedRead } from './shared/asked.ts';
import { flowAct, flowCheck, flowRead, flowSave } from './shared/flow.ts';

type Project = { root: string; key: string };
const unreadableReasons = ['noFrontmatter', 'unreadFile', 'noStateCheckout'];

async function perProject(fleet: FleetCommand, section: 'open' | 'closed' | 'council', projects: Project[]) {
  const reads = await Promise.all(
    projects.map(async entry => ({ entry, read: await fleet.read(section, entry.root) })),
  );
  const found: { key: string; project: FleetProject }[] = [];
  const failed = new Set<string>();
  const fleetFailed: Fleet['failed'] = [];
  for (const { entry, read } of reads) {
    if ('failed' in read) {
      failed.add(failureText(read.failed));
      continue;
    }
    fleetFailed.push(...read.fleet.failed);
    for (const project of read.fleet.projects) found.push({ key: entry.key, project });
  }
  return { found, failed, fleetFailed };
}

function bridgeCard(key: string, row: NonNullable<FleetProject['open']>[number]): BridgeCard {
  const ref = (agent: typeof row.worker) =>
    agent ? { id: agent.id.slice(0, 8), name: agent.name ?? undefined, status: agent.status ?? undefined } : undefined;
  return {
    projectKey: key,
    workflow: row.workflow,
    slug: row.slug,
    title: row.title ?? undefined,
    stage: row.stage || undefined,
    stageSince: row.stage_since ?? undefined,
    quietMinutes: row.quiet_minutes ?? undefined,
    stalled: row.stopped,
    waitingProblem: row.waiting_problem ?? undefined,
    waitingUnknown: row.waiting_unreadable
      ? { cause: row.waiting_unreadable.cause, detail: row.waiting_unreadable.detail ?? undefined }
      : undefined,
    worker: ref(row.worker),
    firstOfficer: ref(row.first_officer),
    pr: row.pr
      ? { number: row.pr.number, state: row.pr.state ?? undefined, draft: row.pr.draft ?? undefined }
      : undefined,
    prMissing: row.pr_missing ?? undefined,
  };
}

function ledgerRow(key: string, row: NonNullable<FleetProject['closed']>[number]): Ledger['rows'][number] {
  return {
    projectKey: key,
    workflow: row.workflow,
    slug: row.slug,
    completed: row.completed,
    goal: row.title || row.slug,
    seat: row.owner ?? undefined,
    pr: row.pr || undefined,
    verdict: row.verdict || undefined,
  };
}

function healthOf(read: FleetRead) {
  if ('failed' in read || !read.fleet.tick) return { state: 'unreadable' as const };
  const { state, finished, result, gap } = read.fleet.tick;
  return { state, finished: finished ?? undefined, result: result ?? undefined, gap: gap ?? undefined };
}

export default function contribute(server: PluginServerContext) {
  return register(server, skillCatalog);
}
export function register(server: PluginServerContext, loadSkills: typeof skillCatalog) {
  const fixtureDirectory = process.env.WATCHER_PREVIEW_FIXTURES;
  const stopWatching = watchStops(server);
  let membership: Membership | undefined;
  const flow = new FlowTool();
  const fleet = new FleetCommand(() => flow.tool(), fixtureDirectory);
  const rootsOf = async (context: PluginHandlerContext, workspaceId: string, all: boolean | undefined) =>
    // biome-ignore lint/suspicious/noAssignInExpressions: makes one Membership, at the first call
    (membership ??= new Membership(context.paseo)).projectRoots(all ? undefined : workspaceId);
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
  server.handle(recent, async request => {
    const source = await resolveSource(fixtureDirectory);
    if (source.kind === 'not-found') {
      // Paseo's schedules do not live in the watcher's folder, so they are read without it.
      const read = request?.schedules ? await fleet.read('schedules') : undefined;
      return {
        source: source.kind,
        expectedPath: source.expectedPath,
        catalog: [],
        ...(!read
          ? {}
          : 'failed' in read
            ? { failed: [failureText(read.failed)] }
            : { schedules: read.fleet.schedules ?? undefined, failed: [...new Set(read.fleet.failed.map(said))] }),
      };
    }
    const directory = source.directory;
    const scheduleRead = async () => {
      const delay =
        source.kind === 'fixture' ? await readFile(join(directory, '.schedule-delay'), 'utf8').catch(() => '') : '';
      if (delay === 'synthetic delay\n') await new Promise(resolve => setTimeout(resolve, 5000));
      return fleet.read('schedules');
    };
    const [agents, health, schedules] = await Promise.all([
      source.kind === 'fixture'
        ? readFile(join(directory, 'catalog.json'), 'utf8')
            .then(raw => catalog.parse(JSON.parse(raw)))
            .catch(() => [])
        : [],
      fleet.read('health'),
      request?.schedules ? scheduleRead() : undefined,
    ]);
    const failed = [health, schedules].flatMap(read =>
      !read ? [] : 'failed' in read ? [failureText(read.failed)] : read.fleet.failed.map(said),
    );
    return {
      source: source.kind,
      schedules: schedules && 'fleet' in schedules ? (schedules.fleet.schedules ?? undefined) : undefined,
      health: healthOf(health),
      catalog: agents,
      failed: [...new Set(failed)],
    };
  });
  server.handle(fleetLedger, async ({ workspaceId, all }, context) => {
    const { found, failed, fleetFailed } = await perProject(fleet, 'closed', await rootsOf(context, workspaceId, all));
    const rows = found.flatMap(({ key, project }) => (project.closed ?? []).map(row => ledgerRow(key, row)));
    for (const entry of [...fleetFailed, ...found.flatMap(({ project }) => project.failed)]) failed.add(said(entry));
    rows.sort(
      (a, b) =>
        (Date.parse(b.completed) || 0) - (Date.parse(a.completed) || 0) ||
        a.workflow.localeCompare(b.workflow) ||
        a.slug.localeCompare(b.slug),
    );
    return {
      rows,
      noSeat: found.reduce((total, { project }) => total + (project.no_seat ?? []).length, 0),
      failed: [...failed].sort(),
    };
  });
  const work = new WorkCommand(() => flow.tool());
  // A call may still be going on when the plugin is cleaned up; it opens no file any more.
  let stopped = false;
  const mustRun = () => {
    if (stopped) throw new Error('The panel has stopped');
  };
  const rests = new Resting(join(homedir(), FIXED_STATE, '..', 'pane', 'resting.json'));
  server.handle(restRead, () => rests.all());
  server.handle(restEnd, row => {
    mustRun();
    return rests.end(row);
  });
  server.handle(restPut, async (row, context) => {
    const [project] = await rootsOf(context, row.workspaceId, false);
    const read = project && (await work.boards(project.root));
    mustRun();
    if (!read?.ok || !read.data.boards.questions.some(q => q.waits && boxOf(q) === boxOf(row)))
      throw new Error('No open question');
    return rests.put(row, row.until);
  });
  let keptAnswers: Answers | undefined;
  const answers = ({ paseo }: PluginHandlerContext) => {
    mustRun();
    const path = join(homedir(), FIXED_STATE, '..', 'pane', 'answers.json');
    const deliver = sendAnswer(paseo, target => work.openQuestion(target));
    keptAnswers ??= new Answers(path, deliver, Date.now, target => rests.answered(target));
    return keptAnswers;
  };
  server.handle(readAnswers, (_, context) => answers(context).read());
  server.handle(lookAtWork, async ({ sent }, { paseo }) => ({
    at: await Promise.all(sent.map(({ agent, since }) => isAtWork(paseo, agent, since).catch(() => false))),
  }));
  server.handle(draftAnswer, ({ box, text }, context) => answers(context).draft(box, text));
  server.handle(takeAnswerBack, ({ id }, context) => answers(context).takeBack(id));
  // What he pressed, with the rest of it from the board.
  const pressedOn = async ({ workspaceId, key, asked, answer, to }: PressedOn, context: PluginHandlerContext) => {
    const [project] = await rootsOf(context, workspaceId, false);
    const read = project && (await work.boards(project.root));
    if (!read?.ok) throw new Error('The boards cannot be read');
    return { ...answerTo(read.data, key, asked, answer, to), boards: read.data.boards };
  };
  server.handle(giveAnswer, async (input, context) => {
    const { press } = input;
    const still = answers(context).asItStood(input);
    const { question, target, answer, boards } = await pressedOn(input, context);
    return answers(context).give(target, answer, last => mayFollow(boards, question, last), { press, still });
  });
  server.handle(lookForAnswer, async (input, context) => {
    const { press, key, asked, answer: own, to } = input;
    const { choice, words = null } = 'choice' in own ? own : { ...own, choice: null };
    const found = await answers(context).look(press, { key, asked, said: words ?? '', choice, words });
    // The boards may take a while, and he is told at once. The one he named may be gone by now, which changes nothing.
    if (found.refused) {
      mustRun();
      void pressedOn({ ...input, to: null }, context)
        .then(({ target, answer }) => answers(context).lose(press, target, { ...answer, to }))
        .catch(error => console.error('An answer that did not arrive could not be noted', error));
    }
    return found;
  });
  server.handle(workRead, async ({ workspaceId, open = [], agents }, context) => {
    const [project] = await rootsOf(context, workspaceId, false);
    if (!project) return { work: null, why: null };
    // Without his answers the work itself can still be shown.
    const { given } = await answers(context)
      .read()
      .catch(() => ({ given: [] }));
    // The receipt of one that went out lately is worth looking for.
    if (given.some(row => row.state === 'sent' && Date.now() - row.due < 5 * 60_000)) work.lookAgain(project.root);
    const read = await work.read(project.root, agents);
    if (!read.ok) return { work: null, why: read.why };
    if (!stopped) rests.settle(read.data.boards);
    const data = forScreen(read.data, [...open, ...given.map(row => row.key)]);
    const questions = await withPictures(data.boards.questions);
    return { work: { ...data, boards: { ...data.boards, questions } }, why: null };
  });
  server.handle(askedRead, async ({ workspaceId, of, by, find, limit }, context) => {
    const [project] = await rootsOf(context, workspaceId, false);
    const read = project && (await work.boards(project.root));
    if (!read?.ok) return { all: 0, found: 0, rows: [] };
    const asked = askedOf(read.data, of, find, limit, by);
    return { ...asked, rows: await withPictures(asked.rows) };
  });
  server.handle(pictureRead, async ({ workspaceId, key, asked, index }, context) => {
    const [project] = await rootsOf(context, workspaceId, false);
    const read = project && (await work.fresh(project.root));
    const rows = read?.ok ? read.data.boards.questions : [];
    return pictureOf(
      rows.find(row => row.key === key && row.asked === asked),
      index,
    );
  });
  const talks = new DiscussionCommand(() => flow.tool());
  let keptFollowUps: FollowUps | undefined;
  const followUps = ({ paseo }: PluginHandlerContext) => {
    mustRun();
    const path = join(homedir(), FIXED_STATE, '..', 'pane', 'follow-ups.json');
    keptFollowUps ??= new FollowUps(path, sendFollowUp(paseo));
    return keptFollowUps;
  };
  // The record, with every reply that has come since put to what he sent.
  const talked = async (context: PluginHandlerContext, workspaceId: string) => {
    const [project] = await rootsOf(context, workspaceId, false);
    const read = project
      ? await talks.read(project.root)
      : ({ ok: false, why: 'the workspace has no project' } as const);
    const data = read.ok
      ? read.data
      : { entries: null, agents: {}, unplaced: 0, older_dropped: false, why: read.why, failed: [] };
    if (project && data.entries) await followUps(context).match(data.entries, project.root);
    return { data, project };
  };
  const threads = async (context: PluginHandlerContext, workspaceId: string) => {
    const [project] = await rootsOf(context, workspaceId, false);
    return threadsOf(followUps(context), project?.root, context.paseo);
  };
  const numbers = new TalkNumbers(join(homedir(), FIXED_STATE, '..', 'pane', 'talk-numbers.json'));
  server.handle(discussionRead, async ({ workspaceId, ...asked }, context) => {
    const { data, project } = await talked(context, workspaceId);
    const hung = hungOn(await followUps(context).rows(project?.root), data);
    const away = takenAway(context).all(project?.root).rows;
    const hidden = away.filter(row => row.kind === 'talk' && isAway(row)).map(({ key }) => key);
    if (project) {
      const boards = workTalks.hasFailures(project.root) ? await work.boards(project.root) : undefined;
      hung.from.push(...workTalks.list(project.root, boards?.ok ? boards.data.boards.starts : undefined));
    }
    return talksOf(data, asked, { ...hung, hidden: new Set(hidden) }, talks => numbers.of(talks));
  });
  server.handle(followRead, async ({ workspaceId }, context) => {
    if (await followUps(context).awaited()) await talked(context, workspaceId);
    return threads(context, workspaceId);
  });
  server.handle(followAsk, async ({ workspaceId, kind, key, said, press }, context) => {
    const { data, project } = await talked(context, workspaceId);
    if (!project) throw new Error('No project for this workspace');
    const { root } = project;
    const boards = kind === 'question' ? await work.boards(root) : undefined;
    const question = boards?.ok ? boards.data.boards.questions.find(entry => boxOf(entry) === key) : undefined;
    const rows = await followUps(context).rows(root);
    const talk = kind === 'talk' ? talkedAs(key, root, data.entries ?? [], rows) : undefined;
    const target = fromHere(question ? askedAs(question, root) : talk, rows);
    const { refused } = await followUps(context).ask(target, said, waitsIn(context.paseo), press);
    return { ...(await threads(context, workspaceId)), refused };
  });
  server.handle(followLook, async ({ workspaceId, press }, context) => {
    const { refused } = await followUps(context).look(press);
    return { ...(await threads(context, workspaceId)), refused };
  });
  server.handle(followBack, async ({ workspaceId, id }, context) => {
    await followUps(context).takeBack(id);
    return threads(context, workspaceId);
  });
  server.handle(followDraft, async ({ workspaceId, key, text }, context) => {
    await followUps(context).draft(key, text);
    return threads(context, workspaceId);
  });
  const freshWork = async (project: string) => {
    const read = await work.fresh(project);
    if (!read.ok) throw new Error(read.why);
    return read.data;
  };
  const workTalks = registerWorkTalks(server, join(homedir(), FIXED_STATE, '..', 'pane'), numbers, {
    project: async (context, id) => {
      const [project] = await rootsOf(context, id, false);
      mustRun();
      if (!project) throw new Error('No project for this workspace');
      return project.root;
    },
    board: async root => {
      const read = await work.boards(root);
      if (!read.ok) throw new Error(read.why);
      return read.data;
    },
    fresh: freshWork,
    de: async () => {
      const tool = await flow.tool();
      if (!('de' in tool)) throw new Error(tool.why);
      return tool.de;
    },
  });
  let keptTellings: Tellings | undefined;
  const tellings = ({ paseo }: PluginHandlerContext) => {
    mustRun();
    const path = join(homedir(), FIXED_STATE, '..', 'pane', 'told-to-ask.json');
    keptTellings ??= new Tellings(path, sendTelling(paseo, freshWork));
    return keptTellings;
  };
  server.handle(needRead, (_, context) => tellings(context).all());
  // The sentence is made here from the board: the screen only names the need.
  server.handle(needTell, async ({ workspaceId, key, since, language, press }, context) => {
    const [project] = await rootsOf(context, workspaceId, false);
    const read = project && (await work.boards(project.root));
    const found = read?.ok ? stepInNeed(read.data, { key, since }) : undefined;
    if (!project || !found) throw new Error('No such need on the boards');
    const target = { key, asked: since, project: project.root };
    const text = askMeText(found.step.id, found.whole, language);
    const { refused } = await tellings(context).give(target, { said: text, to: found.step.by }, () => false, { press });
    return { ...(await tellings(context).all()), refused };
  });
  server.handle(needLook, async ({ press }, context) => {
    const { refused } = await tellings(context).look(press);
    return { ...(await tellings(context).all()), refused };
  });
  server.handle(needBack, async ({ id }, context) => {
    await tellings(context).takeBack(id);
    return tellings(context).all();
  });
  const practiceBooks = new Map<string, Practices>();
  server.handle(projectPractices, async ({ workspaceId, request }, context) => {
    const [project] = await rootsOf(context, workspaceId, false);
    if (!project) throw new Error('No project for this workspace');
    mustRun();
    let book = practiceBooks.get(project.root);
    if (!book) {
      book = new Practices(practiceCommand(flow, project.root));
      practiceBooks.set(project.root, book);
    }
    return book.handle(request);
  });
  let keptAway: TakenAway | undefined;
  const takenAway = (context: PluginHandlerContext) => {
    mustRun();
    const path = join(homedir(), FIXED_STATE, '..', 'pane', 'taken-away.json');
    const begunOf = async (question: { key: string; asked: string }) =>
      (await answers(context).read()).drafts[boxOf(question)];
    keptAway ??= new TakenAway(path, sendAway(context.paseo, { fresh: freshWork, begunOf }));
    return keptAway;
  };
  const awayIn = async (context: PluginHandlerContext, workspaceId: string) => {
    const [project] = await rootsOf(context, workspaceId, false);
    const all = takenAway(context).all(project?.root);
    if (!project || !all.rows.some(({ kind }) => kind === 'talk')) return all;
    const read = await talks.read(project.root);
    const entries = [...((read.ok && read.data.entries) || []), ...workTalks.failures(project.root)];
    return {
      ...all,
      rows: all.rows.map(row => ({ ...row, talk: entries.find(({ id }) => row.kind === 'talk' && id === row.key) })),
    };
  };
  // What the records say of a thing that he takes away. What he puts back may be gone from them, so that is told as it
  // stood when he took it away.
  const aboutThing = async (thing: Thing, root: string) => {
    if (thing.kind === 'talk') {
      const failed = workTalks.list(root).find(t => t.id === thing.key && t.state === 'failed');
      if (failed) return aboutTalk(failed, numbers.of([failed])[failed.id]);
      const read = await talks.read(root);
      const talk = read.ok ? read.data.entries?.find(({ id }) => id === thing.key) : undefined;
      return talk && aboutTalk(talk, numbers.of([talk])[talk.id]);
    }
    const read = await work.boards(root);
    if (!read.ok) throw new Error('The boards cannot be read');
    return thing.kind === 'question' ? aboutQuestion(read.data, thing) : aboutPiece(read.data, thing);
  };
  server.handle(awayRead, ({ workspaceId }, context) => awayIn(context, workspaceId));
  server.handle(awayDo, async ({ workspaceId, kind, key, asked, act, press }, context) => {
    const [project] = await rootsOf(context, workspaceId, false);
    if (!project) throw new Error('No project for this workspace');
    const thing = { kind, key, asked };
    const before = takenAway(context).lastOf(thing)?.target;
    const found = act === 'back' ? before : await aboutThing(thing, project.root);
    if (!found) throw new Error('No such thing on record');
    const { refused } = await takenAway(context).act({ ...found, project: project.root }, act, press);
    return { ...(await awayIn(context, workspaceId)), refused };
  });
  server.handle(awayLook, async ({ workspaceId, press }, context) => {
    const { refused } = await takenAway(context).look(press);
    return { ...(await awayIn(context, workspaceId)), refused };
  });
  server.handle(awayTakeBack, async ({ workspaceId, id }, context) => {
    await takenAway(context).takeBack(id);
    return awayIn(context, workspaceId);
  });
  server.handle(councilCards, async ({ workspaceId, all }, context) => {
    const projects = await rootsOf(context, workspaceId, all);
    if (!projects.length) return { state: 'no-workspace' as const, cards: [], unreadable: 0, failed: [] };
    const { found, failed, fleetFailed } = await perProject(fleet, 'council', projects);
    for (const entry of [...fleetFailed, ...found.flatMap(({ project }) => project.failed)]) failed.add(said(entry));
    const adopted = found.filter(({ project }) => project.council?.adopted);
    const time = (card: { steps: { time: string; event: string }[] }) =>
      Date.parse(
        card.steps.filter(step => ['opened', 'stage', 'council-ruled'].includes(step.event)).at(-1)?.time ?? '',
      ) || 0;
    return {
      state: adopted.length || failed.size ? ('found' as const) : ('not-adopted' as const),
      // biome-ignore lint/style/noNonNullAssertion: `adopted` holds only projects with a council
      unreadable: adopted.reduce((total, { project }) => total + project.council!.unreadable, 0),
      cards: adopted
        .flatMap(({ key, project }) =>
          // biome-ignore lint/style/noNonNullAssertion: `adopted` holds only projects with a council
          project.council!.cards.map(card => ({ ...councilCard.parse(card), projectKey: key })),
        )
        .sort((a, b) => time(b) - time(a) || a.slug.localeCompare(b.slug) || a.projectKey.localeCompare(b.projectKey)),
      failed: [...failed].sort(),
    };
  });
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
  server.handle(bridgeCards, async ({ workspaceId, all }, context) => {
    const empty = { cards: [], unreadableCards: [], failed: [], unreadable: 0, quietMinutes: null, missing: {} };
    const projects = await rootsOf(context, workspaceId, all);
    if (!projects.length) return { ...empty, state: 'no-workspace' as const };
    const { found, failed, fleetFailed } = await perProject(fleet, 'open', projects);
    const agents = fleetFailed.find(entry => entry.where === 'paseo ls');
    for (const entry of fleetFailed) if (entry !== agents) failed.add(said(entry));
    const unreadableCards: { workflow: string; slug: string; reason: string }[] = [];
    for (const { project } of found) {
      for (const entry of project.failed) {
        // The row itself carries a waiting field's fault; the entry would show it twice.
        if (entry.code === 'waiting') continue;
        const [workflow, ...slug] = entry.where.split(':');
        if (entry.code && unreadableReasons.includes(entry.code))
          unreadableCards.push({ workflow, slug: slug.join(':'), reason: entry.code });
        else failed.add(said(entry));
      }
    }
    const limits = found.flatMap(({ project }) => project.stopped_minutes ?? []);
    return {
      state:
        found.some(({ project }) => project.workflows.length) || failed.size
          ? ('found' as const)
          : ('not-adopted' as const),
      cards: found.flatMap(({ key, project }) => (project.open ?? []).map(row => bridgeCard(key, row))),
      unreadableCards,
      failed: [...failed].sort(),
      unreadable: unreadableCards.length,
      quietMinutes: limits.length ? Math.min(...limits) : null,
      missing: { agents: agents?.why },
    };
  });
  const flowRoot = async (workspaceId: string, paseo: PluginHandlerContext['paseo']) =>
    // biome-ignore lint/suspicious/noAssignInExpressions: makes one Membership, at the first call
    (await (membership ??= new Membership(paseo)).projectRoots(workspaceId))[0]?.root;
  server.handle(readSkills, async ({ workspaceId }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    return root ? loadSkills(root) : { complete: false, skills: [] };
  });
  server.handle(readEditor, async ({ workspaceId }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) return { pages: {}, version: '', projectKey: '', availability: 'no-project' as const };
    const [snapshot, tool] = await Promise.all([editorSnapshot(root), flow.tool()]);
    return 'de' in tool ? snapshot : { ...snapshot, availability: 'no-writer' as const };
  });
  server.handle(applyEditor, async ({ workspaceId, base, actions }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) throw Error('No project for this workspace');
    const tool = await flow.tool();
    if (!('de' in tool))
      return { status: 'refused' as const, kind: 'tool', reason: 'The workflow writer is unavailable' };
    return applyPages(tool.de, root, base, actions);
  });
  server.handle(flowRead, async ({ workspaceId }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    return root ? flow.read(root) : { state: 'no-workspace' as const };
  });
  server.handle(flowCheck, async ({ workspaceId, workflow }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) throw new Error('No project for this workspace');
    return flow.check(root, workflow);
  });
  server.handle(flowAct, async ({ workspaceId, action }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) throw new Error('No project for this workspace');
    return flow.act(root, action);
  });
  server.handle(flowSave, async ({ workspaceId, changes, digests }, context) => {
    const root = await flowRoot(workspaceId, context.paseo);
    if (!root) throw new Error('No project for this workspace');
    return flow.save(root, changes, digests);
  });
  return () => {
    stopped = true;
    stopWatching();
    try {
      keptAnswers?.stop();
    } finally {
      workTalks.stop();
      keptFollowUps?.stop();
      keptTellings?.stop();
      keptAway?.stop();
      for (const book of practiceBooks.values()) book.stop();
    }
  };
}

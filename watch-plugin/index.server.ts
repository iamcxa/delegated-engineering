import { attachRecordTools } from './server/record-tools.ts';
import { PiecePresses, changePiece } from './server/piece-press.ts';
import { background, Senders, type Caller } from './server/senders.ts';
import { watchStops } from './server/stopped.ts';
import { Resting } from './server/resting.ts';
import { restRead, restPut, restEnd } from './shared/resting.ts';
import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import { join } from 'node:path';
import { Membership } from './server/membership.ts';
import { Practices, practiceCommand } from './server/practices.ts';
import { projectPractices } from './shared/practices.ts';
import { DeTool } from './server/de.ts';
import { homedir } from 'node:os';
import { dropFor } from './server/replies.ts';
import { Answers } from './server/answers.ts';
import { wroteSince, isAtWork, mayFollow, pausedPresses, sendAnswer, type Paseo } from './server/send-answer.ts';
import {
  checkQueue,
  spokeAfter,
  currentAnswer,
  recordedSince,
  boxOf,
  draftAnswer,
  giveAnswer,
  lookAtWork,
  lookForAnswer,
  readAnswers,
  takeAnswerBack,
  type Given,
  type Kept,
  type Prior,
  type PressedOn,
} from './shared/answer.ts';
import { WorkCommand, answerTo, forScreen, screenReply } from './server/work.ts';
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
import { hasLeft, linkBet, pieceMove, pieceState, workRead, type Question } from './shared/work.ts';
import { pictureRead } from './shared/picture.ts';
import { pictureOf, withPictures } from './server/pictures.ts';
import { askedOf } from './server/asked.ts';
import { askedRead } from './shared/asked.ts';

const sentRecently = (row: Given) => row.state === 'sent' && Date.now() - row.due < 5 * 60_000;

function beforePress(input: PressedOn, { given, history }: Kept) {
  const here = (row: Given) => boxOf(row) === boxOf(input);
  const last = given.find(here);
  // When handing over a correction the last row is the failed attempt, not the answer being changed.
  const source = input.to && last?.state === 'gone' ? history?.filter(here).at(-1) : last;
  return { last, source };
}

function validPress(input: PressedOn, question: Question, previous?: Prior, last?: Given) {
  if (input.kind === 'ask') return !input.change && question.waits && !('choice' in input.answer);
  if (input.kind !== 'answer' || !previous || !input.change) return false;
  return previous.at === input.change || recordedSince(question, last, input.change);
}
function changedSince(input: PressedOn, question: Question, valid: boolean) {
  return !valid && question.answer ? input.change : undefined;
}
function canAddress(
  { press, to, change }: PressedOn,
  last: Given | undefined,
  answer: Pick<Given, 'choice' | 'words' | 'said'>,
) {
  if (!/^[0-9a-f]{32}$/.test(press)) return false;
  if (!to) return true;
  return (
    !!change &&
    last?.state === 'gone' &&
    last.from?.at === change &&
    last.choice === answer.choice &&
    last.said === answer.said &&
    last.words === answer.words
  );
}

export default function contribute(server: PluginServerContext) {
  const pane = join(homedir(), '.local', 'state', 'delegated-engineering', 'pane');
  const senders = new Senders(server);
  const watching = watchStops(server, senders);
  const membership = new Membership();
  const command = new DeTool();
  const stopTools = attachRecordTools(server, { command, parentOf: watching.parentOf });
  const rootsOf = async (context: PluginHandlerContext, workspaceId: string) => {
    const projects = await membership.projectRoots(workspaceId, context);
    if (projects[0]) watching.scope(workspaceId, projects[0].root);
    return projects;
  };
  const service = (server as PluginServerContext & { paseo?: Paseo }).paseo;
  const work = new WorkCommand(() => command.tool(), service?.agents, watching.records);
  // A call may still be going on when the plugin is cleaned up; it opens no file any more.
  let stopped = false;
  const mustRun = () => {
    if (stopped) throw new Error('The panel has stopped');
  };
  const rests = new Resting(join(pane, 'resting.json'));
  server.handle(restRead, () => rests.all());
  server.handle(restEnd, row => {
    mustRun();
    return rests.end(row);
  });
  server.handle(restPut, async (row, context) => {
    const [project] = await rootsOf(context, row.workspaceId);
    const read = project && (await work.boards(project.root));
    mustRun();
    if (!read?.ok || !read.data.boards.questions.some(q => q.waits && boxOf(q) === boxOf(row)))
      throw new Error('No open question');
    return rests.put(row, row.until);
  });
  const de = async () => {
    const tool = await command.tool();
    if (!('de' in tool)) throw new Error(tool.why);
    return tool.de;
  };
  let keptAnswers: Answers | undefined;
  const answers = ({ paseo }: PluginHandlerContext) => {
    mustRun();
    const path = join(pane, 'answers.json');
    const deliver = sendAnswer(
      background(server, paseo),
      (target, changing) => work.openQuestion(target, changing),
      de,
    );
    keptAnswers ??= new Answers(path, deliver, Date.now, target => rests.answered(target));
    return keptAnswers;
  };
  server.handle(spokeAfter, ({ agent, since }, { paseo }) => wroteSince(paseo.agents.ref(agent).timeline, since));
  server.handle(readAnswers, (_, context) => answers(context).read());
  server.handle(checkQueue, async ({ sent }, { paseo }) => ({ paused: await pausedPresses(paseo, sent) }));
  server.handle(lookAtWork, async ({ sent }, { paseo }) => ({
    at: await Promise.all(sent.map(({ agent, since }) => isAtWork(paseo, agent, since).catch(() => false))),
  }));
  server.handle(draftAnswer, ({ box, text }, context) => answers(context).draft(box, text));
  server.handle(takeAnswerBack, ({ id }, context) => answers(context).takeBack(id));
  // What he pressed, with the rest of it from the board.
  const readForPress = (root: string, change?: string) => (change ? work.fresh(root) : work.boards(root));
  const pressedOn = async (
    { key, asked, answer, to, kind, change }: PressedOn,
    project?: { root: string },
    context?: PluginHandlerContext,
  ) => {
    const read = project && (await readForPress(project.root, change));
    if (!project || !read?.ok) throw new Error('The boards cannot be read');
    const pressed = answerTo(read.data, key, asked, answer, to);
    const { boards } = read.data;
    const { question } = pressed;
    const { by } = question;
    if (to && context) {
      const id = boards.agents[to]?.workspaceId;
      if (!id || (id !== question.workspace && (await rootsOf(context, id))[0]?.root !== project.root))
        throw new Error('No recipient in this project');
    }

    // Only a complete server list can establish absence. A scoped lookup alone cannot.
    const asker = kind !== 'ask' && boards.agents_read && by && !(by in boards.agents) ? null : by;
    return { ...pressed, asker, boards, project: project.root };
  };
  const recipient = async (
    context: PluginHandlerContext,
    pressed: Awaited<ReturnType<typeof pressedOn>>,
    to: string | null,
  ) => {
    const { project, question, asker } = pressed;
    const by = to ? asker : question.by;
    try {
      return { send: await senders.forPress(context, by, to), missing: false };
    } catch (error) {
      if (to || !by) throw error;
      const read = await work.fresh(project);
      if (!read.ok || !read.data.boards.agents_read || by in read.data.boards.agents) throw error;
      return { send: await senders.forPress(context), missing: true };
    }
  };
  server.handle(giveAnswer, async (input, context) => {
    const { press } = input;
    if (input.kind === 'ask' && input.to !== null)
      return answers(context).look(press, { ...input, choice: null, words: null, said: input.answer.words ?? '' });
    const still = answers(context).asItStood(input);
    const [root] = await rootsOf(context, input.workspaceId);
    const pressed = await pressedOn(input, root, context);
    const { question, target, answer, boards, project } = pressed;
    const store = answers(context);
    const { kind, change } = input;
    const { last, source } = beforePress(input, await store.read());
    if (kind === 'ask' || change) {
      const from = change ? currentAnswer(question, source) : undefined;
      const valid = validPress(input, question, from, source);
      if (!question.by || !canAddress(input, last, answer) || !valid) {
        const result = await store.look(press, { ...answer, ...target, kind });
        return { ...result, changed: changedSince(input, question, valid) };
      }
      const { send, missing } = await recipient(context, pressed, input.to);
      const result = await store.give(
        { ...target, project, agent: question.by, drop: dropFor(press) },
        { ...answer, kind, from },
        prior => !!change || mayFollow(boards, question, last ?? prior),
        { press, still, send },
      );
      return { ...result, missing };
    }
    const { send, missing } = await recipient(context, pressed, input.to);
    const result = await store.give(target, { ...answer, kind }, prior => mayFollow(boards, question, last ?? prior), {
      press,
      still,
      send,
    });
    return { ...result, missing };
  });
  server.handle(lookForAnswer, async (input, context) => {
    const { press, key, asked, answer: own, to } = input;
    const { choice, words = null } = 'choice' in own ? own : { ...own, choice: null };
    const store = answers(context);
    const found = await store.look(press, {
      key,
      asked,
      kind: input.kind,
      said: words ?? '',
      choice,
      words,
    });
    // The boards may take a while, and he is told at once. The one he named may be gone by now, which changes nothing.
    if (found.refused) {
      mustRun();
      const [root] = await rootsOf(context, input.workspaceId).catch(() => []);
      void pressedOn({ ...input, to: null }, root)
        .then(({ target, answer }) => store.lose(press, target, { ...answer, kind: input.kind, to }))
        .catch(error => console.error('An answer that did not arrive could not be noted', error));
    }
    return found;
  });
  const presses = new PiecePresses();
  server.handle(pieceState, ({ workspaceId, undo }, context) => {
    const press = presses.of(context, workspaceId);
    if (undo) press.undo(undo);
    return press.read() ?? null;
  });
  server.handle(linkBet, async ({ workspaceId, agent, card }, context: Caller) => {
    if (!context.account?.permissions.includes('workspace.write')) return false;
    try {
      const [project] = await rootsOf(context, workspaceId);
      const target = context.paseo.agents.ref(agent);
      if (!project || !(await target.refresh()) || !target.workspaceId) return false;
      const [owner] = await rootsOf(context, target.workspaceId);
      if (!owner || !(await work.sameProject(project.root, owner.root))) return false;
      mustRun();
      return await work.link(project.root, agent, card, owner.root);
    } catch {
      return false;
    }
  });
  server.handle(pieceMove, async (input, context) => {
    const [project] = await rootsOf(context, input.workspaceId);
    if (!project) throw new Error('No project for this workspace');
    const read = await work.boards(project.root);
    const closed =
      input.act === 'request' &&
      read.ok &&
      hasLeft(read.data.boards, input.owner) &&
      read.data.register?.pieces.some(p => p.id === input.id && p.owner === input.owner) === true;
    const send = await senders.forPress(context, closed ? null : input.owner);
    mustRun();
    const press = presses.of(context, input.workspaceId);
    press.start(input, changePiece(work, project.root, background(server, context.paseo), send, closed));
    return press.read() ?? null;
  });
  server.handle(workRead, async ({ workspaceId, open = [], agents, phase, token }, context: Caller) => {
    const [project] = await rootsOf(context, workspaceId);
    if (!project) return { work: null, why: null };
    // Without his answers the work itself can still be shown.
    const answersHere = await answers(context)
      .read()
      .catch(() => null);
    const given = answersHere?.given ?? [];
    // The receipt of one that went out lately is worth looking for.
    if (phase !== 'work' && phase !== 'boards' && given.some(sentRecently)) work.lookAgain(project.root);
    const read = await work.read(project.root, agents, phase);
    const { pending, historyFailed } = read;
    if (!read.ok) return { work: null, why: read.why, historyFailed };
    if (phase === 'work' || pending === 'boards') return { work: read.data, why: null, pending };
    if (!stopped && pending !== 'refresh') rests.settle(read.data.boards);
    const keys = [...open, ...given.map(row => row.key)];
    const data = forScreen(read.data, keys);
    const questions = await withPictures(data.boards.questions);
    const poll = {
      session: context.origin?.sessionId,
      workspaceId,
      keys,
      token,
      partial: !answersHere || phase === 'boards',
    };
    return screenReply({ ...data, boards: { ...data.boards, questions } }, read, poll);
  });
  server.handle(askedRead, async ({ workspaceId, of, by, find, limit }, context) => {
    const [project] = await rootsOf(context, workspaceId);
    const read = project && (await work.boards(project.root));
    if (!read?.ok) return { all: 0, found: 0, rows: [] };
    const asked = askedOf(read.data, of, find, limit, by);
    return { ...asked, rows: await withPictures(asked.rows) };
  });
  server.handle(pictureRead, async ({ workspaceId, key, asked, index }, context) => {
    const [project] = await rootsOf(context, workspaceId);
    const question = project && (await work.questionForPicture(project.root, key, asked, index));
    return pictureOf(question, index);
  });
  const talks = new DiscussionCommand(() => command.tool());
  let keptFollowUps: FollowUps | undefined;
  const followUps = ({ paseo }: PluginHandlerContext) => {
    mustRun();
    const path = join(pane, 'follow-ups.json');
    keptFollowUps ??= new FollowUps(path, sendFollowUp(background(server, paseo)));
    return keptFollowUps;
  };
  // The record, with every reply that has come since put to what he sent.
  const talked = async (context: PluginHandlerContext, workspaceId: string) => {
    const [project] = await rootsOf(context, workspaceId);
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
    const [project] = await rootsOf(context, workspaceId);
    return threadsOf(followUps(context), project?.root, context.paseo);
  };
  const numbers = new TalkNumbers(join(pane, 'talk-numbers.json'));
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
    const send = await senders.forPress(context, target.agent);
    const { refused } = await followUps(context).ask(target, said, waitsIn(context.paseo), press, send);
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
  const workTalks = registerWorkTalks(server, pane, numbers, {
    senders,
    project: async (context, id) => {
      const [project] = await rootsOf(context, id);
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
    de,
  });
  let keptTellings: Tellings | undefined;
  const tellings = ({ paseo }: PluginHandlerContext) => {
    mustRun();
    const path = join(pane, 'told-to-ask.json');
    keptTellings ??= new Tellings(path, sendTelling(background(server, paseo), freshWork));
    return keptTellings;
  };
  server.handle(needRead, (_, context) => tellings(context).all());
  // The sentence is made here from the board: the screen only names the need.
  server.handle(needTell, async ({ workspaceId, key, since, language, press }, context) => {
    const [project] = await rootsOf(context, workspaceId);
    const read = project && (await work.boards(project.root));
    const found = read?.ok ? stepInNeed(read.data, { key, since }) : undefined;
    if (!project || !found) throw new Error('No such need on the boards');
    const target = { key, asked: since, project: project.root };
    const text = askMeText(found.step.id, found.whole, language);
    const send = await senders.forPress(context, found.step.by);
    const { refused } = await tellings(context).give(target, { said: text, to: found.step.by }, () => false, {
      press,
      send,
    });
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
    const [project] = await rootsOf(context, workspaceId);
    if (!project) throw new Error('No project for this workspace');
    mustRun();
    let book = practiceBooks.get(project.root);
    if (!book) {
      book = new Practices(practiceCommand(command, project.root));
      practiceBooks.set(project.root, book);
    }
    return book.handle(request);
  });
  let keptAway: TakenAway | undefined;
  const takenAway = (context: PluginHandlerContext) => {
    const paseo = background(server, context.paseo);
    mustRun();
    const path = join(pane, 'taken-away.json');
    const begunOf = async (question: { key: string; asked: string }) =>
      (await answers({ paseo }).read()).drafts[boxOf(question)];
    keptAway ??= new TakenAway(path, sendAway(paseo, { fresh: freshWork, begunOf }));
    return keptAway;
  };
  const awayIn = async (context: PluginHandlerContext, workspaceId: string) => {
    const [project] = await rootsOf(context, workspaceId);
    const all = takenAway(context).all(project?.root);
    if (!project || !all.rows.some(({ kind }) => kind === 'talk')) return all;
    const read = await talks.read(project.root);
    const entries = [...((read.ok && read.data.entries) || []), ...workTalks.failures(project.root)];
    return {
      ...all,
      rows: all.rows.map(row => ({ ...row, talk: entries.find(({ id }) => row.kind === 'talk' && id === row.key) })),
    };
  };
  const recordedTalk = async (key: string, root: string) => {
    const failed = workTalks.list(root).find(t => t.id === key && t.state === 'failed');
    if (failed) return aboutTalk(failed, numbers.of([failed])[failed.id]);
    const read = await talks.read(root);
    const talk = read.ok ? read.data.entries?.find(entry => entry.id === key) : undefined;
    return talk && aboutTalk(talk, numbers.of([talk])[talk.id]);
  };
  const awayTarget = async (store: TakenAway, thing: Thing, root: string, back: boolean) => {
    const before = back ? store.lastOf(thing)?.target : undefined;
    if (thing.kind === 'talk') return { found: back ? before : await recordedTalk(thing.key, root), ids: [] };

    // Put back what was taken away, even if it left the board. The notice follows the holder at delivery.
    const now = await freshWork(root);
    const current = thing.kind === 'question' ? aboutQuestion(now, thing) : aboutPiece(now, thing);
    const holders = new Set([before?.agent, current?.agent]);
    const ids = [...holders].filter((id): id is string => !!id && !hasLeft(now.boards, id));
    return { found: back ? before : current, ids };
  };
  server.handle(awayRead, ({ workspaceId }, context) => awayIn(context, workspaceId));
  server.handle(awayDo, async ({ workspaceId, kind, key, asked, act, press }, context) => {
    const [project] = await rootsOf(context, workspaceId);
    if (!project) throw new Error('No project for this workspace');
    const thing = { kind, key, asked };
    const store = takenAway(context);
    const { found, ids } = await awayTarget(store, thing, project.root, act === 'back');
    if (!found) throw new Error('No such thing on record');
    const send = await senders.forPress(context, ...ids);
    const { refused } = await store.act({ ...found, project: project.root }, act, press, send);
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
  return () => {
    stopped = true;
    presses.stop();
    watching.close();
    stopTools();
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

import type { PluginHandlerContext, PluginServerContext } from '@getpaseo/plugin/server';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { catalog, recent } from './shared/recent.ts';
import { readSchedules } from './server/schedules.ts';
import { Membership } from './server/membership.ts';
import { resolveSource } from './server/state-root.ts';
import { readHealth, readNotices, readWaitingDecisions, waitingUnknownFor } from './server/reader.ts';
import { BridgeReader, buildBridge, prNumber, isOpenCard, prFingerprint, readQuietMinutes, unrootedNotices, defaultQuietMinutes, type WaitingDecision } from './server/bridge.ts';
import { CardReader } from './server/council.ts';
import { readLedger } from './server/ledger.ts';
import { fleetLedger } from './shared/ledger.ts';
import { councilCards } from './shared/council.ts';
import { bridgeCards } from './shared/bridge.ts';
import { FlowTool } from './server/flow.ts';
import { flowAct, flowCheck, flowRead, flowSave } from './shared/flow.ts';

export default function contribute(server: PluginServerContext) {
  const fixtureDirectory = process.env.WATCHER_PREVIEW_FIXTURES;
  let membership: Membership | undefined;
  const cards = new CardReader();
  const bridge = new BridgeReader();
  server.handle(recent, async (request) => {
    const source = await resolveSource(fixtureDirectory);
    if (source.kind === 'not-found') return { source: source.kind, expectedPath: source.expectedPath, catalog: [] };
    const directory = source.directory;
    const scheduleRead = async () => {
      const delay = source.kind === 'fixture' ? await readFile(join(directory, '.schedule-delay'), 'utf8').catch(() => '') : '';
      if (delay === 'synthetic delay\n') await new Promise(resolve => setTimeout(resolve, 5000));
      return readSchedules(process.env.PASEO_HOME);
    };
    const [agents, health, schedules] = await Promise.allSettled([
      source.kind === 'fixture' ? readFile(join(directory, 'catalog.json'), 'utf8').then((raw) => catalog.parse(JSON.parse(raw))) : [],
      readHealth(directory),
      request?.schedules ? scheduleRead() : undefined,
    ]);
    return {
      source: source.kind,
      schedules: schedules.status === 'fulfilled' ? schedules.value : undefined,
      health: health.status === 'fulfilled' ? health.value : { state: 'unreadable' as const },
      catalog: agents.status === 'fulfilled' ? agents.value : [],
    };
  });
  server.handle(fleetLedger, async ({ workspaceId, all }, context) =>
    readLedger(await (membership ??= new Membership(context.paseo)).projectRoots(all ? undefined : workspaceId)));
  server.handle(councilCards, async ({ workspaceId, all }, context) => {
    const projects = await (membership ??= new Membership(context.paseo)).projectRoots(all ? undefined : workspaceId);
    if (!projects.length) return { state: 'no-workspace' as const, cards: [], unreadable: 0 };
    const reads = await Promise.allSettled(projects.map(async project => ({ project, ...await cards.council(project.root) })));
    const adopted = reads.flatMap(read => read.status === 'fulfilled' && read.value.adopted ? [read.value] : []);
    if (!adopted.length && reads.some(read => read.status === 'rejected')) throw new Error('Council records unavailable');
    const time = (card: { steps: { time: string; event: string }[] }) =>
      Date.parse(card.steps.filter(step => ['opened', 'stage', 'council-ruled'].includes(step.event)).at(-1)?.time ?? '') || 0;
    return {
      state: adopted.length ? 'found' as const : 'not-adopted' as const,
      unreadable: adopted.reduce((total, read) => total + read.unreadable, 0) + reads.filter(read => read.status === 'rejected').length,
      cards: adopted.flatMap(read => read.cards.map(card => ({ ...card, projectKey: read.project.key })))
        .sort((a, b) => time(b) - time(a) || a.slug.localeCompare(b.slug) || a.projectKey.localeCompare(b.projectKey)),
    };
  });
  server.handle(bridgeCards, async ({ workspaceId, all }, context) => {
    const empty = { cards: [], unreadableCards: [], unrootedNotices: [], unreadable: 0, quietMinutes: defaultQuietMinutes, missing: {} };
    const projects = await (membership ??= new Membership(context.paseo)).projectRoots(all ? undefined : workspaceId);
    if (!projects.length) return { ...empty, state: 'no-workspace' as const };
    const source = await resolveSource(fixtureDirectory);
    const [reads, agentRead, noticeRead, waitingRead] = await Promise.all([
      Promise.allSettled(projects.map(async project => ({ project, ...await cards.cards(project.root) }))),
      bridge.listAgents().then(agents => ({ agents }), (error: unknown) => ({ failed: String(error instanceof Error ? error.message : error) })),
      source.kind === 'not-found' ? { failed: 'the watcher state folder was not found' }
        : readNotices(source.directory).then(notices => ({ notices }), (error: unknown) => ({ failed: String(error instanceof Error ? error.message : error) })),
      source.kind === 'not-found' ? { failed: 'noFolder' as const } : readWaitingDecisions(source.directory, Date.now()),
    ]);
    const adopted = reads.flatMap(read => read.status === 'fulfilled' && read.value.adopted ? [read.value] : []);
    if (!adopted.length && reads.some(read => read.status === 'rejected')) throw new Error('Card records unavailable');
    const now = Date.now();
    const agents = 'agents' in agentRead ? agentRead.agents : undefined;
    const prs = new Map<number, Awaited<ReturnType<BridgeReader['pullRequest']>>>();
    await Promise.all(adopted.flatMap(read => {
      const wanted = new Map<number, string>();
      for (const card of read.cards) {
        const number = prNumber(card.pr);
        if (number !== undefined && isOpenCard(card, read.workflows[card.workflow] ?? [])) wanted.set(number, (wanted.get(number) ?? '') + prFingerprint(card));
      }
      return [...wanted].map(async ([number, fingerprint]) => {
        prs.set(number, await bridge.pullRequest(read.project.root, number, fingerprint));
      });
    }));
    const quiet = new Map(await Promise.all(adopted.map(async read => [read.project.root, await readQuietMinutes(read.project.root)] as const)));
    const roots = new Map<string, string>();
    for (const project of projects) {
      roots.set(project.root, project.root);
      roots.set(await realpath(project.root).catch(() => project.root), project.root);
    }
    const decided = new Map<string, Map<string, WaitingDecision>>();
    if ('cards' in waitingRead) {
      for (const record of waitingRead.cards) {
        const root = roots.get(record.root);
        if (root === undefined) continue;
        const forRoot = decided.get(root) ?? new Map<string, WaitingDecision>();
        forRoot.set(`${record.workflow}/${record.slug}`, record);
        decided.set(root, forRoot);
      }
    }
    const unknownFor = (root: string) => waitingUnknownFor(waitingRead, roots, root);
    const listed = adopted.flatMap(read => buildBridge({
      projectKey: read.project.key, root: read.project.root, cards: read.cards, workflows: read.workflows, agents,
      prs, now, quietMinutes: quiet.get(read.project.root), waitingDecisions: decided.get(read.project.root) ?? new Map(), waitingUnknown: unknownFor(read.project.root),
    }));
    return {
      state: adopted.length ? 'found' as const : 'not-adopted' as const,
      cards: listed,
      unreadableCards: adopted.flatMap(read => read.unreadableCards),
      unrootedNotices: ('notices' in noticeRead ? unrootedNotices(noticeRead.notices) : [])
        .map(({ id, kind, queuedAt }) => ({ id, kind, queuedAt, reason: 'noRoot' })),
      unreadable: adopted.reduce((total, read) => total + read.unreadable, 0) + reads.filter(read => read.status === 'rejected').length,
      quietMinutes: [...quiet.values()][0] ?? defaultQuietMinutes,
      missing: { agents: 'failed' in agentRead ? agentRead.failed : undefined, journal: 'failed' in noticeRead ? noticeRead.failed : undefined, waiting: 'failed' in waitingRead ? { cause: waitingRead.failed } : undefined },
    };
  });
  const flow = new FlowTool();
  const flowRoot = async (workspaceId: string, paseo: PluginHandlerContext['paseo']) =>
    (await (membership ??= new Membership(paseo)).projectRoots(workspaceId))[0]?.root;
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
  return () => {};
}

import type { PluginServerContext } from '@getpaseo/plugin/server';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { activityPage, catalog, recent } from './shared/recent.ts';
import { readSchedules } from './server/schedules.ts';
import { ActivityIndex } from './server/activity-index.ts';
import { Membership } from './server/membership.ts';
import { resolveSource } from './server/state-root.ts';
import { readActivity, readJournal, readHealth, readNotices, readOldWatches, readWaitingDecisions, waitingUnknownReason } from './server/reader.ts';
import { BridgeReader, buildBridge, projectNotices, bridgeNumbers, prNumber, isOpenCard, prFingerprint, readQuietMinutes, orphanNotices, defaultQuietMinutes, type WaitingDecision } from './server/bridge.ts';
import { CardReader } from './server/council.ts';
import { activityDayKey } from './shared/day-key.ts';
import { councilCards } from './shared/council.ts';
import { bridgeCards, watchesBefore } from './shared/bridge.ts';

export default function contribute(server: PluginServerContext) {
  const fixtureDirectory = process.env.WATCHER_PREVIEW_FIXTURES;
  let index: { directory: string; reader: ActivityIndex } | undefined;
  let membership: Membership | undefined;
  const cards = new CardReader();
  const bridge = new BridgeReader();
  server.handle(recent, async (request) => {
    const source = await resolveSource(fixtureDirectory);
    if (source.kind === 'not-found') {
      return { source: source.kind, expectedPath: source.expectedPath, events: [], catalog: [], incomplete: false };
    }
    const directory = source.directory;
    const scheduleRead = async () => {
      const delay = source.kind === 'fixture' ? await readFile(join(directory, '.schedule-delay'), 'utf8').catch(() => '') : '';
      if (delay === 'synthetic delay\n') await new Promise(resolve => setTimeout(resolve, 5000));
      return readSchedules(process.env.PASEO_HOME);
    };
    if (request?.schedulesOnly) {
      return { source: source.kind, events: [], catalog: [], incomplete: false, schedules: await scheduleRead().catch(() => undefined) };
    }
    const [legacy, journal, agents, health, schedules] = await Promise.allSettled([
      readActivity(directory),
      readJournal(directory),
      source.kind === 'fixture' ? readFile(join(directory, 'catalog.json'), 'utf8').then((raw) => catalog.parse(JSON.parse(raw))) : [],
      readHealth(directory),
      scheduleRead(),
    ]);
    if (legacy.status === 'rejected' && (journal.status === 'rejected' || !journal.value.events.length)) {
      throw new Error('Watcher history is unavailable');
    }
    return {
      source: source.kind,
      schedules: schedules.status === 'fulfilled' ? schedules.value : undefined,
      events: [
        ...(legacy.status === 'fulfilled' ? legacy.value.map((event) => ({
          ...event, watchId: event.watchId ?? event.loggedWatchId,
        })) : []),
        ...(journal.status === 'fulfilled' ? journal.value.events : []),
      ],
      health: health.status === 'fulfilled' ? health.value : { state: 'unreadable' as const },
      catalog: agents.status === 'fulfilled' ? agents.value : [],
      incomplete: legacy.status === 'rejected' || agents.status === 'rejected'
        || journal.status === 'rejected' || journal.value.incomplete,
    };
  });
  server.handle(activityPage, async (request, context) => {
    const source = await resolveSource(fixtureDirectory);
    if (source.kind === 'not-found') {
      index = undefined;
      return { source: source.kind, expectedPath: source.expectedPath, events: [], catalog: [],
        incomplete: false, total: 0, generation: '', replace: true, hasOlder: false, seq: 0 };
    }
    const directory = source.directory;
    const reader = index?.directory === directory ? index.reader : new ActivityIndex(directory);
    index = { directory, reader };
    const [page, watcherHealth, agents] = await Promise.all([
      reader.read(request, () => membership ??= new Membership(context.paseo), async () => {
        const scope = request.scope;
        if (!scope || 'pending' in scope) return { events: [], incomplete: false };
        const day = request.day ?? activityDayKey(Intl.DateTimeFormat().resolvedOptions().timeZone)(new Date().toISOString())!;
        try {
          const roots = await (membership ??= new Membership(context.paseo)).projectRoots(scope.choice === 'all' ? undefined : scope.workspaceId);
          const reads = await Promise.allSettled(roots.map(async project => ({ project, ...await cards.timeline(project.root, day) })));
          return {
            incomplete: reads.some(result => result.status === 'rejected' || !!result.value.unreadable),
            events: reads.flatMap(result => result.status !== 'fulfilled' ? [] : result.value.events.map(event => ({
              id: event.id, time: event.time, message: event.detail ?? '', raw: '',
              subject: null, registrar: null, recipient: null, cardEvent: event, projectKey: result.value.project.key,
            }))),
          };
        } catch {
          return { events: [], incomplete: true };
        }
      }),
      readHealth(directory).catch(() => ({ state: 'unreadable' as const })),
      source.kind === 'fixture' ? readFile(join(directory, 'catalog.json'), 'utf8')
        .then(raw => catalog.parse(JSON.parse(raw))).catch(() => null) : [],
    ]);
    return { ...page, source: source.kind, health: watcherHealth, catalog: agents ?? [],
      incomplete: page.incomplete || agents === null };
  });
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
    const empty = { cards: [], unclassified: [], unreadableCards: [], unrootedNotices: [], idleOfficers: [], orphanNotices: [], unreadable: 0, quietMinutes: defaultQuietMinutes, missing: {},
      numbers: { stalled: 0, undelivered: 0, idleFirstOfficers: 0, deliveredToday: 0 },
      oldWatches: { before: watchesBefore, count: 0, rows: [] } };
    const projects = await (membership ??= new Membership(context.paseo)).projectRoots(all ? undefined : workspaceId);
    if (!projects.length) return { ...empty, state: 'no-workspace' as const };
    const source = await resolveSource(fixtureDirectory);
    const [reads, agentRead, noticeRead, oldRead, waitingRead] = await Promise.all([
      Promise.allSettled(projects.map(async project => ({ project, ...await cards.cards(project.root) }))),
      bridge.listAgents().then(agents => ({ agents }), (error: unknown) => ({ failed: String(error instanceof Error ? error.message : error) })),
      source.kind === 'not-found' ? { failed: 'the watcher state folder was not found' }
        : readNotices(source.directory).then(notices => ({ notices }), (error: unknown) => ({ failed: String(error instanceof Error ? error.message : error) })),
      source.kind === 'not-found' ? { count: 0, rows: [] } : readOldWatches(source.directory, watchesBefore).catch(() => ({ count: 0, rows: [] })),
      source.kind === 'not-found' ? { failed: 'the watcher state folder was not found' } : readWaitingDecisions(source.directory, Date.now()),
    ]);
    const adopted = reads.flatMap(read => read.status === 'fulfilled' && read.value.adopted ? [read.value] : []);
    if (!adopted.length && reads.some(read => read.status === 'rejected')) throw new Error('Card records unavailable');
    const now = Date.now();
    const agents = 'agents' in agentRead ? agentRead.agents : undefined;
    const roots = new Map<string, string>();
    for (const project of projects) {
      roots.set(project.root, project.root);
      roots.set(await realpath(project.root).catch(() => project.root), project.root);
    }
    const projected = 'notices' in noticeRead ? projectNotices(noticeRead.notices, roots) : undefined;
    const notices = projected?.scoped;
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
    const unknownFor = (root: string) => waitingUnknownReason(waitingRead, roots, root);
    const built = adopted.map(read => buildBridge({
      projectKey: read.project.key, root: read.project.root, cards: read.cards, workflows: read.workflows, agents,
      notices, prs, now, quietMinutes: quiet.get(read.project.root), waitingDecisions: decided.get(read.project.root) ?? new Map(), waitingUnknown: unknownFor(read.project.root),
    }));
    const listed = built.flatMap(item => item.cards).sort((a, b) =>
      Date.parse(b.updated ?? '') - Date.parse(a.updated ?? '') || a.slug.localeCompare(b.slug));
    const idleOfficers = new Map(built.flatMap(item => [...item.firstOfficers]));
    return {
      state: adopted.length ? 'found' as const : 'not-adopted' as const,
      cards: listed,
      unclassified: built.flatMap(item => item.unclassified),
      unreadableCards: adopted.flatMap(read => read.unreadableCards),
      unrootedNotices: (projected?.unrooted ?? []).map(({ id, kind, queuedAt }) => ({ id, kind, queuedAt, reason: 'noRoot' })),
      idleOfficers: [...idleOfficers.values()].map(agent => ({ id: agent.id.slice(0, 8), name: agent.name, status: agent.status || undefined })),
      unreadable: adopted.reduce((total, read) => total + read.unreadable, 0) + reads.filter(read => read.status === 'rejected').length,
      numbers: bridgeNumbers(listed, idleOfficers.size, notices ?? [], now),
      quietMinutes: [...quiet.values()][0] ?? defaultQuietMinutes,
      orphanNotices: orphanNotices(notices ?? [], listed),
      missing: { agents: 'failed' in agentRead ? agentRead.failed : undefined, journal: 'failed' in noticeRead ? noticeRead.failed : undefined, waiting: 'failed' in waitingRead ? waitingRead.failed : undefined },
      oldWatches: { before: watchesBefore, ...oldRead },
    };
  });
  return () => {};
}

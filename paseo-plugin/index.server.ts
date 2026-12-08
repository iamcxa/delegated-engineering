import type { PluginServerContext } from '@getpaseo/plugin/server';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { activityPage, catalog, recent } from './shared/recent.ts';
import { readSchedules } from './server/schedules.ts';
import { ActivityIndex } from './server/activity-index.ts';
import { Membership } from './server/membership.ts';
import { resolveSource } from './server/state-root.ts';
import { readActivity, readJournal, readHealth } from './server/reader.ts';
import { readCouncil } from './server/council.ts';
import { councilCards } from './shared/council.ts';

export default function contribute(server: PluginServerContext) {
  const fixtureDirectory = process.env.WATCHER_PREVIEW_FIXTURES;
  let index: { directory: string; reader: ActivityIndex } | undefined;
  let membership: Membership | undefined;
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
      reader.read(request, () => membership ??= new Membership(context.paseo)),
      readHealth(directory).catch(() => ({ state: 'unreadable' as const })),
      source.kind === 'fixture' ? readFile(join(directory, 'catalog.json'), 'utf8')
        .then(raw => catalog.parse(JSON.parse(raw))).catch(() => null) : [],
    ]);
    return { ...page, source: source.kind, health: watcherHealth, catalog: agents ?? [],
      incomplete: page.incomplete || agents === null };
  });
  server.handle(councilCards, async ({ workspaceId }, context) => {
    const list = await context.paseo.workspaces.list({ filter: { idPrefix: workspaceId, includeBackground: true }, page: { limit: 20 } });
    const workspace = list.entries.find(entry => entry.id === workspaceId);
    if (!workspace) return { state: 'no-workspace' as const, cards: [], unreadable: 0 };
    const read = await readCouncil(workspace.projectRootPath);
    return read ? { state: 'found' as const, ...read } : { state: 'not-adopted' as const, cards: [], unreadable: 0 };
  });
  return () => {};
}

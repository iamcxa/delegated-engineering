import type { PluginButtonRegistration, PluginClientContext } from '@getpaseo/plugin/client';
import type { PluginText } from '@getpaseo/plugin/client';
import { messages } from './client/messages';
import { WatcherPanel } from './client/panel';
import { CouncilPanel } from './client/council';

export default function contribute(client: PluginClientContext) {
  const panelId = 'activity';
  const removePanel = client.addWorkspacePanel({
    id: panelId,
    title: messages.message('title'),
    icon: 'Activity',
    context: 'workspace',
    locations: ['explorer'],
    Component: WatcherPanel,
  });
  const councilId = 'council';
  const removeCouncil = client.addWorkspacePanel({
    id: councilId,
    title: messages.message('councilTitle'),
    icon: 'Scale',
    context: 'workspace',
    locations: ['explorer'],
    Component: CouncilPanel,
  });
  const buttons = new Map<string, PluginButtonRegistration<PluginText>>();
  let generation = 0;

  async function refreshButtons() {
    const current = ++generation;
    const active = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await client.paseo.workspaces.list({ page: { limit: 100, cursor } });
      if (current !== generation) return;
      for (const workspace of page.entries) active.add(workspace.id);
      cursor = page.pageInfo.hasMore ? page.pageInfo.nextCursor ?? undefined : undefined;
    } while (cursor);

    for (const [id, button] of buttons) {
      if (active.has(id)) continue;
      button.remove();
      buttons.delete(id);
    }
    for (const workspaceId of active) {
      if (buttons.has(workspaceId)) continue;
      buttons.set(workspaceId, client.addHeaderButton({
        id: 'watcher',
        workspaceId,
        button: {
          title: messages.message('open'),
          icon: 'Activity',
          behavior: {
            kind: 'action',
            onPress: () => client.openPanel(panelId, { workspaceId, location: 'explorer' }),
          },
        },
      }));
    }
  }

  const refresh = () => void refreshButtons().catch((error: unknown) => console.error('Watcher header registration failed', error));
  const unsubscribe = client.paseo.workspaces.subscribe(refresh);
  refresh();
  return () => {
    generation++;
    unsubscribe();
    for (const button of buttons.values()) button.remove();
    removePanel();
    removeCouncil();
  };
}

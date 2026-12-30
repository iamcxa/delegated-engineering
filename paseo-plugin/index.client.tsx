import type { PluginButtonRegistration, PluginClientContext } from '@getpaseo/plugin/client';
import type { PluginText } from '@getpaseo/plugin/client';
import { messages } from './client/messages';
import { WatcherPanel } from './client/panel';
import { FlowPanel } from './client/flow.tsx';
import { WorkPanel } from './client/work/panel.tsx';
import { addPill } from './client/work/pill.tsx';
import { watch } from './client/work/stopped.ts';
import { sayIn, words } from './client/work/words.ts';

export default function contribute(client: PluginClientContext) {
  const panelId = 'activity';
  const zh = /^zh/i.test(navigator.language);
  const removePanel = client.addWorkspacePanel({
    id: panelId,
    title: messages.message('title'),
    icon: 'Activity',
    context: 'workspace',
    locations: ['explorer'],
    Component: WatcherPanel,
  });
  const removeWork = client.addWorkspacePanel({
    id: 'work',
    title: zh ? sayIn(true)('panelName') : words.message('panelName'),
    icon: 'CircleAlert',
    context: 'workspace',
    locations: ['explorer'],
    Component: WorkPanel,
  });
  const stopWatching = watch.start(client.paseo.agents);
  const removePill = addPill(client, sayIn(zh)('waiting'));
  const flowPanelId = 'flow';
  const removeFlow = client.addWorkspacePanel({
    id: flowPanelId,
    title: zh ? '流程編輯器' : 'Workflow editor',
    icon: 'Workflow',
    Component: FlowPanel,
  });
  const removeFlowCommand = client.addCommandCenterItem({
    id: 'open-flow',
    title: zh ? '開啟流程編輯器' : 'Open workflow editor',
    icon: 'Workflow',
    context: 'workspace',
    keywords: ['workflow', 'flow', '流程'],
    onSelect: ({ openPanel }) => openPanel(flowPanelId),
  });
  const buttons = new Map<string, PluginButtonRegistration<PluginText>[]>();
  let generation = 0;

  const headerButton = (workspaceId: string, id: string, title: PluginText, icon: string, panel: string) =>
    client.addHeaderButton({
      id,
      workspaceId,
      button: {
        title,
        icon,
        behavior: {
          kind: 'action',
          onPress: () => client.openPanel(panel, { workspaceId, location: 'explorer' }),
        },
      },
    });

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: older than this limit
  async function refreshButtons() {
    const current = ++generation;
    const active = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await client.paseo.workspaces.list({ page: { limit: 100, cursor } });
      if (current !== generation) return;
      for (const workspace of page.entries) active.add(workspace.id);
      cursor = page.pageInfo.hasMore ? (page.pageInfo.nextCursor ?? undefined) : undefined;
    } while (cursor);

    for (const [id, button] of buttons) {
      if (active.has(id)) continue;
      for (const each of button) each.remove();
      buttons.delete(id);
    }
    for (const workspaceId of active) {
      if (buttons.has(workspaceId)) continue;
      buttons.set(workspaceId, [
        headerButton(workspaceId, 'watcher', messages.message('open'), 'Activity', panelId),
        headerButton(
          workspaceId,
          'work',
          zh ? sayIn(true)('openWork') : words.message('openWork'),
          'CircleAlert',
          'work',
        ),
      ]);
    }
  }

  const refresh = () =>
    void refreshButtons().catch((error: unknown) => console.error('Watcher header registration failed', error));
  const unsubscribe = client.paseo.workspaces.subscribe(refresh);
  refresh();
  return () => {
    generation++;
    unsubscribe();
    for (const button of [...buttons.values()].flat()) button.remove();
    removePanel();
    removeWork();
    removePill();
    stopWatching();
    removeFlowCommand();
    removeFlow();
  };
}

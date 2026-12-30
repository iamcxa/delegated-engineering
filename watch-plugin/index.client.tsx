import type { PluginButtonRegistration, PluginClientContext } from '@getpaseo/plugin/client';
import type { PluginText } from '@getpaseo/plugin/client';
import { WorkPanel } from './client/work/panel.tsx';
import { addPill } from './client/work/pill.tsx';
import { watch } from './client/work/stopped.ts';
import { sayIn, words } from './client/work/words.ts';

export default function contribute(client: PluginClientContext) {
  const zh = /^zh/i.test(navigator.language);
  const removeWork = client.addWorkspacePanel({
    id: 'work',
    title: zh ? sayIn(true)('panelName') : words.message('panelName'),
    icon: 'CircleAlert',
    context: 'workspace',
    locations: ['explorer'],
    Component: WorkPanel,
  });
  const stopWatching = watch.start(client);
  const removePill = addPill(client, sayIn(zh)('waiting'));

  const buttons = new Map<string, PluginButtonRegistration<PluginText>>();
  let generation = 0;
  const refresh = async () => {
    const turn = ++generation;
    const ids = new Set<string>();
    const { workspaces } = client.paseo;
    let cursor: string | undefined;
    do {
      const { entries, pageInfo } = await workspaces.list({ page: { cursor, limit: 100 } });
      if (turn !== generation) return;
      for (const { id } of entries) ids.add(id);
      cursor = pageInfo.hasMore ? (pageInfo.nextCursor ?? undefined) : undefined;
    } while (cursor);
    reconcile(ids);
  };
  const reconcile = (ids: Set<string>) => {
    for (const [id, registration] of buttons) {
      if (ids.has(id)) continue;
      registration.remove();
      buttons.delete(id);
    }
    for (const workspaceId of ids) {
      if (buttons.has(workspaceId)) continue;
      const button = client.addHeaderButton({
        workspaceId,
        id: 'work',
        button: {
          title: zh ? sayIn(true)('openWork') : words.message('openWork'),
          icon: 'CircleAlert',
          behavior: { kind: 'action', onPress: () => client.openPanel('work', { workspaceId, location: 'explorer' }) },
        },
      });
      buttons.set(workspaceId, button);
    }
  };
  const update = () =>
    void refresh().catch((error: unknown) => console.error('Panel header registration failed', error));
  const unsubscribe = client.paseo.workspaces.subscribe(update);
  update();
  return () => {
    generation++;
    unsubscribe();
    for (const button of buttons.values()) button.remove();
    removeWork();
    removePill();
    stopWatching();
  };
}

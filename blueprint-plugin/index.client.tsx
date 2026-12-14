import type { PluginClientContext } from '@getpaseo/plugin/client';
import { ICON } from './client/icon.ts';
import { BlueprintPanel, paneParams } from './client/pane.tsx';
import { CardPill } from './client/pill.tsx';
import { MapSettings } from './client/settings.tsx';

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addWorkspacePanel({
      id: 'blueprint',
      title: 'Blueprint',
      icon: ICON,
      // The Explorer tab follows the agent tab in view; a tab opened with an agent is the center one.
      locations: ['explorer', 'workspace'],
      params: paneParams,
      identity: params => (params.agentId === undefined ? 'side' : 'center'),
      Component: BlueprintPanel,
    }),
    client.addComposerPillItem({ id: 'card', title: 'Blueprint', Component: CardPill }),
    client.addSettingsScreen({ id: 'map', title: 'Blueprint', icon: ICON, Component: MapSettings }),
  ];
  return () => { for (const remove of removers) remove(); };
}

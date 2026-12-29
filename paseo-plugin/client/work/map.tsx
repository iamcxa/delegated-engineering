import { useState } from 'react';
import { useWorkspaceLayout } from '@getpaseo/plugin/client';
import { IconButton } from './acts.tsx';
import { Words, useScreen } from './parts.tsx';

// The map is another plugin's own tab, shown for an agent; Paseo opens it by name and throws when it is not there.
export function SeeMap() {
  const { say, stepAside, workspaceId } = useScreen();
  const layout = useWorkspaceLayout(workspaceId);
  const [trouble, setTrouble] = useState<'noMap' | 'noAgentForMap'>();
  const go = () => {
    const { focusedTabId, tabs } = layout.get();
    const agents = tabs.filter(tab => tab.panelId === 'paseo/agent');
    const agentId = (agents.find(tab => tab.id === focusedTabId) ?? agents[0])?.params.agentId;
    if (agentId === undefined) return setTrouble('noAgentForMap');
    try {
      layout.open({ panelId: 'blueprint/blueprint', params: { agentId } });
      stepAside();
    } catch {
      setTrouble('noMap');
    }
  };
  if (trouble) {
    return (
      <Words as="note" tone="muted" style={{ flexShrink: 1 }}>
        {say(trouble)}
      </Words>
    );
  }
  return <IconButton act="map" testID="work-map" word={say('seeMap')} short={say('seeMap')} onPress={go} />;
}

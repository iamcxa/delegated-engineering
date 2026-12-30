import { useRef } from 'react';
import type { PluginAgentSnapshot } from '@getpaseo/plugin';
import { useAgent, useWorkspaceLayout } from '@getpaseo/plugin/client';
import type { Maker } from '../../shared/work.ts';
import { agentOf, type Tab } from './open-agent-tab.ts';

// What Paseo itself says of an agent now.
export const makerOf = (agent: PluginAgentSnapshot): Maker => ({
  name: agent.title,
  created: agent.createdAt,
  parent: agent.parentAgentId,
  task: agent.labels.task ?? null,
  ticket: agent.labels.ticket ?? null,
});

// The agent he has open. A file or another panel in front keeps the agent he had open before it.
export function useOpenAgent(workspaceId: string, compact: boolean) {
  const layout = useWorkspaceLayout(workspaceId);
  const tab = useWorkspaceLayout(workspaceId, state => state.tabs.find(one => one.id === state.focusedTabId));
  const focused = agentOf(tab as Tab | undefined);
  const last = useRef<string>(undefined);
  if (focused) last.current = focused;
  const id = last.current;
  const live = useAgent(id ?? '', makerOf);
  // A remembered agent or the parent of a helper is useful for filtering, but is not the conversation in view.
  const covered = compact || tab?.paneId === null;
  const beside = !covered && tab?.panelId === 'paseo/agent' ? focused : undefined;
  const reveal = covered ? () => layout.explorer.hide() : undefined;
  return {
    id,
    conversation: tab?.panelId === 'paseo/file' ? id : focused,
    live: live ?? undefined,
    beside,
    reveal,
  };
}

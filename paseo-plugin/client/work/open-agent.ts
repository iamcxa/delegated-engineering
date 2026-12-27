import { useRef } from 'react';
import { useAgent, useWorkspaceLayout } from '@getpaseo/plugin/client';
import type { Maker } from '../../shared/work.ts';
import { agentOf, type Tab } from './open-agent-tab.ts';

// The agent he has open. A file or another panel in front keeps the agent he had open before it.
export function useOpenAgent(workspaceId: string): { id?: string; live?: Maker } {
  const focused = useWorkspaceLayout(workspaceId, state =>
    agentOf(state.tabs.find(tab => tab.id === state.focusedTabId) as Tab | undefined),
  );
  const last = useRef<string>(undefined);
  if (focused) last.current = focused;
  const id = last.current;
  const live = useAgent(id ?? '', agent => ({
    name: agent.title,
    created: agent.createdAt,
    parent: agent.parentAgentId,
    task: agent.labels.task ?? null,
    ticket: agent.labels.ticket ?? null,
  }));
  return { id, live: live ?? undefined };
}

export type Tab = { id: string; panelId: string; params: Readonly<Record<string, unknown>> };
// The agent whose conversation a tab shows. A provider's own helper has no work of its own, so its agent counts.
export function agentOf(tab?: Tab) {
  const id = tab?.panelId === 'paseo/subagent' ? tab.params.parentAgentId : tab?.params.agentId;
  return tab?.panelId.startsWith('paseo/') && typeof id === 'string' ? id : undefined;
}

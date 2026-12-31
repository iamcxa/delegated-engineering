import type { PluginWorkspaceLayout } from '@getpaseo/plugin/client';

export function openQuestionPanel(workspace: Pick<PluginWorkspaceLayout, 'open'>) {
  const options = { placement: { type: 'explorer' } } as const;
  try {
    workspace.open({ panelId: 'watch/work' }, options);
  } catch {
    workspace.open({ panelId: 'progress/progress' }, options);
  }
}

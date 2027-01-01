import type { PluginWorkspaceLayout } from '@getpaseo/plugin/client';

export function openQuestionPanel(workspace: Pick<PluginWorkspaceLayout, 'open'>) {
  workspace.open({ panelId: 'watch/work' }, { placement: { type: 'explorer' } });
}

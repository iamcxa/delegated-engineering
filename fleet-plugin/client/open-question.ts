import type { PluginWorkspaceLayout } from '@getpaseo/plugin/client';

export function openQuestionPanel(workspace: Pick<PluginWorkspaceLayout, 'open'>) {
  try {
    workspace.open({ panelId: 'watch/work' }, { placement: { type: 'explorer' } });
    return true;
  } catch (error) {
    if (error instanceof Error && error.message === 'Panel "watch/work" is not registered') return false;
    throw error;
  }
}

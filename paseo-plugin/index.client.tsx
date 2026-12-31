import type { PluginClientContext } from '@getpaseo/plugin/client';
import { FlowPanel } from './client/flow.tsx';

export default function contribute(client: PluginClientContext) {
  const zh = /^zh/i.test(navigator.language);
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
  return () => {
    removeFlowCommand();
    removeFlow();
  };
}

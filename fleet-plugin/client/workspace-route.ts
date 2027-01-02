export const noWatchNote = '這台沒有 Watch';

export function workspaceRoute(remote: boolean, watchMissing = false) {
  return remote || watchMissing ? { kind: 'workspace', label: '開工作區' } as const : { kind: 'watch', label: '看詳情' } as const;
}

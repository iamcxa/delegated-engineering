export function workspaceRoute(remote: boolean) {
  return remote ? { kind: 'workspace', label: '開工作區' } as const : { kind: 'watch', label: '看詳情' } as const;
}

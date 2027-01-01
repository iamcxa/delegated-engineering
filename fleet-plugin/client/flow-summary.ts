function countClause(count: number | null | undefined, unit: string, subject: string, fallback: string) {
  return count == null ? { count: null, text: `${subject}${fallback}` } : { count, text: unit };
}

export function outputSummary(
  { issues, prs, merges, releases }: { issues: number | null; prs: number | null; merges?: number; releases?: number },
  fallback: string,
) {
  return [
    { label: '進', clauses: [countClause(issues, ' 個 issue／14 天', '近 14 天的 issue ', fallback)] },
    { label: '做', clauses: [countClause(prs, ' 個 PR 開著', '開著的 PR ', fallback)] },
    { label: '出', clauses: [
      countClause(merges, ' 個合併（今天）', '今天的合併', fallback),
      countClause(releases, ' 次發版', '今天的發版', fallback),
    ] },
  ];
}

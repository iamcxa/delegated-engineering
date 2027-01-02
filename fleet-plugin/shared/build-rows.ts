import { inTimeline, type FleetEvent } from './events.ts';
import { githubRepository } from './github.ts';
import type { AnswerSummary, Row, Workspace } from './inventory.ts';
import { isHis, permissionIsHis, standingOf } from './standing.ts';

type Page<T> = { entries: readonly T[]; pageInfo?: { hasMore: boolean; nextCursor?: string | null } };
export type Machine = Pick<Row, 'serverId' | 'machine' | 'remote'>;
export type MachineRead = {
  rows: Row[]; workspaces: Workspace[]; unread: string[]; events: FleetEvent[];
  answers?: AnswerSummary | null; answersUnread?: boolean; progressUnread?: boolean;
};
type SourceWorkspace = {
  id: string; name: string; title?: string | null; projectId: string | null;
  projectCustomName?: string | null; projectDisplayName?: string | null; archivingAt?: string | null;
  status: string; setupStatus?: string | null; projectKind?: string | null;
  project?: { checkout?: { remoteUrl?: string | null } | null } | null;
  gitRuntime?: { remoteUrl?: string | null } | null;
};
type SourceAgent = {
  id: string; workspaceId?: string | null; archivedAt?: string | null; internal?: boolean;
  labels?: Readonly<Record<string, string>> | null; attentionTimestamp?: string | null;
  status: string; attentionReason?: string | null; title: string | null; requiresAttention?: boolean;
  lastError?: string | null; updatedAt: string; pendingPermissions?: readonly unknown[] | null;
};
type LocalProgress = {
  questions: ReadonlyMap<string, { title: string | null; since: string | null }>;
  events: readonly (FleetEvent & { workspaceId: string })[];
  unread: boolean;
  answers: AnswerSummary | null;
};

export async function allPages<T>(list: (cursor?: string) => Promise<Page<T>>) {
  const entries: T[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await list(cursor);
    entries.push(...page.entries);
    if (!page.pageInfo?.hasMore) break;
    cursor = page.pageInfo.nextCursor ?? undefined;
    if (!cursor || seen.has(cursor)) throw new Error('Invalid Paseo page cursor');
    seen.add(cursor);
  } while (cursor);
  return entries;
}

export function buildRows(
  machine: Machine,
  workspaces: readonly SourceWorkspace[],
  agents: readonly { agent: SourceAgent }[] | null,
  progress?: LocalProgress,
  now = Date.now(),
): MachineRead {
  const open = new Map(workspaces.filter(ws => !ws.archivingAt).map(ws => [ws.id, ws]));
  const progressUnread = Boolean(progress?.unread);
  const stateIncomplete = progressUnread || agents === null;
  const unread = [];
  if (agents === null) unread.push(machine.machine + '的代理');
  if (progress?.unread) unread.push('這台機器的 Progress');

  const permits = new Map<string, { agentId: string; title: string | null; since: string | null }>();
  const errors = new Map<string, { since: string | null; reason: string }>();
  const eventClock = new Date(now);
  const events: FleetEvent[] = [];
  const location = (workspace: NonNullable<ReturnType<typeof open.get>>) => ({
    workspaceId: workspace.id, serverId: machine.serverId,
    project: workspace.projectCustomName || workspace.projectDisplayName || undefined,
    workspace: workspace.title || workspace.name,
    machine: machine.remote ? machine.machine : undefined,
  });
  for (const { workspaceId, ...event } of progress?.events ?? []) {
    const workspace = open.get(workspaceId);
    if (workspace) events.push({ ...event, ...location(workspace) });
  }
  if (agents !== null) {
    const byId = new Map(agents.map(({ agent }) => [agent.id, agent]));
    for (const { agent } of agents) {
      if (!agent.workspaceId || agent.archivedAt || agent.internal) continue;
      const workspace = open.get(agent.workspaceId);
      if (!workspace) continue;
      const parentId = agent.labels?.['paseo.parent-agent-id'];
      const at = agent.attentionTimestamp;
      if (!machine.remote && !parentId && agent.status !== 'closed' && agent.attentionReason === 'finished' && at && inTimeline(at, eventClock)) {
        events.push({ ...location(workspace), id: machine.serverId + '/' + agent.id + '/' + at,
          at, title: agent.title || (workspace.title || workspace.name), kind: 'finished', unread: agent.requiresAttention });
      }
      if (agent.lastError) {
        const updated = Date.parse(agent.updatedAt);
        const current = errors.get(agent.workspaceId);
        const firstLine = agent.lastError.split(/\r\n?|\n/, 1)[0].trim();
        const reason = firstLine ? '代理停在錯誤：' + firstLine : '代理停在錯誤';
        // Viewing clears attention while leaving the errored agent's updatedAt intact.
        if (Number.isFinite(updated) && updated <= now) {
          if (!current?.since || updated > Date.parse(current.since)) errors.set(agent.workspaceId, { since: agent.updatedAt, reason });
        } else if (current === undefined) {
          errors.set(agent.workspaceId, { since: null, reason });
        }
      }
      if (agent.status === 'closed' || !agent.pendingPermissions?.length) continue;
      const parent = parentId ? byId.get(parentId) : undefined;
      const liveParent = parent && !parent.archivedAt && parent.status !== 'closed' ? parent.id : undefined;
      const since = (agent.attentionReason === 'permission' ? agent.attentionTimestamp : null) ?? agent.updatedAt;
      if (!permissionIsHis(liveParent, since, now)) continue;
      const current = permits.get(agent.workspaceId);
      if (current && (current.since ?? '') <= (since ?? '')) continue;
      permits.set(agent.workspaceId, { agentId: agent.id, title: agent.title, since });
    }
  }

  const rows: Row[] = [];
  const spaces: Workspace[] = [];
  for (const ws of open.values()) {
    const base = {
      ...machine, workspaceId: ws.id, workspace: ws.title || ws.name,
      project: ws.projectCustomName || ws.projectDisplayName || null,
    };
    const question = progress?.questions.get(ws.id);
    const permit = permits.get(ws.id);
    const error = errors.get(ws.id);
    const setupFailed = ws.setupStatus === 'failed';
    let state: Workspace['state'];
    if (question && isHis(standingOf({ waits: true }, { reach: 'open' }))) {
      state = 'waiting';
      rows.push({ ...base, ...question, target: { kind: 'progress' } });
    } else if (permit) {
      state = 'waiting';
      rows.push({ ...base, title: permit.title, since: permit.since, target: { kind: 'permission', agentId: permit.agentId } });
    } else if (setupFailed || error || ws.status === 'failed') {
      state = 'stuck';
      rows.push({ ...base, title: null, since: setupFailed ? null : error?.since ?? null,
        target: { kind: 'stuck', reason: setupFailed ? '工作區建立失敗' : error?.reason ?? null } });
    } else {
      state = stateIncomplete ? null : ['running', 'waiting', 'needs_input'].includes(ws.status) ? 'running' : 'parked';
    }
    const checkoutRemote = ws.project?.checkout?.remoteUrl;
    const runtimeRemote = ws.gitRuntime?.remoteUrl;
    const remote = runtimeRemote ?? checkoutRemote;
    spaces.push({ ...base, state, projectId: ws.projectId, repository: githubRepository(remote),
      repositoryUnread: ws.projectKind === 'git' && runtimeRemote === undefined && checkoutRemote === undefined,
      stateIncomplete: state !== 'waiting' && stateIncomplete });
  }
  return { rows, workspaces: spaces, unread, events, answers: progress?.answers, answersUnread: progress?.unread, progressUnread };
}

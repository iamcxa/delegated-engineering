import { execFile } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { BridgeCard, WaitingUnknown } from '../shared/bridge.ts';
import type { WorkflowCard } from './council.ts';
import type { Notice } from './reader.ts';

const run = promisify(execFile);

export const defaultQuietMinutes = 30;

export async function readQuietMinutes(root: string, configDirectory = process.env.WATCHER_CONFIG_DIR ?? join(homedir(), '.config', 'delegated-engineering', 'watcher')) {
  try {
    const projects = JSON.parse(await readFile(join(configDirectory, 'projects.json'), 'utf8')) as unknown;
    const real = await realpath(root).catch(() => root);
    if (!Array.isArray(projects)) return defaultQuietMinutes;
    for (const entry of projects as { root?: unknown; stopped_minutes?: unknown }[]) {
      if (typeof entry?.root !== 'string' || (await realpath(entry.root).catch(() => entry.root)) !== real) continue;
      const minutes = entry.stopped_minutes;
      return typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0 ? minutes : defaultQuietMinutes;
    }
  } catch {
    return defaultQuietMinutes;
  }
  return defaultQuietMinutes;
}

export type Agent = {
  id: string; name?: string; status: string; cwd?: string; updatedAt?: string;
  task?: string; stage?: string; parent?: string;
};
export type PullRequest = { number: number; state: string; draft: boolean };
type Flags = { name: string; initial?: true; gate?: true; terminal?: true };

const agentRow = z.object({
  id: z.string(),
  name: z.string().nullish(),
  status: z.string().nullish(),
  cwd: z.string().nullish(),
  updatedAt: z.string().nullish(),
  archivedAt: z.string().nullish(),
  labels: z.record(z.string(), z.string()).nullish(),
});

export function parseAgents(raw: string, home = homedir()): Agent[] {
  const parsed = JSON.parse(raw) as unknown;
  const rows = Array.isArray(parsed) ? parsed : (parsed as { agents?: unknown })?.agents;
  if (!Array.isArray(rows)) throw new Error('paseo ls printed no agent list');
  return rows.flatMap(row => {
    const agent = agentRow.safeParse(row);
    if (!agent.success || agent.data.archivedAt) return [];
    const { id, name, status, cwd, updatedAt, labels } = agent.data;
    return [{
      id, name: name ?? undefined, status: status ?? '', updatedAt: updatedAt ?? undefined,
      cwd: cwd ? (cwd.startsWith('~') ? join(home, cwd.slice(1)) : cwd) : undefined,
      task: labels?.task, stage: labels?.stage, parent: labels?.['paseo.parent-agent-id'],
    }];
  });
}

export function prNumber(value: string | undefined) {
  const match = value && /(\d+)\D*$/u.exec(value.trim());
  return match ? Number(match[1]) : undefined;
}

function workersOf(card: WorkflowCard, stage: string | undefined, root: string, agents: Agent[]) {
  const tree = card.worktree ? join(root, card.worktree) : undefined;
  const inRoot = (agent: Agent) => agent.cwd === root || !!agent.cwd?.startsWith(root + '/');
  const related = agents.filter(agent => (tree && agent.cwd === tree) || (agent.task === card.slug && inRoot(agent)));
  const current = related.filter(agent => !agent.stage || !stage || agent.stage === stage);
  const rank = (agent: Agent) => (tree && agent.cwd === tree ? 4 : 0) + (agent.stage && agent.stage === stage ? 2 : 0) + (agent.status !== 'closed' ? 1 : 0);
  current.sort((a, b) => rank(b) - rank(a) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
  return { worker: current[0], otherStage: related.length > 0 && current.length === 0 };
}

export type WaitingProblem = { cause: 'noUntil' | 'noTime' | 'unparseable' | 'impossibleDate' | 'multiline' | 'notString'; value: string };
export type WaitingDecision = { state: 'waiting' | 'malformed' | 'none' | 'unreadable'; reason?: string; until?: string; problem?: WaitingProblem; cause?: Exclude<WaitingUnknown['cause'], 'notWritten' | 'stale' | 'unreadableFile' | 'noFolder' | 'notListed' | 'absent' | 'noDecision'> };

export function isOpenCard(card: WorkflowCard, states: Flags[]) {
  if (card.archived || card.removed) return false;
  if (states.find(state => state.name === card.status)?.terminal || (card.verdict && card.completed)) return false;
  return true;
}

export function prFingerprint(card: WorkflowCard) {
  return JSON.stringify([card.pr, card.status, card.updated, card.fileUpdated]);
}

export function buildBridge(input: {
  projectKey: string;
  root: string;
  cards: WorkflowCard[];
  workflows: Record<string, Flags[]>;
  agents: Agent[] | undefined;
  prs: Map<number, PullRequest | string>;
  now: number;
  quietMinutes?: number;
  waitingDecisions?: Map<string, WaitingDecision>;
  waitingUnknown?: WaitingUnknown;
}): BridgeCard[] {
  const byId = new Map((input.agents ?? []).map(agent => [agent.id, agent]));
  const cards: BridgeCard[] = [];
  for (const card of input.cards) {
    const states = input.workflows[card.workflow] ?? [];
    if (!isOpenCard(card, states)) continue;
    const flags = states.find(state => state.name === card.status);
    const uncommitted = card.committedStatus !== undefined && !!card.status && card.committedStatus !== card.status && !!card.fileUpdated;
    const steps = uncommitted
      ? [...card.steps, { id: `uncommitted-${card.slug}`, time: card.fileUpdated!, workflow: card.workflow, card: card.slug, event: 'stage' as const, from: card.committedStatus || undefined, to: card.status, detail: 'uncommitted' }]
      : card.steps;
    const lastStage = [...steps].reverse().find(step => step.event === 'opened' || step.event === 'stage');
    if (card.status && !flags) continue;
    let stage = card.status;
    if (!stage) {
      const past = states.find(state => state.name === lastStage?.to);
      if (!past || past.terminal) continue;
      stage = past.name;
    }
    const stageFlags = states.find(state => state.name === stage);
    const stageSince = lastStage?.time;
    const lastActive = [card.updated, card.treeUpdated, ...steps.map(step => step.time)].filter((time): time is string => !!time)
      .reduce<string | undefined>((latest, time) => !latest || Date.parse(time) > Date.parse(latest) ? time : latest, undefined);
    const working = !!stageFlags && !stageFlags.initial && !stageFlags.gate;
    const quiet = lastActive ? Math.max(0, Math.floor((input.now - Date.parse(lastActive)) / 60_000)) : undefined;
    const decision = input.waitingDecisions?.get(card.workflow + '/' + card.slug);
    const until = decision?.until ? Date.parse(decision.until) : NaN;
    const waiting = decision?.state === 'waiting' && decision.reason !== undefined && input.now < until
      ? { reason: decision.reason, until: new Date(until).toISOString() } : undefined;
    const waitingProblem = decision?.state === 'malformed' ? decision.problem : undefined;
    const waitingUnknown: WaitingUnknown | undefined = card.hasWaiting && (decision === undefined || decision.state === 'unreadable')
      ? decision ? { cause: decision.cause ?? 'read', ...(decision.reason ? { detail: decision.reason } : {}) } : input.waitingUnknown ?? { cause: 'noDecision' } : undefined;
    const stalled = !waiting && waitingUnknown === undefined && working && lastActive !== undefined && (input.now - Date.parse(lastActive)) / 60_000 > (input.quietMinutes ?? defaultQuietMinutes);

    let worker: Agent | undefined;
    if (input.agents) worker = workersOf(card, stage, input.root, input.agents).worker;
    let firstOfficer: Agent | undefined;
    if (worker?.parent) firstOfficer = byId.get(worker.parent) ?? { id: worker.parent, status: '' };
    const number = prNumber(card.pr);
    let pr: { number: number; state?: string; draft?: boolean } | undefined;
    let prMissing: string | undefined;
    if (number !== undefined) {
      const read = input.prs.get(number);
      pr = { number };
      if (typeof read === 'string') prMissing = read;
      else if (read) pr = read;
      else prMissing = 'prNotRun';
    }
    const ref = (agent: Agent | undefined) => agent && { id: agent.id.slice(0, 8), name: agent.name, status: agent.status || undefined };
    cards.push({
      projectKey: input.projectKey, workflow: card.workflow, slug: card.slug, title: card.title, stage,
      stageSince, quietMinutes: quiet, stalled, waitingProblem, waitingUnknown,
      worker: ref(worker), firstOfficer: ref(firstOfficer), pr, prMissing,
    });
  }
  return cards;
}

export function unrootedNotices(notices: Notice[]) {
  return notices.filter(notice => !notice.root && notice.notifiedAt);
}

type Gh = (args: string[], cwd: string) => Promise<{ stdout: string }>;

export class BridgeReader {
  private agents: { until: number; read: Promise<Agent[]> } | undefined;
  private prs = new Map<string, { fingerprint: string; read: Promise<PullRequest | string> }>();
  ghCalls = 0;

  private gh: Gh;

  constructor(gh: Gh = (args, cwd) => run('gh', args, { cwd, timeout: 15_000 })) {
    this.gh = gh;
  }

  listAgents() {
    if (this.agents && this.agents.until > Date.now()) return this.agents.read;
    const read = run('paseo', ['ls', '-g', '--background', '--json'], { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 })
      .then(({ stdout }) => parseAgents(stdout)).catch(error => {
        this.agents = undefined;
        throw error;
      });
    this.agents = { until: Date.now() + 15_000, read };
    return read;
  }

  pullRequest(root: string, number: number, fingerprint: string) {
    const key = root + '#' + number;
    const cached = this.prs.get(key);
    if (cached && cached.fingerprint === fingerprint) return cached.read;
    this.ghCalls += 1;
    const entry = { fingerprint, read: undefined as unknown as Promise<PullRequest | string> };
    entry.read = this.gh(['pr', 'view', String(number), '--json', 'number,state,isDraft'], root)
      .then(({ stdout }): PullRequest | string => {
        const value = JSON.parse(stdout) as { number?: number; state?: string; isDraft?: boolean };
        return typeof value.number === 'number' && typeof value.state === 'string'
          ? { number: value.number, state: value.state.toLowerCase(), draft: value.isDraft === true } : 'prNoState';
      }).catch((): string => 'prReadFailed');
    this.prs.set(key, entry);
    return entry.read;
  }
}

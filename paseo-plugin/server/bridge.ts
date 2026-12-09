import { execFile } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { BridgeCard, BridgeNumbers } from '../shared/bridge.ts';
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

const finished = (status: string | undefined) => status === 'idle' || status === 'closed';
const dispatchedStages = ['build', 'verify', 'learn'];

const untilShape = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?$/u;

export type WaitingProblem = { cause: 'noUntil' | 'noTime' | 'unparseable' | 'impossibleDate'; value: string };

function parseUntil(text: string): number | WaitingProblem['cause'] {
  const found = untilShape.exec(text);
  if (!found) return 'unparseable';
  const [year, month, day, hour, minute, second] = found.slice(1, 7).map(part => Number(part ?? 0)) as [number, number, number, number, number, number];
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day
    || check.getUTCHours() !== hour || check.getUTCMinutes() !== minute || check.getUTCSeconds() !== second) return 'impossibleDate';
  const until = Date.parse(found[7] ? text : text + 'Z');
  return Number.isNaN(until) ? 'unparseable' : until;
}

export function parseWaiting(value: string | undefined): { reason: string; until: number } | { problem: WaitingProblem } | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  const shown = text.slice(0, 120);
  const found = /^(.*\S)\s+until\s+(\S+)$/su.exec(text);
  if (!found) return { problem: { cause: /(?:^|\s)until(?:\s|$)/u.test(text) ? 'noTime' : 'noUntil', value: shown } };
  const until = parseUntil(found[2]!);
  return typeof until === 'number' ? { reason: found[1]!, until } : { problem: { cause: until, value: found[2]!.slice(0, 120) } };
}

export function isOpenCard(card: WorkflowCard, states: Flags[]) {
  if (card.archived || card.removed) return false;
  if (states.find(state => state.name === card.status)?.terminal || (card.verdict && card.completed)) return false;
  return true;
}

export function prFingerprint(card: WorkflowCard) {
  return JSON.stringify([card.pr, card.status, card.updated, card.fileUpdated]);
}

export type Unclassified = { workflow: string; slug: string; title?: string; reason: string };

export function buildBridge(input: {
  projectKey: string;
  root: string;
  cards: WorkflowCard[];
  workflows: Record<string, Flags[]>;
  agents: Agent[] | undefined;
  notices: Notice[] | undefined;
  prs: Map<number, PullRequest | string>;
  now: number;
  quietMinutes?: number;
}): { cards: BridgeCard[]; unclassified: Unclassified[]; firstOfficers: Map<string, Agent> } {
  const byId = new Map((input.agents ?? []).map(agent => [agent.id, agent]));
  const idle = new Map<string, Agent>();
  const cards: BridgeCard[] = [];
  const unclassified: Unclassified[] = [];
  for (const card of input.cards) {
    const states = input.workflows[card.workflow] ?? [];
    if (!isOpenCard(card, states)) continue;
    const flags = states.find(state => state.name === card.status);
    const uncommitted = card.committedStatus !== undefined && !!card.status && card.committedStatus !== card.status && !!card.fileUpdated;
    const steps = uncommitted
      ? [...card.steps, { id: `uncommitted-${card.slug}`, time: card.fileUpdated!, workflow: card.workflow, card: card.slug, event: 'stage' as const, from: card.committedStatus || undefined, to: card.status, detail: 'uncommitted' }]
      : card.steps;
    const lastStage = [...steps].reverse().find(step => step.event === 'opened' || step.event === 'stage');
    if (card.status && !flags) {
      unclassified.push({ workflow: card.workflow, slug: card.slug, title: card.title, reason: 'stageUndefined' });
      continue;
    }
    let stage = card.status;
    if (!stage) {
      const past = states.find(state => state.name === lastStage?.to);
      if (!past || past.terminal) {
        unclassified.push({ workflow: card.workflow, slug: card.slug, title: card.title, reason: 'noStatusNoOpenStage' });
        continue;
      }
      stage = past.name;
    }
    const stageFlags = states.find(state => state.name === stage);
    const missing: BridgeCard['missing'] = {};
    const stageSince = lastStage?.time;
    if (!stageSince) missing.stageSince = 'noCommit';
    const lastActive = [card.updated, card.treeUpdated, ...steps.map(step => step.time)].filter((time): time is string => !!time)
      .reduce<string | undefined>((latest, time) => !latest || Date.parse(time) > Date.parse(latest) ? time : latest, undefined);
    const working = !!stageFlags && !stageFlags.initial && !stageFlags.gate;
    const quiet = lastActive ? Math.max(0, Math.floor((input.now - Date.parse(lastActive)) / 60_000)) : undefined;
    const held = parseWaiting(card.waiting);
    const waiting = held && 'until' in held && input.now < held.until ? { reason: held.reason, until: new Date(held.until).toISOString() } : undefined;
    const waitingProblem = held && 'problem' in held ? held.problem : undefined;
    const stalled = !waiting && working && lastActive !== undefined && (input.now - Date.parse(lastActive)) / 60_000 > (input.quietMinutes ?? defaultQuietMinutes);

    let worker: Agent | undefined;
    if (!input.agents) missing.worker = 'agentsUnreadable';
    else {
      const found = workersOf(card, stage, input.root, input.agents);
      worker = found.worker;
      if (!worker) missing.worker = found.otherStage ? 'stageMismatch' : card.worktree ? 'noAgentInWorktree' : 'noWorktreeNoTask';
    }
    let firstOfficer: Agent | undefined;
    let idleOfficer = false;
    if (!worker) missing.firstOfficer = 'noWorker';
    else if (!worker.parent) missing.firstOfficer = 'noParentLabel';
    else {
      firstOfficer = byId.get(worker.parent) ?? { id: worker.parent, status: '' };
      if (!byId.has(worker.parent)) missing.firstOfficer = 'parentNotListed';
      else if (firstOfficer.status === 'idle' && finished(worker.status)) {
        idleOfficer = true;
        idle.set(firstOfficer.id, firstOfficer);
      }
    }
    const number = prNumber(card.pr);
    let pr: { number: number; state?: string; draft?: boolean } | undefined;
    if (number === undefined) missing.pr = card.pr ? 'prNoNumber' : 'noPrField';
    else {
      const read = input.prs.get(number);
      pr = { number };
      if (typeof read === 'string') missing.pr = read;
      else if (read) pr = read;
      else missing.pr = 'prNotRun';
    }
    const notices = (input.notices ?? [])
      .filter(notice => notice.kind === 'stopped-work' && notice.slug === card.slug && notice.root === input.root
        && notice.workflow?.split('/').at(-1) === card.workflow)
      .sort((a, b) => Date.parse(b.queuedAt) - Date.parse(a.queuedAt))
      .map(({ id, queuedAt, notifiedAt, acknowledgedAt, actedAt, actedHow }) => ({ id, queuedAt, notifiedAt, acknowledgedAt, actedAt, actedHow }));
    const ref = (agent: Agent | undefined) => agent && { id: agent.id.slice(0, 8), name: agent.name, status: agent.status || undefined };
    cards.push({
      projectKey: input.projectKey, workflow: card.workflow, slug: card.slug, title: card.title, stage,
      stageSince, updated: lastActive, quietMinutes: quiet, stalled, dispatched: card.workflow === 'dev' && dispatchedStages.includes(stage),
      idleOfficer, waiting, waitingProblem, undelivered: notices.filter(notice => notice.notifiedAt && !notice.acknowledgedAt && !notice.actedAt).length,
      steps, worker: ref(worker), firstOfficer: ref(firstOfficer), pr, notices, missing,
    });
  }
  return { cards, unclassified, firstOfficers: idle };
}

export function projectNotices(notices: Notice[], roots: Map<string, string>) {
  const scoped: Notice[] = [];
  const unrooted: Notice[] = [];
  for (const notice of notices) {
    const root = notice.root && roots.get(notice.root);
    if (!notice.root) { if (notice.notifiedAt) unrooted.push(notice); }
    else if (root) scoped.push({ ...notice, root });
  }
  return { scoped, unrooted };
}

export function orphanNotices(notices: Notice[], cards: BridgeCard[]) {
  const listed = new Set(cards.flatMap(card => card.notices.map(notice => notice.id)));
  return notices.filter(notice => notice.notifiedAt && !notice.acknowledgedAt && !notice.actedAt && !listed.has(notice.id))
    .map(({ id, slug, workflow, stage, queuedAt, notifiedAt }) => ({ id, slug, workflow: workflow?.split('/').at(-1), stage, queuedAt, notifiedAt }));
}

export function bridgeNumbers(cards: BridgeCard[], idleFirstOfficers: number, notices: Notice[], now: number): BridgeNumbers {
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  return {
    stalled: cards.filter(card => card.stalled).length,
    undelivered: notices.filter(notice => notice.notifiedAt && !notice.acknowledgedAt && !notice.actedAt).length,
    idleFirstOfficers,
    deliveredToday: notices.filter(notice => notice.notifiedAt && Date.parse(notice.notifiedAt) >= startOfDay.getTime()
      && Date.parse(notice.notifiedAt) <= now).length,
  };
}

type Gh = (args: string[], cwd: string) => Promise<{ stdout: string }>;

export class BridgeReader {
  private agents: { until: number; read: Promise<Agent[]> } | undefined;
  private prs = new Map<string, { fingerprint: string; at: number; failed: boolean; read: Promise<PullRequest | string> }>();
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
    if (cached && cached.fingerprint === fingerprint && (!cached.failed || Date.now() - cached.at < 60_000)) return cached.read;
    this.ghCalls += 1;
    const entry = { fingerprint, at: Date.now(), failed: false, read: undefined as unknown as Promise<PullRequest | string> };
    entry.read = this.gh(['pr', 'view', String(number), '--json', 'number,state,isDraft'], root)
      .then(({ stdout }): PullRequest | string => {
        const value = JSON.parse(stdout) as { number?: number; state?: string; isDraft?: boolean };
        return typeof value.number === 'number' && typeof value.state === 'string'
          ? { number: value.number, state: value.state.toLowerCase(), draft: value.isDraft === true } : 'prNoState';
      }).catch((): string => 'prReadFailed')
      .then(result => {
        entry.failed = typeof result === 'string';
        return result;
      });
    this.prs.set(key, entry);
    return entry.read;
  }
}

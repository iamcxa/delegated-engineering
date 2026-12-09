import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import type { BridgeCard, BridgeNumbers } from '../shared/bridge.ts';
import type { WorkflowCard } from './council.ts';
import type { Notice } from './reader.ts';

const run = promisify(execFile);

export const quietMinutes = 30;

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

function pickWorker(card: WorkflowCard, root: string, agents: Agent[]) {
  const tree = card.worktree ? join(root, card.worktree) : undefined;
  const found = agents.filter(agent => agent.task === card.slug || (tree && agent.cwd === tree));
  const rank = (agent: Agent) => (agent.stage && agent.stage === card.status ? 2 : 0) + (agent.status !== 'closed' ? 1 : 0);
  return found.sort((a, b) => rank(b) - rank(a) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0];
}

const finished = (status: string | undefined) => status === 'idle' || status === 'closed';

export function buildBridge(input: {
  projectKey: string;
  root: string;
  cards: WorkflowCard[];
  workflows: Record<string, Flags[]>;
  agents: Agent[] | undefined;
  agentsMissing?: string;
  notices: Notice[] | undefined;
  prs: Map<number, PullRequest | string>;
  now: number;
}): { cards: BridgeCard[]; firstOfficers: Map<string, Agent> } {
  const byId = new Map((input.agents ?? []).map(agent => [agent.id, agent]));
  const idle = new Map<string, Agent>();
  const cards: BridgeCard[] = [];
  for (const card of input.cards) {
    if (card.archived || card.removed) continue;
    const flags = input.workflows[card.workflow]?.find(state => state.name === card.status);
    if (flags?.terminal) continue;
    const missing: BridgeCard['missing'] = {};
    const stepTimes = card.steps.map(step => step.time);
    const stageSince = [...card.steps].reverse().find(step => step.event === 'opened' || step.event === 'stage')?.time;
    if (!stageSince) missing.stageSince = 'the card has no committed stage change';
    const lastActive = [card.updated, ...stepTimes].filter((time): time is string => !!time)
      .reduce<string | undefined>((latest, time) => !latest || Date.parse(time) > Date.parse(latest) ? time : latest, undefined);
    if (!card.status) missing.stage = 'the card file has no status line';
    else if (!flags) missing.stage = 'the workflow page does not define this stage';
    const working = !!flags && !flags.initial && !flags.gate;
    const stalled = working && !!lastActive && input.now - Date.parse(lastActive) > quietMinutes * 60_000;

    let worker: Agent | undefined;
    if (!input.agents) missing.worker = input.agentsMissing ?? 'paseo ls was not readable';
    else {
      worker = pickWorker(card, input.root, input.agents);
      if (!worker) missing.worker = card.worktree
        ? 'no live agent runs in the card worktree and none is labelled with this task'
        : 'the card has no worktree and no agent is labelled with this task';
    }
    let firstOfficer: Agent | undefined;
    if (!worker) missing.firstOfficer = 'no worker was found, so its parent agent is not known';
    else {
      if (!worker.parent) missing.firstOfficer = 'the worker has no paseo.parent-agent-id label';
      else {
        firstOfficer = byId.get(worker.parent) ?? { id: worker.parent, status: '' };
        if (!byId.has(worker.parent)) missing.firstOfficer = 'paseo ls does not list the parent agent';
        else if (firstOfficer.status === 'idle' && finished(worker.status) && !idle.has(firstOfficer.id)) idle.set(firstOfficer.id, firstOfficer);
      }
    }
    const number = prNumber(card.pr);
    let pr: PullRequest | undefined;
    if (number === undefined) missing.pr = card.pr ? 'the card pr field names no number' : 'the card has no pr field';
    else {
      const read = input.prs.get(number);
      if (typeof read === 'string') missing.pr = read;
      else if (read) pr = read;
      else missing.pr = 'gh pr view was not run for this number';
    }
    const notices = (input.notices ?? [])
      .filter(notice => notice.kind === 'stopped-work' && notice.slug === card.slug && notice.root === input.root
        && notice.workflow?.split('/').at(-1) === card.workflow)
      .sort((a, b) => Date.parse(b.queuedAt) - Date.parse(a.queuedAt))
      .map(({ id, queuedAt, notifiedAt, acknowledgedAt }) => ({ id, queuedAt, notifiedAt, acknowledgedAt }));
    const ref = (agent: Agent | undefined) => agent && { id: agent.id.slice(0, 8), name: agent.name, status: agent.status || undefined };
    cards.push({
      projectKey: input.projectKey, workflow: card.workflow, slug: card.slug, title: card.title, stage: card.status,
      stageSince, updated: lastActive, stalled, steps: card.steps, worker: ref(worker), firstOfficer: ref(firstOfficer),
      pr, notices, missing,
    });
  }
  return { cards, firstOfficers: idle };
}

export function bridgeNumbers(cards: BridgeCard[], idleFirstOfficers: number, notices: Notice[], now: number): BridgeNumbers {
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  return {
    stalled: cards.filter(card => card.stalled).length,
    undelivered: notices.filter(notice => notice.notifiedAt && !notice.acknowledgedAt).length,
    idleFirstOfficers,
    deliveredToday: notices.filter(notice => notice.notifiedAt && Date.parse(notice.notifiedAt) >= startOfDay.getTime()
      && Date.parse(notice.notifiedAt) <= now).length,
  };
}

export class BridgeReader {
  private agents: { until: number; read: Promise<Agent[]> } | undefined;
  private prs = new Map<string, { until: number; read: Promise<PullRequest | string> }>();

  listAgents() {
    if (this.agents && this.agents.until > Date.now()) return this.agents.read;
    const read = run('paseo', ['ls', '-g', '--json'], { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 })
      .then(({ stdout }) => parseAgents(stdout)).catch(error => {
        this.agents = undefined;
        throw error;
      });
    this.agents = { until: Date.now() + 15_000, read };
    return read;
  }

  pullRequest(root: string, number: number) {
    const key = root + '#' + number;
    const cached = this.prs.get(key);
    if (cached && cached.until > Date.now()) return cached.read;
    const read = run('gh', ['pr', 'view', String(number), '--json', 'number,state,isDraft'], { cwd: root, timeout: 15_000 })
      .then(({ stdout }): PullRequest | string => {
        const value = JSON.parse(stdout) as { number?: number; state?: string; isDraft?: boolean };
        return typeof value.number === 'number' && typeof value.state === 'string'
          ? { number: value.number, state: value.state.toLowerCase(), draft: value.isDraft === true } : 'gh pr view returned no state';
      }).catch((): string => 'gh pr view failed for this number');
    this.prs.set(key, { until: Date.now() + 60_000, read });
    return read;
  }
}

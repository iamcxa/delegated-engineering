import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../../index.server.ts';
import { bridgeCards } from '../../shared/bridge.ts';
import { parseAgents, prNumber } from '../../server/bridge.ts';

const root = process.env.BRIDGE_REAL_ROOT;
assert.ok(root, 'set BRIDGE_REAL_ROOT to the project root');
const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
contribute({ handle: (contract: unknown, fn: never) => handlers.set(contract, fn) } as unknown as PluginServerContext);
const context = { paseo: { workspaces: { list: async () => ({ entries: [{ id: 'real', projectRootPath: root }], pageInfo: { hasMore: false } }) } } };
const answer = bridgeCards.output.parse(await handlers.get(bridgeCards)!({ workspaceId: 'real', all: false }, context));

const read = (...args: string[]) => JSON.parse(execFileSync(args[0], args.slice(1), { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }));
const workflows = ['dev', 'review', 'plan', 'council'];
const records = new Map<string, { status: string; title: string; pr: string; worktree: string; verdict: string; completed: string }>();
const listed = new Map<string, number>();
for (const workflow of workflows) {
  const entities = read('spacedock', 'status', '--workflow-dir', `docs/${workflow}`, '--all-fields', '--json', '--limit', '0').entities as Record<string, string>[];
  listed.set(workflow, entities.length);
  for (const entity of entities) records.set(workflow + '/' + entity.slug, entity as never);
}
const terminal = new Map<string, Set<string>>();
const stages = new Map<string, Set<string>>();
for (const workflow of workflows) {
  const page = readFileSync(join(root, 'docs', workflow, 'README.md'), 'utf8');
  const names = new Set<string>();
  let current = '';
  stages.set(workflow, new Set<string>());
  for (const line of page.split('\n')) {
    const name = /^\s+- name:\s*(\S+)/u.exec(line);
    if (name) { current = name[1]; stages.get(workflow)!.add(current); }
    if (/^\s+terminal:\s*true/u.test(line) && current) names.add(current);
  }
  terminal.set(workflow, names);
}
const agents = parseAgents(execFileSync('paseo', ['ls', '-g', '--json'], { encoding: 'utf8', maxBuffer: 1 << 26 }));

const unknown: string[] = [];
const outside = answer.cards.filter(card => !stages.get(card.workflow)?.has(card.stage ?? ''));
let fields = 0;
const check = (row: string, field: string, held: boolean, shown: boolean) => {
  fields++;
  if (held && !shown) unknown.push(`${row} ${field}`);
};
const mismatched: string[] = [];
for (const card of answer.cards) {
  const id = card.workflow + '/' + card.slug;
  const named = agents.find(agent => card.worker && agent.id.startsWith(card.worker.id));
  if (named?.stage && named.stage !== card.stage) mismatched.push(id);
  const record = records.get(id);
  assert.ok(record, `${id} is not listed by spacedock status`);
  check(id, 'stage', !!record.status, !!card.stage);
  check(id, 'title', !!record.title, !!card.title);
  const worker = agents.filter(agent => agent.task === card.slug || (record.worktree && agent.cwd === join(root, record.worktree))).filter(agent => !agent.stage || agent.stage === card.stage);
  check(id, 'worker', worker.length > 0, !!card.worker);
  check(id, 'firstOfficer', worker.some(agent => agent.parent), !!card.firstOfficer);
  check(id, 'pr', prNumber(record.pr) !== undefined, !!card.pr);
}
const openIds = new Set<string>();
const blankIds = new Set<string>();
for (const [id, record] of records) {
  const workflow = id.split('/')[0];
  if (!record.status) blankIds.add(id);
  else if (stages.get(workflow)!.has(record.status) && !terminal.get(workflow)!.has(record.status) && !(record.verdict && record.completed)) openIds.add(id);
}
const shown = new Set(answer.cards.map(card => card.workflow + '/' + card.slug));
const openNotListed = [...openIds].filter(id => !shown.has(id));
const listedNotOpen = [...shown].filter(id => !openIds.has(id) && !blankIds.has(id));
const answered = new Map<string, number>();
for (const card of answer.cards) answered.set(card.workflow, (answered.get(card.workflow) ?? 0) + 1);
const openByWorkflow = new Map<string, number>();
for (const id of openIds) openByWorkflow.set(id.split('/')[0], (openByWorkflow.get(id.split('/')[0]) ?? 0) + 1);

const report = {
  cardRows: answer.cards.length,
  stalledRows: answer.cards.filter(card => card.stalled).length,
  listedBySpacedock: Object.fromEntries(listed),
  openBySpacedockMinusTerminal: Object.fromEntries(openByWorkflow),
  openRowsInAnswer: Object.fromEntries(answered),
  openCardsNotListedAsOpen: openNotListed.length,
  rowsListedAsOpenButNotOpen: listedNotOpen.length,
  unreadableCards: answer.unreadableCards.length,
  stageMismatchedWorkers: mismatched.length,
  unrootedNotices: answer.unrootedNotices.length,
  cardsWithStageOutsideWorkflow: outside.length,
  fieldsChecked: fields,
  unknownHeldButNotShown: unknown.length,
  detail: unknown.slice(0, 40),
  missing: answer.missing,
};
console.log(JSON.stringify(report, null, 1));
assert.equal(report.unknownHeldButNotShown, 0);
assert.equal(mismatched.length, 0);
assert.equal(outside.length, 0);
assert.deepEqual(openNotListed, []);
assert.deepEqual(listedNotOpen, []);

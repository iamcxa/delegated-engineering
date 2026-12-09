import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { PluginServerContext } from '@getpaseo/plugin/server';
import contribute from '../../index.server.ts';
import { bridgeCards } from '../../shared/bridge.ts';
import { parseAgents, prNumber } from '../../server/bridge.ts';
import { readActivity } from '../../server/reader.ts';

const root = process.env.BRIDGE_REAL_ROOT;
assert.ok(root, 'set BRIDGE_REAL_ROOT to the project root');
const handlers = new Map<unknown, (input: object, context: object) => Promise<unknown>>();
contribute({ handle: (contract: unknown, fn: never) => handlers.set(contract, fn) } as unknown as PluginServerContext);
const context = { paseo: { workspaces: { list: async () => ({ entries: [{ id: 'real', projectRootPath: root }], pageInfo: { hasMore: false } }) } } };
const answer = bridgeCards.output.parse(await handlers.get(bridgeCards)!({ workspaceId: 'real', all: false }, context));

const read = (...args: string[]) => JSON.parse(execFileSync(args[0], args.slice(1), { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }));
const workflows = ['dev', 'review', 'plan', 'council'];
const records = new Map<string, { status: string; title: string; pr: string; worktree: string }>();
const listed = new Map<string, number>();
for (const workflow of workflows) {
  const entities = read('spacedock', 'status', '--workflow-dir', `docs/${workflow}`, '--all-fields', '--json', '--limit', '0').entities as Record<string, string>[];
  listed.set(workflow, entities.length);
  for (const entity of entities) records.set(workflow + '/' + entity.slug, entity as never);
}
const terminal = new Map<string, Set<string>>();
for (const workflow of workflows) {
  const page = readFileSync(join(root, 'docs', workflow, 'README.md'), 'utf8');
  const names = new Set<string>();
  let current = '';
  for (const line of page.split('\n')) {
    const name = /^\s+- name:\s*(\S+)/u.exec(line);
    if (name) current = name[1];
    if (/^\s+terminal:\s*true/u.test(line) && current) names.add(current);
  }
  terminal.set(workflow, names);
}
const agents = parseAgents(execFileSync('paseo', ['ls', '-g', '--json'], { encoding: 'utf8', maxBuffer: 1 << 26 }));

const unknown: string[] = [];
const unexplained: string[] = [];
let fields = 0;
const check = (row: string, field: string, held: boolean, shown: boolean, reason: string | undefined) => {
  fields++;
  if (held && !shown) unknown.push(`${row} ${field}`);
  if (!held && !shown && !reason) unexplained.push(`${row} ${field}`);
};
for (const card of answer.cards) {
  const id = card.workflow + '/' + card.slug;
  const record = records.get(id);
  assert.ok(record, `${id} is not listed by spacedock status`);
  check(id, 'stage', !!record.status, !!card.stage, card.missing.stage);
  check(id, 'title', !!record.title, !!card.title, undefined);
  check(id, 'stageSince', card.steps.some(step => step.event === 'opened' || step.event === 'stage'), !!card.stageSince, card.missing.stageSince);
  const worker = agents.filter(agent => agent.task === card.slug || (record.worktree && agent.cwd === join(root, record.worktree)));
  check(id, 'worker', worker.length > 0, !!card.worker, card.missing.worker);
  check(id, 'firstOfficer', worker.some(agent => agent.parent), !!card.firstOfficer, card.missing.firstOfficer);
  check(id, 'pr', prNumber(record.pr) !== undefined, !!card.pr, card.missing.pr);
}
const openByWorkflow = new Map<string, number>();
for (const [id, record] of records) {
  const workflow = id.split('/')[0];
  if (!terminal.get(workflow)!.has(record.status)) openByWorkflow.set(workflow, (openByWorkflow.get(workflow) ?? 0) + 1);
}
const answered = new Map<string, number>();
for (const card of answer.cards) answered.set(card.workflow, (answered.get(card.workflow) ?? 0) + 1);

const directory = join(homedir(), '.local/state/delegated-engineering/watcher');
const activity = await readActivity(directory);
let watchRows = 0;
const watchUnknown: string[] = [];
for (const event of activity) {
  if (!event.watchId) continue;
  const watch = JSON.parse(readFileSync(join(directory, 'watches', event.watchId + '.json'), 'utf8').toString()) as Record<string, unknown>;
  if (Date.parse(String(watch.created_at)) > Date.parse(event.time ?? '')) continue;
  watchRows++;
  fields += 2;
  if (watch.target && !event.subject) watchUnknown.push(`${event.watchId} subject`);
  if (watch.alert_to && watch.alert_to !== 'seat' && !event.registrar) watchUnknown.push(`${event.watchId} registrar`);
  if (watch.alert_to === 'seat' && !event.registrarSeat) watchUnknown.push(`${event.watchId} seat`);
}

const report = {
  cardRows: answer.cards.length,
  listedBySpacedock: Object.fromEntries(listed),
  openBySpacedockMinusTerminal: Object.fromEntries(openByWorkflow),
  openRowsInAnswer: Object.fromEntries(answered),
  numbers: answer.numbers,
  fieldsChecked: fields,
  watchRowsChecked: watchRows,
  unknownHeldButNotShown: unknown.length + watchUnknown.length,
  unknownWithoutReason: unexplained.length,
  detail: [...unknown, ...watchUnknown, ...unexplained].slice(0, 40),
  oldWatches: { count: answer.oldWatches.count },
  missing: answer.missing,
};
console.log(JSON.stringify(report, null, 1));
assert.equal(report.unknownHeldButNotShown, 0);
assert.equal(report.unknownWithoutReason, 0);
for (const workflow of workflows) assert.equal(answered.get(workflow) ?? 0, openByWorkflow.get(workflow) ?? 0, `${workflow} card count`);

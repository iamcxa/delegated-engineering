import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { TestContext } from 'node:test';
import { lone, purpose, step, type Question, type Step, type Work } from '../shared/work.ts';
import { fleetTools, setEnv } from './fleet-harness.ts';

export const accepted = (_q: Question, _a: unknown, _to?: string, after?: () => void) => after?.();
export const workspace = `wks_${'a'.repeat(16)}`;
export const agent = ['1'.repeat(8), '1111', '4111', '8111', '1'.repeat(12)].join('-');
export const at = (minute: number) => new Date(Date.parse('2026-01-02T03:00:00Z') + minute * 60_000).toISOString();

// A made-up project with one Progress board, and a home folder of its own.
export async function projectWithBoard(t: TestContext, events: object[]) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'demo-work-')));
  t.after(() => rm(home, { recursive: true, force: true }));
  const root = join(home, 'project');
  await mkdir(join(root, 'docs'), { recursive: true });
  execFileSync('git', ['-C', root, 'init', '-q', '-b', 'main']);
  await fleetTools(t, []);
  setEnv(t, { HOME: home });
  await writeBoard(home, root, events);
  return { home, root };
}
export async function writeBoard(home: string, root: string, events: object[]) {
  const hash = createHash('sha1').update(root).digest('hex').slice(0, 8);
  const folder = join(home, '.local/state/paseo-progress', `${basename(root)}-${hash}`);
  await mkdir(folder, { recursive: true });
  const lines = events.map((event, index) =>
    JSON.stringify({ v: 1, ts: at(index), ws: workspace, by: agent, ...event }),
  );
  const file = join(folder, 'progress.jsonl');
  await writeFile(file, withOddNumbers(`${lines.join('\n')}\n`));
  return file;
}

// `good` with each of its parts replaced by each thing a damaged record may hold there.
const odd = [null, '', 'x', 0, true, [], ['x'], [{}], {}, { x: 1 }, '@huge', '@endless', '@nan'];
export const damaged = (good: object) =>
  Object.keys(good).flatMap(key => odd.map(value => ({ ...good, [key]: value })));
// The numbers that JSON can hold and `JSON.stringify` never writes.
export const withOddNumbers = (json: string) =>
  json
    .replaceAll('"@huge"', `1${'0'.repeat(400)}`)
    .replaceAll('"@endless"', '1e999')
    .replaceAll('"@nan"', 'NaN');

export const question = (more: Partial<Question> = {}): Question => ({
  key: 'project:w#Q1',
  board: 'project:w',
  id: 'Q1',
  folder: '/project',
  workspace,
  asked: at(0),
  by: agent,
  title: 'Which red?',
  question: 'Which red do you want?',
  options: [
    { letter: 'A', label: 'Dark red', consequence: 'Two coats' },
    { letter: 'B', label: 'Light red', consequence: null },
  ],
  recommend: null,
  big: null,
  background: null,
  files: [],
  ticket: null,
  ticket_title: null,
  holds: null,
  earlier: null,
  answer: null,
  waits: true,
  root: null,
  outcome: null,
  bet: null,
  ...more,
});

const open = ([id, person]: [string, Work['boards']['people'][string]]) => [
  id,
  { created: null, parent: null, task: null, ticket: null, ...person },
];
export const workOf = (boards: Partial<Work['boards']> = {}, more: Partial<Work> = {}): Work => ({
  at: at(60),
  outcomes: [],
  loose: [],
  names: {},
  failed: [],
  ...more,
  boards: {
    ...{ purposes: [], tickets: [], questions: [], people: {}, agents_read: true, seats: {} },
    ...{ runs: {}, closed: [], answered: {}, ...boards },
    // As the reader gives it: whom a row names is one of the open agents.
    agents: { ...Object.fromEntries(Object.entries(boards.people ?? {}).map(open)), ...boards.agents },
  },
});

export const stepOf = (state: Step['state'], more: Partial<Step> = {}): Step =>
  step.parse({
    ...{
      id: state,
      title: `step ${state}`,
      state,
      state_since: null,
      stage: null,
      since: at(0),
      started: null,
      ended: null,
      note: null,
    },
    ...{
      estimate: 30,
      line: [],
      updated: at(50),
      by: agent,
      waits_for: null,
      waits_for_id: null,
      waits_for_stuck: false,
      percent: null,
      eta: null,
      detail: null,
    },
    ...{ card: null, stage_of_card: null, questions: [], activity: [], outputs: [], ...more },
  });
export const purposeOf = (id: string, steps: Step[], more: object = {}) =>
  purpose.parse({
    ...{ id, title: id, own_board: true, board: id, workspace, started: at(0), finished: null, by: agent },
    ...{
      last: at(50),
      now: null,
      steps,
      activity: [],
      outputs: [],
      outcome: null,
      bet: null,
      ...more,
    },
  });
export const loneOf = (id: string, state: Step['state'], more: object = {}) =>
  lone.parse({ ...stepOf(state), id, board: 'shared', root: null, outcome: null, bet: null, ...more });

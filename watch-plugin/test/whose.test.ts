import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { blocksOf, stopsOf } from '../client/work/halts.ts';
import { runningOf } from '../client/work/record-words.ts';
import { goalCells } from '../client/work/served.ts';
import { counted, openUnits, stepLine } from '../client/work/model.ts';
import { agentOf } from '../client/work/open-agent-tab.ts';
import { belongsTo, byAgent, movesIn, piecesOf, placeOf, standOf } from '../client/work/view.ts';
import {
  questionsFor,
  inConversation,
  ownOf,
  asItIs,
  inOrder,
  isGone,
  nextIn,
  placed,
  roundOf,
  turnIn,
  whoseOf,
} from '../client/work/whose.ts';
import { type Maker, type Question, type Work, workRead } from '../shared/work.ts';
import { endpoint, fleetTools } from './fleet-harness.ts';
import { agent, at, loneOf, projectWithBoard, purposeOf, question, stepOf, workOf, workspace } from './work-harness.ts';

const [worker, helper, stranger] = ['2', '3', '4'].map(digit => agent.replaceAll('1', digit));
const maker = (more: Partial<Maker> = {}): Maker => ({
  ...{ name: null, created: at(30), parent: null, task: null, ticket: null },
  ...more,
});
const line = (minute: number) => [{ at: at(minute), by: null, stage: 'working', notes: [] }];
const signedBy = (id: string, by: string, more = {}) => stepOf('working', { id, by, line: line(10), ...more });
const wait = (id: string, more: Partial<Question> = {}) => question({ id, key: `shed#${id}`, board: 'shed', ...more });
const shed = purposeOf('shed', [signedBy('T01', agent, { questions: ['shed#Q1'] }), signedBy('T02', agent)]);
const ids = (rows: Question[]) => rows.map(row => row.id);

const onPage = (work: Work, id?: string) =>
  piecesOf(work, placeOf(id ? whoseOf(work, id) : undefined, !id), { asks: new Set() });
const pageSteps = (work: Work, id?: string) =>
  onPage(work, id)
    .flatMap(piece => piece.steps.map(step => step.id))
    .sort();

test("a worker's task label does not import another officer's purpose when both have the card", () => {
  const card = 'plan/herbs';
  const steps = Array.from({ length: 15 }, (_, i) => signedBy(`T${i + 1}`, agent));
  steps[0] = stepOf('done', { id: 'T1', by: agent, card, ended: at(10) });
  const purposes = [
    purposeOf('yard', steps),
    purposeOf('pots', [signedBy('T1', stranger, { card })], { by: stranger }),
  ];
  const visible = (task: string | null) => {
    const agents = { [agent]: maker(), [stranger]: maker(), [worker]: maker({ parent: stranger, task }) };
    const work = workOf({ purposes, starters: [agent, stranger], agents });
    return onPage(work, stranger).map(p => p.unit.id);
  };
  assert.deepEqual(visible(null), ['pots']);
  assert.deepEqual(visible('herbs'), ['pots']);
});

test("a worker signing the only step for a card on another officer's board brings just that step", () => {
  const agents = { [agent]: maker(), [stranger]: maker(), [worker]: maker({ parent: stranger, task: 'herbs' }) };
  const yard = purposeOf('yard', [signedBy('T1', agent), signedBy('T2', worker, { card: 'plan/herbs' })]);
  const work = workOf({ purposes: [yard], starters: [agent, stranger], agents });
  assert.deepEqual(pageSteps(work), ['T1', 'T2']);
  assert.deepEqual(pageSteps(work, agent), ['T1', 'T2']);
  assert.deepEqual(pageSteps(work, stranger), ['T2']);
});

test('mirrored cards follow a unique owner, with unresolved cards still visible to everybody', async t => {
  const dir = 'docs/dev/.spacedock-state';
  const cards = [
    ['basil', 'beds-fo'],
    ['thyme', 'beds-fo'],
    ['sage', ''],
    ['mint', 'BEDS-fo'],
    ['dill', 'seeds-fo'],
    ['fern', 'pots-fo'],
  ];
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Beds', ws: workspace.replaceAll('a', 'b') },
    { type: 'run.start', title: 'Pots', by: stranger },
    ...cards.map(([slug, owner], i) => ({
      type: 'ticket.add',
      id: `T${i + 1}`,
      by: i === 5 ? agent : stranger,
      status: 'working',
      title: i === 1 ? 'Plant thyme' : `Task ${slug}: Plant ${slug}${owner ? ` (Owner: ${owner})` : ''}`,
      source: { path: `${dir}/${slug}.md` },
    })),
    { type: 'ticket.update', id: 'T2', by: stranger, note: 'Owner: beds-fo', stage: 'build' },
  ]);
  await mkdir(join(root, dir), { recursive: true });
  for (const [slug, owner] of cards) {
    await writeFile(join(root, dir, `${slug}.md`), `---\ntitle: Plant ${slug}\nstatus: build\nowner: ${owner}\n---\n`);
  }
  const names = {
    [agent]: 'Beds（beds-fo）',
    [stranger]: 'Pots(pots-fo)',
    [worker]: 'A (seeds-fo)',
    [helper]: 'B （seeds-fo）',
  };
  await fleetTools(t, [
    ...Object.entries(names).map(([id, name]) => ({
      id,
      name,
      cwd: root,
      status: id === agent || id === helper ? 'closed' : 'idle',
    })),
    { id: agent.replaceAll('1', '5'), name: 'Previous (beds-fo)', archivedAt: at(1), cwd: root, status: 'idle' },
  ]);
  const { work } = await endpoint([root])(workRead, { workspaceId: 'ws0', phase: 'boards' });
  assert.ok(work);
  assert.equal(work.boards.agents[agent]?.name, names[agent]);
  assert.deepEqual(pageSteps(work), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']);
  const shown = new Set([undefined, ...Object.keys(names)].flatMap(id => onPage(work, id).map(p => p.unit.id)));
  for (const unit of openUnits(work)) assert.ok(shown.has(unit.id));
  assert.deepEqual(
    Object.keys(names).map(id => pageSteps(work, id)),
    [['T1', 'T2'], ['T6'], [], []],
  );
  assert.equal(byAgent(work, onPage(work)).get('')?.length, 3);
  const second = work.boards.tickets.find(row => row.id === 'T2');
  assert.ok(second);
  assert.ok(![second.note, second.news].includes('Owner: beds-fo'));
  const unread = { ...work, boards: { ...work.boards, agents_read: false } };
  assert.deepEqual(pageSteps(unread, agent), ['T6']);
  assert.deepEqual(pageSteps(unread, stranger), ['T1', 'T2', 'T3', 'T4', 'T5']);
});

test('a mirror updating hand-made tickets leaves them with the officer who added them', async t => {
  const dir = 'docs/dev/.spacedock-state';
  const { root } = await projectWithBoard(t, [
    { type: 'run.start', title: 'Beds' },
    ...['basil', 'sage'].flatMap((slug, i) => {
      const id = `T${i + 1}`;
      return [
        { type: 'ticket.add', id, title: slug },
        {
          type: 'ticket.update',
          id,
          by: stranger,
          status: 'working',
          source: { path: `${dir}/${slug}.md` },
          ...(i ? {} : { note: 'Owner: pots-fo' }),
        },
      ];
    }),
  ]);
  await mkdir(join(root, dir), { recursive: true });
  for (const [i, slug] of ['basil', 'sage'].entries()) {
    await writeFile(join(root, dir, `${slug}.md`), `---\nstatus: build\nticket: T${i + 1}\nowner: pots-fo\n---\n`);
  }
  await fleetTools(t, [
    { id: agent, name: 'Beds', cwd: root },
    { id: stranger, name: 'Pots (pots-fo)', cwd: root },
  ]);
  const { work } = await endpoint([root])(workRead, { workspaceId: 'ws0', phase: 'boards' });
  assert.ok(work);
  assert.deepEqual(
    work.boards.tickets.map(row => row.by),
    [stranger, stranger],
  );
  assert.deepEqual([pageSteps(work, agent), pageSteps(work, stranger)], [['T1', 'T2'], []]);
});

test('two officers on one purpose share the hand-made step but only the card owner sees the mirror', () => {
  const questions = [wait('Q1', { ticket: 'T2', by: agent })];
  const steps = [
    stepOf('done', { id: 'T1', by: stranger, ended: at(10) }),
    signedBy('T2', agent, { card: 'dev/paint', mirror_owner: stranger, questions: ['shed#Q1'] }),
  ];
  const work = workOf({
    questions,
    starters: [agent, stranger],
    agents: { [agent]: maker(), [stranger]: maker() },
    purposes: [purposeOf('shed', steps)],
  });
  const mine = placeOf(whoseOf(work, agent), false);
  const other = placeOf(whoseOf(work, stranger), false);
  assert.deepEqual(pageSteps(work, agent), ['T1']);
  assert.deepEqual(pageSteps(work, stranger), ['T1', 'T2']);
  const [done] = onPage(work, agent);
  const [active] = onPage(work, stranger);
  assert.deepEqual([standOf(work, done), counted(done.steps).all], ['today', 1]);
  assert.deepEqual([belongsTo(mine)(questions[0]), belongsTo(other)(questions[0])], [true, false]);
  assert.deepEqual(movesIn(work, mine), []);
  assert.deepEqual(
    [agent, stranger].map(id => questions.filter(questionsFor(work, id)).length),
    [1, 0],
  );
  const cells = [mine, other].map(
    place =>
      goalCells(
        [{ key: 'dev/paint', state: 'todo' }],
        work,
        () => false,
        () => true,
        place,
      )[0].look,
  );
  assert.deepEqual(cells, ['none', 'his']);
  assert.equal(
    stepLine(active.steps, active.steps[1], (_key, args) => String(args?.all)),
    '2 step working',
  );
  const [unit] = openUnits(work);
  assert.equal(piecesOf(work, { kind: 'work', unit }, { asks: new Set() })[0].steps.length, 2);
});

test('a legacy signer cannot count a mirrored card against the wrong officer’s limit', () => {
  const step = signedBy('T1', stranger, { mirror_owner: agent });
  const work = workOf(
    {
      agents: { [agent]: maker(), [stranger]: maker() },
      starters: [agent, stranger],
      starts: { shed: at(0) },
      purposes: [purposeOf('shed', [step], { by: stranger })],
    },
    {
      register: {
        failed: [],
        cut: false,
        events: [],
        pieces: [
          { id: 'P1', owner: stranger, place: 'doing', order: 1, title: 'Plant', at: at(0), legacy: false },
          {
            id: 'shed',
            owner: stranger,
            place: 'doing',
            order: 2,
            title: 'Water',
            at: at(0),
            legacy: true,
            link: { board: 'shed', run: at(0), ticket: null },
          },
        ],
      },
    },
  );
  for (const [id, expected] of [
    [agent, 'shed'],
    [stranger, 'P1'],
  ]) {
    const page = whoseOf(work, id);
    assert.ok(page.kind === 'own');
    assert.deepEqual(
      runningOf(work, id, page.visible).map(r => r.id),
      [expected],
    );
  }
  assert.equal(work.register?.pieces[1].owner, stranger);
});

test('a duplicate label never adds a second copy of an officer’s own card', () => {
  const card = 'plan/seed';
  const work = workOf({
    agents: { [agent]: maker(), [worker]: maker({ parent: agent, task: 'seed' }) },
    starters: [agent],
    tickets: [loneOf('T1', 'working', { card }), loneOf('T2', 'working', { card, by: null })],
  });
  assert.deepEqual(pageSteps(work, agent), ['T1']);
});

test('unassigned mirrors stay in everybody while the asker keeps its question and stop', () => {
  const q = wait('Q1', { by: stranger, ticket: 'T1' });
  const step = signedBy('T1', stranger, { mirror_owner: null, questions: [q.key] });
  const work = workOf({ starters: [agent, stranger], purposes: [purposeOf('shed', [step])], questions: [q] });
  const all = placeOf(undefined, true);
  const stops = [agent, stranger].map(id => ({
    id,
    name: id,
    workspaceId: 'w',
    why: 'permission' as const,
    since: at(50),
  }));
  const { agents } = stopsOf(work, stops);
  assert.deepEqual(
    agents.map(stop => stop.unit),
    [undefined, undefined],
  );
  assert.equal(blocksOf(all, agents, onPage(work)).agents.length, stops.length);
  assert.ok(belongsTo(all)(q));
  for (const id of [agent, stranger]) {
    const place = placeOf(whoseOf(work, id, undefined, stops), false);
    assert.equal(belongsTo(place)(q), id === stranger);
    assert.equal(questionsFor(work, id, stops)(q), id === stranger);
    assert.deepEqual(piecesOf(work, place, { asks: new Set([q.key]) }), []);
    assert.deepEqual(
      blocksOf(place, agents, []).agents.map(s => s.id),
      [id],
    );
  }
});

test('a waiting question alone opens the asker’s page even when the step belongs elsewhere', () => {
  const q = wait('Q1', { by: agent, ticket: 'T1' });
  const step = signedBy('T1', agent, { mirror_owner: stranger, questions: [q.key] });
  const work = workOf({
    agents: { [agent]: maker(), [stranger]: maker() },
    starters: [agent, stranger],
    purposes: [purposeOf('shed', [step])],
    questions: [q],
  });
  const page = placeOf(whoseOf(work, agent), false);
  assert.equal(page.kind, 'mine');
  assert.deepEqual(pageSteps(work, agent), []);
  assert.ok(belongsTo(page)(q));
  assert.deepEqual(
    [agent, stranger].map(id => questionsFor(work, id)(q)),
    [true, false],
  );
});

test('a stop stays with the worker and its officer without linking their row to another team’s step', () => {
  const step = signedBy('T1', stranger, { mirror_owner: stranger, line: [{ ...line(1)[0], by: agent }] });
  const work = workOf({
    agents: { [agent]: maker(), [stranger]: maker(), [worker]: maker({ parent: agent, ticket: 'T1' }) },
    starters: [agent, stranger],
    purposes: [purposeOf('shed', [step])],
  });
  for (const why of ['permission', 'error'] as const) {
    const stops = [{ id: worker, name: 'Painter', workspaceId: workspace, why, since: at(55) }];
    const { agents } = stopsOf(work, stops);
    assert.equal(agents[0].step?.id, 'T1');
    const blocks = (id: string) =>
      blocksOf(placeOf(whoseOf(work, id, undefined, stops), false), agents, onPage(work, id));
    for (const id of [agent, worker]) {
      const seen = blocks(id);
      assert.equal(seen.count, 1);
      assert.deepEqual(
        seen.agents.map(row => [row.id, row.unit, row.step]),
        [[worker, undefined, undefined]],
      );
    }
    assert.equal(blocks(stranger).count, 0);
  }
});

test('an open agent shows what it signed and what its labels name, and recognises its own questions', () => {
  const door = loneOf('T07', 'todo', { by: agent, root: 'dev/door', card: 'dev/door', questions: ['shed#Q3'] });
  const roof = purposeOf('roof', [signedBy('T01', worker, { id: 'T01' })]);
  const questions = [wait('Q1'), wait('Q2', { by: worker }), wait('Q3'), wait('Q4', { by: null })];
  const agents = { [worker]: maker({ name: 'painter', task: 'door' }) };
  const whose = whoseOf(workOf({ purposes: [shed, roof], tickets: [door], questions, agents }), worker);
  assert.ok(whose.kind === 'own');
  assert.deepEqual(
    [whose.units.map(unit => unit.id), whose.signed, whose.name],
    [['roof', 'shared#T07'], true, 'painter'],
  );
  assert.deepEqual(ids(questions.filter(row => inConversation(whose, row.by))), ['Q2']);
});

test('a ticket label counts only on the board of the agent above, and only for a ticket that was there first', () => {
  const other = purposeOf('other', [signedBy('T02', stranger)]);
  const boards = { purposes: [shed, other], questions: [wait('Q1')] };
  const seen = (more: Partial<Maker>) => {
    const own = ownOf(workOf(boards), worker, maker({ ticket: 'T02', ...more }));
    return own ? [own.units.map(u => u.id), own.signed] : 'none';
  };
  assert.deepEqual(seen({ parent: agent }), [['shed'], false]);
  assert.equal(seen({ parent: null }), 'none');
  assert.equal(seen({ parent: agent, created: at(5) }), 'none');
});

test('a cyclic parent chain ends and a worker shows the owner by name', () => {
  const agents = {
    [worker]: maker({ parent: helper }),
    [helper]: maker({ parent: agent }),
    [agent]: maker({ name: 'first officer', parent: worker }),
  };
  const work = workOf({ purposes: [shed], questions: [wait('Q1')], agents });
  const whose = whoseOf(work, worker);
  assert.ok(whose.kind === 'above');
  assert.deepEqual([whose.id, whose.name], [agent, 'first officer']);
  assert.equal(whoseOf(work, stranger).kind, 'none');
  assert.equal(
    whoseOf(work, stranger, maker({ parent: helper })).kind,
    'above',
    'Paseo knows an agent the read does not',
  );
  assert.equal(whoseOf(workOf({ agents }), worker).kind, 'none', 'a circle of agents ends');
});

test('work that is over is named after what is open, the newest first', () => {
  const over = (id: string, minute: number) => purposeOf(id, [stepOf('done', { by: agent, updated: at(minute) })]);
  const whose = whoseOf(workOf({ purposes: [over('old', 5), shed, over('new', 20)] }), agent);
  assert.ok(whose.kind === 'own');
  assert.deepEqual([whose.units.map(unit => unit.id), whose.over], [['shed'], ['new', 'old']]);
});

test('the waiting question that holds most steps up stands first, then the oldest, then an idle one, and one nobody asks any more last', () => {
  const day = 24 * 60;
  const quiet = purposeOf('quiet', [stepOf('todo', { id: 'T09', updated: at(day * 2), questions: ['shed#moved'] })]);
  const none: Question['holds'] = [];
  const rows = [
    wait('new', { asked: at(day * 4), holds: none }),
    wait('unsaid', { asked: at(0) }),
    wait('holds', { asked: at(day), holds: [{ id: 'T02', title: 'Paint' }] }),
    wait('holds-two', {
      asked: at(day * 2),
      holds: [
        { id: 'T03', title: 'Roof' },
        { id: 'T04', title: 'Door' },
      ],
    }),
    wait('big', { asked: at(5), holds: none, big: 'All the rest is built on it' }),
    wait('gone', { by: stranger, holds: [{ id: 'T02', title: 'Paint' }] }),
    wait('nobody', { by: null }),
    wait('idle', { asked: at(1), holds: none }),
    wait('moved', { asked: at(2), holds: none }),
  ];
  const people = { [agent]: { name: null, seat: null } };
  const work = workOf({ purposes: [quiet], people, questions: rows }, { at: at(day * 3 + 60) });
  assert.deepEqual(ids(inOrder(work, rows, [])), [
    'holds-two',
    'holds',
    'unsaid',
    'moved',
    'big',
    'new',
    'idle',
    'gone',
    'nobody',
  ]);
});

test('going through the questions of a group meets each once, passes those he answered, and never enters the other group', () => {
  const day = 24 * 60;
  const rows = ['a', 'b', 'c', 'd', 'e', 'f'].map(id =>
    wait(id, { asked: at(0), by: id === 'e' ? null : agent, holds: id === 'f' ? [] : null }),
  );
  const people = { [agent]: { name: null, seat: null } };
  const work = workOf({ people, questions: rows }, { at: at(day * 2) });
  const keyOf = (id: string) => rows.find(row => row.id === id)?.key ?? '';
  const round = roundOf(work, rows, new Set([keyOf('d')]), row => row.id !== 'c', []);
  assert.deepEqual(
    [round.waits, round.others, round.sent].map(ids),
    [['a', 'b', 'f', 'e'], ['c'], ['d']],
    'an old one and one whose asker is gone are open like the rest',
  );
  const answered = new Set<string>();
  const next = (id: string) => nextIn(round, keyOf(id), row => answered.has(row.id))?.id;
  assert.deepEqual([next('a'), next('f'), next('e')], ['b', 'e', 'a'], 'around to the one he passed');
  assert.equal(next('c'), undefined, 'the only one of the others');
  for (const id of ['a', 'b', 'f']) answered.add(id);
  assert.deepEqual([next('a'), next('f'), next('e')], ['e', 'e', undefined]);
  const place = (id: string) => {
    const turn = turnIn(round, keyOf(id), row => row.id === 'a');
    return turn && [turn.part, turn.at, turn.rows.length];
  };
  assert.deepEqual(
    [place('b'), place('a'), place('c')],
    [
      ['waits', 0, 3],
      ['waits', 0, 4],
      ['others', 0, 1],
    ],
  );
  assert.equal(place('d'), undefined, 'what he answered has no turn');
});

test('while the order is held a new one comes last, one that is open no more leaves, and one that counted down stays', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map(id => wait(id));
  const before = { waits: [b, a], others: [c], sent: [] };
  const now = { waits: [d, a, b], others: [], sent: [c] };
  const seen = (stays?: Set<string>) => {
    const { waits, others, sent } = placed(now, before, stays);
    return [waits, others, sent].map(ids);
  };
  assert.deepEqual(seen(), [['b', 'a', 'd'], [], ['c']]);
  assert.deepEqual(seen(new Set([c.key])), [['b', 'a', 'd'], ['c'], []]);
  assert.deepEqual(ids(placed(now).waits), ['d', 'a', 'b'], 'nothing is held');
});

test('a question waits only as long as the records say so, and a read with gaps settles nothing', () => {
  const old = wait('Q1');
  const answer = { at: at(5), choice: 'A', words: null, by: agent };
  const waits = (questions: Question[], failed: string[] = [], opened = { ...old }) => {
    const { waits, answer } = asItIs(workOf({ questions }, { failed }), opened);
    return [waits, answer?.choice];
  };
  const unread = ['Progress, /project: unreadable'];
  assert.deepEqual(waits([wait('Q1')]), [true, undefined]);
  assert.deepEqual(waits([wait('Q1', { waits: false })]), [false, undefined], 'its run ended without an answer');
  assert.deepEqual(waits([wait('Q1', { waits: false, answer })]), [false, 'A']);
  assert.deepEqual(waits([wait('Q2')]), [false, undefined], 'the read is whole and does not hold it');
  assert.deepEqual(waits([], unread), [true, undefined], 'its board was not read');
  assert.deepEqual(waits([wait('Q2')], ['roof']), [false, undefined], 'its board was read, the gap is elsewhere');
  assert.deepEqual(
    waits([wait('Q2')], [`/project, ${workspace}, Q1: line 3: no usable options`]),
    [true, undefined],
    'it could not be read itself',
  );
  const later = wait('Q1', { asked: at(9) });
  for (const failed of [[], unread])
    assert.deepEqual(waits([later], failed), [false, undefined], 'its key has a new one');
  const open = { ...old };
  assert.deepEqual(waits([], [], open), [false, undefined]);
  assert.deepEqual(waits([], unread, open), [false, undefined], 'what no longer waited does not wait again');
  assert.deepEqual(waits([wait('Q1', { waits: false, answer })], [], open), [false, 'A']);
  assert.deepEqual(waits([], unread, open), [false, 'A'], 'the answer it showed stays');
  assert.deepEqual(waits([], [], open), [false, 'A']);
  assert.deepEqual(waits([wait('Q1')], [], open), [true, undefined], 'a read that holds it decides');
  const gone = (failed: string[], questions: Question[] = []) => isGone(workOf({ questions }, { failed }), old);
  assert.deepEqual([gone([]), gone(['shed']), gone(['shed'], [old])], [true, false, true]);
});

test('an asker that moved to another workspace is not there to read an answer', () => {
  const gone = (workspaceId?: string | null) =>
    isGone(workOf({ people: { [agent]: { name: null, seat: null, workspaceId } } }), question());
  assert.deepEqual([gone(workspace), gone(null), gone(), gone('another')], [false, false, false, true]);
  assert.equal(isGone(workOf(), question()), true);
});

test('the open agent is read from the tab, also for a helper inside it, and not from another panel', () => {
  const tab = (panelId: string, params: object) => agentOf({ id: 't', panelId, params: { ...params } });
  assert.equal(tab('paseo/agent', { agentId: worker }), worker);
  assert.equal(tab('paseo/subagent', { parentAgentId: agent, subagentId: 'x' }), agent);
  assert.equal(tab('paseo/file', { path: 'a.md' }), undefined);
  assert.equal(tab('other/panel', { agentId: worker }), undefined);
  assert.equal(agentOf(undefined), undefined);
});

test('an unsigned parent still sees a worker question and a worker stop', () => {
  const agents = { [worker]: maker({ parent: agent }) };
  const asked = whoseOf(
    workOf({ agents, questions: [wait('mine', { by: worker }), wait('other', { by: stranger })] }),
    agent,
  );
  assert.ok(asked.kind === 'own');
  assert.ok(inConversation(asked, worker));
  const halted = whoseOf(workOf({}), agent, undefined, [
    {
      id: worker,
      name: null,
      since: at(1),
      why: 'permission',
      workspaceId: workspace,
      parent: { id: agent, name: null, detail: '', failed: false },
    },
  ]);
  assert.ok(halted.kind === 'own' && halted.workers?.has(worker));
});

test('a signed worker sees its owner, the task it helps with and sibling questions', () => {
  const agents = {
    [agent]: maker({ name: 'Builder' }),
    [worker]: maker({ parent: agent, name: 'Painter' }),
    [helper]: maker({ parent: agent }),
  };
  const board = workOf({
    agents,
    purposes: [shed, purposeOf('roof', [signedBy('T03', worker)])],
    questions: [wait('a'), wait('b', { by: helper }), wait('c', { by: stranger })],
  });
  const page = whoseOf(board, worker);
  assert.ok(page.kind === 'above');
  assert.deepEqual(
    [page.id, page.worker, ids(board.boards.questions.filter(row => inConversation(page, row.by)))],
    [agent, { name: 'Painter', unit: 'roof' }, ['a', 'b']],
  );
  assert.deepEqual(page.units.map(u => u.id).sort(), ['roof', 'shed']);
});

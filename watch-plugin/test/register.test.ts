import { compiled, paneHooks, textReader } from './compiled.ts';
import { everyUnit, pieceNumber, pieceTitle } from '../client/work/model.ts';
import type { Work } from '../shared/work.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { work, workRead, type Registered } from '../shared/work.ts';
import { byAgent, byLine, groupedBy, piecesOf, placeOf, belongsTo, madeIn } from '../client/work/view.ts';
import { loadOf, recordedWords, runningOf } from '../client/work/record-words.ts';
import { sayIn } from '../client/work/words.ts';
import { blocksOf, stopsOf } from '../client/work/halts.ts';
import { questionsFor, whoseOf } from '../client/work/whose.ts';
import { endpoint, fleetTools } from './fleet-harness.ts';
import { agent, at, workOf, stepOf, purposeOf, loneOf, question, projectWithBoard } from './work-harness.ts';

const maker = { name: 'Painter', created: at(0), parent: null, task: null, ticket: null };
const agents = { [agent]: maker, assistant: { ...maker, parent: agent }, owner: { ...maker, parent: agent } };
const entry = (id: string, place: Registered['place'], more: Partial<Registered> = {}) => ({
  id,
  place,
  title: `Gate ${id}`,
  owner: 'owner',
  order: 1,
  at: at(5),
  legacy: false,
  ...more,
});
const gate = purposeOf('gate', [stepOf('working', { id: 'T1', by: 'assistant', piece_id: 'P1' })]);
const read = (pieces: ReturnType<typeof entry>[]) =>
  work.parse({
    ...workOf({
      agents,
      starters: [agent],
      purposes: [gate],
      starts: { gate: at(0) },
      questions: [question({ by: 'assistant', board: 'gate', ticket: 'T1' })],
    }),
    register: { pieces, events: [], failed: [], cut: false },
  });
const linked = entry('P1', 'doing', { link: { board: 'gate', run: at(0), ticket: 'T1' }, order: 2 });
test('handing over a piece leaves the signing officer’s other work and question on its own page', () => {
  for (const mirror_owner of [undefined, 'owner']) {
    const w = read([linked]);
    w.boards.starters = [agent, 'assistant'];
    w.boards.agents.assistant.parent = null;
    w.boards.purposes[0].steps[0].mirror_owner = mirror_owner;
    w.boards.tickets = [loneOf('T2', 'working', { by: 'assistant' })];
    const page = (id: string) => {
      const place = placeOf(whoseOf(w, id), false);
      assert.ok(place.kind === 'mine');
      return [place.whose.id, place.whose.units.map(u => u.id), belongsTo(place)(w.boards.questions[0])];
    };
    assert.deepEqual(page('assistant'), ['assistant', ['shared#T2'], true]);
    assert.deepEqual(page('owner'), ['owner', ['gate'], false]);
  }
});

for (const registered of [true, false]) {
  test(`a ${registered ? 'registered team' : 'stop’s parent'} wins over a page suggested for an archived signer`, () => {
    const w = read(registered ? [linked] : []);
    if (!registered) w.boards.purposes = [];
    delete w.boards.agents.assistant;
    w.boards.starters = [agent, 'owner'];
    const parent = { id: 'owner', name: null, detail: '', failed: false };
    const stop = { id: 'assistant', name: null, workspaceId: 'w', why: 'permission' as const, since: at(5), parent };
    const page = (id: string) => whoseOf(w, id, undefined, registered ? [] : [stop]);
    const activity = [{ id: 'A1', at: at(6), by: 'assistant', text: 'Rain' }];
    w.boards.unattached = [{ board: 'gate', starter: agent, pages: { assistant: agent }, activity, outputs: [] }];
    const notes = (id?: string) => madeIn(w, placeOf(id ? page(id) : undefined, !id)).activity.map(x => x.row);
    assert.deepEqual(notes('owner'), activity);
    assert.deepEqual(notes(agent), []);
    assert.equal(page(agent).kind, 'none');
    assert.deepEqual(notes(), activity);
  });
}

test('a registered owner takes precedence for a step, its question and the worker page', () => {
  const w = read([linked]);
  assert.equal(w.boards.purposes[0].steps[0].piece_id, 'P1');
  const mine = placeOf(whoseOf(w, 'assistant'), false);
  assert.ok(mine.kind === 'mine');
  assert.equal(mine.whose.id, 'owner');
  assert.equal(mine.whose.units[0].id, 'gate');
  assert.ok(belongsTo(mine)(w.boards.questions[0]));
  assert.equal(whoseOf(w, agent).kind, 'none');
  const rows = piecesOf(w, mine, { asks: new Set() });
  assert.deepEqual([...byAgent(w, rows).keys()], ['owner']);
  w.boards.tickets.push(loneOf('T2', 'working', { by: agent }));
  const all = piecesOf(w, { kind: 'all', missing: false }, { asks: new Set() });
  assert.deepEqual([...byAgent(w, all, 'assistant').keys()], ['owner', agent]);
});
test('an explicit piece alone keeps the worker’s question, card and stop on its officer’s page', () => {
  const stops = [{ id: 'assistant', name: 'Painter', workspaceId: 'w', why: 'permission' as const, since: at(55) }];
  const shown = ['owner', agent, null].map(mirror_owner => {
    const w = read([{ ...linked, link: { board: 'gate', run: at(0), ticket: null } }]);
    w.boards.agents.assistant.parent = null;
    const [q] = w.boards.questions;
    const step = stepOf('waiting', { id: 'T1', by: 'assistant', mirror_owner, questions: [q.key] });
    w.boards.purposes = [purposeOf('gate', [step], { piece_id: 'P1' })];
    const page = placeOf(whoseOf(w, 'owner'), false);
    const blocks = blocksOf(page, stopsOf(w, stops).agents, []);
    return [belongsTo(page)(q), questionsFor(w, 'owner')(q), questionsFor(w, agent)(q), blocks.count];
  });
  assert.deepEqual(shown, Array(3).fill([true, true, false, 1]));
});

test('a mirrored worker follows its registered officer only after its parent leaves', async t => {
  const { root } = await projectWithBoard(t, []);
  await fleetTools(t, [
    { id: 'archived', archivedAt: at(5) },
    { id: 'closed', status: 'closed' },
    { id: 'idle', status: 'idle' },
  ]);
  const { work: snapshot } = await endpoint([root])(workRead, { workspaceId: 'ws0', phase: 'boards' });
  assert.ok(snapshot?.boards.agents_read);
  assert.equal(snapshot.boards.agents.archived, undefined);
  for (const parent of ['missing', 'archived', 'closed', 'idle']) {
    await t.test(parent, () => {
      const w = read([linked]);
      Object.assign(w.boards.agents, snapshot.boards.agents);
      w.boards.agents.assistant.parent = parent;
      w.boards.purposes[0].steps[0].mirror_owner = 'owner';
      const [q] = w.boards.questions;
      const stops = [{ id: 'assistant', name: 'Painter', workspaceId: 'w', why: 'permission' as const, since: at(55) }];
      const team = parent === 'missing' || parent === 'archived' ? 'owner' : parent;
      for (const id of ['owner', parent]) {
        const page = placeOf(whoseOf(w, id, undefined, stops), false);
        const { agents } = blocksOf(page, stopsOf(w, stops).agents, []);
        const here = id === team;
        assert.deepEqual([belongsTo(page)(q), questionsFor(w, id)(q), agents.length], [here, here, Number(here)]);
      }
    });
  }
});

test('a mirror alone cannot recruit its signer into the card owner’s team', () => {
  for (const w of [read([entry('P2', 'doing')]), read([linked])]) {
    w.boards.purposes[0].steps[0].mirror_owner = 'owner';
    const [q] = w.boards.questions;
    assert.ok(questionsFor(w, agent)(q));
    assert.ok(!questionsFor(w, 'owner')(q));
  }
});

test('a split purpose keeps its legacy number, place and running count', () => {
  const w = read([entry('P7', 'doing', { legacy: true, owner: agent, link: linked.link }), entry('P9', 'next')]);
  w.boards.purposes = [
    purposeOf('gate', [
      stepOf('working', { id: 'T1', by: agent }),
      stepOf('todo', { id: 'T2', by: agent, mirror_owner: 'owner' }),
    ]),
  ];
  const page = whoseOf(w, agent);
  assert.ok(page.kind === 'own');
  const [unit] = page.units;
  assert.ok(unit.kind === 'purpose');
  assert.deepEqual(
    unit.row.steps.map(s => s.id),
    ['T1'],
  );
  assert.deepEqual([pieceNumber(unit.row, unit.record), unit.record?.place], ['P7', 'doing']);
  assert.deepEqual(
    runningOf(w, agent, page.visible).map(row => row.id),
    ['P7'],
  );
});

test('all five lines use the recorded order and local completion day even without a board', () => {
  const w = read([
    linked,
    entry('P2', 'doing'),
    entry('P3', 'next'),
    entry('P4', 'waiting', { wait: { piece: 'P7' } }),
    entry('P5', 'paused', { until: '2026-06-01' }),
    entry('P6', 'done'),
    entry('P7', 'done', { at: at(-2880) }),
  ]);
  const place = placeOf(whoseOf(w, 'owner'), false);
  const { open, today } = groupedBy(w, piecesOf(w, place, { asks: new Set() }));
  assert.deepEqual(
    [...byLine(w, [...open, ...today]).values()].map(group => group.map(p => p.unit.record?.id)),
    [['P2', 'P1'], ['P3'], ['P4'], ['P5'], ['P6']],
  );
});
test('a legacy-only read keeps the board and does not change its owner or expose remote records', () => {
  const w = read([entry('old', 'doing', { legacy: true })]);
  assert.deepEqual(whoseOf(w, 'assistant').kind, 'above');
  const rows = piecesOf(w, { kind: 'all', missing: false }, { asks: new Set() });
  assert.deepEqual(
    rows.map(p => p.unit.id),
    ['gate'],
  );
  assert.equal(rows[0].unit.record, undefined);
});
test('a link to an earlier run does not take the new ticket of the same number', () => {
  const w = read([linked]);
  w.boards.purposes = [];
  w.boards.tickets = [loneOf('T1', 'working', { board: 'gate' })];
  w.boards.starts = { gate: at(3) };
  const rows = piecesOf(w, { kind: 'all', missing: false }, { asks: new Set() });
  assert.deepEqual(rows.map(p => p.unit.id).sort(), ['P1', 'gate#T1']);
});

test('the limit, queue, pause date and release describe the record without inventing an answer', () => {
  const say = sayIn(true);
  const queue = entry('P3', 'next', { order: 2 });
  const w = read([linked, entry('P2', 'doing'), queue]);
  const rows = w.register!.pieces;
  assert.equal(loadOf(rows, say), '最多 2 件');
  assert.equal(loadOf([...rows.slice(0, 2), entry('P4', 'doing', { allowed: 'shed#Q2' })], say), '你同意的（Q2）');
  const words = (more: Partial<Registered>, wide = true) => recordedWords(w, { ...queue, ...more }, say, wide);
  const paused = { place: 'paused' as const, until: '2027-01-03' };
  assert.deepEqual(words(paused), ['你同意的，1 月 3 日再問你']);
  assert.deepEqual(words(paused, false), ['1 月 3 日再問你']);
  assert.deepEqual(words({ place: 'waiting', wait: { piece: 'P2' } }), ['等 P2 做完，再排到最前面']);
  assert.deepEqual(words({ released: { question: 'shed#Q1', reason: 'removed' } }), ['排第 2', '不再等 Q1']);
  w.register!.events.push({ id: 'P3', kind: 'refused', at: at(6), v: 1, by: 'owner' });
  assert.deepEqual(words({}), ['排第 2', '想開第 3 件，先排著']);
  w.register!.events.push({ id: 'P4', kind: 'first', at: at(7), v: 1, by: 'person', swap: 'P3' });
  assert.deepEqual(words({}), ['排第 2', '讓給 P4']);
});

test('a refused start by someone else is never the owner trying for a third piece', () => {
  const queue = entry('P3', 'next');
  const w = read([linked, entry('P2', 'doing'), queue]);
  const event = { id: 'P3', kind: 'refused', at: at(6), v: 1, by: 'assistant' };
  w.register!.events.push(event);
  assert.deepEqual(recordedWords(w, queue, sayIn(true)), ['排第 1', undefined]);
});
test('piece numbers prefer the ticket then the registered piece, never a board key', () => {
  const w = read([linked]);
  const [unit] = everyUnit(w);
  assert.equal(pieceNumber(unit.row, unit.record), 'P1');
  assert.equal(pieceTitle(unit.row), 'P1 gate');
  assert.equal(pieceNumber({ ...gate, id: 'T8' }, linked), 'T8');
  assert.equal(pieceNumber(purposeOf('shed', [])), undefined);
});

async function progress(w: Work, chinese = true) {
  const hooks = paneHooks();
  const place = placeOf(whoseOf(w, 'owner'), false);
  const groups = groupedBy(w, piecesOf(w, place, { asks: new Set() }));
  const screen = { work: w, place, colors: {}, say: sayIn(chinese), changes: {} };
  const tones = new Map<string, string>();
  let toggle: () => void = () => assert.fail('missing fold');
  const modules = {
    react: hooks.react,
    'react/jsx-runtime': await import('react/jsx-runtime'),
    './parts.tsx': {
      useScreen: () => screen,
      Press: ({ children, onPress }: { children: unknown; onPress: typeof toggle }) => {
        toggle = onPress;
        return children;
      },
      Words: ({ children, tone }: { children: unknown; tone: string }) => {
        for (const label of textReader()(children)) tones.set(label, tone);
        return children;
      },
    },
    './model.ts': await import('../client/work/model.ts'),
    './view.ts': await import('../client/work/view.ts'),
    './register.ts': await import('../client/work/register.ts'),
    './waiting-section.tsx': { useGroupStyle: () => ({}) },
    './live.ts': { useLive: () => () => false },
    './record-words.ts': await import('../client/work/record-words.ts'),
    './served.ts': await import('../client/work/served.ts'),
    './halts.ts': await import('../client/work/halts.ts'),
    './pieces.ts': { usePieces: () => groups },
    './needing.tsx': { useNeedIn: () => () => undefined, useNeeding: () => ({ held: [] }) },
    './taking.tsx': { useTaking: () => ({ of: () => undefined, held: [] }) },
    '../../shared/away.ts': await import('../shared/away.ts'),
    './course.tsx': { useWay: () => ({ rows: [] }) },
    './piece-ask.tsx': { usePresetHold: () => () => undefined },
    './work-box.tsx': { useWorkAsk: () => ({}) },
    './calm.ts': { useCalm: () => true },
    './waiting-list.tsx': { useRound: () => ({}) },
    'react-native': { Platform: { OS: 'ios' } },
    './following.tsx': { useFollowing: () => ({ tied: { rows: [] } }), useNews: () => null },
    './stands.tsx': { usePieceStands: () => () => ({}), asBits: () => [] },
  };
  const controls = await compiled('piece-controls.tsx', modules);
  const { ProgressPart } = (await compiled('progress.tsx', {
    ...modules,
    './piece-controls.tsx': controls,
  })) as typeof import('../client/work/progress.tsx');
  const show = (heading = false) => {
    hooks.begin();
    const block = ProgressPart();
    const node = block.type(block.props);
    return textReader(['children', 'title', 'act', 'short'])(heading ? node.props.children[0] : node);
  };
  return { show, tones, toggle: () => toggle() };
}

test('an idle owner sees just the first queued piece and both actions before expanding', async () => {
  const page = await progress(read([{ ...linked, place: 'next' }, entry('P2', 'next', { order: 2 })]));
  const first = page.show();
  assert.equal(first.filter(s => s === 'gate').length, 1);
  assert.ok(first.includes('先做') && first.includes('派出去'));
  assert.ok(!first.includes('Gate P2'));
  page.toggle();
  assert.ok(page.show().includes('Gate P2'));
});

test('the count above the limit uses plain text', async () => {
  const page = await progress(read([linked, entry('P2', 'doing'), entry('P3', 'doing'), entry('P4', 'doing')]));
  page.show(true);
  assert.equal(page.tones.get('多了 2 件'), 'plain');
  assert.ok(page.show(true).join('').endsWith('多了 2 件'));
});

test('an idle registered piece opens in place and folds again', async () => {
  const page = await progress(read([entry('P5', 'doing', { at: at(-5000) })]));
  const first = page.show();
  assert.ok(first.includes('三天以上沒動的 1 件') && !first.includes('Gate P5'));
  page.toggle();
  assert.ok(page.show().includes('Gate P5'));
  page.toggle();
  assert.ok(!page.show().includes('Gate P5'));
});

test('count punctuation stays at the end of each part', async () => {
  const page = await progress(read([linked, entry('P2', 'doing'), entry('P3', 'doing')]));
  const labels = page.show(true);
  assert.ok(labels.includes('最多 2 件，'), labels.join('|'));
  assert.ok(labels.includes('3 件，') && !labels.includes('，'));
});

test('the limit includes idle registered work and only nonquiet legacy runs of this owner', async () => {
  const page = await progress(
    read([
      linked,
      entry('P2', 'doing', { at: at(-6000) }),
      entry('older', 'doing', { legacy: true, quiet: true }),
      entry('fresh', 'doing', { legacy: true }),
      entry('P3', 'doing', { owner: agent }),
      entry('P4', 'waiting'),
    ]),
  );
  const labels = page.show(true);
  assert.ok(labels.includes('多了 1 件'), labels.join('|'));
});

for (const [visible, idle, over] of [
  [1, 2, 1],
  [2, 1, 1],
  [3, 5, 6],
  [5, 5, 8],
  [3, 0, 1],
]) {
  test(`the limit counts ${visible} visible and ${idle} untouched pieces of this owner`, async () => {
    const work = read([
      linked,
      ...Array.from({ length: visible + idle - 1 }, (_, i) =>
        entry(`P${i + 2}`, 'doing', { at: at(i + 1 < visible ? 0 : -6000) }),
      ),
      entry('other', 'doing', { owner: agent, at: at(-6000) }),
      entry('quiet', 'doing', { legacy: true, quiet: true, at: at(-6000) }),
    ]);
    const zh = await progress(work);
    const en = await progress(work, false);
    assert.deepEqual(
      [zh.show(true).join(''), en.show(true).join('')],
      [
        `進度在做${visible} 件，最多 2 件，多了 ${over} 件` + (idle ? `（算進沒動的 ${idle} 件）` : ''),
        `ProgressDoing${visible}; Up to 2; ${over} over the limit` + (idle ? ` (counting ${idle} not touched)` : ''),
      ],
    );
  });
}

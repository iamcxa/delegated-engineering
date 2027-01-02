import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as jsx from 'react/jsx-runtime';
import * as answers from '../shared/answer.ts';
import * as reach from '../client/work/reach.ts';
import * as whose from '../client/work/whose.ts';
import * as model from '../client/work/model.ts';
import { sayIn } from '../client/work/words.ts';
import { agent, at, question, workOf, stepOf, purposeOf } from './work-harness.ts';
import { compiled, paneHooks, textReader } from './compiled.ts';
import type { Question } from '../shared/work.ts';

const other = question({ by: 'outside', title: 'Outside', key: 'elsewhere' });
const mine = question({ title: 'Open' });
const child = question({ by: 'helper', title: 'Child', key: 'helper' });
const given: answers.Given = {
  kind: 'answer',
  key: mine.key,
  asked: mine.asked,
  said: 'A',
  choice: 'A',
  at: at(2),
  due: Date.parse(at(2)),
  to: null,
  state: 'held',
  words: null,
};

async function onScreen(
  actions: Record<string, () => void> = {},
  check = async () => true,
  board = mine,
  phone = true,
  agentId = agent,
  history: answers.Given[] = [],
) {
  const hooks = paneHooks();
  const { begin, react } = hooks;
  let waits = [mine, child, other];
  let message = at(0);
  let permission = false;
  let sent: answers.Given | undefined;
  let draft = '';
  let changed: string | undefined;
  let pick = '';
  const work = workOf({
    questions: [board, child, other],
    purposes: [purposeOf('T8', [stepOf('working', { id: 'T3', title: 'Mix' })], { title: 'Paint', board: 'shed' })],
    agents: {
      [agent]: { parent: null, name: 'Painter', task: null, ticket: null, created: null },
      helper: { parent: agent, name: 'Helper', task: null, ticket: null, created: null },
    },
  });
  const of = (q: Question) => (q.key === mine.key ? sent : undefined);
  const answering = {
    of,
    pressedOf: () => undefined,
    draftOf: () => draft,
    boxOf: () => ({ value: draft }),
    pickOf: () => pick,
    changedOf: () => changed,
    leftOf: () => 3000,
    lostOf: () => !!changed,
    historyOf: () => history,
  };
  const say = sayIn(true);
  const read = textReader(['children', 'line']);
  const waiting = await compiled('waiting.tsx', {
    'react/jsx-runtime': jsx,
    react: { useLayoutEffect: (effect: () => void) => effect() },
    './answering.tsx': { useAnswering: () => answering },
    './parts.tsx': { useScreen: () => ({ work }) },
    './acts.tsx': { CopyButton: ({ text }: { text: string }) => ['copy', text] },
    '../../shared/answer.ts': answers,
    './whose.ts': whose,
  });
  const { ForCard, Footer } = (await compiled('question-card.tsx', {
    'react/jsx-runtime': jsx,
    react: {
      ...react,
      useLayoutEffect: (effect: () => void) => effect(),
      useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
    },
    'react-native': { View: 'View', useWindowDimensions: () => ({ height: 844 }) },
    '@getpaseo/plugin/client/ui': { ScrollView: 'Scroll' },
    '@getpaseo/plugin/client': { useAgent: () => permission, useRpc: () => check },

    './rows.tsx': { Small: ({ bits }: { bits: string[] }) => bits },
    './later.tsx': { RestCount: () => 'rest-count' },
    '../../shared/answer.ts': answers,
    './whose.ts': whose,
    './model.ts': model,
    './reach.ts': reach,
    './waiting-list.tsx': { useWaitBit: () => [], useRound: () => ({ waits, others: [] }) },
    './answering.tsx': {
      useAnswering: () => answering,
      useReach: () => (q: Question) => ({
        rest: q.key === 'rest' ? { state: 'putOff' } : undefined,
        given: of(q),
        reach: reach.reachOf(q, of(q), true),
      }),
    },
    './parts.tsx': {
      useScreen: () => ({
        work,
        say,
        phone,
        colors: {},
        open: ({ kind }: { kind: string }) => {
          actions.opened = () => kind;
        },
      }),
      his: {},
      Words: 'Words',
      Press: ({ testID, onPress, children }: { testID: string; onPress: () => void; children: unknown }) => {
        actions[testID] = onPress;
        return children;
      },
    },
    './question-talk.tsx': {
      ChangeButton: ({ question, change }: { question: Question; change: (prior: answers.Prior) => void }) => {
        actions.change = () => change(answers.currentAnswer(question, sent)!);
        return null;
      },
    },
    './waiting.tsx': {
      ...waiting,
      useCancelChange: () => () => {},
      useSending: (_q: Question, _shut: boolean, _after: unknown, prior?: answers.Prior) => ({
        buttons: prior ? [prior.at, prior.choice, answering.draftOf(), answering.pickOf()] : 'controls',
      }),
      Ask: ({ compact }: { compact: (child: string) => unknown }) => compact('input'),
    },
    './stopped.ts': { watch: { message: () => message } },
    './counting.tsx': { Counting: () => 'counting' },
    './grounds.tsx': { textOf: () => '' },
  })) as unknown as Record<string, (props: { agentId: string }) => unknown>;
  return (
    change: Partial<{
      waits: Question[];
      message: string;
      sent: answers.Given;
      permission: boolean;
      draft: string;
      changed: string;
      pick: string;
      fresh: Question;
    }> = {},
  ) => {
    ({ waits = waits, message = message, sent = sent, permission = permission, draft = draft } = change);
    if (change.fresh) work.boards.questions[0] = change.fresh;
    changed = change.changed;
    pick = change.pick ?? pick;
    begin();
    const props = { agentId };
    ForCard(props);
    return read(Footer(props));
  };
}

test('a refused second correction takes the fresh board answer without dropping the draft or pick', async () => {
  const board = question({ waits: false, answer: { choice: 'A', by: agent, at: at(1), words: null } });
  const actions: Record<string, () => void> = {};
  const draw = await onScreen(actions, undefined, board);
  const sent = { ...given, choice: 'B', state: 'sent' as const, from: answers.currentAnswer(board) };
  draw({ sent, waits: [] });
  actions.change();
  const changed = at(1);
  assert.ok(draw({ changed, draft: 'Try plum', pick: 'C' }).includes(changed));
  const fresh = { ...board, answer: { choice: 'B', by: agent, at: at(3), words: null } };
  draw({ fresh, changed });
  const page = draw({ changed });
  for (const word of [at(3), 'B', 'Try plum', 'C']) assert.ok(page.includes(word), page.join(' '));
  assert.ok(draw().includes(at(3)));
});

test('the footer stays in the family, keeps the open question, and folds for permission unless writing', async () => {
  const draw = await onScreen();
  const page = draw();
  assert.ok(page.includes('Child') && !page.includes('Outside') && page.includes('input'));
  const next = draw({ waits: [child, mine] });
  assert.ok(next.indexOf('Open') > next.indexOf('Child'));
  assert.ok(!draw({ permission: true }).includes('input'));
  assert.ok(draw({ draft: 'Which one?' }).includes('input'));
  assert.deepEqual(draw({ waits: [other] }), []);
});

test('the last held answer becomes one quiet row until a new conversation message', async () => {
  const draw = await onScreen();
  const held = draw({ sent: given });
  assert.ok(held.includes('counting') && !held.includes('input'));
  const sent = { ...given, state: 'sent' as const };
  const page = draw({ sent, waits: [child] });
  const receipt = sayIn(true)('youChose', { letter: given.choice ?? '' });
  assert.ok(page.includes(receipt) && page.includes('input'));
  const reopen = await onScreen();
  assert.ok(reopen({ sent, waits: [] }).includes(receipt));
  draw({ message: at(5) });
  await Promise.resolve();
  assert.ok(!draw().includes(receipt));
});

test('the quiet row goes when the page is opened and it shows the sent change before that', async () => {
  const actions: Record<string, () => void> = {};
  const draw = await onScreen(actions);
  const sent = {
    ...given,
    state: 'sent' as const,
    choice: 'B',
    from: { choice: 'A', at: at(1), said: 'Red', words: null },
    linked: { at: at(3), answer: 'Done' },
  };
  const receipt = sayIn(true)('youChose', { letter: 'B' });
  const waits: Question[] = [];
  assert.ok(draw({ sent, waits }).includes(receipt));
  actions['watch-receipt']();
  assert.deepEqual(draw({ sent, waits }), []);
});
test('the quiet row follows a correction back to the first choice while the board still says A', async () => {
  const board = question({ waits: false, answer: { choice: 'A', at: at(1), by: agent, words: null } });
  const draw = await onScreen({}, undefined, board);
  const from = { choice: 'A', at: at(1), said: 'Red', words: null };
  const waiting = (letter: string) => sayIn(true)('waitChange', { letter });
  for (const [index, choice] of ['B', 'C', 'B'].entries()) {
    const sent = { ...given, state: 'sent' as const, choice, from, at: at(index + 2) };
    const page = draw({ sent, waits: [] });
    assert.ok(page.includes(waiting(choice)));
    assert.ok(!page.includes(waiting(choice === 'B' ? 'C' : 'B')));
  }
});

test('the worker card shares the owner questions and excludes other teams', async () => {
  const draw = await onScreen({}, undefined, mine, false, 'helper');
  const page = draw({ waits: [child, mine, other] });
  assert.ok(page.includes(mine.title!));
  assert.ok(!page.includes(other.title!));
});
test('the chat receipt shows the board and copies a superseded change but distinguishes a late record', async () => {
  const first = { ...given, state: 'sent' as const, said: 'Dark red' };
  const gone = {
    ...given,
    state: 'gone' as const,
    choice: 'B',
    said: 'Light red',
    words: 'Try plum',
    from: answers.currentAnswer(mine, first),
  };
  const late = question({ waits: false, answer: { by: agent, at: at(4), choice: 'A', words: null } });
  const draw = await onScreen({}, undefined, late, true, agent, [first]);
  const waits: Question[] = [];
  assert.ok(!draw({ waits, sent: gone }).includes('copy'));
  const fresh = { ...late, answer: { by: agent, at: at(5), choice: null, words: 'Ochre' } };
  const page = draw({ waits, sent: gone, fresh });
  assert.ok(page.includes(sayIn(true)('boardStill', { answer: 'Ochre' })), page.join(' '));
  assert.ok(page.includes('copy') && page.includes('Light red\nTry plum'));
});

test('a reopened question shows its failed change only in the open row', async () => {
  const actions: Record<string, () => void> = {};
  const draw = await onScreen(actions, undefined, mine, false);
  const page = draw({
    waits: [mine],
    sent: { ...given, state: 'gone', choice: 'B', from: { choice: 'A', at: at(1), said: 'Red', words: null } },
  });
  assert.equal(actions['watch-receipt'], undefined);
  assert.ok(page.includes(sayIn(true)('youChose', { letter: 'B' })));
});

test('a countdown cannot hide behind more questions', async () => {
  const draw = await onScreen();
  const waits = [mine, child, ...['first', 'second', 'rest'].map(key => question({ key }))];
  assert.ok(draw({ waits }).includes('rest-count'));
});
test('a lost answer in chat leads to the question page for copy or hand-over', async () => {
  const actions: Record<string, () => void> = {};
  const draw = await onScreen(actions);
  draw({ sent: { ...given, state: 'gone' }, waits: [mine] });
  actions[`watch-row-${mine.id}`]();
  assert.equal(actions.opened(), 'question');
});

test('unreachable and uncertain answers have no send control in chat', async () => {
  for (const sent of [
    { ...given, state: 'gone' as const },
    { ...given, state: 'sent' as const, unsure: true as const },
  ]) {
    const draw = await onScreen();
    assert.ok(!draw({ sent, waits: [mine] }).includes('controls'));
  }
});
test('an ask counts down without taking the options away', async () => {
  const draw = await onScreen();
  const shown = draw({ sent: { ...given, kind: 'ask', choice: null } });
  assert.ok(shown.includes('counting') && shown.includes('input'));
});

test('the conversation is read only once per later timestamp with a visible receipt', async () => {
  let calls = 0;
  const draw = await onScreen({}, async () => {
    calls++;
    throw new Error('offline');
  });
  const sent = { ...given, state: 'sent' as const };
  draw({ message: at(3), waits: [] });
  assert.equal(calls, 0);
  draw({ sent, message: at(1) });
  draw({ message: at(2) });
  assert.equal(calls, 0);
  draw({ message: at(4) });
  draw();
  draw({ message: at(3) });
  assert.equal(calls, 1);
  assert.ok(draw().includes(sayIn(true)('youChose', { letter: 'A' })));
});

test('a folded card and its chip identify the piece containing the step', async () => {
  const q = { ...child, board: 'shed', ticket: 'T3' };
  const draw = await onScreen({}, undefined, mine, false);
  const page = draw({ waits: [mine, q] });
  assert.ok(page.includes('T8 Paint'), JSON.stringify(page));
  const work = workOf({
    purposes: [purposeOf('T8', [stepOf('working', { id: 'T3' })], { title: 'Paint', board: 'shed' })],
  });
  const { QuestionQuiet } = (await compiled('grounds.tsx', {
    'react/jsx-runtime': jsx,
    './whose.ts': whose,
    './model.ts': model,
    './parts.tsx': { useScreen: () => ({ work, say: sayIn(true) }) },
    './who.tsx': { Quiet: 'Quiet', Mild: 'Mild' },
  })) as typeof import('../client/work/grounds.tsx');
  const chip = textReader(['children', 'name', 'before'])(QuestionQuiet({ question: q, card: true }));
  assert.ok(chip.includes('T8 Paint') && chip.some(v => v.trim() === '屬於工作'));
});

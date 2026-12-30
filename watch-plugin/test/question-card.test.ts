import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as jsx from 'react/jsx-runtime';
import * as answers from '../shared/answer.ts';
import * as reach from '../client/work/reach.ts';
import * as whose from '../client/work/whose.ts';
import * as model from '../client/work/model.ts';
import { sayIn } from '../client/work/words.ts';
import { agent, at, question, workOf } from './work-harness.ts';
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

async function onScreen() {
  const hooks = paneHooks();
  const { begin, react } = hooks;
  let waits = [mine, child, other];
  let message = at(0);
  let permission = false;
  let sent: answers.Given | undefined;
  let draft = '';
  const work = workOf({
    questions: waits,
    agents: { helper: { parent: agent, name: 'Helper', task: null, ticket: null, created: null } },
  });
  const of = (q: Question) => (q.key === mine.key ? sent : undefined);
  const answering = {
    of,
    pressedOf: () => undefined,
    draftOf: () => draft,
    pickOf: () => '',
    leftOf: () => 3000,
    lostOf: () => false,
    historyOf: () => [],
  };
  const say = sayIn(true);
  const read = textReader(['children', 'line']);
  const { ForCard, Footer } = (await compiled('question-card.tsx', {
    'react/jsx-runtime': jsx,
    react: {
      ...react,
      useLayoutEffect: (effect: () => void) => effect(),
      useSyncExternalStore: (_: unknown, get: () => unknown) => get(),
    },
    'react-native': { View: 'View', useWindowDimensions: () => ({ height: 844 }) },
    '@getpaseo/plugin/client/ui': { ScrollView: 'Scroll' },
    '@getpaseo/plugin/client': { useAgent: () => permission },
    '../../shared/answer.ts': answers,
    './whose.ts': whose,
    './model.ts': model,
    './reach.ts': reach,
    './waiting-list.tsx': { useRound: () => ({ waits, others: [] }) },
    './answering.tsx': {
      useAnswering: () => answering,
      useReach: () => (q: Question) => ({ given: of(q), reach: reach.reachOf(q, of(q), true) }),
    },
    './parts.tsx': {
      useScreen: () => ({ work, say, phone: true, colors: {} }),
      his: {},
      Words: 'Words',
      Press: 'Press',
    },
    './waiting.tsx': { useSending: () => ({ buttons: 'controls' }), Ask: () => 'input' },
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
    }> = {},
  ) => {
    ({ waits = waits, message = message, sent = sent, permission = permission, draft = draft } = change);
    begin();
    const props = { agentId: agent };
    ForCard(props);
    return read(Footer(props));
  };
}

test('the footer stays in the family, keeps the open question, and folds for permission unless writing', async () => {
  const draw = await onScreen();
  const page = draw();
  assert.ok(page.includes('Child') && !page.includes('Outside') && page.includes('input'));
  const next = draw({ waits: [child, mine] });
  assert.ok(next.indexOf('Open') < next.indexOf('Child'));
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
  assert.ok(!draw({ message: at(5) }).includes(receipt));
  const reopen = await onScreen();
  assert.deepEqual(reopen({ sent, waits: [] }), []);
});

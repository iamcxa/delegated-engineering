import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findSvgIconProblem } from '@getpaseo/plugin';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { ICON } from '../client/icon.ts';
import { focusedAgent, matching, outline, pill, summary } from '../client/model.ts';
import type { CardRecord, Listed } from '../shared/card.ts';
import { agentTab, all, ids, mount, one, recordOf, said } from './mount.ts';

const fo = { title: 'First officer', parentAgentId: null };
const question = { id: 'Q7', title: 'Cover', question: 'Which cover?', recommend: 'A', ticket: 'T02', answer: null,
  options: [{ letter: 'A', label: 'frosted' }, { letter: 'B', label: 'clear' }] };

test('the side pane reads the agent whose tab is in view, and keeps it while another kind of tab is', () => {
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one'), agentTab('two'), { id: 'tab-file', panelId: 'paseo/file', params: { path: 'a.md' } }] },
    agents: { one: fo, two: fo },
    reads: { 'blueprint/record/one/': { data: recordOf('card-a') }, 'blueprint/record/two/': { data: recordOf('card-b') } },
  });
  assert.equal(all(pane.render(), 'card-card-a').length, 1);
  pane.screen.layout.focusedTabId = 'tab-two';
  pane.render();
  assert.equal(all(pane.render(), 'card-card-b').length, 1);
  pane.screen.layout.focusedTabId = 'tab-file';
  pane.render();
  assert.equal(all(pane.render(), 'card-card-b').length, 1);
  assert.equal(pane.seen.asked.at(-1), 'blueprint/record/two/');
});

test('with no agent tab seen yet the pane reads nothing', () => {
  const pane = mount('pane.tsx', 'BlueprintPanel', { layout: { focusedTabId: null, tabs: [] } });
  assert.equal(all(pane.render(), 'state-no-agent').length, 1);
  assert.deepEqual(pane.seen.asked, []);
});

test('an open question starts with no option picked and cannot be sent until one is; the recommendation stands apart', async () => {
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one')] }, agents: { one: fo },
    reads: { 'blueprint/record/one/': { data: recordOf('card-a', { questions: [question] }) } },
    replies: { 'question.answer': { state: 'answered' } },
  });
  let tree = pane.render();
  const checked = (drawn: unknown) => ['A', 'B'].map(letter => one(drawn, `question-Q7-option-${letter}`).props.accessibilityState.checked);
  assert.deepEqual(checked(tree), [false, false]);
  assert.equal(one(tree, 'question-Q7-send').props.disabled, true);
  assert.equal(all(tree, 'question-Q7-recommend').length, 1);
  assert.equal(typeof one(tree, 'question-Q7-recommend').props.onPress, 'undefined');
  assert.deepEqual(pane.seen.rpc, []);

  tree = await pane.press('question-Q7-option-B');
  assert.deepEqual(checked(tree), [false, true]);
  assert.equal(one(tree, 'question-Q7-send').props.disabled, false);
  await pane.press('question-Q7-words', 'onChangeText', ' clear is brighter ');
  await pane.press('question-Q7-send');
  assert.deepEqual(pane.seen.rpc, [{ name: 'question.answer', input: { agentId: 'one', questionId: 'Q7', choice: 'B', words: 'clear is brighter' } }]);
  assert.equal(pane.seen.reread, 1);
});

test('a refused answer stays on the question with the command\'s own words', async () => {
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one')] }, agents: { one: fo },
    reads: { 'blueprint/record/one/': { data: recordOf('card-a', { questions: [question] }) } },
    replies: { 'question.answer': { state: 'refused', error: 'No question Q7' } },
  });
  pane.render();
  await pane.press('question-Q7-option-A');
  const tree = await pane.press('question-Q7-send');
  assert.equal(said(one(tree, 'question-Q7-refused')).endsWith('No question Q7'), true);
  assert.equal(all(tree, 'question-Q7-open').length, 1);
});

test('an answered question shows as answered with nothing to press', () => {
  const answered = { ...question, answer: { choice: 'B', label: 'clear' } };
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one')] }, agents: { one: fo },
    reads: { 'blueprint/record/one/': { data: recordOf('card-a', { questions: [answered] }) } },
  });
  const tree = pane.render();
  assert.equal(all(tree, 'question-Q7-answered').length, 1);
  assert.deepEqual(ids(tree, 'question-Q7-option-'), []);
  assert.equal(all(tree, 'question-Q7-send').length, 0);
});

test('an agent with no card is offered the list; a worker whose maker had none is sent to its maker and offered no list', async () => {
  const none: CardRecord = { state: 'none', origin: 'none', error: 'No current card.', next: 'card use CARD_ID' };
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one'), agentTab('kid')] },
    agents: { one: fo, kid: { title: 'Worker', parentAgentId: 'one' } },
    reads: { 'blueprint/record/one/': { data: none }, 'blueprint/record/kid/': { data: none },
      'blueprint/list/one': { data: { state: 'listed', map: 'Map', cards: [] } } },
  });
  let tree = pane.render();
  assert.equal(all(tree, 'state-empty').length, 1);
  assert.equal(all(tree, 'unbind').length, 0);
  tree = await pane.press('pick-card');
  assert.equal(all(tree, 'card-list').length, 1);

  pane.screen.layout.focusedTabId = 'tab-kid';
  pane.render();
  tree = pane.render();
  assert.equal(all(tree, 'state-no-dispatch').length, 1);
  assert.equal(all(tree, 'pick-card').length, 0);
  await pane.press('go-parent');
  assert.deepEqual(pane.seen.opened.at(-1)!.target, { panelId: 'paseo/agent', params: { agentId: 'one' } });
});

test('a slow read says it is reading, and a refused one shows the command\'s error and next step with a retry', async () => {
  const pane = mount('pane.tsx', 'BlueprintPanel', { layout: { focusedTabId: 'tab-one', tabs: [agentTab('one')] }, agents: { one: fo } });
  let tree = pane.render();
  assert.equal(all(tree, 'state-loading').length, 1);
  assert.equal(all(tree, 'action-bar').length, 0);

  pane.screen.reads['blueprint/record/one/'] = { data: { state: 'unreadable', origin: 'binding', error: 'No card with id card-x.', next: 'blueprint find --text card-x' } };
  tree = pane.render();
  assert.equal(one(tree, 'state-unreadable').props.accessibilityRole, 'alert');
  assert.equal(said(one(tree, 'state-unreadable-error')), 'No card with id card-x.');
  assert.equal(said(one(tree, 'state-unreadable-next')), 'blueprint find --text card-x');
  await pane.press('state-unreadable-retry');
  assert.equal(pane.seen.refetched, 1);

  pane.screen.reads['blueprint/record/one/'] = { isError: true, error: new Error('denied') };
  assert.equal(said(one(pane.render(), 'state-unreadable-error')), 'denied');
});

const cards: Listed[] = [
  { id: 'card-a', text: 'Alpha', level: 'outcome', parents: ['star'] },
  { id: 'card-b', text: 'Beta', level: 'bet', parents: ['card-a'] },
  { id: 'card-c', text: 'Gamma', level: 'bet', parents: ['card-a'] },
];
const center = () => mount('pane.tsx', 'BlueprintPanel', {
  layout: { focusedTabId: 'tab-bp', tabs: [agentTab('one')] }, agents: { one: fo },
  params: { agentId: 'one', cardId: 'card-b' }, revision: 1,
  reads: {
    'blueprint/record/one/': { data: recordOf('card-a') },
    'blueprint/record/one/card-b': { data: recordOf('card-b', {}, false) },
    'blueprint/record/one/card-c': { data: recordOf('card-c', {}, false) },
    'blueprint/list/one': { data: { state: 'listed', map: 'Map', cards } },
  },
  replies: { 'card.use': { state: 'done', card: { id: 'card-b' } }, 'card.unbind': { state: 'done' } },
});

test('the center tab opens on the card it was sent, and closing a card returns the list with its search and selected row', async () => {
  const pane = center();
  let tree = pane.render();
  assert.equal(all(tree, 'card-card-b').length, 1);
  assert.equal(all(tree, 'detail-viewing').length, 1);
  tree = await pane.press('back-list');
  assert.deepEqual(ids(tree, 'list-row-'), ['list-row-card-a', 'list-row-card-b', 'list-row-card-c']);
  assert.equal(one(tree, 'list-row-card-b').props.accessibilityState.selected, true);
  assert.equal(all(tree, 'list-current-card-a').length, 1);

  tree = await pane.press('list-search', 'onChangeText', 'mm');
  assert.deepEqual(ids(tree, 'list-row-'), ['list-row-card-c']);
  tree = await pane.press('list-row-card-c');
  assert.equal(all(tree, 'card-card-c').length, 1);
  tree = await pane.press('back-list');
  assert.equal(one(tree, 'list-search').props.value, 'mm');
  assert.deepEqual(ids(tree, 'list-row-'), ['list-row-card-c']);
  assert.equal(one(tree, 'list-row-card-c').props.accessibilityState.selected, true);
});

test('a first officer takes a card it is looking at only after a confirm; a worker is given no such button', async () => {
  const pane = center();
  let tree = pane.render();
  assert.equal(all(tree, 'confirm-use-box').length, 0);
  tree = await pane.press('use-card');
  assert.equal(all(tree, 'confirm-use-box').length, 1);
  assert.deepEqual(pane.seen.rpc, []);
  tree = await pane.press('confirm-cancel');
  assert.equal(all(tree, 'confirm-use-box').length, 0);
  assert.deepEqual(pane.seen.rpc, []);
  await pane.press('use-card');
  await pane.press('confirm-use');
  assert.deepEqual(pane.seen.rpc, [{ name: 'card.use', input: { agentId: 'one', cardId: 'card-b' } }]);
  assert.equal(pane.seen.reread, 1);

  const worker = center();
  worker.screen.agents.one = { title: 'Worker', parentAgentId: 'boss' };
  worker.screen.reads['blueprint/record/one/'] = { data: recordOf('card-a', {}, true, 'dispatch') };
  assert.equal(all(worker.render(), 'use-card').length, 0);
});

test('unbind is offered to a first officer, asks first, and a refusal is shown with the command\'s next step', async () => {
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one'), agentTab('kid')] },
    agents: { one: fo, kid: { title: 'Worker', parentAgentId: 'one' } },
    reads: { 'blueprint/record/one/': { data: recordOf('card-a') }, 'blueprint/record/kid/': { data: recordOf('card-a', {}, true, 'dispatch') } },
    replies: { 'card.unbind': { state: 'refused', error: 'Not confirmed.', next: 'blueprint card unbind --yes' } },
  });
  let tree = pane.render();
  assert.equal(one(tree, 'unbind').props.disabled, false);
  tree = await pane.press('unbind');
  assert.equal(all(tree, 'confirm-unbind-box').length, 1);
  assert.deepEqual(pane.seen.rpc, []);
  tree = await pane.press('confirm-unbind');
  assert.deepEqual(pane.seen.rpc, [{ name: 'card.unbind', input: { agentId: 'one' } }]);
  assert.equal(said(one(tree, 'notice-next')), 'blueprint card unbind --yes');
  assert.equal(all(tree, 'card-card-a').length, 1);

  pane.screen.layout.focusedTabId = 'tab-kid';
  pane.render();
  tree = pane.render();
  assert.equal(all(tree, 'unbind').length, 0);
  assert.equal(all(tree, 'switch-card').length, 0);
  assert.equal(all(tree, 'go-parent').length, 1);
});

test('an agent made by another agent that bound a card of its own is a first officer of that card', () => {
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-made', tabs: [agentTab('made')] }, agents: { made: { title: 'Made', parentAgentId: 'maker' } },
    reads: { 'blueprint/record/made/': { data: recordOf('card-a') } },
  });
  const tree = pane.render();
  assert.equal(all(tree, 'unbind').length, 1);
  assert.equal(all(tree, 'switch-card').length, 1);
  assert.equal(all(tree, 'go-parent').length, 0);
});

test('the icon is one Paseo accepts', () => {
  assert.equal(findSvgIconProblem(ICON.svg), null);
});

test('the side pane opens its card in the center as a tab of that agent and card', async () => {
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one')] }, agents: { one: fo },
    reads: { 'blueprint/record/one/': { data: recordOf('card-a') } },
  });
  pane.render();
  await pane.press('open-center');
  assert.deepEqual(pane.seen.opened, [{ target: { panelId: 'blueprint', params: { agentId: 'one', cardId: 'card-a' } }, options: { placement: { type: 'focused' } } }]);
});

test('the record counts skipped tickets out, and a blocked ticket waiting on an open one as waiting', () => {
  const read = recordOf('card-a', {
    tickets: [
      { id: 'T01', status: 'done' }, { id: 'T02', status: 'working' }, { id: 'T03', status: 'skipped' },
      { id: 'T04', status: 'blocked', waitsFor: 'T02' }, { id: 'T05', status: 'blocked', waitsFor: 'T01' },
    ],
    questions: [question, { ...question, id: 'Q8', answer: { choice: 'A' } }],
    stuck: [{ kind: 'blocked', ticket: 'T05' }],
  });
  assert.equal(read.state, 'record');
  const counted = summary((read as Extract<CardRecord, { state: 'record' }>).record);
  assert.deepEqual([counted.done, counted.total, counted.skipped], [1, 4, 1]);
  assert.deepEqual(counted.open.map(item => item.id), ['Q7']);
  assert.deepEqual(counted.waiting.map(item => item.id), ['T04']);
  assert.equal(counted.stuck.length, 1);
});

test('the pill is absent with no card, not ready while reading or unreadable, and ready on a record', async () => {
  assert.equal(pill({ data: { state: 'none', origin: 'none', error: 'x' } }), null);
  assert.equal(pill({}), null);
  assert.equal(pill({ isPending: true })!.ready, false);
  assert.equal(pill({ isError: true })!.ready, false);
  assert.equal(pill({ data: { state: 'unreadable', origin: 'binding', error: 'x' } })!.ready, false);
  assert.notEqual(pill({ isPending: true })!.label, pill({ isError: true })!.label);
  assert.equal(pill({ data: recordOf('card-a') })!.ready, true);

  const drawn = mount('pill.tsx', 'CardPill', { params: { agentId: 'one' }, reads: { 'blueprint/record/one/': { data: recordOf('card-a') } } });
  const element = drawn.render() as { props: { onPress(): void } };
  element.props.onPress();
  assert.equal(drawn.seen.popovers.length, 1);
  assert.deepEqual(drawn.seen.opened, []);

  const unreadable = mount('pill.tsx', 'CardPill', { params: { agentId: 'one' }, reads: { 'blueprint/record/one/': { isError: true } } });
  (unreadable.render() as { props: { onPress(): void } }).props.onPress();
  assert.equal(unreadable.seen.popovers.length, 0);
  assert.deepEqual(unreadable.seen.opened, [{ target: { panelId: 'blueprint' }, options: { placement: { type: 'explorer' } } }]);

  const absent = mount('pill.tsx', 'CardPill', { params: { agentId: 'one' }, reads: { 'blueprint/record/one/': { data: { state: 'none', origin: 'none', error: 'x' } } } });
  assert.equal(absent.render(), null);
});

test('the map view nests each card under the board that holds it, and a search matches name or id', () => {
  assert.deepEqual(outline(cards).map(({ card, depth }) => [card.id, depth]), [['card-a', 0], ['card-b', 1], ['card-c', 1]]);
  assert.deepEqual(matching(cards, ' gam ').map(card => card.id), ['card-c']);
  assert.deepEqual(matching(cards, 'CARD-B').map(card => card.id), ['card-b']);
  assert.equal(matching(cards, '').length, 3);
  assert.equal(focusedAgent({ focusedTabId: 'x', tabs: [{ id: 'x', panelId: 'other/panel', params: { agentId: 'one' } }] }), null);
});

const twoAgents = (replies: Record<string, unknown> = {}) => mount('pane.tsx', 'BlueprintPanel', {
  layout: { focusedTabId: 'tab-one', tabs: [agentTab('one'), agentTab('two')] }, agents: { one: fo, two: fo },
  // The same card id and question id on both, as two worktrees with their own runs give.
  reads: { 'blueprint/record/one/': { data: recordOf('card-a', { questions: [question] }) }, 'blueprint/record/two/': { data: recordOf('card-a', { questions: [question] }) } },
  replies,
});
const focus = (pane: ReturnType<typeof twoAgents>, agent: string) => {
  pane.screen.layout.focusedTabId = `tab-${agent}`;
  pane.render();
  return pane.render();
};

test('a confirm opened for one agent is gone once another is in view, and does not come back', async () => {
  const pane = twoAgents();
  pane.render();
  assert.equal(all(await pane.press('unbind'), 'confirm-unbind-box').length, 1);
  assert.equal(all(focus(pane, 'two'), 'confirm-unbind-box').length, 0);
  assert.equal(all(focus(pane, 'one'), 'confirm-unbind-box').length, 0);
  assert.deepEqual(pane.seen.rpc, []);

  const other = center();
  other.render();
  await other.press('use-card');
  other.screen.params = { agentId: 'two', cardId: 'card-b' };
  other.screen.revision += 1;
  other.screen.reads['blueprint/record/two/card-b'] = { data: recordOf('card-b', {}, false) };
  other.render();
  assert.equal(all(other.render(), 'confirm-use-box').length, 0);
});

test('a pick, typed words and a refusal stay with the agent they were made on', async () => {
  const pane = twoAgents({ 'question.answer': { state: 'refused', error: 'No question Q7' } });
  pane.render();
  await pane.press('question-Q7-option-B');
  await pane.press('question-Q7-words', 'onChangeText', 'clear is brighter');
  await pane.press('question-Q7-send');

  const tree = focus(pane, 'two');
  assert.equal(one(tree, 'question-Q7-option-B').props.accessibilityState.checked, false);
  assert.equal(one(tree, 'question-Q7-words').props.value, '');
  assert.equal(one(tree, 'question-Q7-send').props.disabled, true);
  assert.equal(all(tree, 'question-Q7-refused').length, 0);

  const back = focus(pane, 'one');
  assert.equal(one(back, 'question-Q7-option-B').props.accessibilityState.checked, true);
  assert.equal(all(back, 'question-Q7-refused').length, 1);
});

test('an unbound agent whose map cannot be read is shown the failure with a retry, not the picker', async () => {
  const failed: CardRecord = { state: 'unreadable', origin: 'none', error: 'x', next: 'y' };
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one')] }, agents: { one: fo },
    reads: { 'blueprint/record/one/': { data: failed } },
  });
  const tree = pane.render();
  assert.equal(all(tree, 'state-empty').length, 0);
  assert.equal(said(one(tree, 'state-unreadable-error')), failed.error);
  assert.equal(said(one(tree, 'state-unreadable-next')), failed.next);
  await pane.press('state-unreadable-retry');
  assert.equal(pane.seen.refetched, 1);
  assert.equal(pill({ data: failed })!.ready, false);
});

test('a repo with no map is a plain statement in the pane, with no warning and no pill', () => {
  const absent: CardRecord = { state: 'absent', looked: ['/repo/map.json'] };
  const reads = { 'blueprint/record/one/': { data: absent } };
  const pane = mount('pane.tsx', 'BlueprintPanel', { layout: { focusedTabId: 'tab-one', tabs: [agentTab('one')] }, agents: { one: fo }, reads });
  const tree = pane.render();
  assert.equal(one(tree, 'state-no-map').props.accessibilityRole, undefined);
  assert.equal(said(one(tree, 'no-map-looked')).includes('/repo/map.json'), true);
  for (const id of ['state-unreadable', 'state-empty', 'action-bar']) assert.equal(all(tree, id).length, 0);
  assert.equal(mount('pill.tsx', 'CardPill', { params: { agentId: 'one' }, reads }).render(), null);
});

test('a card confirm is dismissed on leaving its detail, and does not come back on another card', async () => {
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one')] }, agents: { one: fo },
    reads: {
      'blueprint/record/one/': { data: recordOf('card-a') },
      'blueprint/record/one/card-b': { data: recordOf('card-b', {}, false) },
      'blueprint/record/one/card-c': { data: recordOf('card-c', {}, false) },
      'blueprint/list/one': { data: { state: 'listed', map: 'Map', cards } },
    },
    replies: { 'card.use': { state: 'done' } },
  });
  pane.render();
  await pane.press('switch-card');
  await pane.press('list-row-card-b');
  assert.equal(all(await pane.press('use-card'), 'confirm-use-box').length, 1);
  await pane.press('back-list');
  const tree = await pane.press('list-row-card-c');
  assert.equal(all(tree, 'card-card-c').length, 1);
  assert.equal(all(tree, 'confirm-use-box').length, 0);
  assert.equal(all(tree, 'confirm-use').length, 0);
  assert.deepEqual(pane.seen.rpc, []);
});

test('a failed refresh shows its error and a retry while the cached record stays, in the own and the detail branch', async () => {
  const client = new QueryClient();
  const key = ['blueprint', 'record', 'one', ''];
  client.setQueryData(key, recordOf('card-a'));
  const observer = new QueryObserver(client, { queryKey: key, retry: false, queryFn: async () => { throw new Error('daemon disconnected'); } });
  const next = await observer.refetch();
  assert.equal(next.isError, true);
  assert.notEqual(next.data, undefined, 'the cached record is still there');
  const failed = { data: next.data, isError: true, error: next.error ?? undefined };
  const own = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one')] }, agents: { one: fo },
    reads: { 'blueprint/record/one/': failed },
  });
  const tree = own.render();
  assert.equal(said(one(tree, 'state-unreadable-error')), 'daemon disconnected');
  assert.equal(all(tree, 'card-card-a').length, 1);
  await own.press('state-unreadable-retry');
  assert.equal(own.seen.refetched, 1);

  const detail = center();
  detail.screen.reads['blueprint/record/one/card-b'] = { data: recordOf('card-b', {}, false), isError: true, error: new Error('daemon disconnected') };
  const shown = detail.render();
  assert.equal(said(one(shown, 'detail-unreadable-error')), 'daemon disconnected');
  assert.equal(all(shown, 'card-card-b').length, 1);
});

test('a binding RPC that settles after focus moved leaves another agent’s open card detail in place', async () => {
  let finish!: (value: unknown) => void;
  const reply = new Promise(resolve => { finish = resolve; });
  const pane = mount('pane.tsx', 'BlueprintPanel', {
    layout: { focusedTabId: 'tab-one', tabs: [agentTab('one'), agentTab('two')] }, agents: { one: fo, two: fo },
    reads: {
      'blueprint/record/one/': { data: recordOf('card-a') },
      'blueprint/record/two/': { data: { state: 'none', origin: 'none', error: 'No binding' } },
      'blueprint/list/two': { data: { state: 'listed', map: 'Map', cards } },
      'blueprint/record/two/card-c': { data: recordOf('card-c', {}, false) },
    },
    replies: { 'card.unbind': reply },
  });
  pane.render();
  await pane.press('unbind');
  const pending = pane.press('confirm-unbind');
  focus(pane, 'two');
  await pane.press('pick-card');
  assert.equal(all(await pane.press('list-row-card-c'), 'card-card-c').length, 1);
  finish({ state: 'done' });
  const final = await pending;
  assert.equal(pane.seen.rpc[0].input.agentId, 'one');
  assert.equal(all(final, 'card-card-c').length, 1, 'a late success closed agent two’s open card detail');
});

test('a binding result shows only for the agent it was made for, even when it arrives after focus moved', async () => {
  const pane = twoAgents({ 'card.unbind': { state: 'refused', error: 'one-only-refusal', next: 'one-only-next' } });
  pane.render();
  await pane.press('unbind');
  const pending = pane.press('confirm-unbind');
  pane.screen.layout.focusedTabId = 'tab-two';
  const second = await pending;
  assert.equal(all(second, 'notice-bad').length, 0);
  assert.equal(said(second).includes('one-only-next'), false, 'second agent displays the first agent’s recovery command');
  assert.equal(all(focus(pane, 'one'), 'notice-bad').length, 1);
  assert.equal(said(one(focus(pane, 'one'), 'notice-next')), 'one-only-next');
});

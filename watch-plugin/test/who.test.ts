import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import { compiled } from './compiled.ts';
import { agent, workOf } from './work-harness.ts';

type Node = { props: { name?: string; after?: string; go?: { press: () => void } } };
const away = '3'.repeat(8);
const helper = '5'.repeat(8);

test('the name of an agent goes to its conversation, and one that is gone cannot be pressed', async () => {
  const opened: string[] = [];
  const work = { ...workOf({ people: { [agent]: { name: 'painter', seat: null } } }), names: { [away]: 'joiner' } };
  const { Who } = (await compiled('who.tsx', {
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View' },
    '@getpaseo/plugin/client/ui': { Icon: 'Icon' },
    './model.ts': model,
    './acts.tsx': { icons: {} },
    './answering.tsx': { useAnswering: () => ({ openAgent: (id: string) => opened.push(id) }) },
    './parts.tsx': {
      Words: 'Words',
      Press: 'Press',
      useScreen: () => ({ colors: {}, say: (word: string) => word, work }),
    },
  })) as { Who: (props: { by: string | null; gone: string }) => Node };
  Who({ by: agent, gone: 'nobody' }).props.go?.press();
  assert.deepEqual(opened, [agent]);
  Object.assign(work.boards.agents, workOf({ people: { [helper]: { name: null, seat: null } } }).boards.agents);
  const unnamed = Who({ by: helper, gone: 'nobody' }).props;
  unnamed.go?.press();
  assert.deepEqual([unnamed.name, opened.at(-1)], ['unnamed', helper], 'there, though no row names it');
  const told = (by: string | null) => {
    const absent = Who({ by, gone: 'nobody' }) as unknown as { type: (props: object) => Node; props: object };
    const { props } = absent.type(absent.props);
    assert.equal(props.go, undefined);
    return `${props.name}${props.after ?? ''}`;
  };
  assert.deepEqual([told(away), told('4'.repeat(8)), told(null)], ['joiner\u00a0· agentAway', 'nobody', 'nobody']);
  work.boards.agents_read = false;
  assert.deepEqual([told(away), told('4'.repeat(8)), told(null)], ['joiner', 'agentsUnread', 'nobody']);
});

test('who holds a step is told as gone only when no open agent is that one', async () => {
  const people = { [agent]: { name: null, seat: 'painter' } };
  const called = async (by: string | null, agents_read = true) => {
    const { useCalled } = (await compiled('stands.tsx', {
      ...{ 'react/jsx-runtime': jsx, './model.ts': model },
      './parts.tsx': {
        useScreen: () => ({ say: (word: string) => word, work: workOf({ people, agents_read }) }),
      },
    })) as { useCalled: () => (by: string | null) => string | undefined };
    return useCalled()(by);
  };
  assert.deepEqual(
    [await called(agent), await called(away), await called(away, false), await called(null)],
    ['unnamed', 'moverGone', 'agentsUnread', undefined],
  );
});

test('an output and an activity link to their own signers, but a question attachment has none', async () => {
  const opened: string[] = [];
  const work = workOf({
    people: {
      [agent]: { name: null, seat: 'painter' },
      [helper]: { name: null, seat: 'joiner' },
    },
  });
  const shared = {
    react: { createContext: () => ({}) },
    'react/jsx-runtime': jsx,
    './model.ts': model,
    './acts.tsx': { icons: {} },
    './answering.tsx': { useAnswering: () => ({ openAgent: (id: string) => opened.push(id) }) },
    './parts.tsx': { useScreen: () => ({ work, say: (key: string) => key }) },
    './frame.tsx': { besideOf: () => undefined },
  };
  const who = await compiled('who.tsx', shared);
  const grounds = await compiled('grounds.tsx', { ...shared, './who.tsx': who });
  const modules = { ...shared, './grounds.tsx': grounds };
  const row = { id: 'paint', by: agent, at: '2026-01-01T10:00:00Z', ticket: null };
  const activity = { board: 'shed', row: { ...row, by: helper } };
  const lists = await compiled('lists.tsx', {
    ...modules,
    './stands.tsx': { useCalled: () => () => '' },
    './view.ts': { madeIn: () => ({ activity: [activity] }) },
  });
  type Signer = { type: (props: object) => Node; props: { as: string } };
  type Page = (props: object) => {
    props: { quiet: { type: (props: object) => { props: { children: Signer[] } }; props: object } };
  };
  const signer = (page: ReturnType<Page>) => {
    const { quiet } = page.props;
    return quiet.type(quiet.props).props.children[0];
  };
  const { OutputRow, ActivityView } = lists as {
    OutputRow: (props: object) => { props: { about: object } };
    ActivityView: Page;
  };
  const { FileView } = (await compiled('files.tsx', modules)) as { FileView: Page };
  const { about } = OutputRow({ board: 'shed', row }).props;
  const output = signer(FileView({ about, place: { gone: true } }));
  const noted = signer(ActivityView({ id: 'shed#paint' }));
  assert.deepEqual([output.props.as, noted.props.as], ['handedInBy', 'notedBy']);
  for (const { type, props } of [output, noted]) type(props).props.go?.press();
  assert.deepEqual(opened, [agent, helper]);
  assert.ok(!signer(FileView({ about: { at: row.at }, place: { gone: true } })));
});

async function conversationPanel(chinese: boolean) {
  const tabs = [
    { id: 'chat', panelId: 'paseo/agent', paneId: 'main', params: { agentId: agent } },
    { id: 'draft', panelId: 'paseo/agent', paneId: 'main', params: {} },
    { id: 'file', panelId: 'paseo/file', paneId: 'main', params: {} },
    { id: 'child', panelId: 'paseo/subagent', paneId: 'main', params: { parentAgentId: agent } },
    { id: 'over', panelId: 'paseo/agent', paneId: null, params: { agentId: agent } },
  ];
  const state = { tabs, focusedTabId: 'chat' };
  const last = { current: undefined };
  const actions: string[] = [];
  const layout = { get: () => state, explorer: { hide: () => actions.push('hide') } };
  const open = await compiled('open-agent.ts', {
    react: { useRef: () => last },
    './open-agent-tab.ts': await import('../client/work/open-agent-tab.ts'),
    '@getpaseo/plugin/client': {
      useWorkspaceLayout: (_: string, select?: (state: object) => unknown) => (select ? select(state) : layout),
      useAgent: () => undefined,
    },
  });
  const work = workOf({
    people: { [agent]: { name: 'painter', seat: null }, [helper]: { name: 'joiner', seat: null } },
  });
  const words = await import('../client/work/words.ts');
  const shared = {
    'react/jsx-runtime': jsx,
    './model.ts': model,
    './acts.tsx': { icons: {} },
  };
  type Held = { screen: object; openAgent: (id: string) => void };
  const { WorkPanel } = (await compiled('panel.tsx', {
    './parts.tsx': { isDark: () => false },
    './piece-controls.tsx': { usePieceChanges: () => undefined },
    ...shared,
    react: { useRef: (current: unknown) => ({ current }), useState: (x: unknown) => [x, () => {}] },
    'react-native': { View: 'View' },
    '@getpaseo/plugin/client': { useTranslation: () => ({ locale: chinese ? 'zh-TW' : 'en' }) },
    './words.ts': words,
    './open-agent.ts': open,
    './reading.ts': {
      useWork: () => ({ work, query: {}, ask: () => {} }),
      useFilterOff: () => [false],
      useSharePiece: () => {},
    },
    './practice-book.ts': { usePracticeBook: () => undefined },
    './held.tsx': { Held: 'Held' },
    './stopped.ts': { useStopped: () => [] },
    './stack.tsx': { useStack: () => ({ stack: [], stepAside: () => actions.push('aside') }) },
    './view.ts': { placeOf: () => ({ kind: 'all', missing: false }) },
    './whose.ts': { whoseOf: () => undefined, lineOf: () => [] },
  })) as { WorkPanel: (props: object) => { props: { children: { props: Held } } } };
  let held: Held;
  const modules = {
    ...shared,
    './answering.tsx': { useAnswering: () => held },
    './parts.tsx': { useScreen: () => held.screen },
  };
  const who = await compiled('who.tsx', modules);
  const { Who, ChatButton } = who as {
    Who: (props: object) => Node;
    ChatButton: (props: object) => { props: { children?: string; onPress?: () => void } };
  };
  const { StoppedRow } = (await compiled('stuck.tsx', {
    ...modules,
    './who.tsx': who,
    react: { useState: () => [] },
    './reveal.ts': await import('../client/work/reveal.ts'),
    './halts.ts': await import('../client/work/halts.ts'),
  })) as {
    StoppedRow: (props: object) => {
      props: { onPress?: () => void; act?: unknown; under?: string[]; bits: unknown[] };
    };
  };
  const show = (focusedTabId: string, compact = false, popped = false, inline = true) => {
    state.focusedTabId = focusedTabId;
    held = WorkPanel({
      layout: { compact },
      host: { id: 'here' },
      theme: { colors: {} },
      workspaceId: 'w',
      navigation: { openAgent: ({ agentId }: { agentId: string }) => actions.push(agentId) },
    }).props.children.props;
    held = { ...held, screen: { ...held.screen, popped, width: inline ? 580 : undefined } };
    const stopped = StoppedRow({ row: { id: agent, why: 'error', since: work.at } }).props;
    const button = ChatButton({ by: agent, word: 'Open', testID: 'chat' }).props;
    return {
      conversation: (held.screen as { conversation?: string }).conversation,
      asker: Who({ by: agent, as: 'askedByName' }).props,
      who: Who({ by: agent }).props,
      other: Who({ by: helper }).props,
      stopped,
      button,
    };
  };
  return { show, actions };
}

test('a new draft keeps the filter but cannot reveal a permission in the previous chat', async () => {
  const { show } = await conversationPanel(true);
  assert.equal(show('chat').conversation, agent);
  assert.equal(show('draft').conversation, undefined);
});

test('the visible conversation alone is plain text on both the signer and stopped row', async () => {
  for (const chinese of [true, false]) {
    const { show, actions } = await conversationPanel(chinese);
    const { who, other, stopped, button } = show('chat');
    const here = chinese ? '就是這個對話' : 'This conversation';
    assert.equal(who.go, undefined);
    assert.ok(who.name?.startsWith('painter'));
    assert.equal(other.name, 'joiner');
    assert.deepEqual([button.children, button.onPress], [here, undefined]);
    assert.ok(who.after?.includes(here));
    assert.ok(!stopped.onPress && !stopped.act);
    assert.ok([...(stopped.under ?? []), ...stopped.bits].includes(here));
    other.go?.press();
    assert.deepEqual(actions, ['aside', helper]);
    for (const tab of ['file', 'child'])
      assert.ok(show(tab).who.go, 'a remembered filter is not the visible conversation');
  }
});

test('a phone or covered conversation keeps the action and hides the Explorer', async () => {
  const { show, actions } = await conversationPanel(false);
  const phone = show('chat', true);
  assert.ok(phone.button.onPress);
  phone.who.go?.press();
  show('over').stopped.onPress?.();
  assert.deepEqual(actions, ['aside', agent, 'hide', 'aside', agent, 'hide']);
});

test('a sheet leaves the conversation visible and a window covering it can step aside', async () => {
  const { show, actions } = await conversationPanel(false);
  const sheet = show('chat', false, true);
  assert.equal(sheet.who.go, undefined);
  assert.equal(sheet.stopped.onPress, undefined);
  assert.equal(sheet.button.children, 'This conversation');
  const { who, stopped, button } = show('chat', false, true, false);
  assert.ok(who.go && stopped.onPress && button.onPress);
  who.go.press();
  assert.deepEqual(actions, ['aside', agent]);
  assert.equal(show('chat').who.go, undefined);
});

test('the asker is beside the pane only with a visible chat, never under a pill, phone or file', async () => {
  const { show } = await conversationPanel(false);
  assert.equal(show('chat', false, true).asker.after, '\u00a0· This conversation');
  for (const { asker } of [show('chat', false, true, false), show('chat', true, true), show('file', false, true)]) {
    assert.equal(asker.after, '\u00a0· This chat');
    assert.equal(asker.go, undefined);
  }
});

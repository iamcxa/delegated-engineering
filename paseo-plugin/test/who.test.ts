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
    ['painter', 'moverGone', 'agentsUnread', undefined],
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

import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import { compiled } from './compiled.ts';
import { agent, workOf } from './work-harness.ts';

type Node = { props: { name?: string; after?: string; go?: { press: () => void } } };
const away = '3'.repeat(8);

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

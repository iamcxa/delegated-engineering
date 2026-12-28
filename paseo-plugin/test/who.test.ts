import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as model from '../client/work/model.ts';
import { compiled } from './compiled.ts';
import { agent, workOf } from './work-harness.ts';

type Node = { type: unknown; props: { by: string | null; children?: unknown; onPress?: () => void } };
const away = '3'.repeat(8);

test('the name of an agent goes to its conversation, and one that is gone cannot be pressed', async () => {
  const opened: string[] = [];
  const work = { ...workOf({ people: { [agent]: { name: 'painter', seat: null } } }), names: { [away]: 'joiner' } };
  const { Who } = (await compiled('who.tsx', {
    'react/jsx-runtime': jsx,
    'react-native': { View: 'View' },
    '@getpaseo/plugin/client/ui': { Icon: 'Icon' },
    './model.ts': model,
    './answering.tsx': { useAnswering: () => ({ openAgent: (id: string) => opened.push(id) }) },
    './parts.tsx': {
      Words: 'Words',
      Press: 'Press',
      useScreen: () => ({ colors: {}, say: (word: string) => word, work }),
    },
  })) as { Who: (props: { by: string | null; gone: string }) => Node };
  Who({ by: agent, gone: 'nobody' }).props.onPress?.();
  assert.deepEqual(opened, [agent]);
  const told = (by: string | null) => {
    const { props } = Who({ by, gone: 'nobody' });
    assert.equal(props.onPress, undefined);
    return props.children;
  };
  assert.deepEqual([told(away), told('4'.repeat(8)), told(null)], ['joiner · agentAway', 'nobody', 'nobody']);
});

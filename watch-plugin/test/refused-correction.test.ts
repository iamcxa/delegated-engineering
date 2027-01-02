import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as jsx from 'react/jsx-runtime';
import * as answers from '../shared/answer.ts';
import * as reach from '../client/work/reach.ts';
import * as model from '../client/work/model.ts';
import * as whose from '../client/work/whose.ts';
import { sayIn } from '../client/work/words.ts';
import { agent, at, question, workOf } from './work-harness.ts';
import { compiled, paneHooks, textReader } from './compiled.ts';

test('the question page advances a refused correction only, keeping the pick and words for the next press', async () => {
  const row = question({ waits: false, answer: { choice: 'A', at: at(1), by: agent, words: null } });
  const work = workOf({ questions: [row] });
  const hooks = paneHooks();
  const sent: { choice: string; words: string; change: string }[] = [];
  let refused: string | undefined;
  const nothing = () => {};
  const actions: Record<string, () => void> = {};
  const shared = {
    'react/jsx-runtime': jsx,
    react: { ...hooks.react, useLayoutEffect: (effect: () => void) => effect() },
    '@getpaseo/plugin/client/ui': { Modal: { Content: 'content' } },
    '../../shared/answer.ts': answers,
    './model.ts': model,
    './reach.ts': reach,
    './whose.ts': whose,
    './parts.tsx': { keyOf: () => row.key, useScreen: () => ({ work, say: sayIn(true) }) },
    './acts.tsx': {
      IconButton: ({ testID, onPress, off }: { testID: string; onPress: () => void; off?: boolean }) => {
        if (!off) actions[testID] = onPress;
        return testID;
      },
    },
    './answering.tsx': {
      useReach: () => () => ({ reach: 'received' }),
      useAnswering: () => ({
        of: nothing,
        pressedOf: nothing,
        see: nothing,
        lostOf: () => !!refused,
        changedOf: () => refused,
        draftOf: () => 'Try plum',
        boxOf: () => ({ value: 'Try plum' }),
        pickOf: () => 'B',
        give: (_q: unknown, press: (typeof sent)[number]) => {
          sent.push(press);
          if (press.change !== work.boards.questions[0].answer?.at) refused = press.change;
        },
      }),
    },
    './frame.tsx': { PopView: ({ foot }: { foot: { act: unknown } }) => foot.act },
    './following.tsx': { useFollowing: nothing },
    './needing.tsx': { useNeeding: nothing },
    './taking.tsx': { useTaking: nothing, useIsTaken: () => nothing },
    './files.tsx': { useFiles: nothing },
    './waiting-list.tsx': { useRound: () => ({ waits: [], others: [], sent: [] }) },
  };
  const waiting = (await compiled('waiting.tsx', shared)) as typeof import('../client/work/waiting.tsx');
  const { ChangeButton } = (await compiled(
    'question-talk.tsx',
    shared,
  )) as typeof import('../client/work/question-talk.tsx');
  const { PopUp } = (await compiled('popups.tsx', {
    ...shared,
    './question.tsx': { AskedView: ChangeButton },
    './waiting.tsx': waiting,
  })) as { PopUp: (props: object) => unknown };
  const draw = () => {
    for (const key of Object.keys(actions)) delete actions[key];
    hooks.begin();
    return textReader()(PopUp({ stack: [{ id: 1, kept: {}, pop: { kind: 'question', question: row } }] }));
  };
  draw();
  actions['watch-change']();
  draw();
  work.boards.questions[0] = { ...row, answer: { at: at(3), choice: null, by: agent, words: 'Darker' } };
  draw();
  draw();
  actions['work-send']();
  assert.equal(refused, at(1));
  draw();
  draw();
  assert.equal(sent.length, 1);
  actions['work-send']();
  assert.deepEqual(sent[1], { choice: 'B', words: 'Try plum', change: at(3) });
});

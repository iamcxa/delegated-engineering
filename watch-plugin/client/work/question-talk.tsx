import { useState } from 'react';
import { View } from 'react-native';
import { type Given, type Prior, currentAnswer } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { clock, stepAt } from './model.ts';
import { Words, softGround, useScreen } from './parts.tsx';
import { awaitingReply } from './reach.ts';
import { watch } from './stopped.ts';
import { ChatButton } from './who.tsx';

export function ChangeNote({ question, prior }: { question: Question; prior: Prior }) {
  const { say, work } = useScreen();
  const found = stepAt(work, question.board, question.ticket);
  if (!found) return null;
  const began = Date.parse(found.step.updated) > Date.parse(prior.at);
  return (
    <Words as="note" tone="soft" style={{ marginVertical: 8 }}>
      {began
        ? say('workSince', { ticket: question.ticket ?? '', letter: prior.choice ?? say('wordsAnswer') })
        : say('noWorkSince')}
    </Words>
  );
}

export function ChangeButton({ question, change }: { question: Question; change?: (prior: Prior) => void }) {
  const { say } = useScreen();
  const { of, pressedOf } = useAnswering();
  const given = of(question);
  const prior = currentAnswer(question, given);
  if (!change || !prior || !question.by || pressedOf(question) || given?.state === 'held' || given?.state === 'sending')
    return null;
  return (
    <IconButton
      act="rewrite"
      testID="watch-change"
      word={say('correctAnswer')}
      short={say('correctAnswer')}
      onPress={() => change(prior)}
    />
  );
}

type Round = { question: Question; row: Given; compact?: boolean };
function Explanation({ question: { by }, row: { linked, from, choice, due }, compact }: Round) {
  const { leftOf } = useAnswering();
  const { say, conversation } = useScreen();
  if (linked)
    return (
      <>
        <Words as="small" tone="muted">
          {say('agentReplied')} · {clock(linked.at)}
        </Words>
        <Words lines={compact ? 3 : undefined}>{linked.answer}</Words>
      </>
    );
  const stopped = by && !awaitingReply(watch.isRunning(by), leftOf(due));
  if (!stopped)
    return (
      <Words tone="muted" as="note">
        {from ? say('waitChange', { letter: choice ?? say('wordsAnswer') }) : say('waitingReply')}
      </Words>
    );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
      <Words as="note" tone="muted">
        {say('noLinkedReply')}
      </Words>
      {by === conversation ? (
        !compact && (
          <Words as="note" tone="soft">
            {say('thisChat')}
          </Words>
        )
      ) : (
        <ChatButton testID="watch-open-chat" by={by} word={say('goToShort')} />
      )}
    </View>
  );
}

function Exchange(props: Round) {
  const { row, compact } = props;
  const { say, colors } = useScreen();
  const { from, choice, said, words, at, kind } = row;
  const letter = choice ?? say('wordsAnswer');
  const name = from
    ? say('askedChange', { letter })
    : kind === 'ask'
      ? say('yourAsk')
      : choice
        ? say('youChose', { letter })
        : say('youWrote');
  return (
    <View style={{ gap: 4 }}>
      {from && (
        <>
          <Words tone="muted" as="small">
            {from.choice ? say('originally', { letter: from.choice }) : say('originalWords')} · {clock(from.at)}
          </Words>
          <Words lines={compact ? 1 : undefined}>{[from.said, from.words].filter(Boolean).join('\n')}</Words>
        </>
      )}
      <Words as="small" tone="muted" style={{ alignSelf: 'flex-end' }}>
        {name} · {clock(at)}
      </Words>
      <View
        style={{
          alignSelf: 'flex-end',
          maxWidth: '94%',
          paddingHorizontal: 12,
          paddingVertical: 7,
          borderRadius: 12,
          backgroundColor: colors.surface2,
        }}
      >
        <Words lines={compact ? 3 : undefined}>{[said, words].filter(Boolean).join('\n')}</Words>
      </View>
      {(from || kind === 'ask') && <Explanation {...props} />}
    </View>
  );
}

export function QuestionTalk({ question, compact }: { question: Question; compact?: boolean }) {
  const { colors, say } = useScreen();
  const { historyOf } = useAnswering();
  const [open, setOpen] = useState(false);
  const history = historyOf(question);
  const latest = history.at(-1);
  const prior = latest?.kind === 'answer' && !latest.from ? history.slice(0, -1) : history;
  // A change already carries the original answer beside it.
  const rows = prior.filter((row, i) => row.kind !== 'answer' || !!row.from || !prior[i + 1]?.from);
  const last = rows.at(-1);
  if (!last || (!last.from && last.kind !== 'ask' && rows.length === 1)) return null;
  const fold = say(open ? 'foldQuestion' : 'earlierExchanges', { count: rows.length - 1 });
  return (
    <View
      testID="watch-exchanges"
      style={{
        gap: 8,
        marginVertical: 6,
        padding: compact ? 0 : 10,
        borderRadius: 9,
        backgroundColor: compact ? undefined : softGround(colors),
      }}
    >
      {!compact && (
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <Words bold as="note">
            {say('askExchange')}
          </Words>
          {rows.length > 1 && (
            <IconButton
              act={open ? 'fold' : 'unfold'}
              testID="watch-earlier"
              look="small"
              word={fold}
              short={fold}
              onPress={() => setOpen(!open)}
            />
          )}
        </View>
      )}
      {(open && !compact ? rows : [last]).map(row => (
        <Exchange key={row.press ?? row.at} question={question} row={row} compact={compact} />
      ))}
    </View>
  );
}

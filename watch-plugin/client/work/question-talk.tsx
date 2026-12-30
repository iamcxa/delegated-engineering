import { type ReactNode, useState } from 'react';
import { View } from 'react-native';
import { type Given, type Prior, currentAnswer } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { calledOf, dayTime, stepAt } from './model.ts';
import { Section } from './section.tsx';
import { Words, useScreen } from './parts.tsx';
import { awaitingReply } from './reach.ts';
import { watch } from './stopped.ts';
import { ChatButton } from './who.tsx';

export function ChangeNote({ question, prior }: { question: Question; prior: Prior }) {
  const { say, work } = useScreen();
  const found = stepAt(work, question.board, question.ticket);
  if (!found) return null;
  const began = Date.parse(found.step.updated) > Date.parse(prior.at);
  return (
    <Words as="note" tone="soft" style={{ marginBottom: 8 }}>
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
      look="end"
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
  const { leftOf, readAt } = useAnswering();
  const { say, conversation, work } = useScreen();
  const name = calledOf(work, by, say) ?? say('anAgent');
  if (linked)
    return (
      <>
        <Words as="small" tone="muted">
          {say('replyBy', { name })} · {dayTime(linked.at, work.at, say)}
        </Words>
        <Words lines={compact ? 3 : undefined}>{linked.answer}</Words>
      </>
    );
  const stopped = by && !awaitingReply(watch.isRunning(by, readAt), leftOf(due));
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
  const { say, colors, work } = useScreen();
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
            {from.choice ? say('originally', { letter: from.choice }) : say('originalWords')} ·{' '}
            {dayTime(from.at, work.at, say)}
          </Words>
          <Words lines={compact ? 1 : undefined}>{[from.said, from.words].filter(Boolean).join('\n')}</Words>
        </>
      )}
      <Words as="small" tone="muted" style={{ alignSelf: 'flex-end' }}>
        {name} · {dayTime(at, work.at, say)}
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
      {((from && !props.row.to && props.row.state === 'sent') || kind === 'ask') && (
        <View style={{ gap: 4, marginTop: 8 }}>
          <Explanation {...props} />
        </View>
      )}
    </View>
  );
}

export function QuestionTalk({
  question,
  compact,
  gone,
  children,
}: {
  question: Question;
  compact?: boolean;
  gone?: Given;
  children?: ReactNode;
}) {
  const { say } = useScreen();
  const { historyOf } = useAnswering();
  const [open, setOpen] = useState(false);
  const sent = historyOf(question);
  const history = gone ? [...sent, gone] : sent;
  const latest = history.at(-1);
  const final = latest?.kind === 'answer' && !latest.from ? latest : undefined;
  const rounds = history.filter(row => row.kind === 'ask' || row.from);
  const last = rounds.at(-1);
  if (!last) return null;
  const fold = say(open ? 'foldQuestion' : 'earlierExchanges', { count: rounds.length - 1 });
  const body = (
    <View testID="watch-exchanges" style={{ gap: 12 }}>
      {!compact && rounds.length > 1 && (
        <IconButton
          act={open ? 'fold' : 'unfold'}
          testID="watch-earlier"
          style={{ alignSelf: 'flex-start' }}
          look="small"
          word={fold}
          short={fold}
          onPress={() => setOpen(!open)}
        />
      )}
      {(open && !compact ? rounds : [last]).map(row => (
        <Exchange key={row.press ?? row.at} row={row} question={question} compact={compact} />
      ))}
      {!compact && final && <Exchange row={final} question={question} />}
      {children}
    </View>
  );
  return compact ? (
    body
  ) : (
    <Section question name={say(question.waits ? 'yourAsk' : 'askExchange')}>
      {body}
    </Section>
  );
}

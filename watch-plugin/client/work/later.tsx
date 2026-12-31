import { useEffect, useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { boxOf } from '../../shared/answer.ts';
import { offersAt, type Rest } from '../../shared/resting.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton, icons, takeFocus } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { Counting, NumberedLine } from './counting.tsx';
import { useGoOnTo, useShow } from './frame.tsx';
import { calledOf, dayTime, sameDay, stepAt, timeOf } from './model.ts';
import { Press, Words, faded, softGround, useScreen } from './parts.tsx';
import { Small } from './rows.tsx';

type Later = { question: Question; rest: Rest };
function useTime() {
  const { say } = useScreen();
  const { resting } = useAnswering();
  return (until: number) => dayTime(new Date(until).toISOString(), new Date(resting.now).toISOString(), say);
}

export function RestLine({ rows, shut }: { rows: Later[]; shut?: boolean }) {
  const { colors, phone, open, say } = useScreen();
  const time = useTime()(rows[0].rest.until);
  const { lost, acknowledge } = useAnswering().resting;
  const failed = lost?.word === 'undoRestFailed' && rows.find(row => boxOf(row.question) === lost.name);
  const line = say(rows.length > 1 ? 'restMany' : 'restOne', { count: rows.length, time });
  const label = failed ? `${say(lost.word, { id: failed.question.id })} ${line}` : line;
  return (
    <Press
      testID="work-later-line"
      label={label}
      onPress={() => {
        open({ kind: 'later' });
        if (failed) acknowledge();
      }}
      hover={colors.surface2}
      style={{
        flexDirection: 'row',
        alignSelf: shut ? 'center' : 'flex-start',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: shut ? 0 : 8,
        borderRadius: 9,
        minHeight: phone ? 44 : 32,
      }}
    >
      <Icon name={icons.later} size={14} color={colors.foregroundMuted} />
      {!shut && (
        <Words as="note" tone={failed ? 'danger' : 'muted'}>
          {failed ? label : say('drawerLater', { count: rows.length })}
        </Words>
      )}
    </Press>
  );
}
export const restName = (question: Question) => `later ${boxOf(question)}`;
export function RestCount({ question, rest: { until, due } }: Later) {
  const { popped, say, work } = useScreen();
  const { resting } = useAnswering();
  const show = useShow();
  const time = useTime()(until);
  const { id, title, question: text } = question;
  const { lost } = resting;
  const failed = lost?.name === boxOf(question) && lost.word === 'undoRestFailed';
  const press = () => void resting.end(question, until, due);
  return (
    <Counting
      testID="work-count-later"
      name={restName(question)}
      counts={{ left: resting.left(due ?? 0) }}
      back={{ word: say('takeBackOne', { id }), press }}
      line={soon => (
        <NumberedLine
          id={id}
          title={title ?? text ?? id}
          lines={popped ? undefined : 3}
          onPress={() => show({ kind: 'question', question })}
        >
          {failed && (
            <Words as="note" tone="danger">
              {say(lost.word, { id })}
            </Words>
          )}
          <Small bits={[soon, say('asksAgain', { time }), calledOf(work, question.by, say)]} />
        </NumberedLine>
      )}
    />
  );
}

export function ActionBox({ label, testID, children }: { label: string; testID: string; children: ReactNode }) {
  const { colors } = useScreen();
  return (
    <View
      testID={testID}
      role="alertdialog"
      accessibilityLabel={label}
      style={{ backgroundColor: colors.surface2, borderRadius: 12, padding: 16, marginBottom: 10 }}
    >
      {children}
    </View>
  );
}

function RestTimes({ question }: { question: Question }) {
  const { colors, phone, say } = useScreen();
  const { resting } = useAnswering();
  const go = useGoOnTo();
  const [busy, setBusy] = useState(false);
  const first = useRef<View | null>(null);
  useEffect(() => {
    takeFocus(first.current);
  }, []);
  const choose = async (until: number) => {
    setBusy(true);
    if (await resting.put(question, until)) go(null, false);
    else setBusy(false);
  };
  const { now } = resting;
  const today = new Date(now).toISOString();
  return (
    <View style={{ flexDirection: phone ? 'column' : 'row', gap: 8, marginTop: 12 }}>
      {offersAt(now).map(({ name, until }, index) => {
        const at = new Date(until).toISOString();
        const when = !index && !sameDay(today, at) ? dayTime(at, today, say) : timeOf(at);
        return (
          <Press
            key={name}
            label={`${say(name)} ${when}`}
            testID={`work-later-${index}`}
            disabled={busy}
            hold={
              !index
                ? view => {
                    first.current = view;
                  }
                : undefined
            }
            onPress={() => void choose(until)}
            hover={softGround(colors)}
            style={{
              backgroundColor: faded(colors.foregroundMuted, '0a'),
              paddingVertical: 8,
              paddingHorizontal: 12,
              borderRadius: 9,
              ...(phone
                ? { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }
                : { flex: 1 }),
            }}
          >
            <Words bold>{say(name)}</Words>
            <Words as="small" tone="muted">
              {when}
            </Words>
          </Press>
        );
      })}
    </View>
  );
}

export function LaterBox({ question, cancel }: { question: Question; cancel: () => void }) {
  const { say, work } = useScreen();
  const { board, ticket, id } = question;
  const found = stepAt(work, board, ticket);
  const first =
    found?.step.state === 'waiting' && found.step.questions.includes(question.key)
      ? say('restWork', { step: `${say(found.at.whole ? 'step' : 'piece')} ${ticket}` })
      : say('restUnknown');
  return (
    <ActionBox label={`${id} ${say('askLater')}`} testID="work-later-box">
      <Words bold>{say('restWhen', { id })}</Words>
      <Words as="note" tone="soft">
        {first}
        {say('restThen')}
      </Words>
      <RestTimes question={question} />
      <View style={{ marginTop: 10, alignSelf: 'flex-end' }}>
        <IconButton
          testID="work-later-cancel"
          act="close"
          look="row"
          word={say('cancel')}
          short={say('cancel')}
          onPress={cancel}
        />
      </View>
    </ActionBox>
  );
}

export function LaterNote({ question, rest }: { question: Question; rest?: Rest }) {
  const { say } = useScreen();
  const time = useTime();
  const { resting } = useAnswering();
  return (
    <>
      {rest && (
        <Words as="note" tone="soft" style={{ marginTop: 12 }}>
          {say('putAside', { time: time(rest.until) })}
        </Words>
      )}
      {resting.lost?.name === boxOf(question) && (resting.lost.word === 'restFailed' ? !rest : !!rest) && (
        <Words as="note" tone="danger">
          {say(resting.lost.word, { id: question.id })}
        </Words>
      )}
    </>
  );
}

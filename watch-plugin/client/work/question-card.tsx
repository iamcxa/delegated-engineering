import { type ReactNode, useState, useLayoutEffect, useSyncExternalStore } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { ScrollView } from '@getpaseo/plugin/client/ui';
import { useAgent } from '@getpaseo/plugin/client';
import { boxOf, currentAnswer, holdFor, type Given, type Prior } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { AnsweringCarrier, useAnswering, useReach } from './answering.tsx';
import { Counting } from './counting.tsx';
import { QuestionQuiet, textOf } from './grounds.tsx';
import { LaterBox, RestCount } from './later.tsx';
import { ago, calledOf } from './model.ts';
import { Words, Press, ScreenProvider, useScreen, his, type Screen } from './parts.tsx';
import { ChangeButton, QuestionTalk } from './question-talk.tsx';
import { isListed, isHis, standingOf } from './reach.ts';
import { watch } from './stopped.ts';
import { Ask, useSending } from './waiting.tsx';
import { useRound } from './waiting-list.tsx';
import { workersOf } from './whose.ts';

// The footer and composer are separate React trees. Only the composer reads the host.
type Source = { screen: Screen; answering: ReturnType<typeof useAnswering>; rows: Question[] };
const sources = new Map<string, Source>();
const listeners = new Set<() => void>();
const announce = () => {
  for (const hear of listeners) hear();
};
function listen(hear: () => void) {
  listeners.add(hear);
  return () => {
    listeners.delete(hear);
  };
}
export function ForCard({ agentId }: { agentId: string }) {
  const screen = useScreen();
  const answering = useAnswering();
  const round = useRound();
  const family = workersOf(screen.work, agentId, screen.stopped ?? []);
  const reach = useReach();
  const rows = [...round.waits, ...round.others].filter(
    q => q.by && family.has(q.by) && isListed(standingOf(q, reach(q))),
  );
  useLayoutEffect(() => {
    sources.set(agentId, { screen, answering, rows });
    announce();
  });
  useLayoutEffect(
    () => () => {
      sources.delete(agentId);
      announce();
    },
    [agentId],
  );
  return null;
}
export function Footer({ agentId }: { agentId: string }) {
  const source = useSyncExternalStore(listen, () => sources.get(agentId));
  if (!source) return null;
  return (
    <ScreenProvider value={source.screen}>
      <AnsweringCarrier value={source.answering}>
        <Card key={agentId} rows={source.rows} agentId={agentId} />
      </AnsweringCarrier>
    </ScreenProvider>
  );
}

const line = { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 } as const;
type Edit = { question: Question; prior: Prior };
function Heading({ question, fold }: { question: Question; fold: () => void }) {
  const { say } = useScreen();
  const read = useReach()(question);
  const mine = isHis(standingOf(question, read));
  return (
    <>
      <Press testID="watch-fold" onPress={fold} style={line}>
        <Words tone={mine ? 'his' : 'muted'} bold>
          {question.id}
        </Words>
        <Words style={{ flex: 1 }} lines={question.title ? 1 : 3} bold>
          {question.title ?? question.question}
        </Words>
        <Words tone="muted" as="note">
          {say('foldQuestion')}
        </Words>
      </Press>
    </>
  );
}
function Facts({ question }: { question: Question }) {
  const { say, work } = useScreen();
  const file = question.files[0];
  const text = textOf(question);
  return (
    <>
      {text && question.title && (
        <Words tone="soft" lines={3}>
          {text}
        </Words>
      )}
      {file && (
        <Words as="note" tone="muted" lines={1}>
          {file.label ?? file.path ?? file.url}
        </Words>
      )}
      <QuestionQuiet
        question={question}
        when={question.waits && say('waited', { time: ago(question.asked, work.at, say) })}
      />
    </>
  );
}

function Body({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      nestedScrollEnabled
      style={{ flexShrink: 1, flexGrow: 0 }}
      contentContainerStyle={{ gap: 4 }}
    >
      {children}
    </ScrollView>
  );
}
function Expanded({ question, prior, fold }: { question: Question; prior?: Prior; fold: () => void }) {
  const { say, work, open, conversation } = useScreen();
  const [later, setLater] = useState(false);
  const { lostOf, historyOf } = useAnswering();
  const exchanged = historyOf(question).length > 0;
  const { reach, given } = useReach()(question);
  const { buttons, enter } = useSending(question, false, prior ? fold : undefined, prior);
  const worker = question.by !== conversation && calledOf(work, question.by, say);
  return (
    <View testID="watch-open" style={{ flexShrink: 1, minHeight: 145 }}>
      <Heading question={question} fold={fold} />
      {later ? (
        <Body>
          <LaterBox question={question} cancel={() => setLater(false)} />
        </Body>
      ) : (
        <Ask
          question={question}
          prior={prior}
          failed={lostOf(question) || reach === 'failed'}
          beside={false}
          send={enter}
          compact={choices => (
            <Body>
              {!exchanged && <Facts question={question} />}
              <QuestionTalk compact question={question} />
              {given?.state === 'gone' && <Words tone="danger">{say('nobody')}</Words>}
              {worker && (
                <Words as="note" tone="soft">
                  {say('sentWorker', { name: worker })}
                </Words>
              )}
              {choices}
            </Body>
          )}
        />
      )}
      {!later && (
        <View style={{ ...line, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {prior ? (
            <IconButton act="close" testID="watch-cancel" word={say('cancel')} short={say('cancel')} onPress={fold} />
          ) : (
            <IconButton
              act="later"
              look="small"
              testID="watch-later"
              word={say('askLater')}
              short={say('askLater')}
              onPress={() => setLater(true)}
            />
          )}
          <IconButton
            act="open"
            look="small"
            testID="watch-page"
            word={say('watchPage')}
            short={say('cardPage')}
            onPress={() => open({ kind: 'question', question })}
          />
          {buttons}
        </View>
      )}
    </View>
  );
}
function Folded({ question, show }: { question: Question; show: () => void }) {
  const { say, colors, work } = useScreen();
  const read = useReach()(question);
  const mine = isHis(standingOf(question, read));
  if (read.rest?.state === 'putOff') return <RestCount question={question} rest={read.rest} />;
  const status = read.given?.linked ? say('agentReplied') : calledOf(work, question.by, say);
  return (
    <Press
      style={{ ...line, borderTopWidth: 1, borderColor: colors.border }}
      testID={'watch-row-' + question.id}
      onPress={show}
    >
      <Words tone={mine ? 'his' : 'muted'} as="note" bold>
        {question.id}
      </Words>
      <Words bold lines={1} style={{ flex: 1 }}>
        {question.title ?? question.question}
      </Words>
      <Words as="small" tone="muted" lines={1} style={{ maxWidth: '40%' }}>
        {mine ? status : say('waitingReply')}
      </Words>
      <Words as="note" bold>
        {say('answer')}
      </Words>
    </Press>
  );
}
function CompactRows({ rows, show }: { rows: Question[]; show: (q: Question) => void }) {
  const { say, open, phone } = useScreen();
  const visible = rows.length > 3 ? rows.slice(0, phone ? 2 : 3) : rows;
  const count = rows.length - visible.length;
  const word = say('moreQuestions', { count });
  return (
    <>
      {visible.map(q => (
        <Folded key={boxOf(q)} question={q} show={() => show(q)} />
      ))}
      {count > 0 && (
        <IconButton
          act="list"
          look="small"
          testID="watch-more"
          word={word}
          short={word}
          onPress={() => open({ kind: 'asks' })}
        />
      )}
    </>
  );
}

function Pending({ question, given, undo }: { question: Question; given: Given; undo: () => void }) {
  const { say } = useScreen();
  const { leftOf, takeBack } = useAnswering();
  const held = given.state === 'held' && given.due > 0;
  const letter = given.choice ?? say('wordsAnswer');
  const text = given.from ? say('instead', { letter }) : given.choice ? say('youChose', { letter }) : given.said;
  return (
    <Counting
      testID="watch-count"
      name={boxOf(question)}
      alone
      style={{ height: 56 }}
      counts={held ? { left: leftOf(given.due), grows: true } : undefined}
      line={() => (
        <View style={{ flex: 1 }}>
          <Words bold lines={1}>
            {question.id} · {question.title ?? question.question}
          </Words>
          <Words as="note" tone="muted" lines={1}>
            {held ? say('inSeconds', { count: holdFor / 1000 }) : say('going')} · {text}
          </Words>
        </View>
      )}
      back={{
        word: say('takeBack'),
        press: () => {
          takeBack(given);
          undo();
        },
      }}
    />
  );
}
function Quiet({ question, change }: { question: Question; change: (prior: Prior) => void }) {
  const { say, open } = useScreen();
  const { of, lostOf } = useAnswering();
  const given = of(question);
  const current = currentAnswer(question, given);
  const pending = given?.from && !given.linked && given.state === 'sent';
  const label = current?.choice
    ? say('youChose', { letter: current.choice })
    : current
      ? say('answeredOwn')
      : say('notRecorded');
  const text =
    given?.state === 'gone' ? say('nobody') : lostOf(question) || given?.state === 'failed' ? say('notSent') : label;
  return (
    <View testID="watch-quiet" style={{ ...line, height: 56 }}>
      <Press style={{ flex: 1 }} onPress={() => open({ kind: 'question', question })}>
        <Words bold lines={1}>
          {question.id} · {question.title ?? question.question}
        </Words>
        <Words lines={1} as="note" tone="muted">
          {pending ? say('waitChange', { letter: given.choice ?? say('wordsAnswer') }) : text}
        </Words>
      </Press>
      <ChangeButton question={question} change={change} />
    </View>
  );
}

type Last = { question: Question; message?: string };
// Remember only a send seen in this open conversation. Reopening starts with no receipt.
function useLast(rows: Question[], message?: string) {
  const { work } = useScreen();
  const { of, pressedOf } = useAnswering();
  const [last, setLast] = useState<Last>();
  const live = work.boards.questions.find(q => last && boxOf(q) === boxOf(last.question));
  const observed = live ?? last?.question;
  const waiting = (q: Question) => pressedOf(q) ?? of(q);
  const pending = (q: Question) => ['held', 'sending'].includes(waiting(q)?.state ?? '');
  const held = rows.find(pending) ?? (observed && pending(observed) ? observed : undefined);
  const completed = observed && of(observed);
  const sent = completed?.kind === 'answer' && completed.state === 'sent';
  useLayoutEffect(() => {
    if (held) setLast({ question: held, message });
    else setLast(before => (before?.message === message ? before : undefined));
  }, [held, message]);
  const quiet = !held && observed && message === last?.message && (sent || completed?.from) ? observed : undefined;
  return { held, quiet, given: held && waiting(held) };
}

function useFocus(rows: Question[], agentId: string) {
  const { stopped } = useScreen();
  const attention = useAgent(agentId, a => a.attentionReason === 'permission');
  const permission = !!attention || !!stopped?.some(row => row.id === agentId && row.why === 'permission');
  const [key, select] = useState<string>();
  const { draftOf, pickOf } = useAnswering();

  const [allowed, allow] = useState(false);
  useLayoutEffect(() => {
    if (!permission) allow(false);
  }, [permission]);
  const focus = rows.find(q => boxOf(q) === key) ?? rows[0];
  useLayoutEffect(() => {
    if (focus && key !== '') select(boxOf(focus));
  }, [focus, key]);
  const typing = focus && (draftOf(focus) || pickOf(focus));
  const folded = key === '' || (permission && !typing && !allowed);
  return { focus: folded ? undefined : focus, select, allow: () => allow(permission) };
}

function Card({ agentId, rows }: { agentId: string; rows: Question[] }) {
  const { colors, phone } = useScreen();
  const { height } = useWindowDimensions();
  const message = useSyncExternalStore(watch.hear, () => watch.message(agentId));
  const [edit, setEdit] = useState<Edit>();
  const { held, quiet, given } = useLast(rows, message);
  const { focus, select, allow } = useFocus(rows, agentId);
  const read = useReach();
  const active = held || (focus && read(focus).rest?.state === 'putOff') ? undefined : focus;
  const changing = edit && !held ? edit : undefined;
  const visible = changing?.question ?? active;
  const rest = rows.filter(q => q !== visible && q !== held);
  const needed = rows.some(q => isHis(standingOf(q, read(q))));
  if (![visible, held, quiet, rows.length].some(Boolean)) return null;
  const limit = Math.max(360, height - (phone ? 334 : 270));
  return (
    <View
      testID="watch-card"
      style={{
        marginVertical: 8,
        borderRadius: 12,
        borderLeftWidth: 3,
        borderLeftColor: needed ? his.fill : colors.border,
        backgroundColor: colors.surface1,
        overflow: 'hidden',
      }}
    >
      <View style={{ maxHeight: limit, paddingHorizontal: 12, paddingVertical: 4 }}>
        {held && given && <Pending question={held} given={given} undo={() => select(boxOf(held))} />}
        {quiet && !changing && <Quiet question={quiet} change={prior => setEdit({ question: quiet, prior })} />}
        {visible && (
          <Expanded
            key={boxOf(visible)}
            question={visible}
            prior={changing?.prior}
            fold={() => (changing ? setEdit(undefined) : select(''))}
          />
        )}
        <CompactRows
          rows={rest}
          show={q => {
            setEdit(undefined);
            allow();
            select(boxOf(q));
          }}
        />
      </View>
    </View>
  );
}

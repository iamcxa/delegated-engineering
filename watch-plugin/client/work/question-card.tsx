import { type ReactNode, useState, useLayoutEffect, useSyncExternalStore } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { ScrollView } from '@getpaseo/plugin/client/ui';
import { useRpc, useAgent } from '@getpaseo/plugin/client';
import { spokeAfter, boxOf, currentAnswer, holdFor, type Given, type Prior } from '../../shared/answer.ts';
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
function Expanded({
  question,
  prior,
  pending,
  fold,
}: {
  pending?: ReactNode;
  question: Question;
  prior?: Prior;
  fold: () => void;
}) {
  const { say, work, open, conversation } = useScreen();
  const [later, setLater] = useState(false);
  const { lostOf, historyOf } = useAnswering();
  const exchanged = historyOf(question).length > 0;
  const { reach, given } = useReach()(question);
  const { buttons, enter } = useSending(question, !!pending, prior ? fold : undefined, prior);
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
      {pending}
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
function CompactRows({ rows, show, count }: { rows: Question[]; count: number; show: (q: Question) => void }) {
  const { say, open } = useScreen();
  const visible = rows;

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
function BoardRecord({ question }: { question: Question }) {
  const { say } = useScreen();
  const { reach } = useReach()(question);
  if (reach === 'received') return null;
  const answer = question.answer;
  return (
    <Words as="small" tone="muted" lines={1}>
      {answer ? say('boardStill', { answer: answer.choice ?? answer.words ?? '' }) : say('notRecorded')}
    </Words>
  );
}
function Quiet({
  question,
  dismiss,
  change,
}: {
  question: Question;
  dismiss: () => void;
  change: (prior: Prior) => void;
}) {
  const { say, open } = useScreen();
  const { of, lostOf } = useAnswering();
  const given = of(question);
  const current = given ?? currentAnswer(question);
  const pending = given?.from && !given.to && !given.linked && given.state === 'sent';
  const label = current?.choice
    ? say('youChose', { letter: current.choice })
    : current
      ? say('answeredOwn')
      : say('notRecorded');
  const text =
    given?.state === 'gone' ? say('nobody') : lostOf(question) || given?.state === 'failed' ? say('notSent') : label;
  return (
    <View testID="watch-quiet" style={{ ...line, height: 56 }}>
      <Press
        testID="watch-receipt"
        style={{ flex: 1 }}
        onPress={() => {
          dismiss();
          open({ kind: 'question', question });
        }}
      >
        <Words bold lines={1}>
          {question.id} · {question.title ?? question.question}
        </Words>
        <Words lines={1} as="note" tone="muted">
          {pending ? say('waitChange', { letter: given.choice ?? say('wordsAnswer') }) : text}
        </Words>
        {given?.from && given.linked && <BoardRecord question={question} />}
      </Press>
      <ChangeButton question={question} change={change} />
    </View>
  );
}

// A tab can unmount between a delivery and the person's next message.
const judged = new Map<string, { key: string; through: number; dismissed: boolean }>();
function useReceipt(agent: string, candidate?: Given) {
  const check = useRpc(spokeAfter);
  const key = candidate && (candidate.press ?? candidate.at);
  const message = useSyncExternalStore(watch.hear, () => watch.message(agent));
  const hidden = useSyncExternalStore(listen, () => judged.get(agent)?.key === key && !!judged.get(agent)?.dismissed);
  const due = candidate?.due;
  useLayoutEffect(() => {
    if (!key || due === undefined || hidden) return;
    const last = judged.get(agent);
    const state = last?.key === key ? last : { key, through: due, dismissed: false };
    judged.set(agent, state);
    const time = Date.parse(message ?? '');
    if (!(time > state.through)) return;
    const since = state.through;
    state.through = time;
    void check({ agent, since }).then(
      wrote => {
        if (wrote) {
          state.dismissed = true;
          announce();
        }
      },
      () => {},
    );
  }, [agent, key, due, message, check, hidden]);
  return {
    hidden,
    dismiss: () => {
      const row = judged.get(agent);
      if (row) {
        row.dismissed = true;
        announce();
      }
    },
  };
}

function useLast(rows: Question[], agent: string) {
  const { work, stopped } = useScreen();
  const { of, pressedOf } = useAnswering();
  const family = workersOf(work, agent, stopped ?? []);
  const questions = work.boards.questions.filter(q => q.by && family.has(q.by));
  const waiting = (q: Question) => pressedOf(q) ?? of(q);
  const held = [...rows, ...questions].find(q => ['held', 'sending'].includes(waiting(q)?.state ?? ''));
  const given = held && waiting(held);
  const newest = questions
    .flatMap(q => {
      const row = of(q);
      return row?.kind === 'answer' && !row.unsure && (row.state === 'sent' || (row.from && row.state === 'gone'))
        ? [{ q, row }]
        : [];
    })
    .sort((a, b) => b.row.due - a.row.due)[0];
  return { held, given, newest };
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

function usePlacement(rows: Question[], visible?: Question, held?: Question) {
  const read = useReach();
  const rest = rows.filter(q => q !== visible && q !== held);
  const keep = rest.length > (visible || held ? 3 : 4) ? 2 : rest.length;
  const shown = rest.filter((q, i) => i < keep || read(q).rest?.state === 'putOff');
  const index = rows.indexOf(visible ?? held ?? rows[0]);
  const above = shown.filter(q => rows.indexOf(q) < index);
  const below = shown.filter(q => !above.includes(q));
  return { above, below, count: rest.length - shown.length };
}
function useCard(agentId: string, rows: Question[]) {
  const { open } = useScreen();
  const [edit, setEdit] = useState<Edit>();
  const { held, given, newest } = useLast(rows, agentId);
  const ask = given?.kind === 'ask';
  const { focus, select, allow } = useFocus(rows, agentId);
  const read = useReach();
  const changing = edit && !held ? edit : undefined;
  const candidate = changing || held ? undefined : newest;
  const { hidden, dismiss } = useReceipt(agentId, candidate?.row);
  const quiet = !hidden ? candidate?.q : undefined;
  const barred = (q: Question) => {
    const check = read(q);
    return check.reach === 'nobody' || check.given?.state === 'gone' || !!check.given?.unsure;
  };
  const current = held ?? focus;
  const active = current && !barred(current) && read(current).rest?.state !== 'putOff' ? current : undefined;
  const visible = changing?.question ?? (held && !ask ? undefined : active);
  const needed = rows.some(q => isHis(standingOf(q, read(q))));
  const show = (q: Question) => {
    if (barred(q)) {
      open({ kind: 'question', question: q });
      return;
    }
    setEdit(undefined);
    allow();
    select(boxOf(q));
  };

  const { above, below, count } = usePlacement(rows, visible, held);
  return { above, below, count, visible, held, given, quiet, dismiss, needed, changing, setEdit, ask, show, select };
}
function Card({ agentId, rows }: { agentId: string; rows: Question[] }) {
  const { colors, phone } = useScreen();
  const { height } = useWindowDimensions();

  const { above, below, count, visible, held, given, quiet, dismiss, needed, changing, setEdit, ask, show, select } =
    useCard(agentId, rows);
  if (!visible && !held && !quiet && !rows.length) return null;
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
        <CompactRows rows={above} count={0} show={show} />
        {held && given && !ask && (
          <Pending
            question={held}
            given={given}
            undo={() => (given.from ? setEdit({ question: held, prior: given.from }) : select(boxOf(held)))}
          />
        )}
        {quiet && !changing && (
          <Quiet question={quiet} dismiss={dismiss} change={prior => setEdit({ question: quiet, prior })} />
        )}
        {visible && (
          <Expanded
            key={boxOf(visible)}
            question={visible}
            pending={
              held && given && ask ? (
                <Pending question={held} given={given} undo={() => select(boxOf(held))} />
              ) : undefined
            }
            prior={changing?.prior}
            fold={() => (changing ? setEdit(undefined) : select(''))}
          />
        )}
        <CompactRows rows={below} count={count} show={show} />
      </View>
    </View>
  );
}

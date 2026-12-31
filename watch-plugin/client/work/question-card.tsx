import { type ReactNode, useState, useLayoutEffect, useSyncExternalStore } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { ScrollView, Icon } from '@getpaseo/plugin/client/ui';
import { useRpc, useAgent } from '@getpaseo/plugin/client';
import { currentAnswer, spokeAfter, boxOf, holdFor, type Given, type Prior } from '../../shared/answer.ts';
import type { Question } from '../../shared/work.ts';
import { IconButton, IconSign } from './acts.tsx';
import { AnsweringCarrier, useAnswering, useReach } from './answering.tsx';
import { Counting } from './counting.tsx';
import { QuestionQuiet, textOf } from './grounds.tsx';
import { LaterBox, RestCount } from './later.tsx';
import { ago, calledOf, dayTime, questionPiece } from './model.ts';
import { Words, Press, ScreenProvider, useScreen, his, type Screen } from './parts.tsx';
import { ChangeButton, QuestionTalk } from './question-talk.tsx';
import { isListed, isHis, standingOf } from './reach.ts';
import { watch } from './stopped.ts';
import { Ask, useSending, useCancelChange } from './waiting.tsx';
import { Small } from './rows.tsx';
import { useRound, useWaitBit } from './waiting-list.tsx';
import { asItIs, isGone, ownerOf, workersOf } from './whose.ts';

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
  const family = workersOf(screen.work, ownerOf(screen.work, agentId).id, screen.stopped ?? []);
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

function Heading({ question, fold }: { question: Question; fold?: () => void }) {
  const { say, colors } = useScreen();
  const read = useReach()(question);
  const mine = fold && isHis(standingOf(question, read));
  const head = (
    <>
      <Words tone={mine ? 'his' : 'muted'} style={{ width: 50 }} as="note" bold>
        {question.id}
      </Words>
      <Words as="title" style={{ flex: 1 }} lines={3} bold>
        {question.title ?? question.question}
      </Words>
      {fold && (
        <View style={{ ...line, minHeight: 0 }}>
          <Icon name="ChevronUp" size={14} color={colors.foregroundMuted} />
          <Words tone="muted" as="note">
            {say('foldQuestion')}
          </Words>
        </View>
      )}
    </>
  );
  const style = { ...line, alignItems: 'flex-start' as const, gap: 0, paddingVertical: 10 };
  return fold ? (
    <Press testID="watch-fold" onPress={fold} style={style}>
      {head}
    </Press>
  ) : (
    <View style={style}>{head}</View>
  );
}
function Facts({ question }: { question: Question }) {
  const { say, work, phone, colors, conversation } = useScreen();
  const file = question.files[0];
  const name = file?.label ?? file?.path ?? file?.url ?? '';
  const text = textOf(question);
  const worker = !isGone(work, question) && question.by !== conversation && calledOf(work, question.by, say);
  return (
    <View style={{ marginLeft: phone ? 0 : 50, gap: 4 }}>
      {text && question.title && (
        <Words as="note" tone="soft" lines={3}>
          {text}
        </Words>
      )}
      <View style={{ marginTop: -8 }}>
        <QuestionQuiet
          card
          question={question}
          when={question.waits && say('waited', { time: ago(question.asked, work.at, say) })}
        />
      </View>
      {file && (
        <View style={{ ...line, minHeight: 20 }}>
          <Icon name="Paperclip" size={14} color={colors.foregroundMuted} />
          <Words as="note" tone="muted" lines={1} style={{ flex: 1 }}>
            {question.files.length > 1 ? say('firstFile', { name, count: question.files.length }) : name}
          </Words>
        </View>
      )}
      {worker && (
        <Words as="note" tone="soft">
          {say('sentWorker', { name: worker })}
        </Words>
      )}
    </View>
  );
}
function Fade({ top }: { top: boolean }) {
  const { colors } = useScreen();
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        ...(top ? { top: 0 } : { bottom: 0 }),
        flexDirection: top ? 'column' : 'column-reverse',
      }}
    >
      {Array.from({ length: 12 }, (_, n) => (12 - n) / 12).map(opacity => (
        <View key={opacity} style={{ height: 2, opacity, backgroundColor: colors.surface1 }} />
      ))}
    </View>
  );
}
function Body({ children }: { children: ReactNode }) {
  const [size, resize] = useState(0);
  const [height, measure] = useState(0);
  const [offset, scroll] = useState(0);
  const { phone } = useScreen();
  // The last option is 44 high, with a 6 gap above. Clip inside the option above it instead of in that gap.
  const hidden = size - height;
  const trim = phone && height >= 118 && hidden >= 44 - 12 && hidden <= 44 + 6 + 12;
  return (
    <View style={{ flexShrink: 1, minHeight: 94 }} onLayout={event => measure(event.nativeEvent.layout.height)}>
      <View style={{ flexShrink: 1, marginBottom: trim ? 24 : 0 }}>
        <ScrollView
          testID="watch-body"
          keyboardShouldPersistTaps="handled"
          nestedScrollEnabled
          onContentSizeChange={(_, h) => resize(h)}
          onScroll={event => scroll(event.nativeEvent.contentOffset.y)}
          scrollEventThrottle={32}
          style={{ flexShrink: 1, flexGrow: 0 }}
        >
          {children}
        </ScrollView>
        {offset > 1 && <Fade top />}
        {height > 0 && hidden + (trim ? 24 : 0) - offset > 1 && <Fade top={false} />}
      </View>
    </View>
  );
}

function Expanded({
  divider,
  question,
  prior,
  more,
  pending,
  fold,
}: {
  divider: boolean;
  more: number;
  pending?: ReactNode;
  question: Question;
  prior?: Prior;
  fold: () => void;
}) {
  const { say, phone, open, colors } = useScreen();
  const [later, setLater] = useState(false);
  const cancel = useCancelChange(question, fold);
  const { lostOf, historyOf } = useAnswering();
  const { reach } = useReach()(question);
  const { buttons, enter, both } = useSending(question, !!pending, prior ? fold : undefined, prior);
  const split = phone && both;
  const head = !prior && <Facts question={question} />;
  const page = (
    <IconButton
      act="open"
      look="small"
      testID="watch-page"
      word={say('watchPage')}
      short={say('cardPage')}
      style={{ paddingHorizontal: 4 }}
      onPress={() => open({ kind: 'question', question })}
    />
  );
  const first = prior ? (
    <IconButton
      act="close"
      look="small"
      testID="watch-cancel"
      word={say('keepAnswer')}
      short={say('keepAnswer')}
      onPress={cancel}
    />
  ) : (
    <IconButton
      act="later"
      look="small"
      style={{ paddingHorizontal: 2 }}
      testID="watch-later"
      word={say('askLater')}
      short={say('askLater')}
      onPress={() => setLater(!later)}
    />
  );
  return (
    <View testID="watch-open" style={{ flexShrink: 1, borderTopWidth: divider ? 1 : 0, borderColor: colors.border }}>
      <Heading question={question} fold={prior ? undefined : fold} />
      {later ? (
        <Body>
          {head}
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
              {head}
              {!prior && (pending || historyOf(question).length > 0) && (
                <View style={{ marginTop: 8 }}>{pending ?? <QuestionTalk compact question={question} />}</View>
              )}
              <View style={{ marginTop: prior ? 0 : phone ? 8 : 10 }}>{choices}</View>
            </Body>
          )}
        />
      )}
      <View style={{ ...line, minHeight: phone ? 44 : 38, marginTop: phone ? 8 : 10, gap: phone ? 4 : 8 }}>
        {first}
        {page}
        {more > 0 && <More count={more} />}
        {!phone && <View style={{ flex: 1 }} />}
        {!split && !later && buttons}
      </View>
      {split && !later && <View style={{ marginTop: 4 }}>{buttons}</View>}
    </View>
  );
}

function pageOnly(read: ReturnType<ReturnType<typeof useReach>>) {
  return read.reach === 'nobody' || read.given?.state === 'gone' || read.given?.unsure;
}
function phoneBit(
  states: ReturnType<ReturnType<typeof useWaitBit>>,
  asker: string | false | null | undefined,
  time: string,
) {
  return [states.find(Boolean) || asker || time];
}
function compactDetails(
  { say, conversation, phone, work }: Screen,
  question: Question,
  states: ReturnType<ReturnType<typeof useWaitBit>>,
  given?: Given,
) {
  const asker = conversation !== question.by && calledOf(work, question.by, say);
  const time = say('waited', { time: ago(question.asked, work.at, say) });

  const chosen = given?.from && given.state === 'gone' && given.choice;
  return phone
    ? phoneBit(states, asker, time)
    : [chosen ? say('youChose', { letter: chosen }) : questionPiece(work, question), ...states, asker, time];
}
function Folded({
  question,
  show,
  lead,
  divider,
}: {
  question: Question;
  show: () => void;
  lead: boolean;
  divider: boolean;
}) {
  const screen = useScreen();
  const { say, colors, phone } = screen;
  const read = useReach()(question);
  const mine = isHis(standingOf(question, read));
  const states = useWaitBit()(question);
  if (read.rest?.state === 'putOff') return <RestCount question={question} rest={read.rest} />;
  const page = pageOnly(read);
  const details = compactDetails(screen, question, states, read.given);
  const layout = phone ? ({ flexDirection: 'row', alignItems: 'center', gap: 6 } as const) : {};
  const action = page ? say('cardPage') : say('answer');
  return (
    <Press
      style={{
        ...line,
        minHeight: phone ? 44 : 56,
        gap: 0,
        borderTopWidth: divider ? 1 : 0,
        borderColor: colors.border,
      }}
      testID={`watch-row-${question.id}`}
      onPress={show}
    >
      <Words style={{ width: 50 }} tone={mine ? 'his' : 'muted'} as="note" bold>
        {question.id}
      </Words>
      <View
        style={{
          flex: 1,
          ...layout,
          marginRight: 6,
        }}
      >
        <Words bold lines={1} style={phone ? { flex: 1 } : undefined}>
          {question.title ?? question.question}
        </Words>
        <View style={{ maxWidth: phone ? '44%' : '100%' }}>
          <Small lines={1} bits={details} />
        </View>
      </View>
      <IconSign
        style={phone ? { height: 34 } : undefined}
        act={page ? 'open' : 'reply'}
        look={lead && mine ? 'lead' : 'end'}
        word={action}
        short={action}
      />
    </Press>
  );
}
function More({ count }: { count: number }) {
  const { say, open, colors } = useScreen();
  return (
    <Press style={{ ...line }} testID="watch-more" onPress={() => open({ kind: 'asks' })}>
      <Icon name="List" size={14} color={colors.foregroundMuted} />
      <Words as="note" tone="muted">
        {say('moreQuestions', { count })}
      </Words>
    </Press>
  );
}
function CompactRows({
  rows,
  show,
  count,
  first = false,
  lead = false,
}: {
  rows: Question[];
  show: (q: Question) => void;
  count: number;
  first?: boolean;
  lead?: boolean;
}) {
  const { colors } = useScreen();
  return (
    <>
      {rows.map((q, i) => (
        <Folded key={boxOf(q)} question={q} divider={!first || i > 0} lead={lead && i === 0} show={() => show(q)} />
      ))}
      {count > 0 && (
        <View style={{ borderColor: colors.border, borderTopWidth: 1 }}>
          <More count={count} />
        </View>
      )}
    </>
  );
}

function Pending({ question, given, undo }: { question: Question; given: Given; undo: () => void }) {
  const { say, colors } = useScreen();
  const { leftOf, takeBack } = useAnswering();
  const held = given.state === 'held' && given.due > 0;
  const letter = given.choice ?? say('wordsAnswer');
  const text = given.from ? say('instead', { letter }) : given.choice ? say('youChose', { letter }) : given.said;
  return (
    <Counting
      testID="watch-count"
      name={boxOf(question)}
      alone
      style={{ minHeight: 56 }}
      counts={held ? { left: leftOf(given.due), grows: true } : undefined}
      line={() =>
        given.kind === 'ask' ? (
          <View style={{ flex: 1, alignItems: 'flex-end', marginRight: 8 }}>
            <View
              style={{ borderRadius: 12, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: colors.surface2 }}
            >
              <Words lines={3}>{given.said}</Words>
            </View>
          </View>
        ) : (
          <View style={{ flex: 1, flexDirection: 'row', marginRight: 8 }}>
            <Words as="note" tone="muted" style={{ width: 50 }} bold>
              {question.id}
            </Words>
            <View style={{ flex: 1 }}>
              <Words bold lines={1} tone="soft">
                {question.title ?? question.question}
              </Words>
              <Words as="small" tone="muted" lines={1}>
                {held ? say('inSeconds', { count: holdFor / 1000 }) : say('going')} · {text}
              </Words>
            </View>
          </View>
        )
      }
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
  const { say, open, work } = useScreen();
  const given = useAnswering().of(question);
  if (!given) return null;
  const letter = given.choice ?? say('wordsAnswer');
  const label = given.choice ? say('youChose', { letter }) : say('answeredOwn');
  const gone = given.state === 'gone';
  const pending = given.from && !given.to && !given.linked && !gone;
  const answered = given.from && given.linked;
  return (
    <View testID="watch-quiet" style={{ ...line, gap: 0, minHeight: 56, paddingVertical: 6 }}>
      <Press
        testID="watch-receipt"
        style={{ flex: 1, flexDirection: 'row', marginRight: 8 }}
        onPress={() => {
          dismiss();
          open({ kind: 'question', question });
        }}
      >
        <Words as="note" tone="muted" style={{ width: 50 }} bold>
          {question.id}
        </Words>
        <View style={{ flex: 1 }}>
          <Words bold lines={1} tone="soft">
            {question.title ?? question.question}
          </Words>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 5 }}>
            <Words as="small" tone="muted">
              {pending ? say('waitChange', { letter }) : label}
            </Words>
            {gone && (
              <>
                <Words as="small" tone="muted">
                  ·
                </Words>
                <Words as="small" tone="danger">
                  {say('nobodyGot')}
                </Words>
              </>
            )}
            {!!answered && (
              <Words as="small" tone="muted">
                · {say('agentExplained')}
              </Words>
            )}
            <Words as="small" tone="muted">
              · {dayTime(given.at, work.at, say)}
            </Words>
          </View>
          {answered && (
            <>
              <BoardRecord question={question} />
              <Words as="small" tone="soft" lines={3}>
                {answered.answer}
              </Words>
            </>
          )}
        </View>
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
  const family = workersOf(work, ownerOf(work, agent).id, stopped ?? []);
  const questions = work.boards.questions.filter(q => q.by && family.has(q.by));
  const waiting = (q: Question) => pressedOf(q) ?? of(q);
  const held = [...rows, ...questions].find(q => ['held', 'sending'].includes(waiting(q)?.state ?? ''));
  const given = held && waiting(held);
  const newest = questions
    .flatMap(q => {
      const row = of(q);
      return row?.kind === 'answer' &&
        !row.unsure &&
        (row.state === 'sent' || (row.from && row.state === 'gone' && !rows.some(open => boxOf(open) === boxOf(q))))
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
  const { height } = useWindowDimensions();
  const { phone } = useScreen();
  const max = rest.length > (visible || held ? 3 : 4) ? 2 : rest.length;
  const { draftOf } = useAnswering();
  const short = phone && visible && height < 760;
  const keep = short ? 0 : max;
  const shown = rest.filter((q, i) => i < keep || read(q).rest?.state === 'putOff');
  const index = rows.indexOf(visible ?? held ?? rows[0]);
  const above = shown.filter(q => rows.indexOf(q) < index);
  const below = shown.filter(q => !above.includes(q));
  const remaining = rest.length - shown.length;
  const inline = short && draftOf(visible).trim() ? remaining : 0;
  return { above, below, count: remaining - inline, inline };
}
function useCard(agentId: string, rows: Question[]) {
  const { open, work } = useScreen();
  const { changedOf, of } = useAnswering();
  const [edit, setEdit] = useState<Edit>();
  // Only a refusal can advance an open editor. Leave the pick and draft in their existing boxes.
  useLayoutEffect(() => {
    if (!edit || changedOf(edit.question) !== edit.prior.at) return;
    const question = asItIs(work, edit.question);
    const prior = currentAnswer(question, of(question));
    if (prior && Date.parse(prior.at) > Date.parse(edit.prior.at)) setEdit({ question, prior });
  }, [edit, work, changedOf, of]);
  const { held, given, newest } = useLast(rows, agentId);
  const ask = given?.kind === 'ask';
  const { focus, select, allow } = useFocus(rows, agentId);
  const read = useReach();
  const changing = edit && !held ? edit : undefined;
  const candidate = changing || held ? undefined : newest;
  const { hidden, dismiss } = useReceipt(agentId, candidate?.row);
  const quiet = !hidden ? candidate?.q : undefined;
  const barred = (q: Question) => {
    return pageOnly(read(q));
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

  const { above, below, count, inline } = usePlacement(rows, visible, held);
  return {
    above,
    below,
    count,
    inline,
    visible,
    held,
    given,
    quiet,
    dismiss,
    needed,
    changing,
    setEdit,
    ask,
    show,
    select,
  };
}
function Frame({
  needed,
  expanded,
  trailingRows,
  children,
}: {
  needed: boolean;
  expanded: boolean;
  trailingRows: boolean;
  children: ReactNode;
}) {
  const { colors, phone } = useScreen();
  const { height } = useWindowDimensions();
  const limit = phone ? Math.max(333, height - 334) : Math.max(465, height - 245);
  return (
    <View
      testID="watch-card"
      style={{
        marginHorizontal: 8,
        marginTop: 16,
        marginBottom: 8,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 12,
        borderTopLeftRadius: 4,
        borderBottomLeftRadius: 4,
        borderLeftWidth: 3,
        borderLeftColor: needed ? his.fill : colors.border,
        backgroundColor: colors.surface1,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          maxHeight: expanded ? limit : undefined,
          paddingHorizontal: phone ? 12 : 15,
          paddingTop: expanded ? 4 : 0,
          paddingBottom: expanded ? (phone ? 8 : trailingRows ? 4 : 16) : 0,
        }}
      >
        {children}
      </View>
    </View>
  );
}
function Card({ agentId, rows }: { agentId: string; rows: Question[] }) {
  const { phone, colors } = useScreen();

  const {
    above,
    below,
    count,
    inline,
    visible,
    held,
    given,
    quiet,
    dismiss,
    needed,
    changing,
    setEdit,
    ask,
    show,
    select,
  } = useCard(agentId, rows);
  if (!visible && !held && !quiet && !rows.length) return null;
  const folded = !visible && !held && !quiet;
  const separate = !!(below.length || count) && !folded;

  return (
    <Frame expanded={!!visible} needed={needed} trailingRows={separate}>
      {quiet && !changing && (
        <View style={{ borderBottomWidth: rows.length ? 1 : 0, borderColor: colors.border }}>
          <Quiet question={quiet} dismiss={dismiss} change={prior => setEdit({ question: quiet, prior })} />
        </View>
      )}
      <CompactRows rows={above} count={0} show={show} first />
      {held && given && !ask && (
        <Pending
          question={held}
          given={given}
          undo={() => (given.from ? setEdit({ question: held, prior: given.from }) : select(boxOf(held)))}
        />
      )}
      {visible && (
        <Expanded
          divider={above.length > 0}
          key={boxOf(visible)}
          question={visible}
          more={inline}
          pending={
            held && given && ask ? (
              <Pending question={held} given={given} undo={() => select(boxOf(held))} />
            ) : undefined
          }
          prior={changing?.prior}
          fold={() => (changing ? setEdit(undefined) : select(''))}
        />
      )}
      {separate && visible && <View style={{ height: phone ? 4 : 12 }} />}
      <CompactRows rows={below} count={count} show={show} first={folded} lead={folded} />
    </Frame>
  );
}

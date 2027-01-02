import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { isThere } from '../../shared/work.ts';
import { locate, inTalk, type Location, type Round } from '../../shared/work-talks.ts';
import { talkThing } from '../../shared/away.ts';
import { CopyButton, IconButton } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { PausedAsk } from './question-talk.tsx';
import { useAwayFoot, useAwayTool } from './away.tsx';
import { Counting, NumberedLine } from './counting.tsx';
import { useFollowing } from './following.tsx';
import { PopView, useGoOnTo } from './frame.tsx';
import { calledOf, clock, dayTime } from './model.ts';
import { Words, useScreen, useSight, type Said } from './parts.tsx';
import { Row, Small } from './rows.tsx';
import { Chat, SentContext, useWorkBox } from './work-box.tsx';

const lineHeight = 22;
const foldedHeight = 12 * lineHeight;
function PieceAnswer({ text }: { text: string }) {
  const { say } = useScreen();
  const [height, measure] = useState(0);
  const [open, expand] = useState(false);
  const long = height > foldedHeight;
  const label = say(open ? 'sectionLess' : 'allText');
  return (
    <>
      <View style={long && !open && { maxHeight: foldedHeight, overflow: 'hidden' }}>
        <View style={{ flexShrink: 0 }} onLayout={event => measure(event.nativeEvent.layout.height)}>
          <Words tone="soft" style={{ lineHeight }}>
            {text}
          </Words>
        </View>
      </View>
      {long && (
        <IconButton
          act={open ? 'fold' : 'unfold'}
          word={label}
          short={label}
          testID="work-answer-more"
          look="small"
          style={{ alignSelf: 'flex-start' }}
          onPress={() => expand(!open)}
        />
      )}
    </>
  );
}

function Answer({ row, full }: { row: Round; full: boolean }) {
  const { say, work, popped, timeline } = useScreen();
  const { mark, fresh } = useFollowing().tied;
  const { paused } = useAnswering();
  const view = useRef<View>(null);
  const unread = popped && fresh(row);
  useEffect(() => {
    if (!unread || !view.current) return;
    if (typeof IntersectionObserver === 'undefined') return mark(row.press);
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) mark(row.press);
    });
    observer.observe(view.current as unknown as Element);
    return () => observer.disconnect();
  }, [unread, row.press, mark]);
  if (row.state === 'held') return null;
  if (paused?.(row)) return <PausedAsk agent={row.agent} />;
  if (!row.reply)
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Words as="note" tone="muted" style={{ flex: 1 }}>
          {say(statusOf(row))}
        </Words>
        {row.state === 'sent' && <Chat agent={row.agent} />}
      </View>
    );
  const name = calledOf(work, row.agent, say) ?? say('holder');
  return (
    <View ref={view} testID="work-linked-answer">
      {timeline ? (
        <Small bits={[name, clock(row.reply.at)]} />
      ) : (
        <Words as="small" tone="muted">
          {name} · {clock(row.reply.at)}
        </Words>
      )}
      <View style={{ marginTop: 4 }}>
        {full ? (
          <Words tone="soft" style={{ lineHeight }}>
            {row.reply.answer}
          </Words>
        ) : (
          <PieceAnswer text={row.reply.answer} />
        )}
      </View>
    </View>
  );
}

function useUndo(row: Round) {
  const { say } = useScreen();
  const { tied } = useFollowing();
  return {
    name: `work ${row.press}`,
    counts: row.state === 'held' ? { left: tied.left(row) } : undefined,
    back: { word: say('takeBack'), press: () => tied.undo(row.press) },
  };
}

export function statusOf(row: Round) {
  if (row.reply) return 'talkAnswered';
  if (row.state === 'sent') return row.unsure ? 'unsure' : 'talkUnseen';
  return 'onItsWay';
}

export function PausedTalkRow({ talk, at, said, testID }: { talk: Said; at: string; said: string; testID: string }) {
  const { say, work } = useScreen();
  const title = talk.pieceTitle ?? said;
  return (
    <Row
      testID={testID}
      id={talk.id}
      title={title}
      bits={[talk.name, dayTime(at, work.at, say), { text: say('pausedRow'), tone: 'danger' }]}
      under={[said !== title && said]}
      pop={{ kind: 'talk', talk }}
    />
  );
}

export function WorkTalkRow({ rows }: { rows: Round[] }) {
  const { work, say, open, popped } = useScreen();
  const last = rows[rows.length - 1];
  const { agent, where } = last;
  const name = calledOf(work, agent, say) ?? say('holder');
  const id = last.number ? `C${last.number}` : undefined;
  const talk: Said = {
    kind: 'talk',
    id,
    key: last.talk,
    agent,
    name,
    closed: false,
    said: rows[0].said,
    answer: null,
    at: rows[0].at,
    where,
  };
  const undo = useUndo(last);
  const held = last.state === 'held';
  const see = useSight(!!popped && held);
  const { paused } = useAnswering();
  const waiting = rows.find(row => paused?.(row));
  if (waiting) return <PausedTalkRow talk={talk} at={waiting.at} said={waiting.said} testID="work-ask-row" />;
  const pop = { kind: 'talk', talk } as const;
  const bits = [
    (!popped || !!last.reply) && say(statusOf(last)),
    name,
    dayTime(last.at, work.at, say),
    rows.length > 1 && say('rounds', { count: rows.length }),
  ];
  return (
    <View>
      {held && popped ? (
        <View ref={see}>
          <Counting
            key={last.press}
            {...undo}
            testID="work-ask-held"
            line={soon => (
              <NumberedLine id={id} title={last.said} lines={2} onPress={() => open(pop)}>
                <Small bits={[soon, name]} />
              </NumberedLine>
            )}
          />
        </View>
      ) : (
        <>
          <Row testID="work-ask-row" id={id} title={last.said} bits={bits} pop={pop} />
          {popped && <Answer key={last.press} row={last} full={false} />}
        </>
      )}
      {popped &&
        rows
          .slice(0, -1)
          .reverse()
          .map(row => (
            <View key={row.press} style={{ marginTop: 12 }}>
              <Words as="note">{row.said}</Words>
              <Answer row={row} full={false} />
            </View>
          ))}
    </View>
  );
}

function Exchange({ row }: { row: Round }) {
  const { colors, say } = useScreen();
  const undo = useUndo(row);
  return (
    <View testID="work-exchange" style={{ gap: 8 }}>
      <View style={{ alignSelf: 'flex-end', maxWidth: '90%' }}>
        <Counting
          testID="work-ask-sentence"
          {...undo}
          over={say('youAt', { time: clock(row.at) })}
          style={{ borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: colors.surface2 }}
          line={() => <Words style={{ flexShrink: 1, lineHeight: 22 }}>{row.said}</Words>}
        />
      </View>
      {row.state === 'sent' && <SentContext press={row.press} />}
      <Answer row={row} full />
    </View>
  );
}

function UnsentQuestion({ talk }: { talk: Said }) {
  const { say } = useScreen();
  const thing = talkThing(talk.key);
  const { tool, box } = useAwayTool(thing, { number: talk.id ?? null, first: say('awayTalk') });
  const away = useAwayFoot(thing);
  return (
    <PopView
      title={talk.pieceTitle ?? talk.said}
      bits={[talk.name, clock(talk.at)]}
      tools={!away && tool}
      above={!away && box}
      foot={away}
    >
      <Words as="note" tone="danger">
        {say('workMissed')}
      </Words>
      <Words>{talk.said}</Words>
      <CopyButton text={talk.said} does="copyWritten" side="above" testID="work-ask-copy" />
    </PopView>
  );
}

type Conversation = { talk: Said; where: Location };
export function WorkConversation(props: Conversation) {
  return props.talk.state === 'failed' ? <UnsentQuestion talk={props.talk} /> : <SentConversation {...props} />;
}

function SentConversation({ talk, where }: Conversation) {
  const { work, say } = useScreen();
  const { tied } = useFollowing();
  const rows = tied.rows.filter(r => r.talk === talk.key && inTalk(r));
  const back = useGoOnTo();
  const found = locate(work, where);
  useEffect(() => {
    if (tied.ready && !rows.length) back(null, true);
  }, [tied.ready, rows.length, back]);
  const content = rows.map(r => <Exchange key={r.press} row={r} />);
  const head = { title: talk.pieceTitle ?? talk.said, bits: [talk.name], end: true, children: content };
  if (!found || found.agent !== talk.agent)
    return (
      <PopView {...head}>
        {found?.agent && isThere(work.boards.agents[found.agent]) && <Words as="note">{say('ownerChanged')}</Words>}
        {content}
      </PopView>
    );
  return <ConversationWithBox head={head} found={found} talk={talk.key} />;
}

function ConversationWithBox({
  head,
  found,
  talk,
}: {
  head: React.ComponentProps<typeof PopView>;
  found: NonNullable<ReturnType<typeof locate>>;
  talk: string;
}) {
  const ask = useWorkBox(found.row, found.step, talk);
  return <PopView {...head} above={ask.above} foot={{ act: ask.act }} />;
}

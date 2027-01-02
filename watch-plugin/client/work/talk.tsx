import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { boxOf } from '../../shared/answer.ts';
import type { FollowUp } from '../../shared/follow-up.ts';
import { CopyButton, IconButton } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { Paused } from './question-talk.tsx';
import { talkThing } from '../../shared/away.ts';
import { useAwayFoot, useAwayTool } from './away.tsx';
import { Counting } from './counting.tsx';
import { useFollowing } from './following.tsx';
import { PopView, besideOf } from './frame.tsx';
import { calledOf, clock, dayTime } from './model.ts';
import { Words, useScreen, type Pop, type Said } from './parts.tsx';
import { QuestionRow, Row, type Bit } from './rows.tsx';
import { Section } from './section.tsx';
import { nameOfTalk, useTalkBack } from './talk-count.tsx';
import { newestOf, nextMove } from './talking.ts';
import { useTalksBeside } from './talks.tsx';
import { ChatButton, Mild, Quiet, Who } from './who.tsx';
import type { Word } from './words.ts';
import { NotSaved, OwnBox } from './writing.tsx';

const far: Partial<Record<FollowUp['state'], Word>> = {
  held: 'farSending',
  sending: 'onItsWay',
  waiting: 'farWaiting',
  unseen: 'farUnseen',
  unsure: 'farUnseen',
  chat: 'talkChat',
  failed: 'talkFailed',
  gone: 'talkFailed',
};
const states: Partial<Record<NonNullable<Said['state']>, Word>> = {
  asking: 'talkAsking',
  chat: 'talkChat',
  failed: 'talkFailed',
  withdrawn: 'talkWithdrawn',
};
// The small line of a talk: how far the answer to his last word is, whom he asked, when it last went on, how many
// rounds, and whether he began to write.
export function useTalkBits() {
  const { say, work, timeline, place } = useScreen();
  const { of, draftOf } = useFollowing();
  const showName = !timeline || place.kind !== 'mine';
  const name = (talk: Said) => (talk.closed ? say('awayNow', { name: talk.name }) : showName && talk.name);
  return (talk: Said): Bit[] => {
    const rows = of(talk.key);
    const { open, answer } = newestOf(talk.answer, rows);
    const word = answer ? 'talkAnswered' : ((open ? far[open] : talk.state && states[talk.state]) ?? 'talkAsking');
    return [
      word === 'talkFailed' ? { text: say(word), tone: 'danger' } : say(word),
      name(talk),
      !timeline && dayTime(rows.at(-1)?.sent ?? talk.at, work.at, say),
      rows.length > 0 && say('rounds', { count: rows.length + 1 }),
      draftOf(talk.key).trim() !== '' && { text: say('halfWritten'), tone: 'his' },
    ];
  };
}

function Told({ text, loud, children }: { text: string; loud?: boolean; children?: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 38, marginTop: 4 }}>
      <Words as="note" tone={loud ? 'warning' : 'soft'} style={{ flex: 1 }}>
        {text}
      </Words>
      {children}
    </View>
  );
}

function Again({ testID, onPress }: { testID: string; onPress: () => void }) {
  const { say } = useScreen();
  return (
    <IconButton
      act="send"
      side="above"
      testID={testID}
      word={say('sendAgain')}
      short={say('sendAgain')}
      onPress={onPress}
    />
  );
}

// How far his follow-up is, when no answer stands under it.
function Far({ row, talk }: { row: FollowUp; talk: Said }) {
  const { say } = useScreen();
  const { ask } = useFollowing();
  const { paused } = useAnswering();
  if (paused?.(row)) return <Paused question={{ by: talk.agent }} row={{ kind: 'ask', to: null }} />;
  if (row.state === 'held') return null;
  if (row.state === 'sending') return <Told text={say('onItsWay')} />;
  if (row.state === 'waiting') return <Told text={say('waitsForReply', { name: talk.name })} />;
  const move = nextMove(row);
  if (move === 'again') {
    return (
      <Told loud text={say('talkFailed')}>
        <Again testID="work-follow-again" onPress={() => ask(talk, row.said)} />
      </Told>
    );
  }
  if (move === 'copy' || row.state === 'unsure') {
    return (
      <Told loud text={say(move === 'copy' ? 'talkGone' : 'unsure')}>
        <CopyButton testID="work-follow-copy" side="above" text={row.said} does="copyWritten" />
      </Told>
    );
  }
  return (
    <Told text={say(row.state === 'chat' ? 'talkChat' : 'talkUnseen')}>
      <ChatButton
        by={talk.agent}
        side="above"
        testID="work-follow-see"
        word={say('goTo', { name: talk.name })}
        short={say('goToShort')}
      />
    </Told>
  );
}

const bubble = { borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10 } as const;
// His own sentence, exactly as he wrote it. While he can take it back it counts down itself, with the button over it, so
// that nothing under it moves when the time is over.
function Mine({ talk, at, said, last }: { talk: Said; at: string; said: string; last: boolean }) {
  const { colors, say } = useScreen();
  const found = useTalkBack(talk);
  const time = say('youAt', { time: clock(at) });
  return (
    <View style={{ alignSelf: 'flex-end', maxWidth: '90%' }}>
      <Counting
        testID="work-follow"
        name={last ? nameOfTalk(talk) : ''}
        counts={last ? found?.counts : undefined}
        back={found?.back ?? { word: '', press: () => {} }}
        over={time}
        style={{ ...bubble, backgroundColor: colors.surface2 }}
        line={() => <Words style={{ flexShrink: 1, lineHeight: 22 }}>{said}</Words>}
      />
    </View>
  );
}
// What came back, as the agent noted it.
function Reply({ by, text }: { by: string; text: string }) {
  const { say } = useScreen();
  return (
    <View>
      <Words as="small" tone="muted">
        {say('answerNoted', { name: by })}
      </Words>
      <Words tone="soft" style={{ lineHeight: 22, marginTop: 4 }}>
        {text}
      </Words>
    </View>
  );
}

// Where he writes the next one. While the last is on its way he can already write, but not send.
function Box({ talk, write, send }: { talk: Said; write?: boolean; send?: () => void }) {
  const { say } = useScreen();
  const { of, boxOf, lostOf, unsavedOf, askingOf } = useFollowing();
  const { key, name } = talk;
  const last = of(key).at(-1);
  const waits = last?.state === 'waiting' ? 'goOnWait' : 'goOnHint';
  // Sent with a key, the keyboard stays at the box; Paseo would put it on the cross.
  const [sent, setSent] = useState(false);
  const sendIt = () => {
    setSent(true);
    send?.();
  };
  // Taking the last one back puts its words into this box, so nothing else may stand there.
  const shut = !!askingOf(key) || last?.state === 'held';
  return (
    <>
      {lostOf(key) && (
        <Words as="note" tone="danger">
          {say('notSent')}
        </Words>
      )}
      <OwnBox
        key={String(shut)}
        box={shut ? { value: '' } : boxOf(key)}
        testID="work-go-on-words"
        label={say('goOn')}
        hint={say(shut || last?.state === 'sending' ? 'goOnOut' : waits, { name })}
        focus={write || sent}
        editable={!shut}
        send={send && sendIt}
      />
      {unsavedOf(key) && <NotSaved />}
      <View style={{ height: 10 }} />
    </>
  );
}

// What a press on the button does, or why nothing can go out now.
function useSending(talk: Said) {
  const { say } = useScreen();
  const { of, draftOf, ask, askingOf } = useFollowing();
  const { key, name } = talk;
  const text = draftOf(key);
  const empty = !text.trim();
  const last = of(key).at(-1);
  const out = !!askingOf(key) || last?.state === 'held' || last?.state === 'sending';
  const why = out ? 'cannotSendOut' : !nextMove(last) ? 'cannotSendTalk' : empty && 'cannotSendEmpty';
  return {
    word: say(why || 'sendTalkDoes', { name }),
    short: say(empty ? 'sendNoWords' : 'sendOwn'),
    off: !!why,
    go: () => ask(talk, text),
  };
}

// The question of an agent that he went on from, with the way to it.
function From({ talk: { id, key, said, answer } }: { talk: Said }) {
  const { say, work } = useScreen();
  const question = work.boards.questions.find(row => boxOf(row) === key);
  const bits = [answer && say('youSaid', { answer })];
  return (
    <Section name={say('fromQuestion')}>
      {question ? (
        <QuestionRow question={question} bits={bits} />
      ) : (
        <Row title={[id, said].filter(Boolean).join(' ')} bits={bits} />
      )}
    </Section>
  );
}

// The first round of a talk, as the agent noted it; the title says what he asked.
function Noted({ talk, alone }: { talk: Said; alone: boolean }) {
  const { say, work } = useScreen();
  const { ask } = useFollowing();
  const { agent, answer, at, name, said, state } = talk;
  const word = !answer && state && states[state];
  return (
    <View testID="work-round" style={{ gap: 8 }}>
      <Words as="small" tone="muted">
        {say('notedVersion', { name: calledOf(work, agent, say) ?? name, time: clock(at) })}
      </Words>
      {answer && <Reply by={name} text={answer} />}
      {word && (
        <Told text={say(word)} loud={state === 'failed'}>
          {state === 'failed' && alone && <Again testID="work-again" onPress={() => ask(talk, said)} />}
        </Told>
      )}
    </View>
  );
}

// Whom he asks here, and when it last went on.
function TalkQuiet({ talk: { agent, closed, name }, at }: { talk: Said; at: string }) {
  const { say } = useScreen();
  return (
    <Quiet>
      {closed ? (
        <Mild mark="agent" name={say('agentClosed')} />
      ) : (
        <Who by={agent} as="youAsked" gone={say('youAsked', { name })} style={{ maxWidth: 262 }} />
      )}
      <Mild mark="clock" after={clock(at)} style={{ flexShrink: 0 }} />
    </Quiet>
  );
}

// Every time it went to and fro, in that order, with how far his last word is.
function Rounds({ talk }: { talk: Said }) {
  const { say } = useScreen();
  const { of, askingOf } = useFollowing();
  const { kind, key, name } = talk;
  const [rows, asking] = [of(key), askingOf(key)];
  return (
    <View style={{ gap: 20 }}>
      {kind === 'talk' && <Noted talk={talk} alone={!rows.length && !asking} />}
      {rows.map(row => (
        <View key={row.id} testID={`work-follow-${row.state}`} style={{ gap: 8 }}>
          <Mine talk={talk} at={row.sent} said={row.said} last={row === rows.at(-1)} />
          {row.answer ? <Reply by={name} text={row.answer} /> : !asking && <Far row={row} talk={talk} />}
        </View>
      ))}
      {asking && (
        <View style={{ gap: 8 }}>
          <Mine talk={talk} at={asking.at} said={asking.said} last={false} />
          <Told text={say(asking.unheard ? 'unheard' : 'taking')} loud={asking.unheard} />
        </View>
      )}
    </View>
  );
}

// Over the buttons at its foot: the place to go on, or why there is none. `taken`: when he took it away.
function TalkEnd({
  talk,
  write,
  box,
  taken,
  send,
}: {
  talk: Said;
  write?: boolean;
  box: ReactNode;
  taken?: string;
  send?: () => void;
}) {
  const { say } = useScreen();
  return (
    <>
      {box}
      {taken || talk.closed ? (
        <Words as="note" tone="muted" style={{ paddingBottom: 8 }}>
          {taken ? say('youTook', { time: taken }) : say('closedNoMore')}
        </Words>
      ) : (
        <Box key={talk.key} talk={talk} write={write} send={send} />
      )}
    </>
  );
}

// The whole talk in its order, opened on the newest round, with the place to go on under it.
export function TalkView({ talk, write }: { talk: Said; write?: boolean }) {
  const { say } = useScreen();
  const { of, askingOf } = useFollowing();
  const { kind, key, said, at, closed } = talk;
  const rows = of(key);
  const { paused } = useAnswering();
  const held = rows.some(row => paused?.(row));
  const asking = askingOf(key);
  const beside = useTalksBeside();
  const { go, ...button } = useSending(talk);
  const thing = talkThing(key);
  const { tool, box } = useAwayTool(thing, { number: talk.id ?? null, first: say('awayTalk') });
  const away = useAwayFoot(thing);
  const several = rows.length > 0 || !!asking;
  const count = [...rows, asking, kind === 'talk'].filter(Boolean).length;
  // What reached nobody, because the agent is gone, can only be copied.
  const canSend = !held && !closed && nextMove(rows.at(-1)) !== 'copy';
  const turn = besideOf(
    beside,
    beside.findIndex(row => row.key === key),
    (row): Pop => ({ kind: 'talk', talk: row }),
  );
  const newest = asking?.at ?? rows.at(-1)?.sent ?? at;
  return (
    <PopView
      title={said}
      end={several}
      quiet={<TalkQuiet talk={talk} at={newest} />}
      tools={kind === 'talk' && !away && tool}
      above={
        !held && (
          <TalkEnd
            talk={talk}
            write={write}
            box={!away && box}
            taken={away?.when}
            send={canSend && !button.off ? go : undefined}
          />
        )
      }
      foot={{
        unit: 'unitTalk',
        beside: turn,
        act: away
          ? away.act
          : canSend && <IconButton act="send" look="main" testID="work-go-on-send" {...button} onPress={go} />,
      }}
    >
      {kind === 'question' && <From talk={talk} />}
      {count > 0 && (
        <Section name={say('askedAndAnswered')} count={count > 1 ? count : undefined}>
          <Rounds talk={talk} />
        </Section>
      )}
    </PopView>
  );
}

import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { FollowUp } from '../../shared/follow-up.ts';
import { CopyButton, IconButton } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { useFollowing } from './following.tsx';
import { PopView, besideOf } from './frame.tsx';
import { clock } from './model.ts';
import { Words, useScreen, type Pop, type Said } from './parts.tsx';
import type { Bit } from './rows.tsx';
import { Held, heldArgs } from './strips.tsx';
import { newestOf, nextMove } from './talking.ts';
import { useTalksBeside } from './talks.tsx';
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
// Where the answer would stand: how far his last word is.
export function TalkState({ talk }: { talk: Said }) {
  const { say } = useScreen();
  const { of } = useFollowing();
  const { open } = newestOf(talk.answer, of(talk.key));
  const word = (open ? far[open] : talk.state && states[talk.state]) ?? 'talkAsking';
  const failed = word === 'talkFailed';
  return (
    <Words as="note" tone={failed ? 'warning' : 'faint'} style={{ marginTop: 4 }}>
      {say(word)}
    </Words>
  );
}

// The small line of a talk: who, when it last went on, how many rounds, and whether he began to write.
export function useTalkBits() {
  const { say } = useScreen();
  const { of, draftOf } = useFollowing();
  return (talk: Said): Bit[] => {
    const rows = of(talk.key);
    return [
      talk.closed ? say('agentClosed') : say('talkTo', { name: talk.name }),
      clock(rows.at(-1)?.sent ?? talk.at),
      rows.length > 0 && say('rounds', { count: rows.length + 1 }),
      draftOf(talk.key).trim() !== '' && { text: say('halfWritten'), tone: 'warning' },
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
  const { openAgent } = useAnswering();
  const { ask, leftOf, takeBack } = useFollowing();
  if (row.state === 'held') {
    const back = () => takeBack(row.id);
    return (
      <Held
        testID="work-follow"
        text={say('sentHeld', heldArgs)}
        back={say('takeBack')}
        left={leftOf(row)}
        onBack={back}
      />
    );
  }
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
      {openAgent && (
        <IconButton
          act="talk"
          side="above"
          testID="work-follow-see"
          word={say('goTo', { name: talk.name })}
          short={say('goToShort')}
          onPress={() => openAgent(talk.agent)}
        />
      )}
    </Told>
  );
}

// One to and fro: what was said, and under it what came back. The first one's words are the title above.
function Round({
  number,
  at,
  said,
  answer,
  children,
}: {
  number?: number;
  at: string;
  said?: string;
  answer?: string | null;
  children?: ReactNode;
}) {
  const { colors, say } = useScreen();
  return (
    <View
      testID="work-round"
      style={{ paddingTop: said ? 12 : 0, paddingBottom: 12, borderTopWidth: said ? 1 : 0, borderColor: colors.border }}
    >
      {number && (
        <Words as="small" tone="muted">
          {say('roundAt', { number, time: clock(at) })}
        </Words>
      )}
      {said && (
        <Words bold style={{ marginTop: 2 }}>
          {said}
        </Words>
      )}
      {answer && (
        <Words tone="soft" style={{ lineHeight: 22, marginTop: 4 }}>
          {answer}
        </Words>
      )}
      {children}
    </View>
  );
}

// Where he writes the next one. While the last is on its way he can already write, but not send.
function Box({ talk, write }: { talk: Said; write?: boolean }) {
  const { say } = useScreen();
  const { of, boxOf, lostOf, unsavedOf, askingOf } = useFollowing();
  const { key, name } = talk;
  const last = of(key).at(-1);
  const waits = last?.state === 'waiting' ? 'goOnWait' : 'goOnHint';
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
        focus={write}
        editable={!shut}
      />
      {unsavedOf(key) && <NotSaved />}
      <View style={{ height: 10 }} />
    </>
  );
}

function Send({ talk }: { talk: Said }) {
  const { say } = useScreen();
  const { of, draftOf, ask, askingOf } = useFollowing();
  const { key, name } = talk;
  const text = draftOf(key);
  const empty = !text.trim();
  const last = of(key).at(-1);
  const out = !!askingOf(key) || last?.state === 'held' || last?.state === 'sending';
  const why = out ? 'cannotSendOut' : !nextMove(last) ? 'cannotSendTalk' : empty && 'cannotSendEmpty';
  return (
    <IconButton
      act="send"
      look="main"
      testID="work-go-on-send"
      word={say(why || 'sendTalkDoes', { name })}
      short={say('send')}
      off={!!why}
      onPress={() => ask(talk, text)}
    />
  );
}

// The whole talk in its order, opened on the newest round, with the place to go on under it.
export function TalkView({ talk, write }: { talk: Said; write?: boolean }) {
  const { say } = useScreen();
  const { ask, of, askingOf } = useFollowing();
  const { kind, id, key, name, said, answer, at, state, closed } = talk;
  const rows = of(key);
  const asking = askingOf(key);
  const beside = useTalksBeside();
  const word = !answer && state && states[state];
  const several = rows.length > 0 || !!asking;
  // What reached nobody, because the agent is gone, can only be copied.
  const canSend = !closed && nextMove(rows.at(-1)) !== 'copy';
  const turn = besideOf(
    beside,
    beside.findIndex(row => row.key === key),
    (row): Pop => ({ kind: 'talk', talk: row }),
  );
  return (
    <PopView
      title={said}
      end={several}
      bits={[
        id,
        closed ? say('agentClosed') : say(kind === 'talk' ? 'talkTo' : 'askedByName', { name }),
        say('begunAt', { time: clock(at) }),
      ]}
      above={
        closed ? (
          <Words as="note" tone="muted" style={{ paddingBottom: 8 }}>
            {say('closedNoMore')}
          </Words>
        ) : (
          <Box key={key} talk={talk} write={write} />
        )
      }
      foot={{ unit: 'unitTalk', beside: turn, act: canSend && <Send talk={talk} /> }}
    >
      <Round
        number={several ? 1 : undefined}
        at={at}
        answer={answer && (kind === 'talk' ? answer : say('youSaid', { answer }))}
      >
        {word && (
          <Told text={say(word)} loud={state === 'failed'}>
            {state === 'failed' && !several && <Again testID="work-again" onPress={() => ask(talk, said)} />}
          </Told>
        )}
      </Round>
      {rows.map((row, index) => (
        <View key={row.id} testID={`work-follow-${row.state}`}>
          <Round number={index + 2} at={row.sent} said={row.said} answer={row.answer}>
            {!row.answer && !asking && <Far row={row} talk={talk} />}
          </Round>
        </View>
      ))}
      {asking && (
        <Round number={rows.length + 2} at={asking.at} said={asking.said}>
          <Told text={say(asking.unheard ? 'unheard' : 'taking')} loud={asking.unheard} />
        </Round>
      )}
    </PopView>
  );
}

import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { copyText } from '@getpaseo/plugin/client/ui';
import type { FollowUp } from '../../shared/follow-up.ts';
import { useAnswering } from './answering.tsx';
import { useFollowing } from './following.tsx';
import { FootBar, PopView, besideOf } from './frame.tsx';
import { clock } from './model.ts';
import { Words, useScreen, type Pop, type Said } from './parts.tsx';
import type { Bit } from './rows.tsx';
import { newestOf, nextMove } from './talking.ts';
import { useTalksBeside } from './talks.tsx';
import type { Word } from './words.ts';
import { Button, NotSaved, OwnBox, useSeconds } from './writing.tsx';

const far: Partial<Record<FollowUp['state'], Word>> = {
  held: 'farSending',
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

function Held({ row }: { row: FollowUp }) {
  const { say } = useScreen();
  const { takeBack } = useFollowing();
  return (
    <Told text={say('sentHeld', { count: useSeconds(Date.parse(row.sent)) })}>
      <Button testID="work-follow-back" label={say('takeBack')} onPress={() => takeBack(row.key)} />
    </Told>
  );
}

// How far his follow-up is, when no answer stands under it.
function Far({ row, talk }: { row: FollowUp; talk: Said }) {
  const { say } = useScreen();
  const { openAgent } = useAnswering();
  const { ask } = useFollowing();
  const [copied, setCopied] = useState<'copied' | 'notCopied'>();
  if (row.state === 'held') return <Held row={row} />;
  if (row.state === 'waiting') return <Told text={say('waitsForReply', { name: talk.name })} />;
  const move = nextMove(row);
  if (move === 'again') {
    return (
      <Told loud text={say('talkFailed')}>
        <Button testID="work-follow-again" label={say('sendAgain')} onPress={() => ask(talk, row.said)} />
      </Told>
    );
  }
  if (move === 'copy' || row.state === 'unsure') {
    const copy = () =>
      copyText(row.said).then(
        () => setCopied('copied'),
        () => setCopied('notCopied'),
      );
    return (
      <Told loud text={say(move === 'copy' ? 'talkGone' : 'unsure')}>
        <Button testID="work-follow-copy" label={say(copied ?? 'copy')} onPress={copy} />
      </Told>
    );
  }
  return (
    <Told text={say(row.state === 'chat' ? 'talkChat' : 'talkUnseen')}>
      {openAgent && <Button testID="work-follow-see" label={say('seeThere')} onPress={() => openAgent(talk.agent)} />}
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
  // Taking the last one back puts its words into this box, so nothing else may stand there.
  const shut = !!askingOf(key) || last?.state === 'held';
  const busy = shut || last?.state === 'waiting';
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
        hint={busy ? say('goOnWait', { name }) : say('goOnHint')}
        focus={write}
        editable={!shut}
      />
      {unsavedOf(key) && <NotSaved />}
      <View style={{ height: 10 }} />
    </>
  );
}

function Send({ talk }: { talk: Said }) {
  const { open, say } = useScreen();
  const { of, draftOf, ask, askingOf } = useFollowing();
  const { key } = talk;
  const last = of(key).at(-1);
  const text = draftOf(key);
  const move = nextMove(last);
  if (talk.closed || move === 'copy') return <Button label={say('close')} onPress={() => open(null)} />;
  return (
    <Button
      testID="work-go-on-send"
      main
      label={say('send')}
      disabled={!text.trim() || !!askingOf(key) || !move}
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
      foot={
        <>
          {closed ? (
            <Words as="note" tone="muted" style={{ paddingBottom: 8 }}>
              {say('closedNoMore')}
            </Words>
          ) : (
            <Box key={key} talk={talk} write={write} />
          )}
          <FootBar unit="unitTalk" beside={turn}>
            <Send talk={talk} />
          </FootBar>
        </>
      }
    >
      <Round
        number={several ? 1 : undefined}
        at={at}
        answer={answer && (kind === 'talk' ? answer : say('youSaid', { answer }))}
      >
        {word && (
          <Told text={say(word)} loud={state === 'failed'}>
            {state === 'failed' && !several && <Button label={say('sendAgain')} onPress={() => ask(talk, said)} />}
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

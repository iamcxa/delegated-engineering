import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { IconButton, icons } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import type { Side } from './hints.tsx';
import { isTitled, whoOf } from './model.ts';
import { Arrow, Press, Words, faded, softGround, useScreen } from './parts.tsx';
import type { Word } from './words.ts';

// A name in a pop-up that a press goes to. It stands in a line of words, so its ground goes beyond them.
export function Way({ text, onPress, testID }: { text: string; onPress: () => void; testID?: string }) {
  const { colors } = useScreen();
  return (
    <Press
      testID={testID}
      reach={10}
      onPress={onPress}
      hover={colors.surface2}
      style={{
        ...({ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, flexShrink: 1 } as const),
        ...{ marginHorizontal: -6, marginVertical: -2, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
      }}
    >
      <Words as="note" style={{ flexShrink: 1 }}>
        {text}
      </Words>
      <Arrow to="right" style={{ height: 20 }} />
    </Press>
  );
}

const marks = { talk: icons.talk, step: icons.step, agent: 'Bot', clock: 'Clock' } as const;
// One fact of the quiet row: its sign, and words of which `name` alone gives way when the row gets narrow. What can be
// pressed has a soft ground; nothing else in the row has one.
export function Mild({
  mark,
  before,
  name,
  after,
  go,
  style,
}: {
  mark: keyof typeof marks;
  before?: string;
  name?: string;
  after?: string;
  go?: { hint: string; side?: Side; testID: string; press: () => void };
  style?: ViewStyle;
}) {
  const { colors, phone } = useScreen();
  const tone = go ? 'soft' : 'muted';
  const text = (part?: string, gives?: boolean) =>
    !!part && (
      <Words as="small" tone={tone} lines={1} style={{ flexShrink: gives ? 1 : 0 }}>
        {part}
      </Words>
    );
  const body = (
    <>
      <View style={{ marginRight: 5 }}>
        <Icon name={marks[mark]} size={14} color={colors.foregroundMuted} />
      </View>
      {text(before)}
      {text(name, true)}
      {text(after)}
    </>
  );
  const line = {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
    height: 24,
    alignSelf: 'flex-start',
    flexShrink: 1,
    ...style,
  } as const;
  if (!go) return <View style={line}>{body}</View>;
  return (
    <Press
      testID={go.testID}
      label={go.hint}
      hint={{ word: go.hint, side: go.side ?? 'below' }}
      reach={phone ? 10 : 4}
      onPress={go.press}
      hover={faded(colors.foregroundMuted, '4d')}
      style={{ ...line, paddingHorizontal: phone ? 8 : 9, borderRadius: 7, backgroundColor: softGround(colors) }}
    >
      {body}
    </Press>
  );
}

// One that no list of open agents holds. While that list cannot be read, nothing says that it is gone.
function Absent({ by, gone }: { by: string | null; gone: string }) {
  const { say, work } = useScreen();
  const name = by && whoOf(work, by);
  if (by && !work.boards.agents_read) return <Mild mark="agent" name={name || say('agentsUnread')} />;
  return <Mild mark="agent" name={name || gone} after={name ? `\u00a0· ${say('agentAway')}` : undefined} />;
}

// Every way to an agent uses the same test, including rows whose whole ground is normally a button.
export function useConversation(by?: string | null) {
  const { beside, popped, say } = useScreen();
  const { openAgent } = useAnswering();
  if (!popped && by && by === beside) return { here: say('chatBeside') };
  return { press: by && openAgent ? () => openAgent(by) : undefined };
}

type ChatAction = { by: string | null; word: string; testID: string; short?: string; side?: Side };
export function ChatButton({ by, ...action }: ChatAction) {
  const { here, press } = useConversation(by);
  if (here)
    return (
      <Words as="note" tone="muted" style={{ flexShrink: 1 }}>
        {here}
      </Words>
    );
  if (!press) return null;
  return <IconButton {...action} act="talk" short={action.short ?? action.word} onPress={press} />;
}

const hole = '\u0000';
// An agent by its name, in the words that say what it has to do with this (`as`): a press goes to its conversation. An
// agent that was given no name is told by the title of its conversation, as one. One that is gone, or that no record
// names, is plain text that says so.
export function Who({ by, gone, as, style }: { by: string | null; gone: string; as?: Word; style?: ViewStyle }) {
  const { say, work } = useScreen();
  const { here, press } = useConversation(by);
  const found = whoOf(work, by);
  if (!by || !work.boards.agents[by]) return <Absent by={by} gone={gone} />;
  const name = found ?? say(as === 'askedByName' ? 'anAgent' : 'unnamed');
  const [before, after] = (as ? say(as, { name: hole }) : hole).split(hole);
  const titled = isTitled(work, by);
  const [open, close] = titled ? say('titled', { name: hole }).split(hole) : ['', ''];
  // React Native leaves off a space at the end or the beginning of a text.
  const kept = (text: string) => text.replace(/^ | $/g, '\u00a0');
  const words = { before: kept(before + open), name, after: kept(close + after) };
  // Let the whole attribution yield space to the longer sentence, including in English.
  if (here) return <Mild mark="agent" name={words.before + name + words.after} after={`\u00a0· ${here}`} />;
  if (!press) return <Mild mark="agent" {...words} style={style} />;
  const go = {
    testID: 'work-who',
    press,
    hint: say(titled ? 'goToTitled' : 'goTo', { name }),
  };
  return <Mild mark="talk" {...words} after={`${words.after}\u00a0· ${say('goToShort')}`} go={go} style={style} />;
}

// The one line under what a page is about: who, where it belongs, since when. It never takes a second line.
export function Quiet({ children }: { children: ReactNode }) {
  const { phone } = useScreen();
  return (
    <View
      testID="work-quiet"
      style={{ flexDirection: 'row', alignItems: 'center', gap: phone ? 6 : 8, marginTop: 8, marginLeft: -2 }}
    >
      {children}
    </View>
  );
}

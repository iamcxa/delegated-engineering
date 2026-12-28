import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { useAnswering } from './answering.tsx';
import { whoOf } from './model.ts';
import { Arrow, Press, Words, useScreen } from './parts.tsx';

// A name in a pop-up that a press goes to. It stands in a line of words, so its ground goes beyond them.
export function Way({
  text,
  to,
  onPress,
  testID,
}: {
  text: string;
  to: 'talk' | 'right';
  onPress: () => void;
  testID?: string;
}) {
  const { colors } = useScreen();
  return (
    <Press
      testID={testID}
      reach={10}
      onPress={onPress}
      hover={colors.surface2}
      style={{
        ...({ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, maxWidth: '100%' } as const),
        ...{ marginHorizontal: -6, marginVertical: -2, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
      }}
    >
      <Words as="note" style={{ flexShrink: 1 }}>
        {text}
      </Words>
      {to === 'talk' ? (
        <Icon name="MessageSquare" size={13} color={colors.foregroundMuted} />
      ) : (
        <Arrow to="right" style={{ height: 20 }} />
      )}
    </Press>
  );
}

// An agent by its name: a press goes to its conversation. One that is gone, or that no record names, is plain text that
// says so.
export function Who({ by, gone }: { by: string | null; gone: string }) {
  const { say, work } = useScreen();
  const { openAgent } = useAnswering();
  const name = whoOf(work, by);
  if (!by || !work.boards.people[by]) {
    return (
      <Words as="note" tone="muted">
        {by && name ? [name, say('agentAway')].join(' · ') : gone}
      </Words>
    );
  }
  const text = name ?? say('anAgent');
  if (!openAgent) return <Words as="note">{text}</Words>;
  return <Way testID="work-who" to="talk" text={text} onPress={() => openAgent(by)} />;
}

// The small line under the title of a pop-up, when it holds something he can press.
export function Meta({ children }: { children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14, rowGap: 2 }}>
      {children}
    </View>
  );
}

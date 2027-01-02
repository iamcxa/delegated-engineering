import { useState, type ReactNode } from 'react';
import { Platform, View, type ViewStyle } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import { icons } from './acts.tsx';
import { Press, PageTitle, Words, softGround, useScreen } from './parts.tsx';

type Folds = { open: boolean; turn: (open: boolean) => void; more: string };
const line = { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 24 } as const satisfies ViewStyle;
// The heading of a part that folds: the whole line takes the press, and its word stands with the sign at the end.
function Folding({
  name,
  folds,
  testID,
  children,
}: {
  name: string;
  folds: Folds;
  testID?: string;
  children: ReactNode;
}) {
  const { colors, phone, say } = useScreen();
  const [over, setOver] = useState(false);
  const { open, turn, more } = folds;
  const word = open ? say('sectionLess') : more;
  return (
    <Press
      testID={testID}
      open={open}
      label={`${name}${say('comma')}${word}`}
      onPress={() => turn(!open)}
      onOver={setOver}
      hover="transparent"
      style={{ ...line, minHeight: phone ? 44 : 32, marginVertical: phone ? -8 : -2 }}
    >
      {children}
      <View
        style={{
          ...{ ...line, gap: 4, marginRight: -8, paddingHorizontal: 8, borderRadius: 7 },
          backgroundColor: over ? softGround(colors) : undefined,
        }}
      >
        <Icon name={icons[open ? 'fold' : 'unfold']} size={14} color={colors.foregroundMuted} />
        <Words as="small" tone="soft">
          {word}
        </Words>
      </View>
    </Press>
  );
}

// One part of a page, all with the same heading and the same distance. `count`: how many rows stand under it, those
// folded away among them, and nothing else. `folds`: what a press on the heading does; `more`
// is its word while something of the part does not stand there. `stays`: the heading stays in sight while a long part
// is read, where a browser can do that.
export function Section({
  name,
  count,
  aside,
  folds,
  stays,
  testID,
  children,
}: {
  name: string;
  count?: number | string;
  aside?: ReactNode;
  folds?: Folds;
  stays?: boolean;
  testID?: string;
  children?: ReactNode;
}) {
  const { colors, popped } = useScreen();
  const title = (
    <PageTitle
      testID="work-head"
      level={popped ? 2 : 1}
      style={typeof count === 'string' ? { flexGrow: 1, flexShrink: 1 } : { flex: 1 }}
    >
      {name}
      {count !== undefined && <Words tone="muted" style={{ fontWeight: '400' }}>{`  ${count}`}</Words>}
    </PageTitle>
  );
  const stuck = stays && Platform.OS === 'web' && { position: 'sticky' as 'relative', top: 0, zIndex: 2 };
  return (
    <View testID={`${testID ?? 'work'}-part`} style={{ marginTop: popped ? 24 : 16 }}>
      <View style={{ backgroundColor: colors.surface0, ...stuck }}>
        {folds ? (
          <Folding name={name} folds={folds} testID={testID}>
            {title}
          </Folding>
        ) : (
          <View style={aside ? { ...line, flexWrap: 'wrap', rowGap: 4 } : line}>
            {title}
            {aside}
          </View>
        )}
      </View>
      {children && <View style={{ marginTop: 8 }}>{children}</View>}
    </View>
  );
}

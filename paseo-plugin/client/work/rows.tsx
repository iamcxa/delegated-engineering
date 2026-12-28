import { useState, type ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import type { Question } from '../../shared/work.ts';
import { Arrow, Press, Words, keyOf, useScreen, useSight, type Pop, type Tone } from './parts.tsx';
import { useLeft } from './stack.tsx';

export const rowStyle = {
  flexDirection: 'row',
  gap: 10,
  marginHorizontal: -8,
  paddingHorizontal: 8,
  paddingVertical: 6,
  borderRadius: 8,
} as const satisfies ViewStyle;

// How high a row with one line of title is.
export const rowHeight = 51;

// A part of a small line; what is not there leaves no gap.
export type Bit = string | false | null | undefined | { text: string; tone: Tone };
export function Small({
  bits,
  lines,
  tone: plain = 'muted',
  as = 'small',
}: {
  bits: Bit[];
  lines?: number;
  tone?: Tone;
  as?: 'small' | 'note';
}) {
  const said = bits.flatMap(bit => (bit ? [typeof bit === 'string' ? { text: bit, tone: plain } : bit] : []));
  if (!said.length) return null;
  return (
    <Words as={as} tone={plain} lines={lines}>
      {said.map(({ text, tone }, index) => (
        <Words key={text} as={as} tone={plain}>
          {index > 0 && ' · '}
          <Words as={as} tone={tone}>
            {text}
          </Words>
        </Words>
      ))}
    </Words>
  );
}

// The one row of every list: a title and one small line. A press opens the pop-up, or what `onPress` says.
export function Row({
  title,
  bits = [],
  lead,
  mark,
  trail,
  pop,
  onPress,
  away,
  lit,
  testID,
}: {
  title: string;
  bits?: Bit[];
  lead?: ReactNode;
  // Stands before the small line.
  mark?: ReactNode;
  trail?: ReactNode;
  pop?: Pop;
  onPress?: () => void;
  away?: boolean;
  lit?: ViewStyle | false;
  testID?: string;
}) {
  const { colors, open, wide } = useScreen();
  const left = useLeft();
  const see = useSight(!!pop && left === keyOf(pop));
  const press = onPress ?? (pop && (() => open(pop)));
  const style = [rowStyle, { alignItems: wide ? 'center' : 'flex-start' } as const, lit];
  const body = (
    <>
      {lead}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Words bold lines={wide ? 1 : 2}>
          {title}
        </Words>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {mark}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Small bits={bits} lines={1} />
          </View>
        </View>
      </View>
      {trail}
      {press && <Arrow to={away ? 'away' : 'right'} />}
    </>
  );
  return (
    <View ref={see}>
      {press ? (
        <Press testID={testID} onPress={press} hover={colors.surface2} style={style}>
          {body}
        </Press>
      ) : (
        <View testID={testID} style={style}>
          {body}
        </View>
      )}
    </View>
  );
}

// The row of a question: its own number before its title, in one column wherever questions stand.
export function QuestionRow({
  question,
  ...row
}: { question: Question } & Partial<Omit<Parameters<typeof Row>[0], 'lead' | 'testID'>>) {
  const { id, title, question: text } = question;
  const column = { minWidth: 36, flexShrink: 0, alignSelf: 'flex-start', lineHeight: 21 } as const;
  return (
    <Row
      testID={`work-question-${id}`}
      title={title ?? text ?? id}
      lead={
        <Words as="note" bold tone="muted" style={{ ...column, fontVariant: ['tabular-nums'] }}>
          {id}
        </Words>
      }
      pop={{ kind: 'question', question }}
      {...row}
    />
  );
}

// The one line of a block to all of what it counts; `note` says what of it does not stand above.
export function AllLine({
  text,
  note,
  pop,
  onPress,
  testID,
}: { text: string; note?: string; testID: string } & (
  | { pop: Pop; onPress?: undefined }
  | { pop?: undefined; onPress: () => void }
)) {
  const { colors, open, wide } = useScreen();
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.border, marginTop: 4 }}>
      <Press
        testID={testID}
        onPress={onPress ?? (() => open(pop))}
        hover={colors.surface2}
        style={{ ...rowStyle, paddingVertical: 8, ...(!wide && { flexDirection: 'column', gap: 0 }) }}
      >
        <Words as="note" tone="soft" style={{ flexShrink: note && wide ? 0 : 1 }}>
          {text}
        </Words>
        {note && (
          <Words as="small" tone="muted" lines={wide ? 1 : undefined} style={{ flexShrink: 1, lineHeight: 20 }}>
            {note}
          </Words>
        )}
      </Press>
    </View>
  );
}

export function Group({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <View style={{ marginTop: 14 }}>
      <Words as="small" tone="muted" bold style={{ marginBottom: 2 }}>
        {text}
      </Words>
      {children}
    </View>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <Words tone="muted" style={{ paddingVertical: 12 }}>
      {text}
    </Words>
  );
}

// What is known of a thing, one line for each: its name at the left.
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 3.5 }}>
      <Words as="note" tone="muted" style={{ width: 60 }}>
        {label}
      </Words>
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof children === 'string' ? <Words as="note">{children}</Words> : children}
      </View>
    </View>
  );
}

const foldLine = { paddingVertical: 7, flexDirection: 'row', gap: 6 } as const;
// Something he may want to look up: only its name, until he presses it.
export function Folded({
  label,
  open = false,
  testID,
  children,
}: {
  label: string;
  open?: boolean;
  testID?: string;
  children: ReactNode;
}) {
  const { colors } = useScreen();
  const [shown, setShown] = useState(open);
  return (
    <View style={{ borderTopWidth: 1, borderColor: colors.border }}>
      <Press testID={testID} open={shown} onPress={() => setShown(!shown)} hover="transparent" style={foldLine}>
        <Arrow to={shown ? 'down' : 'right'} style={{ height: 20, marginLeft: -4 }} />
        <Words as="note" tone="soft">
          {label}
        </Words>
      </Press>
      {shown && <View style={{ paddingBottom: 8 }}>{children}</View>}
    </View>
  );
}

export function More({ left, step, show }: { left: number; step: number; show: (count: number) => void }) {
  const { colors, say } = useScreen();
  if (left <= 0) return null;
  return (
    <Press testID="work-more" onPress={() => show(step)} hover={colors.surface2} style={rowStyle}>
      <Words as="note" tone="soft">
        {say('more', { count: Math.min(left, step), left })}
      </Words>
    </Press>
  );
}

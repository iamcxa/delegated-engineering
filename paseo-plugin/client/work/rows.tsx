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
  paddingVertical: 8,
  borderRadius: 9,
} as const satisfies ViewStyle;

// How high a row with one line of title is.
export const rowHeight = 55;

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
  sign,
  mark,
  trail,
  does,
  pop,
  onPress,
  to = 'right',
  lit,
  testID,
}: {
  title: string;
  bits?: Bit[];
  lead?: ReactNode;
  // Stands before the small line.
  sign?: ReactNode;
  // By what the way back finds it, where it opens no pop-up.
  mark?: string;
  trail?: ReactNode;
  // What a press does, where that is not simply to open what the title says.
  does?: string | false;
  pop?: Pop;
  onPress?: () => void;
  // Where a press leads: into the pop-up, or out of the pane.
  to?: 'right' | 'beside' | 'outside';
  lit?: ViewStyle | false;
  testID?: string;
}) {
  const { colors, open, popped, wide } = useScreen();
  const left = useLeft();
  const see = useSight(left !== null && left === (pop ? keyOf(pop) : mark));
  const press = onPress ?? (pop && (() => open(pop)));
  const style = [rowStyle, { alignItems: wide ? 'center' : 'flex-start' } as const, lit];
  const roomy = popped || wide;
  const body = (
    <>
      {lead}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Words tone="soft" lines={popped ? undefined : wide ? 1 : 2} style={{ fontWeight: '500' }}>
          {title}
        </Words>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {sign}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Small bits={roomy ? bits : [does, ...bits]} lines={popped || !wide ? 2 : 1} />
          </View>
        </View>
      </View>
      {trail}
      {roomy && does && (
        <Words as="small" tone="muted">
          {does}
        </Words>
      )}
      {press && <Arrow to={to} />}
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

// The number a thing is known by, in one column wherever such things stand; under it the day of one from an earlier run.
export function Numbered({ id, day }: { id: string; day?: string }) {
  return (
    <View style={{ minWidth: 38, flexShrink: 0, alignSelf: 'flex-start' }}>
      <Words as="note" bold tone="muted" style={{ lineHeight: 21, fontVariant: ['tabular-nums'] }}>
        {id}
      </Words>
      {day && (
        <Words as="small" tone="muted" style={{ fontSize: 11, lineHeight: 14, fontVariant: ['tabular-nums'] }}>
          {day}
        </Words>
      )}
    </View>
  );
}

// The row of a question: its own number before its title.
export function QuestionRow({
  question,
  ...row
}: { question: Question } & Partial<Omit<Parameters<typeof Row>[0], 'lead' | 'testID'>>) {
  const { id, title, question: text } = question;
  return (
    <Row
      testID={`work-question-${id}`}
      title={title ?? text ?? id}
      lead={<Numbered id={id} />}
      pop={{ kind: 'question', question }}
      {...row}
    />
  );
}

// The one line of a block to all of what it counts; `note` says what of it does not stand above. `to`: it shows more in
// its place, or less.
export function AllLine({
  text,
  note,
  to,
  pop,
  onPress,
  testID,
}: { text: string; note?: string; to?: 'down' | 'up'; testID: string } & (
  | { pop: Pop; onPress?: undefined }
  | { pop?: undefined; onPress: () => void }
)) {
  const { colors, open, wide } = useScreen();
  return (
    <Press
      testID={testID}
      onPress={onPress ?? (() => open(pop))}
      hover={colors.surface2}
      style={{ ...rowStyle, gap: to ? 6 : 12, ...(!wide && !to && { flexDirection: 'column', gap: 0 }) }}
    >
      {to && <Arrow to={to} style={{ height: 20 }} />}
      <View style={{ flexDirection: 'row', gap: 8, flexShrink: note && wide ? 0 : 1 }}>
        <Words as="note" tone="soft" style={{ flexShrink: 1 }}>
          {text}
        </Words>
        {!to && <Arrow to="right" style={{ height: 20 }} />}
      </View>
      {note && (
        <Words as="small" tone="muted" lines={wide ? 1 : undefined} style={{ flexShrink: 1, lineHeight: 20 }}>
          {note}
        </Words>
      )}
    </Press>
  );
}

export function Group({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <View style={{ marginTop: 28 }}>
      <Words as="note" bold style={{ marginBottom: 8 }}>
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
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 4 }}>
      <Words as="note" tone="muted" style={{ width: 60 }}>
        {label}
      </Words>
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof children === 'string' ? <Words as="note">{children}</Words> : children}
      </View>
    </View>
  );
}

const foldLine = {
  paddingVertical: 6,
  paddingRight: 8,
  flexDirection: 'row',
  gap: 6,
  alignSelf: 'flex-start',
} as const;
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
  const [shown, setShown] = useState(open);
  return (
    <View>
      <Press testID={testID} open={shown} onPress={() => setShown(!shown)} hover="transparent" style={foldLine}>
        <Arrow to={shown ? 'up' : 'down'} style={{ height: 20, marginLeft: -4 }} />
        <Words as="note" tone="soft">
          {label}
        </Words>
      </Press>
      {shown && <View style={{ paddingBottom: 8, paddingLeft: 18 }}>{children}</View>}
    </View>
  );
}

export function More({ left, step, show }: { left: number; step: number; show: (count: number) => void }) {
  const { say } = useScreen();
  if (left <= 0) return null;
  const text = say('more', { count: Math.min(left, step), left });
  return <AllLine testID="work-more" to="down" text={text} onPress={() => show(step)} />;
}

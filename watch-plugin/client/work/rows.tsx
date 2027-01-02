import type { ReactNode } from 'react';
import { Platform, View, type ViewStyle, type TextStyle } from 'react-native';
import type { Question } from '../../shared/work.ts';
import { Arrow, Press, Words, keyOf, useScreen, useSight, type Pop, type Tone } from './parts.tsx';
import { useLeft } from './stack.tsx';

export const rowStyle = {
  flexDirection: 'row',
  gap: 12,
  marginHorizontal: -8,
  paddingHorizontal: 8,
  paddingVertical: 8,
  borderRadius: 9,
} as const satisfies ViewStyle;

// A part of a small line; what is not there leaves no gap.
export type Bit =
  string | false | null | undefined | { text: string; tone: Tone; bold?: boolean; short?: boolean; icon?: ReactNode };
const together =
  Platform?.OS === 'web' ? ({ wordBreak: 'keep-all', overflowWrap: 'anywhere' } as TextStyle) : undefined;
const partsOf = (bits: Bit[], plain: Tone) =>
  bits.flatMap(bit => (bit ? [typeof bit === 'string' ? { text: bit, tone: plain } : bit] : []));

// Each line starts one separator outside the visible area.
const separator = 14;
export function WrappedBits({ bits }: { bits: Bit[] }) {
  const { width } = useScreen();
  const parts = partsOf(bits, 'muted').flatMap(part => part.text.split(' · ').map(text => ({ ...part, text })));
  if (!parts.length) return null;
  const counts = new Map<string, number>();
  function key(text: string) {
    const count = (counts.get(text) ?? 0) + 1;
    counts.set(text, count);
    return `${count}:${text}`;
  }
  return (
    <View style={{ overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginLeft: -separator }}>
        {parts.map(({ text, tone, bold, short, icon }) => (
          <View
            key={key(text)}
            style={{
              paddingLeft: separator,
              maxWidth: short && (!width || width >= 360) ? '60%' : '100%',
              flexDirection: 'row',
              alignItems: 'center',
            }}
          >
            <View aria-hidden style={{ position: 'absolute', left: 0, width: separator }}>
              <Words as="small" tone="muted" style={{ textAlign: 'center' }}>
                ·
              </Words>
            </View>
            <Words
              as="small"
              tone={tone}
              bold={bold}
              lines={short ? 1 : undefined}
              style={{ flexShrink: 1, marginLeft: icon ? 16 : 0 }}
            >
              {text}
            </Words>
            {icon && <View style={{ position: 'absolute', left: separator }}>{icon}</View>}
          </View>
        ))}
      </View>
    </View>
  );
}

export function Small({
  bits,
  lines,
  wrap,
  tone: plain = 'muted',
  as = 'small',
}: {
  bits: Bit[];
  lines?: number;
  wrap?: boolean;
  tone?: Tone;
  as?: 'small' | 'note' | 'body';
}) {
  const { wide, timeline } = useScreen();
  if (timeline) return <WrappedBits bits={bits} />;
  const said = partsOf(bits, plain);
  if (!said.length) return null;
  return (
    <Words as={as} tone={plain} lines={lines}>
      {said.map(({ text, tone, bold }, index) => (
        <Words key={text} as={as} tone={plain}>
          {index > 0 && ' · '}
          <Words as={as} tone={tone} bold={bold} style={together}>
            {wide || wrap ? text : text.replaceAll(' ', '\u00a0').replaceAll('／', '\u2060／\u2060')}
          </Words>
        </Words>
      ))}
    </Words>
  );
}

// The number a thing is known by, in one column wherever such things stand. Something without one leaves its room.
export const numberWidth = 52;
const column = { width: numberWidth, flexShrink: 0, alignSelf: 'flex-start' } as const;
export function Numeral({
  id,
  tone = 'muted',
  waiting,
  center,
  broad,
}: {
  id: string;
  tone?: Tone;
  waiting?: boolean;
  center?: boolean;
  broad?: boolean;
}) {
  const number = /^[A-Z]\d{1,4}$/.test(id);
  return (
    <Words
      as="note"
      bold
      tone={tone}
      lines={number || broad ? 'clip' : undefined}
      style={{
        ...column,
        ...(broad && { width: 84 }),
        ...(center && { alignSelf: 'center' }),
        ...(waiting && { fontSize: 14 }),
        lineHeight: 21,
        fontVariant: ['tabular-nums'],
      }}
    >
      {id}
    </Words>
  );
}
// What happened has no number: a dot marks its place.
export function Dot() {
  const { colors } = useScreen();
  return (
    <View aria-hidden style={{ ...column, height: 21, justifyContent: 'center' }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.foregroundMuted }} />
    </View>
  );
}

// The name of a thing in its row. `quiet`: nothing about it is his to do now.
export function Name({ quiet, lines, children }: { quiet?: boolean; lines?: number; children: string }) {
  return (
    <Words bold={!quiet} lines={lines} style={quiet && { fontWeight: '500', opacity: 0.72 }}>
      {children}
    </Words>
  );
}

const titleLines = (waiting?: boolean, popped?: boolean) => (waiting || popped ? undefined : 3);
function useRowSight(pop?: Pop, mark?: string) {
  const left = useLeft();
  return useSight(left !== null && left === (pop ? keyOf(pop) : mark));
}
function goesBelow(
  screen: ReturnType<typeof useScreen>,
  lineEnd: 'below' | 'beside' | undefined,
  waiting: boolean | undefined,
  act: ReactNode,
  does: string | false | undefined,
) {
  if (!(act ?? does)) return false;
  if (waiting) return !screen.chinese && (screen.width ?? 390) < 360;
  if (lineEnd) return lineEnd === 'below';
  return !(screen.timeline || screen.popped || screen.wide || screen.phone);
}
export const waitingStyle = { marginHorizontal: 0, paddingLeft: 12, gap: 12 };
function timelineStyle(wide: boolean, action: boolean) {
  return { minHeight: 48, paddingVertical: 5, paddingRight: action ? 76 : wide ? 92 : 76 };
}
function goEnd(
  press: unknown,
  beside: ReactNode,
  does: string | false | undefined,
  to: 'right' | 'beside' | 'outside' | false,
) {
  return !!press && !beside && to && <Goes does={does} to={to} />;
}
function End({ reason, children }: { reason: ReactNode; children: ReactNode }) {
  const { timeline } = useScreen();
  return (
    <View
      style={timeline ? { position: 'absolute', right: 8, top: 31 } : { alignSelf: reason ? 'flex-start' : 'center' }}
    >
      {children}
    </View>
  );
}

function rowStyles(
  { wide, timeline, latestInset }: ReturnType<typeof useScreen>,
  action: boolean,
  full: boolean | undefined,
  lit: ViewStyle | false | undefined,
  beside: ReactNode,
) {
  return [
    rowStyle,
    timeline && timelineStyle(wide, action),
    latestInset !== undefined && { minHeight: 53, paddingRight: action ? latestInset + 8 : 8 },
    full && waitingStyle,
    full && { paddingRight: 12, paddingVertical: 10, borderRadius: 8 },
    lit,
    !!beside && { flex: 1, minWidth: 0, marginRight: 0 },
  ];
}

// The one row of every list: the number, the name of the thing itself, a small line with its state, who and when, and at
// the right end one thing to do. A press opens the pop-up, or does what `onPress` says.
export function Row({
  card,
  right,
  children,
  lineEnd,
  id,
  tone,
  waiting,
  quiet,
  title,
  reason,
  bits = [],
  under = [],
  lead,
  sign,
  mark,
  act,
  beside,
  does,
  pop,
  onPress,
  to = 'right',
  lit,
  testID,
}: {
  id?: string;
  card?: boolean;
  right?: ReactNode;
  children?: ReactNode;
  lineEnd?: 'below' | 'beside';
  // The colour of the number.
  tone?: Tone;
  waiting?: boolean;
  quiet?: boolean;
  title: string;
  reason?: ReactNode;
  bits?: Bit[];
  // One line each, under the small one.
  under?: (string | false | null | undefined)[];
  // In the place of a number.
  lead?: ReactNode;
  // Stands before the small line.
  sign?: ReactNode;
  // By what the way back finds it, where it opens no pop-up.
  mark?: string;
  // The thing to do, where that is not simply to open what the title says.
  act?: ReactNode;
  // A button of its own at the right end, in the place of the arrow.
  beside?: ReactNode;
  // The same in words, for what opens elsewhere.
  does?: string | false;
  pop?: Pop;
  onPress?: () => void;
  // Where a press leads: into the pop-up, or out of the pane.
  to?: 'right' | 'beside' | 'outside' | false;
  lit?: ViewStyle | false;
  testID?: string;
}) {
  const screen = useScreen();
  const { open, popped } = screen;
  const see = useRowSight(pop, mark);
  const press = onPress ?? (pop && (() => open(pop)));
  const end = card ? null : act || goEnd(press, beside, does, to);
  const full = waiting || card;
  // Words at the end take the room of the title in a narrow pane, so they stand under it there.
  const below = goesBelow(screen, lineEnd, waiting, act, does);

  const action = Boolean(does || beside);
  const body = (
    <>
      {lead ?? (id !== undefined && <Numeral waiting={full} id={id} tone={tone} />)}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Title
          inset={!action ? screen.latestInset : undefined}
          right={right}
          quiet={quiet}
          lines={titleLines(full, popped)}
          title={title}
        />
        {reason}
        <Detail waiting={waiting} action={below && end}>
          <Lines wrapped={full} bits={bits} sign={sign} under={under} full={waiting || !!reason} extend={!action} />
        </Detail>
        <Below act={card && act}>{children}</Below>
      </View>
      {!below && end && <End reason={reason}>{end}</End>}
    </>
  );
  return (
    <View ref={see} style={beside ? { flexDirection: 'row', alignItems: 'center' } : undefined}>
      <Ground testID={testID} press={press} style={rowStyles(screen, action, full, lit, beside)}>
        {body}
      </Ground>
      <Beside>{beside}</Beside>
    </View>
  );
}
function Below({ children, act }: { children: ReactNode; act: ReactNode }) {
  if (!act) return children;
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 12,
        rowGap: 6,
        marginTop: 8,
      }}
    >
      <View style={{ flexBasis: 150, flexGrow: 1, flexShrink: 1 }}>{children}</View>
      <View style={{ marginLeft: 'auto', maxWidth: '100%' }}>{act}</View>
    </View>
  );
}
function Title({
  inset,
  title,
  quiet,
  lines,
  right,
}: {
  title: string;
  quiet?: boolean;
  lines?: number;
  right?: ReactNode;
  inset?: number;
}) {
  const name = (
    <Name quiet={quiet} lines={lines}>
      {title}
    </Name>
  );
  if (inset) return <View style={{ paddingRight: inset }}>{name}</View>;
  if (!right) return name;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
      <View style={{ flex: 1 }}>{name}</View>
      {right}
    </View>
  );
}
function Detail({ waiting, action, children }: { waiting?: boolean; action: ReactNode; children: ReactNode }) {
  if (!action) return children;
  return (
    <>
      {children}
      <View style={{ alignSelf: waiting ? 'flex-end' : 'flex-start', marginTop: 4 }}>{action}</View>
    </>
  );
}

function Beside({ children }: { children: ReactNode }) {
  const { timeline } = useScreen();
  if (!children || !timeline) return children;
  return <View style={{ position: 'absolute', top: 23, right: -6 }}>{children}</View>;
}
function Ground({
  testID,
  press,
  style,
  children,
}: {
  testID?: string;
  press?: () => void;
  style: (ViewStyle | false | undefined)[];
  children: ReactNode;
}) {
  const { colors } = useScreen();
  if (!press) {
    return (
      <View testID={testID} style={style}>
        {children}
      </View>
    );
  }
  return (
    <Press testID={testID} onPress={press} hover={colors.surface2} style={style}>
      {children}
    </Press>
  );
}
// The small lines under the title of a row.
function Lines({
  wrapped,
  bits,
  sign,
  under,
  full,
  extend,
}: {
  wrapped?: boolean;
  full: boolean;
  extend?: boolean;
  bits: Bit[];
  sign?: ReactNode;
  under: (string | false | null | undefined)[];
}) {
  const { popped, timeline, latestInset } = useScreen();
  const lines = popped && timeline ? 2 : 1;
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 6, paddingRight: timeline && (!extend || latestInset) ? 20 : 0 }}>
        {sign && <View style={{ height: 18, justifyContent: 'center' }}>{sign}</View>}
        <View style={{ flex: 1, minWidth: 0 }}>
          {wrapped ? <WrappedBits bits={bits} /> : <Small bits={bits} wrap={full} lines={full ? undefined : 2} />}
        </View>
      </View>
      {under.map(
        text =>
          text && (
            <View key={text} style={timeline && extend && !latestInset ? { marginRight: -68 } : undefined}>
              {timeline && text.includes(' · ') ? (
                <WrappedBits bits={[{ text, tone: 'soft' }]} />
              ) : (
                <Words as="small" tone={timeline ? 'soft' : 'muted'} lines={lines}>
                  {text}
                </Words>
              )}
            </View>
          ),
      )}
    </>
  );
}
function Goes({ does, to }: { does?: string | false; to: 'right' | 'beside' | 'outside' }) {
  if (!does) return <Arrow to={to} />;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Arrow to={to} />
      <Words as="small" tone="soft">
        {does}
      </Words>
    </View>
  );
}

// The row of a question: its own number before its title.
export function QuestionRow({
  question,
  ...row
}: { question: Question } & Pick<
  Parameters<typeof Row>[0],
  'tone' | 'quiet' | 'waiting' | 'bits' | 'under' | 'act' | 'pop'
>) {
  const { id, title, question: text } = question;
  return (
    <Row
      testID={`work-question-${id}`}
      id={id}
      title={title ?? text ?? id}
      pop={{ kind: 'question', question, fromWaiting: row.waiting }}
      {...row}
    />
  );
}

export function AllLine({ text, onPress, testID }: { text: string; testID: string; onPress: () => void }) {
  const { colors } = useScreen();
  return (
    <Press
      testID={testID}
      onPress={onPress}
      hover={colors.surface2}
      style={{ ...rowStyle, gap: 6, alignSelf: 'flex-start' }}
    >
      <Arrow to="down" style={{ height: 20 }} />
      <Words as="note" tone="soft" style={{ flexShrink: 1 }}>
        {text}
      </Words>
    </Press>
  );
}

export function Group({ text, children, gap = 28 }: { text: string; children?: ReactNode; gap?: number }) {
  return (
    <View style={{ marginTop: gap }}>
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
      <Words as="small" tone="muted" style={{ width: 60, marginTop: 1.5 }}>
        {label}
      </Words>
      <View style={{ flex: 1, minWidth: 0 }}>
        {typeof children === 'string' ? <Words>{children}</Words> : children}
      </View>
    </View>
  );
}

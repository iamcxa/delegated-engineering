import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Image,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar,
  TurboModuleRegistry,
  View,
  type ViewStyle,
} from 'react-native';
import { Icon, Modal as HostModal } from '@getpaseo/plugin/client/ui';
import type { Question } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { fileName, useFiles } from './files.tsx';
import { HintSurface } from './hints.tsx';
import { usePicture, type Picture, type Shown } from './one-picture.ts';
import { Words, his, useScreen } from './parts.tsx';
import { beginning, canNear, drawnAt, scaleOf, turned, type Size, type Spot, type View as Place } from './zoom.ts';

type Props = { question: Question; pictures: Picture[]; at: number; turn: (at: number | null) => void };
const fill = { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 } as const;
const nowhere: Size = { width: 0, height: 0 };

// Which part of the picture he sees, and how near.
function usePlace({ pictures, at }: Props) {
  const { phone } = useScreen();
  const [room, setRoom] = useState(nowhere);
  const [kept, setKept] = useState<Place & { at: number }>();
  const { size } = pictures[at];
  const place = kept?.at === at ? kept : beginning(size, room, phone);
  const put = (next: Place) => setKept({ ...next, at });
  return {
    ...{ room, setRoom, place, phone, size },
    drawn: drawnAt(size, room, place, phone),
    more: canNear(size, room, place.near, phone),
    go: (near: number, spot?: Spot) => put(turned(size, room, place, near, phone, spot)),
    move: (spot: Spot) => put({ near: place.near, ...spot }),
  };
}
type Seen = ReturnType<typeof usePlace>;

const isWeb = Platform.OS === 'web';
// Paseo's desktop app on a Mac draws the buttons of its window over the upper left corner of whatever stands there.
const besideWindowButtons = (agent = '') => (/Electron/.test(agent) && /Mac OS|Macintosh/.test(agent) ? 62 : 10);
// What only a browser knows, and the types of React Native do not name.
const onWeb = (props: object) => (isWeb ? props : {}) as object;

// The picture. A press brings that spot nearer, and the next one shows all of it again; nearer, it is dragged.
function Stage({ seen, name, shown }: { seen: Seen; name: string; shown: Shown }) {
  const { colors, say } = useScreen();
  const { drawn, room, place, size } = seen;
  const ready = !!shown.source && !shown.bad;
  const stage = useRef<View>(null);
  const [held, setHeld] = useState(false);
  const press = (page: Spot) =>
    stage.current?.measureInWindow((x, y) => {
      const spot = { x: page.x - x, y: page.y - y };
      const on = { x: spot.x + drawn.x, y: spot.y + drawn.y };
      if (on.x < 0 || on.y < 0 || on.x > drawn.width || on.y > drawn.height) return;
      if (place.near) seen.go(0);
      else if (seen.more) seen.go(1, spot);
    });
  const now = { drawn, press, move: ready && place.near ? seen.move : undefined, ready };
  const live = useRef(now);
  live.current = now;
  const drag = useMemo(() => {
    const from = { x: 0, y: 0 };
    const far = ({ dx, dy }: { dx: number; dy: number }) => Math.abs(dx) + Math.abs(dy) > 5;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => live.current.ready,
      onPanResponderGrant: () => {
        Object.assign(from, { x: live.current.drawn.x, y: live.current.drawn.y });
      },
      onPanResponderMove: (_, way) => {
        if (!far(way) || !live.current.move) return;
        setHeld(true);
        live.current.move({ x: from.x - way.dx, y: from.y - way.dy });
      },
      onPanResponderRelease: ({ nativeEvent }, way) => {
        setHeld(false);
        if (!far(way)) live.current.press({ x: nativeEvent.pageX, y: nativeEvent.pageY });
      },
      onPanResponderTerminate: () => setHeld(false),
    });
  }, []);
  const roll = ({ nativeEvent }: { nativeEvent: { deltaX: number; deltaY: number } }) =>
    now.move?.({ x: drawn.x + nativeEvent.deltaX, y: drawn.y + nativeEvent.deltaY });
  const cursor = place.near ? (held ? 'grabbing' : 'grab') : seen.more ? 'zoom-in' : 'default';
  const whole = scaleOf(size, room, 0, seen.phone);
  const box = { width: size.width * whole, height: size.height * whole };
  return (
    <View
      ref={stage}
      testID="work-picture-stage"
      aria-busy={!shown.source && !shown.bad}
      onLayout={({ nativeEvent: { layout } }) => seen.setRoom({ width: layout.width, height: layout.height })}
      {...drag.panHandlers}
      {...onWeb({ onWheel: roll })}
      style={[{ flex: 1, minHeight: 0, overflow: 'hidden' }, onWeb({ touchAction: 'none', userSelect: 'none' })]}
    >
      {ready ? (
        <Image
          testID="work-picture-drawn"
          source={shown.source}
          accessibilityLabel={name}
          onError={shown.spoil}
          style={[
            { position: 'absolute', left: -drawn.x, top: -drawn.y, width: drawn.width, height: drawn.height },
            onWeb({ cursor }),
          ]}
        />
      ) : (
        <View style={{ ...fill, alignItems: 'center', justifyContent: 'center' }}>
          <View
            style={{
              ...box,
              ...{ minWidth: shown.bad ? 200 : 0, minHeight: shown.bad ? 90 : 0, gap: 6, borderRadius: 6 },
              ...{ alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2 },
            }}
          >
            {shown.bad && (
              <>
                <Icon name="ImageOff" size={28} color={colors.foregroundMuted} />
                <Words testID="work-picture-bad">{say('pictureCannot')}</Words>
              </>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

// Where he is in a picture that is drawn nearer than all of it.
function SmallMap({ seen: { drawn, room }, source }: { seen: Seen; source: { uri: string } }) {
  const { colors } = useScreen();
  const share = (part: number, all: number): `${number}%` => `${Math.min(100, (part / all) * 100)}%`;
  return (
    <View
      aria-hidden
      testID="work-picture-map"
      style={{
        ...{ width: 64, height: 40, borderRadius: 3, overflow: 'hidden', flexShrink: 0 },
        boxShadow: `0 0 0 1px ${colors.foregroundMuted}`,
      }}
    >
      <Image source={source} resizeMode="stretch" style={{ width: '100%', height: '100%', opacity: 0.55 }} />
      <View
        style={{
          ...{ position: 'absolute', borderWidth: 2, borderColor: his.fill, borderRadius: 2 },
          ...{ left: share(Math.max(0, drawn.x), drawn.width), top: share(Math.max(0, drawn.y), drawn.height) },
          ...{ width: share(room.width, drawn.width), height: share(room.height, drawn.height) },
        }}
      />
    </View>
  );
}

function Name({ pictures, at, style }: Props & { style?: ViewStyle }) {
  return (
    <View style={{ flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, ...style }}>
      {pictures.length > 1 && (
        <Words as="note" bold style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}>
          {`${at + 1} / ${pictures.length}`}
        </Words>
      )}
      <Words testID="work-picture-name" as="note" lines={1} style={{ flexShrink: 1 }}>
        {fileName(pictures[at].file)}
      </Words>
    </View>
  );
}

// On a phone they stand apart by the same distance.
function Group({ children }: { children: ReactNode }) {
  const { phone } = useScreen();
  return phone ? children : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>{children}</View>;
}
// Which picture, how near, and where else to look at it.
function Controls({ question, pictures, at, turn, seen, ready }: Props & { seen: Seen; ready: boolean }) {
  const { say } = useScreen();
  const { openFile } = useFiles();
  const nameAt = (index: number) => pictures[index] && fileName(pictures[index].file);
  const [before, after] = [nameAt(at - 1), nameAt(at + 1)];
  const { place, more, go } = seen;
  const nearer = ready ? (more ? 'pictureNear' : 'pictureNearest') : 'pictureNone';
  return (
    <>
      {pictures.length > 1 && (
        <Group>
          <IconButton
            alone
            act="previous"
            testID="work-picture-before"
            word={before === undefined ? say('pictureFirst') : say('pictureBefore', { name: before })}
            short={say('pictureBeforeShort')}
            off={before === undefined}
            onPress={() => turn(at - 1)}
          />
          <IconButton
            alone
            act="next"
            testID="work-picture-after"
            word={after === undefined ? say('pictureLast') : say('pictureAfter', { name: after })}
            short={say('pictureAfterShort')}
            off={after === undefined}
            onPress={() => turn(at + 1)}
          />
        </Group>
      )}
      <Group>
        <IconButton
          alone
          act="near"
          testID="work-picture-near"
          word={say(nearer)}
          short={say('pictureNearShort')}
          off={!ready || !more}
          onPress={() => go(place.near + 1)}
        />
        <IconButton
          alone
          act="whole"
          testID="work-picture-whole"
          word={say(ready && place.near ? 'pictureWhole' : ready ? 'pictureIsWhole' : 'pictureNone')}
          short={say('pictureWholeShort')}
          off={!ready || !place.near}
          onPress={() => go(0)}
        />
      </Group>
      <IconButton
        act="beside"
        testID="work-picture-tab"
        word={say('pictureTab')}
        short={say('pictureTabShort')}
        onPress={() => openFile(pictures[at].file, question.key)}
      />
    </>
  );
}

type Part = { parentElement: Part | null; children: ArrayLike<Part>; style: { display: string } } & {
  closest: (selector: string) => Part | null;
};
// The bar of Paseo's own pop-up lies under the picture, where the keyboard would still find its cross.
function clear(own: Part, around: Part) {
  for (let part = own; part !== around && part.parentElement; part = part.parentElement)
    for (const other of Array.from(part.parentElement.children)) if (other !== part) other.style.display = 'none';
}
function useNoBar(inPopUp: boolean) {
  const layer = useRef<View>(null);
  useEffect(() => {
    const own = isWeb && inPopUp ? (layer.current as unknown as Part | null) : null;
    const around = own?.closest('[role="dialog"]');
    if (own && around) clear(own, around);
  }, [inPopUp]);
  return layer;
}

const keys: Record<string, 'before' | 'after' | 'near' | 'whole'> = {
  ArrowLeft: 'before',
  ArrowRight: 'after',
  ...{ '+': 'near', '=': 'near', '-': 'whole', '0': 'whole' },
};
type KeyPress = { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; preventDefault: () => void };

type SafeArea = {
  getConstants(): { initialWindowMetrics?: { insets: { top: number; bottom: number; left: number; right: number } } };
};

// The host loads the native safe-area module but does not export its React provider to plugins.
function systemInsets() {
  try {
    return TurboModuleRegistry?.get<SafeArea>('RNCSafeAreaContext')?.getConstants()?.initialWindowMetrics?.insets;
  } catch {
    return undefined;
  }
}

function phoneArea() {
  if (Platform.OS !== 'android') return { flex: 1 };
  const insets = systemInsets();
  return {
    flex: 1,
    paddingTop: Math.max(StatusBar.currentHeight ?? 0, insets?.top ?? 0),
    paddingBottom: insets?.bottom ?? 48,
    paddingLeft: insets?.left,
    paddingRight: insets?.right,
  };
}

function Layer(props: Props) {
  const { colors, phone, say } = useScreen();
  const { question, pictures, at, turn } = props;
  const seen = usePlace(props);
  const shown = usePicture(question, pictures[at].index);
  const ready = !!shown.source && !shown.bad;
  const layer = useNoBar(!phone);
  const press = (event: KeyPress) => {
    const does = keys[event.key];
    if (!does || event.metaKey || event.ctrlKey || event.altKey) return;
    event.preventDefault();
    const { near } = seen.place;
    if (does === 'before' && at > 0) turn(at - 1);
    if (does === 'after' && at < pictures.length - 1) turn(at + 1);
    if (does === 'near' && ready && seen.more) seen.go(near + 1);
    if (does === 'whole' && ready && near) seen.go(0);
  };
  const cross = (
    <IconButton
      alone
      act="close"
      testID="work-picture-close"
      word={say('close')}
      short={say('close')}
      onPress={() => turn(null)}
      first
    />
  );
  const controls = <Controls {...props} seen={seen} ready={ready} />;
  const stage = <Stage seen={seen} shown={shown} name={fileName(pictures[at].file)} />;
  const bar = { flexShrink: 0, flexDirection: 'row', alignItems: 'center' } as const;
  return (
    <View
      ref={layer}
      testID="work-picture-large"
      // The desktop app moves its window by the strip at the top, which would take every press there but for this mark.
      {...onWeb({ tabIndex: -1, onKeyDown: press, dataSet: { windowNoDrag: '' } })}
      style={[
        phone ? { flex: 1 } : { ...fill, ...onWeb({ position: 'fixed' }), zIndex: 50 },
        { backgroundColor: phone ? colors.surface0 : 'rgba(0,0,0,0.72)', padding: phone ? 0 : 16 },
        onWeb({ outlineStyle: 'none' }),
      ]}
    >
      {!phone && (
        <Pressable
          testID="work-picture-outside"
          aria-hidden
          tabIndex={-1}
          onPress={() => turn(null)}
          style={{ ...fill, ...onWeb({ cursor: 'default' }) }}
        />
      )}
      <HintSurface
        style={{
          ...{ flex: 1, backgroundColor: colors.surface0, overflow: 'hidden' },
          ...(!phone && { borderRadius: 12, boxShadow: `0 0 0 1px ${colors.border}, 0 20px 60px rgba(0,0,0,0.5)` }),
        }}
      >
        {phone ? (
          <SafeAreaView style={phoneArea()}>
            <View style={{ ...bar, height: 52, gap: 10, paddingLeft: 12, paddingRight: 6 }}>
              {ready && shown.source && seen.place.near > 0 && <SmallMap seen={seen} source={shown.source} />}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Name {...props} />
              </View>
              {cross}
            </View>
            {stage}
            <View
              style={{
                ...{ ...bar, height: 60, justifyContent: 'space-evenly' },
                ...{ borderTopWidth: 1, borderColor: colors.border },
              }}
            >
              {controls}
            </View>
          </SafeAreaView>
        ) : (
          <>
            <View style={{ ...bar, height: 42, columnGap: 24, paddingHorizontal: 6 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Name {...props} style={{ marginLeft: besideWindowButtons(globalThis.navigator?.userAgent) }} />
              </View>
              <View style={{ ...bar, columnGap: 24 }}>{controls}</View>
              <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-end' }}>{cross}</View>
            </View>
            {stage}
          </>
        )}
      </HintSurface>
    </View>
  );
}

// One picture over nearly the whole window, above the question and without touching it. In a wide window it is a pop-up
// of Paseo's, whose keys and focus Paseo then gives to it; Paseo's sheet on a phone would keep it out of sight.
export function LargePicture(props: Props) {
  const { phone, say } = useScreen();
  const { pictures, at, turn } = props;
  const name = fileName(pictures[at].file);
  const title = pictures.length > 1 ? say('pictureAt', { name, at: at + 1, all: pictures.length }) : name;
  const inner = <Layer {...props} />;
  const shut = () => turn(null);
  return phone ? (
    <Modal
      visible
      transparent
      animationType="none"
      onRequestClose={shut}
      {...(Platform.OS === 'android' && { statusBarTranslucent: true, navigationBarTranslucent: true })}
    >
      {inner}
    </Modal>
  ) : (
    <HostModal title={title} open onOpenChange={next => next || shut()}>
      <HostModal.Content scrollable={false}>{inner}</HostModal.Content>
    </HostModal>
  );
}

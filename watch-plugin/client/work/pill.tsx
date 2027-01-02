import { mountEnd } from './reveal.ts';
import { useRef, useLayoutEffect, type ReactNode } from 'react';
import { Platform, Pressable, Text, View, useWindowDimensions, type TextStyle } from 'react-native';
import { Icon } from '@getpaseo/plugin/client/ui';
import {
  useAgent,
  useTranslation,
  type PluginClientContext,
  type PluginWorkspacePanelProps,
} from '@getpaseo/plugin/client';
import { boxOf, idIn, type Given } from '../../shared/answer.ts';
import type { Work } from '../../shared/work.ts';
import { icons } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { useCalm } from './calm.ts';
import { jumps, useNew } from './calling.tsx';
import { useEnd } from './counting.tsx';
import { Drain } from './drain.tsx';
import { uiFont } from './font.ts';
import { ForCard, Footer } from './question-card.tsx';
import { Held } from './held.tsx';
import { nameOf } from './model.ts';
import { useNeedIn, useNeeding } from './needing.tsx';
import { makerOf } from './open-agent.ts';
import { faded, his, useScreen, type Screen } from './parts.tsx';
import { pillOf, type Pill, type To, type Waits } from './pill-says.ts';
import { usePieces } from './pieces.ts';
import { holdsWork, useFilterOff, useWork } from './reading.ts';
import { useStack } from './stack.tsx';
import { useStopped } from './stopped.ts';
import { useStoppedName, useReveal } from './stuck.tsx';
import { placeOf, type Piece } from './view.ts';
import { arrivalOf, useAsked, useRound } from './waiting-list.tsx';
import { lineOf, whoseOf } from './whose.ts';
import { isChinese, sayIn, words } from './words.ts';

type Props = Pick<PluginWorkspacePanelProps, 'theme' | 'host' | 'layout' | 'workspaceId'> &
  Partial<Pick<PluginWorkspacePanelProps, 'navigation'>> & { agentId: string };

const asWork = ({ unit }: Piece) => ({
  id: unit.id,
  number: unit.kind === 'lone' ? unit.row.id : undefined,
  name: nameOf(unit.row),
});
const idOf = (given: Given) => idIn(boxOf(given), given);
const restId = ({ question, rest }: ReturnType<typeof useRound>['putting'][number]) =>
  `later ${boxOf(question)} ${rest.until} ${rest.due}`;
// The same rows as the pane, including the conversation he has open.
function useWaits(footer: boolean) {
  const { conversation } = useScreen();
  const round = useRound();
  const { asks } = useAsked();
  const { held, here, resting } = useAnswering();
  const needing = useNeeding();
  const inNeed = useNeedIn();
  const nameOfStopped = useStoppedName();
  const all = usePieces();
  const { agents, pieces } = all.blocks;
  const [first] = agents;
  const [piece] = pieces;
  const target =
    first?.helpers && first.parent?.id ? { ...first, id: first.parent.id, name: first.parent.name } : first;
  const agent = target && {
    id: target.id,
    name: nameOfStopped(target),
    why: target.why,
    helpers: target.helpers,
    here: conversation === target.id,
  };
  const asked = (rows: typeof round.waits) =>
    rows
      .filter(({ key }) => asks.has(key))
      .map(row => ({ id: row.id, key: row.key, title: row.title ?? '', arrival: arrivalOf(row, resting.of(row)) }));
  const undo = round.putting.find(({ question, rest }) =>
    resting.here.some(row => boxOf(row) === boxOf(question) && row.until === rest.until && row.due === rest.due),
  );
  const [taking] = here.flatMap(row =>
    held
      .filter(given => (!footer || !given.kind) && boxOf(given) === boxOf(row))
      .map(given => ({ id: row.id, action: idOf(given) })),
  );
  const needs = all.his.flatMap(piece => {
    const found = piece.state === 'needs' && inNeed(piece);
    if (!found || (found.away && !needing.of(found.need))) return [];
    const told = needing.of(found.need)?.state === 'held';
    return told || needing.mayTell(found.need) ? [{ ...asWork(piece), told, found }] : [];
  });
  const waits: Waits = {
    blocks: { pieces: pieces.length, stops: agents.length, agent, work: piece && asWork(piece) },
    questions: { mine: asked(round.waits), others: asked(round.others) },
    takes: taking ?? (undo && { id: undo.question.id, action: restId(undo) }),
    needs,
  };
  return { waits, needs };
}

// How long he can take back what the pill offers to; nothing where it offers something else.
function useLeft() {
  const answering = useAnswering();
  const { putting } = useRound();
  const needing = useNeeding();
  return ({ kind, id }: To, needs: ReturnType<typeof useWaits>['needs']) => {
    if (kind !== 'back') return undefined;
    const given = answering.held.find(row => idOf(row) === id);
    if (given) return answering.leftOf(given.due);
    const later = putting.find(row => restId(row) === id);
    if (later?.rest.due) return answering.resting.left(later.rest.due);
    const need = needs.find(row => row.id === id)?.found.need;
    const told = need && needing.of(need);
    return told && needing.leftOf(told.due);
  };
}

function usePress() {
  const { open } = useScreen();
  const { waits, others, putting } = useRound();
  const { held, openAgent, takeBack, resting } = useAnswering();
  const { of, takeBack: untell, tell } = useNeeding();
  return (to: To, needs: ReturnType<typeof useWaits>['needs']) => {
    const { id } = to;
    const need = needs.find(row => row.id === id)?.found;
    const back = () => {
      const given = held.find(row => idOf(row) === id);
      const told = need && of(need.need);
      const later = putting.find(row => restId(row) === id);
      if (given) takeBack(given);
      else if (later) void resting.end(later.question, later.rest.until, later.rest.due);
      else if (told) untell(told.id);
    };
    const ways: Record<To['kind'], () => void> = {
      agent: () => openAgent?.(id),
      work: () => open({ kind: 'work', id }),
      question: () => {
        const question = [...waits, ...others].find(({ key }) => key === id);
        if (question) open({ kind: 'question', question });
      },
      ask: () => need && tell(need.need, need.said),
      back,
    };
    ways[to.kind]();
  };
}

const text = { ...uiFont, fontSize: 13, lineHeight: 20 } as const satisfies TextStyle;
// The number of the questions, or the sign of what a press does, on his colour.
function Disc({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  const calm = useCalm();
  const round = { minWidth: 20, height: 20, paddingHorizontal: 5, marginLeft: -4, borderRadius: 10 } as const;
  return (
    <View
      testID="pill-disc"
      style={[
        { ...round, alignItems: 'center', justifyContent: 'center', backgroundColor: his.fill },
        fresh && !calm && jumps,
      ]}
    >
      {children}
    </View>
  );
}
// The part of the pill that says what a press does. While that is to take back, its ground runs down.
function Does({ left, children }: { left: number; children: ReactNode }) {
  const { colors } = useScreen();
  const { until } = useEnd({ left, grows: true });
  const ground = { overflow: 'hidden', borderRadius: 8, paddingHorizontal: 8, marginHorizontal: -8 } as const;
  return (
    <View style={{ ...ground, flexShrink: 0, paddingVertical: 2, backgroundColor: colors.surface2 }}>
      <Drain until={until} />
      {children}
    </View>
  );
}
function Sign({ sign, count, danger, fresh }: Pick<Pill, 'sign' | 'count'> & { danger: string; fresh: boolean }) {
  if (sign === 'permission' || sign === 'officer' || sign === 'error')
    return <Icon name={sign === 'error' ? 'TriangleAlert' : 'Hand'} size={16} color={his.fill} />;
  if (sign === 'stuck') return <Icon name="TriangleAlert" size={16} color={danger} />;
  if (sign === 'count' && !count) return null;
  return (
    <Disc fresh={fresh}>
      {sign === 'count' ? (
        <Text style={{ ...text, fontWeight: '600', color: his.on, fontVariant: ['tabular-nums'] }}>{count}</Text>
      ) : (
        <Icon name={icons[sign === 'ask' ? 'askMe' : 'undo']} size={12} color={his.on} />
      )}
    </Disc>
  );
}
type Named = { setAttribute?: (name: string, value: string) => void };
function Face({ footer }: { footer: boolean }) {
  const { colors, phone, say } = useScreen();
  const { width } = useWindowDimensions();
  const { waits, needs } = useWaits(footer);
  const press = usePress();
  const { visit, hint } = useReveal();
  const leftOf = useLeft();
  const { mine, others } = waits.questions;
  const fresh = useNew([...mine, ...others].map(({ key, arrival }) => arrival ?? key)).length > 0;
  const { notice, lost } = useAnswering().resting;
  const pill = pillOf(say, waits);
  const failure = notice && (
    <Text accessibilityRole="alert" style={{ ...text, color: colors.statusDanger, maxWidth: width - 32 }}>
      {say(notice, { id: lost?.id ?? '' })}
    </Text>
  );
  if (!pill) return failure ?? null;
  const { count, does, says, sign, to, whole } = pill;
  const words = { ...text, color: colors.foreground };
  const left = leftOf(to, needs);
  const what = (
    <Text testID="work-pill-does" style={{ ...words, fontWeight: '600', flexShrink: 0 }}>
      {does}
    </Text>
  );
  const button = (
    <Pressable
      ref={view => {
        // The whole of it under the pointer, as a browser window shows it.
        if (Platform.OS === 'web') (view as Named | null)?.setAttribute?.('title', whole);
      }}
      testID="work-pill"
      accessibilityRole="button"
      accessibilityLabel={whole}
      onPress={() => visit(to.id, sign === 'permission', () => press(to, needs))}
      style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({
        ...{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32, borderRadius: 16, borderWidth: 1 },
        ...{ paddingHorizontal: 12, paddingVertical: phone ? 6 : 0, borderColor: colors.border },
        // The row of the pills has no width of its own on a phone, so the words get theirs here.
        maxWidth: phone ? width - 32 : undefined,
        backgroundColor: hovered ? colors.surface2 : colors.surface1,
      })}
    >
      <Sign sign={sign} fresh={fresh} count={count} danger={colors.statusDanger} />
      <Text numberOfLines={phone ? 2 : 1} style={{ ...words, flexShrink: 1 }}>
        {says.map((part, at) =>
          typeof part === 'number' ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one sentence
            <Text key={at} style={{ fontWeight: '600' }}>
              {part}
            </Text>
          ) : (
            part
          ),
        )}
      </Text>
      <View
        style={{
          ...{ width: 1, height: 20 },
          // A part with a ground of its own needs no line before it.
          backgroundColor: left === undefined ? faded(colors.foregroundMuted, '66') : undefined,
        }}
      />
      {left === undefined ? (
        what
      ) : (
        <Does key={to.id} left={left}>
          {what}
        </Does>
      )}
    </Pressable>
  );
  const below = sign === 'permission' && hint(to.id);
  return failure || below ? (
    <View style={{ alignItems: 'flex-start' }}>
      {failure}
      {below && <Text style={words}>{below}</Text>}
      {button}
    </View>
  ) : (
    button
  );
}

// On a phone the pane lies over the conversation, and Paseo puts it away only once its workspace is on the screen.
function hidden(layout: ReturnType<PluginClientContext['workspaceLayout']>, tries = 15) {
  if (layout.get().explorer.visible) layout.explorer.hide();
  if (tries) setTimeout(() => hidden(layout, tries - 1), 100);
}
// Opens the conversation of an agent where Paseo gives a pill no way of its own to that (before 0.23): its tab in the
// workspace it is in; into another workspace our own pane leads.
function goingTo(client: PluginClientContext, from: string, phone: boolean) {
  return (agentId: string, workspaceId = from) => {
    const layout = client.workspaceLayout(workspaceId);
    const far = workspaceId !== from;
    if (far) client.openPanel('work', { workspaceId, location: 'explorer' });
    layout.open({ panelId: 'paseo/agent', params: { agentId } });
    if (far && phone) hidden(layout);
  };
}

const still = { current: false };
function Loaded({
  client,
  history,
  stopped,
  work,
  old,
  ask,
  ...props
}: Props & {
  stopped: ReturnType<typeof useStopped>;
  client: PluginClientContext;
  history: Pick<Screen, 'pending' | 'historyFailed'>;
  work: Work;
  old?: string;
  ask: (open: string[]) => void;
}) {
  const { agentId, host, layout, navigation, theme, workspaceId } = props;
  const chinese = isChinese(useTranslation(words).locale);
  const live = useAgent(agentId, makerOf) ?? undefined;
  const [off] = useFilterOff(workspaceId);
  const scrolled = useRef(0);
  const stacked = useStack(0, scrolled);
  const { open, stack, stepAside } = stacked;
  ask(stack.flatMap(({ pop }) => (pop.kind === 'question' ? [pop.question.key] : [])));
  const place = placeOf(whoseOf(work, agentId, live, stopped), off);
  const screen: Screen = {
    ...history,
    ...{ work, place, stopped, old, open, stepAside, chinese, workspaceId, off },
    conversation: agentId,
    ...{ colors: theme.colors, say: sayIn(chinese), wide: true, phone: layout.compact },
    line: place.kind === 'mine' ? [place.whose.id] : lineOf(work, agentId, live).map(({ id }) => id),
  };
  const go = goingTo(client, workspaceId, layout.compact);
  const openAgent = (id: string) => {
    stepAside();
    if (navigation) navigation.openAgent({ agentId: id, serverId: host.id });
    else go(id, stopped.find(row => row.id === id)?.workspaceId ?? work.boards.agents[id]?.workspaceId ?? undefined);
  };
  return (
    <Held screen={screen} hostId={host.id} openAgent={openAgent} stacked={stacked} scrolled={scrolled} over={still}>
      {(client as Newer).addChatFooterItem && <ForCard agentId={agentId} />}
      <Face footer={!!(client as Newer).addChatFooterItem} />
    </Held>
  );
}

// The pill over the message box of a conversation: that something waits for him, how much, and the way to the first of
// it, also while the pane is closed.
export function pillFor(client: PluginClientContext) {
  // biome-ignore lint/correctness/noComponentHookFactories: made once, when the plugin starts
  return function Pill(props: Props) {
    const { work, old, ask, query } = useWork(props.host.id, props.workspaceId, true);
    const stopped = useStopped(props.workspaceId);
    if (!work || (!holdsWork(work) && !stopped.length)) return null;
    const pending = query.data?.pending;
    const history = { pending: pending === 'boards' ? undefined : pending, historyFailed: query.data?.historyFailed };
    return <Loaded stopped={stopped} {...props} client={client} work={work} old={old} ask={ask} history={history} />;
  };
}

function ChatEnd({ agentId }: { agentId: string }) {
  const ref = useRef<View>(null);
  useLayoutEffect(() => {
    const end = ref.current as unknown as HTMLElement | null;
    if (end && typeof end.scrollIntoView === 'function') return mountEnd(agentId, end);
  }, [agentId]);
  return (
    <>
      <Footer agentId={agentId} />
      <View testID="work-end" ref={ref} style={{ height: 0 }} />
    </>
  );
}
type Newer = {
  addChatFooterItem?: (item: { id: string; Component: typeof Footer }) => () => void;
  addComposerPillItem?: (item: { id: string; title: string; Component: ReturnType<typeof pillFor> }) => () => void;
};
// Paseo 0.19 has no such place; there the pane alone says what waits.
export function addPill(client: PluginClientContext, title: string) {
  const host = client as Newer;
  const pill = host.addComposerPillItem?.({ id: 'work-waits', title, Component: pillFor(client) });
  const footer = host.addChatFooterItem?.({ id: 'watch-question', Component: ChatEnd });
  return () => {
    footer?.();
    pill?.();
  };
}

import { Icon } from '@getpaseo/plugin/client/ui';
import { useRef, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import type { Talks } from '../../shared/discussion.ts';
import type { Work } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { Refusal, usePieceChanges } from './piece-controls.tsx';
import { MapLine } from './everyone.tsx';
import { Held } from './held.tsx';
import { HintSurface } from './hints.tsx';
import { clock, timeOf, sameDay } from './model.ts';
import { useOpenAgent } from './open-agent.ts';
import { ScreenProvider, Press, Words, useScreen, isDark, type Screen } from './parts.tsx';
import { Aside } from './popups.tsx';
import { usePracticeBook } from './practice-book.ts';
import { ProgressPart } from './progress.tsx';
import { useFilterOff, useWork } from './reading.ts';
import { useStack } from './stack.tsx';
import { useStopped } from './stopped.ts';
import { FootRows, useCounts } from './counts.tsx';
import { Sight } from './sight.tsx';
import { useTalks } from './talks.tsx';
import { TimelinePart } from './timeline.tsx';
import { AwayButton } from './away.tsx';
import { namedOf, placeOf } from './view.ts';
import { WaitingCard } from './waiting-list.tsx';
import { isChinese, sayIn, words } from './words.ts';
import { lineOf, whoseOf } from './whose.ts';

function Retry({ retry }: { retry: () => void }) {
  const { say } = useScreen();
  return (
    <IconButton
      testID="work-retry"
      act="retry"
      look="end"
      word={say('againRead')}
      short={say('againRead')}
      onPress={retry}
    />
  );
}
function Notice({ retry, talks }: { retry?: () => void; talks?: Talks }) {
  const { work, say, colors } = useScreen();
  const [more, set] = useState(false);
  const failed = [
    ...new Set([
      ...work.failed,
      ...(work.register?.failed ?? []),
      ...(work.register?.warnings ?? []),
      ...(talks?.why === null ? talks.failed : []),
    ]),
  ];
  const messages = [
    retry && say('oldSince', { time: !sameDay(work.at, new Date().toISOString()) ? clock(work.at) : timeOf(work.at) }),
    !work.boards.agents_read && say('agentsUnread'),
    failed.length > 0 && say('partly', { names: failed.join(', ') }),
    talks?.why && say('talksUnread'),
  ].filter(Boolean);
  if (!messages.length) return null;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 14,
        paddingVertical: 4,
        backgroundColor: colors.surface1,
      }}
    >
      <Icon name="TriangleAlert" size={16} color={colors.statusWarning} />
      <Words style={{ flex: 1 }} as="note">
        {more ? messages.join('\n') : messages[0]}
      </Words>
      {retry && <Retry retry={retry} />}
      {messages.length > 1 && (
        <Press hover={colors.surface2} onPress={() => set(!more)} style={{ minHeight: 32, justifyContent: 'center' }}>
          <Words as="small">{more ? say('sectionLess') : say('moreWarnings', { count: messages.length - 1 })}</Words>
        </Press>
      )}
    </View>
  );
}
export function Filter({ setOff }: { setOff: (v: boolean) => void }) {
  const { place, work, say, colors, wide } = useScreen();
  const mine = place.kind === 'mine';
  const whose = mine ? place.whose : place.kind === 'all' ? place.back : undefined;
  const name = whose && namedOf(work, whose, say).name;
  const only = say('onlyName', { name: name ?? '' });
  if (place.kind === 'all' && place.missing) return null;
  if (!mine)
    return (
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', maxWidth: '100%' }}>
        {(wide || !name) && <Words>{say('seeAll')}</Words>}
        {!!name && (
          <IconButton
            act="only"
            look="small"
            testID="work-put"
            word={only}
            short={only}
            onPress={() => setOff(false)}
            style={{
              borderWidth: 1,
              borderColor: isDark(colors.surface0) ? '#5a605e' : '#c2c2c8',
              borderRadius: 22,
              flexShrink: 1,
            }}
          />
        )}
      </View>
    );
  return (
    <IconButton
      act="only"
      look="small"
      testID="work-clear"
      word={say('onlyClear')}
      short={only}
      onPress={() => setOff(true)}
      style={{ borderRadius: 22, maxWidth: '100%', backgroundColor: colors.surface2, flexShrink: 1 }}
    />
  );
}
function Explanation() {
  const { place, work, say } = useScreen();
  if (place.kind !== 'mine') return null;
  const { note, args } = namedOf(work, place.whose, say);
  return note ? (
    <Words as="small" tone="muted" style={{ marginTop: 8, paddingHorizontal: 8 }}>
      {say(note, args)}
    </Words>
  ) : null;
}
function Header({ setOff, children }: { setOff: (v: boolean) => void; children: ReactNode }) {
  const { wide, work, colors, practices, say, open, phone } = useScreen();
  const [more, set] = useState(false);
  const fresh = practices?.fresh.length;
  return (
    <View
      style={{ paddingHorizontal: wide ? 20 : 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: colors.border }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
          <Filter setOff={setOff} />
        </View>
        {practices && (
          <Press
            testID="work-practices"
            onPress={() => open({ kind: 'practices' })}
            hover={colors.surface2}
            style={{
              flexDirection: 'row',
              gap: 5,
              alignItems: 'center',
              paddingHorizontal: 6,
              minHeight: phone ? 44 : 32,
            }}
          >
            <Icon name="Bookmark" size={16} color={colors.foreground} />
            <Words as="note" tone="soft">
              {say('tabPractices')}
            </Words>
            {!!fresh && (
              <Words as="small" tone="success">
                {wide || phone ? say('newPractices', { count: fresh }) : fresh}
              </Words>
            )}
          </Press>
        )}
        <IconButton
          act="more"
          look="small"
          testID="work-more-menu"
          word={say('moreActs')}
          short={say('moreActs')}
          onPress={() => set(!more)}
        />
      </View>
      {more && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
          <AwayButton />
          <Words testID="work-read-at" as="small" tone="muted">
            {say('readAt', { time: clock(work.at) })}
          </Words>
        </View>
      )}
      {children}
      <Explanation />
    </View>
  );
}
function Pages({
  setOff,
  alone,
  children,
  retry,
}: {
  setOff: (v: boolean) => void;
  alone: boolean;
  children: ReactNode;
  retry?: () => void;
}) {
  const { place, say, wide, line, off, incomplete } = useScreen();
  const [height, set] = useState(800);
  const [room, measure] = useState<number>();
  const all = useCounts();
  const counts = alone ? all : [];
  const missing = place.kind === 'all' && place.missing;
  const talks = useTalks(20, !missing);
  const name = say('onlyClear');
  return (
    <View style={{ flex: 1 }} onLayout={e => set(e.nativeEvent.layout.height)}>
      <Refusal />
      <Notice retry={retry} talks={talks} />
      <Header setOff={setOff}>{children}</Header>
      <Sight
        names={counts.map(({ name }) => name)}
        style={{ flex: 1 }}
        foot={out => <FootRows counts={counts} out={out} style={{ paddingHorizontal: 12 }} />}
      >
        <View style={{ flex: 1 }} onLayout={e => measure(e.nativeEvent.layout.height)}>
          <ScrollView
            key={line[0] + String(off)}
            testID="work-scroll"
            role="region"
            accessibilityLabel={say('progress')}
            tabIndex={0}
            style={{ flex: 1 }}
            contentContainerStyle={{
              paddingHorizontal: wide ? 28 : 20,
              paddingTop: 10,
              paddingBottom: 38,
            }}
          >
            {missing ? (
              <View style={{ alignItems: 'flex-start' }}>
                {!incomplete && <Words>{say('agentEmpty')}</Words>}
                <IconButton
                  testID="work-agents"
                  look="end"
                  style={{ marginTop: 8 }}
                  act="all"
                  word={name}
                  short={name}
                  onPress={() => setOff(true)}
                />
              </View>
            ) : (
              <>
                <ProgressPart />
                <TimelinePart place={place} />
                {place.kind === 'all' && <MapLine />}
              </>
            )}
          </ScrollView>
          <WaitingCard height={height} room={room} />
        </View>
      </Sight>
    </View>
  );
}
function usePlace(
  workspaceId: string,
  work: Work | undefined,
  compact: boolean,
  stopped: ReturnType<typeof useStopped>,
) {
  const agent = useOpenAgent(workspaceId, compact);
  const [off, filter] = useFilterOff(workspaceId);
  const turn = useRef<{ count: number; agent?: string }>({ count: 0 });
  if (turn.current.agent !== agent.id) turn.current = { count: turn.current.count + 1, agent: agent.id };
  const whose = work && agent.id ? whoseOf(work, agent.id, agent.live, stopped) : undefined;
  const place = work && placeOf(work, whose, off);
  const line =
    place?.kind === 'mine'
      ? [place.whose.id]
      : work && agent.id
        ? lineOf(work, agent.id, agent.live).map(({ id }) => id)
        : [];
  return { agent, place, line, off, filter, count: turn.current.count };
}

export function WorkPanel({ theme, layout, workspaceId, host, navigation }: PluginWorkspacePanelProps) {
  const { locale } = useTranslation(words);
  const chinese = isChinese(locale);
  const say = sayIn(chinese);
  const colors = theme.colors;
  const [width, setWidth] = useState(0);
  const over = useRef(false);
  const { query, work, old, ask } = useWork(host.id, workspaceId);
  const changes = usePieceChanges(host.id, workspaceId);
  const practices = usePracticeBook(host.id, workspaceId, !!work);
  const stopped = useStopped(workspaceId);
  const shown = usePlace(workspaceId, work, layout.compact, stopped);
  const { place, off, line, count } = shown;

  const scrolled = useRef(0);
  const stacked = useStack(count, scrolled);
  const { stack, aside, open, stepAside, comeBack, putAway } = stacked;
  const goTo = (agentId: string) => {
    stepAside();
    navigation?.openAgent({ agentId, serverId: host.id });
    shown.agent.reveal?.();
  };
  ask(stack.flatMap(({ pop }) => (pop.kind === 'question' ? [pop.question.key] : [])));
  const status = query.isError ? 'failed' : query.data ? 'noProject' : 'loading';
  const wide = width > 440;
  const told = {
    old: old ?? (query.isError ? work?.at : undefined),
    covered: stack.length > 0,
    colors,
    say,
    chinese,
    wide,
    phone: layout.compact,
    beside: shown.agent.beside,
    conversation: shown.agent.id,
    workspaceId,
    line,
    off,
    open,
    width,
    incomplete: query.isError || !!work?.register?.failed.length || !!work?.failed.length || !work?.boards.agents_read,
    seeAll: () => shown.filter(true),
    stopped,
    changes,
    practices,
    stepAside,
  };
  const screen: Screen | undefined = work && place ? { ...told, work, place } : undefined;
  return (
    <View
      testID="work-panel"
      onLayout={event => setWidth(event.nativeEvent.layout.width)}
      onPointerEnter={() => {
        over.current = true;
      }}
      onPointerLeave={() => {
        over.current = false;
      }}
      style={{ flex: 1, backgroundColor: colors.surface0 }}
    >
      {screen ? (
        <Held
          screen={screen}
          hostId={host.id}
          openAgent={navigation && goTo}
          stacked={stacked}
          scrolled={scrolled}
          over={over}
        >
          <HintSurface style={{ flex: 1 }}>
            <Pages
              setOff={shown.filter}
              alone={!stack.length}
              retry={query.isError ? () => void query.refetch() : undefined}
            >
              <Aside stack={aside} comeBack={comeBack} putAway={putAway} />
            </Pages>
          </HintSurface>
        </Held>
      ) : (
        <ScreenProvider value={{ ...told, work: nothing, place: { kind: 'all', missing: false } }}>
          <View style={{ padding: 24, alignItems: 'flex-start' }}>
            <Words tone="soft">{say(status)}</Words>
            {query.isError && <Retry retry={() => void query.refetch()} />}
            {query.isError && (
              <Words as="small" tone="muted" style={{ marginTop: 6 }}>
                {query.error.message}
              </Words>
            )}
          </View>
        </ScreenProvider>
      )}
    </View>
  );
}
const nothing: Work = {
  at: '1970-01-01T00:00:00Z',
  outcomes: [],
  loose: [],
  boards: {
    purposes: [],
    tickets: [],
    questions: [],
    people: {},
    agents_read: false,
    agents: {},
    seats: {},
    runs: {},
    closed: [],
    answered: {},
  },
  names: {},
  failed: [],
};

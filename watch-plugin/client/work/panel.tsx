import { StopActions } from './stop-actions.tsx';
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
import { noticeOf } from './notices.ts';
import { clock } from './model.ts';
import { useOpenAgent } from './open-agent.ts';
import { ScreenProvider, Press, Words, useScreen, isDark, type Screen } from './parts.tsx';
import { Aside } from './popups.tsx';
import { usePracticeBook } from './practice-book.ts';
import { ProgressPart } from './progress.tsx';
import { useFilterOff, useWork } from './reading.ts';
import { useStack } from './stack.tsx';
import { useStopped } from './stopped.ts';
import { FootRows, useCounts } from './counts.tsx';
import { Fields, useKeyboardRoom } from './keyboard.ts';
import { Sight } from './sight.tsx';
import { useTalks } from './talks.tsx';
import { TimelinePart } from './timeline.tsx';
import { GoalArea } from './goal-area.tsx';
import { HeaderMenu } from './away.tsx';
import { namedOf, placeOf, linkOf } from './view.ts';
import { useWaitScroll, waitScrollStyle } from './waiting-scroll.ts';
import { WaitingSection, useQueue } from './waiting-list.tsx';
import { isChinese, sayIn, words } from './words.ts';
import { lineOf, whoseOf } from './whose.ts';

function Retry({ retry }: { retry: () => void }) {
  const { say, width } = useScreen();
  return (
    <IconButton
      alone={!!width && width < 350}
      testID="work-retry"
      act="retry"
      look="end"
      word={say('againRead')}
      short={say('againRead')}
      onPress={retry}
    />
  );
}
export function Notice({ retry, talks }: { retry: () => void; talks?: Talks }) {
  const { work, say, colors, old, historyFailed, place, conversation, line } = useScreen();
  const id = work.goals && linkOf(work, place, conversation, line);
  const linked = work.goals?.bets.some(bet => bet.id === id);
  const problem = noticeOf(work, say, !!old, linked ? undefined : historyFailed);
  const message = problem || (talks && (talks.why !== null || talks.failed.length) && say('talksUnread'));
  if (!message) return null;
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
      <Words style={{ flex: 1 }} as="note" lines={historyFailed === undefined ? 1 : undefined}>
        {message}
      </Words>
      {!!problem && <Retry retry={retry} />}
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
function Header({ setOff, children, count }: { count: number; setOff: (v: boolean) => void; children: ReactNode }) {
  const { wide, colors, practices, say, open, phone, waiting, chinese, width = 390 } = useScreen();
  const trigger = useRef<View>(null);
  const shortcut = !!count && !!waiting?.hidden;
  const compact = shortcut && !chinese && width < 360;
  const size = phone ? 44 : 32;
  const showFresh = !compact && (wide || phone);
  const [more, set] = useState(false);
  const fresh = practices?.fresh.length;
  const [bottom, setBottom] = useState(0);
  const side = wide ? 20 : 8;
  return (
    <>
      <View onLayout={event => setBottom(event.nativeEvent.layout.height)}>
        {children}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: side, paddingTop: 8 }}>
          <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
            <Filter setOff={setOff} />
          </View>
          {shortcut && (
            <Press
              testID="work-waiting-head"
              onPress={() => waiting.go()}
              hover={colors.surface2}
              style={{ minHeight: size, justifyContent: 'center', paddingHorizontal: 4 }}
            >
              <Words bold tone="his">
                {say('waitingHead', { count })}
              </Words>
            </Press>
          )}
          {practices && (
            <Press
              testID="work-practices"
              label={say('tabPractices')}
              onPress={() => open({ kind: 'practices' })}
              hover={colors.surface2}
              style={{
                flexDirection: 'row',
                gap: 5,
                ...(compact && { minWidth: size, justifyContent: 'center' }),
                alignItems: 'center',
                paddingHorizontal: 6,
                minHeight: size,
              }}
            >
              <Icon name="Bookmark" size={16} color={colors.foreground} />
              {!compact && (
                <Words as="note" tone="soft">
                  {say('tabPractices')}
                </Words>
              )}
              {!!fresh && (
                <Words as="small" tone="success">
                  {showFresh ? say('newPractices', { count: fresh }) : fresh}
                </Words>
              )}
            </Press>
          )}
          <View ref={trigger}>
            <IconButton
              alone={compact}
              act="more"
              look="small"
              testID="work-more-menu"
              style={more ? { backgroundColor: colors.surface2 } : undefined}
              word={say('moreActs')}
              short={say('moreActs')}
              onPress={() => set(!more)}
            />
          </View>
        </View>
      </View>
      {more && <HeaderMenu trigger={trigger} top={bottom} right={side} close={() => set(false)} />}
    </>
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
  retry: () => void;
}) {
  const screen = useScreen();
  const { place, say, wide, incomplete, pending } = screen;
  const queue = useQueue();
  const { room, space, container } = useKeyboardRoom(false);
  const waiting = { ...useWaitScroll(), targets: queue.targets, bright: queue.bright, keysFor: queue.keysFor };
  const all = useCounts();
  const counts = alone ? all : [];
  const missing = place.kind === 'all' && place.missing;
  const talks = useTalks(20, !missing);
  const name = say('onlyClear');
  const reading =
    alone &&
    pending &&
    !screen.old &&
    !(pending === 'work' && screen.work.goals && linkOf(screen.work, place, screen.conversation, screen.line)) &&
    (pending === 'work' ? say('readingHistory') : say('refreshing', { time: clock(screen.work.at) }));
  return (
    <ScreenProvider value={{ ...screen, waiting }}>
      <View {...container} style={{ flex: 1, ...(space && { paddingBottom: space.overlap }) }}>
        <Header setOff={setOff} count={queue.count}>
          <Refusal />
          <Notice retry={retry} talks={talks} />
        </Header>
        <View
          style={{
            paddingHorizontal: wide ? 20 : 8,
            paddingBottom: 8,
            borderBottomWidth: 1,
            borderColor: screen.colors.border,
          }}
        >
          {children}
          <Explanation />
        </View>
        {screen.work.goals && <GoalArea retry={retry} />}
        <Sight
          names={counts.map(({ name }) => name)}
          style={{ flex: 1 }}
          foot={out => <FootRows counts={counts} out={out} style={{ paddingHorizontal: 12 }} />}
        >
          <ScrollView
            testID="work-scroll"
            ref={waiting.scroll}
            scrollEventThrottle={32}
            onLayout={room?.reveal}
            onScroll={e => {
              room?.moved(waiting.scroll, e.nativeEvent.contentOffset.y);
              waiting.move(e.nativeEvent.contentOffset.y);
            }}
            role="region"
            accessibilityLabel={say('progress')}
            tabIndex={0}
            style={{ flex: 1, ...waitScrollStyle }}
            contentContainerStyle={{
              paddingHorizontal: wide ? 28 : 20,
              paddingTop: 10,
              paddingBottom: 38,
            }}
          >
            <WaitingSection queue={queue} />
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
                <Fields.Provider value={{ room, scroll: waiting.scroll }}>
                  <TimelinePart place={place} />
                </Fields.Provider>
                {place.kind === 'all' && pending !== 'work' && screen.historyFailed === undefined && <MapLine />}
              </>
            )}
          </ScrollView>
        </Sight>
        {/* Keep one line even at rest so the scroll range stays put at the bottom. */}
        <Words testID="work-reading" as="small" tone="muted" lines={1} style={{ paddingHorizontal: 20, paddingTop: 4 }}>
          {reading || '\u00a0'}
        </Words>
      </View>
    </ScreenProvider>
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
  const place = work && placeOf(whose, off);
  const line =
    place?.kind === 'mine'
      ? [place.whose.id]
      : work && agent.id
        ? lineOf(work, agent.id, agent.live).map(({ id }) => id)
        : [];
  return { agent, place, line, off, filter, count: turn.current.count };
}

function BeforeBoards({ query }: Pick<ReturnType<typeof useWork>, 'query'>) {
  const { say } = useScreen();
  const history = query.data?.pending === 'boards' ? query.data.work : undefined;
  const status = query.isError ? 'failed' : !query.data || history ? 'loading' : 'noProject';
  return (
    <View style={{ padding: 24, alignItems: 'flex-start' }}>
      <Words tone="soft">{say(status)}</Words>
      {history &&
        [...history.outcomes, ...history.loose].slice(0, 3).map(row => (
          <Words key={'id' in row ? row.id : row.key} lines={1} tone="muted">
            {'id' in row ? say('goalPrefix', { goal: row.name || row.title }) : row.name || row.title}
          </Words>
        ))}
      {query.isError && <Retry retry={() => void query.refetch()} />}
    </View>
  );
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
  const cached = query.isFetching && !query.isFetchedAfterMount;
  const pending = query.data?.pending ?? (cached ? 'refresh' : undefined);
  const wide = width > 440;
  const told = {
    old: old ?? (query.isError ? work?.at : undefined),
    historyFailed: query.data?.historyFailed,
    colors: { surface4: isDark(colors.surface0) ? '#454545' : '#d4d4d8', ...colors },
    say,
    chinese,
    wide,
    phone: layout.compact,
    beside: shown.agent.beside,
    conversation: shown.agent.conversation,
    workspaceId,
    line,
    off,
    open,
    width,
    incomplete: query.isError || !!work?.register?.failed.length || !!work?.failed.length || !work?.boards.agents_read,
    stopped,
    changes,
    practices,
    stepAside,
  };
  const screen: Screen | undefined =
    work && place ? { ...told, work, place, pending: pending === 'boards' ? undefined : pending } : undefined;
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
            <StopActions key={workspaceId} hostId={host.id} stopped={stopped}>
              <Pages
                key={line[0] + String(shown.off)}
                setOff={shown.filter}
                alone={!stack.length}
                retry={() => void query.refetch()}
              >
                <Aside stack={aside} comeBack={comeBack} putAway={putAway} />
              </Pages>
            </StopActions>
          </HintSurface>
        </Held>
      ) : (
        <ScreenProvider value={{ ...told, work: nothing, place: { kind: 'all', missing: false } }}>
          <BeforeBoards query={query} />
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

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRpc, useTranslation, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client';
import type { Talks } from '../../shared/discussion.ts';
import { workRead, type Work } from '../../shared/work.ts';
import { IconButton } from './acts.tsx';
import { AnsweringProvider } from './answering.tsx';
import { MapLine } from './everyone.tsx';
import { FilesProvider } from './files.tsx';
import { FollowingProvider } from './following.tsx';
import { HintSurface } from './hints.tsx';
import { clock, nameOf, openUnits, sameDay, signersOf, timeOf, type Unit } from './model.ts';
import { NeedingProvider } from './needing.tsx';
import { useOpenAgent } from './open-agent.ts';
import { ScreenProvider, Tabs, Words, useScreen, type Screen } from './parts.tsx';
import { Aside, PopUp } from './popups.tsx';
import { ProgressPart } from './progress.tsx';
import { useStack } from './stack.tsx';
import { FootRows, useCounts } from './counts.tsx';
import { Sight } from './sight.tsx';
import { overAll } from './talking.ts';
import { TalksPage, useTalker, useTalks } from './talks.tsx';
import { TakingProvider } from './taking.tsx';
import { TimelinePart } from './timeline.tsx';
import { AwayButton } from './away.tsx';
import { namedOf, placeOf, type Place } from './view.ts';
import { RoundProvider, WaitingCard } from './waiting-list.tsx';
import { isChinese, sayIn, words, type Word } from './words.ts';
import { lineOf, whoseOf } from './whose.ts';

// What he opened in this turn: `undefined` nothing yet, `null` he went back. `visit` counts each way in, so that a
// page begins at its top.
type Look = { turn: number; opened?: string | null; visit: number };

// With no conversation open, a workspace that has one purpose's own board opens on that purpose.
function atFirst(work: Work, workspaceId: string) {
  return openUnits(work).find(
    unit => unit.kind === 'purpose' && unit.row.own_board && unit.row.workspace === workspaceId,
  )?.id;
}

// What the panel is held to, with the way to everybody's.
function Only({ label, clear, onClear }: { label: string; clear: string; onClear: () => void }) {
  const { colors, phone } = useScreen();
  const height = phone ? 44 : 32;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        maxWidth: '100%',
        height,
        marginLeft: -8,
        paddingLeft: 12,
        paddingRight: 2,
        borderRadius: height / 2,
        backgroundColor: colors.surface2,
      }}
    >
      <Words testID="work-only" as="note" lines={1} style={{ flexShrink: 1 }}>
        {label}
      </Words>
      <IconButton
        act="all"
        look="small"
        side="right"
        testID="work-clear"
        word={clear}
        short={clear}
        onPress={onClear}
        style={{ borderRadius: height / 2 }}
      />
    </View>
  );
}
// Everybody's, with the way back to what it was held to.
function All({ word, put, onPut }: { word: Word; put?: string; onPut: () => void }) {
  const { colors, phone, say } = useScreen();
  const height = phone ? 44 : 32;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: height }}>
      <Words testID="work-all" as="note">
        {say(word)}
      </Words>
      {put && (
        <IconButton
          act="only"
          look="small"
          testID="work-put"
          word={put}
          short={put}
          onPress={onPut}
          style={{
            paddingHorizontal: 12,
            borderRadius: height / 2,
            backgroundColor: colors.surface2,
          }}
        />
      )}
    </View>
  );
}
function Note({ children }: { children: string }) {
  return (
    <Words testID="work-note" as="small" tone="muted" style={{ marginTop: 4 }}>
      {children}
    </Words>
  );
}

type SetOff = (off: boolean) => void;
type Ways = { setOff: SetOff; close: () => void; behind: Place };
// Where the way out of one piece of work leads.
function useBehind(behind: Place) {
  const { say, work } = useScreen();
  if (behind.kind !== 'mine') return say('onlyBack');
  return say('onlyBackTo', { name: namedOf(work, behind.whose, say).name });
}
// One filter in sight: whose work this is, and the way to everybody's and back.
function WorkFilter({ setOff, close, behind }: Ways) {
  const { place, say, work } = useScreen();
  const back = useBehind(behind);
  if (place.kind === 'all') {
    const held = place.back;
    const put =
      held && say(held.kind === 'above' ? 'onlyPutAbove' : 'onlyPut', { name: namedOf(work, held, say).name });
    return <All word={place.missing ? 'filterNone' : 'seeAll'} put={put} onPut={() => setOff(false)} />;
  }
  if (place.kind === 'work') {
    const label = place.unit.kind === 'lone' ? say('onlyWork', { name: place.unit.row.id }) : say('only');
    return <Only label={label} clear={back} onClear={close} />;
  }
  const { name, note, args } = namedOf(work, place.whose, say);
  return (
    <>
      <Only label={say('onlyName', { name })} clear={say('onlyClear')} onClear={() => setOff(true)} />
      {note && <Note>{say(note, args)}</Note>}
    </>
  );
}
// Over the talks beside one piece of work: whose they are, and what that agent has to do with it.
function TalksOfWork(of: { unit: Unit; of: string; name: string; clear: string; close: () => void }) {
  const { say } = useScreen();
  const { name, unit } = of;
  const told = signersOf(unit.row).holds === of.of ? 'talksOfWork' : 'talksOfSigner';
  return (
    <>
      <Only label={say('onlyName', { name })} clear={of.clear} onClear={of.close} />
      <Note>{say(told, { name, work: nameOf(unit.row) })}</Note>
    </>
  );
}
// The same filter over what he asked: the open agent's own talks, else those of the nearest agent above it.
function TalksFilter({ talks, setOff, close, behind }: Ways & { talks?: Talks }) {
  const { line, off, place, say } = useScreen();
  const talker = useTalker(talks?.agents);
  const back = useBehind(behind);
  const of = talks?.why === null ? talks.of : undefined;
  if (of === undefined) return <View style={{ height: 32 }} />;
  if (off || !of) {
    const put = of ? say(of === line[0] ? 'onlyPut' : 'onlyPutAbove', { name: talker(of) }) : undefined;
    return <All word={overAll(off, line, talks?.why === null ? talks.all : 0)} put={put} onPut={() => setOff(false)} />;
  }
  if (place.kind === 'work' && signersOf(place.unit.row).signers.includes(of)) {
    return <TalksOfWork unit={place.unit} of={of} name={talker(of)} clear={back} close={close} />;
  }
  return (
    <>
      <Only label={say('onlyName', { name: talker(of) })} clear={say('onlyClear')} onClear={() => setOff(true)} />
      {of !== line[0] && <Note>{say('talksAbove', { name: talker(of) })}</Note>}
    </>
  );
}

// What waits for him, where the work stands, and what happened, always in this order; the map only when nothing is
// filtered.
function Page() {
  const { place, say, wide, work } = useScreen();
  return (
    <ScrollView
      testID="work-scroll"
      style={{ flex: 1 }}
      contentContainerStyle={{
        paddingHorizontal: wide ? 28 : 20,
        paddingTop: wide ? 16 : 12,
        paddingBottom: 16,
      }}
    >
      <WaitingCard />
      <ProgressPart />
      <TimelinePart place={place} />
      {place.kind === 'all' && <MapLine />}
      <View style={{ marginTop: 12 }}>
        {work.failed.length > 0 && (
          <Words as="small" tone="warning">
            {say('partly', { names: work.failed.join(', ') })}
          </Words>
        )}
        <Words testID="work-read-at" as="small" tone="muted">
          {say('readAt', { time: clock(work.at) })}
        </Words>
      </View>
    </ScrollView>
  );
}

// How far the work is, and what he talked over with the agents, under one filter. The tab he is on stays when he opens
// another conversation, and the page behind it stays as he left it.
function Pages({ visit, alone, children, ...ways }: Ways & { visit: string; alone: boolean; children: ReactNode }) {
  const { line, off, old, say, wide } = useScreen();
  const [tab, setTab] = useState<'work' | 'talks'>('work');
  const talks = useTalks(20, tab === 'talks');
  // Over a pop-up they stand in that.
  const all = useCounts();
  const counts = alone ? all : [];
  const side = wide ? 28 : 20;
  const tabs = [
    { key: 'work', label: say('tabWork') },
    { key: 'talks', label: say('tabTalks') },
  ] as const;
  return (
    <>
      <View style={{ paddingTop: 14, paddingHorizontal: side }}>
        {children}
        {old && (
          <Words testID="work-old" as="note" tone="warning" style={{ marginBottom: 8 }}>
            {say('oldSince', { time: (sameDay(old, new Date().toISOString()) ? timeOf : clock)(old) })}
          </Words>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8 }}>
          <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 0 }}>
            {tab === 'work' ? <WorkFilter {...ways} /> : <TalksFilter talks={talks} {...ways} />}
          </View>
          <AwayButton />
        </View>
        <View style={{ height: 4 }} />
        <Tabs tabs={[...tabs]} chosen={tab} choose={setTab} edge={side} />
      </View>
      <Sight
        names={counts.map(({ name }) => name)}
        style={{ flex: 1 }}
        foot={out => <FootRows counts={counts} out={out} style={{ paddingHorizontal: wide ? 16 : 12 }} />}
      >
        <View key={visit} style={{ flex: 1, display: tab === 'work' ? 'flex' : 'none' }}>
          <Page />
        </View>
        {tab === 'talks' && <TalksPage key={`${line[0]} ${off}`} talks={talks} />}
      </Sight>
    </>
  );
}

// Which work the panel shows, and the ways to other work. Each conversation he opens begins a new turn, without what
// he had opened in the one before; a filter he took off stays off until he puts it back.
function usePlace(workspaceId: string, work: Work | undefined) {
  const agent = useOpenAgent(workspaceId);
  const [off, setOff] = useState(false);
  const turn = useRef<{ count: number; agent?: string; first?: string }>({ count: 0 });
  if (turn.current.agent !== agent.id) turn.current = { count: turn.current.count + 1, agent: agent.id };
  const { count } = turn.current;
  const [look, setLook] = useState<Look>({ turn: count, visit: 0 });
  const { opened, visit }: Look = look.turn === count ? look : { turn: count, visit: 0 };
  if (work && !agent.id) turn.current.first ??= atFirst(work, workspaceId);
  const whose = work && agent.id ? whoseOf(work, agent.id, agent.live) : undefined;
  const place = work && placeOf(work, whose, off, opened === undefined ? turn.current.first : opened);
  const behind = work && placeOf(work, whose, off, null);
  const goTo = (next: string | null) => setLook({ turn: count, visit: visit + 1, opened: next });
  // The open agent and those above it, the nearest first; with one piece of work alone, the agent that holds it, else
  // those that were at it.
  const { holds, signers } = place?.kind === 'work' ? signersOf(place.unit.row) : { signers: [] };
  const own = holds ? [holds] : signers;
  const above = work && agent.id ? lineOf(work, agent.id, agent.live).map(({ id }) => id) : [];
  return {
    place,
    behind,
    off: own.length ? false : off,
    line: own.length ? own : above,
    count,
    visit: `${count}:${visit}`,
    show: (next: string) => goTo(next),
    close: () => goTo(null),
    filter: (next: boolean) => {
      setOff(next);
      goTo(null);
    },
  };
}

const fresh = 120_000;
// Since when what stands here could not be read again; its own clock, because nothing comes in to say so.
function useOld(work: Work | undefined, readAt: number) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);
  return work && now - readAt > fresh ? work.at : undefined;
}

export function WorkPanel({ theme, layout, workspaceId, host, navigation }: PluginWorkspacePanelProps) {
  const { locale } = useTranslation(words);
  const chinese = isChinese(locale);
  const say = sayIn(chinese);
  const read = useRpc(workRead);
  const colors = theme.colors;
  const [width, setWidth] = useState(0);
  const asked = useRef<string[]>([]);
  const over = useRef(false);
  const query = useQuery({
    queryKey: ['work', host.id, workspaceId],
    queryFn: async () => {
      const found = await read({ workspaceId, open: asked.current });
      // A failure and no answer: so the last good one stays.
      if (found.why !== null) throw new Error(found.why);
      return found;
    },
    retry: false,
    refetchInterval: 20_000,
  });
  const work = query.data?.work ?? undefined;
  const old = useOld(work, query.dataUpdatedAt);
  const shown = usePlace(workspaceId, work);
  const { place, behind, off, line, count, show } = shown;
  const scrolled = useRef(0);
  const stacked = useStack(count, scrolled);
  const { stack, aside, open, turnTo, back, goOn, keep, stepAside, comeBack, putAway } = stacked;
  // The conversation may be the one already open, so nothing but this closes the pop-up over it.
  const goTo = (agentId: string) => {
    stepAside();
    navigation?.openAgent({ agentId, serverId: host.id });
  };
  asked.current = stack.flatMap(({ pop }) => (pop.kind === 'question' ? [pop.question.key] : []));
  const status = query.isError ? 'failed' : query.data ? 'noProject' : 'loading';
  const wide = width > 440;
  const told = {
    old,
    colors,
    say,
    chinese,
    wide,
    phone: layout.compact,
    workspaceId,
    line,
    off,
    open,
    show,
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
      {screen && behind ? (
        <ScreenProvider value={screen}>
          <AnsweringProvider hostId={host.id} workspaceId={workspaceId} openAgent={navigation && goTo}>
            <FollowingProvider hostId={host.id} workspaceId={workspaceId}>
              <TakingProvider hostId={host.id} workspaceId={workspaceId}>
                <NeedingProvider hostId={host.id} workspaceId={workspaceId}>
                  <RoundProvider still={stack.length > 0} over={over}>
                    <FilesProvider>
                      <HintSurface style={{ flex: 1 }}>
                        <Pages
                          visit={shown.visit}
                          setOff={shown.filter}
                          close={shown.close}
                          behind={behind}
                          alone={!stack.length}
                        >
                          <Aside stack={aside} comeBack={comeBack} putAway={putAway} />
                        </Pages>
                      </HintSurface>
                      <PopUp stack={stack} turnTo={turnTo} back={back} goOn={goOn} keep={keep} scrolled={scrolled} />
                    </FilesProvider>
                  </RoundProvider>
                </NeedingProvider>
              </TakingProvider>
            </FollowingProvider>
          </AnsweringProvider>
        </ScreenProvider>
      ) : (
        <ScreenProvider value={{ ...told, work: nothing, place: { kind: 'all', missing: false } }}>
          <View style={{ padding: 24 }}>
            <Words tone="muted">{say(status)}</Words>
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

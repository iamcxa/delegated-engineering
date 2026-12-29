import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { discussionRead, type Talk, type Talks } from '../../shared/discussion.ts';
import { IconButton } from './acts.tsx';
import { useFollowing } from './following.tsx';
import { PopView } from './frame.tsx';
import { asTitled, calledOf, clock } from './model.ts';
import { Arrow, Press, Words, useScreen, type Said } from './parts.tsx';
import { AllLine, Empty, More, Numbered, Row, Small } from './rows.tsx';
import { useKept } from './stack.tsx';
import { newestOf } from './talking.ts';
import { TalkCount, useTalkBack } from './talk-count.tsx';
import { TalkState, useTalkBits } from './talk.tsx';

const page = 20;
// The talks of what the page shows: `more` asks for that many.
export function useTalks(limit: number, wanted = true): Talks | undefined {
  const { line, off, workspaceId } = useScreen();
  const read = useRpc(discussionRead);
  return useQuery({
    queryKey: ['work-talks', workspaceId, line, off, limit],
    queryFn: () => read({ workspaceId, line, off, find: '', limit }),
    enabled: wanted,
    // The entries of the conversation he had open before are not those of this one.
    placeholderData: (before, query) =>
      String(query?.queryKey[2]) === String(line) && query?.queryKey[3] === off ? before : undefined,
    refetchInterval: 20_000,
  }).data;
}

export function useTalker(agents: Talks['agents'] = {}) {
  const { say, work } = useScreen();
  return (id: string) => {
    // The record of talks knows an agent by the title of its conversation alone.
    const title = agents[id]?.name;
    return calledOf(work, id, say) ?? (title ? asTitled(title, say) : say('anAgent'));
  };
}
// An entry of the record as something he can go on from.
export function useSaid(agents: Talks['agents'] = {}) {
  const nameOf = useTalker(agents);
  return ({ id: key, agent, said, answer, asked: at, state, number }: Talk): Said => {
    const closed = agents[agent]?.closed ?? false;
    const id = number === null ? undefined : `C${number}`;
    return { kind: 'talk', id, key, agent, name: nameOf(agent), closed, said, answer, at, state };
  };
}

// One question of his with one line of what came of it: the answer, or his newest question when there were several. A press
// opens the whole talk; the button opens it ready to write.
function Entry({ talk }: { talk: Said }) {
  const { colors, open, phone, say } = useScreen();
  const { of } = useFollowing();
  const newest = newestOf(talk.answer, of(talk.key));
  const bits = useTalkBits()(talk);
  const line = newest.said ? say('newestRound', { said: newest.said }) : newest.answer;
  const high = phone ? 44 : 32;
  if (useTalkBack(talk)) {
    return (
      <View style={{ marginBottom: 11 }}>
        <TalkCount talk={talk} />
      </View>
    );
  }
  return (
    <View testID="work-talk" style={{ marginBottom: 11 }}>
      <Press
        testID="work-talk-open"
        onPress={() => open({ kind: 'talk', talk })}
        hover={colors.surface1}
        style={{ marginHorizontal: -8, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {talk.id && <Numbered id={talk.id} />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Words as="title" bold lines={2}>
              {talk.said}
            </Words>
            {line && (
              <Words as="note" tone="faint" lines={1} style={{ marginTop: 2 }}>
                {line}
              </Words>
            )}
            {(newest.open || !newest.answer) && <TalkState talk={talk} />}
          </View>
          <Arrow to="right" />
        </View>
        <View
          style={{
            justifyContent: 'center',
            minHeight: high,
            paddingRight: talk.closed ? 0 : 92,
            paddingLeft: talk.id ? 48 : 0,
          }}
        >
          <Small bits={bits} tone="faint" lines={2} />
        </View>
      </Press>
      {!talk.closed && (
        <IconButton
          act="ask"
          look="small"
          testID="work-go-on"
          word={say('goOn')}
          short={say('goOn')}
          onPress={() => open({ kind: 'talk', talk, write: true })}
          style={{ position: 'absolute', right: -8, bottom: 4 }}
        />
      )}
    </View>
  );
}

// What he asked the agents and what they answered, the newest first, as many as he sees without a long way down.
export function TalksPage({ talks }: { talks?: Talks }) {
  const { say, wide } = useScreen();
  const said = useSaid(talks?.agents);
  const entries = (rows: Talk[]) => rows.map(row => <Entry key={row.id} talk={said(row)} />);
  const few = wide ? 8 : 7;
  const side = wide ? 28 : 20;
  const shown = (children: ReactNode) => (
    <ScrollView
      testID="work-talks"
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: side, paddingTop: wide ? 14 : 12, paddingBottom: 14 }}
    >
      {children}
    </ScrollView>
  );
  if (!talks) return shown(<Empty text={say('reading')} />);
  if (talks.why !== null) {
    return shown(
      <>
        <Empty text={say('talksUnread')} />
        {talks.kept.length > 0 && <Small bits={[say('talksKept')]} />}
        {entries(talks.kept)}
      </>,
    );
  }
  const partly = talks.failed.length > 0 && (
    <Words as="small" tone="warning">
      {say('partly', { names: talks.failed.join(', ') })}
    </Words>
  );
  if (!talks.all) return shown(partly || <Empty text={say('talksEmpty')} />);
  return shown(
    <>
      <View style={{ marginBottom: 10 }}>
        <Small bits={[say('talksNoted')]} />
      </View>
      {entries(talks.rows.slice(0, few))}
      {talks.found > few && (
        <AllLine testID="work-talks-all" text={say('talksAll', { count: talks.found })} pop={{ kind: 'talks' }} />
      )}
      {partly}
    </>,
  );
}

function TalkRow({ talk }: { talk: Said }) {
  const bits = useTalkBits()(talk);
  if (useTalkBack(talk)) return <TalkCount talk={talk} />;
  const lead = talk.id && <Numbered id={talk.id} />;
  return <Row testID="work-talk-row" lead={lead} title={talk.said} bits={bits} pop={{ kind: 'talk', talk }} />;
}

export function TalksView() {
  const { say } = useScreen();
  const [limit, setLimit] = useKept('limit', page);
  const talks = useTalks(limit);
  const said = useSaid(talks?.agents);
  const read = talks?.why === null ? talks : undefined;
  const rows = read?.rows.map(said) ?? [];
  const left = (read?.found ?? 0) - rows.length;
  return (
    <PopView title={say('talksCount', { count: read?.found ?? 0 })} bits={[say('talksNoted')]}>
      {rows.map(talk => (
        <TalkRow key={talk.key} talk={talk} />
      ))}
      <More left={left} step={50} show={count => setLimit(limit + count)} />
      {!left && read?.since && (
        <View testID="work-talks-since" style={{ paddingTop: 10 }}>
          <Small bits={[say('talksSince', { date: clock(read.since).split(' ')[0] })]} />
        </View>
      )}
    </PopView>
  );
}

// The talks beside this one in what the page shows.
export function useTalksBeside() {
  const [limit] = useState(page);
  const talks = useTalks(limit);
  const said = useSaid(talks?.agents);
  return talks?.why === null ? talks.rows.map(said) : [];
}

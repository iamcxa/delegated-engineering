import { useState, type ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { discussionRead, type Talk, type Talks } from '../../shared/discussion.ts';
import { IconButton } from './acts.tsx';
import { useFollowing } from './following.tsx';
import { PopView } from './frame.tsx';
import { calledOf, clock } from './model.ts';
import { Words, useScreen, type Said } from './parts.tsx';
import { AllLine, Empty, More, Row, Small } from './rows.tsx';
import { talkThing } from '../../shared/away.ts';
import { AwayCount } from './away.tsx';
import { useTaking } from './taking.tsx';
import { useKept } from './stack.tsx';
import { newestOf } from './talking.ts';
import { TalkCount, useTalkBack } from './talk-count.tsx';
import { inTalk } from '../../shared/work-talks.ts';
import { statusOf } from './work-conversation.tsx';
import { useTalkBits } from './talk.tsx';

const page = 20;
// The talks of what the page shows: `more` asks for that many.
export function useTalks(limit: number, wanted = true): Talks | undefined {
  const { line, off, workspaceId } = useScreen();
  const read = useRpc(discussionRead);
  return useQuery({
    networkMode: 'always',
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
    const conversation = agents[id];
    const name = calledOf(work, id, say) || conversation?.name;
    return name || (conversation ? say('titled', { name: say('untitled') }) : say('anAgent'));
  };
}
// An entry of the record as something he can go on from.
export function useSaid(agents: Talks['agents'] = {}) {
  const nameOf = useTalker(agents);
  return ({ id: key, agent, said, answer, asked: at, state, number, where, about }: Talk): Said => {
    const closed = agents[agent]?.closed ?? false;
    const id = number === null ? undefined : `C${number}`;
    return {
      kind: 'talk',
      where,
      pieceTitle: (where && about) || undefined,
      id,
      key,
      agent,
      name: nameOf(agent),
      closed,
      said,
      answer,
      at,
      state,
    };
  };
}

// One question of his: how far the answer to it is, whom he asked and when. A press opens the whole talk. `full`: with one
// line of what came of it, the answer or his newest question, and a button that opens it ready to write.
export function TalkRow({ talk, full }: { talk: Said; full?: boolean }) {
  const { open, say } = useScreen();
  const { of, tied } = useFollowing();
  const bits = useTalkBits()(talk);
  const going = useTaking().of(talkThing(talk.key));
  const back = useTalkBack(talk);
  if (going?.state === 'held') return <AwayCount last={going} id={talk.id} out="away" />;
  if (talk.where) {
    const last = tied.rows.filter(r => r.talk === talk.key && inTalk(r)).at(-1);
    return (
      <Row
        testID="work-discussion"
        id={talk.id}
        title={talk.pieceTitle ?? talk.said}
        bits={talk.state === 'failed' ? bits : [last && say(statusOf(last)), talk.name, clock(talk.at)]}
        under={[talk.said]}
        pop={{ kind: 'talk', talk }}
      />
    );
  }
  if (back) return <TalkCount talk={talk} />;
  const { answer, said } = newestOf(talk.answer, of(talk.key));
  const go = full && !talk.closed && (
    <IconButton
      act="ask"
      look="row"
      side="left"
      testID="work-go-on"
      word={say('goOn')}
      short={say('goOn')}
      onPress={() => open({ kind: 'talk', talk, write: true })}
    />
  );
  return (
    <Row
      testID="work-talk"
      id={talk.id ?? ''}
      title={talk.said}
      bits={bits}
      under={full ? [said ? say('newestRound', { said }) : answer] : []}
      beside={go}
      pop={{ kind: 'talk', talk }}
    />
  );
}

// What he asked the agents and what they answered, the newest first, as many as he sees without a long way down.
export function TalksPage({ talks }: { talks?: Talks }) {
  const { say, wide } = useScreen();
  const said = useSaid(talks?.agents);
  const entries = (rows: Talk[]) => rows.map(row => <TalkRow key={row.id} full talk={said(row)} />);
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
      {entries(talks.rows.slice(0, few))}
      {talks.found > few && (
        <AllLine testID="work-talks-all" text={say('talksAll', { count: talks.found })} pop={{ kind: 'talks' }} />
      )}
      {partly}
    </>,
  );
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

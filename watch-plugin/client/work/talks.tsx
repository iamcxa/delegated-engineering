import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRpc } from '@getpaseo/plugin/client';
import { discussionRead, type Talk, type Talks } from '../../shared/discussion.ts';
import { IconButton } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { useFollowing } from './following.tsx';
import { calledOf, clock } from './model.ts';
import { useScreen, type Said } from './parts.tsx';
import { Row } from './rows.tsx';
import { talkThing } from '../../shared/away.ts';
import { AwayCount } from './away.tsx';
import { useTaking } from './taking.tsx';
import { newestOf } from './talking.ts';
import { TalkCount, useTalkBack } from './talk-count.tsx';
import { inTalk } from '../../shared/work-talks.ts';
import { PausedTalkRow, statusOf } from './work-conversation.tsx';
import { useTalkBits } from './talk.tsx';

const page = 20;
// The talks of what the page shows: `more` asks for that many.
export function useTalks(limit: number, wanted = true, find = ''): Talks | undefined {
  const { line, off, workspaceId } = useScreen();
  const read = useRpc(discussionRead);
  const query = useQuery({
    networkMode: 'always',
    queryKey: ['work-talks', workspaceId, line, off, limit, find],
    queryFn: () => read({ workspaceId, line, off, find, limit }),
    enabled: wanted,
    // The entries of the conversation he had open before are not those of this one.
    placeholderData: (before, query) =>
      String(query?.queryKey[2]) === String(line) && query?.queryKey[3] === off && query?.queryKey[5] === find
        ? before
        : undefined,
    refetchInterval: 20_000,
  });
  const readBack = query.data;
  if (!query.isError) return readBack;
  return {
    why: query.error.message,
    agents: readBack?.agents ?? {},
    kept: readBack?.why === null ? readBack.rows : (readBack?.kept ?? []),
  };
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

function usePausedRow(talk: Said) {
  const { of, tied } = useFollowing();
  const { paused } = useAnswering();
  if (talk.where) {
    const row = tied.rows.find(r => r.talk === talk.key && paused?.(r));
    return row && <PausedTalkRow talk={talk} at={row.at} said={row.said} testID="work-discussion" />;
  }
  const follow = of(talk.key).find(r => paused?.(r));
  return follow && <PausedTalkRow talk={talk} at={follow.sent} said={follow.said} testID="work-talk" />;
}

// One question of his: how far the answer to it is, whom he asked and when. A press opens the whole talk. `full`: with one
// line of what came of it, the answer or his newest question, and a button that opens it ready to write.
export function TalkRow({ talk, full }: { talk: Said; full?: boolean }) {
  const { open, say } = useScreen();
  const { of, tied } = useFollowing();
  const held = usePausedRow(talk);
  const bits = useTalkBits()(talk);
  const going = useTaking().of(talkThing(talk.key));
  const back = useTalkBack(talk);
  if (going?.state === 'held') return <AwayCount last={going} id={talk.id} out="away" />;
  if (held) return held;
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

// The talks beside this one in what the page shows.
export function useTalksBeside() {
  const [limit] = useState(page);
  const talks = useTalks(limit);
  const said = useSaid(talks?.agents);
  return talks?.why === null ? talks.rows.map(said) : [];
}

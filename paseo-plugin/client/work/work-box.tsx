import { useState } from 'react';
import { View } from 'react-native';
import { ScrollView } from '@getpaseo/plugin/client/ui';
import { useRpc } from '@getpaseo/plugin/client';
import { useQuery } from '@tanstack/react-query';
import { workspaceOf } from '../../shared/need.ts';
import { hasLeft, isThere, type Lone, type Purpose, type Step } from '../../shared/work.ts';
import { locationKey, missed, onWork, owner, prepareWork, type Aim } from '../../shared/work-talks.ts';
import { CopyButton, IconButton } from './acts.tsx';
import { useAnswering } from './answering.tsx';
import { useFollowing } from './following.tsx';
import { calledOf } from './model.ts';
import { useScreen, Words } from './parts.tsx';
import { NotSaved, OwnBox } from './writing.tsx';

export function Chat({ agent }: { agent: string }) {
  const { say, work } = useScreen();
  const { openAgent } = useAnswering();
  const name = calledOf(work, agent, say) ?? say('holder');
  return (
    openAgent &&
    isThere(work.boards.agents[agent]) && (
      <IconButton
        act="talk"
        look="small"
        testID="work-ask-chat"
        word={say('goTo', { name })}
        short={say('goToShort')}
        onPress={() => openAgent(agent)}
      />
    )
  );
}

function Unavailable({ agent, workspace }: { agent: string | null; workspace?: string }) {
  const { say, work } = useScreen();
  const { agents } = work.boards;
  const other = Object.keys(agents).find(
    id => id !== agent && workspace && agents[id].workspaceId === workspace && isThere(agents[id]),
  );
  const name = calledOf(work, agent, say) ?? say('holder');
  const gone = agent && work.boards.agents_read && hasLeft(work.boards, agent);
  const reason = !agent ? 'noOwner' : gone ? 'ownerGone' : 'ownerElse';
  return (
    <View>
      <Words as="note" tone="muted">
        {say(reason, { name })}
      </Words>
      {other && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Words as="note" style={{ flexShrink: 1 }}>
            {say('askInstead', { name: calledOf(work, other, say) ?? say('holder') })}
          </Words>
          <Chat agent={other} />
        </View>
      )}
    </View>
  );
}

function useTarget(row: Lone | Purpose, step?: Step, fixed?: string) {
  const { work, workspaceId, chinese } = useScreen();
  const { tied } = useFollowing();
  const where = onWork(work, row, step);
  const key = locationKey(where);
  const agent = owner(row, step);
  const workspace = workspaceOf(row.board);
  const available = agent && where.run && isThere(work.boards.agents[agent], workspace);
  const unknown = !where.run || (agent && !work.boards.agents_read && !isThere(work.boards.agents[agent]));
  const here = tied.rows.filter(r => locationKey(r.where) === key);
  const last = here.at(-1);
  const prior = here.filter(r => !missed(r) && r.agent === agent && (!fixed || r.talk === fixed)).at(-1);
  const [split, setSplit] = useState<string>();

  const talk = prior && prior.talk !== split ? prior.talk : null;
  const locked = !!tied.goingOf(key) || last?.state === 'held' || last?.state === 'sending';
  const box = tied.boxOf(key);
  const written = !!box.value.trim() && !locked;
  const aim: Aim = { where, workspaceId, agent: agent ?? '', language: chinese ? 'zh' : 'en', talk };
  const prepare = useRpc(prepareWork);
  const preview = useQuery({
    queryKey: ['work-preview', aim, written, last?.press, prior?.reply?.at],
    queryFn: () => prepare(aim),
    enabled: !!available && written,
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  });

  const failed = tied.rows
    .filter(
      r =>
        missed(r) &&
        r.where.board === where.board &&
        r.where.piece === where.piece &&
        (!where.step || r.where.step === where.step) &&
        (!fixed || r.talk === fixed),
    )
    .reverse();
  const lost = tied.lostOf(key);
  return {
    agent,
    workspace,
    available,
    aim,
    preview,
    key,
    prior,
    talk,
    setSplit,
    box,
    locked,
    written,
    failed,
    lost,
    unknown,
  };
}

type Target = ReturnType<typeof useTarget>;
function Along({ target, name, fixed }: { target: Target; name: string; fixed?: string }) {
  const { say, colors } = useScreen();
  const { prior, talk, setSplit, preview } = target;
  const [expanded, expand] = useState(false);
  const join = say('joinTalk', { id: prior?.number ? `C${prior.number}` : say('talkHead') });
  const start = say('splitTalk');
  const toggle = say(expanded ? 'hideAlong' : 'seeAlong', { name });
  return (
    <>
      {prior && !fixed && (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Words as="small" tone="muted">
            {talk ? join : start}
          </Words>
          <IconButton
            act={talk ? 'ask' : 'reply'}
            look="small"
            word={talk ? start : join}
            short={talk ? start : join}
            testID="work-ask-split"
            onPress={() => setSplit(talk ?? undefined)}
          />
        </View>
      )}
      {preview.isError ? (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Words as="note" tone="danger" style={{ flex: 1 }}>
            {say('noPreview')}
          </Words>
          <IconButton
            act="reply"
            look="small"
            testID="work-ask-retry"
            word={say('retryPreview')}
            short={say('retryPreview')}
            onPress={() => void preview.refetch()}
          />
        </View>
      ) : (
        <IconButton
          act={expanded ? 'fold' : 'unfold'}
          look="small"
          word={toggle}
          short={toggle}
          style={{ alignSelf: 'flex-start', maxWidth: '100%' }}
          testID="work-ask-preview"
          onPress={() => expand(!expanded)}
        />
      )}
      {expanded && preview.data && (
        <ScrollView style={{ maxHeight: 145, backgroundColor: colors.surface2, borderRadius: 8 }}>
          <Words as="note" testID="work-ask-along" style={{ padding: 10 }}>
            {preview.data.along}
          </Words>
        </ScrollView>
      )}
    </>
  );
}

function Failed({ target: { failed, lost, box } }: { target: Target }) {
  const { say } = useScreen();
  if (!failed.length && !lost) return null;
  const rows = failed.map(({ said, press }) => ({ said, press }));
  if (lost && box.value) rows.unshift({ said: box.value, press: 'draft' });
  return (
    <ScrollView style={{ maxHeight: 120 }} keyboardShouldPersistTaps="handled">
      <Words as="note" tone="danger">
        {say('workMissed')}
      </Words>
      {rows.map(({ press, said }) => (
        <View key={press} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
          <Words as="note" style={{ flex: 1 }}>
            {said}
          </Words>
          <CopyButton text={said} does="copyWritten" side="above" testID="work-ask-copy" />
        </View>
      ))}
    </ScrollView>
  );
}

export function useWorkBox(row: Lone | Purpose, step?: Step, fixed?: string) {
  const { say, work } = useScreen();
  const { tied } = useFollowing();
  const target = useTarget(row, step, fixed);
  const { agent, workspace, available, aim, preview, key, talk, box, locked, written, unknown } = target;
  if (!available)
    return {
      above: (
        <>
          <Failed target={target} />
          {!unknown && <Unavailable agent={agent} workspace={workspace} />}
        </>
      ),
    };
  const name = calledOf(work, agent, say) ?? say('holder');
  const hint = say(talk ? 'goOnHint' : step ? 'askStep' : 'askPiece', { name });
  const send =
    written && preview.data
      ? () => {
          tied.send(aim, preview.data, box.value);
        }
      : undefined;
  const above = (
    <View style={{ paddingBottom: 8 }}>
      <Failed target={target} />
      {written && <Along target={target} name={name} fixed={fixed} />}
      {tied.ready && (
        <OwnBox
          key={key + locked}
          box={locked ? { value: '' } : box}
          editable={!locked}
          testID="work-ask-box"
          label={hint}
          hint={locked ? say('goOnOut') : hint}
          send={send}
        />
      )}
      {tied.unsaved(key) && <NotSaved />}
    </View>
  );
  const act = (
    <IconButton
      act="send"
      look="main"
      testID="work-ask-send"
      off={!send}
      word={say(written ? 'sendTalkDoes' : 'sendNoWords', { name })}
      short={say(written ? 'sendOwn' : 'sendNoWords')}
      onPress={() => send?.()}
    />
  );
  return { above, act };
}

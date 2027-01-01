import { useState } from 'react';
import { View, ScrollView } from 'react-native';
import { useRpc } from '@getpaseo/plugin/client';
import { Icon } from '@getpaseo/plugin/client/ui';
import { linkBet, type Work } from '../../shared/work.ts';
import { OverlayMenu } from './away.tsx';
import { Arrow, Press, Words, useScreen } from './parts.tsx';
import { Stretch } from './track.tsx';
import { useAsked } from './waiting-list.tsx';
import { betOwner } from './view.ts';
import { useLive } from './live.ts';
import { finished } from './model.ts';
import { goalCells } from './served.ts';

type Bet = NonNullable<Work['goals']>['bets'][number];
type Retry = { retry: () => void };
const across = { flexDirection: 'row', alignItems: 'center', gap: 8 } as const;
function piecesOf(work: Work, bet: Bet) {
  return work.outcomes.find(o => o.id === bet.outcome)?.bets.find(b => b.id === bet.id)?.pieces;
}
function useArea() {
  const { colors, wide } = useScreen();
  return { paddingHorizontal: wide ? 20 : 16, borderBottomWidth: 1, borderColor: colors.border };
}

function Bar({ cells }: { cells: ReturnType<typeof goalCells> }) {
  const { say } = useScreen();
  const count = cells.filter(c => c.look === 'his').length;
  if (!cells.length)
    return (
      <Words as="small" tone="muted">
        {say('betWhole')}
      </Words>
    );
  return (
    <>
      <View testID="work-goal-bar" style={{ ...across, gap: 3, flex: 1 }}>
        {cells.map(({ key, look }, i) => (
          <View key={key} style={{ flex: 1 }}>
            <Stretch look={look} nth={i} />
          </View>
        ))}
      </View>
      {count > 0 && (
        <Words as="small" tone="his">
          {say('betWaits', { count })}
        </Words>
      )}
    </>
  );
}

function ReadAgain() {
  const { say } = useScreen();
  return (
    <Words as="small" tone="muted">
      {say('betFailed')} ·{' '}
      <Words as="small" bold>
        {say('againRead')}
      </Words>
    </Words>
  );
}

function Linked({ bet, retry }: { bet: Bet } & Retry) {
  const { say, work, open, place, pending, historyFailed, colors } = useScreen();
  const pieces = piecesOf(work, bet);
  const reading = pending === 'work';
  const failed = work.goals?.failed || (!reading && (!pieces || historyFailed !== undefined));
  const cells = goalCells(pieces ?? [], work, useLive(), useAsked().awaitsAnswer, place);
  const count = cells.filter(cell => cell.look === 'done').length;
  const total = cells.length;
  return (
    <Press
      testID="work-goal-area"
      hover={colors.surface1}
      onPress={failed ? retry : () => open({ kind: 'outcome', id: bet.outcome })}
      style={{ ...useArea(), paddingVertical: 10 }}
    >
      <View style={across}>
        <Words bold lines={2} style={{ flex: 1 }}>
          {bet.title}
        </Words>
        <Arrow to="right" style={failed && { opacity: 0 }} />
      </View>
      <View style={across}>
        <Words as="small" lines={1} tone="muted" style={{ flex: 1 }}>
          {say('betFor', { goal: bet.goal })}
        </Words>
        {!reading && !failed && total > 0 && (
          <Words as="small" tone="muted">
            {say(count === total ? 'betFinished' : 'betDone', { count, total })}
          </Words>
        )}
      </View>
      <View style={{ ...across, marginTop: 4, height: 18 }}>
        {failed ? (
          <ReadAgain />
        ) : reading ? (
          <Words as="small" tone="muted">
            {say('betReading')}
          </Words>
        ) : (
          <Bar cells={cells} />
        )}
      </View>
    </Press>
  );
}

function Choice({ bet, choose }: { bet: Bet; choose: (id: string) => void }) {
  const { say, colors, work, pending, historyFailed } = useScreen();
  const pieces = pending !== 'work' && historyFailed === undefined && piecesOf(work, bet);
  return (
    <Press
      onPress={() => choose(bet.id)}
      testID={`work-link-${bet.id}`}
      hover={colors.surface1}
      style={{ padding: 10, borderRadius: 6 }}
    >
      <View style={across}>
        <Words bold style={{ flex: 1 }}>
          {bet.title}
        </Words>
        {pieces && pieces.length > 0 && (
          <Words as="small" tone="muted">
            {pieces.filter(p => finished(p.state)).length} / {pieces.length}
          </Words>
        )}
      </View>
      <Words as="small" tone="muted" lines={1}>
        {say('betFor', { goal: bet.goal })}
      </Words>
    </Press>
  );
}

function Choices({ bets, choose }: { bets: Bet[]; choose: (id: string) => void }) {
  const { work, pending, historyFailed } = useScreen();
  const known = pending !== 'work' && historyFailed === undefined;
  const done = new Set(known ? work.outcomes.flatMap(o => o.bets.filter(b => finished(b.state)).map(b => b.id)) : []);
  const ordered = [...bets].sort((a, b) => Number(done.has(a.id)) - Number(done.has(b.id)));
  return (
    <ScrollView>
      {ordered.map(bet => (
        <Choice key={bet.id} bet={bet} choose={choose} />
      ))}
    </ScrollView>
  );
}

const quietRow = (phone: boolean) => ({ ...across, minHeight: phone ? 53 : 45 });

function Unlinked({ agent, bets, retry }: { agent: string; bets: Bet[] } & Retry) {
  const { say, workspaceId, phone, colors } = useScreen();
  const link = useRpc(linkBet);
  const [top, measure] = useState(0);
  const [state, set] = useState<'closed' | 'open' | 'busy' | 'failed'>('closed');
  const choose = async (card: string) => {
    set('busy');
    if (await link({ agent, workspaceId, card }).catch(() => false)) {
      retry();
      set('closed');
    } else set('failed');
  };
  return (
    <>
      <View
        onLayout={e => {
          const { y, height } = e.nativeEvent.layout;
          measure(y + height - 4);
        }}
        style={{ ...quietRow(phone), ...useArea() }}
      >
        <Words as="small" tone="muted" style={{ flex: 1 }}>
          {say(state === 'failed' ? 'linkFailed' : 'noLink')}
        </Words>
        {bets.length > 0 && (
          <Press
            testID="work-link-bet"
            onPress={() => set('open')}
            disabled={state === 'busy'}
            hover={colors.surface2}
            style={{ ...across, minHeight: phone ? 44 : 32, borderRadius: 6, gap: 5 }}
          >
            <Icon name="Link" size={14} color={colors.foreground} />
            <Words as="note">{say('linkBet')}</Words>
          </Press>
        )}
      </View>
      {state === 'open' && (
        <OverlayMenu
          top={top}
          right={8}
          close={() => set('closed')}
          style={{ width: 292, maxWidth: '96%', maxHeight: '70%' }}
        >
          <Words as="small" tone="muted" style={{ padding: 10 }}>
            {say('whichBet')}
          </Words>
          <Choices bets={bets} choose={choose} />
        </OverlayMenu>
      )}
    </>
  );
}

export function GoalArea({ retry }: Retry) {
  const { work, place, conversation, line, pending, phone, say } = useScreen();
  const style = useArea();
  const { goals } = work;
  if (!goals || (place.kind !== 'mine' && !(place.kind === 'all' && place.missing))) return null;
  const owner = betOwner(work, place, conversation, line);
  const id = owner && goals.links[owner];
  const bet = goals.bets.find(row => row.id === id);
  if (bet) return <Linked bet={bet} retry={retry} />;
  if (goals.failed)
    return (
      <Press onPress={retry} style={{ ...style, paddingVertical: 12 }}>
        <ReadAgain />
      </Press>
    );
  if (id && pending)
    return (
      <View style={{ ...quietRow(phone), ...style }}>
        <Words as="small" tone="muted">
          {say('betReading')}
        </Words>
      </View>
    );
  return owner ? <Unlinked key={owner} agent={owner} bets={goals.bets} retry={retry} /> : null;
}

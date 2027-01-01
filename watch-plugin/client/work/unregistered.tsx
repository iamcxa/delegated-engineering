import { useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { useCardStyle } from './waiting-section.tsx';
import { Words, useScreen } from './parts.tsx';
import { hasRegister } from './register.ts';
import { quietBits } from './halts.ts';
import { useAsked } from './waiting-list.tsx';
import { watch } from './stopped.ts';
import { placedSteps, labelled, inConversation } from './whose.ts';
import { ChatButton } from './who.tsx';
import { Row, numberWidth } from './rows.tsx';
import { calledOf, stepsIn } from './model.ts';
import type { Work, Step } from '../../shared/work.ts';

function unmatched(work: Work, workers: Set<string>, owner: string, visible: Set<Step>) {
  const steps = placedSteps(work).filter(s => visible.has(s.step));
  return [...workers].filter(id => {
    const maker = work.boards.agents[id];
    if (!maker || id === owner || steps.some(s => s.step.by === id)) return false;
    return !labelled(steps, maker).length;
  });
}
export function Unregistered() {
  const { work, say, place, incomplete, old, colors } = useScreen();
  const mine = place.kind === 'mine' ? place.whose : undefined;
  const { quiet, agents } = useAsked();
  const pending = quiet.filter(row => !row.unit && (mine ? inConversation(mine, row.id) : place.kind === 'all'));
  const candidates =
    mine?.workers && !incomplete && !old && hasRegister(work)
      ? unmatched(work, mine.workers, mine.id, new Set(mine.units.flatMap(stepsIn)))
      : [];
  const running = () =>
    [
      ...new Set([
        ...pending.map(row => row.id),
        ...candidates.filter(id => watch.isRunning(id) && !agents.some(a => a.id === id)),
      ]),
    ].join('\n');
  const ids = useSyncExternalStore(watch.hear, running, running);
  const style = useCardStyle();
  if (!ids) return null;
  return (
    <View style={{ gap: 8, marginBottom: 12 }}>
      <Words as="small" tone="muted" style={{ paddingHorizontal: 4 }}>
        {say('noPieceYet')}
      </Words>
      {ids.split('\n').map(id => {
        const stop = pending.find(row => row.id === id);
        const name = calledOf(work, id, say) ?? stop?.name ?? id;
        return (
          <View key={id} style={style}>
            <Row
              card
              title={name}
              lead={
                <View aria-hidden style={{ width: numberWidth, paddingTop: 7 }}>
                  <View
                    style={{
                      width: 8,
                      height: 8,
                      borderWidth: 1,
                      borderColor: colors.foregroundMuted,
                      borderRadius: 4,
                    }}
                  />
                </View>
              }
              bits={stop ? quietBits(stop, work.at, say) : [say('unregistered')]}
              act={
                <ChatButton
                  by={id}
                  word={say('goTo', { name })}
                  short={say('goToShort')}
                  testID={`work-unregistered-${id}`}
                />
              }
            />
          </View>
        );
      })}
    </View>
  );
}

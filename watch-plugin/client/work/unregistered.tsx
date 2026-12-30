import { useSyncExternalStore } from 'react';
import { useScreen } from './parts.tsx';
import { hasRegister } from './register.ts';
import { watch } from './stopped.ts';
import { placedSteps, labelled } from './whose.ts';
import { ChatButton } from './who.tsx';
import { Row, Dot } from './rows.tsx';
import { calledOf } from './model.ts';
import type { Work } from '../../shared/work.ts';

function unmatched(work: Work, workers: Set<string>, owner: string) {
  const steps = placedSteps(work);
  return [...workers].filter(id => {
    const maker = work.boards.agents[id];
    if (!maker || id === owner || steps.some(s => s.step.by === id)) return false;
    return !labelled(steps, maker).length;
  });
}
export function Unregistered() {
  const { work, say, place, incomplete, old } = useScreen();
  const mine = place.kind === 'mine' ? place.whose : undefined;
  const candidates =
    mine?.workers && !incomplete && !old && hasRegister(work) ? unmatched(work, mine.workers, mine.id) : [];
  const running = () => candidates.filter(id => watch.isRunning(id)).join('\n');
  const ids = useSyncExternalStore(watch.hear, running, running);
  if (!ids) return null;
  return ids.split('\n').map(id => {
    const name = calledOf(work, id, say) ?? id;
    return (
      <Row
        key={id}
        title={name}
        lead={<Dot />}
        bits={[say('unregistered')]}
        act={
          <ChatButton
            by={id}
            word={say('goTo', { name })}
            short={say('goToShort')}
            testID={`work-unregistered-${id}`}
          />
        }
      />
    );
  });
}

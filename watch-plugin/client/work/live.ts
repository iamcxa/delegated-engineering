import { useSyncExternalStore } from 'react';
import type { Step, Work } from '../../shared/work.ts';
import { everyUnit, stepsIn } from './model.ts';
import { watch } from './stopped.ts';
import { useScreen } from './parts.tsx';

const known = new WeakMap<Work, Map<string, Step>>();
function latestBy(work: Work) {
  const read = known.get(work);
  if (read) return read;
  const latest = new Map<string, Step>();
  for (const unit of everyUnit(work)) {
    for (const step of stepsIn(unit)) {
      if (!step.by || step.state !== 'working' || (step.mirror_owner !== undefined && step.mirror_owner !== step.by))
        continue;
      const last = latest.get(step.by);
      if (!last || Date.parse(last.updated) < Date.parse(step.updated)) latest.set(step.by, step);
    }
  }
  known.set(work, latest);
  return latest;
}

// One running conversation can vouch only for the last step it moved.
export function useLive() {
  const { work, old, stopped } = useScreen();
  const latest = latestBy(work);
  const snapshot = () => [...latest.keys()].filter(id => watch.isRunning(id)).join('\n');
  const running = new Set(useSyncExternalStore(watch.hear, snapshot, snapshot).split('\n'));
  return (step: Step) =>
    !old && !!step.by && latest.get(step.by) === step && running.has(step.by) && !stopped?.some(s => s.id === step.by);
}

import type { CouncilCard } from '../shared/council';
import type { CardEvent } from '../shared/timeline';

export type CouncilKey =
  | 'councilRuled'
  | 'councilHis'
  | 'councilUnavailable'
  | 'councilChoice'
  | 'councilRecommended'
  | 'councilAppliedTo'
  | 'councilAppliedMissing'
  | 'councilRunning'
  | 'councilDeliberating'
  | 'cardOpened'
  | 'councilOpened'
  | 'cardStage'
  | 'cardAsked'
  | 'cardAnswered'
  | 'cardRuled'
  | 'cardClosed'
  | 'cardRemoved'
  | 'passRan'
  | 'cardLearned'
  | 'cardNotLearned';
export type Translate = (key: CouncilKey, args?: Record<string, string>) => string;

export function councilDecision(verdict: string | undefined, t: Translate) {
  switch (verdict) {
    case 'ruled':
      return t('councilRuled');
    case 'his':
      return t('councilHis');
    case 'unavailable':
      return t('councilUnavailable');
    default:
      return verdict;
  }
}

export function cardEventLabel(event: CardEvent, t: Translate) {
  switch (event.event) {
    case 'opened':
      return t(event.workflow === 'council' ? 'councilOpened' : 'cardOpened');
    case 'stage':
      return !event.returned && event.workflow === 'council' && event.to === 'deliberate'
        ? t('councilDeliberating')
        : [event.from, event.to].filter(Boolean).join(' → ') || t('cardStage');
    case 'asked':
      return [t('cardAsked'), event.gate].filter(Boolean).join(' · ');
    case 'answered':
      return [t('cardAnswered'), event.gate, event.decision].filter(Boolean).join(' · ');
    case 'council-ruled':
      return [t('cardRuled'), [councilDecision(event.verdict, t), event.choice].filter(Boolean).join(' ')]
        .filter(Boolean)
        .join(' → ');
    case 'pass-ran':
      return t('passRan');
    case 'closed':
      if (event.workflow === 'learn') {
        if (event.verdict === 'PASSED') return t('cardLearned');
        if (event.verdict === 'REJECTED') return t('cardNotLearned');
      }
      return t('cardClosed');
    case 'removed':
      return t('cardRemoved');
  }
}

export function councilRow(card: CouncilCard, t: Translate) {
  const opened = card.steps.find(step => step.event === 'opened')?.time;
  const ruled = card.steps.filter(step => step.event === 'council-ruled').at(-1)?.time;
  const deliberating =
    card.status === 'deliberate' && card.steps.some(step => step.event === 'stage' && step.to === 'deliberate');
  const active = card.status !== undefined && card.status !== 'done';
  const option = card.options.find(([key]) => key === card.choice)?.[1];
  const choice = card.choice && (option ? card.choice + ' ' + option : card.choice);
  return {
    opened,
    askedBy: card.askedBy,
    title: card.title,
    decision: active
      ? t(deliberating ? 'councilDeliberating' : 'councilRunning')
      : [
          councilDecision(card.verdict, t),
          choice && t(card.verdict === 'ruled' ? 'councilChoice' : 'councilRecommended', { choice }),
        ]
          .filter(Boolean)
          .join(' '),
    tone: active ? 'running' : card.verdict,
    appliedTo: card.appliedTo ? t('councilAppliedTo', { place: card.appliedTo }) : t('councilAppliedMissing'),
    minutes:
      !active && opened && ruled && Date.parse(ruled) >= Date.parse(opened)
        ? Math.floor((Date.parse(ruled) - Date.parse(opened)) / 60_000)
        : undefined,
  };
}

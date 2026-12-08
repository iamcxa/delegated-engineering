import type { CouncilCard } from '../shared/council';

type Key = 'councilDateMissing' | 'councilAskedBy' | 'councilAskedByMissing' | 'councilRuled' | 'councilHis'
  | 'councilUnavailable' | 'councilAppliedTo' | 'councilAppliedMissing' | 'councilTitleMissing' | 'councilChoiceMissing';
type Translate = (key: Key, args?: Record<string, string>) => string;

/** What one row says about a finished council card; every value comes from the card, a missing one says so. */
export function councilRow(card: CouncilCard, t: Translate) {
  const choice = !card.choice ? t('councilChoiceMissing') : card.choiceText ? `${card.choice} — ${card.choiceText}` : card.choice;
  return {
    key: card.slug,
    date: card.decided ?? t('councilDateMissing'),
    askedBy: card.askedBy ? t('councilAskedBy', { task: card.askedBy }) : t('councilAskedByMissing'),
    title: card.title ?? t('councilTitleMissing'),
    decision: t(card.verdict === 'ruled' ? 'councilRuled' : card.verdict === 'his' ? 'councilHis' : 'councilUnavailable', { choice }),
    appliedTo: card.appliedTo ? t('councilAppliedTo', { place: card.appliedTo }) : t('councilAppliedMissing'),
  };
}

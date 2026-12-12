import type { Chips } from '../../lib/tech-tree.mjs'
import { t } from '../../lib/product-map-labels.mjs'

const stateChip = {
 'in-progress': { tone: 'wip', key: 'status.inProgress' },
 waiting: { tone: 'waiting', key: 'status.waiting' },
 done: { tone: 'done', key: 'status.done' },
} as const

export function CardChips({ chips, locale }: { chips?: Chips; locale?: string | null }) {
 if (!chips) return null
 const state = chips.status === 'not-started' ? undefined : stateChip[chips.status]
 if (!state && !chips.blocked && !chips.startable) return null
 return <>
  {state && <span className="map-tag" data-tone={state.tone}>{t(state.key, undefined, locale)}</span>}
  {chips.blocked && <span className="map-tag" data-tone="blocked" title={t('chip.blockedTitle', undefined, locale)}>{t('chip.blocked', undefined, locale)}</span>}
  {chips.startable && <span className="map-tag" data-tone="accent" title={t('chip.startableTitle', undefined, locale)}>{t('chip.startable', undefined, locale)}</span>}
 </>
}

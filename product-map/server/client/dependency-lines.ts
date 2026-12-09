import { addDependency } from '../../lib/product-map.mjs'
import { t } from '../../lib/product-map-labels.mjs'
import { ProductMapRequestError } from './product-map-api'

export type Link = { blocker: string; blocked: string }
type Named = { id: string; text: string }

export const shortName = (text: string, n = 16) => (text.length > n ? `${text.slice(0, n).trimEnd()}…` : text)

// `cycle` has its own code; the other refusals share one code per pair of causes and are told apart by messageCode.
// `me` is the card the panel is on, named 「這張」 rather than by its title.
export function refusalLine(error: unknown, { blocker, blocked }: Link, cards: Named[], locale: string, me?: string) {
  const { code, messageCode } = (error ?? {}) as { code?: string; messageCode?: string }
  const name = (id: string) => id === me ? t('dep.thisCard', undefined, locale)
    : t('dep.quoted', { name: shortName(cards.find(card => card.id === id)?.text ?? id) }, locale)
  if (code === 'cycle') return t('dep.refuseCycle', { blocker: name(blocker), blocked: name(blocked) }, locale)
  if (messageCode === 'dependency-self') return t('dep.refuseSelf', undefined, locale)
  if (messageCode === 'dependency-duplicate') return t('dep.refuseDuplicate', { blocker: name(blocker), blocked: name(blocked) }, locale)
  if (messageCode === 'dependency-unknown-card') return t('dep.refuseUnknown', undefined, locale)
  if (messageCode === 'dependency-missing') return t('dep.refuseMissing', undefined, locale)
  return error instanceof ProductMapRequestError ? error.localizedMessage(locale) : t('error.unavailable', undefined, locale)
}

// What the server would answer, for the label under a dragged arrow; the drop itself is always sent to the server.
export function previewRefusal(model: { cards: Named[]; dependencies: Link[] }, link: Link, locale: string) {
  try {
    addDependency({ cards: model.cards, dependencies: [...model.dependencies] } as never, link.blocker, link.blocked)
    return ''
  } catch (error) {
    return refusalLine(error, link, model.cards, locale)
  }
}

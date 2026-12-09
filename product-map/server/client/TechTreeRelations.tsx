import { focusLayout } from '../../lib/tech-tree.mjs'
import type { Chips } from '../../lib/tech-tree.mjs'
import { t } from '../../lib/product-map-labels.mjs'
import { CardChips } from './TechTreeChips'
import type { TreeModel } from './TechTreeView'

type Props = {
 model: TreeModel
 chips: Record<string, Chips>
 card: string
 locale: string
 subtreeOf: string | null
 onSelect: (card: string) => void
}

export function CardRelations({ model, chips, card, locale, subtreeOf, onSelect }: Props) {
 const mt = (key: string, values?: Record<string, number>) => t(key, values, locale)
 const names = new Map(model.cards.map(entry => [entry.id, entry.text]))
 const lanes = subtreeOf && names.has(subtreeOf) ? focusLayout(model, subtreeOf).lanes : null
 const rows = [
  ['blocked-by', mt('relations.blockedBy'), model.dependencies.filter(d => d.blocked === card).map(d => d.blocker)],
  ['blocks', mt('relations.blocks'), model.dependencies.filter(d => d.blocker === card).map(d => d.blocked)],
 ] as const
 return <section aria-label={mt('relations.title')} data-testid="product-map.detail-relations">
  <h3>{mt('relations.title')}</h3>
  {lanes && <p className="tt-rel-sum" data-testid="product-map.detail-subtree">{mt('relations.subtree', {
   blockers: lanes.left.cards.length + lanes.left.more, blocked: lanes.right.cards.length + lanes.right.more,
  })}</p>}
  {rows.map(([key, label, ids]) => <div key={key} className="tt-rel" data-rel={key}>
   <span className="tt-rel-k">{label}</span>
   <div>{ids.length === 0 ? <div className="tt-rel-row"><span className="tt-empty">{mt('relations.none')}</span></div>
    : ids.map(id => <div key={id} className="tt-rel-row">
     <button type="button" className="tt-link" data-rel-card={id} title={names.get(id)} onClick={() => onSelect(id)}>{names.get(id) ?? id}</button>
     <CardChips chips={chips[id] && { ...chips[id], blocked: false, startable: false }} locale={locale} />
    </div>)}</div>
  </div>)}
 </section>
}

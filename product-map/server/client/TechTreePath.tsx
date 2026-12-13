import { prerequisites, type Chips } from '../../lib/tech-tree.mjs'
import { t } from '../../lib/product-map-labels.mjs'
import { MapPanel, MapPanelHeader, MapTypeIcon } from './ProductMapUI'
import { CardChips } from './TechTreeChips'
import type { TreeModel } from './TechTreeView'

type Props = {
 model: TreeModel
 chips: Record<string, Chips>
 types: Record<string, string | undefined>
 targets: string[]
 locale: string
 onSelect: (card: string) => void
}

export function ProductMapPathPanel({ model, chips, types, targets, locale, onSelect }: Props) {
 const mt = (key: string, values?: Record<string, string | number>) => t(key, values, locale)
 const { ranked, done } = prerequisites(model, targets)
 const name = (id: string) => model.cards.find(card => card.id === id)?.text ?? id
 const names = (list: string[]) => list.map(name).join(mt('path.listSep'))
 const withStatus = (status: Chips['status']) => ranked.map(entry => entry.card).filter(id => chips[id]?.status === status)
 const yours = withStatus('waiting')
 const going = withStatus('in-progress')
 const first = ranked.map(entry => entry.card).find(id => chips[id]?.startable)

 return <MapPanel aria-label={mt('path.label')} className="product-map-detail tt-path" data-testid="tech-tree.path-panel">
  <MapPanelHeader className="product-map-detail-header" title={<strong>{mt('path.label')}</strong>} />
  <section aria-label={mt('path.label')}>
   <h3>{mt('path.waitedOn', { n: ranked.length })}</h3>
   {yours.length > 0 && <button type="button" className="tt-now yours" data-testid="tech-tree.now-yours" onClick={() => onSelect(yours[0])}>
    <b>{mt('path.yours')}</b><span>{yours.length > 1 ? mt('path.yoursMore', { name: name(yours[0]), n: yours.length - 1 }) : name(yours[0])}</span></button>}
   {ranked.length > 0 && (first
    ? <button type="button" className="tt-now" data-testid="tech-tree.now" onClick={() => onSelect(first)}><b>{mt('path.start')}</b><span>{name(first)}</span></button>
    : <div className="tt-now none" data-testid="tech-tree.now"><b>{mt('path.noneStart')}</b>
       <span>{going.length ? mt('path.going', { names: names(going) }) : mt('path.allBlocked')}</span></div>)}
   <div className="tt-hint tt-sort" title={mt('path.sortRuleTitle')}>{mt('path.sortRule')}</div>
   {ranked.length === 0 && <p className="tt-empty">{mt('path.none')}</p>}
   {ranked.map((entry, i) => {
    const waits = chips[entry.card]?.blocked
     ? model.dependencies.filter(d => d.blocked === entry.card && chips[d.blocker]?.status !== 'done').map(d => d.blocker) : []
    return <button type="button" key={entry.card} className="tt-rank" data-rank={entry.card} onClick={() => onSelect(entry.card)}>
     <span className="tt-rank-line"><span className="tt-n">{i + 1}</span><MapTypeIcon type={types[entry.card] as never} /><span className="tt-name">{name(entry.card)}</span></span>
     <span className="tt-rank-tags"><CardChips chips={chips[entry.card]} locale={locale} /></span>
     <small>{targets.length > 1 && mt('path.reached', { n: entry.targetsReached })}{mt('path.distance', { n: entry.distance })}{waits.length > 0 && mt('path.waits', { names: names(waits) })}</small>
    </button>
   })}
  </section>
  {done.length > 0 && <section aria-label={mt('path.done', { n: done.length })}>
   <h3>{mt('path.done', { n: done.length })}</h3>
   {done.map(entry => <button type="button" key={entry.card} className="tt-rank done" data-done={entry.card} onClick={() => onSelect(entry.card)}>
    <span className="tt-rank-line"><MapTypeIcon type={types[entry.card] as never} /><span className="tt-name">{name(entry.card)}</span></span>
    <span className="tt-rank-tags"><CardChips chips={chips[entry.card]} locale={locale} /></span>
   </button>)}
  </section>}
 </MapPanel>
}

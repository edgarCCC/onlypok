'use client'
import { useMemo, useState } from 'react'
import { countCombos } from '@/lib/ranges/gto'
import { DEPTHS, SPOT_KINDS, heroesOf, mainAction, playedCombos, resolveSpot, sceneLabel, spotFamily, spotsFor, type Seat, type Spot, type SpotKind } from '@/lib/ranges/spots'
import { formatPct } from './actions'
import Matrix from './Matrix'

interface Choice { depth: number; kind: SpotKind; hero: Seat; scene: string }
const START: Choice = { depth: 100, kind: 'open', hero: 'BTN', scene: 'open' }

/** Parcourir les ranges : situation, héros, adversaire et profondeur à gauche, répartition cliquable, grille à droite. */
export default function Explorer({ spots }: { spots: Spot[] }) {
  const [choice, setChoice] = useState<Choice>(START)
  const [hover, setHover] = useState<string | null>(null)
  const [filter, setFilter] = useState<string[]>([])

  const spot = useMemo(() => resolveSpot(spots, choice.depth, choice.kind, choice.hero, choice.scene), [spots, choice])
  const heroes = useMemo(() => heroesOf(spots, choice.depth, choice.kind), [spots, choice.depth, choice.kind])
  const scenes = useMemo(() => (spot ? spotsFor(spots, choice.depth, choice.kind, spot.hero) : []), [spots, spot, choice.depth, choice.kind])
  const total = useMemo(() => (spot ? playedCombos(spot) : { played: 0, reaching: 0 }), [spot])

  /* Un réglage change : on garde le reste, et le spot affiché retombe sur la situation la plus proche qui existe. */
  const pick = (next: Partial<Choice>) => { setChoice((previous) => ({ ...previous, ...(spot ? { hero: spot.hero, scene: spot.scene } : {}), ...next })); setFilter([]); setHover(null) }
  const toggle = (label: string) => setFilter((previous) => (previous.includes(label) ? previous.filter((item) => item !== label) : [...previous, label]))

  if (!spot) return <div className="tr-main"><p className="t-2">Pas de range pour cette combinaison.</p></div>

  /* Avec un filtre, une main garde la couleur de son action filtrée la plus jouée ; sans filtre, une main mixte se découpe en bandes. */
  const shown = (hand: string) => spot.hands[hand].filter((part) => !filter.length || filter.includes(spot.actions[part.action].label))
  const actionOf = (hand: string) => {
    const top = shown(hand)[0]
    if (!top) return undefined
    const action = spot.actions[top.action]
    return action.family === 'fold' && shown(hand).length === 1 ? undefined : action.label
  }
  const mixOf = (hand: string) => (filter.length ? undefined : spot.hands[hand].map((part) => ({ family: spot.actions[part.action].family, pct: part.pct })))
  const hoverMix = hover ? spot.hands[hover] : []
  const hoverReach = hover ? spot.reach[hover] : undefined

  return (
    <div className="tr-main tr-main-explore">
      <aside className="tr-side" aria-label="Choisir une range">
        <div className="tr-side-block">
          <p className="t-caps">Situation</p>
          <div className="tr-chips" role="group" aria-label="Situation">
            {SPOT_KINDS.map((item) => <button key={item.id} type="button" className="tr-chip" aria-pressed={item.id === choice.kind} onClick={() => pick({ kind: item.id })}>{item.label}</button>)}
          </div>
        </div>
        <div className="tr-side-block">
          <p className="t-caps">Ta position</p>
          <div className="tr-chips" role="group" aria-label="Ta position">
            {heroes.map((seat) => <button key={seat} type="button" className="tr-chip" aria-pressed={seat === spot.hero} onClick={() => pick({ hero: seat })}>{seat}</button>)}
          </div>
        </div>
        {spot.kind !== 'open' && (
          <div className="tr-side-block">
            <p className="t-caps">{spot.kind === 'blinds' ? 'Ligne' : spot.kind === 'vsOpen' ? 'Qui open' : 'Qui 3-bet'}</p>
            <div className="tr-chips" role="group" aria-label="Adversaire">
              {scenes.map((item) => <button key={item.id} type="button" className="tr-chip" aria-pressed={item.id === spot.id} onClick={() => pick({ scene: item.scene })}>{sceneLabel(item)}</button>)}
            </div>
          </div>
        )}
        <div className="tr-side-block">
          <p className="t-caps">Profondeur</p>
          <div className="tr-chips" role="group" aria-label="Profondeur en blindes">
            {DEPTHS.map((item) => <button key={item} type="button" className="tr-chip" aria-pressed={item === spot.depth} onClick={() => pick({ depth: item })}>{item}</button>)}
          </div>
        </div>
        <div className="tr-side-block">
          <p className="t-caps">Répartition</p>
          <ul className="tr-stats-list">
            {spot.actions.map((action) => (
              <li key={action.label}>
                <button type="button" className="tr-stat" aria-pressed={filter.includes(action.label)} onClick={() => toggle(action.label)}>
                  <span className="tr-stat-top"><i data-fam={action.family} aria-hidden="true" />{action.text}<b>{action.pct === null ? '—' : formatPct(action.pct)}</b></span>
                  <span className="tr-stat-bar" aria-hidden="true"><i data-fam={action.family} style={{ transform: `scaleX(${(action.pct ?? 0) / 100})` }} /></span>
                </button>
              </li>
            ))}
          </ul>
          <p className="tr-total"><span>Range jouée</span><b>{total.played} combos sur {total.reaching}</b></p>
          {spot.approx && <p className="tr-side-note">Dans ce spot, la présence de chaque main est relevée de façon approchée.</p>}
        </div>
        <div className="tr-hover" aria-live="polite">
          {hover ? (
            <>
              <b>{hover}</b>
              <span>
                {hoverMix.length === 0 ? 'Absente de ce spot' : hoverMix.length === 1 ? spot.actions[hoverMix[0].action].text : `Moitié ${hoverMix.map((part) => spot.actions[part.action].text).join(', moitié ')}`}
                {hoverMix.length > 0 && ` · ${countCombos(hover)} combos`}
                {hoverReach !== undefined && ` · présente ${hoverReach} % du temps`}
              </span>
            </>
          ) : <span className="t-3">Survole une main pour lire son action.</span>}
        </div>
      </aside>
      <section className="tr-panel" aria-label={`${spot.title}, ${spot.depth} blindes`}>
        <header className="tr-panel-head">
          <div>
            <p className="t-caps">{SPOT_KINDS.find((item) => item.id === spot.kind)?.label}</p>
            <p className="tr-panel-title">{spot.title} · {spot.depth} bb</p>
          </div>
          {filter.length > 0 && <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setFilter([])}>Tout afficher</button>}
        </header>
        <Matrix actionOf={actionOf} mixOf={mixOf} family={spotFamily} absent={(hand) => !mainAction(spot, hand)} current={hover} revealed onHover={setHover} />
      </section>
    </div>
  )
}

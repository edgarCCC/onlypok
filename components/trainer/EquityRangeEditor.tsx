'use client'
// Éditeur de range du calculateur d'équité : la grille à peindre et trois raccourcis (top X %, range d'ouverture du site, tout effacer).
import { useRef, useState } from 'react'
import { rangePercent, topRange } from '@/lib/equity-range'
import { GTO } from '@/lib/ranges/gto'
import { POSITIONS, STACKS, familyOf, type Position } from './actions'
import Matrix from './Matrix'

export interface EquityRangeEditorProps {
  /** Numéro du joueur, à partir de 1. */
  player: number
  hands: ReadonlySet<string>
  onChange: (hands: Set<string>) => void
}

const TOP_STEPS = [5, 10, 20, 30, 50]
const fmt = (value: number) => value.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Les mains jouées dans une range d'ouverture du site : tout sauf ce qui se passe, et sauf les ajouts « Loosifie ». */
export function openingRange(position: Position, stack: number): string[] {
  const range = GTO[`${position}_${stack}`]
  if (!range) return []
  const hands = new Set<string>()
  for (const [action, list] of Object.entries(range)) {
    const family = familyOf(action)
    if (action === 'name' || family === 'fold' || family === 'loose') continue
    list.forEach((hand) => hands.add(hand))
  }
  return [...hands]
}

export default function EquityRangeEditor({ player, hands, onChange }: EquityRangeEditorProps) {
  const [position, setPosition] = useState<Position>('BTN')
  const [stack, setStack] = useState(100)
  /* Le premier contact d'un tracé décide s'il ajoute ou retire : on peint dans un seul sens, comme au pinceau. */
  const stroke = useRef<'add' | 'remove' | null>(null)

  const paint = (combo: string) => {
    if (stroke.current === null) stroke.current = hands.has(combo) ? 'remove' : 'add'
    if (stroke.current === 'add' ? hands.has(combo) : !hands.has(combo)) return
    const next = new Set(hands)
    if (stroke.current === 'add') next.add(combo)
    else next.delete(combo)
    onChange(next)
  }
  const percent = rangePercent([...hands])

  return (
    <>
      <div className="eq-range-head">
        <p className="t-caps">Range du joueur {player}</p>
        <p className="eq-range-size num">{hands.size} {hands.size > 1 ? 'mains' : 'main'} · {fmt(percent)} %</p>
      </div>
      <div className="eq-range-grid" onPointerDownCapture={() => { stroke.current = null }}>
        <Matrix actionOf={(combo) => (hands.has(combo) ? 'Raise' : undefined)} revealed onPaint={paint} />
      </div>
      <p className="sr" aria-live="polite">{hands.size === 0 ? 'Range vide' : `Range : ${[...hands].join(', ')}`}</p>
      <p className="eq-hint">Clique ou glisse sur la grille pour ajouter des mains. Repars d’une main déjà choisie pour en retirer.</p>

      <div className="eq-range-tools">
        <div className="eq-range-tool">
          <span className="t-caps">Meilleures mains</span>
          <div className="ui-seg" role="group" aria-label="Meilleures mains, en pourcentage">
            {TOP_STEPS.map((step) => <button key={step} type="button" className="ui-seg-item num" onClick={() => onChange(new Set(topRange(step)))}>{step} %</button>)}
          </div>
        </div>
        <div className="eq-range-tool">
          <span className="t-caps">Range d’open</span>
          <div className="eq-range-preset">
            <label><span className="sr">Position</span>
              <select value={position} onChange={(event) => setPosition(event.target.value as Position)}>
                {POSITIONS.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label><span className="sr">Profondeur</span>
              <select value={stack} onChange={(event) => setStack(Number(event.target.value))}>
                {STACKS.map((value) => <option key={value} value={value}>{value} bb</option>)}
              </select>
            </label>
            <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => onChange(new Set(openingRange(position, stack)))}>Charger</button>
          </div>
        </div>
        <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm eq-range-clear" disabled={hands.size === 0} onClick={() => onChange(new Set())}>Tout effacer</button>
      </div>
    </>
  )
}

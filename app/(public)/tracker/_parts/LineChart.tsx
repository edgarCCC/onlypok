// Courbe en SVG, sans bibliothèque : une ligne, son aire, une ligne de base, et les valeurs extrêmes en légende.
import type { CurvePoint } from '@/lib/tracker/stats'
import { dayText, euro } from './format'

export interface LineChartProps {
  points: readonly CurvePoint[]
  /** Valeur de référence tracée en pointillés : 0 pour un profit, la bankroll de départ pour une bankroll. */
  baseline?: number
  label: string
  height?: number
}

const WIDTH = 1000
const PAD = 6

export default function LineChart({ points, baseline = 0, label, height = 220 }: LineChartProps) {
  if (points.length < 2) return <p className="tk-chart-empty t-2">La courbe apparaît à partir de deux jours de jeu.</p>
  const values = points.map((point) => point.value)
  const min = Math.min(...values, baseline)
  const max = Math.max(...values, baseline)
  const span = max - min || 1
  const x = (index: number) => (index / (points.length - 1)) * WIDTH
  const y = (value: number) => PAD + (1 - (value - min) / span) * (height - PAD * 2)
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ')
  const last = points[points.length - 1]
  const up = last.value >= baseline
  return (
    <figure className="tk-chart" data-trend={up ? 'up' : 'down'}>
      <svg viewBox={`0 0 ${WIDTH} ${height}`} preserveAspectRatio="none" role="img" style={{ height }}
        aria-label={`${label} : de ${euro(points[0].value, 0)} le ${dayText(points[0].date)} à ${euro(last.value, 0)} le ${dayText(last.date)}, entre ${euro(Math.min(...values), 0)} et ${euro(Math.max(...values), 0)}`}>
        <path className="tk-chart-area" d={`${line} L${WIDTH},${y(baseline).toFixed(1)} L0,${y(baseline).toFixed(1)} Z`} />
        <line className="tk-chart-base" x1="0" x2={WIDTH} y1={y(baseline)} y2={y(baseline)} vectorEffect="non-scaling-stroke" />
        <path className="tk-chart-line" d={line} vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="tk-chart-axis num">
        <span>{dayText(points[0].date)}</span>
        <span>Plus bas {euro(Math.min(...values), 0)} · Plus haut {euro(Math.max(...values), 0)}</span>
        <span>{dayText(last.date)}</span>
      </figcaption>
    </figure>
  )
}

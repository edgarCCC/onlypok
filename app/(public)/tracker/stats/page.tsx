'use client'
// Stats par position : VPIP, PFR, 3-bet et vol à chaque place de la table, filtrés par genre de partie, taille de table et période.
import Link from 'next/link'
import { useMemo, useState } from 'react'
import FourAcesLoader from '@/components/FourAcesLoader'
import { GAMES, PERIODS, sumPositionStats, type Game, type Period, type PositionLine } from '@/lib/tracker/stats'
import type { Position, TableSize } from '@/lib/tracker/types'
import { percentText } from '../_parts/format'
import { useTracker } from '../_parts/TrackerData'
import { EmptyTracker } from '../_parts/TrackerFrame'

/* En dessous, un pourcentage bouge encore beaucoup d'une session à l'autre. */
const LOW_SAMPLE = 100
const SIZES: { id: TableSize | 'all'; label: string }[] = [
  { id: 'full', label: '6 joueurs et plus' }, { id: 'short', label: '3 à 5' }, { id: 'hu', label: 'Tête-à-tête' }, { id: 'all', label: 'Toutes' },
]
const POSITION_NAME: Record<Position, string> = { UTG: 'Under the gun', MP: 'Middle position', CO: 'Cutoff', BTN: 'Bouton', SB: 'Petite blind', BB: 'Grosse blind' }
const AXIS = [0, 25, 50, 75, 100]

const handsText = (hands: number) => `${hands.toLocaleString('fr-FR')} ${hands > 1 ? 'mains' : 'main'}`

function PositionName({ line }: { line: PositionLine }) {
  return line.position === 'all' ? <>Toutes</> : <abbr title={POSITION_NAME[line.position]}>{line.position}</abbr>
}

/** Un pourcentage et son nombre d'occasions, pour lire la taille de l'échantillon à côté du chiffre. */
function Rate({ value, chances }: { value: number | null; chances: number }) {
  return <>{percentText(value)}<span className="tk-occ">sur {chances.toLocaleString('fr-FR')}</span></>
}

/** VPIP et PFR par position, en barres imbriquées : les mains relancées sont une partie des mains jouées. */
function PositionBars({ lines }: { lines: PositionLine[] }) {
  return (
    <figure className="tk-bars" aria-hidden="true">
      <div className="tk-bars-legend">
        <span><i className="tk-swatch is-vpip" />VPIP</span>
        <span><i className="tk-swatch is-pfr" />PFR</span>
      </div>
      <ul className="tk-bars-list">
        {lines.map((line) => (
          <li key={line.position} className="tk-bars-row" data-low={line.hands < LOW_SAMPLE || undefined}
            title={`${line.position} : VPIP ${percentText(line.vpipPct)}, PFR ${percentText(line.pfrPct)}, ${handsText(line.hands)}`}>
            <span className="tk-bars-pos">{line.position}</span>
            <span className="tk-bars-track">
              <span className="tk-bar is-vpip" style={{ width: `${line.vpipPct ?? 0}%` }} />
              <span className="tk-bar is-pfr" style={{ width: `${line.pfrPct ?? 0}%` }} />
            </span>
            <span className="tk-bars-val num">{percentText(line.vpipPct)}<span>{percentText(line.pfrPct)}</span></span>
          </li>
        ))}
      </ul>
      <div className="tk-bars-row tk-bars-axis num">
        <span />
        <span className="tk-bars-ticks">{AXIS.map((tick) => <span key={tick} style={{ left: `${tick}%` }}>{tick} %</span>)}</span>
        <span />
      </div>
    </figure>
  )
}

export default function TrackerPositions() {
  const { positions } = useTracker()
  const [game, setGame] = useState<Game>('all')
  const [period, setPeriod] = useState<Period>('all')
  const [size, setSize] = useState<TableSize | 'all' | null>(null)
  const now = useMemo(() => new Date(), [])

  /* Par défaut, la taille de table la plus jouée : un BTN en tête-à-tête ne se compare pas à un BTN à 6. */
  const mostPlayed = useMemo(() => {
    const hands = { full: 0, short: 0, hu: 0 }
    for (const row of positions.rows) hands[row.table_size] += Number(row.hands) || 0
    return (Object.keys(hands) as TableSize[]).reduce((best, key) => (hands[key] > hands[best] ? key : best), 'full')
  }, [positions.rows])
  const tableSize = size ?? mostPlayed
  const { lines, total } = useMemo(() => sumPositionStats(positions.rows, { game, period, tableSize }, now), [positions.rows, game, period, tableSize, now])

  if (positions.status === 'loading') return <FourAcesLoader fullPage={false} />
  if (positions.status === 'missing') return <p className="t-2 tk-state">Stats par position bientôt disponibles.</p>
  if (positions.status === 'error') return <p className="ui-field-error tk-state" role="alert">Tes stats par position n’ont pas pu se charger. Recharge la page.</p>
  if (positions.rows.length === 0) {
    return <EmptyTracker title="Importe tes historiques pour voir tes stats par position" text="Le bouton « Importer », en haut à droite, lit tes mains Winamax et Betclic. Un tournoi déjà importé avant cet écran doit être réimporté pour avoir ses positions." />
  }

  return (
    <>
      <div className="tk-filters">
        <div className="ui-seg" role="group" aria-label="Genre de partie">
          {GAMES.map((item) => <button key={item.id} type="button" className="ui-seg-item" aria-pressed={game === item.id} onClick={() => setGame(item.id)}>{item.label}</button>)}
          <Link href="/tracker/cash" className="ui-seg-item">Cash game</Link>
        </div>
        <div className="ui-seg" role="group" aria-label="Période">
          {PERIODS.map((item) => <button key={item.id} type="button" className="ui-seg-item" aria-pressed={period === item.id} onClick={() => setPeriod(item.id)}>{item.label}</button>)}
        </div>
        <div className="ui-seg" role="group" aria-label="Joueurs à table">
          {SIZES.map((item) => <button key={item.id} type="button" className="ui-seg-item" aria-pressed={tableSize === item.id} onClick={() => setSize(item.id)}>{item.label}</button>)}
        </div>
      </div>

      {total.hands === 0 ? (
        <EmptyTracker title="Aucune main pour ces filtres" text="Élargis la période, ou change de genre de partie ou de taille de table.">
          <button type="button" className="ui-btn ui-btn-secondary" onClick={() => { setGame('all'); setPeriod('all'); setSize('all') }}>Retirer les filtres</button>
        </EmptyTracker>
      ) : (
        <section className="tk-section" aria-labelledby="tk-positions">
          <div className="tk-section-head">
            <h2 id="tk-positions" className="t-heading">Par position</h2>
            <p className="tk-note">{handsText(total.hands)} · moins de {LOW_SAMPLE} mains : échantillon faible</p>
          </div>
          <PositionBars lines={lines} />
          <div className="tk-scroll">
            <table className="tk-table tk-pos-table">
              <caption className="sr">Stats préflop par position : mains, VPIP, PFR, 3-bet et vol</caption>
              <thead>
                <tr>
                  <th scope="col">Position</th><th scope="col" className="r">Mains</th><th scope="col" className="r">VPIP</th>
                  <th scope="col" className="r">PFR</th><th scope="col" className="r">3-bet</th><th scope="col" className="r">Vol</th>
                </tr>
              </thead>
              <tbody>
                {[...lines, total].map((line) => (
                  <tr key={line.position} className={line.position === 'all' ? 'is-total' : undefined}>
                    <th scope="row"><PositionName line={line} /></th>
                    <td className="r">
                      {line.hands.toLocaleString('fr-FR')}
                      {line.hands < LOW_SAMPLE && <span className="tk-occ">échantillon faible</span>}
                    </td>
                    <td className="r">{percentText(line.vpipPct)}</td>
                    <td className="r">{percentText(line.pfrPct)}</td>
                    <td className="r"><Rate value={line.threeBetPct} chances={line.threebetOpp} /></td>
                    <td className="r">{line.stealOpp === 0 ? '—' : <Rate value={line.stealPct} chances={line.stealOpp} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tk-note">3-bet : sur-relance face à une seule relance. Vol : open du cutoff, du bouton ou de la petite blind quand personne n’est entré avant toi.</p>
        </section>
      )}
    </>
  )
}

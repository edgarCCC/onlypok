'use client'
// Tournois : des filtres, les chiffres qui les suivent, la courbe de profit, le détail par room et format, puis la liste.
import { useMemo, useState } from 'react'
import {
  BUY_IN_BANDS, FORMAT_LABEL, GAMES, NO_FILTER, PERIODS, ROOM_LABEL, breakdown, byBuyIn, byMonth, byWeekday, filterTournaments, finishes, profitCurve, summarize, swings,
  type BuyInBand, type Played, type Slice, type TournamentFilter,
} from '@/lib/tracker/stats'
import Link from 'next/link'
import type { Room, TournamentFormat } from '@/lib/tracker/types'
import { dayText, durationText, euro, percentText, placementText, pnlClass, signedEuro } from '../_parts/format'
import LineChart from '../_parts/LineChart'
import { useTracker } from '../_parts/TrackerData'
import { EmptyTracker } from '../_parts/TrackerFrame'

type Sort = 'date' | 'profit' | 'buyin'
const SORTS: { id: Sort; label: string }[] = [{ id: 'date', label: 'Plus récents' }, { id: 'profit', label: 'Meilleur résultat' }, { id: 'buyin', label: 'Plus gros buy-in' }]
const PAGE = 50
const ROOMS: (Room | 'all')[] = ['all', 'winamax', 'betclic']

function sorted(list: readonly Played[], sort: Sort): Played[] {
  const copy = [...list]
  if (sort === 'profit') return copy.sort((a, b) => b.profit - a.profit)
  if (sort === 'buyin') return copy.sort((a, b) => b.buyIn - a.buyIn)
  return copy.sort((a, b) => b.date.localeCompare(a.date))
}

/** Un tableau de tranches : par mois, par buy-in ou par jour. */
function SliceTable({ title, first, slices }: { title: string; first: string; slices: Slice[] }) {
  return (
    <div>
      <p className="t-caps tk-sub">{title}</p>
      <div className="tk-scroll">
        <table className="tk-table">
          <thead><tr><th>{first}</th><th className="r">Tournois</th><th className="r">Profit</th><th className="r">ROI</th><th className="r">Places payées</th></tr></thead>
          <tbody>
            {slices.map((slice) => (
              <tr key={slice.key}>
                <td className="cap">{slice.label}</td>
                <td className="r">{slice.summary.count}</td>
                <td className={`r ${pnlClass(slice.summary.profit)}`}>{signedEuro(slice.summary.profit, 0)}</td>
                <td className={`r ${pnlClass(slice.summary.roi ?? 0)}`}>{percentText(slice.summary.roi, true)}</td>
                <td className="r">{percentText(slice.summary.itm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function TrackerTournaments() {
  const { tournaments } = useTracker()
  const [filter, setFilter] = useState<TournamentFilter>(NO_FILTER)
  const [sort, setSort] = useState<Sort>('date')
  const [shown, setShown] = useState(PAGE)
  const now = useMemo(() => new Date(), [])

  const list = useMemo(() => filterTournaments(tournaments, filter, now), [tournaments, filter, now])
  const summary = useMemo(() => summarize(list), [list])
  const curve = useMemo(() => profitCurve(list), [list])
  const lines = useMemo(() => breakdown(list), [list])
  const swing = useMemo(() => swings(list), [list])
  const finish = useMemo(() => finishes(list), [list])
  const months = useMemo(() => byMonth(list), [list])
  const bands = useMemo(() => byBuyIn(list), [list])
  const weekdays = useMemo(() => byWeekday(list), [list])
  const rows = useMemo(() => sorted(list, sort), [list, sort])
  const formats = useMemo(() => (Object.keys(FORMAT_LABEL) as TournamentFormat[]).filter((format) => tournaments.some((item) => item.format === format)), [tournaments])
  const change = (patch: Partial<TournamentFilter>) => { setFilter((previous) => ({ ...previous, ...patch })); setShown(PAGE) }

  if (tournaments.length === 0) {
    return <EmptyTracker title="Aucun tournoi importé" text="Importe tes historiques Winamax ou Betclic avec le bouton « Importer », en haut à droite." />
  }

  return (
    <>
      <div className="tk-filters">
        <div className="ui-seg" role="group" aria-label="Genre de partie">
          {GAMES.map((item) => <button key={item.id} type="button" className="ui-seg-item" aria-pressed={filter.game === item.id} onClick={() => change({ game: item.id, format: 'all' })}>{item.label}</button>)}
          <Link href="/tracker/cash" className="ui-seg-item">Cash game</Link>
        </div>
        <div className="ui-seg" role="group" aria-label="Période">
          {PERIODS.map((item) => <button key={item.id} type="button" className="ui-seg-item" aria-pressed={filter.period === item.id} onClick={() => change({ period: item.id })}>{item.label}</button>)}
        </div>
        <div className="ui-seg" role="group" aria-label="Room">
          {ROOMS.map((room) => <button key={room} type="button" className="ui-seg-item" aria-pressed={filter.room === room} onClick={() => change({ room })}>{room === 'all' ? 'Toutes' : ROOM_LABEL[room]}</button>)}
        </div>
        <label><span className="sr">Format</span>
          <select className="tk-select" value={filter.format} onChange={(event) => change({ format: event.target.value as TournamentFormat | 'all' })}>
            <option value="all">Tous les formats</option>
            {formats.map((format) => <option key={format} value={format}>{FORMAT_LABEL[format]}</option>)}
          </select>
        </label>
        <label><span className="sr">Buy-in</span>
          <select className="tk-select" value={filter.band} onChange={(event) => change({ band: event.target.value as BuyInBand })}>
            {BUY_IN_BANDS.map((band) => <option key={band.id} value={band.id}>{band.label}</option>)}
          </select>
        </label>
      </div>

      {list.length === 0 ? (
        <EmptyTracker title="Aucun tournoi pour ces filtres" text="Élargis la période ou retire un filtre.">
          <button type="button" className="ui-btn ui-btn-secondary" onClick={() => change(NO_FILTER)}>Retirer les filtres</button>
        </EmptyTracker>
      ) : (
        <>
          <section className="tk-section" aria-label="Chiffres des tournois affichés">
            <dl className="tk-kpis">
              <div className="tk-kpi"><dt>Profit</dt><dd className={pnlClass(summary.profit)}>{signedEuro(summary.profit, 0)}</dd><span className="tk-kpi-sub">{euro(summary.buyIns, 0)} de buy-ins</span></div>
              <div className="tk-kpi"><dt>ROI</dt><dd className={pnlClass(summary.roi ?? 0)}>{percentText(summary.roi, true)}</dd><span className="tk-kpi-sub">{summary.count} {summary.count > 1 ? 'tournois' : 'tournoi'}</span></div>
              <div className="tk-kpi"><dt>Places payées</dt><dd>{percentText(summary.itm)}</dd><span className="tk-kpi-sub">{summary.cashed} sur {summary.finished}</span></div>
              <div className="tk-kpi"><dt>Buy-in moyen</dt><dd>{summary.averageBuyIn === null ? '—' : euro(summary.averageBuyIn)}</dd><span className="tk-kpi-sub">Meilleur résultat {summary.bestProfit === null ? '—' : signedEuro(summary.bestProfit, 0)}</span></div>
            </dl>
            <dl className="tk-kpis">
              <div className="tk-kpi"><dt>Gain horaire</dt><dd className={pnlClass(summary.hourly ?? 0)}>{summary.hourly === null ? '—' : signedEuro(summary.hourly)}</dd><span className="tk-kpi-sub">{Math.round(summary.hours)} h de jeu</span></div>
              <div className="tk-kpi"><dt>VPIP</dt><dd>{percentText(summary.vpipPct)}</dd><span className="tk-kpi-sub">mains jouées de ton plein gré</span></div>
              <div className="tk-kpi"><dt>PFR</dt><dd>{percentText(summary.pfrPct)}</dd><span className="tk-kpi-sub">mains relancées avant le flop</span></div>
              <div className="tk-kpi"><dt>Sur-relance</dt><dd>{percentText(summary.threeBetPct)}</dd><span className="tk-kpi-sub">{summary.hands.toLocaleString('fr-FR')} mains lues</span></div>
            </dl>
          </section>

          <section className="tk-section" aria-labelledby="tk-curve">
            <h2 id="tk-curve" className="t-heading">Profit cumulé</h2>
            <div className="tk-panel"><LineChart points={curve} label="Profit cumulé" /></div>
          </section>

          <section className="tk-section" aria-labelledby="tk-swings">
            <h2 id="tk-swings" className="t-heading">Séries et variance</h2>
            <dl className="tk-kpis">
              <div className="tk-kpi"><dt>Pire baisse</dt><dd className={swing.maxDrawdown > 0 ? 'ui-loss' : ''}>{swing.maxDrawdown > 0 ? `−${euro(swing.maxDrawdown, 0)}` : euro(0, 0)}</dd><span className="tk-kpi-sub">{swing.currentDrawdown > 0 ? `${euro(swing.currentDrawdown, 0)} sous ton sommet aujourd’hui` : 'Tu es à ton sommet'}</span></div>
              <div className="tk-kpi"><dt>Plus longue série sans place payée</dt><dd>{swing.longestDry}</dd><span className="tk-kpi-sub">{swing.currentDry} en cours</span></div>
              <div className="tk-kpi"><dt>Plus gros gain</dt><dd className="ui-gain">{swing.biggestWin === null ? '—' : signedEuro(swing.biggestWin, 0)}</dd><span className="tk-kpi-sub">Plus grosse perte {swing.biggestLoss === null ? '—' : signedEuro(swing.biggestLoss, 0)}</span></div>
              <div className="tk-kpi"><dt>Résultat moyen</dt><dd className={pnlClass(swing.averageProfit ?? 0)}>{swing.averageProfit === null ? '—' : signedEuro(swing.averageProfit)}</dd><span className="tk-kpi-sub">par tournoi, écart type {swing.deviation === null ? '—' : euro(swing.deviation, 0)}</span></div>
            </dl>
          </section>

          {finish.ranked > 0 && (
            <section className="tk-section" aria-labelledby="tk-finishes">
              <h2 id="tk-finishes" className="t-heading">Classements</h2>
              <dl className="tk-kpis">
                <div className="tk-kpi"><dt>Victoires</dt><dd>{finish.wins}</dd><span className="tk-kpi-sub">{finish.podiums} {finish.podiums > 1 ? 'podiums' : 'podium'} hors Spins</span></div>
                <div className="tk-kpi"><dt>Dans les 10 % du haut</dt><dd>{percentText(Math.round((finish.topTenth / finish.ranked) * 1000) / 10)}</dd><span className="tk-kpi-sub">{finish.topTenth} sur {finish.ranked}</span></div>
                <div className="tk-kpi"><dt>Classement moyen</dt><dd>{finish.averagePercentile === null ? '—' : `${finish.averagePercentile.toLocaleString('fr-FR')} %`}</dd><span className="tk-kpi-sub">du field. Plus c’est bas, mieux c’est</span></div>
                <div className="tk-kpi"><dt>Sorties dans la première moitié</dt><dd>{percentText(Math.round((finish.earlyExits / finish.ranked) * 1000) / 10)}</dd><span className="tk-kpi-sub">{finish.earlyExits} sur {finish.ranked}</span></div>
              </dl>
              {finish.ranked < list.length && <p className="tk-note">Calculé sur les {finish.ranked} tournois dont la taille du field est connue. Betclic ne la donne pas pour ses tournois.</p>}
            </section>
          )}

          <section className="tk-section" aria-labelledby="tk-breakdown">
            <h2 id="tk-breakdown" className="t-heading">Par room et par format</h2>
            <div className="tk-scroll">
              <table className="tk-table">
                <thead><tr><th>Room</th><th>Format</th><th className="r">Tournois</th><th className="r">Profit</th><th className="r">ROI</th><th className="r">Places payées</th><th className="r">Buy-in moyen</th></tr></thead>
                <tbody>
                  {lines.map((line) => (
                    <tr key={`${line.room}-${line.format}`} className={line.format === 'total' ? 'is-total' : 'is-sub'}>
                      <td><span className="tk-room" data-room={line.room}>{ROOM_LABEL[line.room]}</span></td>
                      <td className={line.format === 'total' ? '' : 'dim'}>{line.format === 'total' ? 'Tous les formats' : FORMAT_LABEL[line.format]}</td>
                      <td className="r">{line.summary.count}</td>
                      <td className={`r ${pnlClass(line.summary.profit)}`}>{signedEuro(line.summary.profit, 0)}</td>
                      <td className={`r ${pnlClass(line.summary.roi ?? 0)}`}>{percentText(line.summary.roi, true)}</td>
                      <td className="r">{percentText(line.summary.itm)}</td>
                      <td className="r">{line.summary.averageBuyIn === null ? '—' : euro(line.summary.averageBuyIn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="tk-section" aria-labelledby="tk-slices">
            <h2 id="tk-slices" className="t-heading">Par mois, par buy-in, par jour</h2>
            <SliceTable title="Mois par mois" first="Mois" slices={months} />
            <div className="tk-two">
              <SliceTable title="Par tranche de buy-in" first="Buy-in" slices={bands} />
              <SliceTable title="Par jour de la semaine" first="Jour" slices={weekdays} />
            </div>
          </section>

          <section className="tk-section" aria-labelledby="tk-list">
            <div className="tk-section-head">
              <h2 id="tk-list" className="t-heading">{list.length} {list.length > 1 ? 'tournois' : 'tournoi'}</h2>
              <label><span className="sr">Trier</span>
                <select className="tk-select" value={sort} onChange={(event) => { setSort(event.target.value as Sort); setShown(PAGE) }}>
                  {SORTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select>
              </label>
            </div>
            <div className="tk-scroll">
              <table className="tk-table">
                <thead><tr><th>Date</th><th>Tournoi</th><th>Room</th><th className="r">Buy-in</th><th className="r">Classement</th><th className="r">Primes</th><th className="r">Durée</th><th className="r">Résultat</th></tr></thead>
                <tbody>
                  {rows.slice(0, shown).map((item) => (
                    <tr key={item.key}>
                      <td className="dim">{dayText(item.date)}</td>
                      <td className="name" title={item.name}>{item.name}<span className="tk-tag">{FORMAT_LABEL[item.format]}</span></td>
                      <td><span className="tk-room" data-room={item.room}>{ROOM_LABEL[item.room]}</span></td>
                      <td className="r">{euro(item.buyIn)}</td>
                      <td className={`r ${item.placement === null ? 'dim' : ''}`}>{placementText(item.placement, item.fieldSize)}</td>
                      <td className="r dim">{item.bountiesWon > 0 ? euro(item.bountiesWon) : '—'}</td>
                      <td className="r dim">{durationText(item.durationSecs)}</td>
                      <td className={`r ${pnlClass(item.profit)}`}>{signedEuro(item.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="tk-foot">
              <span>{Math.min(shown, rows.length)} affichés sur {rows.length}</span>
              {shown < rows.length && <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setShown((value) => value + PAGE)}>Afficher {Math.min(PAGE, rows.length - shown)} de plus</button>}
            </div>
          </section>
        </>
      )}
    </>
  )
}

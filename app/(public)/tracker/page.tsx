'use client'
// Vue d'ensemble : la bankroll et sa courbe, quatre chiffres sur la période choisie, puis les derniers résultats.
import Link from 'next/link'
import { useMemo, useState } from 'react'
import { GAMES, PERIODS, cashProfit, computeBankroll, filterTournaments, NO_FILTER, periodStart, recentResults, summarize, type Game, type Period } from '@/lib/tracker/stats'
import { dayText, durationText, euro, percentText, pnlClass, signedEuro } from './_parts/format'
import LineChart from './_parts/LineChart'
import { useTracker } from './_parts/TrackerData'
import { EmptyTracker } from './_parts/TrackerFrame'

const SOURCE_LABEL = { winamax: 'Winamax', betclic: 'Betclic', cash: 'Cash' } as const

export default function TrackerOverview() {
  const { tournaments, sessions, transactions, initialBankroll } = useTracker()
  const [period, setPeriod] = useState<Period>('all')
  /* Le genre de partie regardé : tout, les tournois, les Spins, ou le cash game. */
  const [game, setGame] = useState<Game | 'cash'>('all')
  const now = useMemo(() => new Date(), [])

  const bankroll = useMemo(() => computeBankroll({ initial: initialBankroll, tournaments, sessions, transactions }), [initialBankroll, tournaments, sessions, transactions])
  const inPeriod = useMemo(() => (game === 'cash' ? [] : filterTournaments(tournaments, { ...NO_FILTER, period, game }, now)), [tournaments, period, game, now])
  const summary = useMemo(() => summarize(inPeriod), [inPeriod])
  const start = periodStart(period, now)
  const curve = start ? bankroll.curve.filter((point) => point.date >= start) : bankroll.curve
  // Référence de la couleur et des pointillés : la bankroll juste avant la période (le départ pour « Tout »), pas le premier jour affiché
  const curveBase = start ? (bankroll.curve.filter((point) => point.date < start).at(-1)?.value ?? bankroll.initial) : bankroll.initial
  const cashInPeriod = useMemo(() => sessions.filter((session) => !start || session.date.slice(0, 10) >= start), [sessions, start])
  const cash = useMemo(() => {
    const profit = cashInPeriod.reduce((sum, session) => sum + cashProfit(session), 0)
    const minutes = cashInPeriod.reduce((sum, session) => sum + (session.duration ?? 0), 0)
    return { profit, minutes, won: cashInPeriod.filter((session) => cashProfit(session) > 0).length, hourly: minutes > 0 ? profit / (minutes / 60) : null }
  }, [cashInPeriod])
  const recent = useMemo(
    () => recentResults(game === 'cash' ? [] : filterTournaments(tournaments, { ...NO_FILTER, game }, now), game === 'all' || game === 'cash' ? sessions : []),
    [tournaments, sessions, game, now],
  )

  if (tournaments.length === 0 && sessions.length === 0 && transactions.length === 0) {
    return (
      <EmptyTracker title="Rien à afficher pour l’instant" text="Importe tes historiques Winamax ou Betclic avec le bouton « Importer », en haut à droite. Tes tournois, ton profit et ta bankroll apparaissent tout de suite.">
        <Link href="/tracker/cash" className="ui-btn ui-btn-secondary">Noter une session de cash</Link>
        <Link href="/tracker/bankroll" className="ui-btn ui-btn-secondary">Régler ma bankroll de départ</Link>
      </EmptyTracker>
    )
  }

  return (
    <>
      <section className="tk-section" aria-labelledby="tk-bankroll">
        <div className="tk-section-head">
          <h2 id="tk-bankroll" className="t-heading">Bankroll</h2>
          <Link href="/tracker/bankroll" className="tk-more">Dépôts, retraits et départ</Link>
        </div>
        <div className="tk-hero">
          <div>
            <p className="tk-hero-num">{euro(bankroll.current, 0)}</p>
            <p className="tk-hero-sub">Le jeu t’a rapporté <b className={pnlClass(bankroll.played)}>{signedEuro(bankroll.played, 0)}</b></p>
            <dl className="tk-lines">
              <div><dt>Départ</dt><dd>{euro(bankroll.initial, 0)}</dd></div>
              <div><dt>Tournois</dt><dd className={pnlClass(bankroll.tournaments)}>{signedEuro(bankroll.tournaments, 0)}</dd></div>
              <div><dt>Cash</dt><dd className={pnlClass(bankroll.cash)}>{signedEuro(bankroll.cash, 0)}</dd></div>
              <div><dt>Dépôts moins retraits</dt><dd>{signedEuro(bankroll.transfers, 0)}</dd></div>
            </dl>
          </div>
          <LineChart points={curve} baseline={curveBase} label="Bankroll" />
        </div>
      </section>

      <section className="tk-section" aria-labelledby="tk-period">
        <div className="tk-section-head">
          <h2 id="tk-period" className="t-heading">Résultats</h2>
          <div className="tk-filters tk-filters-inline">
            <div className="ui-seg" role="group" aria-label="Genre de partie">
              {GAMES.map((item) => <button key={item.id} type="button" className="ui-seg-item" aria-pressed={game === item.id} onClick={() => setGame(item.id)}>{item.label}</button>)}
              <button type="button" className="ui-seg-item" aria-pressed={game === 'cash'} onClick={() => setGame('cash')}>Cash game</button>
            </div>
            <div className="ui-seg" role="group" aria-label="Période">
              {PERIODS.map((item) => <button key={item.id} type="button" className="ui-seg-item" aria-pressed={period === item.id} onClick={() => setPeriod(item.id)}>{item.label}</button>)}
            </div>
          </div>
        </div>
        {game === 'cash' ? (
          <>
            <dl className="tk-kpis">
              <div className="tk-kpi"><dt>Profit</dt><dd className={pnlClass(cash.profit)}>{signedEuro(cash.profit, 0)}</dd><span className="tk-kpi-sub">{cashInPeriod.length} {cashInPeriod.length > 1 ? 'sessions' : 'session'}</span></div>
              <div className="tk-kpi"><dt>Sessions gagnantes</dt><dd>{cash.won} sur {cashInPeriod.length}</dd></div>
              <div className="tk-kpi"><dt>Temps de jeu</dt><dd>{durationText(cash.minutes * 60)}</dd></div>
              <div className="tk-kpi"><dt>Gain horaire</dt><dd className={pnlClass(cash.hourly ?? 0)}>{cash.hourly === null ? '—' : signedEuro(cash.hourly)}</dd></div>
            </dl>
            <Link href="/tracker/cash" className="tk-more">Toutes les sessions de cash, et en ajouter une</Link>
          </>
        ) : (
          <>
            <dl className="tk-kpis">
              <div className="tk-kpi"><dt>Profit</dt><dd className={pnlClass(summary.profit)}>{signedEuro(summary.profit, 0)}</dd><span className="tk-kpi-sub">{euro(summary.buyIns, 0)} de buy-ins</span></div>
              <div className="tk-kpi"><dt>ROI</dt><dd className={pnlClass(summary.roi ?? 0)}>{percentText(summary.roi, true)}</dd><span className="tk-kpi-sub">{summary.count} {game === 'spin' ? (summary.count > 1 ? 'Spins' : 'Spin') : summary.count > 1 ? 'tournois' : 'tournoi'}</span></div>
              <div className="tk-kpi"><dt>Places payées</dt><dd>{percentText(summary.itm)}</dd><span className="tk-kpi-sub">{summary.cashed} sur {summary.finished}</span></div>
              <div className="tk-kpi"><dt>Gain horaire</dt><dd className={pnlClass(summary.hourly ?? 0)}>{summary.hourly === null ? '—' : signedEuro(summary.hourly)}</dd><span className="tk-kpi-sub">{Math.round(summary.hours)} h de jeu</span></div>
            </dl>
            <Link href="/tracker/tournois" className="tk-more">Tous les tournois, les filtres, les séries et le détail par room</Link>
          </>
        )}
      </section>

      <section className="tk-section" aria-labelledby="tk-recent">
        <h2 id="tk-recent" className="t-heading">Derniers résultats</h2>
        <div className="tk-scroll">
          <table className="tk-table">
            <thead><tr><th>Date</th><th>Source</th><th>Partie</th><th className="r">Résultat</th></tr></thead>
            <tbody>
              {recent.length === 0 && <tr><td colSpan={4} className="dim">Aucun résultat pour ce genre de partie.</td></tr>}
              {recent.map((result) => (
                <tr key={result.key}>
                  <td className="dim">{dayText(result.date, false)}</td>
                  <td><span className="tk-room" data-room={result.source}>{SOURCE_LABEL[result.source]}</span></td>
                  <td className="name">{result.label}{result.source !== 'cash' && <span className="tk-tag">{result.detail}</span>}</td>
                  <td className={`r ${pnlClass(result.profit)}`}>{signedEuro(result.profit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

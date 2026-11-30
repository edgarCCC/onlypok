'use client'
// Revenus : ce qui te revient, ce que les élèves ont payé et ce qu'OnlyPok prélève ; puis douze mois, les contenus qui rapportent, et chaque vente.
import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { Download, Search } from 'lucide-react'
import FourAcesLoader from '@/components/FourAcesLoader'
import { useUser } from '@/hooks/useUser'
import { TYPE_LABEL, byType, filterSales, monthly, toCsv, topContents, toSale, totals, type RawPurchase, type Sale, type SaleType } from './revenue'
import type { Balance } from '@/lib/payouts'
import './revenue.css'

/* Repères de la micro-entreprise repris de l'ancienne page : plafond de chiffre d'affaires et franchise de TVA. */
const MICRO_THRESHOLD = 77700
const VAT_THRESHOLD = 36800
const PAGE = 30
const TYPES: (SaleType | 'all')[] = ['all', 'formation', 'video', 'coaching']

const euro = (value: number, digits = 0) => `${value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })} €`
const eurCents = (cents: number) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cents / 100)
const dayText = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })

export default function CoachRevenue() {
  const { user } = useUser()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [sales, setSales] = useState<Sale[]>([])
  const [type, setType] = useState<SaleType | 'all'>('all')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  // null : section masquée (migration absente ou lecture impossible), sans erreur visible pour le coach
  const [payouts, setPayouts] = useState<CoachPayouts | null>(null)

  useEffect(() => {
    if (!user) return
    let alive = true
    // Chaque ligne est un paiement : la limite doit couvrir tout l'historique, sinon les totaux sont tronqués
    const purchases = fetch('/api/coach/purchases?limit=10000')
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status))
        const body = (await response.json()) as { purchases?: RawPurchase[] }
        if (alive) setSales((body.purchases ?? []).map(toSale))
      })
      .catch((failure) => {
        console.error('[coach revenus]', failure instanceof Error ? failure.message : failure)
        if (alive) setError('Tes ventes n’ont pas pu se charger. Recharge la page.')
      })
    const transfers = fetch('/api/coach/payouts')
      .then(async (response) => {
        if (!response.ok) throw new Error(String(response.status))
        const body = (await response.json()) as CoachPayouts
        if (alive && body.balance) setPayouts({ balance: body.balance, payouts: body.payouts ?? [] })
      })
      .catch((failure) => console.error('[coach versements]', failure instanceof Error ? failure.message : failure))
    Promise.all([purchases, transfers]).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [user])

  const now = useMemo(() => new Date(), [])
  const total = useMemo(() => totals(sales, now), [sales, now])
  // Les achats remboursés restent dans la liste mais sortent des chiffres
  const kept = useMemo(() => sales.filter((sale) => !sale.refunded), [sales])
  const months = useMemo(() => monthly(kept, now), [kept, now])
  const types = useMemo(() => byType(kept), [kept])
  const top = useMemo(() => topContents(kept), [kept])
  const list = useMemo(() => filterSales(sales, type, query), [sales, type, query])

  const exportCsv = () => {
    // Le BOM fait lire les accents correctement par Excel
    const url = URL.createObjectURL(new Blob([`﻿${toCsv(filterSales(sales, 'all', ''))}`], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'revenus-onlypok.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  if (loading) return <FourAcesLoader fullPage={false} />

  const maxMonth = Math.max(...months.map((month) => month.net), 1)
  const year = now.getFullYear()
  const yearNet = kept.filter((sale) => new Date(sale.date).getFullYear() === year).reduce((sum, sale) => sum + sale.net, 0)
  const microPct = Math.min((yearNet / MICRO_THRESHOLD) * 100, 100)
  const monthName = now.toLocaleDateString('fr-FR', { month: 'long' })

  return (
    <div className="cr">
      <header className="cr-head">
        <h1 className="t-title">Revenus</h1>
        {sales.length > 0 && <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={exportCsv}><Download size={14} aria-hidden="true" /> Exporter en CSV</button>}
      </header>

      {error && <p className="ui-field-error" role="alert">{error}</p>}

      {sales.length === 0 && !error ? (
        <div className="cr-empty">
          <p className="t-heading">Pas encore de vente</p>
          <p className="t-2">Dès qu’un élève achète un contenu ou une séance, la vente apparaît ici, avec ce qui te revient et les frais d’OnlyPok.</p>
          <Link href="/coach/formations" className="ui-btn ui-btn-secondary">Mes contenus</Link>
        </div>
      ) : sales.length > 0 && (
        <>
          <section className="cr-section" aria-label="Ce qui te revient">
            <div className="cr-hero on-forest">
              <div>
                <p className="t-caps">Net pour toi, depuis le début</p>
                <p className="cr-hero-num num">{euro(total.net)}</p>
                <dl className="cr-lines">
                  <div><dt>Payé par tes élèves</dt><dd>{euro(total.gross, 2)}</dd></div>
                  <div><dt>Frais OnlyPok</dt><dd>− {euro(total.fees, 2)}</dd></div>
                  <div className="is-total"><dt>Net pour toi</dt><dd>{euro(total.net, 2)}</dd></div>
                </dl>
                <p className="cr-note">Coaching : 8 % ajoutés à ton tarif, payés par l’élève. Formations et vidéos : 15 % déduits du prix. Le détail figure sur chaque vente, plus bas.</p>
              </div>
              <dl className="cr-kpis">
                <div><dt>En {monthName}</dt><dd>{euro(total.thisMonth)}</dd><span>{euro(total.lastMonth)} le mois dernier</span></div>
                <div><dt>Ventes</dt><dd>{total.sales}</dd><span>{total.averageNet === null ? '—' : `${euro(total.averageNet, 2)} en moyenne`}</span></div>
                <div><dt>Élèves payants</dt><dd>{total.students}</dd><span>{total.returning} {total.returning > 1 ? 'ont acheté' : 'a acheté'} plusieurs fois</span></div>
              </dl>
            </div>
          </section>

          {payouts && <PayoutsSection data={payouts} />}

          <section className="cr-section" aria-labelledby="cr-months">
            <h2 id="cr-months" className="t-heading">Douze derniers mois</h2>
            <div className="cr-panel">
              <div className="cr-bars" role="img" aria-label={`Net par mois : ${months.map((month) => `${month.label} ${euro(month.net)}`).join(', ')}`}>
                {months.map((month, index) => (
                  <div key={month.key} className="cr-bar" data-current={index === months.length - 1 || undefined}>
                    <span className="cr-bar-val num">{month.net > 0 ? euro(month.net) : ''}</span>
                    <span className="cr-bar-track"><i style={{ transform: `scaleY(${Math.max(month.net / maxMonth, 0.02)})` }} /></span>
                    <span className="cr-bar-month">{month.label}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="cr-section" aria-labelledby="cr-what">
            <h2 id="cr-what" className="t-heading">Ce qui rapporte</h2>
            <div className="cr-two">
              <div>
                <p className="t-caps cr-sub">Par type</p>
                <ul className="cr-list">
                  {types.map((item) => (
                    <li key={item.type}><span><b>{TYPE_LABEL[item.type]}</b><span>{item.sales} {item.sales > 1 ? 'ventes' : 'vente'}</span></span><span className="num">{euro(item.net)}</span></li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="t-caps cr-sub">Tes meilleurs contenus</p>
                <ol className="cr-list">
                  {top.map((item) => (
                    <li key={item.key}><span><b>{item.title}</b><span>{TYPE_LABEL[item.type]} · {item.sales} {item.sales > 1 ? 'ventes' : 'vente'}</span></span><span className="num">{euro(item.net)}</span></li>
                  ))}
                </ol>
              </div>
            </div>
          </section>

          <section className="cr-section" aria-labelledby="cr-sales">
            <div className="cr-section-head">
              <h2 id="cr-sales" className="t-heading">{list.length} {list.length > 1 ? 'ventes' : 'vente'}</h2>
              <div className="cr-filters">
                <div className="ui-seg" role="group" aria-label="Type de vente">
                  {TYPES.map((value) => <button key={value} type="button" className="ui-seg-item" aria-pressed={type === value} onClick={() => { setType(value); setShown(PAGE) }}>{value === 'all' ? 'Tout' : TYPE_LABEL[value]}</button>)}
                </div>
                <label className="cr-search">
                  <Search size={15} aria-hidden="true" />
                  <span className="sr">Rechercher un élève ou un contenu</span>
                  <input type="search" placeholder="Élève ou contenu" value={query} onChange={(event) => { setQuery(event.target.value); setShown(PAGE) }} />
                </label>
              </div>
            </div>
            {list.length === 0 ? (
              <p className="cr-none t-2">Aucune vente ne correspond.</p>
            ) : (
              <>
                <div className="cr-scroll">
                  <table className="cr-table">
                    <thead><tr><th>Date</th><th>Élève</th><th>Contenu</th><th className="r">Payé</th><th className="r">Frais</th><th className="r">Net pour toi</th></tr></thead>
                    <tbody>
                      {list.slice(0, shown).map((sale) => (
                        <tr key={sale.id}>
                          <td className="dim">{dayText(sale.date)}</td>
                          <td>{sale.studentId ? <Link href={`/coach/students/${sale.studentId}`}>{sale.studentName}</Link> : sale.studentName}</td>
                          <td className="name" title={sale.title}>{sale.title}<span className="cr-tag">{TYPE_LABEL[sale.type]}</span>{sale.refunded && <span className="cr-tag">Remboursé</span>}</td>
                          <td className="r dim">{euro(sale.gross, 2)}</td>
                          <td className="r dim">{sale.fee > 0 ? `− ${euro(sale.fee, 2)}` : '—'}</td>
                          <td className="r">{sale.refunded ? <s className="dim">{euro(sale.net, 2)}</s> : <b>{euro(sale.net, 2)}</b>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="cr-foot">
                  <span>{Math.min(shown, list.length)} affichées sur {list.length}</span>
                  {shown < list.length && <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setShown((value) => value + PAGE)}>Afficher {Math.min(PAGE, list.length - shown)} de plus</button>}
                </div>
              </>
            )}
          </section>

          <section className="cr-section" aria-labelledby="cr-admin">
            <h2 id="cr-admin" className="t-heading">Repères pour ta déclaration</h2>
            <div className="cr-meter">
              <div className="cr-section-head">
                <p><b>{euro(yearNet)}</b> encaissés en {year}, sur un plafond micro-entrepreneur de {euro(MICRO_THRESHOLD)}</p>
                <span className="num">{microPct.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %</span>
              </div>
              <div className="cr-meter-track" role="img" aria-label={`${Math.round(microPct)} % du plafond atteint`}><i style={{ transform: `scaleX(${microPct / 100})` }} /></div>
            </div>
            <ul className="cr-notes">
              <li>En micro-entreprise, tu déclares ton chiffre d’affaires chaque mois ou chaque trimestre sur <a href="https://www.autoentrepreneur.urssaf.fr" target="_blank" rel="noreferrer">autoentrepreneur.urssaf.fr</a>.</li>
              <li>Sous le seuil de franchise en base, {euro(VAT_THRESHOLD)}, tu n’es pas assujetti à la TVA : tes prix sont toutes taxes comprises. Le détail est sur <a href="https://www.impots.gouv.fr" target="_blank" rel="noreferrer">impots.gouv.fr</a>.</li>
              <li>Ces repères sont indicatifs. Les plafonds changent : vérifie-les sur les sites officiels avant de déclarer.</li>
            </ul>
          </section>
        </>
      )}
    </div>
  )
}

interface CoachPayouts {
  balance: Balance
  payouts: { id: string; amountCents: number; paidOn: string; reference: string }[]
}

/* Virements manuels d'OnlyPok (F3) : ce qui a été versé, ce qui reste, ce qui viendra. */
function PayoutsSection({ data }: { data: CoachPayouts }) {
  const { balance, payouts } = data
  const advance = balance.remainingCents < 0
  return (
    <section className="cr-section" aria-labelledby="cr-payouts">
      <h2 id="cr-payouts" className="t-heading">Versements</h2>
      <dl className="cr-kpis cr-kpis-row">
        <div><dt>Versé</dt><dd className="num">{eurCents(balance.paidCents)}</dd><span>{payouts.length} {payouts.length > 1 ? 'virements' : 'virement'}</span></div>
        <div><dt>À venir</dt><dd className="num">{eurCents(balance.pendingCents)}</dd><span>Séances pas encore jouées, contenus récents</span></div>
        {advance ? (
          <div><dt>Avance à régulariser</dt><dd className="num">{eurCents(-balance.remainingCents)}</dd><span>Un élève a été remboursé après ton dernier virement ; ce montant sera déduit de tes prochains revenus.</span></div>
        ) : (
          <div><dt>Reste à te verser</dt><dd className="num">{eurCents(balance.remainingCents)}</dd><span>Versé par virement bancaire</span></div>
        )}
      </dl>
      {payouts.length === 0 ? (
        <p className="cr-none t-2">Aucun virement pour l’instant. Ils apparaîtront ici dès le premier.</p>
      ) : (
        <div className="cr-scroll">
          <table className="cr-table">
            <thead><tr><th>Date</th><th>Référence</th><th className="r">Montant</th></tr></thead>
            <tbody>
              {payouts.map((payout) => (
                <tr key={payout.id}>
                  <td className="dim">{dayText(`${payout.paidOn}T12:00:00`)}</td>
                  <td className="name" title={payout.reference}>{payout.reference}</td>
                  <td className="r"><b>{eurCents(payout.amountCents)}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

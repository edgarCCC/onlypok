'use client'
// Contenus du coach : créer une formation, une vidéo ou une offre de coaching, suivre les ventes de chacun,
// publier, modifier, supprimer.
import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { BarChart2, ChevronDown, Eye, EyeOff, Pencil, Plus, Trash2 } from 'lucide-react'
import FourAcesLoader from '@/components/FourAcesLoader'
import { createClient } from '@/lib/supabase/client'
import { useUser } from '@/hooks/useUser'
import { groupByContent, statsOf, type ContentPurchase } from './content-stats'
import './contents.css'

type ContentType = 'formation' | 'video' | 'coaching'
type TypeTab = 'all' | ContentType
type StatusFilter = 'all' | 'published' | 'draft' | 'students'
type Sort = 'recent' | 'students' | 'revenue' | 'alpha'

interface CoachFormation {
  id: string; title: string; price: number | null; published: boolean; level: string | null
  thumbnail_url: string | null; content_type: ContentType | null; created_at: string
  formation_purchases?: { count: number }[]
}
const TYPE_TABS: { id: TypeTab; label: string }[] = [
  { id: 'all', label: 'Tout' }, { id: 'coaching', label: 'Coaching' }, { id: 'formation', label: 'Formations' }, { id: 'video', label: 'Vidéos' },
]
const TYPE_LABEL: Record<ContentType, string> = { formation: 'Formation', video: 'Vidéo', coaching: 'Coaching' }
const STATUS_TABS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'Tous' }, { id: 'published', label: 'Publiés' }, { id: 'draft', label: 'Brouillons' }, { id: 'students', label: 'Avec élèves' },
]
const SORTS: { id: Sort; label: string }[] = [
  { id: 'recent', label: 'Plus récents' }, { id: 'students', label: 'Élèves' }, { id: 'revenue', label: 'Revenus' }, { id: 'alpha', label: 'A à Z' },
]

const NEW_CONTENT: { type: ContentType; label: string; detail: string }[] = [
  { type: 'formation', label: 'Formation', detail: 'Des chapitres et des leçons, à suivre dans l’ordre.' },
  { type: 'video', label: 'Vidéo', detail: 'Une seule vidéo, vendue à l’unité.' },
  { type: 'coaching', label: 'Offre de coaching', detail: 'Des séances individuelles, à l’unité ou en pack.' },
]

const euro = (value: number) => `${value.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €`
const studentsOf = (formation: CoachFormation) => formation.formation_purchases?.[0]?.count ?? 0
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
const STATUS_IDS: readonly string[] = STATUS_TABS.map((tab) => tab.id)

export default function ContentsClient({ initialStatus }: { initialStatus?: string }) {
  const supabase = useMemo(() => createClient(), [])
  const { user } = useUser()
  const [loading, setLoading] = useState(true)
  const [formations, setFormations] = useState<CoachFormation[]>([])
  const [purchases, setPurchases] = useState<ContentPurchase[]>([])
  const [openStats, setOpenStats] = useState<string | null>(null)
  const [typeTab, setTypeTab] = useState<TypeTab>('all')
  const [statusTab, setStatusTab] = useState<StatusFilter>(initialStatus && STATUS_IDS.includes(initialStatus) ? (initialStatus as StatusFilter) : 'all')
  const [sort, setSort] = useState<Sort>('recent')
  const [toDelete, setToDelete] = useState<{ id: string; title: string } | null>(null)
  const [actionError, setActionError] = useState('')
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (!user) return
    /* Ventes remboursées non comptées. Avant sql/purchase-refunds.sql, repli sans refunded_at. */
    const readFormations = async () => {
      const base = () => supabase.from('formations').select('*, formation_purchases(count)').eq('coach_id', user.id).order('created_at', { ascending: false })
      const res = await base().is('formation_purchases.refunded_at', null)
      const e = res.error
      if (!e || !(['42703', 'PGRST204'].includes(e.code ?? '') && (e.message ?? '').includes('refunded_at'))) return res
      console.error('[coach contenus] refunded_at absente (sql/purchase-refunds.sql à exécuter) : remboursements comptés')
      return base()
    }
    const load = async () => {
      const [{ data, error }, purchasesRes] = await Promise.all([
        readFormations(),
        fetch('/api/coach/purchases?limit=10000').catch(() => null),
      ])
      const body = purchasesRes?.ok ? await purchasesRes.json() : { purchases: [] }
      setPurchases((body.purchases ?? []) as ContentPurchase[])
      if (!purchasesRes?.ok) setActionError('Tes ventes n’ont pas pu se charger. Les statistiques sont incomplètes.')
      if (error) {
        console.error('[coach contenus]', error.message)
        setActionError('Tes contenus n’ont pas pu se charger. Recharge la page.')
      }
      setFormations((data ?? []) as CoachFormation[])
      setLoading(false)
    }
    void load()
  }, [user, supabase])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (toDelete && !dialog.open) dialog.showModal()
    if (!toDelete && dialog.open) dialog.close()
  }, [toDelete])

  const togglePublish = async (formation: CoachFormation) => {
    setActionError('')
    const { error } = await supabase.from('formations').update({ published: !formation.published }).eq('id', formation.id)
    if (error) { setActionError('La publication n’a pas pu être modifiée. Réessaie.'); return }
    setFormations((previous) => previous.map((item) => (item.id === formation.id ? { ...item, published: !formation.published } : item)))
  }
  const confirmDelete = async () => {
    if (!toDelete) return
    setActionError('')
    const { error } = await supabase.from('formations').delete().eq('id', toDelete.id)
    if (error) {
      /* La base refuse de supprimer un contenu vendu (sql/security-hardening-2026-11.sql). */
      const hasSales = `${error.message ?? ''} ${error.details ?? ''}`.includes('formation_has_sales')
      setActionError(hasSales ? 'Ce contenu a des acheteurs : tu peux le dépublier, pas le supprimer.' : 'Ce contenu n’a pas pu être supprimé. Réessaie.')
      setToDelete(null)
      return
    }
    setFormations((previous) => previous.filter((item) => item.id !== toDelete.id))
    setToDelete(null)
  }

  if (loading) return <FourAcesLoader fullPage={false} />

  const now = new Date()
  const byContent = groupByContent(purchases)
  const statsFor = (formation: CoachFormation) => statsOf(byContent.get(formation.id) ?? [], now, formation.price ?? 0)
  const revenueOf = (formation: CoachFormation) => (byContent.has(formation.id) ? statsFor(formation).revenue : (formation.price ?? 0) * studentsOf(formation))
  const overall = statsOf(purchases, now)
  const totalRevenue = formations.reduce((sum, formation) => sum + revenueOf(formation), 0)
  const publishedCount = formations.filter((formation) => formation.published).length

  const typed = (tab: TypeTab) => (tab === 'all' ? formations : formations.filter((formation) => (formation.content_type ?? 'formation') === tab))
  const rows = typed(typeTab)
    .filter((formation) => statusTab === 'all' || (statusTab === 'published' && formation.published) || (statusTab === 'draft' && !formation.published) || (statusTab === 'students' && studentsOf(formation) > 0))
    .sort((a, b) => {
      if (sort === 'students') return studentsOf(b) - studentsOf(a)
      if (sort === 'revenue') return revenueOf(b) - revenueOf(a)
      if (sort === 'alpha') return (a.title ?? '').localeCompare(b.title ?? '', 'fr')
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    })
  const newHref = `/coach/formations/new?type=${typeTab === 'all' ? 'formation' : typeTab}`
  const closeMenu = (event: React.MouseEvent<HTMLElement>) => event.currentTarget.closest('details')?.removeAttribute('open')

  return (
    <div className="cc">
      <header className="cc-section-head cc-head">
        <h1 className="t-title">Contenus</h1>
        <details className="cc-new">
          <summary className="ui-btn ui-btn-primary ui-btn-sm"><Plus size={14} aria-hidden="true" /> Nouveau contenu <ChevronDown size={13} aria-hidden="true" /></summary>
          <ul className="cc-new-menu">
            {NEW_CONTENT.map(({ type, label, detail }) => (
              <li key={type}>
                <Link href={`/coach/formations/new?type=${type}`} onClick={closeMenu}>
                  <b>{label}</b>
                  <span>{detail}</span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      </header>

      {formations.length > 0 && (
        <dl className="cc-summary">
          <div><dt>Publiés</dt><dd>{publishedCount} sur {formations.length}</dd></div>
          <div><dt>Ventes</dt><dd>{overall.sales}</dd></div>
          <div><dt>Ventes sur 30 jours</dt><dd>{overall.recentSales}</dd></div>
          <div><dt>Revenus</dt><dd>{euro(totalRevenue)}</dd></div>
        </dl>
      )}

      {actionError && <p className="ui-field-error cc-error" role="alert">{actionError}</p>}

      <section aria-label="Mes contenus">
        <div className="cc-filters">
          <div className="ui-seg" role="group" aria-label="Type de contenu">
            {TYPE_TABS.map(({ id, label }) => <button key={id} type="button" className="ui-seg-item" aria-pressed={typeTab === id} onClick={() => { setTypeTab(id); setStatusTab('all') }}>{label} <span className="cc-count">{typed(id).length}</span></button>)}
          </div>
          <div className="ui-seg" role="group" aria-label="État">
            {STATUS_TABS.map(({ id, label }) => <button key={id} type="button" className="ui-seg-item" aria-pressed={statusTab === id} onClick={() => setStatusTab(id)}>{label}</button>)}
          </div>
          <label className="cc-sort">
            <span>Trier</span>
            <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              {SORTS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>

        {rows.length === 0 ? (
          <div className="ui-empty">
            <p>{formations.length === 0 ? 'Tu n’as encore rien publié. Une formation, une vidéo ou une offre de coaching suffit pour apparaître au catalogue.' : 'Aucun contenu ne correspond à ce filtre.'}</p>
            {formations.length === 0 && <Link href={newHref} className="ui-btn ui-btn-secondary">Créer mon premier contenu</Link>}
          </div>
        ) : (
          <ul className="cc-rows">
            {rows.map((formation) => {
              const type = formation.content_type ?? 'formation'
              const students = studentsOf(formation)
              const stats = statsFor(formation)
              const statsOpen = openStats === formation.id
              const maxSales = Math.max(...stats.months.map((month) => month.sales), 1)
              return (
                <li key={formation.id} className="cc-row">
                  <span className="cc-thumb" aria-hidden="true" style={formation.thumbnail_url ? { backgroundImage: `url(${formation.thumbnail_url})` } : undefined} />
                  <div className="cc-row-body">
                    <p className="cc-row-title"><Link href={`/coach/formations/${formation.id}`}>{formation.title}</Link></p>
                    <p className="cc-row-meta">
                      <span className={formation.published ? 'cc-pub' : 'cc-draft'}>{formation.published ? 'Publié' : 'Brouillon'}</span>
                      <span>{TYPE_LABEL[type] ?? 'Formation'}</span>
                      <span>{formation.price ? euro(formation.price) : 'Gratuit'}</span>
                      {formation.level && <span>{formation.level}</span>}
                    </p>
                  </div>
                  <dl className="cc-row-nums">
                    <div><dt>Élèves</dt><dd>{students}</dd></div>
                    <div><dt>Revenus</dt><dd>{euro(revenueOf(formation))}</dd></div>
                  </dl>
                  <div className="cc-row-actions">
                    <button type="button" className="cc-icon" aria-expanded={statsOpen} aria-controls={`stats-${formation.id}`} aria-label={`Statistiques de ${formation.title}`} title="Statistiques" data-on={statsOpen || undefined} onClick={() => setOpenStats(statsOpen ? null : formation.id)}>
                      <BarChart2 size={15} aria-hidden="true" />
                    </button>
                    <button type="button" className="cc-icon" aria-label={formation.published ? `Dépublier ${formation.title}` : `Publier ${formation.title}`} title={formation.published ? 'Dépublier' : 'Publier'} onClick={() => togglePublish(formation)}>
                      {formation.published ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />}
                    </button>
                    <Link href={`/coach/formations/${formation.id}`} className="cc-icon" aria-label={`Modifier ${formation.title}`} title="Modifier"><Pencil size={15} aria-hidden="true" /></Link>
                    <button type="button" className="cc-icon cc-icon-danger" aria-label={`Supprimer ${formation.title}`} title="Supprimer" onClick={() => setToDelete({ id: formation.id, title: formation.title })}><Trash2 size={15} aria-hidden="true" /></button>
                  </div>
                  {statsOpen && (
                    <div id={`stats-${formation.id}`} className="cc-stats">
                      <dl className="cc-stats-nums">
                        <div><dt>Ventes</dt><dd>{byContent.has(formation.id) ? stats.sales : students}</dd></div>
                        <div><dt>Sur 30 jours</dt><dd>{stats.recentSales}</dd></div>
                        <div><dt>Revenus</dt><dd>{euro(revenueOf(formation))}</dd></div>
                        <div><dt>Dernière vente</dt><dd className="cc-stats-date">{stats.lastSaleAt ? shortDate(stats.lastSaleAt) : 'Aucune'}</dd></div>
                      </dl>
                      <div className="cc-stats-chart" role="img" aria-label={`Ventes par mois : ${stats.months.map((month) => `${month.label} ${month.sales}`).join(', ')}`}>
                        {stats.months.map((month) => (
                          <div key={month.key} className="cc-stats-bar">
                            <span className="cc-stats-val">{month.sales || ''}</span>
                            <span className="cc-stats-track"><i style={{ transform: `scaleY(${Math.max(month.sales / maxSales, 0.03)})` }} /></span>
                            <span className="cc-stats-month">{month.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <dialog ref={dialogRef} className="cc-dialog" aria-labelledby="cc-del-title" onClose={() => setToDelete(null)}>
        <h3 id="cc-del-title" className="t-heading">Supprimer ce contenu ?</h3>
        <p className="t-2">« {toDelete?.title} » disparaîtra du catalogue. Cette action est irréversible.</p>
        <div className="cc-dialog-actions">
          <button type="button" className="ui-btn ui-btn-secondary" onClick={() => setToDelete(null)}>Annuler</button>
          <button type="button" className="ui-btn ui-btn-secondary cc-danger" onClick={confirmDelete}>Supprimer</button>
        </div>
      </dialog>
    </div>
  )
}

'use client'
// Aujourd'hui : quatre sections l'une sous l'autre, à parcourir en descendant : planning, à faire, chiffres, activité.
// Les contenus ont leur page (/coach/formations) et le détail des revenus est dans Revenus.
import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { CalendarPlus, Check, ExternalLink, Plus } from 'lucide-react'
import FourAcesLoader from '@/components/FourAcesLoader'
import { createClient } from '@/lib/supabase/client'
import { useUser } from '@/hooks/useUser'
import { useCoachBadges } from '../../useCoachBadges'
import {
  averageRating, buildActivity, buildSetupSteps, buildTodos, countStudents, monthlyRevenue, upcomingSessions, weekNumbers,
  type TodayBooking, type TodayFormation, type TodayPurchase, type TodayReview,
} from './today'
import './dashboard.css'

interface Student { id: string; username: string | null }

const euro = (value: number) => `${value.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €`
const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
const timeOf = (date: Date) => date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })

function sessionDate(iso: string, now: Date): string {
  const date = new Date(iso)
  const days = Math.round((dayStart(date) - dayStart(now)) / 86_400_000)
  if (days === 0) return `Aujourd’hui à ${timeOf(date)}`
  if (days === 1) return `Demain à ${timeOf(date)}`
  return `${date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} à ${timeOf(date)}`
}

function ago(iso: string, now: Date): string {
  const days = Math.round((dayStart(now) - dayStart(new Date(iso))) / 86_400_000)
  if (days <= 0) return 'Aujourd’hui'
  if (days === 1) return 'Hier'
  if (days < 7) return `Il y a ${days} jours`
  return new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })
}

function RevenueBars({ series }: { series: { key: string; label: string; revenue: number }[] }) {
  const max = Math.max(...series.map((item) => item.revenue), 1)
  return (
    <div className="ch-bars" role="img" aria-label={`Revenus des six derniers mois : ${series.map((item) => `${item.label} ${euro(item.revenue)}`).join(', ')}`}>
      {series.map((item, index) => (
        <div key={item.key} className="ch-bar" data-current={index === series.length - 1 || undefined}>
          <span className="ch-bar-val num">{item.revenue > 0 ? euro(item.revenue) : ''}</span>
          <span className="ch-bar-track"><i style={{ transform: `scaleY(${Math.max(item.revenue / max, 0.02)})` }} /></span>
          <span className="ch-bar-month">{item.label}</span>
        </div>
      ))}
    </div>
  )
}

export default function CoachToday() {
  const supabase = useMemo(() => createClient(), [])
  const pathname = usePathname()
  const { user, profile } = useUser()
  const { badges } = useCoachBadges(user?.id, pathname)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [bookings, setBookings] = useState<TodayBooking[]>([])
  const [students, setStudents] = useState<Student[]>([])
  const [formations, setFormations] = useState<TodayFormation[]>([])
  const [purchases, setPurchases] = useState<TodayPurchase[]>([])
  const [reviews, setReviews] = useState<TodayReview[]>([])
  const [repliesReady, setRepliesReady] = useState(true)
  const [slots, setSlots] = useState(0)
  const [views, setViews] = useState<number | null>(null)

  useEffect(() => {
    if (!user) return
    let alive = true
    const load = async () => {
      try {
        const since = new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10)
        const [bookingsRes, formationsRes, slotsRes, reviewsRes, viewsRes, purchasesRes] = await Promise.all([
          supabase.from('bookings').select('id, created_at, scheduled_at, status, student_id, meeting_url').eq('coach_id', user.id),
          supabase.from('formations').select('id, published, content_type').eq('coach_id', user.id),
          supabase.from('availabilities').select('id', { count: 'exact', head: true }).eq('coach_id', user.id),
          supabase.from('reviews').select('id, rating, created_at, student_id, coach_reply').eq('coach_id', user.id),
          supabase.from('profile_views').select('views').eq('coach_id', user.id).gte('day', since),
          fetch('/api/coach/purchases?limit=500').catch(() => null),
        ])
        if (bookingsRes.error || formationsRes.error) throw new Error(bookingsRes.error?.message ?? formationsRes.error?.message)
        // Tant que sql/review-replies.sql n'a pas tourné, la colonne coach_reply n'existe pas : on relit les avis sans elle
        const repliesMissing = !!reviewsRes.error
        const reviewRows = repliesMissing
          ? (await supabase.from('reviews').select('id, rating, created_at, student_id').eq('coach_id', user.id)).data
          : reviewsRes.data
        const rows = (bookingsRes.data ?? []) as TodayBooking[]
        const reviewList = (reviewRows ?? []) as TodayReview[]
        const studentIds = [...new Set([...rows.map((row) => row.student_id), ...reviewList.map((review) => review.student_id)].filter((id): id is string => !!id))]
        // bookings n'a pas de clé étrangère vers profiles : les élèves se lisent à part
        const studentsRes = studentIds.length ? await supabase.from('profiles').select('id, username').in('id', studentIds) : { data: [] }
        const body = purchasesRes?.ok ? await purchasesRes.json() : { purchases: [] }
        if (!alive) return
        setBookings(rows)
        setStudents((studentsRes.data ?? []) as Student[])
        setFormations((formationsRes.data ?? []) as TodayFormation[])
        setSlots(slotsRes.count ?? 0)
        // Tant que sql/profile-views.sql n'a pas tourné, la table n'existe pas : on n'affiche simplement pas le chiffre
        setViews(viewsRes.error ? null : ((viewsRes.data ?? []) as { views: number }[]).reduce((sum, row) => sum + (Number(row.views) || 0), 0))
        setReviews(reviewList)
        setRepliesReady(!repliesMissing)
        setPurchases((body.purchases ?? []) as TodayPurchase[])
        if (!purchasesRes?.ok) setLoadError('Tes ventes n’ont pas pu se charger. Les chiffres sont incomplets.')
      } catch (error) {
        console.error('[coach aujourd’hui]', error instanceof Error ? error.message : error)
        if (alive) setLoadError('Une partie de la page n’a pas pu se charger. Recharge-la.')
      } finally {
        if (alive) setLoading(false)
      }
    }
    void load()
    return () => { alive = false }
  }, [user, supabase])

  if (loading) return <FourAcesLoader fullPage={false} />

  const now = new Date()
  const names = new Map(students.map((student) => [student.id, student.username ?? 'Élève']))
  const sessions = upcomingSessions(bookings, now, 5)
  const [next, ...later] = sessions
  const published = formations.filter((formation) => formation.published).length
  const profileDone = profile?.onboarding_completed !== false
  const setup = profileDone ? null : buildSetupSteps({ profileDone, slots, published })
  const todos = buildTodos({
    requests: badges.agenda,
    unscheduled: bookings.filter((booking) => booking.status === 'paid_pending_schedule').length,
    messages: badges.messages,
    reviews: repliesReady ? reviews.filter((review) => !review.coach_reply).length : 0,
    drafts: formations.length - published,
  })
  const week = weekNumbers(bookings, purchases, now)
  const month = monthlyRevenue(purchases, now)
  const rating = averageRating(reviews)
  const activity = buildActivity({ purchases, bookings, reviews, names })
  const name = profile?.username ? profile.username.charAt(0).toUpperCase() + profile.username.slice(1) : 'Coach'
  const day = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })
  const monthName = now.toLocaleDateString('fr-FR', { month: 'long' })

  const sections = [
    { id: 'planning', label: 'Planning' },
    { id: 'a-faire', label: todos.length ? `À faire · ${todos.length}` : 'À faire' },
    { id: 'chiffres', label: 'Chiffres' },
    { id: 'activite', label: 'Activité' },
  ]

  return (
    <div className="ch">
      <header className="ch-head">
        <div>
          <p className="t-caps">{day}</p>
          <h1 className="t-title">{now.getHours() < 18 ? 'Bonjour' : 'Bonsoir'} {name}</h1>
        </div>
        <nav className="ch-shortcuts" aria-label="Raccourcis">
          <Link href="/coach/formations/new?type=formation" className="ui-btn ui-btn-secondary ui-btn-sm"><Plus size={14} aria-hidden="true" /> Nouveau contenu</Link>
          <Link href="/coach/agenda?tab=availability" className="ui-btn ui-btn-secondary ui-btn-sm"><CalendarPlus size={14} aria-hidden="true" /> Ouvrir des créneaux</Link>
          {user && <Link href={`/coaches/${user.id}`} className="ui-btn ui-btn-secondary ui-btn-sm"><ExternalLink size={14} aria-hidden="true" /> Ma page publique</Link>}
        </nav>
      </header>

      <nav className="ch-jump" aria-label="Sections de la page">
        {sections.map((section) => <a key={section.id} href={`#${section.id}`}>{section.label}</a>)}
      </nav>

      {loadError && <p className="ui-field-error ch-error" role="alert">{loadError}</p>}

      <section id="planning" className="ch-section" aria-labelledby="ch-next">
        <div className="ch-section-head">
          <h2 id="ch-next" className="t-heading">Planning</h2>
          <Link href="/coach/agenda?tab=upcoming" className="ch-more">Tout l’agenda</Link>
        </div>
        <div className="ch-next on-forest">
          <p className="t-caps">Prochaine séance</p>
          {next && next.scheduled_at ? (
            <div className="ch-next-row">
              <div className="ch-next-text">
                <p className="ch-next-when">{sessionDate(next.scheduled_at, now)}</p>
                <p className="t-2">Avec {names.get(next.student_id) ?? 'un élève'}</p>
              </div>
              <div className="ch-next-actions">
                {next.meeting_url && <a href={next.meeting_url} target="_blank" rel="noopener noreferrer" className="ui-btn ui-btn-primary ui-btn-sm">Rejoindre</a>}
                <Link href={`/coach/students/${next.student_id}`} className="ui-btn ui-btn-secondary ui-btn-sm">Sa fiche et mes notes</Link>
                <Link href={`/coach/messages?student_id=${next.student_id}`} className="ui-btn ui-btn-secondary ui-btn-sm">Écrire à l’élève</Link>
              </div>
            </div>
          ) : (
            <div className="ch-next-row">
              <p className="t-2 ch-next-text">Aucune séance prévue. Tes élèves réservent sur les créneaux que tu ouvres.</p>
              <Link href="/coach/agenda?tab=availability" className="ui-btn ui-btn-secondary ui-btn-sm">Mes disponibilités</Link>
            </div>
          )}
        </div>
        {later.length > 0 && (
          <ul className="ch-plan" aria-label="Séances suivantes">
            {later.map((session) => (
              <li key={session.id}>
                <span className="ch-plan-when">{sessionDate(session.scheduled_at as string, now)}</span>
                <span className="t-2">{names.get(session.student_id) ?? 'Un élève'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="a-faire" className="ch-section" aria-labelledby="ch-todo">
        <h2 id="ch-todo" className="t-heading">{setup ? 'Pour apparaître au catalogue' : 'À faire'}</h2>
        {setup && (
          <ol className="ch-todos">
            {setup.map((step) => (
              <li key={step.key} className="ch-todo" data-done={step.done || undefined}>
                <span className="ch-step" aria-hidden="true">{step.done && <Check size={13} strokeWidth={3} />}</span>
                <div className="ch-todo-text">
                  <p className="ch-todo-title">{step.title}</p>
                  <p className="t-2 ch-todo-detail">{step.detail}</p>
                </div>
                {step.done ? <span className="ch-done">Fait</span> : <Link href={step.href} className="ui-btn ui-btn-secondary ui-btn-sm">{step.cta}</Link>}
              </li>
            ))}
          </ol>
        )}
        {todos.length > 0 ? (
          <ul className="ch-todos">
            {todos.map((todo) => (
              <li key={todo.key} className="ch-todo">
                <span className="ch-todo-count num" aria-hidden="true">{todo.count}</span>
                <div className="ch-todo-text">
                  <p className="ch-todo-title">{todo.title}</p>
                  <p className="t-2 ch-todo-detail">{todo.detail}</p>
                </div>
                <Link href={todo.href} className="ui-btn ui-btn-secondary ui-btn-sm">{todo.cta}</Link>
              </li>
            ))}
          </ul>
        ) : !setup && (
          <p className="ch-clear t-2">Tout est à jour.</p>
        )}
      </section>

      <section id="chiffres" className="ch-section" aria-labelledby="ch-numbers">
        <div className="ch-section-head">
          <h2 id="ch-numbers" className="t-heading">Tes chiffres</h2>
          <Link href="/coach/revenue" className="ch-more">Le détail des revenus</Link>
        </div>
        <dl className="ch-kpis">
          <Link href="/coach/revenue" className="ch-kpi"><dt>Revenus de {monthName}</dt><dd>{euro(month.current)}</dd><span className="ch-kpi-sub">{euro(week.revenue)} sur 7 jours</span></Link>
          <Link href="/coach/agenda?tab=upcoming" className="ch-kpi"><dt>Séances à venir</dt><dd>{week.sessions}</dd><span className="ch-kpi-sub">dans les 7 jours</span></Link>
          <Link href="/coach/students" className="ch-kpi"><dt>Élèves</dt><dd>{countStudents(bookings, purchases)}</dd><span className="ch-kpi-sub">{week.contentSales} {week.contentSales > 1 ? 'contenus vendus' : 'contenu vendu'} sur 7 jours</span></Link>
          <Link href="/coach/reviews" className="ch-kpi"><dt>Note moyenne</dt><dd>{rating !== null ? rating.toFixed(1).replace('.', ',') : '—'}</dd><span className="ch-kpi-sub">{reviews.length > 0 ? `${reviews.length} avis` : 'Pas encore d’avis'}</span></Link>
        </dl>
        {views !== null && user && (
          <p className="ch-views">Ton profil public a été vu <b className="num">{views.toLocaleString('fr-FR')} fois</b> sur les 30 derniers jours. <Link href={`/coaches/${user.id}`}>Voir ma page</Link></p>
        )}
        <div className="ch-month on-ink">
          <p className="t-caps">Revenus sur six mois</p>
          <RevenueBars series={month.series} />
        </div>
      </section>

      <section id="activite" className="ch-section" aria-labelledby="ch-activity">
        <h2 id="ch-activity" className="t-heading">Activité récente</h2>
        {activity.length > 0 ? (
          <ul className="ch-todos">
            {activity.map((item) => (
              <li key={item.key} className="ch-act">
                <Link href={item.href} className="ch-act-link">
                  <span className="ch-act-title">{item.title}</span>
                  <span className="ch-act-meta"><span className="num">{item.detail}</span><span>{ago(item.at, now)}</span></span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ch-clear t-2">Les achats, les réservations et les avis de tes élèves s’afficheront ici.</p>
        )}
      </section>
    </div>
  )
}

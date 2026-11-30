'use client'
import { useEffect, useState, useMemo, Suspense } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import Image from 'next/image'
import { createClient } from '@/lib/supabase/client'
import { fetchTakenSlots } from '../formations/[id]/shared'
import { generateWeeklySlots, timeZoneNotice, shortTimeZoneName, getLocalTimeZone, DEFAULT_COACH_TIMEZONE, COACH_APPROVAL_HOURS } from '@/lib/timezone'
import { isPackExpired, packAnchorSessionId, packValidUntil } from '@/lib/packs'
import { MIN_LEAD_MINUTES } from '@/lib/slots'
import { CANCEL_FREE_HOURS, cancellationOutcome, type CancellationOutcome, type ConfirmableOutcome } from '@/lib/requests/cancel'
import {
  Calendar, Clock, CheckCircle, AlertCircle, ChevronLeft, ChevronRight,
  Loader2, BookOpen, Video, Zap, ArrowRight, CalendarDays, ChevronDown, Link2, User, FileText,
} from 'lucide-react'

const CREAM  = 'var(--text)'
const SILVER = 'var(--text-2)'
const PURPLE = 'var(--brand)'
const CYAN   = 'var(--brand)'
const AMBER  = 'var(--brand)'
const EMER   = 'var(--gain)'

const MONTH_NAMES = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre']
const DAY_NAMES   = ['Lu','Ma','Me','Je','Ve','Sa','Di']

function formatDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function isSameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}
function getMonthDays(year: number, month: number) {
  const firstDay = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const offset = (firstDay + 6) % 7
  return { offset, daysInMonth }
}
/* Les créneaux 'HH:MM' sont l'heure murale du coach (Europe/Paris par défaut) :
   conversion en instants absolus, affichés ensuite dans le fuseau de l'élève. */
function generateUpcomingSlots(
  availabilities: { day_of_week: number; slot: string }[],
  bookedTimestamps: string[],
  weeksAhead = 8
): Date[] {
  return generateWeeklySlots(availabilities, bookedTimestamps, { weeksAhead, timeZone: DEFAULT_COACH_TIMEZONE, minLeadMinutes: MIN_LEAD_MINUTES })
}

/* ─────────────── Dashboard "Mes sessions" ─────────────── */

type Booking = {
  id: string
  created_at: string
  scheduled_at: string | null
  status: string
  formation_id: string
  coach_id: string
  stripe_session_id: string | null
  meeting_url: string | null
  formation: { title: string; content_type: string; price: number } | null
  coach: { username: string | null; avatar_url: string | null } | null
}

type Purchase = {
  id: string
  created_at: string
  formation: { id: string; title: string; content_type: string; price: number } | null
  coach: { username: string | null } | null
}

/* Heure convertie dans le fuseau de l'élève, fuseau indiqué (ex. « UTC+1 ») */
function fmtDT(iso: string) {
  const d = new Date(iso)
  return `${d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} (${shortTimeZoneName(d, getLocalTimeZone())})`
}

/* Séances closes sans être jouées, affichées dans l'historique : argent rendu (expirée,
   remboursée, annulée par le coach) ou séance due (annulée par l'élève à moins de 24 h). */
const STUDENT_BOOKING_STATUSES = ['pending_coach_approval', 'paid_pending_schedule', 'scheduled', 'completed', 'expired', 'refunded', 'cancelled_by_coach', 'cancelled_late']
const CLOSED_LABEL: Record<string, string> = {
  expired: 'Expirée — remboursée',
  refunded: 'Remboursée',
  cancelled_by_coach: 'Annulée par le coach — remboursée',
  cancelled_late: `Annulée à moins de ${CANCEL_FREE_HOURS} h — due`,
}

/* Annulation par l'élève (F1) : l'issue est affichée AVANT confirmation et renvoyée au serveur,
   qui refuse si elle a changé entre-temps (passage sous les 24 h). */
const CANCEL_COPY: Record<ConfirmableOutcome, { title: string; detail: string }> = {
  recredit: { title: 'Tu pourras rechoisir un créneau.', detail: 'La séance repasse dans « À planifier », sans frais. Le créneau est libéré.' },
  late: { title: `Moins de ${CANCEL_FREE_HOURS} h : la séance est due.`, detail: 'Elle ne sera ni remboursée ni recréditée.' },
  expired_refund: { title: 'Ton pack a expiré : la demande sera annulée et remboursée.', detail: 'Le remboursement arrive sous 5 à 10 jours ouvrés.' },
}
const isConfirmable = (o: unknown): o is ConfirmableOutcome => o === 'recredit' || o === 'late' || o === 'expired_refund'

function CancelSession({ booking, packExpired, onDone }: { booking: Booking; packExpired: boolean; onDone: (outcome: ConfirmableOutcome) => void }) {
  const [outcome, setOutcome] = useState<CancellationOutcome | null>(null)
  const [busy, setBusy]       = useState(false)
  const [error, setError]     = useState<string | null>(null)

  const open = () => {
    setError(null)
    setOutcome(cancellationOutcome({ actor: 'student', status: booking.status, scheduledAt: booking.scheduled_at, packExpired }, new Date()))
  }

  const confirm = async () => {
    if (!isConfirmable(outcome)) return
    setBusy(true); setError(null)
    try {
      const res  = await fetch('/api/bookings/cancel', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ booking_id: booking.id, expected: outcome }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok) { onDone(isConfirmable(json.outcome) ? json.outcome : outcome); return }
      // L'issue a changé (passage sous les 24 h) : on affiche la nouvelle avant une seconde confirmation.
      if ((json.code === 'outcome_changed' || json.code === 'pack_expired') && typeof json.outcome === 'string') setOutcome(json.outcome as CancellationOutcome)
      setError(json.error ?? 'Annulation impossible, réessaie.')
    } catch {
      setError('Connexion perdue, réessaie.')
    } finally {
      setBusy(false)
    }
  }

  if (!outcome) return (
    <button type="button" onClick={open} className="op-cancel-btn"
      style={{ padding: '7px 14px', borderRadius: 8, background: 'transparent', border: '1px solid color-mix(in srgb, var(--error) 25%, transparent)', color: 'var(--error)', fontSize: 12, fontWeight: 600, cursor: 'pointer', flexShrink: 0 }}>
      Annuler
    </button>
  )

  const copy = isConfirmable(outcome) ? CANCEL_COPY[outcome] : null
  return (
    <div role="group" aria-label="Annuler la séance" className="op-cancel-panel"
      style={{ width: '100%', marginTop: 12, padding: '12px 14px', borderRadius: 10, background: `color-mix(in srgb, ${outcome === 'late' ? 'var(--error)' : 'var(--brand)'} 5%, transparent)`, border: `1px solid color-mix(in srgb, ${outcome === 'late' ? 'var(--error)' : 'var(--brand)'} 18%, transparent)` }}>
      {copy
        ? <>
            <p style={{ margin: 0, fontSize: 13, fontWeight: 700, color: outcome === 'late' ? 'var(--error)' : CREAM }}>{copy.title}</p>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: SILVER }}>{copy.detail}</p>
          </>
        : <p style={{ margin: 0, fontSize: 13, color: SILVER }}>
            {outcome === 'pack_expired' ? 'Ton pack a expiré, cette séance ne peut plus être recréditée.' : 'Cette séance ne peut plus être annulée.'}
          </p>}
      {error && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--error)' }}>{error}</p>}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => setOutcome(null)} disabled={busy} className="op-cancel-btn"
          style={{ padding: '8px 14px', borderRadius: 8, background: 'transparent', border: '1px solid color-mix(in srgb, var(--text) 14%, transparent)', color: SILVER, fontSize: 12, fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer' }}>
          Garder la séance
        </button>
        {copy && (
          <button type="button" onClick={confirm} disabled={busy} aria-busy={busy} className="op-cancel-btn"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, background: 'color-mix(in srgb, var(--error) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--error) 30%, transparent)', color: 'var(--error)', fontSize: 12, fontWeight: 700, cursor: busy ? 'wait' : 'pointer' }}>
            {busy && <Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} />}
            Confirmer l&apos;annulation
          </button>
        )}
      </div>
      <style>{`.op-cancel-btn{transition:transform 160ms var(--ease-out),background 150ms ease}.op-cancel-btn:active:not(:disabled){transform:scale(0.97)}@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  if (CLOSED_LABEL[status]) return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: 'color-mix(in srgb, var(--text) 6%, transparent)', color: SILVER, border: '1px solid color-mix(in srgb, var(--text) 14%, transparent)' }}>
      <AlertCircle size={9} /> {CLOSED_LABEL[status]}
    </span>
  )
  if (status === 'pending_coach_approval') return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: 'color-mix(in srgb, var(--brand) 12%, transparent)', color: 'var(--brand)', border: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)' }}>
      <Clock size={9} /> En attente du coach
    </span>
  )
  if (status === 'scheduled') return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: `color-mix(in srgb, ${EMER} 8%, transparent)`, color: EMER, border: `1px solid color-mix(in srgb, ${EMER} 19%, transparent)` }}>
      <CheckCircle size={9} /> Planifiée
    </span>
  )
  if (status === 'completed') return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: `color-mix(in srgb, ${CYAN} 8%, transparent)`, color: CYAN, border: `1px solid color-mix(in srgb, ${CYAN} 19%, transparent)` }}>
      <CheckCircle size={9} /> Terminée
    </span>
  )
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: `color-mix(in srgb, ${AMBER} 8%, transparent)`, color: AMBER, border: `1px solid color-mix(in srgb, ${AMBER} 19%, transparent)` }}>
      <AlertCircle size={9} /> À planifier
    </span>
  )
}

function Dashboard() {
  const router   = useRouter()
  const params   = useSearchParams()
  const supabase = useMemo(() => createClient(), [])
  const [loading,    setLoading]    = useState(true)
  const [bookings,   setBookings]   = useState<Booking[]>([])
  const [purchases,  setPurchases]  = useState<Purchase[]>([])
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const paymentSuccess = params.get('payment') === 'success'
  /* Statut réel de la réservation après vérification du paiement :
     'scheduled' (résa instantanée), 'pending_coach_approval', 'paid_pending_schedule' */
  const [verifiedStatus, setVerifiedStatus] = useState<string | null>(null)

  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      // Persist session_id in localStorage so it survives page refreshes
      const urlSessionId = params.get('session_id')
      if (params.get('payment') === 'success' && urlSessionId) {
        localStorage.setItem('onlypok_pending_session', urlSessionId)
      }
      const pendingSession = localStorage.getItem('onlypok_pending_session')
      if (pendingSession) {
        try {
          const res = await fetch('/api/stripe/verify-session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session_id: pendingSession }),
          })
          if (res.ok) {
            localStorage.removeItem('onlypok_pending_session')
            const j = await res.json().catch(() => ({}))
            if (j?.first_status) setVerifiedStatus(j.first_status)
          } else {
            const body = await res.json().catch(() => ({}))
            console.error('[schedule] verify-session failed', res.status, body)
          }
        } catch (e) {
          console.error('[schedule] verify-session network error', e)
        }
      }

      // Complétion paresseuse : bascule les sessions passées en 'completed'
      await fetch('/api/bookings/complete-past', { method: 'POST' }).catch(() => {})

      // Bookings — simple select without FK join to avoid PostgREST cache issues
      const bookingRes = await supabase
        .from('bookings')
        .select('id, created_at, scheduled_at, status, formation_id, coach_id, pack_index, stripe_session_id, meeting_url')
        .eq('student_id', user.id)
        .in('status', STUDENT_BOOKING_STATUSES)
        .order('created_at', { ascending: false })

// If meeting_url column doesn't exist yet, retry without it
      let bRows = bookingRes.data ?? []
      if (bookingRes.error?.code === '42703') {
        const fallback = await supabase
          .from('bookings')
          .select('id, created_at, scheduled_at, status, formation_id, coach_id, pack_index, stripe_session_id')
          .eq('student_id', user.id)
          .in('status', STUDENT_BOOKING_STATUSES)
          .order('created_at', { ascending: false })
        bRows = (fallback.data ?? []) as any[]
      }

      // Purchases — coach nested inside formation to avoid invalid cross-table join
      const { data: pRows } = await supabase
        .from('formation_purchases')
        .select(`id, created_at, formation:formations(id, title, content_type, price, coach_id, coach:profiles!coach_id(username))`)
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })

      // Fetch formation + coach data for bookings separately
      const formationIds = [...new Set(bRows.map((b: any) => b.formation_id).filter(Boolean))]
      const coachIds     = [...new Set(bRows.map((b: any) => b.coach_id).filter(Boolean))]

      const [{ data: formations }, { data: coaches }] = await Promise.all([
        formationIds.length
          ? supabase.from('formations').select('id, title, content_type, price, coaching_packs').in('id', formationIds)
          : Promise.resolve({ data: [] as any[] }),
        coachIds.length
          ? supabase.from('profiles').select('id, username, avatar_url').in('id', coachIds)
          : Promise.resolve({ data: [] as any[] }),
      ])

      // Auto-repair: fill incomplete coaching booking sets (e.g. 10h pack with only 1 booking)
      try {
        const anchors = bRows.filter((b: any) =>
          b.stripe_session_id && !/_\d+$/.test(b.stripe_session_id as string)
        )
        let repaired = false
        for (const anchor of anchors) {
          if (anchor.pack_index == null) continue
          const form = (formations ?? []).find((f: any) => f.id === anchor.formation_id)
          const pack = (form as any)?.coaching_packs?.[anchor.pack_index]
          const expected = pack?.hours ?? 1
          if (expected <= 1) continue
          const actual = bRows.filter((b: any) =>
            b.stripe_session_id === anchor.stripe_session_id ||
            (b.stripe_session_id as string | null)?.startsWith(anchor.stripe_session_id + '_')
          ).length
          if (actual < expected) {
            await fetch('/api/stripe/verify-session', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ session_id: anchor.stripe_session_id }),
            })
            repaired = true
          }
        }
        if (repaired) {
          let r2 = await supabase
            .from('bookings')
            .select('id, created_at, scheduled_at, status, formation_id, coach_id, pack_index, stripe_session_id, meeting_url')
            .eq('student_id', user.id)
            .in('status', STUDENT_BOOKING_STATUSES)
            .order('created_at', { ascending: false })
          if (r2.error?.code === '42703') {
            r2 = await supabase
              .from('bookings')
              .select('id, created_at, scheduled_at, status, formation_id, coach_id, pack_index, stripe_session_id')
              .eq('student_id', user.id)
              .in('status', STUDENT_BOOKING_STATUSES)
              .order('created_at', { ascending: false })
          }
          if (r2.data) bRows = r2.data
        }
      } catch { /* non-blocking */ }

      const fMap = new Map<string, Booking['formation']>((formations ?? []).map((f: any) => [f.id, f]))
      const cMap = new Map<string, Booking['coach']>((coaches ?? []).map((c: any) => [c.id, c]))

      setBookings(bRows.map((r: any): Booking => ({
        id: r.id,
        created_at: r.created_at,
        scheduled_at: r.scheduled_at ?? null,
        status: r.status,
        formation_id: r.formation_id,
        coach_id: r.coach_id,
        stripe_session_id: r.stripe_session_id ?? null,
        meeting_url: r.meeting_url ?? null,
        formation: fMap.get(r.formation_id) ?? null,
        coach: cMap.get(r.coach_id) ?? null,
      })))

      const nonCoaching = (pRows ?? []).filter((p: any) => {
        const ct = Array.isArray(p.formation) ? p.formation[0]?.content_type : p.formation?.content_type
        return ct !== 'coaching'
      })
      setPurchases(nonCoaching.map((r: any): Purchase => {
        const form = Array.isArray(r.formation) ? r.formation[0] ?? null : r.formation ?? null
        return {
          id: r.id,
          created_at: r.created_at,
          formation: form,
          coach: Array.isArray(form?.coach) ? form.coach[0] ?? null : form?.coach ?? null,
        }
      }))
      setLoading(false)
    }
    load()
  }, [supabase, router, params])

  if (loading) return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Loader2 size={32} color={PURPLE} style={{ animation: 'spin 1s linear infinite' }} />
      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  )

  /* Après annulation : recréditée → « À planifier », due → historique. */
  const applyCancel = (id: string, outcome: ConfirmableOutcome) => setBookings(prev => prev.map(b => b.id !== id ? b
    : outcome === 'recredit' ? { ...b, status: 'paid_pending_schedule', scheduled_at: null, meeting_url: null }
    : { ...b, status: outcome === 'late' ? 'cancelled_late' : 'expired' }))

  const now         = new Date()
  const awaiting    = bookings.filter(b => b.status === 'pending_coach_approval')
  const pending     = bookings.filter(b => b.status === 'paid_pending_schedule')
  /* F2 — date d'achat du pack : la plus ancienne séance du même paiement */
  const packPaidAt = (b: Booking): string => bookings
    .filter(o => packAnchorSessionId(o.stripe_session_id) === packAnchorSessionId(b.stripe_session_id) && !!b.stripe_session_id)
    .reduce((min, o) => (new Date(o.created_at) < new Date(min) ? o.created_at : min), b.created_at)
  const scheduled   = bookings.filter(b => b.status === 'scheduled')
  const upcoming    = scheduled.filter(b => !!b.scheduled_at && new Date(b.scheduled_at) > now)
  const pastSched   = scheduled.filter(b => !b.scheduled_at || new Date(b.scheduled_at) <= now)
  const completed   = bookings.filter(b => b.status === 'completed')
  const returned    = bookings.filter(b => !!CLOSED_LABEL[b.status])
  const pastAll     = [...pastSched, ...completed, ...returned].sort((a, b) =>
    (b.scheduled_at ?? '').localeCompare(a.scheduled_at ?? '')
  )

  const Card = ({ children, accent = false }: { children: React.ReactNode; accent?: boolean }) => (
    <div style={{ background: 'color-mix(in srgb, var(--brand) 2%, transparent)', border: `1px solid rgba(232,228,220,${accent ? '0.12' : '0.07'})`, borderRadius: 14, padding: '16px 20px', transition: 'border-color 0.15s' }}
      onMouseEnter={e => (e.currentTarget as HTMLDivElement).style.borderColor = 'color-mix(in srgb, var(--brand) 14%, transparent)'}
      onMouseLeave={e => (e.currentTarget as HTMLDivElement).style.borderColor = `rgba(232,228,220,${accent ? '0.12' : '0.07'})`}
    >{children}</div>
  )

  const SectionLabel = ({ text, color, count }: { text: string; color: string; count: number }) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
      <span style={{ fontSize: 11, fontWeight: 700, color, textTransform: 'uppercase', letterSpacing: '0.12em' }}>{text}</span>
      <div style={{ flex: 1, height: 1, background: `color-mix(in srgb, ${color} 13%, transparent)` }} />
      <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{count}</span>
    </div>
  )

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: CREAM }}>
      <div style={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
      </div>

      <div style={{ position: 'relative', zIndex: 1, maxWidth: 860, margin: '0 auto', padding: '48px 24px 80px' }}>

        {paymentSuccess && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'color-mix(in srgb, var(--gain) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--gain) 30%, transparent)', borderRadius: 12, padding: '14px 20px', marginBottom: 28 }}>
            <CheckCircle size={20} color={EMER} />
            <div>
              <p style={{ fontSize: 14, color: 'var(--gain)', fontWeight: 700, margin: 0 }}>Paiement reçu !</p>
              <p style={{ fontSize: 12, color: SILVER, margin: '2px 0 0' }}>
                {verifiedStatus === 'scheduled'
                  ? 'Ta session est confirmée — retrouve le lien de visio ci-dessous.'
                  : verifiedStatus === 'pending_coach_approval'
                    ? 'Ton créneau a été proposé au coach — tu seras notifié dès qu’il l’accepte.'
                    : 'Ta réservation est enregistrée — choisis ton créneau ci-dessous.'}
              </p>
            </div>
          </div>
        )}

        <div style={{ marginBottom: 36 }}>
          <p style={{ fontSize: 11, color: SILVER, marginBottom: 8, fontWeight: 500, letterSpacing: '0.12em', textTransform: 'uppercase' }}>Mon espace</p>
          <h1 style={{ fontSize: 'var(--text-title)', fontWeight: 600, color: CREAM, letterSpacing: '-.022em', margin: 0 }}>Planning & achats</h1>
          <p style={{ fontSize: 13, color: SILVER, marginTop: 8 }}>Tes sessions de coaching et tes formations achetées.</p>
        </div>

        {/* Awaiting coach approval */}
        {awaiting.length > 0 && (
          <div style={{ marginBottom: 36 }}>
            <SectionLabel text="En attente d'approbation" color="var(--brand)" count={awaiting.length} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {awaiting.map(b => (
                <Card key={b.id} accent>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: 'color-mix(in srgb, var(--brand) 12%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Clock size={16} color="var(--brand)" />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: CREAM }}>
                        {b.formation?.title ?? 'Coaching'}
                      </p>
                      <p style={{ margin: '3px 0 0', fontSize: 12, color: SILVER }}>
                        {b.coach?.username ? `Coach : ${b.coach.username} · ` : ''}
                        {b.scheduled_at
                          ? <>Créneau proposé : <span style={{ color: CREAM }}>{fmtDT(b.scheduled_at)}</span></>
                          : 'Créneau proposé'}
                      </p>
                      <p style={{ margin: '3px 0 0', fontSize: 11, color: 'var(--text-3)' }}>
                        Paiement retenu · le coach a {COACH_APPROVAL_HOURS} h pour confirmer. En cas de refus ou sans réponse, tu es remboursé.
                      </p>
                    </div>
                    <span style={{ fontSize: 10, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: 'color-mix(in srgb, var(--brand) 12%, transparent)', color: 'var(--brand)', border: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)', whiteSpace: 'nowrap' }}>
                      En attente
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                    <CancelSession booking={b} packExpired={isPackExpired(packPaidAt(b), now)} onDone={o => applyCancel(b.id, o)} />
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Pending — needs scheduling */}
        {pending.length > 0 && (
          <div style={{ marginBottom: 36 }}>
            <SectionLabel text="À planifier" color={AMBER} count={pending.length} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {pending.map(b => {
                const paidAt  = packPaidAt(b)
                const expired = isPackExpired(paidAt, now)
                const until   = packValidUntil(paidAt)
                return (
                <Card key={b.id} accent>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 9, background: `color-mix(in srgb, ${AMBER} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${AMBER} 19%, transparent)`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <AlertCircle size={16} color={AMBER} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: CREAM }}>{b.formation?.title ?? 'Session coaching'}</span>
                        {expired
                          ? <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: 'color-mix(in srgb, var(--text) 6%, transparent)', color: SILVER, border: '1px solid color-mix(in srgb, var(--text) 14%, transparent)' }}>Expirée</span>
                          : <StatusBadge status={b.status} />}
                      </div>
                      <span style={{ fontSize: 12, color: SILVER }}>Coach : {b.coach?.username ?? '—'} · Aucun créneau sélectionné</span>
                      {until && (
                        <p style={{ margin: '3px 0 0', fontSize: 11, color: 'var(--text-3)' }}>
                          {expired ? `Pack expiré le ${until.long}` : `Valable jusqu’au ${until.long}`}
                        </p>
                      )}
                    </div>
                    {!expired && <button
                      onClick={() => router.push(`/schedule?coach_id=${b.coach_id}&formation_id=${b.formation_id}`)}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 9, background: `color-mix(in srgb, ${AMBER} 9%, transparent)`, border: `1px solid color-mix(in srgb, ${AMBER} 21%, transparent)`, color: AMBER, fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0, whiteSpace: 'nowrap' }}
                    >
                      Choisir un créneau <ArrowRight size={12} />
                    </button>}
                  </div>
                </Card>
                )
              })}
            </div>
          </div>
        )}

        {/* Scheduled — upcoming only */}
        {upcoming.length > 0 && (
          <div style={{ marginBottom: 36 }}>
            <SectionLabel text="À venir" color={EMER} count={upcoming.length} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {upcoming.map(b => {
                const isOpen = expandedId === b.id
                const initials = (b.coach?.username ?? '?').slice(0, 2).toUpperCase()
                return (
                  <Card key={b.id}>
                    {/* Header row — clickable */}
                    <button
                      onClick={() => setExpandedId(isOpen ? null : b.id)}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 16, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                    >
                      <div style={{ width: 36, height: 36, borderRadius: 9, background: `color-mix(in srgb, ${EMER} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${EMER} 19%, transparent)`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <CalendarDays size={16} color={EMER} />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                          <span style={{ fontSize: 14, fontWeight: 700, color: CREAM }}>{b.formation?.title ?? 'Session coaching'}</span>
                          <StatusBadge status={b.status} />
                        </div>
                        <div style={{ fontSize: 12, color: SILVER, display: 'flex', gap: 12 }}>
                          <span>Coach : {b.coach?.username ?? '—'}</span>
                          {b.scheduled_at && (
                            <span style={{ color: EMER }}>{fmtDT(b.scheduled_at)}</span>
                          )}
                        </div>
                      </div>
                      <ChevronDown size={16} color={SILVER} style={{ flexShrink: 0, transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s' }} />
                    </button>

                    {/* Detail panel */}
                    {isOpen && (() => {
                      const isPastSession = !!b.scheduled_at && new Date(b.scheduled_at) < new Date()
                      return (
                        <div style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid color-mix(in srgb, var(--brand) 7%, transparent)' }}>
                          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>

                            {/* Coach card — clickable */}
                            <button
                              onClick={() => router.push(`/coaches/${b.coach_id}`)}
                              style={{ flex: '1 1 160px', background: 'color-mix(in srgb, var(--brand) 4%, transparent)', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--brand) 7%, transparent)', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', textAlign: 'left', transition: 'border-color 0.15s', }}
                              onMouseEnter={e => (e.currentTarget.style.borderColor = `color-mix(in srgb, ${PURPLE} 31%, transparent)`)}
                              onMouseLeave={e => (e.currentTarget.style.borderColor = 'color-mix(in srgb, var(--brand) 7%, transparent)')}
                            >
                              {b.coach?.avatar_url
                                ? <Image src={b.coach.avatar_url} alt="" width={36} height={36} sizes="36px" style={{ borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                                : (
                                  <div style={{ width: 36, height: 36, borderRadius: '50%', background: `color-mix(in srgb, ${PURPLE} 15%, transparent)`, border: `1px solid color-mix(in srgb, ${PURPLE} 25%, transparent)`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, fontSize: 12, fontWeight: 700, color: PURPLE }}>
                                    {initials}
                                  </div>
                                )
                              }
                              <div>
                                <div style={{ fontSize: 11, color: SILVER, marginBottom: 2 }}>Coach</div>
                                <div style={{ fontSize: 13, fontWeight: 700, color: CREAM }}>{b.coach?.username ?? '—'}</div>
                              </div>
                            </button>

                            {/* Date/time card */}
                            {b.scheduled_at && (
                              <div style={{ flex: '1 1 160px', background: 'color-mix(in srgb, var(--brand) 4%, transparent)', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--brand) 7%, transparent)', padding: '12px 14px' }}>
                                <div style={{ fontSize: 11, color: SILVER, marginBottom: 4 }}>Date & heure</div>
                                <div style={{ fontSize: 13, fontWeight: 700, color: isPastSession ? SILVER : EMER }}>{fmtDT(b.scheduled_at)}</div>
                              </div>
                            )}
                          </div>

                          {/* Meeting link or notes */}
                          {isPastSession ? (
                            <button
                              onClick={() => router.push(`/coaching/${b.id}`)}
                              style={{ marginTop: 10, width: '100%', background: 'color-mix(in srgb, var(--brand) 7%, transparent)', borderRadius: 10, border: `1px solid color-mix(in srgb, ${PURPLE} 19%, transparent)`, padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', transition: 'border-color 0.15s' }}
                              onMouseEnter={e => (e.currentTarget.style.borderColor = `color-mix(in srgb, ${PURPLE} 33%, transparent)`)}
                              onMouseLeave={e => (e.currentTarget.style.borderColor = `color-mix(in srgb, ${PURPLE} 19%, transparent)`)}
                            >
                              <FileText size={15} color={PURPLE} style={{ flexShrink: 0 }} />
                              <span style={{ fontSize: 13, fontWeight: 700, color: PURPLE }}>Voir mes notes de coaching</span>
                              <ArrowRight size={12} color={PURPLE} style={{ marginLeft: 'auto' }} />
                            </button>
                          ) : (
                            <div style={{ marginTop: 10, background: 'color-mix(in srgb, var(--brand) 4%, transparent)', borderRadius: 10, border: b.meeting_url ? `1px solid color-mix(in srgb, ${CYAN} 19%, transparent)` : '1px solid color-mix(in srgb, var(--brand) 7%, transparent)', padding: '12px 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
                              <Link2 size={15} color={b.meeting_url ? CYAN : SILVER} style={{ flexShrink: 0 }} />
                              {b.meeting_url ? (
                                <a href={b.meeting_url} target="_blank" rel="noopener noreferrer"
                                  style={{ fontSize: 13, fontWeight: 700, color: CYAN, textDecoration: 'none', wordBreak: 'break-all' }}>
                                  Rejoindre la session
                                </a>
                              ) : (
                                <span style={{ fontSize: 13, color: SILVER }}>Lien de session — partagé par le coach avant la séance</span>
                              )}
                            </div>
                          )}
                          {!isPastSession && (
                            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                              <CancelSession booking={b} packExpired={isPackExpired(packPaidAt(b), now)} onDone={o => applyCancel(b.id, o)} />
                            </div>
                          )}
                        </div>
                      )
                    })()}
                  </Card>
                )
              })}
            </div>
          </div>
        )}

        {/* Past sessions (past scheduled + completed) */}
        {pastAll.length > 0 && (
          <div style={{ marginBottom: 36 }}>
            <SectionLabel text="Passées" color={CYAN} count={pastAll.length} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {pastAll.map(b => (
                <Card key={b.id}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 9, background: `color-mix(in srgb, ${CYAN} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${CYAN} 19%, transparent)`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <CheckCircle size={16} color={CYAN} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: CREAM }}>{b.formation?.title ?? 'Session coaching'}</span>
                        <StatusBadge status={b.status} />
                      </div>
                      <span style={{ fontSize: 12, color: SILVER }}>
                        Coach : {b.coach?.username ?? '—'}
                        {b.scheduled_at && <> · <span style={{ color: SILVER }}>{fmtDT(b.scheduled_at)}</span></>}
                      </span>
                    </div>
                    {!CLOSED_LABEL[b.status] && <button
                      onClick={() => router.push(`/coaching/${b.id}`)}
                      style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, background: `color-mix(in srgb, ${PURPLE} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${PURPLE} 19%, transparent)`, color: PURPLE, fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0, transition: 'border-color 0.15s' }}
                      onMouseEnter={e => (e.currentTarget.style.borderColor = `color-mix(in srgb, ${PURPLE} 33%, transparent)`)}
                      onMouseLeave={e => (e.currentTarget.style.borderColor = `color-mix(in srgb, ${PURPLE} 19%, transparent)`)}
                    >
                      <FileText size={12} /> Notes
                    </button>}
                  </div>
                </Card>
              ))}
            </div>
          </div>
        )}

        {/* Formations & vidéos */}
        {purchases.length > 0 && (
          <div style={{ marginBottom: 36 }}>
            <SectionLabel text="Formations & vidéos" color={PURPLE} count={purchases.length} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {purchases.map(p => {
                const ct   = p.formation?.content_type ?? 'formation'
                const Icon = ct === 'video' ? Video : BookOpen
                const col  = ct === 'video' ? CYAN : PURPLE
                return (
                  <Card key={p.id}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                      <div style={{ width: 36, height: 36, borderRadius: 9, background: `color-mix(in srgb, ${col} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${col} 19%, transparent)`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <Icon size={16} color={col} />
                      </div>
                      <div style={{ flex: 1 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: CREAM, display: 'block', marginBottom: 2 }}>
                          {p.formation?.title ?? 'Formation'}
                        </span>
                        <span style={{ fontSize: 12, color: SILVER }}>{p.coach?.username ?? '—'}</span>
                      </div>
                      <button
                        onClick={() => router.push(`/formations/${p.formation?.id}/learn`)}
                        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, background: `color-mix(in srgb, ${col} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${col} 19%, transparent)`, color: col, fontSize: 12, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
                      >
                        Accéder <ArrowRight size={11} />
                      </button>
                    </div>
                  </Card>
                )
              })}
            </div>
          </div>
        )}

        {/* Empty */}
        {bookings.length === 0 && purchases.length === 0 && (
          <div style={{ textAlign: 'center', padding: '80px 0' }}>
            <Calendar size={40} color={SILVER} style={{ opacity: 0.2, marginBottom: 16 }} />
            <p style={{ color: SILVER, fontSize: 14, marginBottom: 6 }}>Aucun achat pour l'instant</p>
            <button onClick={() => router.push('/formations')} style={{ marginTop: 16, padding: '10px 24px', background: `${PURPLE}`, border: 'none', borderRadius: 10, color: 'var(--on-brand)', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>
              Explorer la marketplace
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/* ─────────────── Slot picker (post-payment) ─────────────── */

function SlotPicker() {
  const params   = useSearchParams()
  const router   = useRouter()
  const supabase = useMemo(() => createClient(), [])

  const coachId     = params.get('coach_id')
  const formationId = params.get('formation_id')
  const paymentOk   = params.get('payment') === 'success'

  const [authChecked, setAuthChecked] = useState(false)
  const [authorized,  setAuthorized]  = useState(false)
  const [bookingId,   setBookingId]   = useState<string | null>(null)
  const [coach,       setCoach]       = useState<any>(null)
  const [formation,   setFormation]   = useState<any>(null)
  const [slots,       setSlots]       = useState<Date[]>([])

  const today = new Date()
  const [curYear,  setCurYear]  = useState(today.getFullYear())
  const [curMonth, setCurMonth] = useState(today.getMonth())
  const [selDay,   setSelDay]   = useState<Date | null>(null)
  const [selSlot,  setSelSlot]  = useState<Date | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [confirmed,  setConfirmed]  = useState(false)
  const [error,      setError]      = useState('')

  useEffect(() => {
    if (!coachId) return
    const check = async () => {
      const res  = await fetch(`/api/bookings/check?coach_id=${coachId}${formationId ? `&formation_id=${formationId}` : ''}`)
      const data = await res.json()
      if (data.authorized && data.pending_count > 0) {
        setAuthorized(true)
        const pending = data.bookings.find((b: any) => b.status === 'paid_pending_schedule')
        if (pending) setBookingId(pending.id)
      }
      setAuthChecked(true)
    }
    check()
  }, [coachId, formationId])

  useEffect(() => {
    if (!coachId) return
    const load = async () => {
      const [{ data: coachData }, { data: formData }, { data: avails }, bookedTs] = await Promise.all([
        supabase.from('profiles').select('id, username, avatar_url, bio').eq('id', coachId).single(),
        formationId
          ? supabase.from('formations').select('id, title').eq('id', formationId).single()
          : Promise.resolve({ data: null }),
        supabase.from('availabilities').select('day_of_week, slot').eq('coach_id', coachId).eq('booked', false),
        fetchTakenSlots(coachId),
      ])
      setCoach(coachData)
      setFormation(formData)
      setSlots(generateUpcomingSlots(avails ?? [], bookedTs))
    }
    load()
  }, [coachId, formationId, supabase])

  const slotDays = useMemo(() => {
    const set = new Set<string>()
    slots.forEach(s => { if (s.getFullYear() === curYear && s.getMonth() === curMonth) set.add(formatDate(s)) })
    return set
  }, [slots, curYear, curMonth])

  const daySlots = useMemo(() => selDay ? slots.filter(s => isSameDay(s, selDay)) : [], [slots, selDay])
  const tzNotice = useMemo(() => timeZoneNotice(DEFAULT_COACH_TIMEZONE), [])

  const confirmSlot = async () => {
    if (!selSlot || !bookingId) return
    setConfirming(true); setError('')
    try {
      const res  = await fetch('/api/bookings/confirm-slot', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ booking_id: bookingId, scheduled_at: selSlot.toISOString() }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error ?? 'Erreur'); return }
      setConfirmed(true)
    } catch { setError('Erreur réseau.') }
    finally { setConfirming(false) }
  }

  const { offset, daysInMonth } = getMonthDays(curYear, curMonth)

  /* confirm-slot passe la réservation en pending_coach_approval : rien n'est
     confirmé tant que le coach n'a pas accepté. */
  if (confirmed) return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ textAlign: 'center', maxWidth: 440 }}>
        <div style={{ width: 72, height: 72, borderRadius: '50%', background: `color-mix(in srgb, ${AMBER} 9%, transparent)`, border: `2px solid color-mix(in srgb, ${AMBER} 38%, transparent)`, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
          <Clock size={34} color={AMBER} />
        </div>
        <h1 style={{ fontSize: 24, fontWeight: 600, color: CREAM, marginBottom: 8, fontFamily: 'var(--font-syne,sans-serif)' }}>Demande envoyée !</h1>
        <p style={{ color: SILVER, fontSize: 14, lineHeight: 1.6, marginBottom: 10 }}>
          Tu as proposé à <strong style={{ color: CREAM }}>{coach?.username ?? 'ton coach'}</strong> le créneau du&nbsp;
          <strong style={{ color: CREAM }}>
            {selSlot?.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })} à {selSlot?.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
          </strong>
          {selSlot && <> ({shortTimeZoneName(selSlot, getLocalTimeZone())})</>}.
        </p>
        <p style={{ color: SILVER, fontSize: 14, lineHeight: 1.6, marginBottom: 28 }}>
          Le coach a <strong style={{ color: AMBER }}>{COACH_APPROVAL_HOURS} h</strong> pour confirmer. Tu recevras une notification dès sa réponse ; en cas de refus ou sans réponse, tu es remboursé.
        </p>
        <button onClick={() => router.push('/schedule')} style={{ padding: '12px 28px', background: `${PURPLE}`, border: 'none', borderRadius: 10, color: 'var(--on-brand)', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>
          Voir mon planning
        </button>
      </div>
    </div>
  )

  if (!authChecked) return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Loader2 size={32} color={PURPLE} style={{ animation: 'spin 1s linear infinite' }} />
      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  )

  if (!authorized) return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ textAlign: 'center', maxWidth: 400 }}>
        <div style={{ width: 64, height: 64, borderRadius: '50%', background: 'color-mix(in srgb, var(--error) 12%, transparent)', border: '2px solid color-mix(in srgb, var(--error) 35%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
          <AlertCircle size={28} color="var(--error)" />
        </div>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: CREAM, marginBottom: 8 }}>Accès non autorisé</h2>
        <p style={{ color: SILVER, fontSize: 14, marginBottom: 28 }}>
          {!paymentOk
            ? "Tu dois d'abord acheter une session de coaching."
            : "Aucun créneau en attente. Si tu viens de payer, patiente quelques secondes et recharge."}
        </p>
        <button onClick={() => router.push('/formations')} style={{ padding: '10px 24px', background: 'color-mix(in srgb, var(--brand) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 12%, transparent)', borderRadius: 10, color: CREAM, fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
          Voir les formations
        </button>
      </div>
    </div>
  )

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: CREAM }}>
      <div style={{ position: 'fixed', inset: 0, zIndex: 0, pointerEvents: 'none' }}>
      </div>
      <div style={{ position: 'relative', zIndex: 1, maxWidth: 900, margin: '0 auto', padding: '48px 24px 80px' }}>

        {paymentOk && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'color-mix(in srgb, var(--gain) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--gain) 30%, transparent)', borderRadius: 12, padding: '12px 18px', marginBottom: 28 }}>
            <CheckCircle size={18} color="var(--gain)" />
            <span style={{ fontSize: 13, color: 'var(--gain)', fontWeight: 600 }}>Paiement confirmé ! Choisis maintenant ton créneau.</span>
          </div>
        )}

        <div style={{ marginBottom: 36 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <Calendar size={20} color={PURPLE} />
            <h1 style={{ fontSize: 24, fontWeight: 600, color: CREAM, letterSpacing: '-0.3px', fontFamily: 'var(--font-syne,sans-serif)' }}>Planifie ta session</h1>
          </div>
          <p style={{ color: SILVER, fontSize: 14 }}>
            {formation ? `Formation : ${formation.title} · ` : ''}
            Coach : <span style={{ color: CREAM }}>{coach?.username ?? '…'}</span>
          </p>
          <p style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--text-3)', fontSize: 12, marginTop: 6 }}>
            <Clock size={12} /> {tzNotice}
          </p>
        </div>

        <style>{`
          @media (max-width: 760px) {
            .sched-booking-grid { grid-template-columns: 1fr !important; }
          }
        `}</style>
        <div className="sched-booking-grid" style={{ display: 'grid', gridTemplateColumns: slots.length === 0 ? '1fr' : 'minmax(0,1fr) minmax(0,1fr)', gap: 20, alignItems: 'start' }}>
          {/* Calendar */}
          <div style={{ background: 'color-mix(in srgb, var(--brand) 3%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', borderRadius: 18, padding: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
              <button onClick={() => { if (curMonth === 0) { setCurYear(y => y-1); setCurMonth(11) } else setCurMonth(m => m-1); setSelDay(null); setSelSlot(null) }} style={{ background: 'none', border: 'none', color: SILVER, cursor: 'pointer', padding: 4, borderRadius: 6, display: 'flex' }}>
                <ChevronLeft size={18} />
              </button>
              <span style={{ fontWeight: 700, fontSize: 15, color: CREAM }}>{MONTH_NAMES[curMonth]} {curYear}</span>
              <button onClick={() => { if (curMonth === 11) { setCurYear(y => y+1); setCurMonth(0) } else setCurMonth(m => m+1); setSelDay(null); setSelSlot(null) }} style={{ background: 'none', border: 'none', color: SILVER, cursor: 'pointer', padding: 4, borderRadius: 6, display: 'flex' }}>
                <ChevronRight size={18} />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 4, marginBottom: 8 }}>
              {DAY_NAMES.map(d => <div key={d} style={{ textAlign: 'center', fontSize: 11, fontWeight: 700, color: SILVER, paddingBottom: 4 }}>{d}</div>)}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 4 }}>
              {Array.from({ length: offset }).map((_, i) => <div key={`e${i}`} />)}
              {Array.from({ length: daysInMonth }, (_, i) => {
                const day   = i + 1
                const date  = new Date(curYear, curMonth, day)
                const key   = formatDate(date)
                const hasSlt = slotDays.has(key)
                const isPast = date < today && !isSameDay(date, today)
                const isSel  = selDay ? isSameDay(selDay, date) : false
                const isToday = isSameDay(date, today)
                return (
                  <button key={day} disabled={!hasSlt || isPast} onClick={() => { setSelDay(date); setSelSlot(null) }}
                    style={{ aspectRatio: '1', borderRadius: 8, border: 'none', fontSize: 13, fontWeight: isSel ? 800 : 400, cursor: hasSlt && !isPast ? 'pointer' : 'default', background: isSel ? `${PURPLE}` : hasSlt && !isPast ? 'color-mix(in srgb, var(--brand) 12%, transparent)' : 'transparent', color: isSel ? 'var(--on-brand)' : hasSlt && !isPast ? 'var(--brand)' : isPast ? 'var(--text-3)' : SILVER, boxShadow: isSel ? 'none' : 'none', transition: 'all 0.15s', outline: isToday && !isSel ? 'none' : 'none', outlineOffset: -2 }}>
                    {day}
                  </button>
                )
              })}
            </div>
            {slots.length === 0 && (
              <div style={{ marginTop: 20, textAlign: 'center', padding: '20px 0' }}>
                <Clock size={24} color={SILVER} style={{ marginBottom: 10, opacity: 0.5 }} />
                <p style={{ fontSize: 13, color: SILVER }}>Aucun créneau disponible pour le moment.</p>
              </div>
            )}
          </div>

          {/* Time slots */}
          {slots.length > 0 && (
            <div style={{ background: 'color-mix(in srgb, var(--brand) 3%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', borderRadius: 18, padding: 24 }}>
              {!selDay ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 200, gap: 12 }}>
                  <Calendar size={32} color={SILVER} style={{ opacity: 0.4 }} />
                  <p style={{ color: SILVER, fontSize: 13 }}>Sélectionne un jour sur le calendrier</p>
                </div>
              ) : daySlots.length === 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: 200, gap: 12 }}>
                  <Clock size={32} color={SILVER} style={{ opacity: 0.4 }} />
                  <p style={{ color: SILVER, fontSize: 13 }}>Aucun créneau ce jour</p>
                </div>
              ) : (
                <>
                  <h3 style={{ fontSize: 14, fontWeight: 700, color: CREAM, marginBottom: 16 }}>
                    {selDay.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
                  </h3>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,1fr)', gap: 8, marginBottom: 20 }}>
                    {daySlots.map((slot, i) => {
                      const isSel   = selSlot ? selSlot.getTime() === slot.getTime() : false
                      const timeStr = slot.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
                      return (
                        <button key={i} onClick={() => setSelSlot(isSel ? null : slot)}
                          style={{ padding: '10px 0', borderRadius: 10, fontSize: 14, fontWeight: 700, cursor: 'pointer', transition: 'all 0.15s', background: isSel ? `${PURPLE}` : 'color-mix(in srgb, var(--brand) 5%, transparent)', border: isSel ? 'none' : '1px solid color-mix(in srgb, var(--brand) 10%, transparent)', color: isSel ? 'var(--on-brand)' : CREAM, boxShadow: isSel ? 'none' : 'none' }}>
                          {timeStr}
                        </button>
                      )
                    })}
                  </div>
                  {selSlot && (
                    <div style={{ borderTop: '1px solid color-mix(in srgb, var(--brand) 7%, transparent)', paddingTop: 18 }}>
                      <div style={{ fontSize: 13, color: SILVER, marginBottom: 14 }}>
                        Créneau sélectionné : <strong style={{ color: CREAM }}>{selSlot.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</strong>
                      </div>
                      {error && <div style={{ fontSize: 13, color: 'var(--error)', marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}><AlertCircle size={14} /> {error}</div>}
                      <button onClick={confirmSlot} disabled={confirming}
                        style={{ width: '100%', padding: '13px', borderRadius: 12, border: 'none', background: confirming ? 'color-mix(in srgb, var(--brand) 40%, transparent)' : `${PURPLE}`, color: 'var(--on-brand)', fontWeight: 700, fontSize: 14, cursor: confirming ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxShadow: confirming ? 'none' : 'none', transition: 'all 0.2s' }}>
                        {confirming ? <><Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> Confirmation…</> : 'Confirmer ce créneau'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  )
}

/* ─────────────── Router: dashboard vs slot picker ─────────────── */

function ScheduleContent() {
  const params  = useSearchParams()
  const coachId = params.get('coach_id')
  return coachId ? <SlotPicker /> : <Dashboard />
}

export default function SchedulePage() {
  return (
    <Suspense fallback={
      <div style={{ minHeight: '100vh', background: 'var(--bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Loader2 size={32} color="var(--brand)" style={{ animation: 'spin 1s linear infinite' }} />
        <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
      </div>
    }>
      <ScheduleContent />
    </Suspense>
  )
}

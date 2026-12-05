import { timingSafeEqual } from 'node:crypto'
import { after, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { releaseDeclinedBookingPayment } from '@/lib/bookings'
import { MAX_EXPIRIES_PER_RUN, REQUEST_TTL_HOURS, expiredRequests, expiryCutoff, reconcileSince, type ExpiringBooking } from '@/lib/requests/expiry'
import { createAdminSupabaseClient } from '@/lib/supabase/server'
import { sendCoachRequestExpiredEmail, sendStudentRequestExpiredEmail } from '@/lib/email'

/* Tâche horaire (.github/workflows/expire-requests.yml) : une demande de coaching sans réponse du coach
   depuis REQUEST_TTL_HOURS passe en 'expired' et l'élève est remboursé (décision X6).
   - Garde identique à session-reminders : « Authorization: Bearer $CRON_SECRET ». Sans CRON_SECRET, tout est refusé.
   - La séance est réservée (pending_coach_approval → expired) AVANT le remboursement : une acceptation ou un refus
     concurrents ne passent plus, et un second passage ne la relit pas. Clé Stripe expire-<id> en plus.
   - 'expired' sort de l'index unique des créneaux (sql/bookings-slot-unique.sql) : le créneau redevient libre.
   - Remboursement échoué : la séance revient en attente et sera retentée au passage suivant.
   - Rattrapage en tête : une coupure entre la réservation et Stripe laisserait une séance 'expired' non remboursée ;
     chaque passage relit les expirations récentes (refund déjà présent = rien de fait, grâce au contrôle des refunds).
   - Échéance : 48 h après la demande, ou l'heure du créneau si elle arrive avant (lib/requests/expiry.ts).
   - Sans la colonne requested_at (sql/booking-request-expiry.sql), la lecture échoue et rien n'expire. */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type Row = ExpiringBooking & { coach_id: string; student_id: string; formation_id: string | null; stripe_payment_intent_id: string | null }
type Admin = ReturnType<typeof createAdminSupabaseClient>
const COLUMNS = 'id, status, requested_at, scheduled_at, coach_id, student_id, formation_id, stripe_payment_intent_id'

async function titlesOf(admin: Admin, rows: readonly Row[]): Promise<Map<string, string | null>> {
  const ids = [...new Set(rows.map((row) => row.formation_id).filter((id): id is string => !!id))]
  if (!ids.length) return new Map()
  const { data } = await admin.from('formations').select('id, title').in('id', ids)
  return new Map((data ?? []).map((formation) => [formation.id as string, formation.title as string | null]))
}

// Notifications : insertion réservée au service-role (RLS). Emails sans attente : un échec ne bloque pas le cron.
async function notifyExpired(admin: Admin, booking: Row, title: string, refunded: boolean, refundedCents?: number): Promise<void> {
  after(() => sendStudentRequestExpiredEmail(booking.student_id, { formationTitle: title, refundedCents, reason: 'no_answer' }).catch(console.error))
  after(() => sendCoachRequestExpiredEmail(booking.coach_id, { formationTitle: title }).catch(console.error))
  const { error } = await admin.from('notifications').insert([
    {
      user_id: booking.student_id,
      type:    'booking_expired',
      title:   'Demande expirée',
      body:    refunded
        ? `Le coach n’a pas répondu à temps à ta demande "${title}". Cette session t’est remboursée sous 5-10 jours ouvrés.`
        : `Le coach n’a pas répondu à temps à ta demande "${title}". Elle a expiré.`,
      data:    { booking_id: booking.id },
    },
    {
      user_id: booking.coach_id,
      type:    'booking_expired',
      title:   'Demande expirée',
      body:    `Tu n’as pas répondu à temps (${REQUEST_TTL_HOURS} h au plus, avant l’heure du créneau) à une demande de coaching "${title}". Elle a expiré et l’élève a été remboursé.`,
      data:    { booking_id: booking.id },
    },
  ])
  if (error) console.error('[cron/expire-requests] notifications', { booking_id: booking.id, error: error.message })
}

/* Séances déjà 'expired' : rembourse celles dont le remboursement a été perdu. Idempotent. */
async function reconcile(admin: Admin, stripe: Stripe, now: Date): Promise<{ checked: number; recovered: number; failed: number }> {
  const { data, error } = await admin.from('bookings').select(COLUMNS)
    .eq('status', 'expired').gt('requested_at', reconcileSince(now))
    .order('requested_at', { ascending: true }).limit(MAX_EXPIRIES_PER_RUN)
  if (error) {
    console.error('[cron/expire-requests] lecture du rattrapage', error.message)
    return { checked: 0, recovered: 0, failed: 1 }
  }
  const rows = (data ?? []) as Row[]
  const titleOf = await titlesOf(admin, rows)
  let recovered = 0
  let failed = 0
  for (const booking of rows) {
    const payment = await releaseDeclinedBookingPayment(admin, stripe, booking, 'expired')
    if (!payment.ok) {
      failed++
      console.error('[RECONCILE] séance expirée non remboursée', { booking_id: booking.id, error: payment.error })
      continue
    }
    // Ne notifier que le remboursement fait maintenant : les autres ont déjà été notifiés
    if (payment.mode !== 'refunded' || payment.already || !payment.refundedCents) continue
    recovered++
    await notifyExpired(admin, booking, (booking.formation_id && titleOf.get(booking.formation_id)) || 'coaching', true, payment.refundedCents)
  }
  return { checked: rows.length, recovered, failed }
}

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const given = Buffer.from(req.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminSupabaseClient()
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2026-04-22.dahlia' })
  const now = new Date()
  const reconciled = await reconcile(admin, stripe, now)

  const { data, error } = await admin.from('bookings').select(COLUMNS)
    .eq('status', 'pending_coach_approval').not('requested_at', 'is', null)
    .or(`requested_at.lt.${expiryCutoff(now)},scheduled_at.lt.${now.toISOString()}`)
    .order('requested_at', { ascending: true }).limit(MAX_EXPIRIES_PER_RUN)
  if (error) {
    console.error('[cron/expire-requests] lecture', error.message)
    return NextResponse.json({ error: 'Lecture impossible' }, { status: 500 })
  }

  const due = expiredRequests((data ?? []) as Row[], now)
  const titleOf = await titlesOf(admin, due)

  let expired = 0
  let failed = 0
  let skipped = 0
  for (const booking of due) {
    // Réserver d'abord, en exigeant qu'elle soit toujours en attente : une seule exécution (ou action du coach) gagne
    const { data: reserved, error: reserveError } = await admin.from('bookings')
      .update({ status: 'expired' }).eq('id', booking.id).eq('status', 'pending_coach_approval').select('id')
    if (reserveError) {
      console.error('[cron/expire-requests] réservation impossible', { booking_id: booking.id, error: reserveError.message })
      failed++
      continue
    }
    if (!reserved?.length) { skipped++; continue }

    const payment = await releaseDeclinedBookingPayment(admin, stripe, booking, 'expired')
    if (!payment.ok) {
      failed++
      console.error('[cron/expire-requests] remboursement échoué, demande remise en attente', { booking_id: booking.id, error: payment.error })
      const { error: revertError } = await admin.from('bookings').update({ status: 'pending_coach_approval' })
        .eq('id', booking.id).eq('status', 'expired')
      if (revertError) console.error('[RECONCILE] demande expirée mais remboursement échoué', { booking_id: booking.id, error: revertError.message })
      continue
    }
    expired++

    await notifyExpired(admin, booking, (booking.formation_id && titleOf.get(booking.formation_id)) || 'coaching', payment.mode === 'refunded', payment.refundedCents)
  }

  console.info('[cron/expire-requests] résumé', { found: due.length, expired, failed, skipped, reconciled })
  return NextResponse.json({ ok: true, found: due.length, expired, failed, skipped, reconciled })
}

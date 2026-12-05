import { after, NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server'
import { RATE_LIMITS, rateLimitShared, tooManyRequests } from '@/lib/rate-limit'
import { sendAdminAlertEmail, sendCoachSessionCancelledEmail, sendStudentRequestExpiredEmail, sendStudentSessionCancelledEmail } from '@/lib/email'
import { isBookingRefunded, releaseDeclinedBookingPayment } from '@/lib/bookings'
import { isPackExpired, packAnchorSessionId } from '@/lib/packs'
import { CANCEL_FREE_HOURS, cancellationOutcome, coachCancelRollback, outcomeChangedMessage } from '@/lib/requests/cancel'
import { DEFAULT_COACH_TIMEZONE } from '@/lib/timezone'
import { object, oneOf, optional, readJsonBody, uuid } from '@/lib/validate'

/* POST /api/bookings/cancel — Body: { booking_id, expected? }
   Annulation par l'élève ou le coach de la séance (F1, décision X6, règles dans lib/requests/cancel.ts).
   `expected` : l'issue affichée à l'élève avant confirmation. Si elle a changé entre-temps (passage
   sous les 24 h pendant que la fenêtre était ouverte), rien n'est fait et l'élève reconfirme.
   Chaque écriture est conditionnée au statut lu : pas de course avec accept, decline ou le cron.
   Rejouable : un second appel ne rembourse pas et ne notifie pas deux fois.
   Pack expiré (même ancre que confirm-slot) : une demande en attente est remboursée et passe en
   'expired' comme avec le cron ; une séance planifiée n'est plus recréditable (409). */
const CancelBody = object({ booking_id: uuid(), expected: optional(oneOf(['recredit', 'late', 'expired_refund', 'refund'] as const)) })

type BookingRow = {
  id: string; coach_id: string | null; student_id: string; status: string
  scheduled_at: string | null; formation_id: string; stripe_payment_intent_id: string | null
  created_at: string; stripe_session_id: string | null
}

const CHANGED = 'Cette séance a changé entre-temps. Recharge la page.'

export async function POST(req: NextRequest) {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 })
  const limit = await rateLimitShared(`cancel:${user.id}`, RATE_LIMITS.bookingAction.limit, RATE_LIMITS.bookingAction.windowMs)
  if (!limit.ok) return tooManyRequests(limit.retryAfter)

  const body = await readJsonBody(req, CancelBody, { tag: 'bookings/cancel' })
  if (!body.ok) return body.response
  const { booking_id, expected } = body.data

  const { data: booking } = await supabase
    .from('bookings')
    .select('id, coach_id, student_id, status, scheduled_at, formation_id, stripe_payment_intent_id, created_at, stripe_session_id')
    .eq('id', booking_id)
    .or(`student_id.eq.${user.id},coach_id.eq.${user.id}`)
    .maybeSingle<BookingRow>()
  if (!booking) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })

  const actor = booking.student_id === user.id ? 'student' : 'coach'
  const admin = createAdminSupabaseClient()

  // Rejeu après succès : rien à refaire (le coach peut relancer un remboursement échoué, plus bas).
  if (actor === 'student' && (booking.status === 'cancelled_late' || booking.status === 'paid_pending_schedule')) {
    return NextResponse.json({ success: true, already: true })
  }
  if (actor === 'coach' && booking.status === 'cancelled_by_coach') {
    return refundCoachCancel(admin, booking, false)
  }

  const packExpired = actor === 'student' && await isBookingPackExpired(admin, booking)
  const outcome = cancellationOutcome({ actor, status: booking.status, scheduledAt: booking.scheduled_at, packExpired }, new Date())
  if (outcome === 'past') return NextResponse.json({ error: 'Cette séance a déjà commencé, elle ne peut plus être annulée.' }, { status: 409 })
  if (outcome === 'not_cancellable') return NextResponse.json({ error: 'Cette séance ne peut pas être annulée.' }, { status: 409 })
  if (outcome === 'pack_expired') {
    return NextResponse.json({ error: 'Ton pack a expiré, cette séance ne peut plus être recréditée.', outcome, code: 'pack_expired' }, { status: 409 })
  }
  if (expected && expected !== outcome) {
    return NextResponse.json({ error: outcomeChangedMessage(outcome), outcome, code: 'outcome_changed' }, { status: 409 })
  }
  if (outcome === 'expired_refund') return expireOnPackEnd(admin, booking)

  if (outcome === 'refund') {
    // Réserver AVANT de rembourser : le créneau est libéré et un double clic ne rembourse pas deux fois.
    const { data: reserved, error } = await admin.from('bookings')
      .update({ status: 'cancelled_by_coach' })
      .eq('id', booking_id).eq('coach_id', user.id).eq('status', 'scheduled')
      .select('id')
    if (error) {
      console.error('[bookings/cancel] annulation coach non enregistrée', { booking_id, error: error.message })
      return NextResponse.json({ error: 'Annulation non enregistrée, réessaie.' }, { status: 500 })
    }
    if (!reserved?.length) return NextResponse.json({ success: true, already: true })
    return refundCoachCancel(admin, booking, true)
  }

  // Élève : recrédit (créneau libéré, séance à replanifier) ou séance due.
  const update = outcome === 'recredit'
    ? { status: 'paid_pending_schedule', scheduled_at: null, meeting_url: null }
    : { status: 'cancelled_late' }
  let query = admin.from('bookings').update(update)
    .eq('id', booking_id).eq('student_id', user.id).eq('status', booking.status)
  query = booking.scheduled_at ? query.eq('scheduled_at', booking.scheduled_at) : query.is('scheduled_at', null)
  const { data: updated, error } = await query.select('id')
  if (error) {
    console.error('[bookings/cancel] annulation élève non enregistrée', { booking_id, error: error.message })
    return NextResponse.json({ error: 'Annulation non enregistrée, réessaie.' }, { status: 500 })
  }
  // Acceptation, refus ou expiration concurrente : la séance n'est plus celle que l'élève a vue.
  if (!updated?.length) return NextResponse.json({ error: CHANGED }, { status: 409 })

  const coachId = booking.coach_id
  if (coachId) {
    const [title, student] = await Promise.all([formationTitle(admin, booking.formation_id), username(admin, user.id)])
    const when = booking.scheduled_at ? ` du ${fmtParis(booking.scheduled_at)}` : ''
    after(() => sendCoachSessionCancelledEmail(coachId, {
      studentUsername: student ?? 'Un élève', formationTitle: title, scheduledAt: booking.scheduled_at, late: outcome === 'late',
    }).catch(console.error))
    await notify(admin, {
      user_id: coachId,
      title:   'Séance annulée par l’élève',
      body:    outcome === 'recredit'
        ? `${student ?? 'Un élève'} a annulé la séance "${title}"${when}. Le créneau est libéré, l’élève en choisira un autre.`
        : `${student ?? 'Un élève'} a annulé la séance "${title}"${when} à moins de ${CANCEL_FREE_HOURS} h : elle reste due et te sera reversée.`,
      data:    { booking_id, outcome },
    })
  }
  return NextResponse.json({ success: true, outcome })
}

/* Remboursement de la séance annulée par le coach. reservedNow : cet appel vient de poser le
   statut ; sinon c'est un nouvel essai (remboursement précédent échoué), sans danger : la fonction
   vérifie les refunds existants et utilise la clé cancel-<id>. */
async function refundCoachCancel(admin: SupabaseClient, booking: BookingRow, reservedNow: boolean) {
  const stripe  = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2026-04-22.dahlia' })
  const payment = await releaseDeclinedBookingPayment(admin, stripe, booking, 'cancelled_by_coach')
  if (!payment.ok) {
    console.error('[bookings/cancel] remboursement échoué', { booking_id: booking.id, error: payment.error })
    if (reservedNow) {
      // Le remboursement a pu passer chez Stripe malgré l'erreur (réponse perdue) : ne jamais remettre
      // en 'scheduled' une séance dont l'argent est rendu. État illisible → on garde l'annulation.
      let refunded: boolean | null = !booking.stripe_payment_intent_id ? false : null
      if (booking.stripe_payment_intent_id) {
        try { refunded = await isBookingRefunded(stripe, booking.stripe_payment_intent_id, booking.id) }
        catch (err) { console.error('[bookings/cancel] lecture des remboursements impossible', { booking_id: booking.id, error: (err as Error).message }) }
      }
      if (refunded) return notifyCoachCancel(admin, booking, true, null)
      if (coachCancelRollback(refunded) === 'keep') {
        console.error('[RECONCILE] séance annulée par le coach, remboursement incertain', { booking_id: booking.id, error: payment.error })
        await sendAdminAlertEmail({ subject: 'Annulation coach : remboursement à vérifier', details: { booking_id: booking.id, motif: payment.error } })
        return NextResponse.json({ error: 'Le remboursement n’a pas pu être confirmé. Le support va vérifier.' }, { status: 500 })
      }
      // Retour à 'scheduled' pour que le coach réessaie depuis l'agenda. Échoue si le créneau a été repris entre-temps.
      const { error } = await admin.from('bookings').update({ status: 'scheduled' })
        .eq('id', booking.id).eq('status', 'cancelled_by_coach')
      if (error) {
        console.error('[RECONCILE] séance annulée par le coach mais non remboursée', { booking_id: booking.id, error: error.message })
        await sendAdminAlertEmail({ subject: 'Annulation coach non remboursée', details: { booking_id: booking.id, motif: payment.error } })
      }
    }
    return NextResponse.json({ error: 'Le remboursement a échoué, réessaie ou contacte le support.' }, { status: 500 })
  }

  // Notifier une seule fois : appel qui a annulé, ou nouvel essai qui vient de rembourser.
  if (!reservedNow && (payment.mode !== 'refunded' || payment.already)) {
    return NextResponse.json({ success: true, already: true })
  }
  return notifyCoachCancel(admin, booking, payment.mode === 'refunded', payment.refundedCents)
}

async function notifyCoachCancel(admin: SupabaseClient, booking: BookingRow, refunded: boolean, refundedCents: number | null | undefined) {
  const title = await formationTitle(admin, booking.formation_id)
  after(() => sendStudentSessionCancelledEmail(booking.student_id, { formationTitle: title, scheduledAt: booking.scheduled_at, refunded, refundedCents }).catch(console.error))
  const when  = booking.scheduled_at ? ` du ${fmtParis(booking.scheduled_at)}` : ''
  await notify(admin, {
    user_id: booking.student_id,
    title:   'Séance annulée par le coach',
    body:    refunded
      ? `Ton coach a annulé la séance "${title}"${when}. Elle t’est remboursée sous 5 à 10 jours ouvrés.`
      : `Ton coach a annulé la séance "${title}"${when}.`,
    data:    { booking_id: booking.id, outcome: 'refund' },
  })
  return NextResponse.json({ success: true, outcome: 'refund' })
}

/* Pack expiré ? Même ancre que confirm-slot : date d'achat de la 1re séance du pack. */
async function isBookingPackExpired(admin: SupabaseClient, booking: BookingRow): Promise<boolean> {
  let paidAt = booking.created_at
  const anchorSessionId = packAnchorSessionId(booking.stripe_session_id)
  if (anchorSessionId && anchorSessionId !== booking.stripe_session_id) {
    const { data: anchor } = await admin.from('bookings').select('created_at')
      .eq('stripe_session_id', anchorSessionId).eq('student_id', booking.student_id).maybeSingle()
    if (anchor?.created_at && new Date(anchor.created_at) < new Date(paidAt)) paidAt = anchor.created_at
  }
  return isPackExpired(paidAt)
}

/* Demande en attente sur un pack expiré : comme le cron (lib/requests/expiry.ts), 'expired' posé
   AVANT le remboursement, remis en attente si Stripe échoue (le cron la reprendra). */
async function expireOnPackEnd(admin: SupabaseClient, booking: BookingRow) {
  const { data: reserved, error } = await admin.from('bookings').update({ status: 'expired' })
    .eq('id', booking.id).eq('student_id', booking.student_id).eq('status', 'pending_coach_approval')
    .select('id')
  if (error) {
    console.error('[bookings/cancel] expiration non enregistrée', { booking_id: booking.id, error: error.message })
    return NextResponse.json({ error: 'Annulation non enregistrée, réessaie.' }, { status: 500 })
  }
  if (!reserved?.length) return NextResponse.json({ error: CHANGED }, { status: 409 })

  const stripe  = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2026-04-22.dahlia' })
  const payment = await releaseDeclinedBookingPayment(admin, stripe, booking, 'expired')
  if (!payment.ok) {
    console.error('[bookings/cancel] remboursement (pack expiré) échoué, demande remise en attente', { booking_id: booking.id, error: payment.error })
    const { error: revertError } = await admin.from('bookings').update({ status: 'pending_coach_approval' })
      .eq('id', booking.id).eq('status', 'expired')
    if (revertError) console.error('[RECONCILE] demande expirée mais remboursement échoué', { booking_id: booking.id, error: revertError.message })
    return NextResponse.json({ error: 'Le remboursement a échoué, réessaie ou contacte le support.' }, { status: 500 })
  }
  const title = await formationTitle(admin, booking.formation_id)
  after(() => sendStudentRequestExpiredEmail(booking.student_id, {
    formationTitle: title, refundedCents: payment.mode === 'refunded' ? payment.refundedCents : null, reason: 'pack_expired',
  }).catch(console.error))
  if (booking.coach_id) {
    await notify(admin, {
      user_id: booking.coach_id,
      title:   'Demande annulée par l’élève',
      body:    `La demande "${title}" a été annulée : le pack de l’élève a expiré, la séance lui est remboursée.`,
      data:    { booking_id: booking.id, outcome: 'expired_refund' },
    })
  }
  return NextResponse.json({ success: true, outcome: 'expired_refund' })
}

async function formationTitle(admin: SupabaseClient, formationId: string): Promise<string> {
  const { data } = await admin.from('formations').select('title').eq('id', formationId).maybeSingle()
  return (data?.title as string | undefined) ?? 'coaching'
}

async function username(admin: SupabaseClient, id: string): Promise<string | null> {
  const { data } = await admin.from('profiles').select('username').eq('id', id).maybeSingle()
  return (data?.username as string | null | undefined) ?? null
}

const fmtParis = (iso: string) => new Date(iso).toLocaleString('fr-FR', {
  timeZone: DEFAULT_COACH_TIMEZONE, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
})

// Insertion réservée au service-role (RLS). Un échec n'annule pas l'annulation : il est journalisé.
async function notify(admin: SupabaseClient, n: { user_id: string; title: string; body: string; data: Record<string, unknown> }) {
  const { error } = await admin.from('notifications').insert({ ...n, type: 'booking_cancelled' })
  if (error) console.error('[bookings/cancel] notification non envoyée', { booking_id: n.data.booking_id, error: error.message })
}

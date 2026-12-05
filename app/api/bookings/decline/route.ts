import { after, NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server'
import { RATE_LIMITS, rateLimitShared, tooManyRequests } from '@/lib/rate-limit'
import { sendStudentBookingDeclinedEmail } from '@/lib/email'
import { releaseDeclinedBookingPayment } from '@/lib/bookings'
import { object, readJsonBody, uuid } from '@/lib/validate'

// POST /api/bookings/decline — Body: { booking_id }
// Q11 : schéma (UUID) avant toute lecture en base ; 415 / 413 / 400 gérés par readJsonBody.
const DeclineBody = object({ booking_id: uuid() })

export async function POST(req: NextRequest) {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 })
  const limit = await rateLimitShared(`decline:${user.id}`, RATE_LIMITS.bookingAction.limit, RATE_LIMITS.bookingAction.windowMs)
  if (!limit.ok) return tooManyRequests(limit.retryAfter)

  const body = await readJsonBody(req, DeclineBody, { tag: 'bookings/decline' })
  if (!body.ok) return body.response
  const { booking_id } = body.data

  // declined_by_coach accepté : un nouvel essai après un échec Stripe relance le
  // remboursement (sans danger : contrôle des refunds + clé decline-<id>).
  const { data: booking } = await supabase
    .from('bookings')
    .select('id, coach_id, student_id, stripe_payment_intent_id, status, formation_id')
    .eq('id', booking_id)
    .eq('coach_id', user.id)
    .in('status', ['pending_coach_approval', 'declined_by_coach'])
    .single()

  if (!booking) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2026-04-22.dahlia' })
  const admin  = createAdminSupabaseClient()

  /* Réserver la séance AVANT de rembourser : une acceptation concurrente ne
     peut plus la confirmer, et un double clic ne rembourse pas deux fois.
     Écriture service-role (propriété vérifiée ci-dessus ; RLS). */
  let reservedNow = false
  if (booking.status === 'pending_coach_approval') {
    const { data: reserved, error } = await admin
      .from('bookings')
      .update({ status: 'declined_by_coach' })
      .eq('id', booking_id)
      .eq('coach_id', user.id)
      .eq('status', 'pending_coach_approval')
      .select('id')
    if (error) {
      console.error('[bookings/decline] réservation du refus impossible', { booking_id, error: error.message })
      return NextResponse.json({ error: 'Refus non enregistré, réessaie.' }, { status: 500 })
    }
    // Requête concurrente (acceptation ou double clic) : déjà traitée.
    if (!reserved?.length) return NextResponse.json({ success: true, already: true })
    reservedNow = true
  }

  const payment = await releaseDeclinedBookingPayment(admin, stripe, booking)
  if (!payment.ok) {
    console.error('[bookings/decline]', { booking_id, error: payment.error })
    // Repasse en attente pour que le coach puisse réessayer depuis son agenda.
    if (reservedNow) {
      const { error } = await admin.from('bookings').update({ status: 'pending_coach_approval' })
        .eq('id', booking_id).eq('status', 'declined_by_coach')
      if (error) console.error('[RECONCILE] refus enregistré mais remboursement échoué', { booking_id, error: error.message })
    }
    return NextResponse.json({ error: 'Le remboursement a échoué, réessaie ou contacte le support.' }, { status: 500 })
  }

  // Notifier une seule fois : appel qui a refusé, ou nouvel essai qui vient de rembourser.
  if (!reservedNow && (payment.mode !== 'refunded' || payment.already)) {
    return NextResponse.json({ success: true, already: true })
  }

  const { data: formation } = await supabase
    .from('formations').select('title').eq('id', booking.formation_id).single()

  const { data: coach } = await supabase
    .from('profiles').select('username').eq('id', user.id).single()

  // Notifications : insertion réservée au service-role (RLS)
  await admin.from('notifications').insert({
    user_id: booking.student_id,
    type:    'booking_declined',
    title:   'Coaching refusé',
    body:    payment.mode === 'refunded'
      ? `Ta session "${formation?.title ?? 'coaching'}" a été refusée. Cette session t’est remboursée sous 5-10 jours ouvrés.`
      : `Ta demande de coaching "${formation?.title ?? 'coaching'}" a été refusée.`,
    data:    { booking_id },
  })

  after(() => sendStudentBookingDeclinedEmail({
    studentId:      booking.student_id,
    coachUsername:  coach?.username ?? 'Ton coach',
    formationTitle: formation?.title ?? 'ton coaching',
    refunded:       payment.mode === 'refunded',
    refundedCents:  payment.mode === 'refunded' ? payment.refundedCents : null,
  }).catch(err => console.error('[bookings/decline] email error:', err.message)))

  return NextResponse.json({ success: true })
}

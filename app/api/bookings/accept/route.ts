import { after, NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server'
import { RATE_LIMITS, rateLimitShared, tooManyRequests } from '@/lib/rate-limit'
import { sendStudentBookingAcceptedEmail } from '@/lib/email'
import { createMeetingRoom, isBookingRefunded } from '@/lib/bookings'
import { object, readJsonBody, uuid } from '@/lib/validate'

// POST /api/bookings/accept — Body: { booking_id }
// Q11 : schéma (UUID) avant toute lecture en base ; 415 / 413 / 400 gérés par readJsonBody.
const AcceptBody = object({ booking_id: uuid() })

export async function POST(req: NextRequest) {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 })
  const limit = await rateLimitShared(`accept:${user.id}`, RATE_LIMITS.bookingAction.limit, RATE_LIMITS.bookingAction.windowMs)
  if (!limit.ok) return tooManyRequests(limit.retryAfter)

  const body = await readJsonBody(req, AcceptBody, { tag: 'bookings/accept' })
  if (!body.ok) return body.response
  const { booking_id } = body.data

  const { data: booking } = await supabase
    .from('bookings')
    .select('id, coach_id, student_id, stripe_payment_intent_id, status, formation_id, scheduled_at')
    .eq('id', booking_id)
    .eq('coach_id', user.id)
    .eq('status', 'pending_coach_approval')
    .single()

  if (!booking) return NextResponse.json({ error: 'Booking not found' }, { status: 404 })
  // Créneau dépassé : la demande expire et sera remboursée (cron expire-requests)
  if (booking.scheduled_at && new Date(booking.scheduled_at).getTime() < Date.now()) {
    return NextResponse.json({ error: 'Ce créneau est déjà passé' }, { status: 409 })
  }

  /* Paiement capturé à l'achat (décision X6) : accepter ne capture rien. On
     vérifie seulement qu'il est bien encaissé et que CETTE séance n'a pas été
     remboursée. */
  if (booking.stripe_payment_intent_id) {
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2026-04-22.dahlia' })
    try {
      const pi = await stripe.paymentIntents.retrieve(booking.stripe_payment_intent_id)
      if (pi.status !== 'succeeded') {
        console.error('[bookings/accept] paiement non encaissé', { booking_id, pi_status: pi.status })
        return NextResponse.json({ error: 'Le paiement de cette séance n\u2019est pas encaissé. Contacte le support.' }, { status: 409 })
      }
      if (await isBookingRefunded(stripe, booking.stripe_payment_intent_id, booking_id)) {
        return NextResponse.json({ error: 'Cette séance a déjà été remboursée, elle ne peut plus être confirmée.' }, { status: 409 })
      }
    } catch (e: unknown) {
      console.error('[bookings/accept] lecture Stripe impossible:', (e as Error).message)
      return NextResponse.json({ error: 'Vérification du paiement impossible, réessaie.' }, { status: 502 })
    }
  }

  // Room visio Daily (onlypok.daily.co) avec repli Jitsi si l'API échoue
  const meetingUrl = await createMeetingRoom(booking_id, booking.scheduled_at)

  // Écriture service-role (propriété + statut vérifiés ci-dessus ; aucune écriture client sur bookings — RLS)
  const { data: updated, error } = await createAdminSupabaseClient()
    .from('bookings')
    .update({ status: 'scheduled', ...(meetingUrl ? { meeting_url: meetingUrl } : {}) })
    .eq('id', booking_id)
    .eq('status', 'pending_coach_approval')
    .select('id')

  // Refus (ou acceptation) concurrent : la séance n'est plus en attente.
  if (!error && !updated?.length) {
    return NextResponse.json({ error: 'Cette demande a déjà été traitée.' }, { status: 409 })
  }
  if (error) {
    // Rien n'a bougé côté Stripe : un nouvel essai suffit (détail dans les logs seulement).
    console.error('[bookings/accept] statut non mis à jour', { booking_id, error: error.message })
    return NextResponse.json({ error: 'Confirmation non enregistrée : réessaie ou contacte le support.' }, { status: 500 })
  }

  const { data: formation } = await supabase
    .from('formations').select('title').eq('id', booking.formation_id).single()

  const { data: coach } = await supabase
    .from('profiles').select('username').eq('id', user.id).single()

  // Notifications : insertion réservée au service-role (RLS)
  await createAdminSupabaseClient().from('notifications').insert({
    user_id: booking.student_id,
    type:    'booking_accepted',
    title:   'Coaching confirmé !',
    body:    `Ta session "${formation?.title ?? 'coaching'}" est confirmée.${booking.scheduled_at ? ' Retrouve le lien de visio dans ton planning.' : ''}`,
    data:    { booking_id, meeting_url: meetingUrl },
  })

  after(() => sendStudentBookingAcceptedEmail({
    studentId:      booking.student_id,
    coachUsername:  coach?.username ?? 'Ton coach',
    formationTitle: formation?.title ?? 'ton coaching',
    bookingId:      booking_id,
    scheduledAt:    booking.scheduled_at ?? null,
  }).catch(err => console.error('[bookings/accept] email error:', err.message)))

  return NextResponse.json({ success: true, meeting_url: meetingUrl })
}

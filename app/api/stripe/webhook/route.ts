import { after, NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createAdminSupabaseClient } from '@/lib/supabase/server'
import { sendAdminAlertEmail } from '@/lib/email'
import { recordPurchaseFromSession } from '@/lib/purchases'
import { ensureCoachingBookings } from '@/lib/bookings'
import { handleChargeRefunded, handleDisputeCreated } from './events'

/* Disable body parsing — Stripe needs the raw buffer to verify the signature */
export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2026-04-22.dahlia' })
  const body      = await req.text()
  const signature = req.headers.get('stripe-signature')

  if (!signature) return NextResponse.json({ error: 'Missing signature' }, { status: 400 })

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, signature, process.env.STRIPE_WEBHOOK_SECRET!)
  } catch (err: unknown) {
    console.error('[stripe/webhook] signature verification failed:', err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 })
  }

  if (event.type === 'checkout.session.completed') {
    const session     = event.data.object as Stripe.Checkout.Session
    /* Capture immédiate : rien à créer tant que l'argent n'est pas encaissé. */
    if (session.payment_status !== 'paid') {
      console.error('[stripe/webhook] session complétée mais non payée, ignorée', { session: session.id, payment_status: session.payment_status })
      return NextResponse.json({ received: true })
    }
    const meta        = session.metadata ?? {}
    const formationId = meta.formation_id
    const userId      = meta.user_id
    const coachId     = meta.coach_id
    const contentType  = meta.content_type
    const packIndex    = meta.pack_index !== '' ? Number(meta.pack_index) : null
    const scheduledAt  = meta.scheduled_at !== '' ? meta.scheduled_at : null

    if (!formationId || !userId) {
      console.error('[stripe/webhook] missing metadata', meta)
      return NextResponse.json({ error: 'Missing metadata' }, { status: 400 })
    }

    const supabase = createAdminSupabaseClient()

    /* Toujours enregistrer l'achat (upsert partagé, montants inclus).
       En cas d'échec, on renvoie 500 pour que Stripe retente le webhook. */
    const { error: purchaseError } = await recordPurchaseFromSession(supabase, session)
    if (purchaseError) {
      console.error('[stripe/webhook] purchase insert error:', purchaseError.message)
      after(() => sendAdminAlertEmail({
        subject: 'Webhook Stripe — insert formation_purchases échoué',
        details: { stripe_session: session.id, formation_id: formationId, user_id: userId, erreur: purchaseError.message },
      }).catch(() => {}))
      return NextResponse.json({ error: 'purchase insert failed' }, { status: 500 })
    }

    /* Pour les coachings : bookings + notifications via la lib partagée
       (même chemin que verify-session — idempotence incluse) */
    if (contentType === 'coaching' && coachId) {
      const { error: bookingError } = await ensureCoachingBookings(supabase, session)
      /* M1 : pack aberrant. Rejouer ne changerait rien : 200 pour que Stripe
         s'arrête, alerte pour que l'admin rembourse ou corrige le pack. */
      if (bookingError?.code === 'invalid_pack') {
        console.error('[stripe/webhook] pack invalide, séances non créées', { session: session.id, formation_id: formationId, erreur: bookingError.message })
        await sendAdminAlertEmail({
          subject: 'Webhook Stripe — pack de coaching invalide, séances non créées',
          details: { stripe_session: session.id, formation_id: formationId, student_id: userId, coach_id: coachId, erreur: bookingError.message },
        }).catch(() => {})
        return NextResponse.json({ received: true })
      }
      if (bookingError) {
        /* Un élève a payé mais sa session n'existe pas : 500 pour que Stripe
           retente (l'idempotence de la lib reprendra où on s'est arrêté). */
        console.error('[stripe/webhook] booking error:', bookingError.message)
        after(() => sendAdminAlertEmail({
          subject: 'Webhook Stripe — booking payé non créé',
          details: {
            stripe_session: session.id, formation_id: formationId,
            student_id: userId, coach_id: coachId, erreur: bookingError.message,
          },
        }).catch(() => {}))
        return NextResponse.json({ error: 'booking insert failed' }, { status: 500 })
      }
    }
  }

  /* R9 — remboursements, litiges, échecs. Idempotents : une erreur répond 500
     et Stripe rejoue l'événement. */
  try {
    switch (event.type) {
      case 'charge.refunded':
        await handleChargeRefunded(createAdminSupabaseClient(), stripe, event.data.object)
        break
      case 'charge.dispute.created':
        await handleDisputeCreated(createAdminSupabaseClient(), stripe, event.data.object)
        break
      /* Ni réservation ni achat : ils ne naissent que sur checkout.session.completed
         payé. Un échec de carte peut précéder un paiement réussi de la même session. */
      case 'payment_intent.payment_failed': {
        const pi = event.data.object
        console.warn('[stripe/webhook] paiement échoué', { event: event.id, payment_intent: pi.id, code: pi.last_payment_error?.code, decline_code: pi.last_payment_error?.decline_code })
        break
      }
      case 'checkout.session.expired': {
        const s = event.data.object
        console.info('[stripe/webhook] session Checkout expirée', { event: event.id, session: s.id, formation_id: s.metadata?.formation_id, user_id: s.metadata?.user_id })
        break
      }
    }
  } catch (err) {
    console.error(`[stripe/webhook] ${event.type} en échec`, { event: event.id, erreur: (err as Error).message })
    return NextResponse.json({ error: `${event.type} failed` }, { status: 500 })
  }

  return NextResponse.json({ received: true })
}

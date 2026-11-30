import type Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendAdminAlertEmail } from '@/lib/email'
import { markBookingsRefunded } from '@/lib/bookings'
import { markPurchaseRefunded } from '@/lib/purchases'
import { ALERTED_KEY, planBookingRefunds } from './refund-plan'

/* Traitement des échecs, remboursements et litiges (R9). Chaque fonction est
   idempotente et LÈVE en cas d'échec : la route répond 500 et Stripe rejoue. */

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === 'string' ? v : v?.id ?? null

/* charge.refunded : séances de coaching et/ou achat de contenu. */
export async function handleChargeRefunded(admin: SupabaseClient, stripe: Stripe, charge: Stripe.Charge): Promise<void> {
  const piId = idOf(charge.payment_intent)
  if (!piId) {
    console.error('[stripe/webhook] charge.refunded sans payment_intent, ignoré', { charge: charge.id })
    return
  }

  const [bookingsRes, refunds] = await Promise.all([
    admin.from('bookings').select('id, status').eq('stripe_payment_intent_id', piId),
    stripe.refunds.list({ payment_intent: piId, limit: 100 }),
  ])
  if (bookingsRes.error) throw new Error(`lecture bookings : ${bookingsRes.error.message}`)
  const bookings = bookingsRes.data ?? []

  /* Un refund 'pending' peut encore échouer : charge.refund.updated n'est pas
     traité, on le signale pour vérification manuelle. */
  const pending = refunds.data.filter(r => r.status === 'pending').map(r => r.id)
  if (pending.length) console.warn('[stripe/webhook] refund encore pending, peut encore échouer', { charge: charge.id, payment_intent: piId, refunds: pending })

  const plan = planBookingRefunds(bookings, refunds.data, charge.refunded)
  const { error: bookingError, updated } = await markBookingsRefunded(admin, plan.toRefund)
  if (bookingError) throw new Error(`mise à jour bookings : ${bookingError.message}`)

  /* Total uniquement : un remboursement partiel ne retire pas l'accès. */
  let purchaseFound = false
  if (charge.refunded) {
    const res = await markPurchaseRefunded(admin, stripe, piId)
    if (res.error) throw new Error(`formation_purchases.refunded_at : ${res.error.message}`)
    purchaseFound = res.found
  }

  console.info('[stripe/webhook] charge.refunded', {
    charge: charge.id, payment_intent: piId, total: charge.refunded,
    amount_refunded: charge.amount_refunded, bookings_refunded: updated, purchase_marked: purchaseFound,
    unattributed: plan.unattributed.map(r => r.id),
  })

  if (charge.refunded && !bookings.length && !purchaseFound) {
    await alertOnce(stripe, refunds.data.filter(r => r.metadata?.[ALERTED_KEY] !== '1').map(r => r.id), {
      subject: 'Remboursement Stripe sans achat OnlyPok correspondant',
      details: { charge: charge.id, payment_intent: piId, montant_rembourse: charge.amount_refunded / 100 },
    })
  }
  if (plan.unattributed.length) {
    await alertOnce(stripe, plan.unattributed.map(r => r.id), {
      subject: 'Remboursement partiel non attribuable — à traiter à la main',
      details: {
        charge: charge.id, payment_intent: piId,
        refunds: plan.unattributed.map(r => r.id).join(', '),
        seances_du_paiement: bookings.map(b => `${b.id} (${b.status})`).join(', ') || 'aucune (formation ou vidéo)',
        note: 'Aucune séance ni aucun accès modifié. Mettre metadata.booking_id sur le refund, ou traiter en base.',
      },
    })
  }
}

/* charge.dispute.created : alerte + journal, l'accès n'est pas retiré. */
export async function handleDisputeCreated(admin: SupabaseClient, stripe: Stripe, dispute: Stripe.Dispute): Promise<void> {
  const piId = idOf(dispute.payment_intent)
  const { data: bookings, error } = piId
    ? await admin.from('bookings').select('id, status, student_id, coach_id').eq('stripe_payment_intent_id', piId)
    : { data: [], error: null }
  if (error) throw new Error(`lecture bookings : ${error.message}`)

  console.error('[stripe/webhook] litige ouvert', {
    dispute: dispute.id, charge: idOf(dispute.charge), payment_intent: piId,
    amount: dispute.amount, reason: dispute.reason, status: dispute.status,
  })
  /* Relu chez Stripe : le snapshot de l'événement ignore une alerte déjà posée par un rejeu. */
  const current = await stripe.disputes.retrieve(dispute.id)
  if (current.metadata?.[ALERTED_KEY] === '1') return

  await sendAlertOrThrow({
    subject: 'Litige Stripe ouvert — réponse à préparer',
    details: {
      dispute: dispute.id, charge: idOf(dispute.charge), payment_intent: piId,
      montant: dispute.amount / 100, motif: dispute.reason, statut: dispute.status,
      preuves_avant: dispute.evidence_details?.due_by ? new Date(dispute.evidence_details.due_by * 1000).toISOString() : null,
      seances: (bookings ?? []).map(b => `${b.id} (${b.status})`).join(', ') || 'aucune (formation ou vidéo)',
      note: 'Accès non retiré automatiquement.',
    },
  })
  await stripe.disputes.update(dispute.id, { metadata: { [ALERTED_KEY]: '1' } })
}

/* Une alerte par lot de refunds, marqués ensuite : un rejeu ne la renvoie pas.
   Alerte non partie (false) : rien n'est marqué, l'erreur remonte, Stripe rejoue. */
async function alertOnce(
  stripe: Stripe,
  refundIds: string[],
  alert: { subject: string; details: Record<string, unknown> },
): Promise<void> {
  if (!refundIds.length) return
  await sendAlertOrThrow(alert)
  await Promise.all(refundIds.map(id => stripe.refunds.update(id, { metadata: { [ALERTED_KEY]: '1' } })))
}

/* sendAdminAlertEmail renvoie false si ADMIN_ALERT_EMAIL manque ou si l'envoi
   échoue. Lu via unknown : reste juste tant que son type de retour est void. */
async function sendAlertOrThrow(alert: { subject: string; details: Record<string, unknown> }): Promise<void> {
  const sent: unknown = await sendAdminAlertEmail(alert)
  if (sent === false) throw new Error(`alerte admin non envoyée : ${alert.subject}`)
}

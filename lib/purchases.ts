import type Stripe from 'stripe'
import type { SupabaseClient } from '@supabase/supabase-js'
import { after } from 'next/server'
import { splitPayment } from '@/lib/fees'
import { sendPurchaseConfirmationEmail } from '@/lib/email'
import { CGV_VERSION } from '@/lib/constants'

type PurchaseError = { message: string; code?: string } | null

/* Colonne stripe_session_id absente = migration sql/formation-purchases-ledger.sql
   pas encore exécutée. 42703 : colonne inconnue dans un filtre ; PGRST204 :
   colonne inconnue du cache de schéma PostgREST à l'écriture. */
function isLedgerMissing(err: { code?: string } | null): boolean {
  if (!err) return false
  return err.code === '42703' || err.code === 'PGRST204'
}

/* H1 — formation_purchases.content_type (sql/security-hardening-2026-11.sql) fige le
   type vendu : le coach peut changer formations.content_type après la vente. Avant
   le SQL, colonne absente : repli journalisé, l'écriture se refait sans elle. */
export const isPurchaseTypeColumnMissing = (err: { code?: string; message?: string } | null): boolean =>
  !!err && (err.code === '42703' || err.code === 'PGRST204') && (err.message ?? '').includes('content_type')

async function writeWithType<E extends { code?: string; message?: string } | null>(
  fields: Record<string, unknown>,
  contentType: string | null,
  write: (fields: Record<string, unknown>) => PromiseLike<{ error: E }>,
): Promise<{ error: E }> {
  if (!contentType) return write(fields)
  const first = await write({ ...fields, content_type: contentType })
  if (!isPurchaseTypeColumnMissing(first.error)) return first
  console.error('[purchases] content_type absente (sql/security-hardening-2026-11.sql à exécuter) : type de vente non figé')
  return write(fields)
}

const toErr = (e: { message: string; code?: string } | null): PurchaseError =>
  e ? { message: e.message, code: e.code } : null

/* Source unique d'écriture dans formation_purchases.
   Trois chemins de paiement passent ici (webhook Stripe, verify-session,
   redirect success de la page formation), parfois en même temps.

   Registre (R10) : UNE LIGNE PAR PAIEMENT, clé unique stripe_session_id. Un
   second achat de coaching par le même élève crée une nouvelle ligne au lieu
   d'écraser le montant du premier. Idempotent : rejouer la même session ne
   crée jamais de doublon (ligne déjà là, ou 23505 sur la clé unique en cas de
   course entre deux chemins).

   Transition : les lignes antérieures à la migration n'ont pas de
   stripe_session_id. Si une session arrive (rejeu webhook, rechargement de
   l'URL de succès) et qu'une ligne « historique » lui correspond, on la
   rattache plutôt que d'en créer une seconde.

   Avant la migration SQL : repli automatique sur l'ancien upsert
   (formation_id, user_id) — aucune régression si le code est déployé avant.

   inserted=true seulement pour l'appel qui a créé la ligne de ce paiement :
   c'est lui, et lui seul, qui envoie l'email d'achat (E5, hors coaching).

   L3 : l'accord aux CGV recueilli par Checkout est ensuite conservé sur la ligne. */
export async function recordPurchaseFromSession(
  admin: SupabaseClient,
  session: Stripe.Checkout.Session,
): Promise<{ error: PurchaseError; inserted?: boolean }> {
  const result = await recordPurchaseRow(admin, session)
  if (!result.error) await recordTermsConsent(admin, session)
  return result
}

/* L3 — accord aux CGV (case Stripe consent_collection) : date et version, une
   seule fois par paiement. Jamais bloquant pour l'achat : un échec est journalisé.
   Avant sql/purchase-consent.sql, colonnes absentes : repli journalisé, rien d'écrit.
   La date est celle du premier enregistrement (Stripe ne date pas l'accord). */
async function recordTermsConsent(admin: SupabaseClient, session: Stripe.Checkout.Session): Promise<void> {
  if (session.consent?.terms_of_service !== 'accepted') return
  const { error } = await admin.from('formation_purchases')
    .update({ terms_accepted_at: new Date().toISOString(), terms_version: session.metadata?.cgv_version || CGV_VERSION })
    .eq('stripe_session_id', session.id).is('terms_accepted_at', null)
  if (!error) return
  if ((error.code === '42703' || error.code === 'PGRST204') && (error.message ?? '').includes('terms_')) {
    console.error('[purchases] terms_accepted_at absente (sql/purchase-consent.sql à exécuter) : accord aux CGV non conservé', { session: session.id })
    return
  }
  console.error('[purchases] accord aux CGV non enregistré', { session: session.id, erreur: error.message })
}

async function recordPurchaseRow(
  admin: SupabaseClient,
  session: Stripe.Checkout.Session,
): Promise<{ error: PurchaseError; inserted?: boolean }> {
  const meta        = session.metadata ?? {}
  const formationId = meta.formation_id
  const userId      = meta.user_id
  const contentType = meta.content_type || null

  if (!formationId || !userId) {
    return { error: { message: 'Missing formation_id/user_id in session metadata' } }
  }

  /* Garde : si Stripe ne fournit pas de montant (session edge-case), on
     n'écrit aucun montant — jamais d'écrasement d'un montant correct. */
  const amounts = session.amount_total == null ? null : splitPayment(contentType, session.amount_total / 100)

  /* 1. Ce paiement est-il déjà enregistré ? */
  const { data: existing, error: existingError } = await admin
    .from('formation_purchases')
    .select('id')
    .eq('stripe_session_id', session.id)
    .limit(1)

  if (existingError) {
    if (isLedgerMissing(existingError)) return legacyUpsert(admin, formationId, userId, amounts)
    return { error: toErr(existingError) }
  }
  if (existing && existing.length > 0) return { error: null }

  /* 2. Ligne historique (sans stripe_session_id) à rattacher ?
     - formation / vidéo : un seul achat possible → la ligne historique EST
       ce paiement.
     - coaching : seulement si la ligne a été créée après l'ouverture de la
       session Stripe (= créée par ce paiement) ; sinon c'est un achat
       antérieur et ce paiement mérite sa propre ligne. */
  const { data: legacyRows, error: legacyError } = await admin
    .from('formation_purchases')
    .select('id, created_at')
    .eq('formation_id', formationId)
    .eq('user_id', userId)
    .is('stripe_session_id', null)
    .order('created_at', { ascending: false })
    .limit(1)
  if (legacyError) return { error: toErr(legacyError) }

  const legacy = legacyRows?.[0]
  const sessionCreatedMs = (session.created ?? 0) * 1000
  const legacyMatches = !!legacy && (
    contentType !== 'coaching'
    || (legacy.created_at != null && new Date(legacy.created_at).getTime() >= sessionCreatedMs)
  )
  if (legacy && legacyMatches) {
    const { error } = await writeWithType({ stripe_session_id: session.id, ...(amounts ?? {}) }, contentType, fields => admin
      .from('formation_purchases')
      .update(fields)
      .eq('id', legacy.id)
      .is('stripe_session_id', null))
    if (!error) return { error: null }
    // 23505 : un autre chemin a enregistré cette session entre-temps — OK
    if (error.code === '23505') return { error: null }
    return { error: toErr(error) }
  }

  /* 3. Nouveau paiement : nouvelle ligne */
  const { error: insertError } = await writeWithType({
    formation_id:      formationId,
    user_id:           userId,
    stripe_session_id: session.id,
    ...(amounts ?? {}),
  }, contentType, fields => admin.from('formation_purchases').insert(fields))
  if (!insertError) {
    /* after : l'envoi survit à la réponse (Vercel). Le coaching a ses propres emails (lib/bookings.ts). */
    if (contentType !== 'coaching') {
      after(() => sendPurchaseConfirmationEmail({ userId, formationId, amountCents: session.amount_total }).catch(console.error))
    }
    return { error: null, inserted: true }
  }

  if (insertError.code === '23505') {
    /* Course entre webhook et verify-session : la même session vient d'être
       insérée par l'autre chemin → idempotent. Mais si la base a encore
       l'ancienne contrainte UNIQUE(formation_id, user_id) (migration
       partielle), on retombe sur l'ancien upsert pour ne rien perdre. */
    const { data: again } = await admin
      .from('formation_purchases').select('id').eq('stripe_session_id', session.id).limit(1)
    if (again && again.length > 0) return { error: null }
    return legacyUpsert(admin, formationId, userId, amounts)
  }
  if (isLedgerMissing(insertError)) return legacyUpsert(admin, formationId, userId, amounts)
  return { error: toErr(insertError) }
}

/* Ancien comportement (avant migration) : une ligne par (formation_id, user_id).
   Limite connue : un rachat de coaching écrase le montant du 1er achat. */
async function legacyUpsert(
  admin: SupabaseClient,
  formationId: string,
  userId: string,
  amounts: { amount_paid: number; net_amount: number; platform_fee_pct: number } | null,
): Promise<{ error: PurchaseError }> {
  const { error } = amounts
    ? await admin.from('formation_purchases').upsert({
        formation_id: formationId,
        user_id:      userId,
        ...amounts,
      }, { onConflict: 'formation_id,user_id' })
    : await admin.from('formation_purchases').upsert({
        formation_id: formationId,
        user_id:      userId,
      }, { onConflict: 'formation_id,user_id', ignoreDuplicates: true })
  return { error: toErr(error) }
}

/* refunded_at absente = sql/purchase-refunds.sql pas encore exécuté. */
const isRefundColumnMissing = (err: { code?: string; message?: string } | null): boolean =>
  !!err && (err.code === '42703' || err.code === 'PGRST204') && (err.message ?? '').includes('refunded_at')

/* Achat valable (non remboursé) de ce contenu par cet utilisateur. Avant le
   SQL, repli explicite sans le filtre (loggué) : comportement d'avant R9.
   Lève une erreur si la lecture échoue : l'appelant décide quoi en faire. */
export async function hasActivePurchase(
  client: SupabaseClient,
  formationId: string,
  userId: string,
): Promise<boolean> {
  const base = () => client.from('formation_purchases').select('id')
    .eq('formation_id', formationId).eq('user_id', userId).limit(1)
  const { data, error } = await base().is('refunded_at', null)
  if (!error) return (data?.length ?? 0) > 0
  if (!isRefundColumnMissing(error)) throw new Error(error.message)
  console.error('[purchases] refunded_at absente (sql/purchase-refunds.sql à exécuter) : achats remboursés non filtrés')
  const legacy = await base()
  if (legacy.error) throw new Error(legacy.error.message)
  return (legacy.data?.length ?? 0) > 0
}

/* Remboursement total d'un paiement (webhook charge.refunded) : l'achat lié
   à la session Checkout de ce PaymentIntent reçoit refunded_at. Idempotent :
   une ligne déjà marquée n'est pas réécrite. found=false : aucun achat connu. */
export async function markPurchaseRefunded(
  admin: SupabaseClient,
  stripe: Stripe,
  paymentIntentId: string,
): Promise<{ error: PurchaseError; found: boolean; sessionId?: string }> {
  const sessions = await stripe.checkout.sessions.list({ payment_intent: paymentIntentId, limit: 1 })
  const sessionId = sessions.data[0]?.id
  if (!sessionId) return { error: null, found: false }

  const { data: rows, error } = await admin.from('formation_purchases')
    .select('id, refunded_at').eq('stripe_session_id', sessionId)
  if (error) {
    const hint = isRefundColumnMissing(error) ? ' (exécuter sql/purchase-refunds.sql)' : ''
    return { error: { message: error.message + hint, code: error.code }, found: false, sessionId }
  }
  if (!rows?.length) return { error: null, found: false, sessionId }
  if (rows.every(r => r.refunded_at)) return { error: null, found: true, sessionId }

  const { error: updateError } = await admin.from('formation_purchases')
    .update({ refunded_at: new Date().toISOString() })
    .eq('stripe_session_id', sessionId).is('refunded_at', null)
  return { error: toErr(updateError), found: true, sessionId }
}

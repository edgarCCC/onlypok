import Stripe from 'stripe'
import { after } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendAdminAlertEmail, sendCoachNewBookingEmail, sendStudentBookingAcceptedEmail } from '@/lib/email'
import { REQUEST_TTL_HOURS } from '@/lib/requests/expiry'
import { checkPack } from '@/lib/coaching-packs'

/* Jitsi Meet — repli gratuit sans clé API, nom de room non devinable */
export function createMeetingUrl(bookingId: string): string {
  const room = `onlypok-${bookingId.replace(/-/g, '').slice(0, 20)}`
  return `https://meet.jit.si/${room}`
}

/* Room visio pro via Daily.co (onlypok.daily.co/…), avec repli Jitsi si
   l'API échoue. La room expire 2h après l'heure de session (24h si inconnue).
   Room publique : le lien part tel quel dans les emails de rappel, son nom
   (16 caractères tirés de l'id) le rend non devinable. */
const DAILY_TIMEOUT_MS = 8000 // un Daily qui ne répond pas ne doit pas bloquer l'acceptation ni le webhook

export async function createMeetingRoom(bookingId: string, scheduledAt?: string | null): Promise<string> {
  const apiKey = process.env.DAILY_API_KEY
  if (!apiKey) return createMeetingUrl(bookingId)

  const name = `onlypok-${bookingId.replace(/-/g, '').slice(0, 16)}`
  const exp  = scheduledAt
    ? Math.floor(new Date(scheduledAt).getTime() / 1000) + 2 * 3600
    : Math.floor(Date.now() / 1000) + 24 * 3600
  const properties = { exp, enable_chat: true, enable_screenshare: true }
  const post = (path: string, body: object) => fetch(`https://api.daily.co/v1/rooms${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(DAILY_TIMEOUT_MS),
  })

  try {
    let res  = await post('', { name, properties })
    let data = await res.json()
    /* Room déjà créée pour cette séance (annulée puis replanifiée, nouvel essai) :
       on la cale sur le nouveau créneau, sinon elle expire à l'heure de l'ancien. */
    if (!res.ok && typeof data.info === 'string' && data.info.includes('already exists')) {
      res  = await post(`/${name}`, { properties })
      data = await res.json()
    }
    if (res.ok && data.url) return data.url as string
    console.error('[bookings] Daily room creation failed:', JSON.stringify(data).slice(0, 200))
  } catch (err) {
    console.error('[bookings] Daily API error:', (err as Error).message)
  }
  return createMeetingUrl(bookingId)
}

/* Index unique partiel posé par sql/bookings-slot-unique.sql : un seul booking
   'scheduled' / 'pending_coach_approval' par (coach_id, scheduled_at). Le nom
   permet de distinguer ce conflit de créneau d'un doublon de stripe_session_id
   (idempotence), qui renvoie lui aussi 23505. */
export const SLOT_UNIQUE_INDEX = 'bookings_coach_slot_active_uniq'

/* C1 — index unique de l'idempotence (sql/security-hardening-2026-11.sql) :
     CREATE UNIQUE INDEX bookings_stripe_session_uniq ON bookings(stripe_session_id)
       WHERE stripe_session_id IS NOT NULL;
   C'est LA protection contre les séances en double (webhook et verify-session
   simultanés, ou verify-session lancé N fois). Sans lui, seule la relecture
   juste avant chaque insertion limite le risque, sans l'exclure. */
export const STRIPE_SESSION_UNIQUE_INDEX = 'bookings_stripe_session_uniq'

export function isStripeSessionDuplicateError(err: { code?: string; message?: string; details?: string } | null | undefined): boolean {
  if (!err || err.code !== '23505') return false
  return `${err.message ?? ''} ${err.details ?? ''}`.includes(STRIPE_SESSION_UNIQUE_INDEX)
}

export function isSlotConflictError(err: { code?: string; message?: string; details?: string } | null | undefined): boolean {
  if (!err || err.code !== '23505') return false
  return `${err.message ?? ''} ${err.details ?? ''}`.includes(SLOT_UNIQUE_INDEX)
}

export type EnsureBookingsResult = {
  error: { message: string; code?: string } | null
  /* statut donné à la 1re session du pack (utile pour la bannière côté élève) */
  firstStatus?: 'scheduled' | 'pending_coach_approval' | 'paid_pending_schedule'
  alreadyComplete?: boolean
}

/* ─── Création des bookings coaching après paiement Stripe ────────────────────
   Source de vérité UNIQUE, appelée par le webhook ET par verify-session : les
   deux chemins restent synchrones par construction (idempotence incluse).

   Le paiement est capturé dès le checkout (décision X6) : rien n'est encaissé
   ici, un refus du coach rembourse (releaseDeclinedBookingPayment).

   Statut de la 1re session selon le contexte :
   - créneau choisi au checkout + coach en résa instantanée ('auto')
       → 'scheduled' direct : lien visio + notifs
   - créneau choisi + coach sur dossier ('manual')
       → 'pending_coach_approval' : le créneau est déjà proposé, le coach
         accepte ou refuse (remboursement) — l'élève n'a PAS à re-proposer
   - pas de créneau (ou créneau pris entre-temps)
       → 'paid_pending_schedule' : l'élève choisit plus tard
   Les sessions 2..n d'un pack sont toujours 'paid_pending_schedule'. ────────── */
export async function ensureCoachingBookings(
  admin: SupabaseClient,
  session: Stripe.Checkout.Session,
): Promise<EnsureBookingsResult> {
  const meta        = session.metadata ?? {}
  const formationId = meta.formation_id
  const userId      = meta.user_id
  const coachId     = meta.coach_id || null
  const rawPackIndex = meta.pack_index
  const packIndex   = rawPackIndex && rawPackIndex !== '' ? Number(rawPackIndex) : null
  const scheduledAt = meta.scheduled_at || null

  if (!formationId || !userId) return { error: { message: 'Missing metadata (formation_id/user_id)' } }
  if (!coachId) console.error('[bookings] coach_id absent des metadata — booking orphelin', { formationId })

  const paymentIntentId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : (session.payment_intent as { id?: string } | null)?.id ?? null

  /* Formation (packs + titre) et mode de réservation du coach */
  const [{ data: formation }, coachRes] = await Promise.all([
    admin.from('formations').select('title, coaching_packs').eq('id', formationId).single(),
    coachId
      ? admin.from('profiles').select('coaching_mode, username').eq('id', coachId).single()
      : Promise.resolve({ data: null }),
  ])
  const coachProfile = (coachRes as { data: { coaching_mode: string | null; username: string | null } | null }).data

  const rawPack: unknown = packIndex !== null && !isNaN(packIndex) && Array.isArray(formation?.coaching_packs)
    ? (formation!.coaching_packs as unknown[])[packIndex]
    : null
  if (packIndex !== null && !rawPack) console.error('[bookings] pack introuvable', { packIndex, formationId })
  /* M1 : un pack aberrant (heures hors 1..20, prix absurde) ne crée aucune
     séance. L'appelant journalise et alerte ; le webhook répond 200. */
  const checked = rawPack ? checkPack(rawPack) : null
  if (checked && !checked.ok) {
    console.error('[bookings] pack invalide, aucune séance créée', { sessionId: session.id, formationId, packIndex, reason: checked.reason })
    return { error: { message: `Pack invalide : ${checked.reason}`, code: 'invalid_pack' } }
  }
  const pack = checked?.ok ? checked.pack : null
  const sessionsCount = pack?.hours ?? 1

  /* Idempotence : compter les bookings déjà créés pour ce paiement */
  const [anchorRes, suffixRes] = await Promise.all([
    admin.from('bookings').select('id', { count: 'exact', head: true }).eq('stripe_session_id', session.id),
    admin.from('bookings').select('id', { count: 'exact', head: true }).like('stripe_session_id', `${session.id}_%`),
  ])
  if (anchorRes.error) console.error('[bookings] idempotency anchor error:', anchorRes.error.message)
  if (suffixRes.error) console.error('[bookings] idempotency suffix error:', suffixRes.error.message)
  const startIdx = (anchorRes.count ?? 0) + (suffixRes.count ?? 0)

  if (startIdx >= sessionsCount) return { error: null, alreadyComplete: true }

  /* Statut de la première session (uniquement si elle reste à créer) */
  let firstStatus: EnsureBookingsResult['firstStatus'] = 'paid_pending_schedule'
  let firstScheduledAt: string | null = null
  if (startIdx === 0 && scheduledAt && coachId) {
    /* Le créneau est-il encore libre ? (course possible pendant le checkout) */
    const { data: conflicts } = await admin
      .from('bookings')
      .select('id')
      .eq('coach_id', coachId)
      .eq('scheduled_at', scheduledAt)
      .in('status', ['scheduled', 'pending_coach_approval'])
      .limit(1)

    if (!conflicts?.length) {
      firstScheduledAt = scheduledAt
      firstStatus = coachProfile?.coaching_mode === 'auto' ? 'scheduled' : 'pending_coach_approval'
    }
  }

  const pricePaid = session.amount_total != null ? session.amount_total / 100 : null

  /* Dès que la 1re séance est insérée (avant les séances suivantes du pack) :
     lien visio en résa instantanée, puis notifications + emails. Seul l'appel
     qui a inséré la 1re séance passe ici : webhook et verify-session
     simultanés ne notifient pas deux fois, et un échec sur une séance
     suivante ne fait perdre ni la notification ni le meeting_url. */
  const onFirstBookingCreated = async (anchorId: string): Promise<void> => {
    /* Résa instantanée : lien visio, comme le ferait l'acceptation du coach. */
    let finalMeetingUrl: string | null = null
    if (firstStatus === 'scheduled') {
      finalMeetingUrl = await createMeetingRoom(anchorId, firstScheduledAt)
      const { error: urlError } = await admin.from('bookings').update({ meeting_url: finalMeetingUrl }).eq('id', anchorId)
      if (urlError) console.error('[bookings] meeting_url non enregistré', { anchorId, error: urlError.message })
    }

    const { data: student } = await admin.from('profiles').select('username').eq('id', userId).single()
    const studentName  = student?.username ?? 'Un élève'
    const formTitle    = formation?.title ?? 'ton coaching'

    if (coachId) {
      const coachBody =
        firstStatus === 'scheduled'
          ? `${studentName} a réservé "${formTitle}" — créneau confirmé automatiquement, retrouve le lien visio dans ton espace.`
          : firstStatus === 'pending_coach_approval'
            ? `${studentName} a réservé "${formTitle}" et propose un créneau. Accepte ou refuse dans ${REQUEST_TTL_HOURS} h.`
            : `${studentName} a réservé "${formTitle}". Il choisira ses créneaux, tu valideras ensuite chaque demande.`
      await admin.from('notifications').insert({
        user_id: coachId,
        type:    firstStatus === 'scheduled' ? 'booking_accepted' : 'new_request',
        title:   firstStatus === 'scheduled' ? 'Session confirmée' : 'Nouvelle réservation de coaching',
        body:    coachBody,
        data:    { booking_formation_id: formationId, student_id: userId },
      })
      // after : l'envoi ne retarde pas la réponse et survit à l'arrêt de la fonction (Vercel)
      after(() => sendCoachNewBookingEmail({
        coachId,
        studentUsername: studentName,
        formationTitle:  formTitle,
        status:          firstStatus ?? 'paid_pending_schedule',
        scheduledAt:     firstScheduledAt,
        packLabel:       pack?.label ?? null,
        price:           pack?.price ?? null,
      }).catch(err => console.error('[bookings] email coach error:', (err as Error).message)))
    }

    if (firstStatus === 'scheduled') {
      await admin.from('notifications').insert({
        user_id: userId,
        type:    'booking_accepted',
        title:   'Coaching confirmé !',
        body:    `Ta session "${formTitle}" est confirmée. Retrouve le lien de visio dans ton planning.`,
        data:    { booking_id: anchorId, meeting_url: finalMeetingUrl },
      })
      after(() => sendStudentBookingAcceptedEmail({
        studentId:      userId,
        coachUsername:  coachProfile?.username ?? 'Ton coach',
        formationTitle: formTitle,
        bookingId:      anchorId,
        scheduledAt:    firstScheduledAt,
      }).catch(err => console.error('[bookings] email élève error:', (err as Error).message)))
    }
  }

  for (let i = startIdx; i < sessionsCount; i++) {
    const isFirst = i === 0
    const row = {
      formation_id:             formationId,
      student_id:               userId,
      coach_id:                 coachId,
      pack_index:               packIndex,
      status:                   isFirst ? firstStatus : 'paid_pending_schedule',
      scheduled_at:             isFirst ? firstScheduledAt : null,
      stripe_session_id:        i === 0 ? session.id : `${session.id}_${i}`,
      stripe_payment_intent_id: paymentIntentId,
      price_paid:               isFirst ? pricePaid : null,
    }
    /* Relecture juste avant l'insertion (C1) : réduit la fenêtre de course
       tant que l'index bookings_stripe_session_uniq n'existe pas, sans la fermer. */
    const { data: already, error: alreadyError } = await admin
      .from('bookings').select('id').eq('stripe_session_id', row.stripe_session_id).limit(1)
    if (alreadyError) console.error('[bookings] relecture idempotence en échec:', alreadyError.message)
    if (already?.length) continue

    let { data: inserted, error: bookingError } = await admin
      .from('bookings').insert(row).select('id').single()

    /* Créneau pris entre la vérification ci-dessus et l'insertion (course
       entre deux paiements) : l'index unique refuse. Le paiement est acquis,
       on crée quand même la séance mais sans créneau — l'élève en choisira
       un autre. */
    if (bookingError && isFirst && row.scheduled_at && isSlotConflictError(bookingError)) {
      console.error('[bookings] créneau pris pendant le paiement, repli paid_pending_schedule', { sessionId: session.id, scheduledAt: row.scheduled_at })
      firstStatus      = 'paid_pending_schedule'
      firstScheduledAt = null
      const retry = await admin
        .from('bookings')
        .insert({ ...row, status: 'paid_pending_schedule', scheduled_at: null })
        .select('id').single()
      inserted     = retry.data
      bookingError = retry.error
    }

    if (bookingError) {
      /* 23505 hors créneau : séance déjà créée par l'autre chemin (index
         bookings_stripe_session_uniq, ou ancien index unique non nommé). */
      if (bookingError.code === '23505') {
        if (!isStripeSessionDuplicateError(bookingError)) console.warn('[bookings] 23505 hors index attendu, traité comme doublon', { sessionId: session.id, message: bookingError.message })
        continue
      }
      return { error: { message: bookingError.message, code: bookingError.code }, firstStatus }
    }
    if (isFirst && inserted?.id) await onFirstBookingCreated(inserted.id)
  }

  return { error: null, firstStatus }
}

export type DeclinePaymentResult =
  /* already : la séance était déjà remboursée avant cet appel */
  | { ok: true; mode: 'none' | 'refunded'; refundedCents?: number; already?: boolean }
  | { ok: false; error: string }

const isActiveRefund = (r: Stripe.Refund): boolean => r.status !== 'failed' && r.status !== 'canceled'

/* Refus du coach, demande restée sans réponse (lib/requests/expiry.ts) ou séance confirmée
   annulée par le coach (lib/requests/cancel.ts) : même remboursement. */
export type ReleaseReason = 'declined_by_coach' | 'expired' | 'cancelled_by_coach'
const RELEASE_KEY_PREFIX: Record<ReleaseReason, string> = { declined_by_coach: 'decline', expired: 'expire', cancelled_by_coach: 'cancel' }
const RELEASE_REASONS = new Set<string>(Object.keys(RELEASE_KEY_PREFIX))

/* ─── Remboursement quand le coach refuse une session ────────────────────────
   Sert aussi à l'expiration d'une demande (reason 'expired', clé expire-<id>).
   Le paiement est capturé à l'achat (décision X6) ; toutes les sessions d'un
   pack partagent UN SEUL PaymentIntent. On rembourse la part de CETTE session
   (montant / nb de sessions du pack : tout pour une séance seule), bornée au
   restant remboursable ; la dernière séance refusée d'un pack récupère le
   reliquat (arrondis). Jamais de capture ni d'annulation de PaymentIntent.
   Double protection contre un double remboursement : refund déjà présent pour
   ce booking (metadata), puis clé d'idempotence Stripe = booking. */
export async function releaseDeclinedBookingPayment(
  admin: SupabaseClient,
  stripe: Stripe,
  booking: { id: string; stripe_payment_intent_id: string | null },
  reason: ReleaseReason = 'declined_by_coach',
): Promise<DeclinePaymentResult> {
  const piId = booking.stripe_payment_intent_id
  if (!piId) return { ok: true, mode: 'none' }

  let pi: Stripe.PaymentIntent
  let refunds: Stripe.Refund[]
  try {
    const [piRes, refundsRes] = await Promise.all([
      stripe.paymentIntents.retrieve(piId, { expand: ['latest_charge'] }),
      stripe.refunds.list({ payment_intent: piId, limit: 100 }),
    ])
    pi = piRes
    refunds = refundsRes.data.filter(isActiveRefund)
  } catch (err) {
    return { ok: false, error: `Lecture Stripe impossible : ${(err as Error).message}` }
  }

  // Jamais encaissé : rien à rendre. Sinon, un nouvel essai échouerait à chaque passage.
  if (pi.status === 'canceled') return { ok: true, mode: 'none' }
  if (pi.status !== 'succeeded') {
    const error = `Paiement dans un état inattendu (${pi.status})`
    console.error('[bookings] remboursement impossible', { booking_id: booking.id, payment_intent: piId, status: pi.status, reason })
    await sendAdminAlertEmail({ subject: 'Remboursement de séance bloqué', details: { booking_id: booking.id, payment_intent: piId, statut: pi.status, motif: reason } })
    return { ok: false, error }
  }
  if (refunds.some(r => r.metadata?.booking_id === booking.id)) {
    return { ok: true, mode: 'refunded', refundedCents: 0, already: true }
  }

  const { count, error: countError } = await admin
    .from('bookings')
    .select('id', { count: 'exact', head: true })
    .eq('stripe_payment_intent_id', piId)
  if (countError) return { ok: false, error: `Comptage des séances impossible : ${countError.message}` }
  const sessionsCount = Math.max(count ?? 1, 1)

  const declinedBefore = refunds.filter(r => RELEASE_REASONS.has(r.metadata?.reason ?? '')).length
  const charge      = pi.latest_charge as Stripe.Charge | null
  const refundable  = pi.amount_received - (charge?.amount_refunded ?? 0)
  const amount      = declinedBefore >= sessionsCount - 1
    ? refundable
    : Math.min(Math.floor(pi.amount_received / sessionsCount), refundable)
  if (amount <= 0) return { ok: true, mode: 'refunded', refundedCents: 0 }

  let refund: Stripe.Refund
  try {
    refund = await stripe.refunds.create(
      { payment_intent: piId, amount, metadata: { booking_id: booking.id, reason } },
      { idempotencyKey: `${RELEASE_KEY_PREFIX[reason]}-${booking.id}` },
    )
  } catch (err) {
    return { ok: false, error: `Remboursement Stripe échoué : ${(err as Error).message}` }
  }
  if (!isActiveRefund(refund)) {
    console.error('[bookings] remboursement refusé par Stripe', { booking_id: booking.id, refund_id: refund.id, status: refund.status })
    return { ok: false, error: `Remboursement ${refund.status} (${refund.id})` }
  }
  return { ok: true, mode: 'refunded', refundedCents: amount }
}

/* Une séance donnée a-t-elle déjà été remboursée (refus coach) ? Garde avant
   de confirmer une séance. */
export async function isBookingRefunded(stripe: Stripe, piId: string, bookingId: string): Promise<boolean> {
  const refunds = await stripe.refunds.list({ payment_intent: piId, limit: 100 })
  return refunds.data.some(r => r.metadata?.booking_id === bookingId && isActiveRefund(r))
}

/* Séances remboursées hors refus du coach (tableau de bord Stripe, webhook
   charge.refunded). Statut 'refunded' : hors de l'index unique des créneaux
   (sql/bookings-slot-unique.sql ne couvre que scheduled/pending_coach_approval),
   le créneau redevient libre. Idempotent : une séance déjà refusée, expirée ou
   remboursée (ou annulée par le coach, donc déjà remboursée) n'est pas touchée. */
export async function markBookingsRefunded(
  admin: SupabaseClient,
  bookingIds: readonly string[],
): Promise<{ error: { message: string; code?: string } | null; updated: string[] }> {
  if (!bookingIds.length) return { error: null, updated: [] }
  const { data, error } = await admin.from('bookings')
    .update({ status: 'refunded' })
    .in('id', [...bookingIds])
    .not('status', 'in', '(declined_by_coach,expired,refunded,cancelled_by_coach)')
    .select('id')
  if (error) return { error: { message: error.message, code: error.code }, updated: [] }
  return { error: null, updated: (data ?? []).map(r => r.id as string) }
}

/* Demandes de coaching sans réponse : lesquelles expirer maintenant (décision X6). Sans réseau : testable seul.
   Horodatage : requested_at (sql/booking-request-expiry.sql), pas created_at. created_at date l'ACHAT : une
   séance 2..n d'un pack, ou une séance sans créneau au checkout, passe en attente bien plus tard via
   confirm-slot ; created_at la ferait expirer (et rembourser) dès sa demande. */

export interface ExpiringBooking { id: string; status: string; requested_at: string | null; scheduled_at: string | null }

/** Délai laissé au coach pour accepter ou refuser ; passé ce délai, la séance est remboursée. Source unique. */
export const REQUEST_TTL_HOURS = 48
export const MAX_EXPIRIES_PER_RUN = 50
/** Rattrapage des séances 'expired' dont le remboursement a pu être perdu (coupure entre réservation et Stripe). */
export const RECONCILE_LOOKBACK_DAYS = 9

const HOUR = 60 * 60 * 1000

export function expiryCutoff(now: Date): string {
  return new Date(now.getTime() - REQUEST_TTL_HOURS * HOUR).toISOString()
}

export function reconcileSince(now: Date): string {
  return new Date(now.getTime() - RECONCILE_LOOKBACK_DAYS * 24 * HOUR).toISOString()
}

/** Échéance : 48 h après la demande, ou l'heure du créneau si elle arrive avant. NaN sans date de demande. */
export function requestDeadline(b: ExpiringBooking): number {
  const requested = b.requested_at ? new Date(b.requested_at).getTime() + REQUEST_TTL_HOURS * HOUR : NaN
  const slot = b.scheduled_at ? new Date(b.scheduled_at).getTime() : NaN
  return Number.isNaN(slot) ? requested : Math.min(requested, slot)
}

export function expiredRequests<T extends ExpiringBooking>(bookings: readonly T[], now: Date): T[] {
  return bookings
    .filter((b) => b.status === 'pending_coach_approval' && requestDeadline(b) < now.getTime())
    .sort((a, b) => requestDeadline(a) - requestDeadline(b))
    .slice(0, MAX_EXPIRIES_PER_RUN)
}

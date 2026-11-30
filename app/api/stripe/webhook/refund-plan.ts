/* Plan de remboursement des séances de coaching, sans réseau ni base : testable
   seul (tests/e2e/refund-plan.spec.ts). Le webhook l'applique. */

export type RefundLite = { id: string; status: string | null; metadata?: Record<string, string> | null }
export type BookingLite = { id: string; status: string | null }

/* Séances dont l'argent est déjà rendu : on n'y touche plus. */
const MONEY_RETURNED = new Set(['declined_by_coach', 'expired', 'refunded', 'cancelled_by_coach'])
/* Posé sur un refund déjà signalé à l'admin : rejouer l'événement ne renvoie pas l'alerte. */
export const ALERTED_KEY = 'onlypok_alerted'

export function planBookingRefunds(
  bookings: readonly BookingLite[],
  refunds: readonly RefundLite[],
  fullyRefunded: boolean,
): { toRefund: string[]; unattributed: RefundLite[] } {
  const open = bookings.filter(b => !MONEY_RETURNED.has(b.status ?? ''))
  /* Remboursement total : toutes les séances encore ouvertes sont remboursées. */
  if (fullyRefunded) return { toRefund: open.map(b => b.id), unattributed: [] }

  const active = refunds.filter(r => r.status !== 'failed' && r.status !== 'canceled')
  const known = new Set(bookings.map(b => b.id))
  const targeted = new Set(active.map(r => r.metadata?.booking_id).filter((id): id is string => !!id && known.has(id)))
  return {
    toRefund: open.filter(b => targeted.has(b.id)).map(b => b.id),
    /* Partiel sans séance identifiable : on ne devine rien, l'admin tranche. */
    unattributed: active.filter(r => {
      const id = r.metadata?.booking_id
      return !(id && known.has(id)) && r.metadata?.[ALERTED_KEY] !== '1'
    }),
  }
}

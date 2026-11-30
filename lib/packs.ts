/* Validité d'un pack de coaching (décision X6) : 6 mois à partir de l'achat, comptés en jours
   calendaires à Paris. Acheté le 31 août → valable jusqu'au 28 (ou 29) février inclus.
   Sans réseau : testable seul (tests/e2e/pack-expiry.spec.ts). Les séances non planifiées à
   l'échéance ne sont pas remboursées : elles restent 'paid_pending_schedule', affichées « Expirée ». */
import { DEFAULT_COACH_TIMEZONE, getZonedParts, zonedTimeToUtc } from './timezone'

export const PACK_VALIDITY_MONTHS = 6

function parse(paidAt: string | Date | null | undefined): Date | null {
  if (!paidAt) return null
  const d = new Date(paidAt)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Premier instant où le pack n'est plus valable : minuit (Paris) après le dernier jour. */
export function packExpiresAt(paidAt: string | Date): Date {
  const paid = parse(paidAt)
  if (!paid) return new Date(NaN)
  const { year, month, day } = getZonedParts(paid, DEFAULT_COACH_TIMEZONE)
  const monthIndex = month - 1 + PACK_VALIDITY_MONTHS
  const y = year + Math.floor(monthIndex / 12)
  const m = (monthIndex % 12) + 1
  const lastDay = Math.min(day, new Date(Date.UTC(y, m, 0)).getUTCDate()) // 31 août → 28/29 février
  const next = new Date(Date.UTC(y, m - 1, lastDay + 1))
  return zonedTimeToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, DEFAULT_COACH_TIMEZONE)
}

/** Faux si la date d'achat est absente ou illisible : on ne bloque pas une séance payée à l'aveugle. */
export function isPackExpired(paidAt: string | Date | null | undefined, at: Date = new Date()): boolean {
  const paid = parse(paidAt)
  return !!paid && at.getTime() >= packExpiresAt(paid).getTime()
}

/** Dernier jour de validité, « 28 février 2027 » et « 28/02/2027 ». */
export function packValidUntil(paidAt: string | Date | null | undefined): { long: string; short: string } | null {
  const paid = parse(paidAt)
  if (!paid) return null
  const lastMoment = new Date(packExpiresAt(paid).getTime() - 1)
  const fmt = (o: Intl.DateTimeFormatOptions) => lastMoment.toLocaleDateString('fr-FR', { timeZone: DEFAULT_COACH_TIMEZONE, ...o })
  return { long: fmt({ day: 'numeric', month: 'long', year: 'numeric' }), short: fmt({ day: '2-digit', month: '2-digit', year: 'numeric' }) }
}

/** Date d'achat d'une séance : celle de la 1re séance du pack (stripe_session_id sans suffixe _i). */
export function packAnchorSessionId(stripeSessionId: string | null | undefined): string | null {
  return stripeSessionId ? stripeSessionId.replace(/_\d+$/, '') : null
}

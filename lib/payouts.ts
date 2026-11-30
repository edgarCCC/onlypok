import { PAYOUT_COACHING_HOLD_HOURS, PAYOUT_CONTENT_HOLD_DAYS } from '@/lib/constants'
import type { FeeKind } from '@/lib/fees'

/* Reversements aux coachs (F3) : virements manuels, ce module dit ce qui est dû.
   Fonction pure, en centimes entiers (jamais de somme de flottants). Testé sans serveur
   dans tests/e2e/payouts.spec.ts.
   - Contenu (ou coaching sans séance liée) : dû `contentHoldDays` jours après l'achat.
   - Coaching : calcul séance par séance (un refus dans un pack ne rembourse qu'une part).
     Séance jouée (completed, ou scheduled et passée) : due `coachingHoldHours` h après son heure.
     Refusée ou remboursée : part remboursée. Sinon : à venir.
   - Coaching sans séance rattachée : à venir (jamais dû tant qu'aucune séance n'est jouée).
   - Achat remboursé en entier (refundedAt) : tout en remboursé.
   - Virements signés : un montant positif est un virement au coach, un montant NÉGATIF est
     un « virement négatif » (argent rendu par le coach, ou correction d'un trop-saisi) : il
     réduit paidCents, donc AUGMENTE le reste. Un remboursement partiel non rattachable à une
     séance, qui réduit ce qu'on doit au coach, se saisit donc en montant POSITIF.
   - remainingCents = dû − versé, négatif si un remboursement suit un virement (trop-versé). */

export interface LedgerSession { status: string | null; scheduledAt: string | null }
export interface LedgerSale { id: string; kind: FeeKind; netCents: number; paidAt: string; refundedAt: string | null; sessions: LedgerSession[] }
export interface PayoutRow { amountCents: number; paidOn: string; voidedAt: string | null }
export interface Balance { dueCents: number; pendingCents: number; paidCents: number; remainingCents: number; refundedCents: number }
export interface PayoutRules { coachingHoldHours: number; contentHoldDays: number }

const HOUR_MS = 3_600_000
const REFUNDED_STATUSES = new Set(['declined_by_coach', 'refunded', 'expired', 'cancelled_by_coach'])
/* Séances qui comptent comme jouées une fois leur heure passée ; 'cancelled_late' = annulée par l'élève à moins de 24 h, due au coach. */
const PLAYED_IF_PAST = new Set(['scheduled', 'cancelled_late'])

/** Euros (numeric Postgres) → centimes entiers. */
export const toCents = (euros: number): number => Math.round(euros * 100)

/** Découpe un net en `count` parts entières ; la dernière prend le reste. */
export function sessionShares(netCents: number, count: number): number[] {
  if (count <= 0) return []
  const share = Math.floor(netCents / count)
  return Array.from({ length: count }, (_, i) => (i === count - 1 ? netCents - share * (count - 1) : share))
}

type Bucket = 'due' | 'pending' | 'refunded'

function sessionBucket(session: LedgerSession, now: Date, holdHours: number): Bucket {
  if (session.status && REFUNDED_STATUSES.has(session.status)) return 'refunded'
  const at = session.scheduledAt ? new Date(session.scheduledAt).getTime() : NaN
  const played = session.status === 'completed' || (PLAYED_IF_PAST.has(session.status ?? '') && at < now.getTime())
  if (!played) return 'pending'
  // Séance marquée jouée sans heure connue : le délai ne peut pas courir, elle reste à venir.
  if (Number.isNaN(at)) return 'pending'
  return at + holdHours * HOUR_MS <= now.getTime() ? 'due' : 'pending'
}

function saleParts(sale: LedgerSale, now: Date, rules: PayoutRules): [Bucket, number][] {
  if (sale.refundedAt) return [['refunded', sale.netCents]]
  if (sale.kind === 'coaching') {
    if (sale.sessions.length === 0) return [['pending', sale.netCents]]
    const shares = sessionShares(sale.netCents, sale.sessions.length)
    return sale.sessions.map((s, i) => [sessionBucket(s, now, rules.coachingHoldHours), shares[i]])
  }
  const dueAt = new Date(sale.paidAt).getTime() + rules.contentHoldDays * 24 * HOUR_MS
  return [[dueAt <= now.getTime() ? 'due' : 'pending', sale.netCents]]
}

export function coachBalance(
  sales: readonly LedgerSale[],
  payouts: readonly PayoutRow[],
  now: Date,
  rules: PayoutRules = { coachingHoldHours: PAYOUT_COACHING_HOLD_HOURS, contentHoldDays: PAYOUT_CONTENT_HOLD_DAYS },
): Balance {
  const sums: Record<Bucket, number> = { due: 0, pending: 0, refunded: 0 }
  for (const sale of sales) for (const [bucket, amount] of saleParts(sale, now, rules)) sums[bucket] += amount
  const paidCents = payouts.reduce((total, p) => (p.voidedAt ? total : total + p.amountCents), 0)
  return {
    dueCents: sums.due, pendingCents: sums.pending, refundedCents: sums.refunded,
    paidCents, remainingCents: sums.due - paidCents,
  }
}

/* ── Saisie d'un virement (route admin) ──────────────────────────────────── */

export const PAYOUT_MAX_ABS_CENTS = 10_000_000

export interface PayoutTarget { exists: boolean; role: string | null; formationsCount: number; payoutsCount: number }
/** Un coach rétrogradé peut encore recevoir un virement s'il a des ventes ou des virements. */
export function payoutTargetCheck(t: PayoutTarget): 'ok' | 'not_found' | 'no_activity' {
  if (!t.exists) return 'not_found'
  return t.role === 'coach' || t.formationsCount > 0 || t.payoutsCount > 0 ? 'ok' : 'no_activity'
}

/** 23505 sur coach_payouts_ref_uniq : même référence déjà active pour ce coach (double saisie). */
export const isDuplicatePayout = (err: { code?: string } | null): boolean => err?.code === '23505'

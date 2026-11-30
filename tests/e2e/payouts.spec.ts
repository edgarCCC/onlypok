import { test, expect } from '@playwright/test'
import type { SupabaseClient } from '@supabase/supabase-js'
import { coachBalance, isDuplicatePayout, payoutTargetCheck, sessionShares, toCents, type LedgerSale, type PayoutRow } from '../../lib/payouts'
import { loadLedgers, PayoutsLoadError } from '../../lib/payouts-load'
import { contentNet } from '../../lib/fees'

/* Reversements aux coachs (F3) : ce qui est dû, à venir, versé, remboursé. Sans serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test payouts --workers=1 --reporter=list */

const NOW = new Date('2026-11-30T12:00:00Z')
const DAY = 86_400_000
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const hoursAgo = (h: number) => ago(h * 3_600_000)

const content = (over: Partial<LedgerSale> = {}): LedgerSale => ({
  id: 'c1', kind: 'content', netCents: toCents(contentNet(49.99)), paidAt: ago(DAY), refundedAt: null, sessions: [], ...over,
})
const payout = (amountCents: number, voidedAt: string | null = null): PayoutRow => ({ amountCents, paidOn: '2026-11-29', voidedAt })

test.describe('Solde des reversements', () => {
  test('contenu à 49,99 € : net 42,49, à venir à J+13, dû à J+14', () => {
    expect(content().netCents).toBe(4249)
    expect(coachBalance([content({ paidAt: ago(13 * DAY) })], [], NOW)).toMatchObject({ dueCents: 0, pendingCents: 4249 })
    expect(coachBalance([content({ paidAt: ago(14 * DAY) })], [], NOW)).toMatchObject({ dueCents: 4249, pendingCents: 0 })
  })

  test('parts de séances : la dernière prend le reste', () => {
    expect(sessionShares(10000, 3)).toEqual([3333, 3333, 3334])
  })

  test('pack de 3 : une jouée (due), une refusée (remboursée), une non réservée (à venir)', () => {
    const pack: LedgerSale = {
      id: 'p1', kind: 'coaching', netCents: 10000, paidAt: ago(10 * DAY), refundedAt: null,
      sessions: [
        { status: 'completed', scheduledAt: hoursAgo(72) },
        { status: 'declined_by_coach', scheduledAt: null },
        { status: 'paid_pending_schedule', scheduledAt: null },
      ],
    }
    expect(coachBalance([pack], [], NOW)).toEqual({
      dueCents: 3333, pendingCents: 3334, refundedCents: 3333, paidCents: 0, remainingCents: 3333,
    })
  })

  test('séance passée depuis 47 h : à venir ; depuis 49 h : due', () => {
    const one = (h: number): LedgerSale => ({
      id: 's', kind: 'coaching', netCents: 6000, paidAt: ago(5 * DAY), refundedAt: null,
      sessions: [{ status: 'scheduled', scheduledAt: hoursAgo(h) }],
    })
    expect(coachBalance([one(47)], [], NOW)).toMatchObject({ dueCents: 0, pendingCents: 6000 })
    expect(coachBalance([one(49)], [], NOW)).toMatchObject({ dueCents: 6000, pendingCents: 0 })
  })

  test('achat remboursé : rien de dû, tout en remboursé', () => {
    const b = coachBalance([content({ paidAt: ago(30 * DAY), refundedAt: ago(DAY) })], [], NOW)
    expect(b).toEqual({ dueCents: 0, pendingCents: 0, refundedCents: 4249, paidCents: 0, remainingCents: 0 })
  })

  test('virement puis remboursement : reste négatif', () => {
    const b = coachBalance([content({ paidAt: ago(30 * DAY), refundedAt: ago(DAY) })], [payout(4249)], NOW)
    expect(b.remainingCents).toBe(-4249)
  })

  test('un virement annulé ne compte pas', () => {
    const b = coachBalance([content({ paidAt: ago(30 * DAY) })], [payout(4249, ago(DAY)), payout(1000)], NOW)
    expect(b).toMatchObject({ paidCents: 1000, remainingCents: 3249 })
  })

  test('aucune vente : tout à zéro ; virements sans vente : reste négatif', () => {
    expect(coachBalance([], [], NOW)).toEqual({ dueCents: 0, pendingCents: 0, refundedCents: 0, paidCents: 0, remainingCents: 0 })
    expect(coachBalance([], [payout(500)], NOW).remainingCents).toBe(-500)
  })

  test('0,10 € + 0,20 € = 30 centimes exactement', () => {
    const sales = [0.1, 0.2].map((net, i) => content({ id: `m${i}`, netCents: toCents(net), paidAt: ago(30 * DAY) }))
    expect(coachBalance(sales, [], NOW).dueCents).toBe(30)
  })

  /* ── Correctifs revue appsec ── */

  const coaching = (sessions: LedgerSale['sessions']): LedgerSale => ({
    id: 'k', kind: 'coaching', netCents: 6000, paidAt: ago(60 * DAY), refundedAt: null, sessions,
  })

  test('coaching sans séance rattachée : à venir, jamais dû, même longtemps après', () => {
    expect(coachBalance([coaching([])], [], NOW)).toMatchObject({ dueCents: 0, pendingCents: 6000 })
  })

  test('virement négatif : réduit le versé, donc augmente le reste', () => {
    const b = coachBalance([content({ paidAt: ago(30 * DAY) })], [payout(4249), payout(-500)], NOW)
    expect(b).toMatchObject({ paidCents: 3749, remainingCents: 500 })
  })

  test('séance expirée : part remboursée', () => {
    expect(coachBalance([coaching([{ status: 'expired', scheduledAt: null }])], [], NOW)).toMatchObject({ refundedCents: 6000, dueCents: 0 })
  })

  test('séance completed sans heure : à venir', () => {
    expect(coachBalance([coaching([{ status: 'completed', scheduledAt: null }])], [], NOW)).toMatchObject({ dueCents: 0, pendingCents: 6000 })
  })

  test('coach rétrogradé : accepté s’il a des ventes ou des virements, 404 / 422 sinon', () => {
    const base = { exists: true, role: 'student', formationsCount: 0, payoutsCount: 0 }
    expect(payoutTargetCheck({ ...base, exists: false })).toBe('not_found')
    expect(payoutTargetCheck(base)).toBe('no_activity')
    expect(payoutTargetCheck({ ...base, role: 'coach' })).toBe('ok')
    expect(payoutTargetCheck({ ...base, formationsCount: 2 })).toBe('ok')
    expect(payoutTargetCheck({ ...base, payoutsCount: 1 })).toBe('ok')
  })

  test('double saisie : 23505 reconnu, autres erreurs non', () => {
    expect(isDuplicatePayout({ code: '23505' })).toBe(true)
    expect(isDuplicatePayout({ code: '23514' })).toBe(false)
    expect(isDuplicatePayout(null)).toBe(false)
  })

  test('refunded_at absente : erreur refunds_migration_missing, pas de repli silencieux', async () => {
    const missing = { data: null, error: { code: '42703', message: 'column formation_purchases.refunded_at does not exist' } }
    const empty = { data: [], error: null }
    const fake = {
      from: (table: string) => {
        const result = table === 'formation_purchases' ? missing : empty
        const chain: Record<string, unknown> = {}
        for (const m of ['select', 'order', 'range', 'in', 'not', 'returns']) chain[m] = () => chain
        chain.then = (resolve: (v: unknown) => unknown) => resolve(result)
        return chain
      },
    } as unknown as SupabaseClient
    const err = await loadLedgers(fake).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(PayoutsLoadError)
    expect((err as PayoutsLoadError).code).toBe('refunds_migration_missing')
  })
})

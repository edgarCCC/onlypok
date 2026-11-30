import { test, expect } from '@playwright/test'
import { REQUEST_TTL_HOURS, MAX_EXPIRIES_PER_RUN, expiredRequests, expiryCutoff, reconcileSince, type ExpiringBooking } from '../../lib/requests/expiry'

/* Expiration des demandes de coaching sans réponse. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test request-expiry --workers=1 */

const NOW = new Date('2026-11-30T12:00:00Z')
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString()
const booking = (over: Partial<ExpiringBooking>): ExpiringBooking => ({ id: 'b1', status: 'pending_coach_approval', requested_at: hoursAgo(72), scheduled_at: hoursAgo(-120), ...over })
const inHours = (hours: number) => hoursAgo(-hours)
const ids = (list: ExpiringBooking[]) => list.map((b) => b.id)

test.describe('Expiration des demandes', () => {
  test('le délai est de 48 heures', () => {
    expect(REQUEST_TTL_HOURS).toBe(48)
    expect(expiryCutoff(NOW)).toBe('2026-11-28T12:00:00.000Z')
  })

  test('à 47 h 59 la demande attend encore, à 48 h 01 elle expire', () => {
    const fresh = booking({ id: 'fresh', requested_at: hoursAgo(47 + 59 / 60) })
    const stale = booking({ id: 'stale', requested_at: hoursAgo(48 + 1 / 60) })
    expect(ids(expiredRequests([fresh, stale], NOW))).toEqual(['stale'])
  })

  test('les autres statuts sont ignorés', () => {
    const others = ['scheduled', 'paid_pending_schedule', 'completed', 'declined_by_coach', 'refunded', 'expired']
      .map((status) => booking({ id: status, status }))
    expect(expiredRequests(others, NOW)).toEqual([])
  })

  test('sans date de demande, rien n’expire (pas de remboursement à l’aveugle)', () => {
    expect(expiredRequests([booking({ requested_at: null })], NOW)).toEqual([])
    expect(expiredRequests([booking({ requested_at: 'pas une date' })], NOW)).toEqual([])
  })

  test('créneau passé avant les 48 h : la demande expire à l’heure du créneau', () => {
    const slotPassed = booking({ id: 'passed', requested_at: hoursAgo(5), scheduled_at: inHours(-1 / 60) })
    const slotSoon = booking({ id: 'soon', requested_at: hoursAgo(5), scheduled_at: inHours(1 / 60) })
    expect(ids(expiredRequests([slotPassed, slotSoon], NOW))).toEqual(['passed'])
  })

  test('créneau lointain ou absent : seules les 48 h comptent', () => {
    const noSlot = booking({ id: 'noslot', requested_at: hoursAgo(48 + 1 / 60), scheduled_at: null })
    const farSlot = booking({ id: 'far', requested_at: hoursAgo(47 + 59 / 60), scheduled_at: inHours(200) })
    expect(ids(expiredRequests([noSlot, farSlot], NOW))).toEqual(['noslot'])
  })

  test('créneau passé mais sans date de demande : rien n’expire', () => {
    expect(expiredRequests([booking({ requested_at: null, scheduled_at: hoursAgo(3) })], NOW)).toEqual([])
  })

  test('le rattrapage relit les expirations des 9 derniers jours', () => {
    expect(reconcileSince(NOW)).toBe('2026-11-21T12:00:00.000Z')
  })

  test('au plus 50 par passage, les plus anciennes d’abord', () => {
    const many = Array.from({ length: 60 }, (_, i) => booking({ id: `b${i}`, requested_at: hoursAgo(49 + i) }))
    const due = expiredRequests(many, NOW)
    expect(MAX_EXPIRIES_PER_RUN).toBe(50)
    expect(due).toHaveLength(50)
    expect(due[0].id).toBe('b59')
  })
})

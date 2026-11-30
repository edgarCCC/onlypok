import { test, expect } from '@playwright/test'
import { PACK_VALIDITY_MONTHS, packExpiresAt, isPackExpired, packValidUntil } from '../../lib/packs'

/* Validité d'un pack de coaching (décision X6). Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test pack-expiry --workers=1 */

test.describe('Validité d’un pack', () => {
  test('un pack est valable 6 mois', () => {
    expect(PACK_VALIDITY_MONTHS).toBe(6)
  })

  test('acheté le 15 mars : valable jusqu’au 15 septembre inclus (heure de Paris)', () => {
    // Fin du 15/09 à Paris (UTC+2 l’été) = 16/09 00:00 Paris = 15/09 22:00 UTC
    expect(packExpiresAt('2026-03-15T10:00:00Z').toISOString()).toBe('2026-09-15T22:00:00.000Z')
    expect(packValidUntil('2026-03-15T10:00:00Z')).toEqual({ long: '15 septembre 2026', short: '15/09/2026' })
  })

  test('31 août + 6 mois : dernier jour de février (28 en année normale)', () => {
    expect(packValidUntil('2026-08-31T12:00:00Z')?.short).toBe('28/02/2027')
    // Fin du 28/02 à Paris (UTC+1 l’hiver) = 28/02 23:00 UTC
    expect(packExpiresAt('2026-08-31T12:00:00Z').toISOString()).toBe('2027-02-28T23:00:00.000Z')
  })

  test('année bissextile : 31 août 2027 + 6 mois = 29 février 2028', () => {
    expect(packValidUntil('2027-08-31T12:00:00Z')).toEqual({ long: '29 février 2028', short: '29/02/2028' })
    expect(packExpiresAt('2027-08-31T12:00:00Z').toISOString()).toBe('2028-02-29T23:00:00.000Z')
  })

  test('29 février 2028 + 6 mois = 29 août 2028', () => {
    expect(packValidUntil('2028-02-29T12:00:00Z')?.short).toBe('29/08/2028')
  })

  test('fuseau Paris : un achat à 00 h 30 le 1er septembre (heure de Paris) part du 1er septembre', () => {
    // 2026-08-31T22:30Z = 1er septembre 00:30 à Paris
    expect(packValidUntil('2026-08-31T22:30:00Z')?.short).toBe('01/03/2027')
    // 2026-08-31T21:30Z = 31 août 23:30 à Paris
    expect(packValidUntil('2026-08-31T21:30:00Z')?.short).toBe('28/02/2027')
  })

  test('isPackExpired : valable tout le dernier jour, expiré à minuit (Paris)', () => {
    const paid = '2026-08-31T12:00:00Z'
    expect(isPackExpired(paid, new Date('2027-02-28T22:59:59.999Z'))).toBe(false)
    expect(isPackExpired(paid, new Date('2027-02-28T23:00:00.000Z'))).toBe(true)
    expect(isPackExpired(paid, new Date('2026-09-01T00:00:00Z'))).toBe(false)
  })

  test('date d’achat illisible : rien n’est considéré expiré (pas de blocage à l’aveugle)', () => {
    expect(isPackExpired(null, new Date('2030-01-01T00:00:00Z'))).toBe(false)
    expect(isPackExpired('pas une date', new Date('2030-01-01T00:00:00Z'))).toBe(false)
    expect(packValidUntil(null)).toBeNull()
  })
})

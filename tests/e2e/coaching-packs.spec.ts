import { test, expect } from '@playwright/test'
import { checkPack, PACK_MAX_HOURS, PACK_MAX_PRICE } from '../../lib/coaching-packs'

/* M1 — validation des packs de coaching. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test coaching-packs --reporter=list */

test.describe('Packs de coaching (M1)', () => {
  test('un pack normal passe, heures absentes = 1 séance', () => {
    expect(checkPack({ label: 'Elite', hours: 10, price: 600 })).toEqual({ ok: true, pack: { hours: 10, price: 600, label: 'Elite' } })
    expect(checkPack({ price: 80 })).toEqual({ ok: true, pack: { hours: 1, price: 80, label: null } })
    expect(checkPack({ hours: PACK_MAX_HOURS, price: PACK_MAX_PRICE }).ok).toBe(true)
  })

  test('heures hors 1..20, fractionnaires ou en texte : refusé', () => {
    for (const hours of [0, -1, 21, 100000, 2.5, '5', '100000', NaN, Infinity, null]) {
      expect(checkPack({ hours, price: 100 }).ok, String(hours)).toBe(false)
    }
  })

  test('prix nul, négatif, non numérique ou démesuré : refusé', () => {
    for (const price of [0, -10, '80', NaN, Infinity, PACK_MAX_PRICE + 1, undefined, null]) {
      expect(checkPack({ hours: 1, price }).ok, String(price)).toBe(false)
    }
  })

  test('pack absent ou mal formé : refusé', () => {
    for (const raw of [null, undefined, 3, 'pack', [], [{ hours: 1, price: 1 }]]) expect(checkPack(raw).ok).toBe(false)
  })
})

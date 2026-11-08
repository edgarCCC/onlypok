import { test, expect } from '@playwright/test'
import { cardsFor, drawScenario, scenarioOfDay, seeded } from '../../components/trainer/scenario'

/* Tirage d'un spot du drill (trainer et hero de la landing).
   Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test scenario --reporter=list */

test.describe('Tirage du drill', () => {
  test('la main du jour est la même toute la journée, au bouton à 100 bb', () => {
    const matin = scenarioOfDay(new Date('2026-11-08T00:01:00Z'))
    const soir = scenarioOfDay(new Date('2026-11-08T23:59:00Z'))
    expect(soir).toEqual(matin)
    expect(matin.position).toBe('BTN')
    expect(matin.stack).toBe(100)
  })

  test('elle change d’un jour à l’autre', () => {
    const mains = new Set(Array.from({ length: 7 }, (_, jour) => scenarioOfDay(new Date(Date.UTC(2026, 10, 1 + jour))).hand))
    expect(mains.size).toBeGreaterThan(1)
  })

  test('les deux cartes suivent la main : même couleur si assortie, deux couleurs sinon', () => {
    const hasard = seeded(42)
    for (const main of ['AKs', 'AKo', 'QQ', '72o', 'T9s']) {
      for (let essai = 0; essai < 25; essai++) {
        const [a, b] = cardsFor(main, hasard)
        expect(a[0]).toBe(main[0])
        expect(b[0]).toBe(main[1])
        const [, couleurA] = a.split(' ')
        const [, couleurB] = b.split(' ')
        if (main[2] === 's') expect(couleurB).toBe(couleurA)
        else expect(couleurB).not.toBe(couleurA)
      }
    }
  })

  test('une même graine donne le même spot', () => {
    expect(drawScenario(['CO', 'BTN'], [20, 100], seeded(7))).toEqual(drawScenario(['CO', 'BTN'], [20, 100], seeded(7)))
  })

  test('rien à tirer sans position', () => {
    expect(drawScenario([], [100])).toBeNull()
  })
})

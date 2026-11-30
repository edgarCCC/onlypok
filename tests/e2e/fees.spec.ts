import { test, expect } from '@playwright/test'
import { chargeCents, coachingPrice, coachingPriceText, contentNet, feeKindOf, formatPrice, netOf, priceText, publicPrice, splitPayment } from '../../lib/fees'

/* Frais OnlyPok. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test fees --reporter=list */

test.describe('Frais OnlyPok', () => {
  test('coaching : 8 % s’ajoutent au tarif, l’élève les paie', () => {
    expect(coachingPrice(60)).toBe(64.8)
    expect(coachingPrice(100)).toBe(108)
    expect(chargeCents('coaching', 60)).toBe(6480)
  })

  test('coaching : le coach retrouve son tarif en entier', () => {
    expect(splitPayment('coaching', 64.8)).toEqual({ amount_paid: 64.8, net_amount: 60, platform_fee_pct: 8 })
    for (const rate of [35, 60, 85, 120, 350]) expect(netOf('coaching', coachingPrice(rate))).toBe(rate)
  })

  test('formation et vidéo : l’élève paie le prix affiché, 15 % sont déduits', () => {
    expect(chargeCents('formation', 49)).toBe(4900)
    expect(chargeCents('video', 9.9)).toBe(990)
    expect(contentNet(49)).toBe(41.65)
    expect(splitPayment('formation', 100)).toEqual({ amount_paid: 100, net_amount: 85, platform_fee_pct: 15 })
    expect(splitPayment('video', 10)).toEqual({ amount_paid: 10, net_amount: 8.5, platform_fee_pct: 15 })
  })

  test('un type inconnu ou absent compte comme un contenu', () => {
    expect(feeKindOf(null)).toBe('content')
    expect(feeKindOf('formation')).toBe('content')
    expect(feeKindOf('coaching')).toBe('coaching')
    expect(splitPayment(null, 20).net_amount).toBe(17)
  })

  test('un taux enregistré à l’époque est rejoué, zéro ne retient rien', () => {
    expect(netOf('content', 49, 0)).toBe(49)
    expect(netOf('content', 100, 10)).toBe(90)
    expect(netOf('coaching', 110, 10)).toBe(100)
  })

  test('un contenu gratuit reste gratuit', () => {
    expect(chargeCents('formation', 0)).toBe(0)
    expect(splitPayment('formation', 0)).toEqual({ amount_paid: 0, net_amount: 0, platform_fee_pct: 15 })
  })

  test('le prix s’affiche sans décimales inutiles', () => {
    expect(formatPrice(60)).toBe('60 €')
    expect(formatPrice(64.8)).toBe('64,80 €')
    expect(priceText(108)).toBe('108')
  })

  test('le prix montré à l’élève est celui qui sera débité', () => {
    expect(publicPrice('coaching', 60)).toBe(64.8)
    expect(publicPrice('formation', 49)).toBe(49)
    expect(coachingPriceText(60)).toBe('64,80')
    expect(coachingPriceText('350')).toBe('378')
    expect(coachingPriceText(null)).toBe('—')
    for (const rate of [35, 60, 85, 350]) expect(chargeCents('coaching', rate)).toBe(Math.round(publicPrice('coaching', rate) * 100))
  })
})

import { test, expect } from '@playwright/test'
import { parseCard } from '../../lib/equity'
import { HAND_STRENGTH, calcRangeEquity, combosOf, rangeCombos, rangePercent, topRange, type PlayerSpec } from '../../lib/equity-range'
import { ALL_169 } from '../../lib/ranges/gto'

/* Équité avec des ranges. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test equity-range --reporter=list */

const hand = (a: string, b: string): PlayerSpec => ({ kind: 'hand', cards: [parseCard(a), parseCard(b)] })
const range = (...hands: string[]): PlayerSpec => ({ kind: 'range', hands })
const board = (...cards: string[]) => cards.map(parseCard)
const N = 40000

test.describe('Équité avec des ranges', () => {
  test('une paire a 6 combinaisons, une assortie 4, une dépareillée 12', () => {
    expect(combosOf('77')).toHaveLength(6)
    expect(combosOf('AKs')).toHaveLength(4)
    expect(combosOf('AKo')).toHaveLength(12)
    expect(combosOf('AKs').every(([a, b]) => a.suit === b.suit)).toBe(true)
    expect(combosOf('AKo').every(([a, b]) => a.suit !== b.suit)).toBe(true)
  })

  test('les cartes déjà posées retirent des combinaisons', () => {
    expect(rangeCombos(['AA'], new Set(['As']))).toHaveLength(3)
    expect(rangeCombos(['AKs'], new Set(['Ah', 'Kd']))).toHaveLength(2)
  })

  test('le classement couvre les 169 mains, une fois chacune', () => {
    expect(HAND_STRENGTH).toHaveLength(169)
    expect([...HAND_STRENGTH].sort()).toEqual([...ALL_169].sort())
  })

  test('le top X % ne dépasse jamais X et grandit avec X', () => {
    expect(topRange(0)).toEqual([])
    expect(topRange(100)).toHaveLength(169)
    for (const percent of [3, 10, 25, 50]) {
      const hands = topRange(percent)
      expect(rangePercent(hands)).toBeLessThanOrEqual(percent)
      expect(rangePercent(hands)).toBeGreaterThan(percent - 1)
    }
    expect(topRange(3)).toEqual(['AA', 'KK', 'QQ', 'JJ', 'TT', '99'])
  })

  test('main contre main : les as battent les rois quatre fois sur cinq', () => {
    const result = calcRangeEquity([hand('As', 'Ah'), hand('Ks', 'Kh')], [], N)
    expect(result?.equities[0]).toBeGreaterThan(79)
    expect(result?.equities[0]).toBeLessThan(85)
    expect(result?.samples).toBe(N)
  })

  test('main contre range : les dames contre AK, à peu près un pile ou face', () => {
    const result = calcRangeEquity([hand('Qs', 'Qh'), range('AKs', 'AKo')], [], N)
    expect(result?.equities[0]).toBeGreaterThan(53)
    expect(result?.equities[0]).toBeLessThan(60)
    expect((result?.equities[0] ?? 0) + (result?.equities[1] ?? 0)).toBeCloseTo(100, 5)
  })

  test('range contre range : la même range des deux côtés donne 50 %', () => {
    const top = topRange(10)
    const result = calcRangeEquity([range(...top), range(...top)], [], N)
    expect(result?.equities[0]).toBeGreaterThan(48)
    expect(result?.equities[0]).toBeLessThan(52)
  })

  test('le board compte : un brelan floppé écrase une overpair', () => {
    const result = calcRangeEquity([hand('7s', '7h'), range('AA')], board('7d', '2c', '9s'), N)
    expect(result?.equities[0]).toBeGreaterThan(88)
  })

  test('à la river, le résultat est exact', () => {
    const result = calcRangeEquity([hand('As', 'Kd'), range('QQ')], board('Ah', '7c', '2d', '9s', '3h'), 2000)
    expect(result?.equities).toEqual([100, 0])
  })

  test('trois joueurs : les équités font 100 %', () => {
    const result = calcRangeEquity([hand('As', 'Ah'), range('KK', 'QQ'), range('JTs', 'T9s')], [], 20000)
    expect(result?.equities.reduce((sum, value) => sum + value, 0)).toBeCloseTo(100, 5)
    expect(result?.equities[0]).toBeGreaterThan(55)
  })

  test('une distribution impossible renvoie null', () => {
    expect(calcRangeEquity([hand('As', 'Ah'), hand('As', 'Kd')], [], 100)).toBeNull()
    expect(calcRangeEquity([hand('As', 'Ah'), range('AA')], board('Ad', 'Ac', '2s'), 100)).toBeNull()
    expect(calcRangeEquity([range(), hand('Ks', 'Kh')], [], 100)).toBeNull()
  })

  test('deux ranges qui se bloquent toujours renvoient null au lieu de tourner sans fin', () => {
    expect(calcRangeEquity([range('AA'), range('AA'), range('AA')], [], 1000)).toBeNull()
  })
})

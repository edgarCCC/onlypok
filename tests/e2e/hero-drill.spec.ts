import { test, expect } from '@playwright/test'
import data from '../../lib/ranges/spots-data'
import { parseSpots, readSpot, type RawSpot } from '../../lib/ranges/spots'
import { drawDeal, drillButtons, matchingSpots } from '../../components/trainer/spot-drill'
import { seeded } from '../../components/trainer/scenario'
import { FIRST_FILTER, HERO_FILTER, HERO_HANDS, heroPitch, heroPlan, isStarter } from '../../components/landing/v2/hero-drill'

/* Drill du hero de la landing : ce qui part avec la page, ce que la série tire, ce qu'elle dit à la fin.
   Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test hero-drill --reporter=list */

const raw = JSON.parse(data) as RawSpot[]
const spots = parseSpots(data)
const starters = raw.filter(isStarter).map(readSpot)
const SEEDS = Array.from({ length: 40 }, (_, seed) => seed + 1)

test.describe('Drill du hero de la landing', () => {
  test('les spots livrés avec la page sont exactement ceux de la première main', () => {
    // Arrange
    const expected = matchingSpots(spots, FIRST_FILTER).map((spot) => spot.id).sort()

    // Act
    const shipped = starters.map((spot) => spot.id).sort()

    // Assert
    expect(shipped).toEqual(expected)
    expect(shipped).toHaveLength(4)
  })

  test('la première main propose toujours les mêmes boutons : le module garde sa hauteur', () => {
    const texts = starters.map((spot) => drillButtons(spot).map((button) => button.text).join(' | '))

    expect(new Set(texts).size).toBe(1)
    expect(drillButtons(starters[0])).toHaveLength(4)
  })

  test('d’une visite à l’autre, la première main change', () => {
    const firstHands = SEEDS.map((seed) => {
      const deal = drawDeal(starters, FIRST_FILTER, seeded(seed))!
      return `${deal.spot.id} ${deal.cards.join('')}`
    })

    expect(new Set(firstHands).size).toBeGreaterThan(30)
  })

  test('la suite de la série mêle ouvertures, réponses à une ouverture et 3-bets', () => {
    // Arrange
    const random = seeded(7)

    // Act
    const kinds = Array.from({ length: 300 }, () => drawDeal(spots, HERO_FILTER, random)!.spot.kind)
    const share = (kind: string) => kinds.filter((item) => item === kind).length / kinds.length

    // Assert
    expect([...new Set(kinds)].sort()).toEqual(['open', 'vs3bet', 'vsOpen'])
    for (const kind of ['open', 'vsOpen', 'vs3bet']) expect(share(kind)).toBeGreaterThan(0.2)
  })

  test('chaque série commence par une ouverture simple, puis joue au moins un 3-bet et une réponse à une ouverture', () => {
    for (const seed of SEEDS) {
      // Act
      const plan = heroPlan(seeded(seed))
      const kinds = plan.slice(1).flatMap((filter) => filter.kinds)

      // Assert
      expect(plan).toHaveLength(HERO_HANDS)
      expect(plan[0]).toEqual(FIRST_FILTER)
      expect(kinds).toHaveLength(HERO_HANDS - 1)
      expect(kinds).toContain('vs3bet')
      expect(kinds).toContain('vsOpen')
      expect(kinds).toContain('open')
      for (const filter of plan) expect(matchingSpots(spots, filter).length).toBeGreaterThan(0)
    }
  })

  test('d’une série à l’autre, l’ordre des situations change', () => {
    const orders = SEEDS.map((seed) => heroPlan(seeded(seed)).slice(1).map((filter) => filter.kinds[0]).join(' '))

    expect(new Set(orders).size).toBeGreaterThan(6)
  })

  test('sans le jeu complet, la série continue sur les ouvertures de départ', () => {
    const deal = drawDeal(starters, FIRST_FILTER, seeded(3))

    expect(deal?.spot.kind).toBe('open')
    expect(drawDeal(starters, HERO_FILTER, seeded(3))?.spot.kind).toBe('open')
  })

  test('un sans-faute est salué, tout autre score renvoie vers OnlyPok', () => {
    const perfect = heroPitch(HERO_HANDS, HERO_HANDS)
    const others = Array.from({ length: HERO_HANDS }, (_, good) => heroPitch(good, HERO_HANDS))

    expect(perfect.title).toBe('Sans faute.')
    expect(perfect.text).toContain('opens, 3-bets, blindes')
    for (const pitch of others) {
      expect(pitch.title).toBe('Il te reste des choses à apprendre.')
      expect(pitch.text).toContain('OnlyPok est là pour ça')
    }
  })
})

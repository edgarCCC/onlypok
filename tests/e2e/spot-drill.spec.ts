import { test, expect } from '@playwright/test'
import data from '../../lib/ranges/spots-data'
import { DEPTHS, SEATS, parseSpots, type Spot } from '../../lib/ranges/spots'
import { answerText, drawDeal, drawHand, drillButtons, gradeOf, isRight, keyMark, matchingSpots } from '../../components/trainer/spot-drill'
import { seeded } from '../../components/trainer/scenario'

/* Drill sur tous les spots préflop. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test spot-drill --reporter=list */

const spots = parseSpots(data)
const find = (id: string): Spot => spots.find((spot) => spot.id === id)!
const button = (spot: Spot, id: string) => drillButtons(spot).find((item) => item.id === id)!
const everything = { kinds: ['open', 'vsOpen', 'vs3bet', 'blinds'] as const, heroes: SEATS, depths: DEPTHS }

test.describe('Drill sur les spots', () => {
  test('les réglages filtrent les spots de la série', () => {
    expect(matchingSpots(spots, { ...everything, kinds: [...everything.kinds] })).toHaveLength(532)
    expect(matchingSpots(spots, { kinds: ['open'], heroes: ['BTN'], depths: [100] }).map((spot) => spot.id)).toEqual(['100|BTN|open|open'])
    expect(matchingSpots(spots, { kinds: ['open'], heroes: ['BB'], depths: DEPTHS })).toEqual([])
    expect(matchingSpots(spots, { kinds: ['vsOpen'], heroes: ['BB'], depths: [100, 20] })).toHaveLength(8)
  })

  test('un 3-bet et un 3-bet light sont un seul bouton', () => {
    const spot = find('100|BB|vsOpen|BTN')
    expect(drillButtons(spot).map((item) => item.text)).toEqual(['Fold', 'Call', '3-bet 9,5 bb'])
    expect(button(spot, '3bet').labels).toEqual(['3bet [9.5bb]', '3bet light'])
  })

  test('chaque spot a au moins deux boutons et aucun raccourci en double', () => {
    const wrong = spots.filter((spot) => {
      const keys = drillButtons(spot).map((item) => item.shortcut)
      return keys.length < 2 || new Set(keys).size !== keys.length
    })
    expect(wrong.map((spot) => spot.id)).toEqual([])
  })

  test('toute main présente a au moins un bouton juste', () => {
    const wrong: string[] = []
    for (const spot of spots) {
      const buttons = drillButtons(spot)
      for (const [hand, mix] of Object.entries(spot.hands)) if (mix.length && !buttons.some((item) => isRight(spot, hand, item))) wrong.push(`${spot.id} ${hand}`)
    }
    expect(wrong).toEqual([])
  })

  test('une main moitié-moitié accepte ses deux actions, pas la troisième', () => {
    const spot = find('100|BTN|vs3bet|BB')
    const half = Object.keys(spot.hands).find((hand) => spot.hands[hand].length === 2)!
    const labels = spot.hands[half].map((part) => spot.actions[part.action].label)
    const buttons = drillButtons(spot)
    expect(buttons.filter((item) => isRight(spot, half, item)).length).toBeGreaterThanOrEqual(1)
    expect(buttons.filter((item) => !item.labels.some((label) => labels.includes(label))).every((item) => !isRight(spot, half, item))).toBe(true)
    expect(answerText(spot, half)).toContain(' ou ')
  })

  test('à l’ouverture, les as se relancent et une main de frontière se relance ou se passe', () => {
    const spot = find('100|LJ|open|open')
    expect(isRight(spot, 'AA', button(spot, 'Raise'))).toBe(true)
    expect(isRight(spot, 'AA', button(spot, 'Fold'))).toBe(false)
    expect(isRight(spot, '72o', button(spot, 'Fold'))).toBe(true)
    expect(isRight(spot, '72o', button(spot, 'Raise'))).toBe(false)
    const edge = Object.keys(spot.hands).find((hand) => spot.hands[hand].length === 1 && spot.actions[spot.hands[hand][0].action].label === 'Loosifie')!
    expect(['Raise', 'Fold', 'Loosifie'].map((id) => isRight(spot, edge, button(spot, id)))).toEqual([true, true, true])
  })

  test('après la réponse, seules ta touche et la réponse de la main sont marquées : jamais fold, raise et Loosifie en vert ensemble', () => {
    // Le cas de la capture d'Edgar (16/11) : J9o au cut-off, une main à la frontière (« Loosifie »).
    const spot = find('100|CO|open|open')
    expect(answerText(spot, 'J9o')).toBe('Loosifie')
    const marks = (hand: string, picked: string) => Object.fromEntries(drillButtons(spot).map((item) => [item.id, keyMark(spot, hand, item, picked)]))
    // Fold ou raise sont admis : ta touche en contour vert, la réponse exacte en vert plein, le reste sans marque.
    expect(marks('J9o', 'Fold')).toEqual({ Fold: 'accepted', Raise: null, Loosifie: 'right', Tightifie: null })
    expect(marks('J9o', 'Raise')).toEqual({ Fold: null, Raise: 'accepted', Loosifie: 'right', Tightifie: null })
    // La réponse exacte : elle seule.
    expect(marks('J9o', 'Loosifie')).toEqual({ Fold: null, Raise: null, Loosifie: 'right', Tightifie: null })
    // Une erreur : ta touche en rouge et la réponse en vert, rien d'autre.
    expect(marks('J9o', 'Tightifie')).toEqual({ Fold: null, Raise: null, Loosifie: 'right', Tightifie: 'wrong' })
    expect(['Fold', 'Raise', 'Loosifie', 'Tightifie'].map((id) => gradeOf(spot, 'J9o', button(spot, id)))).toEqual(['accepted', 'accepted', 'right', 'wrong'])
  })

  test('une main jouée moitié-moitié montre ses deux actions en vert, quelle que soit ta touche', () => {
    const spot = find('100|CO|vs3bet|BTN')
    const hand = Object.keys(spot.hands).find((item) => {
      const labels = spot.hands[item].map((part) => spot.actions[part.action].label)
      return labels.length === 2 && !labels.includes('Fold') && !labels.some((label) => label === 'Tightifie' || label === 'Loosifie')
    })!
    const answer = drillButtons(spot).filter((item) => spot.hands[hand].some((part) => item.labels.includes(spot.actions[part.action].label))).map((item) => item.id)
    expect(answer).toHaveLength(2)
    const marks = (picked: string) => drillButtons(spot).filter((item) => keyMark(spot, hand, item, picked)).map((item) => `${item.id}:${keyMark(spot, hand, item, picked)}`)
    expect(marks(answer[0])).toEqual(answer.map((id) => `${id}:right`))
    expect(marks('Fold')).toEqual(['Fold:wrong', ...answer.map((id) => `${id}:right`)])
  })

  test('sur tous les spots, rien d’autre que ta touche et la réponse n’est marqué, et la note suit le score', () => {
    const wrong: string[] = []
    for (const spot of spots) {
      const buttons = drillButtons(spot)
      for (const hand of Object.keys(spot.hands)) {
        if (!spot.hands[hand].length) continue
        const answer = new Set(buttons.filter((item) => spot.hands[hand].some((part) => item.labels.includes(spot.actions[part.action].label))).map((item) => item.id))
        for (const picked of buttons) {
          for (const item of buttons) {
            const mark = keyMark(spot, hand, item, picked.id)
            const expected = item.id === picked.id ? gradeOf(spot, hand, item) : answer.has(item.id) ? 'right' : null
            if (mark !== expected) wrong.push(`${spot.id} ${hand} choix ${picked.id} : ${item.id} ${mark}`)
          }
          if ((gradeOf(spot, hand, picked) !== 'wrong') !== isRight(spot, hand, picked)) wrong.push(`${spot.id} ${hand} note ${picked.id}`)
        }
      }
    }
    expect(wrong.slice(0, 5)).toEqual([])
  })

  test('la main tirée arrive toujours dans le spot', () => {
    const random = seeded(11)
    const spot = find('100|CO|vs3bet|BTN')
    for (let i = 0; i < 300; i++) expect(spot.hands[drawHand(spot, random)].length).toBeGreaterThan(0)
  })

  test('le tirage respecte les réglages, se rejoue à graine égale, et ne rend rien sans spot', () => {
    const filter = { kinds: ['vsOpen', 'blinds'] as ('vsOpen' | 'blinds')[], heroes: ['BB'] as ('BB')[], depths: [20, 15] }
    const random = seeded(3)
    for (let i = 0; i < 200; i++) {
      const deal = drawDeal(spots, filter, random)!
      expect(filter.kinds).toContain(deal.spot.kind)
      expect(deal.spot.hero).toBe('BB')
      expect(filter.depths).toContain(deal.spot.depth)
      expect(deal.cards).toHaveLength(2)
    }
    expect(drawDeal(spots, filter, seeded(5))).toEqual(drawDeal(spots, filter, seeded(5)))
    expect(drawDeal(spots, { kinds: ['open'], heroes: ['BB'], depths: DEPTHS })).toBeNull()
  })

  test('chaque type de situation choisi sort à peu près autant', () => {
    const random = seeded(21)
    const seen = { open: 0, vsOpen: 0, vs3bet: 0, blinds: 0 }
    for (let i = 0; i < 2000; i++) seen[drawDeal(spots, { ...everything, kinds: [...everything.kinds] }, random)!.spot.kind]++
    for (const count of Object.values(seen)) { expect(count).toBeGreaterThan(400); expect(count).toBeLessThan(600) }
  })
})

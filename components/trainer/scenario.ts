/* Le tirage d'un spot du drill : une position, une profondeur, une main et ses deux cartes.
   Pur et sans état, utilisable sur le serveur : le trainer tire au hasard dans le navigateur,
   la landing tire la main du jour côté serveur avec un hasard à graine, pour un premier rendu identique avant et après l'hydratation. */
import { ALL_169, GTO, SUITS, getNeighbors } from '@/lib/ranges/gto'
import type { Position } from './actions'

export interface Scenario { cards: [string, string]; hand: string; position: Position; stack: number }
export type Random = () => number

const pickWith = <T,>(items: readonly T[], random: Random): T => items[Math.floor(random() * items.length)]

/** Deux cartes pour une main du tableau 13 × 13 : une seule couleur si elle est assortie, deux couleurs différentes sinon. */
export function cardsFor(hand: string, random: Random = Math.random): [string, string] {
  const first = pickWith(SUITS, random)
  const second = hand[2] === 's' ? first : pickWith(SUITS.filter((suit) => suit !== first), random)
  return [`${hand[0]} ${first}`, `${hand[1]} ${second}`]
}

/** Un spot parmi les ranges choisies : près d'une main sur deux dans la range, presque autant à sa frontière, le reste n'importe où. */
export function drawScenario(positions: readonly Position[], stacks: readonly number[], random: Random = Math.random): Scenario | null {
  const keys = Object.keys(GTO).filter((key) => {
    const [position, stack] = key.split('_')
    return positions.includes(position as Position) && stacks.includes(Number(stack))
  })
  if (!keys.length) return null
  const key = pickWith(keys, random)
  const [position, stack] = key.split('_')
  const range = GTO[key]
  const active = new Set<string>()
  Object.keys(range).forEach((action) => { if (action !== 'name') range[action].forEach((hand) => active.add(hand)) })
  const border = new Set<string>()
  active.forEach((hand) => getNeighbors(hand).forEach((next) => { if (!active.has(next)) border.add(next) }))
  const roll = random()
  const hand = (roll < 0.45 ? pickWith([...active], random) : roll < 0.9 ? pickWith([...border], random) : pickWith(ALL_169, random)) || 'AA'
  return { cards: cardsFor(hand, random), hand, position: position as Position, stack: Number(stack) }
}

/** Hasard à graine (mulberry32) : une même graine donne toujours la même suite, sur le serveur comme dans un test. */
export function seeded(seed: number): Random {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const DAY_FALLBACK: Scenario = { cards: ['A h', 'K h'], hand: 'AKs', position: 'BTN', stack: 100 }

/** La main du jour de la landing : au bouton, 100 bb, la date UTC pour graine. La même toute la journée, pour tout le monde. */
export function scenarioOfDay(date: Date = new Date()): Scenario {
  const seed = date.getUTCFullYear() * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate()
  return drawScenario(['BTN'], [100], seeded(seed)) ?? DAY_FALLBACK
}

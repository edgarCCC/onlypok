/* Équité avec des ranges : chaque joueur est une main précise ou un ensemble de mains.
   Monte Carlo par rejet : à chaque tirage, une combinaison par range, rejetée en bloc si deux cartes se recoupent.
   Le tirage reste donc uniforme sur les combinaisons réellement possibles ensemble. */
import { bestHand, cid, type Card } from './equity'

export type Combo = readonly [Card, Card]
export type PlayerSpec = { kind: 'hand'; cards: Combo } | { kind: 'range'; hands: readonly string[] }
export interface RangeEquity {
  /** Équité de chaque joueur, en pourcentage. */
  equities: number[]
  /** Tirages retenus, sur ceux demandés : faible quand les ranges se bloquent beaucoup entre elles. */
  samples: number
}

const RANK_ORDER = '23456789TJQKA'
const TOTAL_COMBOS = 1326
/** Au-delà de ce nombre de rejets d'affilée, les joueurs n'ont aucune combinaison compatible. */
const MAX_REJECTS = 20000

const rankOf = (char: string) => RANK_ORDER.indexOf(char) + 2

/** Les combinaisons d'une main notée « AKs », « AKo » ou « 77 » : 4, 12 ou 6. */
export function combosOf(hand: string): Combo[] {
  const high = rankOf(hand[0])
  const low = rankOf(hand[1])
  const combos: Combo[] = []
  for (let a = 0; a < 4; a++) {
    for (let b = 0; b < 4; b++) {
      if (high === low) { if (a < b) combos.push([{ rank: high, suit: a }, { rank: low, suit: b }]) }
      else if (hand[2] === 's' ? a === b : a !== b) combos.push([{ rank: high, suit: a }, { rank: low, suit: b }])
    }
  }
  return combos
}

/** Les combinaisons d'une range, une fois retirées celles qui utilisent une carte déjà posée. */
export function rangeCombos(hands: readonly string[], dead: ReadonlySet<string> = new Set()): Combo[] {
  return hands.flatMap(combosOf).filter(([a, b]) => !dead.has(cid(a)) && !dead.has(cid(b)))
}

/* Les 169 mains, de la plus forte à la plus faible, classées par équité contre une main au hasard. */
export const HAND_STRENGTH: readonly string[] = (
  'AA KK QQ JJ TT 99 88 AKs 77 AQs AJs AKo ATs AQo AJo KQs 66 A9s ATo KJs A8s KTs KQo A7s A9o KJo 55 QJs K9s A5s A6s A8o KTo QTs A4s A7o K8s A3s QJo K9o A5o A6o Q9s K7s JTs A2s QTo 44 A4o K6s K8o Q8s A3o K5s J9s Q9o JTo K7o A2o K4s Q7s K6o K3s T9s J8s 33 Q6s Q8o K5o J9o K2s Q5s T8s K4o J7s Q4s Q7o T9o J8o K3o Q6o Q3s 98s T7s J6s K2o 22 Q2s Q5o J5s T8o J7o Q4o 97s J4s T6s J3s Q3o 98o 87s T7o J6o 96s J2s Q2o T5s J5o T4s 97o 86s J4o T6o 95s T3s 76s J3o 87o T2s 85s 96o J2o T5o 94s 75s T4o 93s 86o 65s 84s 95o T3o 92s 76o 74s T2o 54s 85o 64s 83s 94o 75o 82s 73s 93o 65o 53s 63s 84o 92o 43s 74o 72s 54o 64o 52s 62s 83o 42s 82o 73o 53o 63o 32s 43o 72o 52o 62o 42o 32o'
).split(' ')

const comboCount = (hand: string) => (hand.length === 2 ? 6 : hand[2] === 's' ? 4 : 12)

/** Part des 1 326 combinaisons que couvre une range, en pourcentage. */
export function rangePercent(hands: readonly string[]): number {
  return (hands.reduce((sum, hand) => sum + comboCount(hand), 0) / TOTAL_COMBOS) * 100
}

/** Les meilleures mains jusqu'à couvrir au plus `percent` % des combinaisons. */
export function topRange(percent: number): string[] {
  const budget = (Math.max(0, Math.min(100, percent)) / 100) * TOTAL_COMBOS
  const hands: string[] = []
  let used = 0
  for (const hand of HAND_STRENGTH) {
    const size = comboCount(hand)
    if (used + size > budget + 1e-9) break
    hands.push(hand)
    used += size
  }
  return hands
}

/** Équité de 2 joueurs ou plus, chacun une main ou une range, sur un board de 0 à 5 cartes.
    Renvoie `null` si aucune distribution n'est possible (cartes en double, ranges vides ou qui se bloquent). */
export function calcRangeEquity(players: readonly PlayerSpec[], board: readonly Card[], iterations = 25000, random: () => number = Math.random): RangeEquity | null {
  const fixed = new Set(board.map(cid))
  for (const player of players) {
    if (player.kind !== 'hand') continue
    for (const card of player.cards) {
      if (fixed.has(cid(card))) return null
      fixed.add(cid(card))
    }
  }
  if (fixed.size !== board.length + players.filter((player) => player.kind === 'hand').length * 2) return null

  const pools = players.map((player) => (player.kind === 'range' ? rangeCombos(player.hands, fixed) : null))
  if (pools.some((pool) => pool !== null && pool.length === 0)) return null

  const deck: Card[] = []
  for (let rank = 2; rank <= 14; rank++) for (let suit = 0; suit < 4; suit++) deck.push({ rank, suit })
  const wins = new Array<number>(players.length).fill(0)
  const holes: Combo[] = players.map((player) => (player.kind === 'hand' ? player.cards : [deck[0], deck[1]]))
  let samples = 0
  let rejects = 0

  for (let iteration = 0; iteration < iterations; iteration++) {
    const used = new Set(fixed)
    let valid = true
    for (let index = 0; index < players.length && valid; index++) {
      const pool = pools[index]
      if (!pool) continue
      const combo = pool[Math.floor(random() * pool.length)]
      const first = cid(combo[0])
      const second = cid(combo[1])
      if (used.has(first) || used.has(second)) valid = false
      else { used.add(first); used.add(second); holes[index] = combo }
    }
    if (!valid) {
      if (++rejects > MAX_REJECTS && samples === 0) return null
      continue
    }
    const run = [...board]
    while (run.length < 5) {
      const card = deck[Math.floor(random() * 52)]
      const id = cid(card)
      if (!used.has(id)) { used.add(id); run.push(card) }
    }
    const scores = holes.map((hole) => bestHand([hole[0], hole[1], ...run]))
    const best = Math.max(...scores)
    const winners = scores.filter((score) => score === best).length
    scores.forEach((score, index) => { if (score === best) wins[index] += 1 / winners })
    samples++
  }
  if (samples === 0) return null
  return { equities: wins.map((win) => (win / samples) * 100), samples }
}

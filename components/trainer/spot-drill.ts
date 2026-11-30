/* Le drill sur tous les spots préflop : quels spots entrent dans la série, quelle main est tirée, quels boutons sont proposés, et ce qui compte comme juste.
   Pur et sans état : testable seul. */
import { ALL_169, getNeighbors } from '@/lib/ranges/gto'
import { actionText, sceneLabel, spotFamily, type Seat, type Spot, type SpotFamily, type SpotKind } from '@/lib/ranges/spots'
import { cardsFor, type Random } from './scenario'

export interface DrillFilter { kinds: SpotKind[]; heroes: Seat[]; depths: number[] }
export interface SpotDeal { spot: Spot; hand: string; cards: [string, string] }
/** Un bouton du drill : une action à la table. Un 3-bet pour valeur et un 3-bet light sont le même geste, donc le même bouton. */
export interface DrillButton { id: string; text: string; family: SpotFamily; labels: string[]; shortcut: string }

const pickWith = <T,>(items: readonly T[], random: Random): T => items[Math.floor(random() * items.length)]

export const matchingSpots = (spots: readonly Spot[], filter: DrillFilter): Spot[] =>
  spots.filter((spot) => filter.kinds.includes(spot.kind) && filter.heroes.includes(spot.hero) && filter.depths.includes(spot.depth))

/** Le geste derrière un libellé : « 3bet [9.5bb] » et « 3bet light » donnent « 3bet ». */
const gesture = (label: string): string => label.replace(/\s*\[.*\]$/, '').replace(/ light$/, '')
const SHORTCUT: Record<SpotFamily, string> = { fold: 'f', call: 'c', raise: 'r', threebet: 'r', allin: 'a', limp: 'l', tight: 't', loose: 'o' }

export function drillButtons(spot: Spot): DrillButton[] {
  const groups = new Map<string, string[]>()
  for (const action of spot.actions) groups.set(gesture(action.label), [...(groups.get(gesture(action.label)) ?? []), action.label])
  return [...groups.entries()].map(([id, labels]) => {
    const main = labels.find((label) => !label.endsWith('light')) ?? id
    const family = spotFamily(main)
    return { id, labels, family, text: actionText(main), shortcut: SHORTCUT[family] }
  })
}

/** Les actions de la range pour cette main, en clair : « Call » ou « 4-bet light ou Call ». */
export const answerText = (spot: Spot, hand: string): string => spot.hands[hand].map((part) => spot.actions[part.action].text).join(' ou ')

/** La réponse de la main : les actions que la range lui donne (une, ou deux pour une main jouée moitié-moitié). */
const inAnswer = (spot: Spot, hand: string, button: DrillButton): boolean =>
  spot.hands[hand].some((part) => button.labels.includes(spot.actions[part.action].label))

/** Juste si le geste choisi fait partie de ceux de la main. Une main « Tightifie » ou « Loosifie » est à la frontière de la range : l'ouvrir ou la passer est juste aussi. */
export function isRight(spot: Spot, hand: string, button: DrillButton): boolean {
  if (inAnswer(spot, hand, button)) return true
  const edge = spot.hands[hand].some((part) => ['Tightifie', 'Loosifie'].includes(spot.actions[part.action].label))
  return edge && (button.family === 'raise' || button.family === 'fold')
}

/** La note de ta touche : une action de la main (juste), un fold ou un raise admis sur une main à la frontière (accepté), ou une erreur. Le score compte juste et accepté. */
export type KeyGrade = 'right' | 'accepted' | 'wrong'
export function gradeOf(spot: Spot, hand: string, button: DrillButton): KeyGrade {
  if (inAnswer(spot, hand, button)) return 'right'
  return isRight(spot, hand, button) ? 'accepted' : 'wrong'
}

/** La marque d'une touche une fois la réponse donnée : la tienne selon sa note, la réponse de la main en vert, rien d'autre.
    Sur une main à la frontière, fold, raise et la réponse étaient tous en vert : on ne voyait plus ni la réponse ni sa propre touche (Edgar, 16/11). */
export function keyMark(spot: Spot, hand: string, button: DrillButton, pickedId: string): KeyGrade | null {
  if (button.id === pickedId) return gradeOf(spot, hand, button)
  return inAnswer(spot, hand, button) ? 'right' : null
}

/** Une main à jouer dans ce spot : près d'une sur deux dans la range jouée, presque autant à sa frontière, le reste n'importe où parmi les mains qui arrivent là. */
export function drawHand(spot: Spot, random: Random = Math.random): string {
  const reaching = ALL_169.filter((hand) => spot.hands[hand].length > 0)
  const played = reaching.filter((hand) => spot.hands[hand].some((part) => spot.actions[part.action].family !== 'fold'))
  const playedSet = new Set(played)
  const border = reaching.filter((hand) => !playedSet.has(hand) && getNeighbors(hand).some((next) => playedSet.has(next)))
  const roll = random()
  const pool = roll < 0.45 && played.length ? played : roll < 0.9 && border.length ? border : reaching
  return pickWith(pool, random)
}

/** Un spot de la série puis une main. Chaque type de situation choisi a la même chance de sortir, quel que soit son nombre de spots. */
export function drawDeal(spots: readonly Spot[], filter: DrillFilter, random: Random = Math.random): SpotDeal | null {
  const pool = matchingSpots(spots, filter)
  if (!pool.length) return null
  const kind = pickWith([...new Set(pool.map((spot) => spot.kind))], random)
  const spot = pickWith(pool.filter((item) => item.kind === kind), random)
  const hand = drawHand(spot, random)
  return { spot, hand, cards: cardsFor(hand, random) }
}

/** Le spot en quelques mots, pour le bilan de série : « CO · 3-bet de BTN · 100 bb ». */
export function whereOf(spot: Spot): string {
  const scene = spot.kind === 'open' ? 'open' : spot.kind === 'vsOpen' ? `face à ${spot.villain}` : spot.kind === 'vs3bet' ? `3-bet de ${spot.villain}` : sceneLabel(spot)
  return `${spot.hero} · ${scene} · ${spot.depth} bb`
}

/** Réponse exacte : la main n'a qu'une action et c'est celle du bouton. Le drill enchaîne alors sans attendre. */
export const isExact = (spot: Spot, hand: string, button: DrillButton): boolean =>
  spot.hands[hand].length === 1 && button.labels.includes(spot.actions[spot.hands[hand][0].action].label)

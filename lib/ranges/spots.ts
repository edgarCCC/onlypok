/* Les spots préflop du trainer (6-max, 10 à 100 bb) : open, face à un open, face à un 3-bet, blinde contre blinde.
   Vocabulaire affiché : « open », jamais « ouverture » (Edgar, 13/11).
   Chaque spot donne, pour chacune des 169 mains, la fréquence de chaque action. Sans React ni réseau : testable seul.
   Les données (lib/ranges/spots-data.ts) sortent de scripts/build-range-spots.mjs. */
import { ALL_169, countCombos } from './gto'

export type Seat = 'LJ' | 'HJ' | 'CO' | 'BTN' | 'SB' | 'BB'
export type SpotKind = 'open' | 'vsOpen' | 'vs3bet' | 'blinds'
export type SpotFamily = 'raise' | 'allin' | 'limp' | 'threebet' | 'call' | 'tight' | 'loose' | 'fold'

export type StepVerb = 'raise' | '3bet' | 'allin' | 'limp'
/** Une action jouée avant que le héros parle, avec la mise totale de la place, en bb. */
export interface SpotStep { seat: Seat; verb: StepVerb; size: number }

/** Un spot tel qu'il est stocké : actions [libellé, part en %], actions de chaque main en jetons, déroulé, présence partielle. */
export interface RawSpot { d: number; h: string; l: string; a: [string, number | null][]; f: string; s: [string, string, number][]; r?: Record<string, number>; x?: 1 }

export interface SpotAction { label: string; text: string; family: SpotFamily; pct: number | null }
export interface HandMix { action: number; pct: number }
export interface Spot {
  id: string
  depth: number
  hero: Seat
  kind: SpotKind
  /** L'adversaire qui a open ou 3-bet. Absent pour un open. */
  villain: Seat | null
  /** Situation, sans la profondeur ni les tailles : ce qui se choisit dans l'explorateur. */
  scene: string
  title: string
  /** Ce qui s'est passé avant que le héros parle, dans l'ordre. */
  steps: SpotStep[]
  actions: SpotAction[]
  /** Pour chaque main, ses actions de la plus jouée à la moins jouée. Vide : la main n'arrive jamais dans ce spot. */
  hands: Record<string, HandMix[]>
  /** Part des cas où la main arrive dans ce spot, en %. Absente : 100. */
  reach: Record<string, number>
  /** Présence relevée de façon approchée dans la source. */
  approx: boolean
}

export const SPOT_KINDS: { id: SpotKind; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'vsOpen', label: 'Face à un open' },
  { id: 'vs3bet', label: 'Face à un 3-bet' },
  { id: 'blinds', label: 'Blindes' },
]
const SEAT_ORDER: Seat[] = ['LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB']
const SEAT_NAME: Record<Seat, string> = { LJ: 'Lojack', HJ: 'Hijack', CO: 'Cut-off', BTN: 'Bouton', SB: 'Small blind', BB: 'Big blind' }
export const seatName = (seat: Seat): string => SEAT_NAME[seat]

/** Famille de couleur d'une action. Un 3-bet ou un 4-bet « light » prend la teinte du jeu élargi pour se lire à côté du relance pour valeur. */
export function spotFamily(label: string): SpotFamily {
  if (label === 'Fold') return 'fold'
  if (label === 'All-in') return 'allin'
  if (label === 'Call' || label === 'Check') return 'call'
  if (label === 'Limp') return 'limp'
  if (label === 'Tightifie') return 'tight'
  if (label === 'Loosifie' || label.endsWith('light')) return 'loose'
  if (/^[34]bet/.test(label)) return 'threebet'
  return 'raise'
}

/** « 3bet [9.5bb] » devient « 3-bet 9,5 bb ». */
export const actionText = (label: string): string =>
  label.replace(/^([34])bet/, '$1-bet').replace(/\[([\d.]+)bb\]/, (_, size: string) => `${size.replace('.', ',').replace(/,0$/, '')} bb`)

interface Scene { kind: SpotKind; villain: Seat | null; scene: string; title: string }

/** Lit la ligne d'un spot : qui a fait quoi avant que le héros parle. Les tailles ne comptent pas, elles changent avec la profondeur. */
export function readLine(hero: Seat, line: string): Scene {
  const shove = line.includes('all-in')
  if (line === 'open') return { kind: 'open', villain: null, scene: 'open', title: `${SEAT_NAME[hero]}, open` }
  if (line.startsWith('SB limp, BB raise, SB')) return { kind: 'blinds', villain: 'SB', scene: 'limp-raise-3bet', title: `Big blind : la small blind limpe, tu relances, elle ${shove ? 'part à tapis' : '3-bet'}` }
  if (line.startsWith('SB limp, BB all-in')) return { kind: 'blinds', villain: 'BB', scene: 'limp-shove', title: 'Small blind : tu limpes, la big blind part à tapis' }
  if (line.startsWith('SB limp, BB raise')) return { kind: 'blinds', villain: 'BB', scene: 'limp-raise', title: 'Small blind : tu limpes, la big blind relance' }
  if (line === 'SB limp') return { kind: 'blinds', villain: 'SB', scene: 'limp', title: 'Big blind : la small blind limpe' }
  if (line.startsWith('SB open, BB')) return { kind: 'blinds', villain: 'BB', scene: 'open-3bet', title: `Small blind : tu open, la big blind ${shove ? 'part à tapis' : '3-bet'}` }
  if (line.startsWith('SB raise')) return { kind: 'blinds', villain: 'SB', scene: 'raise', title: 'Big blind : la small blind relance' }
  const threeBet = /^(LJ|HJ|CO|BTN) open, (HJ|CO|BTN|SB|BB) 3bet/.exec(line)
  if (threeBet) {
    const villain = threeBet[2] as Seat
    return { kind: 'vs3bet', villain, scene: villain, title: `${SEAT_NAME[hero]} : tu open, ${SEAT_NAME[villain].toLowerCase()} ${shove ? 'part à tapis' : '3-bet'}` }
  }
  const raise = /^(LJ|HJ|CO|BTN) raise/.exec(line)
  if (raise) {
    const villain = raise[1] as Seat
    return { kind: 'vsOpen', villain, scene: villain, title: `${SEAT_NAME[hero]} : ${SEAT_NAME[villain].toLowerCase()} open` }
  }
  throw new Error(`Ligne de spot illisible : ${line}`)
}

const BLIND_SCENES: Record<string, string> = {
  limp: 'SB limpe', raise: 'SB relance', 'limp-raise-3bet': 'Limp, relance, SB 3-bet',
  'limp-raise': 'Limp, BB relance', 'limp-shove': 'Limp, BB tapis', 'open-3bet': 'Open, BB 3-bet',
}
/** Libellé court d'une situation, pour un bouton : l'adversaire, ou la ligne entre les blindes. */
export const sceneLabel = (spot: Spot): string => (spot.kind === 'blinds' ? BLIND_SCENES[spot.scene] ?? spot.scene : spot.villain ?? 'Open')

const LETTERS = 'abcdefgh'
/** Un jeton « a » (une seule action), « ac » (moitié-moitié) ou « - » (main absente) devient la liste des actions de la main. */
export function readToken(token: string): HandMix[] {
  if (token === '-') return []
  return [...token].map((letter) => ({ action: LETTERS.indexOf(letter), pct: 100 / token.length }))
}

export function readSpot(raw: RawSpot): Spot {
  const hero = raw.h as Seat
  const scene = readLine(hero, raw.l)
  const tokens = raw.f.split(',')
  const hands: Record<string, HandMix[]> = {}
  const reach: Record<string, number> = {}
  ALL_169.forEach((hand, index) => {
    hands[hand] = readToken(tokens[index] ?? '-')
    const presence = raw.r?.[String(index)]
    if (presence !== undefined) reach[hand] = presence
  })
  return {
    id: `${raw.d}|${hero}|${scene.kind}|${scene.scene}`,
    depth: raw.d, hero, ...scene,
    steps: raw.s.map(([seat, verb, size]) => ({ seat: seat as Seat, verb: verb as StepVerb, size })),
    actions: raw.a.map(([label, pct]) => ({ label, text: actionText(label), family: spotFamily(label), pct })),
    hands, reach, approx: raw.x === 1,
  }
}

const bb = (value: number): string => String(value).replace('.', ',')
const SEAT_ARTICLE: Record<Seat, string> = { LJ: 'le lojack', HJ: 'le hijack', CO: 'le cut-off', BTN: 'le bouton', SB: 'la small blind', BB: 'la big blind' }

/** Le coup raconté en une phrase : « Tu open à 2,5 bb, le bouton 3-bet à 7,5 bb. À toi. » « Open » ne s'accorde pas, comme « 3-bet ». */
export function storyOf(spot: Spot): string {
  if (!spot.steps.length) return 'Tout le monde a passé. À toi.'
  const parts = spot.steps.map((step, index) => {
    const mine = step.seat === spot.hero
    const who = mine ? 'tu' : SEAT_ARTICLE[step.seat]
    if (step.verb === 'limp') return `${who} ${mine ? 'complètes' : 'complète'}`
    if (step.verb === 'allin') return `${who} ${mine ? 'pars' : 'part'} à tapis`
    if (step.verb === '3bet') return `${who} 3-bet à ${bb(step.size)} bb`
    const verb = index === 0 ? 'open' : mine ? 'relances' : 'relance'
    return `${who} ${verb} à ${bb(step.size)} bb`
  })
  const sentence = parts.join(', ')
  return `${sentence[0].toUpperCase()}${sentence.slice(1)}. À toi.`
}

/** Les blindes posées avant toute action, en bb. */
const BLIND: Partial<Record<Seat, number>> = { SB: 0.5, BB: 1 }

/** Le pot au moment où le héros parle : les blindes, remplacées par la mise de chaque place qui a joué. */
export function potOf(spot: Spot): number {
  const committed: Partial<Record<Seat, number>> = { ...BLIND }
  for (const step of spot.steps) committed[step.seat] = step.size
  return Math.round(Object.values(committed).reduce((sum, value) => sum + value, 0) * 100) / 100
}
export const potText = (spot: Spot): string => `${bb(potOf(spot))} bb`

export type SeatState = 'hero' | 'in' | 'out' | 'wait'
/** Ce qu'une place a devant elle sur le tapis : sa dernière mise, ou sa blinde posée. */
export interface SeatBet {
  /** « Open », « 3-bet », « Raise », « Limp ». Absent pour un tapis (le mot suffit) et pour une blinde. */
  verb: string | null
  /** « 2,5 bb », « Tapis ». */
  amount: string
  /** Ce que la place a mis au pot, en bb. */
  size: number
  /** Couleur de l'action. Absente pour une blinde posée, qui n'est pas une action. */
  family: SpotFamily | null
}
export interface SeatView {
  seat: Seat
  state: SeatState
  /** Le héros en a une quand il a déjà open ou relancé avant de reparler, ou quand il est de blinde. */
  bet?: SeatBet
}
export const betText = (bet: SeatBet): string => (bet.verb ? `${bet.verb} ${bet.amount}` : bet.amount)

const STEP_FAMILY: Record<StepVerb, SpotFamily> = { raise: 'raise', '3bet': 'threebet', allin: 'allin', limp: 'limp' }

/** La mise d'une action. La première relance d'un coup est un open ; les suivantes sont des raises. */
function stepBet(spot: Spot, step: SpotStep): SeatBet {
  const family = STEP_FAMILY[step.verb]
  if (step.verb === 'allin') return { verb: null, amount: 'Tapis', size: step.size, family }
  const verb = step.verb === '3bet' ? '3-bet' : step.verb === 'limp' ? 'Limp' : spot.steps[0] === step ? 'Open' : 'Raise'
  return { verb, amount: `${bb(step.size)} bb`, size: step.size, family }
}

/** Les six places autour de la table : qui a misé, qui a passé, qui attend encore, et le héros. Chacune garde devant elle ce qu'elle a mis. */
export function seatsOf(spot: Spot): SeatView[] {
  const heroIndex = SEAT_ORDER.indexOf(spot.hero)
  const stillToAct = spot.kind === 'open' || spot.kind === 'vsOpen'
  return SEAT_ORDER.map((seat, index) => {
    const last = [...spot.steps].reverse().find((step) => step.seat === seat)
    const blind = BLIND[seat]
    const bet = last ? stepBet(spot, last) : blind ? { verb: null, amount: `${bb(blind)} bb`, size: blind, family: null } : undefined
    const state: SeatState = seat === spot.hero ? 'hero' : last ? 'in' : stillToAct && index > heroIndex ? 'wait' : 'out'
    return bet ? { seat, state, bet } : { seat, state }
  })
}

/** `mine` : une action que le héros a déjà faite. `hero` : c'est à lui de parler. */
export type PathState = 'out' | 'in' | 'mine' | 'hero' | 'wait'
/** Une étape du coup. Les places qui passent à la suite sont regroupées en une seule étape. */
export interface PathStep { seats: Seat[]; state: PathState; text: string }

/** Le coup dans l'ordre où il s'est joué : qui a passé, qui a misé, l'action du héros s'il a déjà parlé, puis « À toi », puis ceux qui parleront après lui. */
export function pathOf(spot: Spot): PathStep[] {
  const steps: PathStep[] = []
  // Ne passent que les places qui ne jouent pas le coup : ni le héros, ni une place qui mise.
  const folded = new Set<Seat>([spot.hero, ...spot.steps.map((step) => step.seat)])
  let at = 0
  /** Fait passer les places entre la dernière qui a parlé et `until`, sauf celles qui ont déjà passé. */
  const foldUntil = (until: Seat) => {
    const seats: Seat[] = []
    for (let walked = 0; walked < SEAT_ORDER.length && SEAT_ORDER[at] !== until; walked += 1, at = (at + 1) % SEAT_ORDER.length) {
      if (!folded.has(SEAT_ORDER[at])) { folded.add(SEAT_ORDER[at]); seats.push(SEAT_ORDER[at]) }
    }
    if (seats.length) steps.push({ seats, state: 'out', text: 'Fold' })
  }
  for (const step of spot.steps) {
    foldUntil(step.seat)
    const text = step.verb === 'limp' ? 'Limp' : betText(stepBet(spot, step))
    steps.push({ seats: [step.seat], state: step.seat === spot.hero ? 'mine' : 'in', text })
    at = (at + 1) % SEAT_ORDER.length
  }
  foldUntil(spot.hero)
  steps.push({ seats: [spot.hero], state: 'hero', text: 'À toi' })
  const waiting = seatsOf(spot).filter((seat) => seat.state === 'wait').map((seat) => seat.seat)
  if (waiting.length) steps.push({ seats: waiting, state: 'wait', text: 'À parler' })
  return steps
}

/** Action la plus jouée d'une main, ou rien si elle n'arrive pas dans le spot. */
export const mainAction = (spot: Spot, hand: string): SpotAction | null => {
  const top = spot.hands[hand]?.[0]
  return top ? spot.actions[top.action] : null
}

/** Combos que le héros joue autrement qu'en passant, pondérés par la fréquence et la présence. */
export function playedCombos(spot: Spot): { played: number; reaching: number } {
  let played = 0
  let reaching = 0
  for (const hand of ALL_169) {
    const weight = countCombos(hand) * ((spot.reach[hand] ?? 100) / 100)
    const mix = spot.hands[hand]
    if (!mix.length) continue
    reaching += weight
    played += weight * mix.reduce((sum, part) => sum + (spot.actions[part.action].family === 'fold' ? 0 : part.pct), 0) / 100
  }
  return { played: Math.round(played), reaching: Math.round(reaching) }
}

const bySeat = (a: Seat, b: Seat) => SEAT_ORDER.indexOf(a) - SEAT_ORDER.indexOf(b)

/** Ce qu'on peut choisir à une profondeur donnée, pour un type de situation : les héros, puis pour un héros ses spots. */
export function heroesOf(spots: readonly Spot[], depth: number, kind: SpotKind): Seat[] {
  return [...new Set(spots.filter((spot) => spot.depth === depth && spot.kind === kind).map((spot) => spot.hero))].sort(bySeat)
}
export function spotsFor(spots: readonly Spot[], depth: number, kind: SpotKind, hero: Seat): Spot[] {
  return spots.filter((spot) => spot.depth === depth && spot.kind === kind && spot.hero === hero)
    .sort((a, b) => (a.villain && b.villain ? bySeat(a.villain, b.villain) : 0) || a.scene.localeCompare(b.scene))
}

/** Le spot à afficher quand un réglage change : même situation si elle existe, sinon la première disponible. */
export function resolveSpot(spots: readonly Spot[], depth: number, kind: SpotKind, hero: Seat, scene: string): Spot | null {
  const heroes = heroesOf(spots, depth, kind)
  if (!heroes.length) return null
  const list = spotsFor(spots, depth, kind, heroes.includes(hero) ? hero : heroes[0])
  return list.find((spot) => spot.scene === scene) ?? list[0] ?? null
}

export const DEPTHS = [100, 50, 25, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10]
export const SEATS: Seat[] = SEAT_ORDER

export const parseSpots = (json: string): Spot[] => (JSON.parse(json) as RawSpot[]).map(readSpot)

/** Charge et décode tous les spots. Import dynamique : le fichier n'entre pas dans le premier chargement de la page. */
export async function loadSpots(): Promise<Spot[]> {
  return parseSpots((await import('./spots-data')).default)
}

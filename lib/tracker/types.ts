/* Tracker : le modèle commun à toutes les rooms. Un tournoi, quel que soit le fichier d'où il vient. */

export type Room = 'winamax' | 'betclic'
export type TournamentFormat = 'classic' | 'ko' | 'mystery_ko' | 'space_ko' | 'spin_rush'

export interface BuyIn {
  /** Part qui va au prize pool. */
  prize: number
  /** Part qui va aux primes, pour les tournois à élimination. */
  bounty: number
  rake: number
  total: number
}

export interface Tournament {
  room: Room
  /** Identifiant de la room : unique par joueur, il sert à ne pas importer deux fois le même tournoi. */
  id: string
  name: string
  startedAt: Date
  buyIn: BuyIn
  /** `null` tant que le résultat n'est pas connu (fichier de mains sans résumé, tournoi en cours). */
  placement: number | null
  /** `null` quand la room ne donne pas la taille du field (tournois Betclic). */
  fieldSize: number | null
  prizePool: number
  prizeWon: number
  bountiesWon: number
  netProfit: number
  durationSecs: number
  format: TournamentFormat
  speed: string
  /** Type brut de la room (« sitngo », « SKO »…), gardé tel quel. */
  type: string
  heroName: string
  hands: number
  vpipPct: number | null
  pfrPct: number | null
  threeBetPct: number | null
  /** Compteurs par position et taille de table, pour la table tracker_position_stats. Vide sans mains. */
  positions: PositionRow[]
}

/** Ce que le héros a fait avant le flop, sur une main. */
export interface PreflopStats {
  vpip: boolean
  pfr: boolean
  /** Le héros a dû parler face à une seule relance : il pouvait sur-relancer. */
  threeBetChance: boolean
  threeBet: boolean
  /** Héros au CO, au BTN ou à la SB, et personne n'a payé ni relancé avant lui. */
  stealChance: boolean
  steal: boolean
}

export type Position = 'UTG' | 'MP' | 'CO' | 'BTN' | 'SB' | 'BB'
/** Joueurs servis : 'hu' = 2, 'short' = 3 à 5, 'full' = 6 et plus. */
export type TableSize = 'hu' | 'short' | 'full'
export interface Seating { position: Position; tableSize: TableSize }

/** Une ligne de compteurs : un tournoi, une position, une taille de table. */
export interface PositionRow {
  position: Position
  tableSize: TableSize
  hands: number
  vpip: number
  pfr: number
  threebetOpp: number
  threebet: number
  stealOpp: number
  steal: number
}

/** Arrondi au centime : les montants s'additionnent en flottants, on ne laisse pas traîner 0,30000000000000004. */
export const cents = (value: number): number => Math.round(value * 100) / 100

/** Pourcentage à une décimale, ou `null` s'il n'y a rien à mesurer. */
export function percent(count: number, total: number): number | null {
  return total > 0 ? Math.round((count / total) * 1000) / 10 : null
}

/** Texte sur des fins de ligne Unix : les exports Windows arrivent en CRLF. */
export const normalizeNewlines = (text: string): string => text.replace(/\r\n?/g, '\n')

export type PreflopAction = { hero: boolean; kind: 'raise' | 'call' | 'fold' | 'check' }

const STEAL_POSITIONS: ReadonlySet<Position> = new Set(['CO', 'BTN', 'SB'])

/** Position du héros, par la règle ancrée sur la grosse blind (la seule donnée présente dans toutes les mains) :
    les sièges servis dans l'ordre de la table, BB en dernier ; avant elle SB (si elle est postée), BTN, CO, MP, et UTG pour le reste.
    Le bouton mort et la SB absente se règlent sans cas particulier. En tête-à-tête, l'autre joueur est le bouton.
    Voir .claude/finalisation/T6-POSITIONS.md. */
export function heroPosition(seats: readonly number[], heroSeat: number, bbSeat: number, sbPosted: boolean): Seating | null {
  const ring = [...new Set(seats)].sort((a, b) => a - b)
  const bb = ring.indexOf(bbSeat)
  const hero = ring.indexOf(heroSeat)
  if (bb === -1 || hero === -1 || ring.length < 2) return null
  const tableSize: TableSize = ring.length === 2 ? 'hu' : ring.length < 6 ? 'short' : 'full'
  // 0 : le héros est la BB ; 1 : juste avant elle ; etc.
  const before = (bb - hero + ring.length) % ring.length
  if (before === 0) return { position: 'BB', tableSize }
  const order: Position[] = ring.length === 2 ? ['BTN'] : sbPosted ? ['SB', 'BTN', 'CO', 'MP'] : ['BTN', 'CO', 'MP']
  return { position: order[before - 1] ?? 'UTG', tableSize }
}

/** Lit la suite des actions avant le flop, dans l'ordre, blinds exclues.
    VPIP : le héros a mis des jetons de son plein gré. PFR : il a relancé, à n'importe quel moment avant le flop.
    La sur-relance et le vol se jugent à sa première prise de parole : face à une seule relance, il pouvait sur-relancer ;
    au CO, au BTN ou à la SB sans personne entré avant lui, il pouvait voler les blinds. */
export function readPreflop(actions: readonly PreflopAction[], position: Position | null = null): PreflopStats {
  const stats: PreflopStats = { vpip: false, pfr: false, threeBetChance: false, threeBet: false, stealChance: false, steal: false }
  let raisesBefore = 0
  let enteredBefore = false
  let heroSpoke = false
  for (const action of actions) {
    if (!action.hero) {
      if (heroSpoke) continue
      if (action.kind === 'raise') raisesBefore++
      if (action.kind === 'raise' || action.kind === 'call') enteredBefore = true
      continue
    }
    if (!heroSpoke) {
      heroSpoke = true
      stats.threeBetChance = raisesBefore === 1
      stats.threeBet = stats.threeBetChance && action.kind === 'raise'
      stats.stealChance = !enteredBefore && position !== null && STEAL_POSITIONS.has(position)
      stats.steal = stats.stealChance && action.kind === 'raise'
    }
    if (action.kind === 'raise') { stats.vpip = true; stats.pfr = true }
    else if (action.kind === 'call') stats.vpip = true
  }
  return stats
}

/** Agrège les mains d'un tournoi en trois pourcentages. */
export function aggregatePreflop(hands: readonly PreflopStats[]): { vpipPct: number | null; pfrPct: number | null; threeBetPct: number | null } {
  return {
    vpipPct: percent(hands.filter((hand) => hand.vpip).length, hands.length),
    pfrPct: percent(hands.filter((hand) => hand.pfr).length, hands.length),
    threeBetPct: percent(hands.filter((hand) => hand.threeBet).length, hands.filter((hand) => hand.threeBetChance).length),
  }
}

type PlacedHand = PreflopStats & { position: Position | null; tableSize: TableSize | null }

/** Somme les mains d'un tournoi par position et taille de table. Une main sans position reconnue n'y figure pas. */
export function aggregatePositions(hands: readonly PlacedHand[]): PositionRow[] {
  const rows = new Map<string, PositionRow>()
  for (const hand of hands) {
    if (!hand.position || !hand.tableSize) continue
    const key = `${hand.position}|${hand.tableSize}`
    const row = rows.get(key) ?? { position: hand.position, tableSize: hand.tableSize, hands: 0, vpip: 0, pfr: 0, threebetOpp: 0, threebet: 0, stealOpp: 0, steal: 0 }
    rows.set(key, {
      ...row,
      hands: row.hands + 1,
      vpip: row.vpip + Number(hand.vpip),
      pfr: row.pfr + Number(hand.pfr),
      threebetOpp: row.threebetOpp + Number(hand.threeBetChance),
      threebet: row.threebet + Number(hand.threeBet),
      stealOpp: row.stealOpp + Number(hand.stealChance),
      steal: row.steal + Number(hand.steal),
    })
  }
  return [...rows.values()]
}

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
}

/** Ce que le héros a fait avant le flop, sur une main. */
export interface PreflopStats {
  vpip: boolean
  pfr: boolean
  /** Le héros a dû parler face à une seule relance : il pouvait sur-relancer. */
  threeBetChance: boolean
  threeBet: boolean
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

/** Lit la suite des actions avant le flop, dans l'ordre, blinds exclues.
    VPIP : le héros a mis des jetons de son plein gré. PFR : il a relancé, à n'importe quel moment avant le flop.
    La sur-relance se juge à sa première prise de parole : face à une seule relance, il pouvait sur-relancer. */
export function readPreflop(actions: readonly PreflopAction[]): PreflopStats {
  const stats: PreflopStats = { vpip: false, pfr: false, threeBetChance: false, threeBet: false }
  let raisesBefore = 0
  let heroSpoke = false
  for (const action of actions) {
    if (!action.hero) {
      if (action.kind === 'raise' && !heroSpoke) raisesBefore++
      continue
    }
    if (!heroSpoke) {
      heroSpoke = true
      stats.threeBetChance = raisesBefore === 1
      stats.threeBet = stats.threeBetChance && action.kind === 'raise'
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

/* Tracker : tous les calculs affichés, sans React ni réseau. Chaque écran lit ses chiffres ici, donc ils concordent. */
import { betclicFormat } from './betclic'
import { cents, percent, type Position, type Room, type TableSize, type Tournament, type TournamentFormat } from './types'
import { winamaxFormat } from './winamax'

/** Un tournoi tel qu'il est stocké (table tournament_results). */
export interface TournamentRow {
  id?: string
  tournament_id: string
  tournament_name: string
  room: string | null
  date: string
  buy_in_prize: number | null
  buy_in_bounty: number | null
  buy_in_rake: number | null
  buy_in_total: number | null
  placement: number | null
  total_players: number | null
  prize_pool: number | null
  prize_won: number | null
  bounties_won: number | null
  net_profit: number | null
  duration_secs: number | null
  hands_played: number | null
  vpip_pct: number | null
  pfr_pct: number | null
  three_bet_pct: number | null
  type: string | null
  speed: string | null
  hero_name: string | null
}

/** Un tournoi prêt à afficher : les montants sont des nombres, le format est déduit. */
export interface Played {
  key: string
  id: string
  name: string
  room: Room
  date: string
  buyIn: number
  placement: number | null
  fieldSize: number | null
  prizeWon: number
  bountiesWon: number
  profit: number
  durationSecs: number
  hands: number
  vpipPct: number | null
  pfrPct: number | null
  threeBetPct: number | null
  format: TournamentFormat
}

export interface CashSession { id: string; date: string; stakes: string | null; variant: string | null; location: string | null; buy_in: number; cash_out: number; duration: number | null; notes: string | null }
export interface Transaction { id: string; date: string; type: 'deposit' | 'withdrawal'; amount: number; notes: string | null }

const num = (value: number | string | null | undefined): number => Number(value) || 0
const roomOf = (room: string | null): Room => (room === 'betclic' ? 'betclic' : 'winamax')

/** Une ligne de la base devient un tournoi affichable. Le format n'est pas stocké : il se relit dans le nom, le type et la part de primes. */
export function fromRow(row: TournamentRow): Played {
  const room = roomOf(row.room)
  const type = row.type ?? ''
  return {
    key: `${room}:${row.tournament_id}`,
    id: row.tournament_id,
    name: row.tournament_name,
    room,
    date: row.date.slice(0, 10),
    buyIn: num(row.buy_in_total),
    placement: row.placement && row.placement > 0 ? row.placement : null,
    fieldSize: row.total_players && row.total_players > 0 ? row.total_players : null,
    prizeWon: num(row.prize_won),
    bountiesWon: num(row.bounties_won),
    profit: num(row.net_profit),
    durationSecs: num(row.duration_secs),
    hands: num(row.hands_played),
    vpipPct: row.vpip_pct === null ? null : num(row.vpip_pct),
    pfrPct: row.pfr_pct === null ? null : num(row.pfr_pct),
    threeBetPct: row.three_bet_pct === null ? null : num(row.three_bet_pct),
    format: room === 'betclic'
      ? betclicFormat(row.tournament_name, type === 'Spin & Rush' ? 'spin' : 'tournament', type)
      : winamaxFormat(row.tournament_name, num(row.buy_in_bounty)),
  }
}

/** Un tournoi lu dans un fichier devient une ligne à enregistrer. La date est le jour UTC du début. */
export function toRow(tournament: Tournament, userId: string): TournamentRow & { user_id: string } {
  return {
    user_id: userId,
    tournament_id: tournament.id,
    tournament_name: tournament.name,
    room: tournament.room,
    date: tournament.startedAt.toISOString().slice(0, 10),
    buy_in_prize: tournament.buyIn.prize,
    buy_in_bounty: tournament.buyIn.bounty,
    buy_in_rake: tournament.buyIn.rake,
    buy_in_total: tournament.buyIn.total,
    placement: tournament.placement,
    total_players: tournament.fieldSize,
    prize_pool: tournament.prizePool,
    prize_won: tournament.prizeWon,
    bounties_won: tournament.bountiesWon,
    net_profit: tournament.netProfit,
    duration_secs: tournament.durationSecs,
    hands_played: tournament.hands,
    vpip_pct: tournament.vpipPct,
    pfr_pct: tournament.pfrPct,
    three_bet_pct: tournament.threeBetPct,
    type: tournament.type,
    speed: tournament.speed,
    hero_name: tournament.heroName,
  }
}

/* ── Stats par position (table tracker_position_stats, sql/tracker-positions.sql) ── */

export interface PositionStatsRow {
  user_id: string
  tournament_id: string
  position: Position
  table_size: TableSize
  room: Room
  format: TournamentFormat
  played_on: string
  hands: number
  vpip: number
  pfr: number
  threebet_opp: number
  threebet: number
  steal_opp: number
  steal: number
}

/** Les lignes par position d'un tournoi lu dans un fichier. Room, format et jour sont recopiés pour filtrer sans jointure. */
export function toPositionRows(tournament: Tournament, userId: string): PositionStatsRow[] {
  return tournament.positions.map((row) => ({
    user_id: userId,
    tournament_id: tournament.id,
    position: row.position,
    table_size: row.tableSize,
    room: tournament.room,
    format: tournament.format,
    played_on: tournament.startedAt.toISOString().slice(0, 10),
    hands: row.hands,
    vpip: row.vpip,
    pfr: row.pfr,
    threebet_opp: row.threebetOpp,
    threebet: row.threebet,
    steal_opp: row.stealOpp,
    steal: row.steal,
  }))
}

/** Ce dont l'enregistrement a besoin d'un client Supabase : un upsert. */
export interface PositionStore {
  from: (table: 'tracker_position_stats') => {
    upsert: (rows: PositionStatsRow[], options: { onConflict: string }) => PromiseLike<{ error: { code?: string; message: string } | null }>
  }
}

const POSITION_BATCH = 500
// PostgREST : table absente du cache de schéma ; Postgres : relation inexistante
export const MISSING_TABLE = new Set(['PGRST205', '42P01'])

/** Enregistre les stats par position, après les tournois (la clé étrangère l'exige). Upsert sur la clé primaire : atomique par lot.
    Ne fait jamais échouer l'import : tant que sql/tracker-positions.sql n'est pas passé, les positions sont ignorées et journalisées.
    shortcut: une position qui disparaît d'un tournoi réimporté garde son ancienne ligne ; à revoir si les écrans le montrent. */
export async function savePositionStats(store: PositionStore, tournaments: readonly Tournament[], userId: string): Promise<void> {
  const updatedAt = new Date().toISOString()
  try {
    const rows = tournaments.flatMap((tournament) => toPositionRows(tournament, userId)).map((row) => ({ ...row, updated_at: updatedAt }))
    for (let from = 0; from < rows.length; from += POSITION_BATCH) {
      const { error } = await store.from('tracker_position_stats').upsert(rows.slice(from, from + POSITION_BATCH), { onConflict: 'user_id,tournament_id,position,table_size' })
      if (!error) continue
      if (error.code && MISSING_TABLE.has(error.code)) console.warn('[tracker] stats par position ignorées : table tracker_position_stats absente (sql/tracker-positions.sql)')
      else console.error('[tracker] stats par position', error.message)
      return
    }
  } catch (error) {
    console.error('[tracker] stats par position', error instanceof Error ? error.message : error)
  }
}

/* ── Filtres ─────────────────────────────────────────────────────────────── */

export type Period = '7d' | '30d' | '90d' | 'year' | 'all'
export const PERIODS: { id: Period; label: string }[] = [
  { id: '7d', label: '7 j' }, { id: '30d', label: '30 j' }, { id: '90d', label: '90 j' }, { id: 'year', label: '12 mois' }, { id: 'all', label: 'Tout' },
]
const PERIOD_DAYS: Record<Exclude<Period, 'all'>, number> = { '7d': 7, '30d': 30, '90d': 90, year: 365 }

/** Premier jour inclus dans la période, au format AAAA-MM-JJ, ou `null` pour « Tout ». */
export function periodStart(period: Period, now: Date): string | null {
  if (period === 'all') return null
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (PERIOD_DAYS[period] - 1)))
  return start.toISOString().slice(0, 10)
}

export type BuyInBand = 'all' | 'micro' | 'low' | 'mid' | 'high'
export const BUY_IN_BANDS: { id: BuyInBand; label: string; min: number; max: number }[] = [
  { id: 'all', label: 'Tous les buy-ins', min: 0, max: Infinity },
  { id: 'micro', label: 'Moins de 5 €', min: 0, max: 5 },
  { id: 'low', label: '5 à 20 €', min: 5, max: 20 },
  { id: 'mid', label: '20 à 50 €', min: 20, max: 50 },
  { id: 'high', label: '50 € et plus', min: 50, max: Infinity },
]

/** Le genre de partie : les tournois à tables multiples d'un côté, les Spins (Expresso, Spin & Rush) de l'autre. */
export type Game = 'all' | 'mtt' | 'spin'
export const GAMES: { id: Game; label: string }[] = [{ id: 'all', label: 'Tout' }, { id: 'mtt', label: 'Tournois' }, { id: 'spin', label: 'Spins' }]
export const isSpin = (item: Pick<Played, 'format'>): boolean => item.format === 'spin_rush'

export interface TournamentFilter { period: Period; game: Game; room: Room | 'all'; format: TournamentFormat | 'all'; band: BuyInBand }
export const NO_FILTER: TournamentFilter = { period: 'all', game: 'all', room: 'all', format: 'all', band: 'all' }

export function filterTournaments(list: readonly Played[], filter: TournamentFilter, now: Date): Played[] {
  const start = periodStart(filter.period, now)
  const band = BUY_IN_BANDS.find((item) => item.id === filter.band) ?? BUY_IN_BANDS[0]
  return list.filter((item) =>
    (start === null || item.date >= start)
    && (filter.game === 'all' || (filter.game === 'spin') === isSpin(item))
    && (filter.room === 'all' || item.room === filter.room)
    && (filter.format === 'all' || item.format === filter.format)
    // Les bornes hautes sont exclues : un tournoi à 5 € est dans « 5 à 20 € »
    && item.buyIn >= band.min && item.buyIn < band.max)
}

/* ── Somme des stats par position (écran Stats) ───────────────────────────── */

/** Ce que l'écran lit de tracker_position_stats. */
export type PositionCounts = Pick<PositionStatsRow, 'position' | 'table_size' | 'format' | 'played_on' | 'hands' | 'vpip' | 'pfr' | 'threebet_opp' | 'threebet' | 'steal_opp' | 'steal'>
export interface PositionFilter { game: Game; tableSize: TableSize | 'all'; period: Period }
export interface PositionLine {
  position: Position | 'all'
  hands: number; vpip: number; pfr: number; threebetOpp: number; threebet: number; stealOpp: number; steal: number
  /** `null` quand le dénominateur vaut 0 : pas d'occasion, pas de pourcentage. */
  vpipPct: number | null; pfrPct: number | null; threeBetPct: number | null; stealPct: number | null
}
export const POSITIONS: readonly Position[] = ['UTG', 'MP', 'CO', 'BTN', 'SB', 'BB']

function positionLine(position: PositionLine['position'], rows: readonly PositionCounts[]): PositionLine {
  const sum = (pick: (row: PositionCounts) => number) => rows.reduce((total, row) => total + num(pick(row)), 0)
  const hands = sum((row) => row.hands)
  const vpip = sum((row) => row.vpip)
  const pfr = sum((row) => row.pfr)
  const threebetOpp = sum((row) => row.threebet_opp)
  const threebet = sum((row) => row.threebet)
  const stealOpp = sum((row) => row.steal_opp)
  const steal = sum((row) => row.steal)
  return {
    position, hands, vpip, pfr, threebetOpp, threebet, stealOpp, steal,
    vpipPct: percent(vpip, hands), pfrPct: percent(pfr, hands), threeBetPct: percent(threebet, threebetOpp), stealPct: percent(steal, stealOpp),
  }
}

/** Somme les compteurs par position (dans l'ordre de la table, positions sans main omises) et au total, après filtres. */
export function sumPositionStats(rows: readonly PositionCounts[], filter: PositionFilter, now: Date): { lines: PositionLine[]; total: PositionLine } {
  const start = periodStart(filter.period, now)
  const kept = rows.filter((row) =>
    (start === null || row.played_on >= start)
    && (filter.game === 'all' || (filter.game === 'spin') === isSpin(row))
    && (filter.tableSize === 'all' || row.table_size === filter.tableSize))
  const lines = POSITIONS.map((position) => positionLine(position, kept.filter((row) => row.position === position))).filter((line) => line.hands > 0)
  return { lines, total: positionLine('all', kept) }
}

/* ── Résumé ──────────────────────────────────────────────────────────────── */

export interface Summary {
  count: number
  profit: number
  buyIns: number
  /** Retour sur investissement, en pourcentage du total des buy-ins. `null` sans buy-in. */
  roi: number | null
  /** Tournois dont le résultat est connu. Les places payées se comptent sur eux seulement. */
  finished: number
  cashed: number
  itm: number | null
  averageBuyIn: number | null
  hands: number
  hours: number
  hourly: number | null
  /** Moyennes pondérées par le nombre de mains : un tournoi de 300 mains pèse plus qu'un Spin de 12. */
  vpipPct: number | null
  pfrPct: number | null
  threeBetPct: number | null
  bestProfit: number | null
}

function weighted(list: readonly Played[], pick: (item: Played) => number | null): number | null {
  let total = 0
  let weight = 0
  for (const item of list) {
    const value = pick(item)
    if (value === null || item.hands <= 0) continue
    total += value * item.hands
    weight += item.hands
  }
  return weight > 0 ? Math.round((total / weight) * 10) / 10 : null
}

export function summarize(list: readonly Played[]): Summary {
  const profit = cents(list.reduce((sum, item) => sum + item.profit, 0))
  const buyIns = cents(list.reduce((sum, item) => sum + item.buyIn, 0))
  const finished = list.filter((item) => item.placement !== null)
  const cashed = finished.filter((item) => item.prizeWon > 0).length
  const hours = list.reduce((sum, item) => sum + item.durationSecs, 0) / 3600
  return {
    count: list.length, profit, buyIns,
    roi: buyIns > 0 ? Math.round((profit / buyIns) * 1000) / 10 : null,
    finished: finished.length, cashed,
    itm: finished.length > 0 ? Math.round((cashed / finished.length) * 1000) / 10 : null,
    averageBuyIn: list.length > 0 ? cents(buyIns / list.length) : null,
    hands: list.reduce((sum, item) => sum + item.hands, 0),
    hours,
    hourly: hours > 0 ? cents(profit / hours) : null,
    vpipPct: weighted(list, (item) => item.vpipPct),
    pfrPct: weighted(list, (item) => item.pfrPct),
    threeBetPct: weighted(list, (item) => item.threeBetPct),
    bestProfit: list.length > 0 ? Math.max(...list.map((item) => item.profit)) : null,
  }
}

export const FORMAT_LABEL: Record<TournamentFormat, string> = { classic: 'Classique', ko: 'KO', mystery_ko: 'Mystery KO', space_ko: 'Space KO', spin_rush: 'Spin' }
export const ROOM_LABEL: Record<Room, string> = { winamax: 'Winamax', betclic: 'Betclic' }

export interface BreakdownLine { room: Room; format: TournamentFormat | 'total'; summary: Summary }

/** Le détail par room, puis par format dans chaque room. Les lignes vides n'apparaissent pas. */
export function breakdown(list: readonly Played[]): BreakdownLine[] {
  const lines: BreakdownLine[] = []
  for (const room of Object.keys(ROOM_LABEL) as Room[]) {
    const inRoom = list.filter((item) => item.room === room)
    if (inRoom.length === 0) continue
    lines.push({ room, format: 'total', summary: summarize(inRoom) })
    for (const format of Object.keys(FORMAT_LABEL) as TournamentFormat[]) {
      const inFormat = inRoom.filter((item) => item.format === format)
      if (inFormat.length > 0) lines.push({ room, format, summary: summarize(inFormat) })
    }
  }
  return lines
}

/* ── Courbes ─────────────────────────────────────────────────────────────── */

export interface CurvePoint { date: string; value: number }

/** Profit cumulé jour par jour, du plus ancien au plus récent. */
export function profitCurve(list: readonly Played[]): CurvePoint[] {
  const byDay = new Map<string, number>()
  for (const item of list) byDay.set(item.date, (byDay.get(item.date) ?? 0) + item.profit)
  let running = 0
  return [...byDay.keys()].sort().map((date) => {
    running = cents(running + (byDay.get(date) as number))
    return { date, value: running }
  })
}

export const cashProfit = (session: Pick<CashSession, 'buy_in' | 'cash_out'>): number => num(session.cash_out) - num(session.buy_in)
export const transactionDelta = (transaction: Pick<Transaction, 'type' | 'amount'>): number => (transaction.type === 'deposit' ? num(transaction.amount) : -num(transaction.amount))

export interface Bankroll {
  current: number
  initial: number
  tournaments: number
  cash: number
  /** Dépôts moins retraits. */
  transfers: number
  /** Ce que le jeu a rapporté : tournois et cash, sans les dépôts ni les retraits. */
  played: number
  curve: CurvePoint[]
}

/** La bankroll : départ + tournois + cash + dépôts − retraits. Un point par jour d'activité, précédé du point de départ. */
export function computeBankroll({ initial, tournaments, sessions, transactions }: {
  initial: number; tournaments: readonly Played[]; sessions: readonly CashSession[]; transactions: readonly Transaction[]
}): Bankroll {
  const byDay = new Map<string, number>()
  const add = (date: string, delta: number) => byDay.set(date.slice(0, 10), (byDay.get(date.slice(0, 10)) ?? 0) + delta)
  let fromTournaments = 0
  let fromCash = 0
  let transfers = 0
  tournaments.forEach((item) => { fromTournaments += item.profit; add(item.date, item.profit) })
  sessions.forEach((session) => { const delta = cashProfit(session); fromCash += delta; add(session.date, delta) })
  transactions.forEach((transaction) => { const delta = transactionDelta(transaction); transfers += delta; add(transaction.date, delta) })

  let running = initial
  const curve: CurvePoint[] = []
  for (const date of [...byDay.keys()].sort()) {
    running = cents(running + (byDay.get(date) as number))
    curve.push({ date, value: running })
  }
  return { current: running, initial, tournaments: cents(fromTournaments), cash: cents(fromCash), transfers: cents(transfers), played: cents(fromTournaments + fromCash), curve }
}

/* ── Derniers résultats, toutes sources ──────────────────────────────────── */

export interface RecentResult { key: string; date: string; source: Room | 'cash'; label: string; detail: string; profit: number }

export function recentResults(tournaments: readonly Played[], sessions: readonly CashSession[], limit = 8): RecentResult[] {
  const results: RecentResult[] = [
    ...tournaments.map((item): RecentResult => ({ key: item.key, date: item.date, source: item.room, label: item.name, detail: FORMAT_LABEL[item.format], profit: item.profit })),
    ...sessions.map((session): RecentResult => ({ key: `cash:${session.id}`, date: session.date.slice(0, 10), source: 'cash', label: [session.stakes, session.variant].filter(Boolean).join(' · ') || 'Session cash', detail: 'Cash', profit: cashProfit(session) })),
  ]
  return results.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit)
}

/** Ce qu'un import ajoute vraiment : les tournois déjà en base sont mis à jour, pas comptés deux fois. */
export function splitNewAndKnown(imported: readonly Tournament[], known: readonly Played[]): { fresh: Tournament[]; already: Tournament[] } {
  const keys = new Set(known.map((item) => item.key))
  const fresh: Tournament[] = []
  const already: Tournament[] = []
  for (const tournament of imported) (keys.has(`${tournament.room}:${tournament.id}`) ? already : fresh).push(tournament)
  return { fresh, already }
}

/* ── Séries, variance, classements ───────────────────────────────────────── */

/** Du plus ancien au plus récent. Dans une même journée, l'ordre exact est inconnu : l'identifiant départage, toujours de la même façon. */
const chronological = (list: readonly Played[]): Played[] => [...list].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))

export interface Swings {
  /** Plus longue suite de tournois terminés sans place payée. */
  longestDry: number
  /** Tournois sans place payée depuis la dernière. */
  currentDry: number
  /** Plus longue suite de places payées. */
  longestCashing: number
  /** Plus forte baisse entre un sommet et le creux qui suit, en euros (positif). */
  maxDrawdown: number
  /** Baisse en cours depuis le dernier sommet. */
  currentDrawdown: number
  biggestWin: number | null
  biggestLoss: number | null
  averageProfit: number | null
  /** Écart type du résultat par tournoi : la taille des montagnes russes. */
  deviation: number | null
}

export function swings(list: readonly Played[]): Swings {
  const ordered = chronological(list)
  let dry = 0
  let longestDry = 0
  let cashing = 0
  let longestCashing = 0
  let running = 0
  let peak = 0
  let maxDrawdown = 0
  for (const item of ordered) {
    running += item.profit
    if (running > peak) peak = running
    if (peak - running > maxDrawdown) maxDrawdown = peak - running
    if (item.placement === null) continue
    if (item.prizeWon > 0) { cashing++; dry = 0 } else { dry++; cashing = 0 }
    if (dry > longestDry) longestDry = dry
    if (cashing > longestCashing) longestCashing = cashing
  }
  const profits = ordered.map((item) => item.profit)
  const average = profits.length > 0 ? profits.reduce((sum, value) => sum + value, 0) / profits.length : null
  return {
    longestDry, currentDry: dry, longestCashing,
    maxDrawdown: cents(maxDrawdown), currentDrawdown: cents(peak - running),
    biggestWin: profits.length > 0 ? Math.max(...profits) : null,
    biggestLoss: profits.length > 0 ? Math.min(...profits) : null,
    averageProfit: average === null ? null : cents(average),
    deviation: average === null || profits.length < 2 ? null : cents(Math.sqrt(profits.reduce((sum, value) => sum + (value - average) ** 2, 0) / profits.length)),
  }
}

export interface Finishes {
  /** Tournois dont on connaît le classement et la taille du field. */
  ranked: number
  wins: number
  podiums: number
  /** Terminés dans les 10 % du haut du field. */
  topTenth: number
  /** Sortis dans la première moitié des éliminés (classement dans la moitié basse). */
  earlyExits: number
  /** Classement moyen, en pourcentage du field : 10 veut dire « dans les 10 % du haut en moyenne ». */
  averagePercentile: number | null
}

export function finishes(list: readonly Played[]): Finishes {
  // Un classement au-delà de la taille du field est une donnée incohérente : on l'écarte plutôt que de fausser la moyenne
  const ranked = list.filter((item) => item.placement !== null && item.fieldSize !== null && item.fieldSize > 1 && item.placement <= item.fieldSize) as (Played & { placement: number; fieldSize: number })[]
  const share = (item: { placement: number; fieldSize: number }) => item.placement / item.fieldSize
  return {
    ranked: ranked.length,
    wins: ranked.filter((item) => item.placement === 1).length,
    podiums: ranked.filter((item) => item.placement <= 3 && item.fieldSize > 3).length,
    topTenth: ranked.filter((item) => share(item) <= 0.1).length,
    earlyExits: ranked.filter((item) => share(item) > 0.5).length,
    averagePercentile: ranked.length > 0 ? Math.round((ranked.reduce((sum, item) => sum + share(item), 0) / ranked.length) * 1000) / 10 : null,
  }
}

export interface Slice { key: string; label: string; summary: Summary }

/** Mois par mois, du plus récent au plus ancien. */
export function byMonth(list: readonly Played[]): Slice[] {
  const groups = new Map<string, Played[]>()
  for (const item of list) groups.set(item.date.slice(0, 7), [...(groups.get(item.date.slice(0, 7)) ?? []), item])
  return [...groups.keys()].sort().reverse().map((key) => ({
    key,
    label: new Date(`${key}-01T00:00:00Z`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
    summary: summarize(groups.get(key) as Played[]),
  }))
}

/** Par tranche de buy-in, les tranches vides exclues. */
export function byBuyIn(list: readonly Played[]): Slice[] {
  return BUY_IN_BANDS.filter((band) => band.id !== 'all')
    .map((band) => ({ key: band.id, label: band.label, summary: summarize(list.filter((item) => item.buyIn >= band.min && item.buyIn < band.max)) }))
    .filter((slice) => slice.summary.count > 0)
}

const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche']

/** Par jour de la semaine, du lundi au dimanche. La date d'un tournoi est son jour UTC. */
export function byWeekday(list: readonly Played[]): Slice[] {
  return WEEKDAYS.map((label, index) => ({
    key: String(index), label,
    summary: summarize(list.filter((item) => (new Date(`${item.date}T00:00:00Z`).getUTCDay() + 6) % 7 === index)),
  })).filter((slice) => slice.summary.count > 0)
}

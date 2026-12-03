/* Winamax : deux sortes de fichiers par tournoi. Le résumé donne l'argent et le classement ; l'historique donne les mains.
   Un tournoi peut n'avoir que l'un des deux. Un re-entry produit plusieurs résumés pour le même identifiant. */
import {
  aggregatePositions, aggregatePreflop, cents, heroPosition, normalizeNewlines, readPreflop,
  type BuyIn, type Position, type PreflopAction, type PreflopStats, type TableSize, type Tournament, type TournamentFormat,
} from './types'

export interface WinamaxEntry {
  id: string
  name: string
  heroName: string
  startedAt: Date | null
  buyIn: BuyIn
  placement: number | null
  fieldSize: number | null
  prizePool: number
  prizeWon: number
  bountiesWon: number
  durationSecs: number
  type: string
  speed: string
}

export interface WinamaxHand extends PreflopStats {
  tournamentId: string
  tournamentName: string
  heroName: string
  playedAt: Date
  buyInTotal: number
  /** `null` quand la position ne se déduit pas des sièges (héros ou grosse blind introuvable). */
  position: Position | null
  tableSize: TableSize | null
}

const SUMMARY_HEADER = /Winamax Poker - (?:Tournament summary|Résumé de tournoi) : /
const HAND_HEADER = /^Winamax Poker - Tournament "(.+)" buyIn: (.+?) level: \d+ - HandId: #[\d-]+ - .+ - (\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}) UTC/

export type WinamaxFileKind = 'summary' | 'history' | 'unknown'

export function winamaxFileKind(text: string): WinamaxFileKind {
  if (SUMMARY_HEADER.test(text)) return 'summary'
  if (text.includes('Winamax Poker - Tournament "')) return 'history'
  return 'unknown'
}

/** « 1,86 € » ou « 1.86€ » donne 1.86 ; tout ce qui n'est pas un montant donne 0. */
function amount(raw: string): number {
  const value = parseFloat(raw.replace(/[\s€]/g, '').replace(',', '.'))
  return Number.isFinite(value) ? value : 0
}

/** Deux parts : prize et rake. Trois parts : prize, primes et rake. */
function readBuyIn(raw: string): BuyIn {
  const parts = raw.split('+').map(amount)
  const [prize, bounty, rake] = parts.length >= 3 ? parts : [parts[0] ?? 0, 0, parts[1] ?? 0]
  return { prize, bounty, rake, total: cents(prize + bounty + rake) }
}

/** Tournois rebuy : « Rebuy cost : 4.50€ + 0.50€ », « Your rebuys : 2 », idem pour les add-ons. Chaque rebuy et add-on s'ajoute au buy-in. */
function withRebuys(buyIn: BuyIn, lines: readonly string[]): BuyIn {
  const count = (...labels: string[]) => { const value = parseInt(field(lines, ...labels), 10); return Number.isFinite(value) && value > 0 ? value : 0 }
  const extras = [
    { times: count('Your rebuys : '), cost: readBuyIn(field(lines, 'Rebuy cost : ')) },
    { times: count('Your addons : '), cost: readBuyIn(field(lines, 'Addon cost : ')) },
  ].filter((extra) => extra.times > 0)
  if (extras.length === 0) return buyIn
  const add = (pick: (part: BuyIn) => number) => cents(pick(buyIn) + extras.reduce((sum, extra) => sum + extra.times * pick(extra.cost), 0))
  return { prize: add((part) => part.prize), bounty: add((part) => part.bounty), rake: add((part) => part.rake), total: add((part) => part.total) }
}

/** Les dates Winamax sont en UTC, au format 2026/07/01 11:40:44. */
function readDate(raw: string | undefined): Date | null {
  if (!raw) return null
  const date = new Date(`${raw.replace(/\//g, '-').replace(' ', 'T')}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

function readDuration(line: string): number {
  const part = (pattern: RegExp) => parseInt(line.match(pattern)?.[1] ?? '0', 10)
  return part(/(\d+)h/) * 3600 + part(/(\d+)min/) * 60 + part(/(\d+)s\b/)
}

/** Premier champ trouvé parmi plusieurs libellés : les fichiers existent en anglais et en français. */
function field(lines: readonly string[], ...labels: string[]): string {
  for (const label of labels) {
    const line = lines.find((candidate) => candidate.startsWith(label))
    if (line) return line.slice(label.length).trim()
  }
  return ''
}

/** Gains : « You won 9.58€ », « You won 9.58€ + Bounty 4€ », « You won Bounty 2.50€ » ou « You won 33.83€ + Ticket 125€ + Bounty 7.79€ ». */
function readWinnings(lines: readonly string[]): { prizeWon: number; bountiesWon: number } {
  let prizeWon = 0
  let bountiesWon = 0
  for (const line of lines) {
    const won = line.match(/^(?:You won|Vous avez remporté)\s+(.*)$/)
    if (!won) continue
    for (const part of won[1].split('+')) {
      // Un ticket gagné n'est pas de l'argent encaissé : il ne compte pas dans le profit
      if (/ticket/i.test(part)) continue
      const value = amount(part.replace(/bounty/i, ''))
      if (/bounty/i.test(part)) bountiesWon += value
      else prizeWon += value
    }
  }
  return { prizeWon: cents(prizeWon), bountiesWon: cents(bountiesWon) }
}

/** Un fichier de résumé contient une entrée, ou plusieurs quand des résumés ont été collés bout à bout. */
export function parseWinamaxSummaries(text: string): WinamaxEntry[] {
  const blocks = normalizeNewlines(text).split(new RegExp(`(?=${SUMMARY_HEADER.source})`))
  const entries: WinamaxEntry[] = []
  for (const block of blocks) {
    const lines = block.split('\n').map((line) => line.trim())
    // L'en-tête peut porter un suffixe après l'identifiant, par exemple « - Late Registration »
    const header = lines[0]?.match(/ : (.+?)\((\d+)\)/)
    if (!header || !SUMMARY_HEADER.test(lines[0])) continue
    const placeLine = lines.find((line) => line.startsWith('You finished') || line.startsWith('Vous avez terminé'))
    const durationLine = lines.find((line) => line.startsWith('You played') || line.startsWith('Vous avez joué'))
    const startLine = lines.find((line) => line.startsWith('Tournament started') || line.startsWith('Tournoi commencé') || line.startsWith('Le tournoi a commencé'))
    const fieldSize = parseInt(field(lines, 'Registered players : ', 'Joueurs inscrits : '), 10)
    const placement = parseInt(placeLine?.match(/(\d+)/)?.[1] ?? '', 10)
    entries.push({
      id: header[2],
      name: header[1].trim(),
      heroName: field(lines, 'Player : ', 'Joueur : '),
      startedAt: readDate(startLine?.match(/\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}/)?.[0]),
      buyIn: withRebuys(readBuyIn(field(lines, 'Buy-In : ', 'Buy-in : ')), lines),
      placement: Number.isFinite(placement) ? placement : null,
      fieldSize: Number.isFinite(fieldSize) && fieldSize > 0 ? fieldSize : null,
      prizePool: amount(field(lines, 'Prizepool : ', 'Prize pool : ', 'Prix total : ', 'Prix total du tournoi : ')),
      ...readWinnings(lines),
      durationSecs: durationLine ? readDuration(durationLine) : 0,
      type: field(lines, 'Type : '),
      speed: field(lines, 'Speed : ', 'Vitesse : '),
    })
  }
  return entries
}

/** Les actions du héros et des autres entre « PRE-FLOP » et la rue suivante. */
function preflopActions(lines: readonly string[], heroName: string): PreflopAction[] {
  const start = lines.findIndex((line) => line.startsWith('*** PRE-FLOP ***'))
  if (start === -1) return []
  const actions: PreflopAction[] = []
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('*** ')) break
    const hero = line.startsWith(`${heroName} `)
    if (line.includes(' raises ')) actions.push({ hero, kind: 'raise' })
    else if (line.includes(' calls ')) actions.push({ hero, kind: 'call' })
    else if (/ folds\b/.test(line)) actions.push({ hero, kind: 'fold' })
    else if (/ checks\b/.test(line)) actions.push({ hero, kind: 'check' })
  }
  return actions
}

const SPOKE = /^ (?:posts|raises|calls|folds|checks|bets)\b/

/** Position du héros. Sont servis les joueurs qui postent (ante, blind) ou parlent avant le flop :
    un joueur assis qui attend la grosse blind a une ligne « Seat » mais ne reçoit pas de cartes. */
function seating(lines: readonly string[], heroName: string): { position: Position | null; tableSize: TableSize | null } {
  const seats: { seat: number; name: string }[] = []
  for (const line of lines.slice(1)) {
    if (line.startsWith('*** ')) break
    const seat = line.match(/^Seat (\d+): (.+) \([^()]*\)\s*$/)
    if (seat) seats.push({ seat: parseInt(seat[1], 10), name: seat[2] })
  }
  // Les lignes des sections ANTE/BLINDS et PRE-FLOP
  const start = lines.findIndex((line) => line.startsWith('*** ANTE/BLINDS ***'))
  const end = lines.findIndex((line, index) => index > start && line.startsWith('*** ') && !line.startsWith('*** PRE-FLOP ***'))
  const body = start === -1 ? [] : lines.slice(start + 1, end === -1 ? undefined : end)
  const linesOf = (name: string) => body.filter((line) => line.startsWith(`${name} `) && SPOKE.test(line.slice(name.length)))
  const served = seats.filter((seat) => linesOf(seat.name).length > 0)
  const hero = served.find((seat) => seat.name === heroName)
  const bb = served.find((seat) => linesOf(seat.name).some((line) => line.startsWith(`${seat.name} posts big blind`)))
  const sbPosted = body.some((line) => line.includes(' posts small blind '))
  const found = hero && bb && heroPosition(served.map((seat) => seat.seat), hero.seat, bb.seat, sbPosted)
  return found || { position: null, tableSize: null }
}

/** Un fichier d'historique : une main par bloc, séparées par des lignes vides. */
export function parseWinamaxHands(text: string): WinamaxHand[] {
  const hands: WinamaxHand[] = []
  for (const block of normalizeNewlines(text).split(/\n{2,}/)) {
    const lines = block.split('\n')
    const header = lines[0]?.match(HAND_HEADER)
    if (!header) continue
    const tournamentId = lines.find((line) => line.startsWith('Table:'))?.match(/\((\d+)\)/)?.[1]
    const heroName = lines.find((line) => line.startsWith('Dealt to '))?.match(/^Dealt to (.+) \[/)?.[1]
    const playedAt = readDate(header[3])
    if (!tournamentId || !heroName || !playedAt) continue
    const place = seating(lines, heroName)
    hands.push({
      tournamentId, heroName, playedAt,
      tournamentName: header[1].trim(),
      buyInTotal: readBuyIn(header[2]).total,
      ...place,
      ...readPreflop(preflopActions(lines, heroName), place.position),
    })
  }
  return hands
}

export function winamaxFormat(name: string, bountyBuyIn: number): TournamentFormat {
  const upper = name.toUpperCase()
  if (upper.includes('MYSTERY') || upper.includes('MYSTÈRE')) return 'mystery_ko'
  if (upper.includes('SPACE')) return 'space_ko'
  if (upper.includes('EXPRES')) return 'spin_rush'
  return bountyBuyIn > 0 ? 'ko' : 'classic'
}

/** Plusieurs entrées dans le même tournoi : les buy-ins, les primes et les durées s'additionnent ; le classement et le prix sont ceux de la dernière entrée. */
function mergeEntries(entries: readonly WinamaxEntry[]): WinamaxEntry {
  const last = entries[entries.length - 1]
  const sum = (pick: (entry: WinamaxEntry) => number) => cents(entries.reduce((total, entry) => total + pick(entry), 0))
  return {
    ...entries[0],
    placement: last.placement,
    fieldSize: last.fieldSize,
    prizeWon: last.prizeWon,
    buyIn: { prize: sum((entry) => entry.buyIn.prize), bounty: sum((entry) => entry.buyIn.bounty), rake: sum((entry) => entry.buyIn.rake), total: sum((entry) => entry.buyIn.total) },
    bountiesWon: sum((entry) => entry.bountiesWon),
    durationSecs: entries.reduce((total, entry) => total + entry.durationSecs, 0),
  }
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item])
  return groups
}

/** Réunit résumés et mains en tournois. Sans résumé, le résultat reste inconnu : ni classement, ni gain, ni perte inventés. */
export function buildWinamaxTournaments(entries: readonly WinamaxEntry[], hands: readonly WinamaxHand[]): Tournament[] {
  const entriesById = groupBy(entries, (entry) => entry.id)
  const handsById = groupBy(hands, (hand) => hand.tournamentId)
  const tournaments: Tournament[] = []
  for (const id of new Set([...entriesById.keys(), ...handsById.keys()])) {
    const summary = entriesById.has(id) ? mergeEntries(entriesById.get(id) as WinamaxEntry[]) : null
    const played = [...(handsById.get(id) ?? [])].sort((a, b) => a.playedAt.getTime() - b.playedAt.getTime())
    const startedAt = summary?.startedAt ?? played[0]?.playedAt
    if (!startedAt) continue
    const name = summary?.name ?? played[0].tournamentName
    const buyIn: BuyIn = summary?.buyIn ?? { prize: 0, bounty: 0, rake: 0, total: played[0].buyInTotal }
    const prizeWon = summary?.prizeWon ?? 0
    const bountiesWon = summary?.bountiesWon ?? 0
    tournaments.push({
      room: 'winamax', id, name, startedAt, buyIn,
      placement: summary?.placement ?? null,
      fieldSize: summary?.fieldSize ?? null,
      prizePool: summary?.prizePool ?? 0,
      prizeWon, bountiesWon,
      netProfit: cents(prizeWon + bountiesWon - buyIn.total),
      durationSecs: summary?.durationSecs ?? 0,
      format: winamaxFormat(name, buyIn.bounty),
      speed: summary?.speed ?? '',
      type: summary?.type || 'tournament',
      heroName: summary?.heroName || played[0]?.heroName || '',
      hands: played.length,
      ...(played.length > 0 ? aggregatePreflop(played) : { vpipPct: null, pfrPct: null, threeBetPct: null }),
      positions: aggregatePositions(played),
    })
  }
  return tournaments.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
}

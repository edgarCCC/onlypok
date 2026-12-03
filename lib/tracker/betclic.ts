/* Betclic : un seul export, main par main, séparées par une ligne de tirets. Il n'y a pas de résumé de tournoi :
   le classement et le gain se lisent dans la main où le héros est éliminé, les primes au fil des mains. */
import {
  aggregatePositions, aggregatePreflop, cents, heroPosition, normalizeNewlines, readPreflop,
  type Position, type PreflopAction, type PreflopStats, type TableSize, type Tournament, type TournamentFormat,
} from './types'

export interface BetclicHand extends PreflopStats {
  gameId: string
  /** Identifiant de la main : la même main peut figurer dans deux exports qui se chevauchent. */
  handId: string
  gameName: string
  mode: 'spin' | 'tournament'
  tournamentType: string
  buyIn: number
  prizePool: number
  playedAt: Date
  seats: number
  heroName: string
  placement: number | null
  prizeWon: number
  bountiesWon: number
  /** `null` quand la position ne se déduit pas des sièges (héros ou grosse blind introuvable). */
  position: Position | null
  tableSize: TableSize | null
}

export const isBetclicFile = (text: string): boolean => text.includes('Site: Betclic.fr')

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Le contenu d'une section « *** NOM *** », jusqu'à la section suivante. */
function section(block: string, name: string): string {
  const start = block.indexOf(`*** ${name} ***`)
  if (start === -1) return ''
  const from = start + name.length + 8
  const next = block.indexOf('\n*** ', from)
  return next === -1 ? block.slice(from) : block.slice(from, next)
}

const headerField = (header: string, label: string): string => header.match(new RegExp(`^${escapeRegExp(label)}:\\s*(.+)$`, 'm'))?.[1].trim() ?? ''

interface Seat { seat: number; name: string; tags: string[] }

/** Sièges : « Seat 1: Nom (740) [BB Hero] » en Spin, « Seat 5: Nom (159747, €6.00 bounty) [SB Hero] » en tournoi, parfois sans crochets. */
function readSeats(players: string): Seat[] {
  return [...players.matchAll(/^Seat (\d+):\s*(.+?)\s*\([^)]*\)(?:\s*\[([^\]]+)\])?\s*$/gm)]
    .map((seat) => ({ seat: parseInt(seat[1], 10), name: seat[2].trim(), tags: seat[3]?.split(/\s+/) ?? [] }))
}

/** Position du héros d'après les tags [BB] et [SB]. Seuls les joueurs qui postent ou parlent avant le flop sont servis. */
function seating(seats: readonly Seat[], preflop: string): { position: Position | null; tableSize: TableSize | null } {
  const dealt = new Set([...preflop.matchAll(/^\d{2}:\d{2}:\d{2} - (.+?): /gm)].map((line) => line[1].trim()))
  const served = seats.filter((seat) => dealt.has(seat.name))
  const hero = served.find((seat) => seat.tags.includes('Hero'))
  const bb = served.find((seat) => seat.tags.includes('BB'))
  const found = hero && bb && heroPosition(served.map((seat) => seat.seat), hero.seat, bb.seat, served.some((seat) => seat.tags.includes('SB')))
  return found || { position: null, tableSize: null }
}

/** Actions avant le flop : « 11:39:15 - Nom: Raises to 240 ». Les blinds postées ne comptent pas. */
function preflopActions(preflop: string, heroName: string): PreflopAction[] {
  const actions: PreflopAction[] = []
  for (const line of preflop.split('\n')) {
    const action = line.match(/^\d{2}:\d{2}:\d{2} - (.+?): (\w+)/)
    if (!action) continue
    const hero = action[1].trim() === heroName
    const verb = action[2].toLowerCase()
    if (verb === 'raises' || verb === 'bets') actions.push({ hero, kind: 'raise' })
    else if (verb === 'calls') actions.push({ hero, kind: 'call' })
    else if (verb === 'folds') actions.push({ hero, kind: 'fold' })
    else if (verb === 'checks') actions.push({ hero, kind: 'check' })
  }
  return actions
}

function parseHand(block: string): BetclicHand | null {
  const header = section(block, 'HEADER')
  const modeRaw = headerField(header, 'Game Mode')
  // Seuls les Spin et les tournois sont suivis : le cash a son propre journal
  if (modeRaw !== 'Spin' && modeRaw !== 'Tournament') return null
  const mode = modeRaw === 'Spin' ? 'spin' : 'tournament'
  const gameId = headerField(header, 'Game ID')
  const playedAt = new Date(`${headerField(header, 'Date & Time').slice(0, 19).replace(' ', 'T')}Z`)
  if (!gameId || Number.isNaN(playedAt.getTime())) return null

  const players = readSeats(section(block, 'PLAYERS'))
  const seats = players.length
  const heroName = players.find((seat) => seat.tags.includes('Hero'))?.name ?? ''
  const preflop = section(block, 'PRE-FLOP')
  const place = seating(players, preflop)
  const summary = section(block, 'SUMMARY')
  let placement: number | null = null
  let prizeWon = 0
  let bountiesWon = 0
  if (heroName) {
    const hero = escapeRegExp(heroName)
    const finish = summary.match(new RegExp(`^${hero} finished (\\d+)(?:st|nd|rd|th)(?: and wins ([\\d.]+) ?(?:EUR|€))?`, 'm'))
    if (finish) {
      placement = parseInt(finish[1], 10)
      prizeWon = finish[2] ? parseFloat(finish[2]) : 0
    }
    // Une prime peut être partagée : « A wins €3.75 and Héros wins €3.75 for eliminating B ». Le héros est en tête ou après « and ».
    const share = new RegExp(`(?:^| and )${hero} wins €([\\d.]+)(?: and |$)`)
    for (const line of summary.split('\n')) {
      if (!line.includes(' for eliminating ')) continue
      const won = line.slice(0, line.indexOf(' for eliminating ')).match(share)
      if (won) bountiesWon += parseFloat(won[1])
    }
  }

  return {
    gameId, mode, playedAt, seats, heroName, placement, prizeWon,
    handId: headerField(header, 'Hand ID'),
    gameName: headerField(header, 'Game Name') || (mode === 'spin' ? 'Spin & Rush' : 'Tournoi Betclic'),
    tournamentType: headerField(header, 'Tournament Type'),
    buyIn: parseFloat(headerField(header, 'Buy In')) || 0,
    prizePool: parseFloat(headerField(header, 'Prize pool')) || 0,
    bountiesWon: cents(bountiesWon),
    ...place,
    ...readPreflop(preflopActions(preflop, heroName), place.position),
  }
}

export function parseBetclicHands(text: string): BetclicHand[] {
  return normalizeNewlines(text).split(/^-{6,}$/m).map(parseHand).filter((hand): hand is BetclicHand => hand !== null)
}

export function betclicFormat(name: string, mode: 'spin' | 'tournament', tournamentType: string): TournamentFormat {
  if (mode === 'spin') return 'spin_rush'
  const type = tournamentType.toUpperCase()
  const upper = name.toUpperCase()
  if (type.includes('MKO') || type.includes('MYSTERY') || upper.includes('MYSTERY')) return 'mystery_ko'
  if (type.includes('KO') || type.includes('BOUNTY')) return 'ko'
  if (/\b(?:PKO|KO)\b/.test(upper) || upper.includes('BOUNTY') || upper.includes('PROGRESSIF')) return 'ko'
  return 'classic'
}

/** Regroupe toutes les mains par partie, même réparties sur plusieurs fichiers : un tournoi passe souvent minuit. */
export function buildBetclicTournaments(hands: readonly BetclicHand[]): Tournament[] {
  const games = new Map<string, BetclicHand[]>()
  const seen = new Set<string>()
  for (const hand of hands) {
    // Deux exports qui se chevauchent donnent deux fois la même main : une seule compte
    if (hand.handId) {
      const key = `${hand.gameId}:${hand.handId}`
      if (seen.has(key)) continue
      seen.add(key)
    }
    games.set(hand.gameId, [...(games.get(hand.gameId) ?? []), hand])
  }

  const tournaments: Tournament[] = []
  for (const [id, unsorted] of games) {
    const played = [...unsorted].sort((a, b) => a.playedAt.getTime() - b.playedAt.getTime())
    const first = played[0]
    const last = played[played.length - 1]
    // Une re-entry garde le même Game ID : chaque élimination du héros clôt une entrée, et des mains jouées
    // après la dernière élimination sont une entrée encore en cours. Le résultat est celui de la dernière élimination.
    const finishes = played.filter((hand) => hand.placement !== null)
    const lastFinish = finishes[finishes.length - 1]
    const stillPlaying = lastFinish !== undefined && last.playedAt.getTime() > lastFinish.playedAt.getTime() && last.handId !== lastFinish.handId
    const entries = Math.max(1, finishes.length + (stillPlaying ? 1 : 0))
    const result = stillPlaying ? undefined : lastFinish
    const prizeWon = cents(finishes.reduce((total, hand) => total + hand.prizeWon, 0))
    const bountiesWon = cents(played.reduce((total, hand) => total + hand.bountiesWon, 0))
    const buyInTotal = cents(first.buyIn * entries)
    const spin = first.mode === 'spin'
    tournaments.push({
      room: 'betclic', id,
      name: first.gameName,
      startedAt: first.playedAt,
      // Betclic répète le même buy-in (rake compris) dans chaque main et ne détaille ni le rake ni la part de primes
      buyIn: { prize: buyInTotal, bounty: 0, rake: 0, total: buyInTotal },
      placement: result?.placement ?? null,
      // La taille du field n'est connue qu'en Spin : c'est le nombre de sièges
      fieldSize: spin ? Math.max(...played.map((hand) => hand.seats), 2) : null,
      prizePool: first.prizePool,
      prizeWon, bountiesWon,
      netProfit: cents(prizeWon + bountiesWon - buyInTotal),
      durationSecs: Math.max(0, Math.round((last.playedAt.getTime() - first.playedAt.getTime()) / 1000)),
      format: betclicFormat(first.gameName, first.mode, first.tournamentType),
      speed: spin ? 'hyper' : /TURBO|HYPER/i.test(first.gameName) ? 'turbo' : 'normal',
      type: spin ? 'Spin & Rush' : first.tournamentType || 'tournament',
      heroName: played.find((hand) => hand.heroName)?.heroName ?? '',
      hands: played.length,
      ...aggregatePreflop(played),
      positions: aggregatePositions(played),
    })
  }
  return tournaments.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
}

import { test, expect } from '@playwright/test'
import {
  NO_FILTER, breakdown, byBuyIn, byMonth, byWeekday, computeBankroll, filterTournaments, finishes, fromRow, periodStart, profitCurve, recentResults, savePositionStats, splitNewAndKnown, sumPositionStats, summarize, swings, toPositionRows, toRow,
  type CashSession, type PositionCounts, type Played, type TournamentRow, type Transaction,
} from '../../lib/tracker/stats'
import type { Tournament } from '../../lib/tracker/types'

/* Calculs du tracker. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test tracker-stats --reporter=list */

const NOW = new Date('2026-11-12T10:00:00Z')
const played = (over: Partial<Played>): Played => ({
  key: `winamax:${over.id ?? 't'}`, id: 't', name: 'Monster Stack', room: 'winamax', date: '2026-11-10', buyIn: 10, placement: 50, fieldSize: 200,
  prizeWon: 0, bountiesWon: 0, profit: -10, durationSecs: 3600, hands: 100, vpipPct: 20, pfrPct: 15, threeBetPct: 5, format: 'classic', ...over,
})
const row = (over: Partial<TournamentRow>): TournamentRow => ({
  tournament_id: '42', tournament_name: 'Monster Stack', room: 'winamax', date: '2026-11-10', buy_in_prize: 9, buy_in_bounty: 0, buy_in_rake: 1, buy_in_total: 10,
  placement: 3, total_players: 240, prize_pool: 2000, prize_won: 120.5, bounties_won: 0, net_profit: 110.5, duration_secs: 4000, hands_played: 180,
  vpip_pct: 22.5, pfr_pct: 17, three_bet_pct: null, type: 'tournament', speed: 'normal', hero_name: 'Hero', ...over,
})
const session = (over: Partial<CashSession>): CashSession => ({ id: 's1', date: '2026-11-09', stakes: '25NL', variant: 'NLH', location: 'online', buy_in: 50, cash_out: 80, duration: 120, notes: null, ...over })
const transfer = (over: Partial<Transaction>): Transaction => ({ id: 'x1', date: '2026-11-01', type: 'deposit', amount: 100, notes: null, ...over })

test.describe('Tracker : lignes de la base', () => {
  test('une ligne devient un tournoi affichable, les montants en nombres', () => {
    // PostgREST renvoie les NUMERIC sous forme de texte
    const item = fromRow(row({ buy_in_total: '10.00' as unknown as number, net_profit: '110.50' as unknown as number }))
    expect(item).toMatchObject({ key: 'winamax:42', buyIn: 10, profit: 110.5, placement: 3, fieldSize: 240, format: 'classic', threeBetPct: null })
  })

  test('le format se relit : primes Winamax, type Betclic, Spin', () => {
    expect(fromRow(row({ buy_in_bounty: 4.5 })).format).toBe('ko')
    expect(fromRow(row({ tournament_name: 'CRYSTAL MYSTERY' })).format).toBe('mystery_ko')
    expect(fromRow(row({ room: 'betclic', type: 'SKO', tournament_name: 'KING' })).format).toBe('ko')
    expect(fromRow(row({ room: 'betclic', type: 'Spin & Rush', tournament_name: 'Spin & Rush 10€' })).format).toBe('spin_rush')
    expect(fromRow(row({ room: 'betclic', type: 'REGULAR', tournament_name: 'SPARRING' })).format).toBe('classic')
  })

  test('un classement ou un field à zéro veut dire inconnu', () => {
    expect(fromRow(row({ placement: 0, total_players: 0 }))).toMatchObject({ placement: null, fieldSize: null })
  })

  test('un tournoi lu dans un fichier s’enregistre puis se relit à l’identique', () => {
    const tournament: Tournament = {
      room: 'betclic', id: 'G1', name: 'SPARRING', startedAt: new Date('2026-07-01T23:50:00Z'), buyIn: { prize: 10, bounty: 0, rake: 0, total: 10 },
      placement: 9, fieldSize: null, prizePool: 500, prizeWon: 31.5, bountiesWon: 2.25, netProfit: 23.75, durationSecs: 500, format: 'ko', speed: 'normal', type: 'PKO',
      heroName: 'Hero', hands: 2, vpipPct: 50, pfrPct: 0, threeBetPct: null, positions: [],
    }
    const saved = toRow(tournament, 'user-1')
    expect(saved).toMatchObject({ user_id: 'user-1', tournament_id: 'G1', room: 'betclic', date: '2026-07-01', placement: 9, total_players: null, net_profit: 23.75 })
    expect(fromRow(saved)).toMatchObject({ key: 'betclic:G1', profit: 23.75, placement: 9, fieldSize: null, format: 'ko', vpipPct: 50 })
  })
})

test.describe('Tracker : filtres', () => {
  test('la période compte le jour d’aujourd’hui', () => {
    expect(periodStart('7d', NOW)).toBe('2026-11-06')
    expect(periodStart('30d', NOW)).toBe('2026-10-14')
    expect(periodStart('all', NOW)).toBeNull()
  })

  test('période, room, format et buy-in se combinent', () => {
    const list = [
      played({ id: 'a', date: '2026-11-12' }), played({ id: 'b', date: '2026-11-05' }), played({ id: 'c', room: 'betclic', key: 'betclic:c' }),
      played({ id: 'd', format: 'ko' }), played({ id: 'e', buyIn: 5 }), played({ id: 'f', buyIn: 50 }),
    ]
    const ids = (filter: Partial<typeof NO_FILTER>) => filterTournaments(list, { ...NO_FILTER, ...filter }, NOW).map((item) => item.id)
    expect(ids({})).toHaveLength(6)
    expect(ids({ period: '7d' })).not.toContain('b')
    expect(ids({ room: 'betclic' })).toEqual(['c'])
    expect(ids({ format: 'ko' })).toEqual(['d'])
    expect(ids({ band: 'low' })).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(ids({ band: 'micro' })).toEqual([])
    expect(ids({ band: 'high' })).toEqual(['f'])
  })
})

test.describe('Tracker : résumé', () => {
  test('aucun tournoi : des zéros et des « inconnu », jamais de division par zéro', () => {
    expect(summarize([])).toMatchObject({ count: 0, profit: 0, buyIns: 0, roi: null, itm: null, averageBuyIn: null, hourly: null, vpipPct: null, bestProfit: null })
  })

  test('profit, ROI, places payées, buy-in moyen, gain horaire', () => {
    const summary = summarize([
      played({ id: 'a', buyIn: 10, profit: 40, prizeWon: 50, durationSecs: 7200 }),
      played({ id: 'b', buyIn: 10, profit: -10 }),
      played({ id: 'c', buyIn: 20, profit: -20 }),
      played({ id: 'd', buyIn: 10, profit: -10 }),
    ])
    expect(summary).toMatchObject({ count: 4, profit: 0, buyIns: 50, roi: 0, finished: 4, cashed: 1, itm: 25, averageBuyIn: 12.5, bestProfit: 40 })
    expect(summary.hours).toBe(5)
    expect(summary.hourly).toBe(0)
  })

  test('un tournoi sans résultat ne compte pas dans les places payées', () => {
    const summary = summarize([played({ prizeWon: 30, profit: 20 }), played({ id: 'x', placement: null })])
    expect(summary).toMatchObject({ count: 2, finished: 1, cashed: 1, itm: 100 })
  })

  test('une prime seule n’est pas une place payée', () => {
    expect(summarize([played({ bountiesWon: 15, profit: 5, prizeWon: 0 })])).toMatchObject({ cashed: 0, itm: 0 })
  })

  test('les pourcentages de jeu sont pondérés par le nombre de mains', () => {
    const summary = summarize([played({ hands: 300, vpipPct: 20 }), played({ id: 'spin', hands: 100, vpipPct: 40 }), played({ id: 'vide', hands: 0, vpipPct: null })])
    expect(summary.vpipPct).toBe(25)
    expect(summary.hands).toBe(400)
  })

  test('le détail par room et par format, sans ligne vide', () => {
    const lines = breakdown([played({ id: 'a' }), played({ id: 'b', format: 'ko' }), played({ id: 'c', room: 'betclic', key: 'betclic:c', format: 'spin_rush' })])
    expect(lines.map((line) => `${line.room}/${line.format}/${line.summary.count}`)).toEqual(['winamax/total/2', 'winamax/classic/1', 'winamax/ko/1', 'betclic/total/1', 'betclic/spin_rush/1'])
  })
})

test.describe('Tracker : courbes et bankroll', () => {
  test('le profit se cumule jour par jour, dans l’ordre', () => {
    const curve = profitCurve([played({ date: '2026-11-10', profit: 30 }), played({ id: 'b', date: '2026-11-08', profit: -10 }), played({ id: 'c', date: '2026-11-10', profit: 5 })])
    expect(curve).toEqual([{ date: '2026-11-08', value: -10 }, { date: '2026-11-10', value: 25 }])
  })

  test('la bankroll : départ, tournois, cash, dépôts et retraits', () => {
    const bankroll = computeBankroll({
      initial: 500,
      tournaments: [played({ date: '2026-11-10', profit: 40 }), played({ id: 'b', date: '2026-11-11', profit: -10 })],
      sessions: [session({ date: '2026-11-09', buy_in: 50, cash_out: 80 })],
      transactions: [transfer({ date: '2026-11-01', amount: 100 }), transfer({ id: 'x2', date: '2026-11-11', type: 'withdrawal', amount: 60 })],
    })
    expect(bankroll).toMatchObject({ current: 600, initial: 500, tournaments: 30, cash: 30, transfers: 40, played: 60 })
    expect(bankroll.curve).toEqual([{ date: '2026-11-01', value: 600 }, { date: '2026-11-09', value: 630 }, { date: '2026-11-10', value: 670 }, { date: '2026-11-11', value: 600 }])
  })

  test('sans activité, la bankroll est celle du départ', () => {
    expect(computeBankroll({ initial: 250, tournaments: [], sessions: [], transactions: [] })).toMatchObject({ current: 250, played: 0, curve: [] })
  })

  test('les derniers résultats mêlent tournois et cash, du plus récent au plus ancien', () => {
    const results = recentResults([played({ id: 'a', date: '2026-11-10' }), played({ id: 'b', date: '2026-11-12', profit: 25 })], [session({ date: '2026-11-11' })], 2)
    expect(results.map((result) => `${result.source}:${result.profit}`)).toEqual(['winamax:25', 'cash:30'])
  })

  test('un import distingue les nouveaux tournois de ceux déjà enregistrés', () => {
    const base = { name: 'X', startedAt: NOW, buyIn: { prize: 1, bounty: 0, rake: 0, total: 1 }, placement: 1, fieldSize: 3, prizePool: 0, prizeWon: 0, bountiesWon: 0, netProfit: 0, durationSecs: 0, format: 'classic', speed: '', type: '', heroName: '', hands: 0, vpipPct: null, pfrPct: null, threeBetPct: null } as const
    const imported: Tournament[] = [{ ...base, positions: [], room: 'winamax', id: 'a' }, { ...base, positions: [], room: 'winamax', id: 'new' }, { ...base, positions: [], room: 'betclic', id: 'a' }]
    const { fresh, already } = splitNewAndKnown(imported, [played({ id: 'a', key: 'winamax:a' })])
    expect(fresh.map((item) => `${item.room}:${item.id}`)).toEqual(['winamax:new', 'betclic:a'])
    expect(already).toHaveLength(1)
  })
})

test.describe('Tracker : genre de partie', () => {
  test('Tournois et Spins se séparent', () => {
    const list = [played({ id: 'mtt' }), played({ id: 'ko', format: 'ko' }), played({ id: 'spin', format: 'spin_rush' })]
    const ids = (game: 'all' | 'mtt' | 'spin') => filterTournaments(list, { ...NO_FILTER, game }, NOW).map((item) => item.id)
    expect(ids('all')).toEqual(['mtt', 'ko', 'spin'])
    expect(ids('mtt')).toEqual(['mtt', 'ko'])
    expect(ids('spin')).toEqual(['spin'])
  })
})

test.describe('Tracker : séries et classements', () => {
  const cash = (id: string, date: string, profit: number) => played({ id, date, profit, prizeWon: profit + 10 })
  const bust = (id: string, date: string) => played({ id, date, profit: -10 })

  test('rien à mesurer : des zéros et des « inconnu »', () => {
    expect(swings([])).toEqual({ longestDry: 0, currentDry: 0, longestCashing: 0, maxDrawdown: 0, currentDrawdown: 0, biggestWin: null, biggestLoss: null, averageProfit: null, deviation: null })
    expect(finishes([])).toMatchObject({ ranked: 0, wins: 0, averagePercentile: null })
  })

  test('les séries se lisent dans l’ordre des dates, quel que soit l’ordre reçu', () => {
    const result = swings([bust('e', '2026-11-05'), cash('a', '2026-11-01', 50), bust('b', '2026-11-02'), bust('c', '2026-11-03'), bust('d', '2026-11-04'), cash('f', '2026-11-06', 20), cash('g', '2026-11-07', 5), bust('h', '2026-11-08')])
    expect(result).toMatchObject({ longestDry: 4, currentDry: 1, longestCashing: 2, maxDrawdown: 40, currentDrawdown: 25, biggestWin: 50, biggestLoss: -10 })
    expect(result.averageProfit).toBe(3.13)
  })

  test('un tournoi sans résultat ne casse pas une série, mais compte dans la baisse', () => {
    const result = swings([bust('a', '2026-11-01'), played({ id: 'x', date: '2026-11-02', placement: null, profit: -5 }), bust('b', '2026-11-03')])
    expect(result).toMatchObject({ longestDry: 2, maxDrawdown: 25 })
  })

  test('victoires, podiums, haut du field et sorties précoces', () => {
    const result = finishes([
      played({ id: 'a', placement: 1, fieldSize: 200 }), played({ id: 'b', placement: 3, fieldSize: 100 }), played({ id: 'c', placement: 20, fieldSize: 200 }),
      played({ id: 'd', placement: 150, fieldSize: 200 }), played({ id: 'spin', placement: 2, fieldSize: 3 }), played({ id: 'inconnu', placement: 9, fieldSize: null }),
    ])
    expect(result).toMatchObject({ ranked: 5, wins: 1, podiums: 2, topTenth: 3, earlyExits: 2 })
    expect(result.averagePercentile).toBe(31)
  })

  test('par mois, du plus récent au plus ancien', () => {
    const slices = byMonth([played({ date: '2026-11-10', profit: 30 }), played({ id: 'b', date: '2026-10-02' }), played({ id: 'c', date: '2026-11-01' })])
    expect(slices.map((slice) => `${slice.key}:${slice.summary.count}:${slice.summary.profit}`)).toEqual(['2026-11:2:20', '2026-10:1:-10'])
    expect(slices[0].label).toBe('novembre 2026')
  })

  test('par tranche de buy-in et par jour de la semaine, sans ligne vide', () => {
    const list = [played({ buyIn: 2 }), played({ id: 'b', buyIn: 10, date: '2026-11-09' }), played({ id: 'c', buyIn: 10, date: '2026-11-15' })]
    expect(byBuyIn(list).map((slice) => `${slice.key}:${slice.summary.count}`)).toEqual(['micro:1', 'low:2'])
    // 9 novembre 2026 : lundi ; 10 : mardi ; 15 : dimanche
    expect(byWeekday(list).map((slice) => `${slice.label}:${slice.summary.count}`)).toEqual(['Lundi:1', 'Mardi:1', 'Dimanche:1'])
  })
})

test.describe('Tracker : stats par position à l’import', () => {
  const tournament: Tournament = {
    room: 'winamax', id: '77', name: 'MYSTERY KO', startedAt: new Date('2026-07-01T23:50:00Z'), buyIn: { prize: 4.5, bounty: 0, rake: 0.5, total: 5 },
    placement: null, fieldSize: null, prizePool: 0, prizeWon: 0, bountiesWon: 0, netProfit: -5, durationSecs: 0, format: 'mystery_ko', speed: '', type: 'tournament',
    heroName: 'Hero', hands: 3, vpipPct: null, pfrPct: null, threeBetPct: null,
    positions: [
      { position: 'BTN', tableSize: 'full', hands: 2, vpip: 1, pfr: 1, threebetOpp: 0, threebet: 0, stealOpp: 2, steal: 1 },
      { position: 'BB', tableSize: 'hu', hands: 1, vpip: 0, pfr: 0, threebetOpp: 1, threebet: 0, stealOpp: 0, steal: 0 },
    ],
  }
  type Call = { table: string; rows: unknown[]; onConflict: string }
  const store = (error: { code?: string; message: string } | null) => {
    const calls: Call[] = []
    return { calls, from: (table: string) => ({ upsert: async (rows: unknown[], options: { onConflict: string }) => { calls.push({ table, rows, onConflict: options.onConflict }); return { error } } }) }
  }

  test('une ligne par position et taille de table, avec room, format et jour du tournoi', () => {
    expect(toPositionRows(tournament, 'user-1')).toEqual([
      { user_id: 'user-1', tournament_id: '77', position: 'BTN', table_size: 'full', room: 'winamax', format: 'mystery_ko', played_on: '2026-07-01', hands: 2, vpip: 1, pfr: 1, threebet_opp: 0, threebet: 0, steal_opp: 2, steal: 1 },
      { user_id: 'user-1', tournament_id: '77', position: 'BB', table_size: 'hu', room: 'winamax', format: 'mystery_ko', played_on: '2026-07-01', hands: 1, vpip: 0, pfr: 0, threebet_opp: 1, threebet: 0, steal_opp: 0, steal: 0 },
    ])
  })

  test('enregistrement : un upsert sur la clé primaire, rien à envoyer sans mains', async () => {
    const fake = store(null)
    await savePositionStats(fake, [tournament, { ...tournament, id: '78', positions: [] }], 'user-1')
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]).toMatchObject({ table: 'tracker_position_stats', onConflict: 'user_id,tournament_id,position,table_size' })
    expect(fake.calls[0].rows).toHaveLength(2)
  })

  test('table pas encore créée : l’import continue, un journal est écrit, aucune erreur ne remonte', async () => {
    const fake = store({ code: 'PGRST205', message: "Could not find the table 'public.tracker_position_stats' in the schema cache" })
    const logged: unknown[] = []
    const original = console.warn
    console.warn = (...args: unknown[]) => { logged.push(args) }
    try {
      await expect(savePositionStats(fake, [tournament], 'user-1')).resolves.toBeUndefined()
    } finally { console.warn = original }
    expect(logged).toHaveLength(1)
  })

  test('une panne réseau ne fait pas échouer l’import', async () => {
    const broken = { from: () => ({ upsert: async () => { throw new Error('réseau coupé') } }) }
    const original = console.error
    console.error = () => {}
    try {
      await expect(savePositionStats(broken, [tournament], 'user-1')).resolves.toBeUndefined()
    } finally { console.error = original }
  })
})

test.describe('Tracker : somme des stats par position', () => {
  const counts = (over: Partial<PositionCounts>): PositionCounts => ({
    position: 'BTN', table_size: 'full', format: 'classic', played_on: '2026-11-10', hands: 10, vpip: 4, pfr: 3, threebet_opp: 2, threebet: 1, steal_opp: 5, steal: 2, ...over,
  })
  const ALL = { game: 'all', tableSize: 'all', period: 'all' } as const

  test('les compteurs s’additionnent par position, dans l’ordre de la table, avec un total', () => {
    const { lines, total } = sumPositionStats([
      counts({ position: 'BB', hands: 30, vpip: 9, pfr: 3, steal_opp: 0, steal: 0 }),
      counts({ hands: 10, vpip: 4, pfr: 3 }),
      counts({ hands: 30, vpip: 11, pfr: 9, threebet_opp: 4, threebet: 2, steal_opp: 15, steal: 8 }),
      counts({ position: 'UTG', hands: 20, vpip: 2, pfr: 2, threebet_opp: 0, threebet: 0, steal_opp: 0, steal: 0 }),
    ], ALL, NOW)
    expect(lines.map((line) => line.position)).toEqual(['UTG', 'BTN', 'BB'])
    expect(lines[1]).toMatchObject({ hands: 40, vpip: 15, pfr: 12, threebetOpp: 6, threebet: 3, stealOpp: 20, steal: 10, vpipPct: 37.5, pfrPct: 30, threeBetPct: 50, stealPct: 50 })
    expect(total).toMatchObject({ position: 'all', hands: 90, vpip: 26, pfr: 17, vpipPct: 28.9, pfrPct: 18.9 })
  })

  test('un dénominateur à zéro donne null, jamais 0 %', () => {
    const { lines, total } = sumPositionStats([counts({ position: 'UTG', threebet_opp: 0, threebet: 0, steal_opp: 0, steal: 0 })], ALL, NOW)
    expect(lines[0]).toMatchObject({ threeBetPct: null, stealPct: null, vpipPct: 40 })
    expect(sumPositionStats([], ALL, NOW)).toEqual({ lines: [], total: expect.objectContaining({ hands: 0, vpipPct: null, pfrPct: null, threeBetPct: null, stealPct: null }) })
    expect(total.stealPct).toBeNull()
  })

  test('filtres : genre de partie, taille de table, période', () => {
    const rows = [
      counts({ hands: 10 }),
      counts({ format: 'spin_rush', table_size: 'short', hands: 20 }),
      counts({ format: 'ko', table_size: 'hu', hands: 40, played_on: '2026-09-01' }),
    ]
    expect(sumPositionStats(rows, { ...ALL, game: 'spin' }, NOW).total.hands).toBe(20)
    expect(sumPositionStats(rows, { ...ALL, game: 'mtt' }, NOW).total.hands).toBe(50)
    expect(sumPositionStats(rows, { ...ALL, tableSize: 'hu' }, NOW).total.hands).toBe(40)
    expect(sumPositionStats(rows, { ...ALL, period: '30d' }, NOW).total.hands).toBe(30)
    expect(sumPositionStats(rows, { game: 'mtt', tableSize: 'full', period: '7d' }, NOW).total.hands).toBe(10)
  })
})

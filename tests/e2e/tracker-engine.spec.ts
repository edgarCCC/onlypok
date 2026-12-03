import { readFileSync } from 'fs'
import { resolve } from 'path'
import { test, expect } from '@playwright/test'
import { buildBetclicTournaments, parseBetclicHands } from '../../lib/tracker/betclic'
import { importFiles } from '../../lib/tracker/import'
import { aggregatePositions, heroPosition, readPreflop, type PreflopAction } from '../../lib/tracker/types'
import { buildWinamaxTournaments, parseWinamaxHands, parseWinamaxSummaries, winamaxFileKind, winamaxFormat } from '../../lib/tracker/winamax'

/* Moteur du tracker : lecture des fichiers Winamax et Betclic. Fichiers d'exemple écrits pour les tests, noms inventés.
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test tracker-engine --reporter=list */

const summary = (id: string, extra: string, name = 'Monster Stack', buyIn = '4.50€ + 0.50€') => `Winamax Poker - Tournament summary : ${name}(${id})
Player : Hero Test
Buy-In : ${buyIn}
Registered players : 240
Type : knockout
Speed : normal
Prizepool : 1080€
Tournament started 2026/07/01 19:00:00 UTC
You played 1h 12min 5s
${extra}
`
const hand = (id: string, n: number, time: string, preflop: string, name = 'Monster Stack', blinds = '(50/100/200)') => `Winamax Poker - Tournament "${name}" buyIn: 4.50€ + 0.50€ level: 2 - HandId: #123-${n}-999 - Holdem no limit ${blinds} - 2026/07/01 ${time} UTC
Table: '${name}(${id})#004' 6-max (real money) Seat #1 is the button
Seat 1: Hero Test (20000)
Seat 2: Vilain A (20000)
Seat 3: Vilain B (20000)
*** ANTE/BLINDS ***
Vilain A posts small blind 100
Vilain B posts big blind 200
Dealt to Hero Test [Ah Kh]
*** PRE-FLOP ***
${preflop}
*** SUMMARY ***
Total pot 500 | No rake`

const act = (hero: boolean, kind: PreflopAction['kind']): PreflopAction => ({ hero, kind })

test.describe('Tracker : avant le flop', () => {
  test('relancer en premier : VPIP et PFR, pas de sur-relance possible', () => {
    expect(readPreflop([act(true, 'raise'), act(false, 'fold')])).toEqual({ vpip: true, pfr: true, threeBetChance: false, threeBet: false, stealChance: false, steal: false })
  })
  test('relancer face à une relance : c’est une sur-relance', () => {
    expect(readPreflop([act(false, 'raise'), act(true, 'raise')])).toMatchObject({ pfr: true, threeBetChance: true, threeBet: true })
  })
  test('payer ou passer face à une relance : une occasion manquée, pas une sur-relance', () => {
    expect(readPreflop([act(false, 'raise'), act(true, 'call')])).toEqual({ vpip: true, pfr: false, threeBetChance: true, threeBet: false, stealChance: false, steal: false })
    expect(readPreflop([act(false, 'raise'), act(true, 'fold')])).toEqual({ vpip: false, pfr: false, threeBetChance: true, threeBet: false, stealChance: false, steal: false })
  })
  test('face à deux relances, ce n’est plus une occasion de sur-relance', () => {
    expect(readPreflop([act(false, 'raise'), act(false, 'raise'), act(true, 'raise')])).toMatchObject({ pfr: true, threeBetChance: false, threeBet: false })
  })
  test('payer puis relancer plus tard compte comme une relance avant le flop', () => {
    expect(readPreflop([act(true, 'call'), act(false, 'raise'), act(true, 'raise')])).toMatchObject({ vpip: true, pfr: true, threeBet: false })
  })
  test('checker en grosse blind : ni VPIP ni PFR', () => {
    expect(readPreflop([act(false, 'call'), act(true, 'check')])).toEqual({ vpip: false, pfr: false, threeBetChance: false, threeBet: false, stealChance: false, steal: false })
  })
})

test.describe('Tracker : Winamax', () => {
  test('reconnaît un résumé, un historique, et rien d’autre', () => {
    expect(winamaxFileKind(summary('1', 'You finished in 3rd place'))).toBe('summary')
    expect(winamaxFileKind(hand('1', 1, '19:01:00', 'Hero Test folds'))).toBe('history')
    expect(winamaxFileKind('une liste de courses')).toBe('unknown')
  })

  test('un résumé simple : buy-in, classement, gain, durée, date UTC', () => {
    const [entry] = parseWinamaxSummaries(summary('42', 'You finished in 3rd place\nYou won 120.50€'))
    expect(entry).toMatchObject({ id: '42', name: 'Monster Stack', heroName: 'Hero Test', placement: 3, fieldSize: 240, prizePool: 1080, prizeWon: 120.5, bountiesWon: 0, durationSecs: 4325 })
    expect(entry.buyIn).toEqual({ prize: 4.5, bounty: 0, rake: 0.5, total: 5 })
    expect(entry.startedAt?.toISOString()).toBe('2026-07-01T19:00:00.000Z')
  })

  test('l’en-tête peut porter un suffixe après l’identifiant', () => {
    const text = summary('43', 'You finished in 70th place').replace('(43)', '(43) - Late Registration')
    expect(parseWinamaxSummaries(text)[0]).toMatchObject({ id: '43', name: 'Monster Stack', placement: 70 })
  })

  test('les trois écritures des gains, et le ticket qui ne compte pas', () => {
    const won = (line: string) => { const [entry] = parseWinamaxSummaries(summary('1', line)); return [entry.prizeWon, entry.bountiesWon] }
    expect(won('You won 9.58€')).toEqual([9.58, 0])
    expect(won('You won 9.58€ + Bounty 4€')).toEqual([9.58, 4])
    expect(won('You won Bounty 2.50€')).toEqual([0, 2.5])
    expect(won('You won 33.83€ + Ticket 125€ + Bounty 7.79€')).toEqual([33.83, 7.79])
  })

  test('rebuys et add-ons s’ajoutent au buy-in', () => {
    const [entry] = parseWinamaxSummaries(summary('5', 'Rebuy cost : 4.50€ + 0.50€\nAddon cost : 4.50€ + 0.50€\nYour rebuys : 2\nYour addons : 1\nYou finished in 40th place', 'W SERIES - REBUY'))
    expect(entry.buyIn).toEqual({ prize: 18, bounty: 0, rake: 2, total: 20 })
    const [none] = parseWinamaxSummaries(summary('6', 'Rebuy cost : 4.50€ + 0.50€\nYour rebuys : 0\nYour addons : 0', 'W SERIES - REBUY'))
    expect(none.buyIn.total).toBe(5)
  })

  test('le résumé en français, avec des virgules', () => {
    const text = `Winamax Poker - Résumé de tournoi : Freeroll(77)
Joueur : Hero Test
Buy-in : 1,80€ + 0,20€
Joueurs inscrits : 90
Vitesse : turbo
Tournoi commencé le 2026/04/01 10:30:00 UTC
Vous avez joué 47min 29s
Vous avez terminé à la 5ème place
Vous avez remporté 12,40€`
    const [entry] = parseWinamaxSummaries(text)
    expect(entry).toMatchObject({ id: '77', placement: 5, fieldSize: 90, prizeWon: 12.4, speed: 'turbo', durationSecs: 2849 })
    expect(entry.buyIn.total).toBe(2)
  })

  test('un buy-in à primes : trois parts', () => {
    const [entry] = parseWinamaxSummaries(summary('5', 'You finished in 9th place', 'MYSTERY KO', '3€ + 1.50€ + 0.50€'))
    expect(entry.buyIn).toEqual({ prize: 3, bounty: 1.5, rake: 0.5, total: 5 })
  })

  test('les mains : tournoi, héros, date, et les blinds à deux ou trois nombres', () => {
    const text = [hand('42', 1, '19:01:00', 'Hero Test raises 300 to 500\nVilain A folds'), hand('42', 2, '19:02:00', 'Hero Test folds', 'Monster Stack', '(10/20)')].join('\n\n\n')
    const hands = parseWinamaxHands(text.replace(/\n/g, '\r\n'))
    expect(hands).toHaveLength(2)
    expect(hands[0]).toMatchObject({ tournamentId: '42', heroName: 'Hero Test', buyInTotal: 5, vpip: true, pfr: true })
    expect(hands[1]).toMatchObject({ vpip: false, pfr: false })
    expect(hands[0].playedAt.toISOString()).toBe('2026-07-01T19:01:00.000Z')
  })

  test('résumé et mains réunis : le profit vient du résumé, les statistiques des mains', () => {
    const entries = parseWinamaxSummaries(summary('42', 'You finished in 3rd place\nYou won 120.50€'))
    const hands = parseWinamaxHands([hand('42', 1, '19:01:00', 'Hero Test raises 300 to 500'), hand('42', 2, '19:02:00', 'Hero Test folds')].join('\n\n'))
    const [tournament] = buildWinamaxTournaments(entries, hands)
    expect(tournament).toMatchObject({ room: 'winamax', id: '42', placement: 3, netProfit: 115.5, hands: 2, vpipPct: 50, pfrPct: 50, threeBetPct: null, format: 'classic' })
  })

  test('un re-entry : les buy-ins et les primes s’additionnent, le classement est celui de la dernière entrée', () => {
    const entries = parseWinamaxSummaries(summary('9', 'You finished in 180th place\nYou won Bounty 2€', 'KO', '4€ + 5€ + 1€') + summary('9', 'You finished in 12th place\nYou won 30€ + Bounty 6€', 'KO', '4€ + 5€ + 1€'))
    const [tournament] = buildWinamaxTournaments(entries, [])
    expect(tournament.buyIn.total).toBe(20)
    expect(tournament).toMatchObject({ placement: 12, prizeWon: 30, bountiesWon: 8, netProfit: 18, durationSecs: 8650, format: 'ko' })
  })

  test('des mains sans résumé : le résultat reste inconnu, rien n’est inventé', () => {
    const [tournament] = buildWinamaxTournaments([], parseWinamaxHands(hand('50', 1, '19:01:00', 'Hero Test folds')))
    expect(tournament).toMatchObject({ id: '50', placement: null, fieldSize: null, prizeWon: 0, hands: 1 })
    expect(tournament.buyIn.total).toBe(5)
  })

  test('le format se lit dans le nom, sinon dans la part de primes', () => {
    expect(winamaxFormat('CRYSTAL MYSTERY', 0)).toBe('mystery_ko')
    expect(winamaxFormat('TRIDENT SPACE KO', 2)).toBe('space_ko')
    expect(winamaxFormat('Expresso Nitro', 0)).toBe('spin_rush')
    expect(winamaxFormat('GUERILLA', 2.5)).toBe('ko')
    expect(winamaxFormat('Monster Stack', 0)).toBe('classic')
  })
})

const betclic = ({ id = 'G1', mode = 'Spin', time = '11:39:13', seats, preflop = '', summaryLines = '', type = '', name = 'Spin & Rush 10€', buyIn = '10.00' }: { id?: string; mode?: string; time?: string; seats: string; preflop?: string; summaryLines?: string; type?: string; name?: string; buyIn?: string }) => `*** HEADER ***
Site: Betclic.fr
Game Mode: ${mode}
${type ? `Tournament Type: ${type}\n` : ''}Game Name: ${name}
Game ID: ${id}
Prize pool: 20.00€
Buy In: ${buyIn}€
Hand ID: H-${time}
Date & Time: 2026-07-01 ${time} (UTC)
Blinds: 40/80
*** PLAYERS ***
${seats}
*** HOLE CARDS ***
Hero_Test: [As 7c]
*** PRE-FLOP ***
${preflop}
*** SUMMARY ***
${summaryLines}`
const SPIN_SEATS = 'Seat 1: Hero_Test (740) [BB Hero]\nSeat 3: Vilain_A (760) [BTN SB]'
const MTT_SEATS = 'Seat 2: Vilain_A (150000, €5.00 bounty)\nSeat 5: Hero_Test (159747, €6.00 bounty) [SB Hero]'

test.describe('Tracker : Betclic', () => {
  test('un Spin : héros, classement, gain, statistiques', () => {
    const [played] = parseBetclicHands(betclic({ seats: SPIN_SEATS, preflop: '11:39:13 - Vilain_A: Posts SB 40\n11:39:13 - Hero_Test: Posts BB 80\n11:39:15 - Vilain_A: Raises to 240\n11:39:16 - Hero_Test: Raises to 740 and is all-in', summaryLines: 'Hero_Test finished 1st and wins 20.00 EUR\nVilain_A finished 2nd' }))
    expect(played).toMatchObject({ gameId: 'G1', mode: 'spin', heroName: 'Hero_Test', seats: 2, placement: 1, prizeWon: 20, buyIn: 10, vpip: true, pfr: true, threeBetChance: true, threeBet: true })
  })

  test('les blinds postées ne comptent pas comme une action', () => {
    const [played] = parseBetclicHands(betclic({ seats: SPIN_SEATS, preflop: '11:39:13 - Vilain_A: Posts SB 40\n11:39:13 - Hero_Test: Posts BB 80\n11:39:15 - Vilain_A: Folds' }))
    expect(played).toMatchObject({ vpip: false, pfr: false, threeBetChance: false })
  })

  test('en tournoi : sièges avec prime, sièges sans crochets, primes gagnées', () => {
    const [played] = parseBetclicHands(betclic({ mode: 'Tournament', type: 'SKO', name: 'KING KO', seats: MTT_SEATS, summaryLines: 'Hero_Test wins €2.50 for eliminating Vilain_A (x0.4), Hero_Test own bounty increases from €6.00 to €8.50' }))
    expect(played).toMatchObject({ mode: 'tournament', tournamentType: 'SKO', heroName: 'Hero_Test', seats: 2, bountiesWon: 2.5, placement: null })
  })

  test('une prime partagée compte la part du héros, qu’il soit cité en premier ou en second', () => {
    const shared = (line: string) => parseBetclicHands(betclic({ mode: 'Tournament', seats: MTT_SEATS, summaryLines: line }))[0].bountiesWon
    expect(shared('Vilain_A wins €3.75 and Hero_Test wins €3.75 for eliminating Vilain_C (x3), Vilain_A own bounty increases from €5.00 to €8.75')).toBe(3.75)
    expect(shared('Hero_Test wins €0.63 and Vilain_A wins €0.63 for eliminating Vilain_C (x1), Hero_Test own bounty increases from €5.00 to €5.62')).toBe(0.63)
  })

  test('la prime qu’un autre gagne en éliminant le héros ne lui revient pas', () => {
    const [played] = parseBetclicHands(betclic({ mode: 'Tournament', seats: MTT_SEATS, summaryLines: 'Vilain_A wins €3.00 for eliminating Hero_Test (x0.4), Vilain_A own bounty increases from €10.00 to €13.00\nHero_Test finished 52th' }))
    expect(played).toMatchObject({ bountiesWon: 0, placement: 52, prizeWon: 0 })
  })

  test('le cash n’est pas suivi ici', () => {
    expect(parseBetclicHands(betclic({ mode: 'Cash', seats: SPIN_SEATS }))).toEqual([])
  })

  test('un tournoi réparti sur plusieurs mains et plusieurs fichiers', () => {
    const first = betclic({ id: 'T9', mode: 'Tournament', type: 'PKO', name: 'SPARRING', time: '23:50:00', seats: MTT_SEATS, summaryLines: 'Hero_Test wins €1.00 for eliminating Vilain_A (x0.4)' })
    const second = betclic({ id: 'T9', mode: 'Tournament', type: 'PKO', name: 'SPARRING', time: '23:58:20', seats: MTT_SEATS, summaryLines: 'Hero_Test wins €1.25 for eliminating Vilain_B (x0.4)\nHero_Test finished 9th and wins 31.50 EUR' })
    const [tournament] = buildBetclicTournaments([...parseBetclicHands(second), ...parseBetclicHands(first)])
    expect(tournament).toMatchObject({ room: 'betclic', id: 'T9', name: 'SPARRING', placement: 9, fieldSize: null, prizeWon: 31.5, bountiesWon: 2.25, netProfit: 23.75, durationSecs: 500, format: 'ko', hands: 2, type: 'PKO' })
  })

  test('en Spin, la taille du field est le nombre de sièges', () => {
    const [tournament] = buildBetclicTournaments(parseBetclicHands(betclic({ seats: `${SPIN_SEATS}\nSeat 2: Vilain_B (500) [BTN]`, summaryLines: 'Hero_Test finished 3rd' })))
    expect(tournament).toMatchObject({ format: 'spin_rush', fieldSize: 3, placement: 3, netProfit: -10, speed: 'hyper' })
  })

  test('une re-entry (même Game ID, deux éliminations) compte deux buy-ins', () => {
    const mtt = (time: string, summaryLines: string) => betclic({ id: 'RE1', mode: 'Tournament', type: 'REGULAR', name: 'MINI BANGER', buyIn: '5.00', time, seats: MTT_SEATS, summaryLines })
    const [tournament] = buildBetclicTournaments(parseBetclicHands([mtt('18:43:38', 'Hero_Test finished 149th'), mtt('20:10:00', ''), mtt('22:31:42', 'Hero_Test finished 1st and wins 162.44 EUR')].join('\n------------\n')))
    expect(tournament).toMatchObject({ placement: 1, prizeWon: 162.44, buyIn: { total: 10 }, netProfit: 152.44 })
  })

  test('une même main présente dans deux exports ne compte qu’une fois', () => {
    const one = betclic({ id: 'DUP', mode: 'Tournament', time: '21:00:00', seats: MTT_SEATS, summaryLines: 'Hero_Test finished 40th' })
    const [tournament] = buildBetclicTournaments([...parseBetclicHands(one), ...parseBetclicHands(one)])
    expect(tournament).toMatchObject({ hands: 1, buyIn: { total: 10 }, netProfit: -10 })
  })

  test('des mains après la dernière élimination : entrée en cours, résultat inconnu', () => {
    const mtt = (time: string, summaryLines: string) => betclic({ id: 'RE2', mode: 'Tournament', buyIn: '5.00', time, seats: MTT_SEATS, summaryLines })
    const [tournament] = buildBetclicTournaments(parseBetclicHands([mtt('18:00:00', 'Hero_Test finished 300th'), mtt('19:00:00', '')].join('\n------------\n')))
    expect(tournament).toMatchObject({ placement: null, buyIn: { total: 10 } })
  })
})

test.describe('Tracker : import', () => {
  test('des fichiers mélangés : chaque room est lue, le reste est signalé', () => {
    const { tournaments, report } = importFiles([
      { name: 'resume.txt', text: summary('42', 'You finished in 3rd place\nYou won 120.50€') },
      { name: 'mains.txt', text: hand('42', 1, '19:01:00', 'Hero Test folds') },
      { name: 'betclic.txt', text: [betclic({ seats: SPIN_SEATS, summaryLines: 'Hero_Test finished 2nd' }), betclic({ id: 'G2', time: '12:00:00', seats: SPIN_SEATS })].join('\n\n------------\n\n') },
      { name: 'vacances.txt', text: 'Liste de courses' },
      { name: 'cash.txt', text: betclic({ mode: 'Cash', seats: SPIN_SEATS }) },
    ])
    expect(tournaments.map((tournament) => `${tournament.room}:${tournament.id}`)).toEqual(['winamax:42', 'betclic:G2', 'betclic:G1'])
    expect(report.filesRead).toBe(3)
    expect(report.skipped).toEqual([{ name: 'vacances.txt', reason: 'unknown_format' }, { name: 'cash.txt', reason: 'empty' }])
    expect(report.withoutResult).toBe(1)
  })

  test('aucun fichier : aucun tournoi, aucun plantage', () => {
    expect(importFiles([])).toEqual({ tournaments: [], report: { filesRead: 0, skipped: [], withoutResult: 0 } })
  })
})

test.describe('Tracker : position du héros', () => {
  // Sièges servis, siège du héros, siège de la grosse blind, petite blind postée
  const at = (seats: number[], hero: number, bb: number, sb = true) => heroPosition(seats, hero, bb, sb)

  test('tête-à-tête : le bouton poste la petite blind, l’autre est BB', () => {
    expect(at([1, 4], 1, 4)).toEqual({ position: 'BTN', tableSize: 'hu' })
    expect(at([1, 4], 4, 4)).toEqual({ position: 'BB', tableSize: 'hu' })
  })
  test('à 3 : BTN, SB, BB', () => {
    expect([1, 2, 3].map((hero) => at([1, 2, 3], hero, 1)?.position)).toEqual(['BB', 'BTN', 'SB'])
    expect(at([1, 2, 3], 2, 1)?.tableSize).toBe('short')
  })
  test('à 4, 5 et 6 : CO, puis MP, puis UTG s’ajoutent avant le bouton', () => {
    expect([1, 2, 3, 4].map((hero) => at([1, 2, 3, 4], hero, 4)?.position)).toEqual(['CO', 'BTN', 'SB', 'BB'])
    expect(at([1, 2, 3, 4, 5], 1, 5)).toEqual({ position: 'MP', tableSize: 'short' })
    expect(at([1, 2, 3, 4, 5, 6], 1, 6)).toEqual({ position: 'UTG', tableSize: 'full' })
  })
  test('à 9 : les sièges en plus sont comptés en UTG', () => {
    const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    expect(nine.map((hero) => at(nine, hero, 9)?.position)).toEqual(['UTG', 'UTG', 'UTG', 'UTG', 'MP', 'CO', 'BTN', 'SB', 'BB'])
  })
  test('l’ordre de la table tourne : la BB au siège 2, le siège 9 est juste avant la SB', () => {
    expect(at([1, 2, 3, 4, 5, 6, 7, 8, 9], 9, 2)?.position).toBe('BTN')
  })
  test('bouton mort : le siège vide est ignoré, le joueur avant la SB est le bouton', () => {
    // Bouton annoncé au siège 5, vide ; SB au 6, BB au 1
    expect([2, 3, 4, 6].map((hero) => at([1, 2, 3, 4, 6], hero, 1)?.position)).toEqual(['MP', 'CO', 'BTN', 'SB'])
  })
  test('petite blind absente : le joueur juste avant la BB est le bouton', () => {
    expect([1, 2, 3].map((hero) => at([1, 2, 3, 5, 6], hero, 5, false)?.position)).toEqual(['MP', 'CO', 'BTN'])
  })
  test('héros ou grosse blind introuvable : position inconnue', () => {
    expect(at([1, 2, 3], 4, 1)).toBeNull()
    expect(at([1, 2, 3], 1, 7)).toBeNull()
  })
})

test.describe('Tracker : vol des blinds', () => {
  test('relancer en premier du CO, du BTN ou de la SB : un vol', () => {
    for (const position of ['CO', 'BTN', 'SB'] as const) {
      expect(readPreflop([act(false, 'fold'), act(true, 'raise')], position)).toMatchObject({ stealChance: true, steal: true })
    }
  })
  test('passer quand personne n’est entré : une occasion de vol manquée', () => {
    expect(readPreflop([act(false, 'fold'), act(true, 'fold')], 'BTN')).toMatchObject({ stealChance: true, steal: false })
  })
  test('un limp ou une relance avant le héros : plus d’occasion de vol', () => {
    expect(readPreflop([act(false, 'call'), act(true, 'raise')], 'BTN')).toMatchObject({ stealChance: false, steal: false })
    expect(readPreflop([act(false, 'raise'), act(true, 'raise')], 'SB')).toMatchObject({ stealChance: false, steal: false, threeBet: true })
  })
  test('ailleurs qu’au CO, au BTN ou à la SB, ou sans position : jamais de vol', () => {
    expect(readPreflop([act(true, 'raise')], 'MP')).toMatchObject({ stealChance: false, steal: false })
    expect(readPreflop([act(true, 'raise')])).toMatchObject({ stealChance: false, steal: false })
  })
})

/* Extraits réels anonymisés (pseudos, identifiants, dates et buy-ins remplacés ; la suite des actions est d'origine). */
const fixture = (name: string) => readFileSync(resolve('tests/fixtures/tracker', name), 'utf8')
type Counted = { position: string | null; tableSize: string | null; vpip: boolean; pfr: boolean; threeBetChance: boolean; threeBet: boolean; stealChance: boolean; steal: boolean }
const brief = (hand: Counted) => [hand.position, hand.tableSize, ...(['vpip', 'pfr', 'threeBetChance', 'threeBet', 'stealChance', 'steal'] as const).filter((key) => hand[key])].join(' ')

test.describe('Tracker : positions sur des mains réelles', () => {
  test('Winamax : tête-à-tête, 3, 6 et 9 joueurs, bouton mort, SB absente, joueur assis mais pas servi', () => {
    expect(parseWinamaxHands(fixture('winamax-positions.txt')).map(brief)).toEqual([
      'BB hu', // tête-à-tête, check en BB
      'BTN short stealChance', // Expresso à 3 : passe en premier, occasion de vol manquée
      'BTN short threeBetChance', // annoncé 6-max, mais le siège 2 n'est pas servi (ni ante ni action) : 5 joueurs
      'BTN full vpip pfr stealChance steal', // vol du bouton
      'BTN full vpip pfr threeBetChance threeBet', // sur-relance du bouton
      'BTN full threeBetChance', // 9 joueurs, bouton au siège 9
      'BB short vpip threeBetChance', // bouton mort (siège 5 vide)
      'MP short', // petite blind absente
    ])
  })

  test('Betclic : tête-à-tête, Spin à 3, 6 et 8 joueurs, vol de la SB', () => {
    expect(parseBetclicHands(fixture('betclic-positions.txt')).map(brief)).toEqual([
      'BB hu vpip threeBetChance', // [BTN SB] en face
      'BB short vpip threeBetChance',
      'UTG full',
      'SB short vpip pfr stealChance steal',
      'MP full threeBetChance', // 8 joueurs
    ])
  })

  test('les mains se regroupent par position et taille de table', () => {
    const rows = aggregatePositions(parseWinamaxHands(fixture('winamax-positions.txt')))
    expect(rows).toContainEqual({ position: 'BTN', tableSize: 'full', hands: 3, vpip: 2, pfr: 2, threebetOpp: 2, threebet: 1, stealOpp: 1, steal: 1 })
    expect(rows).toContainEqual({ position: 'BTN', tableSize: 'short', hands: 2, vpip: 0, pfr: 0, threebetOpp: 1, threebet: 0, stealOpp: 1, steal: 0 })
    expect(rows.reduce((total, row) => total + row.hands, 0)).toBe(8)
  })

  test('une main sans position reconnue compte dans le tournoi, pas dans les positions', () => {
    const text = hand('42', 1, '19:01:00', 'Hero Test folds').replace('Vilain B posts big blind 200', 'Vilain B posts ante 200')
    const [tournament] = buildWinamaxTournaments([], parseWinamaxHands(text))
    expect(tournament).toMatchObject({ hands: 1, positions: [] })
  })

  test('chaque tournoi porte ses lignes par position', () => {
    const [tournament] = buildBetclicTournaments(parseBetclicHands(fixture('betclic-positions.txt')).filter((played) => played.gameId === 'FIXTURE-GAME-4'))
    expect(tournament.positions).toEqual([{ position: 'SB', tableSize: 'short', hands: 1, vpip: 1, pfr: 1, threebetOpp: 0, threebet: 0, stealOpp: 1, steal: 1 }])
  })
})

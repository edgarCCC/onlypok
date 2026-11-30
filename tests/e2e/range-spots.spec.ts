import { test, expect } from '@playwright/test'
import data from '../../lib/ranges/spots-data'
import { ALL_169 } from '../../lib/ranges/gto'
import { DEPTHS, SPOT_KINDS, actionText, betText, heroesOf, mainAction, parseSpots, pathOf, playedCombos, potOf, readLine, readToken, resolveSpot, sceneLabel, seatsOf, spotFamily, spotsFor, storyOf } from '../../lib/ranges/spots'
import { whereOf } from '../../components/trainer/spot-drill'

/* Spots préflop du trainer. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test range-spots --reporter=list */

const spots = parseSpots(data)
const find = (depth: number, hero: string, kind: string, scene: string) => spots.find((spot) => spot.id === `${depth}|${hero}|${kind}|${scene}`)!

test.describe('Spots préflop', () => {
  test('les 532 spots se lisent, 38 par profondeur, sans doublon', () => {
    expect(spots).toHaveLength(532)
    expect(new Set(spots.map((spot) => spot.id)).size).toBe(532)
    for (const depth of DEPTHS) expect(spots.filter((spot) => spot.depth === depth)).toHaveLength(38)
  })

  test('chaque main présente se joue d’une seule façon ou moitié-moitié', () => {
    const wrong: string[] = []
    for (const spot of spots) {
      for (const hand of ALL_169) {
        const mix = spot.hands[hand]
        if (!mix.length) continue
        const ok = mix.length <= 2 && mix.every((part) => part.pct === 100 / mix.length && spot.actions[part.action] !== undefined)
          && new Set(mix.map((part) => part.action)).size === mix.length
        if (!ok) wrong.push(`${spot.id} ${hand}`)
      }
    }
    expect(wrong).toEqual([])
  })

  test('une action listée est jouée par au moins une main', () => {
    const idle = spots.filter((spot) => spot.actions.some((_, index) => !Object.values(spot.hands).some((mix) => mix.some((part) => part.action === index))))
    expect(idle.map((spot) => spot.id)).toEqual([])
  })

  test('un jeton pur, moitié-moitié ou absent', () => {
    expect(readToken('b')).toEqual([{ action: 1, pct: 100 }])
    expect(readToken('ca')).toEqual([{ action: 2, pct: 50 }, { action: 0, pct: 50 }])
    expect(readToken('-')).toEqual([])
  })

  test('le déroulé donne la phrase du coup, le pot et l’état des six places', () => {
    const open = find(100, 'CO', 'open', 'open')
    expect(storyOf(open)).toBe('Tout le monde a passé. À toi.')
    expect(potOf(open)).toBe(1.5)
    expect(seatsOf(open).map((seat) => `${seat.seat}:${seat.state}`)).toEqual(['LJ:out', 'HJ:out', 'CO:hero', 'BTN:wait', 'SB:wait', 'BB:wait'])

    const facing = find(100, 'SB', 'vsOpen', 'CO')
    expect(storyOf(facing)).toBe('Le cut-off open à 2,5 bb. À toi.')
    expect(potOf(facing)).toBe(4)
    expect(seatsOf(facing).map((seat) => seat.state)).toEqual(['out', 'out', 'in', 'out', 'hero', 'wait'])

    const threeBet = find(100, 'CO', 'vs3bet', 'BTN')
    expect(storyOf(threeBet)).toBe('Tu open à 2,5 bb, le bouton 3-bet à 7,5 bb. À toi.')
    expect(potOf(threeBet)).toBe(11.5)
    expect(seatsOf(threeBet).map((seat) => seat.state)).toEqual(['out', 'out', 'hero', 'in', 'out', 'out'])

    expect(storyOf(find(20, 'BTN', 'vs3bet', 'BB'))).toBe('Tu open à 2 bb, la big blind part à tapis. À toi.')
    expect(potOf(find(20, 'BTN', 'vs3bet', 'BB'))).toBe(22.5)
    expect(storyOf(find(100, 'BB', 'blinds', 'limp-raise-3bet'))).toBe('La small blind complète, tu relances à 3,5 bb, la small blind 3-bet à 13 bb. À toi.')
    expect(potOf(find(100, 'BB', 'blinds', 'limp-raise-3bet'))).toBe(16.5)
    expect(potOf(find(100, 'BB', 'blinds', 'limp'))).toBe(2)
  })

  test('chaque place a devant elle ce qu’elle a mis : sa mise, ou sa blinde posée', () => {
    const chips = (depth: number, hero: string, kind: string, scene: string) =>
      seatsOf(find(depth, hero, kind, scene)).flatMap((seat) => (seat.bet ? [`${seat.seat}:${betText(seat.bet)}:${seat.bet.family ?? 'blinde'}`] : []))

    // Avant toute action, seules les blindes sont posées : ce sont elles qui font le pot de 1,5 bb.
    expect(chips(100, 'CO', 'open', 'open')).toEqual(['SB:0,5 bb:blinde', 'BB:1 bb:blinde'])
    // La première relance du coup est un open, pas un raise.
    expect(chips(100, 'SB', 'vsOpen', 'CO')).toEqual(['CO:Open 2,5 bb:raise', 'SB:0,5 bb:blinde', 'BB:1 bb:blinde'])
    // Face à un 3-bet, l'open du héros reste devant lui : c'est lui qui explique le pot.
    expect(chips(100, 'CO', 'vs3bet', 'BTN')).toEqual(['CO:Open 2,5 bb:raise', 'BTN:3-bet 7,5 bb:threebet', 'SB:0,5 bb:blinde', 'BB:1 bb:blinde'])
    expect(chips(20, 'BTN', 'vs3bet', 'BB')).toEqual(['BTN:Open 2 bb:raise', 'SB:0,5 bb:blinde', 'BB:Tapis:allin'])
    // Une place qui a parlé deux fois ne garde que sa dernière mise ; une relance après un limp reste un raise.
    expect(chips(100, 'BB', 'blinds', 'limp-raise-3bet')).toEqual(['SB:3-bet 13 bb:threebet', 'BB:Raise 3,5 bb:raise'])
    expect(chips(100, 'BB', 'blinds', 'limp')).toEqual(['SB:Limp 1 bb:limp', 'BB:1 bb:blinde'])

    // Le héros reste le héros, sa mise s'ajoute.
    expect(seatsOf(find(100, 'CO', 'vs3bet', 'BTN')).find((seat) => seat.state === 'hero')).toMatchObject({ seat: 'CO', bet: { verb: 'Open', amount: '2,5 bb', family: 'raise' } })
    // Ce qui est posé sur la table fait le pot, dans les 532 spots.
    const wrong = spots.filter((spot) => Math.round(seatsOf(spot).reduce((sum, seat) => sum + (seat.bet?.size ?? 0), 0) * 100) / 100 !== potOf(spot))
    expect(wrong.map((spot) => spot.id)).toEqual([])
  })

  test('le déroulé se lit dans l’ordre du coup : l’open du héros d’abord, « À toi » quand la parole lui revient', () => {
    const path = (depth: number, hero: string, kind: string, scene: string) =>
      pathOf(find(depth, hero, kind, scene)).map((step) => `${step.seats.join('+')}:${step.state}:${step.text}`)

    expect(path(100, 'CO', 'open', 'open')).toEqual(['LJ+HJ:out:Fold', 'CO:hero:À toi', 'BTN+SB+BB:wait:À parler'])
    expect(path(100, 'LJ', 'open', 'open')).toEqual(['LJ:hero:À toi', 'HJ+CO+BTN+SB+BB:wait:À parler'])
    expect(path(100, 'SB', 'vsOpen', 'CO')).toEqual(['LJ+HJ:out:Fold', 'CO:in:Open 2,5 bb', 'BTN:out:Fold', 'SB:hero:À toi', 'BB:wait:À parler'])
    expect(path(100, 'CO', 'vs3bet', 'BTN')).toEqual(['LJ+HJ:out:Fold', 'CO:mine:Open 2,5 bb', 'BTN:in:3-bet 7,5 bb', 'SB+BB:out:Fold', 'CO:hero:À toi'])
    expect(path(20, 'BTN', 'vs3bet', 'BB')).toEqual(['LJ+HJ+CO:out:Fold', 'BTN:mine:Open 2 bb', 'SB:out:Fold', 'BB:in:Tapis', 'BTN:hero:À toi'])
    expect(path(100, 'BB', 'blinds', 'limp-raise-3bet')).toEqual(['LJ+HJ+CO+BTN:out:Fold', 'SB:in:Limp', 'BB:mine:Raise 3,5 bb', 'SB:in:3-bet 13 bb', 'BB:hero:À toi'])
    expect(path(100, 'BB', 'blinds', 'limp')).toEqual(['LJ+HJ+CO+BTN:out:Fold', 'SB:in:Limp', 'BB:hero:À toi'])

    for (const spot of spots) {
      const steps = pathOf(spot)
      // Un seul « À toi », toutes les places citées, aucune action du coup oubliée, et rien après le héros sinon ceux qui n'ont pas encore parlé.
      expect(steps.filter((step) => step.state === 'hero').map((step) => step.seats.join())).toEqual([spot.hero])
      const folds = steps.filter((step) => step.state === 'out').flatMap((step) => step.seats)
      const waits = steps.filter((step) => step.state === 'wait').flatMap((step) => step.seats)
      const actors = new Set(steps.filter((step) => step.state !== 'out' && step.state !== 'wait').flatMap((step) => step.seats))
      // Une place ne passe qu'une fois, et jamais si elle joue le coup ; les six places sont là.
      expect(new Set(folds).size).toBe(folds.length)
      expect([...folds, ...waits].filter((seat) => actors.has(seat))).toEqual([])
      expect(folds.length + waits.length + actors.size).toBe(6)
      expect(steps.filter((step) => step.state === 'in' || step.state === 'mine')).toHaveLength(spot.steps.length)
      expect(steps.slice(steps.findIndex((step) => step.state === 'hero') + 1).every((step) => step.state === 'wait')).toBe(true)
    }
  })

  test('on dit « open », jamais « ouverture » : aucun texte de spot ne contient « ouvr »', () => {
    // Le vocabulaire des joueurs (Edgar, 13/11).
    expect(SPOT_KINDS.map((kind) => kind.label)).toEqual(['Open', 'Face à un open', 'Face à un 3-bet', 'Blindes'])
    expect(find(100, 'CO', 'open', 'open').title).toBe('Cut-off, open')
    expect(find(100, 'SB', 'vsOpen', 'CO').title).toBe('Small blind : cut-off open')
    expect(find(100, 'CO', 'vs3bet', 'BTN').title).toBe('Cut-off : tu open, bouton 3-bet')
    expect(whereOf(find(100, 'CO', 'open', 'open'))).toBe('CO · open · 100 bb')

    const shown = spots.flatMap((spot) => [spot.title, storyOf(spot), sceneLabel(spot), whereOf(spot), ...pathOf(spot).map((step) => step.text)])
    expect(shown.filter((text) => /ouvr/i.test(text))).toEqual([])
    // La première relance d'un coup s'appelle « Open » partout, jamais « Raise ».
    for (const spot of spots) {
      if (spot.steps[0]?.verb !== 'raise') continue
      expect(pathOf(spot).find((step) => step.state === 'in' || step.state === 'mine')?.text).toMatch(/^Open /)
    }
  })

  test('la ligne dit la situation, sans les tailles', () => {
    expect(readLine('LJ', 'open')).toMatchObject({ kind: 'open', villain: null })
    expect(readLine('BB', 'CO raise 2.5')).toMatchObject({ kind: 'vsOpen', villain: 'CO', scene: 'CO' })
    expect(readLine('CO', 'CO open, BTN 3bet 7.5bb')).toMatchObject({ kind: 'vs3bet', villain: 'BTN' })
    expect(readLine('CO', 'CO open, BTN 3bet all-in').title).toContain('part à tapis')
    expect(readLine('BB', 'SB raise 3.5')).toMatchObject({ kind: 'blinds', scene: 'raise' })
    expect(readLine('SB', 'SB limp, BB raise 3.0bb')).toMatchObject({ kind: 'blinds', scene: 'limp-raise' })
    expect(readLine('BB', 'SB limp, BB raise, SB 3bet 13.0bb')).toMatchObject({ kind: 'blinds', scene: 'limp-raise-3bet' })
    expect(() => readLine('BB', 'inconnu')).toThrow()
  })

  test('les actions ont un texte lisible et une famille de couleur', () => {
    expect(actionText('3bet [9.5bb]')).toBe('3-bet 9,5 bb')
    expect(actionText('Raise [2.0bb]')).toBe('Raise 2 bb')
    expect(actionText('4bet light')).toBe('4-bet light')
    expect([spotFamily('Fold'), spotFamily('Check'), spotFamily('3bet'), spotFamily('3bet light'), spotFamily('Raise [2.5bb]'), spotFamily('All-in'), spotFamily('Limp')])
      .toEqual(['fold', 'call', 'threebet', 'loose', 'raise', 'allin', 'limp'])
  })

  test('au lojack à 100 bb, les as s’ouvrent et 72o se couche', () => {
    const spot = find(100, 'LJ', 'open', 'open')
    expect(mainAction(spot, 'AA')?.family).toBe('raise')
    expect(mainAction(spot, '72o')?.family).toBe('fold')
    const { played, reaching } = playedCombos(spot)
    expect(reaching).toBe(1326)
    expect(played).toBeGreaterThan(250)
    expect(played).toBeLessThan(400)
  })

  test('face à un 3-bet, les mains jamais ouvertes sont absentes et la présence partielle est gardée', () => {
    const spot = find(100, 'BTN', 'vs3bet', 'BB')
    expect(spot.hands['72o']).toEqual([])
    expect(mainAction(spot, '72o')).toBeNull()
    expect(Object.values(spot.reach).every((value) => value > 0 && value < 100)).toBe(true)
    expect(playedCombos(spot).reaching).toBeLessThan(1326)
  })

  test('la big blind ne peut pas se coucher face à un limp', () => {
    expect(find(100, 'BB', 'blinds', 'limp').actions.map((action) => action.label)).toEqual(['Check', 'Raise [3.5bb]'])
  })

  test('les choix proposés suivent la profondeur et la situation', () => {
    expect(heroesOf(spots, 100, 'open')).toEqual(['LJ', 'HJ', 'CO', 'BTN', 'SB'])
    expect(heroesOf(spots, 100, 'vsOpen')).toEqual(['HJ', 'CO', 'BTN', 'SB', 'BB'])
    expect(spotsFor(spots, 100, 'vsOpen', 'BB').map((spot) => spot.villain)).toEqual(['LJ', 'HJ', 'CO', 'BTN'])
    expect(spotsFor(spots, 100, 'vs3bet', 'LJ').map((spot) => spot.villain)).toEqual(['HJ', 'CO', 'BTN', 'SB', 'BB'])
    expect(heroesOf(spots, 100, 'blinds')).toEqual(['SB', 'BB'])
  })

  test('changer un réglage garde la situation si elle existe, sinon prend la première', () => {
    expect(resolveSpot(spots, 50, 'vsOpen', 'BB', 'CO')?.id).toBe('50|BB|vsOpen|CO')
    expect(resolveSpot(spots, 50, 'vsOpen', 'LJ', 'CO')?.hero).toBe('HJ')
    expect(resolveSpot(spots, 100, 'blinds', 'SB', 'limp-shove')?.scene).not.toBe('limp-shove')
    expect(resolveSpot(spots, 10, 'blinds', 'SB', 'limp-shove')?.scene).toBe('limp-shove')
  })
})

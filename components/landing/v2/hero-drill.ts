/* Le drill du hero de la landing : ce qui part avec la page, ce que la série tire, ce qu'elle dit au visiteur à la fin.
   Pur et sans état : testable seul. */
import type { Random } from '@/components/trainer/scenario'
import type { SummaryPitch } from '@/components/trainer/Summary'
import type { DrillFilter } from '@/components/trainer/spot-drill'
import { SEATS, type RawSpot, type SpotKind } from '@/lib/ranges/spots'

export const HERO_HANDS = 5

/** Première main : une ouverture à 100 bb, du lojack au bouton. Quatre boutons, toujours la même hauteur de module. */
export const FIRST_FILTER: DrillFilter = { kinds: ['open'], heroes: ['LJ', 'HJ', 'CO', 'BTN'], depths: [100] }

/** Mains suivantes : ouvertures, face à une ouverture et face à un 3-bet, toutes positions, six profondeurs. */
export const HERO_FILTER: DrillFilter = { kinds: ['open', 'vsOpen', 'vs3bet'], heroes: SEATS, depths: [100, 50, 25, 20, 15, 10] }

const shuffled = <T,>(items: readonly T[], random: Random): T[] =>
  items.map((item) => ({ item, order: random() })).sort((a, b) => a.order - b.order).map(({ item }) => item)

/** Les cinq mains d'une série : une ouverture simple, puis quatre mains dans un ordre tiré au sort, où une réponse à une ouverture et un 3-bet à affronter
    sortent chacun au moins une fois. Sans ce plan, un visiteur sur cinq ne voyait aucun 3-bet (Edgar, 12/11 : « rajoute les ranges de 3-bet »). */
export function heroPlan(random: Random = Math.random): DrillFilter[] {
  const extra: SpotKind = random() < 0.5 ? 'vsOpen' : 'vs3bet'
  const kinds: SpotKind[] = ['open', 'vsOpen', 'vs3bet', extra]
  return [FIRST_FILTER, ...shuffled(kinds, random).map((kind) => ({ ...HERO_FILTER, kinds: [kind] }))]
}

/** Les seuls spots livrés avec la page : ceux de la première main. Le jeu complet se charge ensuite dans le navigateur. */
export const isStarter = (raw: RawSpot): boolean => raw.d === 100 && raw.l === 'open' && raw.h !== 'SB'

/** Ce que la série dit au visiteur. Un sans-faute est salué ; tout autre score renvoie vers ce qu'OnlyPok sert à travailler (Edgar, 12/11). */
export function heroPitch(good: number, count: number): SummaryPitch {
  if (good >= count) {
    return {
      title: 'Sans faute.',
      text: 'Ces cinq mains ne sont qu’un début. Le trainer complet couvre plus de 500 spots : opens, 3-bets, blindes, de 10 à 100 bb.',
    }
  }
  return {
    title: 'Il te reste des choses à apprendre.',
    text: 'OnlyPok est là pour ça : un trainer sur plus de 500 spots, des formations et du coaching pour travailler ce qui t’a échappé.',
  }
}

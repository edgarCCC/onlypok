/* Les donnes du module d'équité de la landing. Équités exactes, calculées d'avance avec le moteur du trainer :
   rien à calculer dans le navigateur. tests/e2e/equity-deals.spec.ts les revérifie.
   La réserve est plus large que la série : chaque visite en tire quatre, pas toujours les mêmes. */
export interface EquityDeal {
  hero: string[]
  villain: string[]
  board: string[]
  /** Équité de la main du joueur, en %. */
  equity: number
  /** Ce qu'il faut retenir, en une phrase. */
  lesson: string
}

export const EQUITY_DEALS: EquityDeal[] = [
  // Préflop
  {
    hero: ['As', 'Ks'], villain: ['Qh', 'Qd'], board: [], equity: 46.2,
    lesson: 'Le « coin flip » n’en est pas un : les dames restent devant, même contre As-Roi assorti.',
  },
  {
    hero: ['7h', '7d'], villain: ['Ac', 'Kd'], board: [], equity: 55.0,
    lesson: 'Une petite paire contre deux cartes hautes : presque pile ou face, et c’est la paire qui part devant.',
  },
  {
    hero: ['Ah', 'Kd'], villain: ['As', 'Qc'], board: [], equity: 74.0,
    lesson: 'Main dominée : As-Dame n’a que trois dames pour passer devant. Trois fois sur quatre, As-Roi gagne.',
  },
  {
    hero: ['Ks', 'Kh'], villain: ['Ad', 'Ac'], board: [], equity: 18.7,
    lesson: 'Paire contre paire supérieure : il te faut un roi sans as au tableau. Moins d’une fois sur cinq.',
  },
  {
    hero: ['Jh', 'Th'], villain: ['As', 'Kd'], board: [], equity: 41.2,
    lesson: 'Deux cartes assorties qui se suivent contre As-Roi : loin d’être battu d’avance, tu gagnes quatre fois sur dix.',
  },
  {
    hero: ['9s', '9c'], villain: ['8h', '8d'], board: [], equity: 81.2,
    lesson: 'Paire contre paire inférieure : les huit n’ont que deux cartes pour faire brelan. Tu gagnes quatre fois sur cinq.',
  },
  // Flop
  {
    hero: ['Qs', 'Js'], villain: ['Ah', 'Ad'], board: ['Ts', '9s', '3d'], equity: 56.3,
    lesson: 'Neuf piques et six cartes de quinte : quinze outs, deux cartes à venir. Ton tirage passe devant les as.',
  },
  {
    hero: ['8d', '8c'], villain: ['As', 'Ks'], board: ['8s', '5s', '2h'], equity: 74.4,
    lesson: 'Ton brelan est loin devant. Neuf piques et deux cartes à venir laissent tout de même une chance sur quatre à As-Roi.',
  },
  {
    hero: ['Ah', 'Kh'], villain: ['Qs', 'Qc'], board: ['Jh', '6h', '2c'], equity: 54.4,
    lesson: 'Neuf cœurs, trois as et trois rois : quinze outs, deux cartes à venir. Tu es favori sans avoir encore rien touché.',
  },
  {
    hero: ['9c', '8c'], villain: ['As', 'Ah'], board: ['7d', '6s', '2h'], equity: 34.2,
    lesson: 'Tirage quinte par les deux bouts : huit outs, deux cartes à venir. Une fois sur trois.',
  },
  {
    hero: ['Ad', 'Jd'], villain: ['Ks', 'Kc'], board: ['Jh', '7c', '2s'], equity: 20.2,
    lesson: 'Top paire contre une paire supérieure : cinq outs, trois as et deux valets. Une fois sur cinq.',
  },
  {
    hero: ['6h', '6d'], villain: ['As', 'Kd'], board: ['Kc', '9h', '4s'], equity: 8.8,
    lesson: 'Deux outs : les deux six restants. Moins de 9 %, même avec deux cartes à venir.',
  },
  {
    hero: ['Ts', '9s'], villain: ['Ac', 'Ad'], board: ['Td', '9h', '4c'], equity: 74.5,
    lesson: 'Deux paires au flop, mais pas à l’abri : un as, un 4 ou une paire au tableau redonnent la main aux as. Une fois sur quatre.',
  },
  {
    hero: ['Kh', 'Qh'], villain: ['9s', '9d'], board: ['9h', '7h', '2c'], equity: 25.6,
    lesson: 'Tirage couleur contre brelan : un cœur te fait gagner, sauf si le tableau se double. Une fois sur quatre.',
  },
  // Turn
  {
    hero: ['Ah', 'Qh'], villain: ['Ks', 'Kd'], board: ['Jh', '7h', '2c', '4s'], equity: 27.3,
    lesson: 'Neuf cœurs et trois as : douze outs sur quarante-quatre cartes. Une dame ne te sauve pas, les rois restent devant.',
  },
  {
    hero: ['Jc', 'Tc'], villain: ['Ad', 'As'], board: ['9c', '8h', '2s', 'Kd'], equity: 18.2,
    lesson: 'Tirage quinte par les deux bouts avec une seule carte à venir : huit outs sur quarante-quatre. Moins d’une fois sur cinq.',
  },
  {
    hero: ['5s', '5h'], villain: ['Ac', 'Kc'], board: ['Kd', '8s', '3h', 'Qc'], equity: 4.5,
    lesson: 'Deux outs sur quarante-quatre cartes : 4,5 %. C’est le prix d’une petite paire qui n’a pas touché.',
  },
  {
    hero: ['As', 'Ts'], villain: ['Kh', 'Kd'], board: ['Ks', '7s', '2d', '4c'], equity: 15.9,
    lesson: 'Neuf piques restent, mais le 2 et le 4 de pique doublent le tableau et donnent un full aux rois. Sept vrais outs sur quarante-quatre.',
  },
]

/** Nombre de donnes d'une série. */
export const EQUITY_ROUND = 4
/** Rues d'une série, dans l'ordre : nombre de cartes au tableau. */
const ROUND_STREETS = [0, 3, 4, 3]

/** La série affichée avant tout tirage : la même sur le serveur et au premier rendu du navigateur. */
export const DEFAULT_ROUND: EquityDeal[] = [EQUITY_DEALS[0], EQUITY_DEALS[6], EQUITY_DEALS[14], EQUITY_DEALS[7]]

/** Quatre donnes tirées dans la réserve : préflop, flop, turn, flop, sans doublon. */
export function pickRound(random: () => number = Math.random): EquityDeal[] {
  const left = [...EQUITY_DEALS]
  return ROUND_STREETS.map((street) => {
    const pool = left.filter((deal) => deal.board.length === street)
    const deal = pool[Math.floor(random() * pool.length)]
    left.splice(left.indexOf(deal), 1)
    return deal
  })
}

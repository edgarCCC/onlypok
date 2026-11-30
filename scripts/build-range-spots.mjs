// Convertit un export de ranges (spots 6-max, fréquences par main) en lib/ranges/spots-data.ts, le format compact lu par lib/ranges/spots.ts.
// Usage : node scripts/build-range-spots.mjs <export.json>
import { readFileSync, writeFileSync } from 'node:fs'

const RANKS = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2']
const HANDS = []
for (let row = 0; row < 13; row++) for (let col = 0; col < 13; col++) HANDS.push(row === col ? RANKS[row] + RANKS[col] : row < col ? `${RANKS[row]}${RANKS[col]}s` : `${RANKS[col]}${RANKS[row]}o`)
const LETTERS = 'abcdefgh'
// Une main se joue d'une seule façon, ou moitié-moitié entre ses deux actions principales quand la seconde pèse au moins ce seuil (décision d'Edgar, 12/11/2026).
const MIX_FROM = 0.25

const source = process.argv[2]
if (!source) { console.error('Chemin du fichier source manquant.'); process.exit(1) }
const { spots } = JSON.parse(readFileSync(source, 'utf8'))

/** Les actions gardées pour une main : la plus jouée, et la deuxième si elle compte assez. */
function keptActions(mix) {
  const sorted = Object.entries(mix).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1])
  const total = sorted.reduce((sum, [, value]) => sum + value, 0)
  return sorted.length > 1 && sorted[1][1] / total >= MIX_FROM ? [sorted[0][0], sorted[1][0]] : [sorted[0][0]]
}

/* Tailles de mise qu'une ligne ne répète pas : la relance d'ouverture de chaque place, et la relance de la big blind sur un limp. */
const sizeKey = (depth, what) => `${depth}|${what}`
const sizes = new Map()
for (const spot of spots) {
  const open = /^(LJ|HJ|CO|BTN|SB) raise ([\d.]+)$/.exec(spot.line)
  if (open) sizes.set(sizeKey(spot.depth_bb, open[1]), Number(open[2]))
  const iso = /^SB limp, BB raise ([\d.]+)bb$/.exec(spot.line)
  if (iso) sizes.set(sizeKey(spot.depth_bb, 'iso'), Number(iso[1]))
}
const sizeOf = (depth, what, line) => {
  const size = sizes.get(sizeKey(depth, what))
  if (size === undefined) throw new Error(`Taille introuvable (${what}, ${depth} bb) pour « ${line} »`)
  return size
}
/** « 3bet 9.5bb » ou « 3bet all-in » : la relance suivante, avec sa taille. */
const reraise = (seat, text, depth) => (text === 'all-in' ? [seat, 'allin', depth] : [seat, '3bet', Number(text.replace('bb', ''))])

/** Le déroulé du coup avant que le héros parle : [place, action, mise totale en bb]. */
function stepsOf(line, depth) {
  let match
  if (line === 'open') return []
  if ((match = /^(LJ|HJ|CO|BTN|SB) raise ([\d.]+)$/.exec(line))) return [[match[1], 'raise', Number(match[2])]]
  if ((match = /^(LJ|HJ|CO|BTN|SB) open, (HJ|CO|BTN|SB|BB) 3bet (all-in|[\d.]+bb)$/.exec(line))) return [[match[1], 'raise', sizeOf(depth, match[1], line)], reraise(match[2], match[3], depth)]
  if (line === 'SB limp') return [['SB', 'limp', 1]]
  if (line === 'SB limp, BB all-in') return [['SB', 'limp', 1], ['BB', 'allin', depth]]
  if ((match = /^SB limp, BB raise ([\d.]+)bb$/.exec(line))) return [['SB', 'limp', 1], ['BB', 'raise', Number(match[1])]]
  if ((match = /^SB limp, BB raise, SB 3bet (all-in|[\d.]+bb)$/.exec(line))) return [['SB', 'limp', 1], ['BB', 'raise', sizeOf(depth, 'iso', line)], reraise('SB', match[1], depth)]
  throw new Error(`Ligne illisible : ${line}`)
}

const out = spots.map((spot) => {
  const depth = Number(spot.depth_bb)
  const usePctLu = typeof spot.note === 'string' && spot.note.includes('pct_lu')
  const kept = new Map(HANDS.map((hand) => [hand, spot.hands[hand] && Object.keys(spot.hands[hand]).length ? keptActions(spot.hands[hand]) : null]))
  const used = new Set([...kept.values()].flatMap((labels) => labels ?? []))
  const unknown = [...used].find((label) => !spot.actions.some((action) => action.action === label))
  if (unknown) throw new Error(`Action inconnue « ${unknown} » : ${spot.hero} ${spot.line}`)
  // Une action qu'aucune main ne joue plus après simplification n'est pas listée.
  const actions = spot.actions.filter((action) => used.has(action.action))
  if (actions.length > LETTERS.length) throw new Error(`Trop d'actions : ${spot.hero} ${spot.line}`)
  const letterOf = (label) => LETTERS[actions.findIndex((action) => action.action === label)]
  const reach = {}
  const tokens = HANDS.map((hand, index) => {
    const labels = kept.get(hand)
    if (!labels) return '-' // main absente de la range qui arrive dans ce spot
    const presence = Math.round((spot.reach?.[hand] ?? 1) * 100)
    if (presence < 100) reach[index] = presence
    return labels.map(letterOf).join('')
  })
  return {
    d: depth, h: spot.hero, l: spot.line,
    a: actions.map((action) => [action.action, (usePctLu ? action.pct_lu : action.pct) ?? action.pct_lu]),
    f: tokens.join(','),
    s: stepsOf(spot.line, depth),
    ...(Object.keys(reach).length ? { r: reach } : {}),
    ...(spot.reach_approx ? { x: 1 } : {}),
  }
})

// Écrit en chaîne dans un module : importé en JSON, TypeScript en déduirait un type géant et la vérification des types ralentirait.
const json = JSON.stringify(out)
if (json.includes("'") || json.includes('\\')) throw new Error('Caractère à échapper dans les données.')
writeFileSync(new URL('../lib/ranges/spots-data.ts', import.meta.url), `/* Fichier généré par scripts/build-range-spots.mjs. Ne pas modifier à la main. */\nconst data: string = '${json}'\nexport default data\n`)
console.log(`${out.length} spots écrits.`)

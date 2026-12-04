/* Progression d'une vidéo : ce qui a vraiment été regardé, quand la valider, où reprendre.
   Sans dépendance (utilisable côté client comme dans la route /api/progress).

   Le visionnage est une liste de plages [début, fin] en secondes, fusionnées. Un saut de plus de
   SEEK_JUMP_SECONDS entre deux relevés est un déplacement dans la vidéo, pas du visionnage : avancer
   jusqu'à la fin ne valide donc pas la vidéo. Elle est validée quand COMPLETE_RATIO de sa durée a été vu. */

export type Range = readonly [number, number]

/** Part de la durée à avoir regardée pour valider (génériques et silences tolérés). */
export const COMPLETE_RATIO = 0.9
/** Écart maximal entre deux relevés de temps pour compter du visionnage continu. */
export const SEEK_JUMP_SECONDS = 4
/** Pas de reprise avant ce temps : autant repartir du début. */
export const RESUME_MIN_SECONDS = 5
/** Pas de reprise à moins de ce temps de la fin : la vidéo repart du début. */
export const RESUME_END_MARGIN_SECONDS = 15
/** Plafond de plages gardées (au-delà, les plus courtes fusionnent au prochain enregistrement). */
export const MAX_RANGES = 200
/** Durée maximale acceptée pour une vidéo (12 h) : au-delà, la valeur est fausse. */
export const MAX_DURATION_SECONDS = 12 * 3600

const round1 = (value: number): number => Math.round(value * 10) / 10

/** Trie, nettoie et fusionne des plages. Deux plages séparées de moins de `gap` secondes n'en font qu'une. */
export function mergeRanges(ranges: readonly Range[], gap = 1): Range[] {
  const clean = ranges
    .filter(([start, end]) => Number.isFinite(start) && Number.isFinite(end) && end > start && end > 0)
    .map(([start, end]): [number, number] => [Math.max(0, round1(start)), round1(end)])
    .sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const [start, end] of clean) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1] + gap) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged
}

/** Ajoute le passage de `from` à `to` s'il s'agit de lecture continue (écart d'au plus `maxJump` secondes),
    sinon renvoie les plages telles quelles. */
export function addPlayback(ranges: readonly Range[], from: number, to: number, maxJump = SEEK_JUMP_SECONDS): Range[] {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return [...ranges]
  const delta = to - from
  if (delta <= 0 || delta > maxJump) return [...ranges]
  return mergeRanges([...ranges, [from, to]])
}

/** Écart de lecture acceptable entre deux relevés séparés de `wallSeconds` : un onglet en arrière-plan ne relève
    le temps qu'une fois par seconde, voire par minute, et la vidéo peut tourner jusqu'à 2×. Au-delà, c'est un
    déplacement dans la vidéo. */
export function maxPlaybackJump(wallSeconds: number): number {
  if (!Number.isFinite(wallSeconds) || wallSeconds <= 0) return SEEK_JUMP_SECONDS
  return Math.max(SEEK_JUMP_SECONDS, wallSeconds * 2 + 1.5)
}

/** Secondes réellement regardées, bornées à la durée quand elle est connue. */
export function watchedSeconds(ranges: readonly Range[], duration?: number | null): number {
  const limit = duration && duration > 0 ? duration : Infinity
  const total = mergeRanges(ranges).reduce((sum, [start, end]) => sum + Math.max(0, Math.min(end, limit) - Math.min(start, limit)), 0)
  return round1(total)
}

/** Part regardée, de 0 à 1. 0 tant que la durée est inconnue. */
export function watchedRatio(ranges: readonly Range[], duration: number | null | undefined): number {
  if (!duration || duration <= 0) return 0
  return Math.min(1, watchedSeconds(ranges, duration) / duration)
}

/** Vidéo validée : au moins COMPLETE_RATIO de la durée regardé. */
export function isWatched(ranges: readonly Range[], duration: number | null | undefined): boolean {
  return watchedRatio(ranges, duration) >= COMPLETE_RATIO
}

/** Où reprendre : la dernière position, sauf tout au début ou tout près de la fin (on repart de zéro). */
export function resumeAt(position: number | null | undefined, duration: number | null | undefined): number {
  if (!position || !Number.isFinite(position) || position < RESUME_MIN_SECONDS) return 0
  if (duration && duration > 0 && duration - position < RESUME_END_MARGIN_SECONDS) return 0
  return Math.floor(position)
}

/** « 4:05 », « 1:02:09 ». */
export function formatTimecode(seconds: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/** Plages reçues du navigateur (donnée non fiable) : paires de nombres, bornées à [0, durée], au plus MAX_RANGES.
    Renvoie null si la forme est invalide. */
export function sanitizeRanges(input: unknown, duration: number): Range[] | null {
  if (!Array.isArray(input) || input.length > MAX_RANGES * 2) return null
  const pairs: Range[] = []
  for (const item of input) {
    if (!Array.isArray(item) || item.length !== 2) return null
    const [start, end] = item
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start) || !Number.isFinite(end)) return null
    const lo = Math.max(0, Math.min(start, duration))
    const hi = Math.max(0, Math.min(end, duration))
    if (hi > lo) pairs.push([lo, hi])
  }
  return capRanges(mergeRanges(pairs))
}

/** Au-delà de MAX_RANGES, garde les plages les plus longues : on peut sous-compter un peu, jamais compter
    comme regardé un passage sauté (combler les trous validerait une vidéo survolée). */
export function capRanges(ranges: readonly Range[]): Range[] {
  const merged = mergeRanges(ranges)
  if (merged.length <= MAX_RANGES) return merged
  return mergeRanges([...merged].sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, MAX_RANGES))
}

/** Même vidéo si les durées concordent (à 5 s ou 2 % près). Sinon le coach l'a remplacée : l'ancien visionnage ne compte plus. */
export function sameVideoDuration(previous: number | null | undefined, current: number): boolean {
  if (!previous || previous <= 0 || !current || current <= 0) return true
  return Math.abs(previous - current) <= Math.max(5, current * 0.02)
}

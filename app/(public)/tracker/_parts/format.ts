/* Écriture des nombres et des dates du tracker, partout la même. */

export const euro = (value: number, digits = 2): string =>
  `${value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })} €`

/** Un résultat : toujours un signe, pour qu'un gain et une perte se distinguent sans la couleur. */
export const signedEuro = (value: number, digits = 2): string => `${value > 0 ? '+' : value < 0 ? '−' : ''}${euro(Math.abs(value), digits)}`

export const percentText = (value: number | null, signed = false): string =>
  value === null ? '—' : `${signed && value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`

export const pnlClass = (value: number): string => (value > 0 ? 'ui-gain' : value < 0 ? 'ui-loss' : '')

/** « 2026-11-10 » donne « 10 nov. 2026 ». La date est un jour, sans fuseau : on la lit en UTC pour ne pas glisser d'un jour. */
export function dayText(date: string, withYear = true): string {
  return new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' })
}

export function durationText(secs: number): string {
  if (secs <= 0) return '—'
  const hours = Math.floor(secs / 3600)
  const minutes = Math.round((secs % 3600) / 60)
  return hours > 0 ? `${hours} h ${String(minutes).padStart(2, '0')}` : `${minutes} min`
}

export const placementText = (placement: number | null, fieldSize: number | null): string =>
  placement === null ? 'En attente' : fieldSize ? `${placement}e sur ${fieldSize.toLocaleString('fr-FR')}` : `${placement}e`

export const today = (): string => new Date().toISOString().slice(0, 10)

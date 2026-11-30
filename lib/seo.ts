/* Coupe un texte à `max` caractères (ellipse comprise), sur un espace si possible. */
export function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, '')}…`
}

/* Le gabarit du layout ajoute « — OnlyPok » (10 caractères) : 50 + 10 = 60 au plus. */
export const TITLE_MAX = 50
export const DESCRIPTION_MAX = 155

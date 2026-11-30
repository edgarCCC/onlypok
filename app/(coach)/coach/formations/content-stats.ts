// Statistiques de vente des contenus du coach, sans React ni réseau : testables seules.

export interface ContentPurchase { formation_id: string; created_at: string; amount_paid: number | null }
export interface ContentStats {
  sales: number
  revenue: number
  /** Ventes des 30 derniers jours. */
  recentSales: number
  lastSaleAt: string | null
  /** Ventes mois par mois, du plus ancien au mois en cours. */
  months: { key: string; label: string; sales: number }[]
}

const MONTH_SPAN = 6
const RECENT_DAYS = 30
const DAY = 24 * 60 * 60 * 1000
const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

/** Les statistiques d'un ensemble d'achats. `fallbackPrice` sert aux achats anciens sans montant enregistré. */
export function statsOf(purchases: readonly ContentPurchase[], now: Date, fallbackPrice = 0): ContentStats {
  const months = Array.from({ length: MONTH_SPAN }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (MONTH_SPAN - 1 - index), 1)
    return { key: monthKey(date), label: date.toLocaleDateString('fr-FR', { month: 'short' }), sales: 0 }
  })
  const since = now.getTime() - RECENT_DAYS * DAY
  let revenue = 0
  let recentSales = 0
  let lastSaleAt: string | null = null
  for (const purchase of purchases) {
    const at = new Date(purchase.created_at)
    revenue += purchase.amount_paid ?? fallbackPrice
    if (at.getTime() >= since) recentSales++
    if (!lastSaleAt || at.getTime() > new Date(lastSaleAt).getTime()) lastSaleAt = purchase.created_at
    const month = months.find((item) => item.key === monthKey(at))
    if (month) month.sales++
  }
  return { sales: purchases.length, revenue, recentSales, lastSaleAt, months }
}

/** Les achats rangés par contenu. */
export function groupByContent(purchases: readonly ContentPurchase[]): Map<string, ContentPurchase[]> {
  const groups = new Map<string, ContentPurchase[]>()
  for (const purchase of purchases) groups.set(purchase.formation_id, [...(groups.get(purchase.formation_id) ?? []), purchase])
  return groups
}

import { test, expect } from '@playwright/test'
import { groupByContent, statsOf, type ContentPurchase } from '../../app/(coach)/coach/formations/content-stats'

/* Statistiques des contenus du coach. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test content-stats --reporter=list */

const NOW = new Date('2026-11-11T12:00:00Z')
const sale = (formation: string, daysAgo: number, amount: number | null): ContentPurchase => ({ formation_id: formation, created_at: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(), amount_paid: amount })

test.describe('Statistiques des contenus', () => {
  test('sans vente, tout est à zéro', () => {
    const stats = statsOf([], NOW)
    expect(stats).toMatchObject({ sales: 0, revenue: 0, recentSales: 0, lastSaleAt: null })
    expect(stats.months).toHaveLength(6)
  })

  test('les ventes, le revenu réel et la dernière vente', () => {
    const stats = statsOf([sale('f1', 2, 49), sale('f1', 40, 39), sale('f1', 12, 49)], NOW)
    expect(stats.sales).toBe(3)
    expect(stats.revenue).toBe(137)
    expect(stats.recentSales).toBe(2)
    expect(stats.lastSaleAt).toBe(sale('f1', 2, 49).created_at)
  })

  test('un achat ancien sans montant prend le prix du contenu', () => {
    expect(statsOf([sale('f1', 5, null), sale('f1', 6, 20)], NOW, 89).revenue).toBe(109)
  })

  test('les ventes se rangent par mois, le mois en cours en dernier', () => {
    const stats = statsOf([sale('f1', 1, 10), sale('f1', 5, 10), sale('f1', 35, 10), sale('f1', 400, 10)], NOW)
    expect(stats.months.map((month) => month.sales)).toEqual([0, 0, 0, 0, 1, 2])
  })

  test('les achats se rangent par contenu', () => {
    const groups = groupByContent([sale('f1', 1, 10), sale('f2', 2, 10), sale('f1', 3, 10)])
    expect(groups.get('f1')).toHaveLength(2)
    expect(groups.get('f2')).toHaveLength(1)
    expect(groups.get('f3')).toBeUndefined()
  })
})

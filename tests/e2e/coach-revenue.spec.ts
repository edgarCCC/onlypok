import { test, expect } from '@playwright/test'
import { byType, filterSales, monthly, toCsv, topContents, toSale, totals, type RawPurchase, type Sale } from '../../app/(coach)/coach/revenue/revenue'

/* Revenus du coach. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test coach-revenue --reporter=list */

const NOW = new Date('2026-11-12T12:00:00')
const raw = (over: Partial<RawPurchase>): RawPurchase => ({
  id: 'p1', created_at: '2026-11-05T10:00:00', amount_paid: 108, net_amount: 100, platform_fee_pct: 8,
  formations: { id: 'f1', title: 'Coaching MTT', content_type: 'coaching', price: 100 }, profiles: { id: 's1', username: 'Nina' }, ...over,
})
const sale = (over: Partial<Sale>): Sale => ({ id: 's', date: '2026-11-05T10:00:00', type: 'formation', title: 'Cash 6-max', contentId: 'f2', studentId: 's1', studentName: 'Nina', gross: 49, fee: 0, net: 49, ...over })

test.describe('Revenus du coach', () => {
  test('le net enregistré au paiement fait foi', () => {
    expect(toSale(raw({}))).toMatchObject({ type: 'coaching', gross: 108, net: 100, fee: 8, studentName: 'Nina', title: 'Coaching MTT', contentId: 'f1' })
  })

  test('sans net enregistré, il se recalcule avec les frais', () => {
    expect(toSale(raw({ net_amount: null }))).toMatchObject({ gross: 108, net: 100, fee: 8 })
    expect(toSale(raw({ net_amount: null, platform_fee_pct: null }))).toMatchObject({ net: 100, fee: 8 })
  })

  test('une formation vendue avec 15 % de frais : ils sont déduits du prix', () => {
    const formation = { title: 'Cash', content_type: 'formation', price: 49 }
    expect(toSale(raw({ amount_paid: 49, net_amount: 41.65, platform_fee_pct: 15, formations: formation }))).toMatchObject({ gross: 49, net: 41.65, fee: 7.35 })
    expect(toSale(raw({ amount_paid: 49, net_amount: null, platform_fee_pct: 15, formations: formation }))).toMatchObject({ gross: 49, net: 41.65, fee: 7.35 })
  })

  test('une formation ancienne, vendue sans frais : le coach touche tout', () => {
    expect(toSale(raw({ amount_paid: 49, net_amount: null, platform_fee_pct: null, formations: { title: 'Cash', content_type: 'formation', price: 49 } }))).toMatchObject({ type: 'formation', gross: 49, net: 49, fee: 0 })
  })

  test('un achat ancien sans montant prend le prix du contenu, un type inconnu compte comme formation', () => {
    expect(toSale(raw({ amount_paid: null, net_amount: null, platform_fee_pct: null, formations: { title: 'X', content_type: null, price: 30 }, profiles: null }))).toMatchObject({ type: 'formation', gross: 30, net: 30, studentName: 'Élève', studentId: null })
  })

  test('H1 : le type figé à l’achat prime sur le type actuel du contenu', () => {
    const changed = { id: 'f1', title: 'Coaching MTT', content_type: 'formation', price: 100 }
    expect(toSale(raw({ content_type: 'coaching', formations: changed })).type).toBe('coaching')
    expect(toSale(raw({ formations: changed })).type).toBe('formation')
  })

  test('les totaux : brut, commission, net, ce mois, le mois dernier, élèves fidèles', () => {
    const result = totals([
      sale({ gross: 108, fee: 8, net: 100 }), sale({ id: 'b', date: '2026-11-01T09:00:00', studentId: 's1' }),
      sale({ id: 'c', date: '2026-10-20T09:00:00', studentId: 's2' }), sale({ id: 'd', date: '2026-03-02T09:00:00', studentId: null }),
    ], NOW)
    expect(result).toMatchObject({ gross: 255, fees: 8, net: 247, sales: 4, averageNet: 61.75, thisMonth: 149, lastMonth: 49, students: 2, returning: 1 })
  })

  test('un achat remboursé n’est pas compté dans le net', () => {
    const sales = [raw({}), raw({ id: 'p2', refunded_at: '2026-11-06T10:00:00' })].map(toSale)
    expect(sales[1].refunded).toBe(true)
    expect(totals(sales, NOW)).toMatchObject({ net: 100, sales: 1 })
  })

  test('aucune vente : des zéros, pas de moyenne', () => {
    expect(totals([], NOW)).toMatchObject({ net: 0, sales: 0, averageNet: null, students: 0 })
  })

  test('douze mois, le mois en cours en dernier', () => {
    const series = monthly([sale({}), sale({ id: 'b', date: '2026-10-20T09:00:00', net: 20 }), sale({ id: 'c', date: '2025-10-20T09:00:00' })], NOW)
    expect(series).toHaveLength(12)
    expect(series[11].net).toBe(49)
    expect(series[10].net).toBe(20)
    expect(series.reduce((sum, month) => sum + month.net, 0)).toBe(69)
  })

  test('par type, et les contenus qui rapportent le plus', () => {
    const sales = [sale({}), sale({ id: 'b' }), sale({ id: 'c', type: 'coaching', title: 'Coaching', contentId: 'f1', net: 300 })]
    expect(byType(sales)).toEqual([{ type: 'formation', sales: 2, net: 98 }, { type: 'video', sales: 0, net: 0 }, { type: 'coaching', sales: 1, net: 300 }])
    expect(topContents(sales).map((item) => `${item.title}:${item.sales}:${item.net}`)).toEqual(['Coaching:1:300', 'Cash 6-max:2:98'])
  })

  test('le filtre cherche dans l’élève et dans le contenu, du plus récent au plus ancien', () => {
    const sales = [sale({ date: '2026-10-01T09:00:00' }), sale({ id: 'b', studentName: 'Tom', title: 'Expresso' }), sale({ id: 'c', type: 'video', title: 'Épisode 7' })]
    expect(filterSales(sales, 'all', 'nin').map((item) => item.id)).toEqual(['c', 's'])
    expect(filterSales(sales, 'all', 'EXPRESSO').map((item) => item.id)).toEqual(['b'])
    expect(filterSales(sales, 'video', '').map((item) => item.id)).toEqual(['c'])
  })

  test('l’export : point-virgule, virgule décimale, guillemets protégés', () => {
    const csv = toCsv([sale({ title: 'Le « bluff » dit "pur"; partie 1', gross: 108, fee: 8, net: 100 })])
    const [header, line] = csv.split('\n')
    expect(header.split(';')).toHaveLength(7)
    expect(line).toContain('"Le « bluff » dit ""pur""; partie 1"')
    expect(line.endsWith('"108,00";"8,00";"100,00"')).toBe(true)
  })
})

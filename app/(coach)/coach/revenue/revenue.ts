import { COACHING_FEE_PCT } from '@/lib/constants'
import { feeKindOf, netOf } from '@/lib/fees'

// Revenus du coach : ce que les élèves ont payé, ce qu'OnlyPok prélève, ce qui lui revient. Sans React ni réseau : testable seul.

type FormationLite = { id?: string; title?: string | null; content_type?: string | null; price?: number | null }
type Buyer = { id?: string; username?: string | null }
export interface RawPurchase {
  id: string; created_at: string; formation_id?: string
  amount_paid: number | null; net_amount: number | null; platform_fee_pct: number | null
  /** Absent tant que sql/purchase-refunds.sql n'est pas passé. */
  refunded_at?: string | null
  /** Type figé au paiement (H1). Absent avant sql/security-hardening-2026-11.sql ou sur une vente ancienne. */
  content_type?: string | null
  formations?: FormationLite | FormationLite[] | null; profiles?: Buyer | Buyer[] | null
}
export type SaleType = 'formation' | 'video' | 'coaching'
export interface Sale {
  id: string
  date: string
  type: SaleType
  title: string
  contentId: string | null
  studentId: string | null
  studentName: string
  /** Payé par l'élève. */
  gross: number
  /** Frais OnlyPok : ajoutés au tarif pour un coaching, déduits du prix pour un contenu. */
  fee: number
  /** Ce qui revient au coach. */
  net: number
  /** Remboursé en entier à l'élève : hors des totaux. */
  refunded?: boolean
}

const one = <T,>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? value[0] ?? null : value ?? null)
const cents = (value: number) => Math.round(value * 100) / 100
const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
export const TYPE_LABEL: Record<SaleType, string> = { formation: 'Formation', video: 'Vidéo', coaching: 'Coaching' }

/** Une ligne d'achat devient une vente. Le type figé à l'achat prime sur celui, modifiable, du contenu. Le net enregistré au paiement fait foi ; à défaut, il se recalcule avec les frais. */
export function toSale(purchase: RawPurchase): Sale {
  const formation = one(purchase.formations)
  const buyer = one(purchase.profiles)
  const rawType = purchase.content_type ?? formation?.content_type
  const type: SaleType = rawType === 'video' || rawType === 'coaching' ? rawType : 'formation'
  const gross = Number(purchase.amount_paid ?? formation?.price ?? 0) || 0
  /* Un achat ancien sans taux enregistré : 8 % pour le coaching, rien pour un contenu, vendu sans frais à l'époque. */
  const feePct = Number(purchase.platform_fee_pct ?? (type === 'coaching' ? COACHING_FEE_PCT : 0)) || 0
  const net = purchase.net_amount != null ? Number(purchase.net_amount) || 0 : netOf(feeKindOf(type), gross, feePct)
  return {
    id: purchase.id, date: purchase.created_at, type,
    title: formation?.title ?? 'Contenu',
    contentId: formation?.id ?? purchase.formation_id ?? null,
    studentId: buyer?.id ?? null,
    studentName: buyer?.username ?? 'Élève',
    gross, net, fee: cents(gross - net),
    refunded: !!purchase.refunded_at,
  }
}

export interface RevenueTotals { gross: number; fees: number; net: number; sales: number; averageNet: number | null; thisMonth: number; lastMonth: number; students: number; returning: number }

export function totals(all: readonly Sale[], now: Date): RevenueTotals {
  const sales = all.filter((sale) => !sale.refunded)
  const sum = (pick: (sale: Sale) => number, list: readonly Sale[] = sales) => cents(list.reduce((total, sale) => total + pick(sale), 0))
  const current = monthKey(now)
  const previous = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1))
  const inMonth = (key: string) => sales.filter((sale) => monthKey(new Date(sale.date)) === key)
  const perStudent = new Map<string, number>()
  for (const sale of sales) if (sale.studentId) perStudent.set(sale.studentId, (perStudent.get(sale.studentId) ?? 0) + 1)
  const net = sum((sale) => sale.net)
  return {
    gross: sum((sale) => sale.gross), fees: sum((sale) => sale.fee), net,
    sales: sales.length,
    averageNet: sales.length > 0 ? cents(net / sales.length) : null,
    thisMonth: sum((sale) => sale.net, inMonth(current)),
    lastMonth: sum((sale) => sale.net, inMonth(previous)),
    students: perStudent.size,
    // Élèves qui ont acheté au moins deux fois
    returning: [...perStudent.values()].filter((count) => count > 1).length,
  }
}

export function monthly(sales: readonly Sale[], now: Date, months = 12): { key: string; label: string; net: number }[] {
  return Array.from({ length: months }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (months - 1 - index), 1)
    const key = monthKey(date)
    return { key, label: date.toLocaleDateString('fr-FR', { month: 'short' }), net: cents(sales.filter((sale) => monthKey(new Date(sale.date)) === key).reduce((total, sale) => total + sale.net, 0)) }
  })
}

export function byType(sales: readonly Sale[]): { type: SaleType; net: number; sales: number }[] {
  return (Object.keys(TYPE_LABEL) as SaleType[]).map((type) => {
    const list = sales.filter((sale) => sale.type === type)
    return { type, sales: list.length, net: cents(list.reduce((total, sale) => total + sale.net, 0)) }
  })
}

/** Les contenus qui rapportent le plus, du premier au dernier. */
export function topContents(sales: readonly Sale[], limit = 5): { key: string; title: string; type: SaleType; net: number; sales: number }[] {
  const map = new Map<string, { key: string; title: string; type: SaleType; net: number; sales: number }>()
  for (const sale of sales) {
    const key = sale.contentId ?? sale.title
    const entry = map.get(key) ?? { key, title: sale.title, type: sale.type, net: 0, sales: 0 }
    entry.net = cents(entry.net + sale.net)
    entry.sales++
    map.set(key, entry)
  }
  return [...map.values()].sort((a, b) => b.net - a.net).slice(0, limit)
}

export function filterSales(sales: readonly Sale[], type: SaleType | 'all', query: string): Sale[] {
  const needle = query.trim().toLowerCase()
  return sales
    .filter((sale) => (type === 'all' || sale.type === type) && (!needle || sale.studentName.toLowerCase().includes(needle) || sale.title.toLowerCase().includes(needle)))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
}

/** Export pour un tableur français : point-virgule, virgule décimale, guillemets doublés. */
export function toCsv(sales: readonly Sale[]): string {
  const cell = (value: string) => `"${value.replace(/"/g, '""')}"`
  const money = (value: number) => value.toFixed(2).replace('.', ',')
  const lines = [['Date', 'Élève', 'Contenu', 'Type', 'Payé par l’élève', 'Frais OnlyPok', 'Net pour toi'].map(cell).join(';')]
  for (const sale of sales) {
    lines.push([new Date(sale.date).toLocaleDateString('fr-FR'), sale.studentName, sale.title, TYPE_LABEL[sale.type], money(sale.gross), money(sale.fee), money(sale.net)].map(cell).join(';'))
  }
  return lines.join('\n')
}

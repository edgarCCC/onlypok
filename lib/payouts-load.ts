import type { SupabaseClient } from '@supabase/supabase-js'
import { feeKindOf } from '@/lib/fees'
import { toCents, type LedgerSale, type LedgerSession, type PayoutRow } from '@/lib/payouts'
import { toSale, type RawPurchase, type SaleType } from '@/app/(coach)/coach/revenue/revenue'

/* Chargement des données de reversement (F3), service role uniquement.
   Lectures en parallèle, paginées par .range (PostgREST plafonne à 1000 lignes).
   Jamais d'IBAN ni de coordonnée de paiement ici. */

const PAGE = 1000

export interface PayoutRecord extends PayoutRow {
  id: string
  reference: string
  createdAt: string
  createdBy: string | null
  voidedBy: string | null
  voidReason: string | null
}
export interface LedgerSaleDetail extends LedgerSale { type: SaleType; title: string }
export interface CoachLedger { sales: LedgerSaleDetail[]; payouts: PayoutRecord[] }

/** Erreur de chargement : `payouts_table_missing` = sql/payouts.sql pas exécuté,
    `refunds_migration_missing` = sql/purchase-refunds.sql pas exécuté (sans refunded_at,
    un remboursement total resterait dû : on refuse de calculer plutôt que de surpayer). */
export type PayoutsLoadCode = 'payouts_table_missing' | 'refunds_migration_missing' | 'read_failed'
export class PayoutsLoadError extends Error {
  constructor(public readonly code: PayoutsLoadCode, message: string) {
    super(message)
  }
}

type DbError = { code?: string; message?: string } | null

/* 42P01 : table inconnue (Postgres) ; PGRST205 : table absente du cache de schéma PostgREST. */
export const isPayoutsTableMissing = (err: DbError): boolean => !!err && (err.code === '42P01' || err.code === 'PGRST205')

/* Même test que lib/purchases.ts (non exporté là-bas) : sql/purchase-refunds.sql pas encore exécuté. */
const isRefundColumnMissing = (err: DbError): boolean =>
  !!err && (err.code === '42703' || err.code === 'PGRST204') && (err.message ?? '').includes('refunded_at')

/* Idem lib/purchases.ts (non importé : il tire next/server) : sql/security-hardening-2026-11.sql pas encore exécuté. */
const isPurchaseTypeColumnMissing = (err: DbError): boolean =>
  !!err && (err.code === '42703' || err.code === 'PGRST204') && (err.message ?? '').includes('content_type')

type Page<T> = PromiseLike<{ data: T[] | null; error: DbError }>

async function fetchAll<T>(page: (from: number, to: number) => Page<T>): Promise<{ rows: T[]; error: DbError }> {
  const rows: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) return { rows, error }
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return { rows, error: null }
  }
}

type PurchaseRow = RawPurchase & { stripe_session_id: string | null; refunded_at?: string | null; formations: { coach_id: string; id: string; title: string | null; content_type: string | null; price: number | null } | null }
type BookingRow = { coach_id: string; status: string | null; scheduled_at: string | null; stripe_session_id: string }
type PayoutDbRow = { id: string; coach_id: string; amount_cents: number; paid_on: string; reference: string; created_at: string; created_by: string | null; voided_at: string | null; voided_by: string | null; void_reason: string | null }

const PURCHASE_FIELDS = 'id, created_at, formation_id, amount_paid, net_amount, platform_fee_pct, stripe_session_id, formations!inner(id, coach_id, title, content_type, price)'

async function loadPurchases(admin: SupabaseClient, coachIds?: string[]) {
  const read = (fields: string) => fetchAll<PurchaseRow>((from, to) => {
    let q = admin.from('formation_purchases').select(fields).order('id').range(from, to)
    if (coachIds) q = q.in('formations.coach_id', coachIds)
    return q.returns<PurchaseRow[]>()
  })
  let result = await read(`${PURCHASE_FIELDS}, refunded_at, content_type`)
  if (isPurchaseTypeColumnMissing(result.error)) {
    console.error('[payouts] formation_purchases.content_type absente (sql/security-hardening-2026-11.sql à exécuter) : type actuel du contenu utilisé')
    result = await read(`${PURCHASE_FIELDS}, refunded_at`)
  }
  if (isRefundColumnMissing(result.error)) {
    console.error('[payouts] refunded_at absente : sql/purchase-refunds.sql à exécuter')
    throw new PayoutsLoadError('refunds_migration_missing', 'Migration sql/purchase-refunds.sql à lancer')
  }
  return result
}

function loadBookings(admin: SupabaseClient, coachIds?: string[]) {
  return fetchAll<BookingRow>((from, to) => {
    let q = admin.from('bookings').select('coach_id, status, scheduled_at, stripe_session_id')
      .not('stripe_session_id', 'is', null).order('id').range(from, to)
    if (coachIds) q = q.in('coach_id', coachIds)
    return q.returns<BookingRow[]>()
  })
}

function loadPayouts(admin: SupabaseClient, coachIds?: string[]) {
  return fetchAll<PayoutDbRow>((from, to) => {
    let q = admin.from('coach_payouts')
      .select('id, coach_id, amount_cents, paid_on, reference, created_at, created_by, voided_at, voided_by, void_reason')
      .order('paid_on', { ascending: false }).order('created_at', { ascending: false }).order('id').range(from, to)
    if (coachIds) q = q.in('coach_id', coachIds)
    return q.returns<PayoutDbRow[]>()
  })
}

/* Séances d'un paiement : bookings.stripe_session_id = session de l'achat pour la 1re,
   puis `${session}_${i}` (lib/bookings.ts). */
function sessionsBySession(bookings: BookingRow[], purchaseSessions: Set<string>): Map<string, LedgerSession[]> {
  const map = new Map<string, LedgerSession[]>()
  for (const b of bookings) {
    const key = purchaseSessions.has(b.stripe_session_id) ? b.stripe_session_id : b.stripe_session_id.replace(/_\d+$/, '')
    if (!purchaseSessions.has(key)) continue
    map.set(key, [...(map.get(key) ?? []), { status: b.status, scheduledAt: b.scheduled_at }])
  }
  return map
}

const ledgerOf = (ledgers: Map<string, CoachLedger>, coachId: string): CoachLedger => {
  const existing = ledgers.get(coachId)
  if (existing) return existing
  const created: CoachLedger = { sales: [], payouts: [] }
  ledgers.set(coachId, created)
  return created
}

/** Ventes et virements par coach (tous, ou seulement `coachIds`). Lève PayoutsLoadError. */
export async function loadLedgers(admin: SupabaseClient, coachIds?: string[]): Promise<Map<string, CoachLedger>> {
  const [purchases, bookings, payouts] = await Promise.all([
    loadPurchases(admin, coachIds), loadBookings(admin, coachIds), loadPayouts(admin, coachIds),
  ])
  if (isPayoutsTableMissing(payouts.error)) throw new PayoutsLoadError('payouts_table_missing', 'Migration sql/payouts.sql à lancer')
  const failed = purchases.error ?? bookings.error ?? payouts.error
  if (failed) throw new PayoutsLoadError('read_failed', failed.code ?? 'unknown')

  const purchaseSessions = new Set(purchases.rows.map(p => p.stripe_session_id).filter((s): s is string => !!s))
  const sessions = sessionsBySession(bookings.rows, purchaseSessions)
  const ledgers = new Map<string, CoachLedger>()

  for (const p of purchases.rows) {
    if (!p.formations) continue
    const saleSessions = p.stripe_session_id ? sessions.get(p.stripe_session_id) ?? [] : []
    /* H1 : type figé à l'achat ; vente ancienne sans type mais avec des séances = coaching. */
    const sale = toSale({ ...p, content_type: p.content_type ?? (saleSessions.length > 0 ? 'coaching' : null) })
    ledgerOf(ledgers, p.formations.coach_id).sales.push({
      id: sale.id, type: sale.type, title: sale.title, kind: feeKindOf(sale.type),
      netCents: toCents(sale.net), paidAt: sale.date, refundedAt: p.refunded_at ?? null,
      sessions: saleSessions,
    })
  }
  for (const r of payouts.rows) {
    ledgerOf(ledgers, r.coach_id).payouts.push({
      id: r.id, amountCents: r.amount_cents, paidOn: r.paid_on, reference: r.reference,
      createdAt: r.created_at, createdBy: r.created_by, voidedBy: r.voided_by, voidedAt: r.voided_at, voidReason: r.void_reason,
    })
  }
  return ledgers
}

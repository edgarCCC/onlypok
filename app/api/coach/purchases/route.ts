import { NextResponse } from 'next/server'
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server'
import { isPurchaseTypeColumnMissing } from '@/lib/purchases'

// GET /api/coach/purchases?limit=20
// Returns recent purchases of the coach's formations (bypasses RLS)
export async function GET(req: Request) {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 })

  const url    = new URL(req.url)
  const limit  = Math.min(Number(url.searchParams.get('limit') ?? '20'), 10000)

  const admin = createAdminSupabaseClient()

  const { data: formations } = await admin
    .from('formations')
    .select('id')
    .eq('coach_id', user.id)

  const formationIds = (formations ?? []).map(f => f.id)
  if (formationIds.length === 0) return NextResponse.json({ purchases: [] })

  const FIELDS = 'id, created_at, formation_id, amount_paid, net_amount, platform_fee_pct, formations(id, title, content_type, price, cal_url), profiles!user_id(id, username, avatar_url)'
  const read = (fields: string) => admin
    .from('formation_purchases')
    .select(fields)
    .in('formation_id', formationIds)
    .order('created_at', { ascending: false })
    .limit(limit)

  let { data: purchases, error } = await read(`${FIELDS}, refunded_at, content_type`)
  /* H1 : type figé à l'achat. Avant sql/security-hardening-2026-11.sql, repli sur le type actuel du contenu. */
  if (isPurchaseTypeColumnMissing(error)) {
    console.error('[coach/purchases] content_type absente (sql/security-hardening-2026-11.sql à exécuter) : type actuel du contenu utilisé')
    ;({ data: purchases, error } = await read(`${FIELDS}, refunded_at`))
  }
  /* Avant sql/purchase-refunds.sql, repli sans refunded_at (comme hasActivePurchase) : remboursements non exclus. */
  if (error && (error.code === '42703' || error.code === 'PGRST204') && (error.message ?? '').includes('refunded_at')) {
    console.error('[coach/purchases] refunded_at absente (sql/purchase-refunds.sql à exécuter) : achats remboursés non exclus')
    ;({ data: purchases, error } = await read(FIELDS))
  }

  if (error) { console.error('[coach/purchases]', error.message); return NextResponse.json({ error: 'Lecture des ventes impossible.' }, { status: 500 }) }

  return NextResponse.json({ purchases: purchases ?? [] })
}

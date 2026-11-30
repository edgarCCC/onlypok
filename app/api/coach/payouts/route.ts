import { NextResponse } from 'next/server'
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server'
import { coachBalance } from '@/lib/payouts'
import { loadLedgers, PayoutsLoadError } from '@/lib/payouts-load'

/* GET /api/coach/payouts → { balance, payouts } du coach connecté (F3).
   payouts : virements non annulés, du plus récent au plus ancien, sans created_by. */
export async function GET() {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 })

  try {
    const ledger = (await loadLedgers(createAdminSupabaseClient(), [user.id])).get(user.id) ?? { sales: [], payouts: [] }
    return NextResponse.json({
      balance: coachBalance(ledger.sales, ledger.payouts, new Date()),
      payouts: ledger.payouts
        .filter(p => !p.voidedAt)
        .map(p => ({ id: p.id, amountCents: p.amountCents, paidOn: p.paidOn, reference: p.reference })),
    })
  } catch (err) {
    if (err instanceof PayoutsLoadError && err.code !== 'read_failed') {
      return NextResponse.json({ error: err.message, code: err.code }, { status: 503 })
    }
    console.error('[coach/payouts] lecture impossible', { coachId: user.id, code: err instanceof PayoutsLoadError ? err.message : 'unknown' })
    return NextResponse.json({ error: 'Lecture des reversements impossible' }, { status: 500 })
  }
}

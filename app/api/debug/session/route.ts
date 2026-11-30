import { NextRequest, NextResponse } from 'next/server'
import Stripe from 'stripe'
import { createAdminSupabaseClient } from '@/lib/supabase/server'
import { assertAdmin } from '@/lib/assert-admin'

// GET /api/debug/session?session_id=cs_xxx
export async function GET(req: NextRequest) {
  // Outil de diagnostic : désactivé hors développement local (404, preview comprise : B4).
  if (process.env.NODE_ENV !== 'development') return new NextResponse(null, { status: 404 })
  if (!await assertAdmin()) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const session_id = req.nextUrl.searchParams.get('session_id')
  if (!session_id) return NextResponse.json({ error: 'Missing session_id' }, { status: 400 })
  // Valide le format Stripe avant toute interpolation dans un filtre .or() (anti-injection PostgREST).
  if (!/^cs_[A-Za-z0-9_]+$/.test(session_id)) {
    return NextResponse.json({ error: 'Invalid session_id' }, { status: 400 })
  }

  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2026-04-22.dahlia' })
  const admin  = createAdminSupabaseClient()

  let session: Stripe.Checkout.Session
  try {
    session = await stripe.checkout.sessions.retrieve(session_id, {
      expand: ['payment_intent'],
    })
  } catch (e: unknown) {
    return NextResponse.json({ error: 'Stripe session not found', detail: e instanceof Error ? e.message : String(e) }, { status: 404 })
  }

  const meta = session.metadata ?? {}
  const pi   = session.payment_intent as Stripe.PaymentIntent | null

  const { data: bookings } = await admin
    .from('bookings')
    .select('id, status, stripe_session_id, student_id, coach_id')
    .or(`stripe_session_id.eq.${session_id},stripe_session_id.like.${session_id}_%`)

  const { data: formation } = meta.formation_id
    ? await admin.from('formations').select('id, title, content_type, coach_id, coaching_packs').eq('id', meta.formation_id).single()
    : { data: null }

  return NextResponse.json({
    stripe: {
      payment_status: session.payment_status,
      payment_intent_status: pi?.status ?? '(not expanded)',
    },
    metadata: {
      formation_id: meta.formation_id,
      user_id:      meta.user_id,
      coach_id:     meta.coach_id || '⚠️ EMPTY',
      content_type: meta.content_type,
      pack_index:   meta.pack_index || '(none)',
    },
    formation: formation ?? '⚠️ NOT FOUND',
    bookings_found: bookings?.length ?? 0,
    bookings,
  })
}

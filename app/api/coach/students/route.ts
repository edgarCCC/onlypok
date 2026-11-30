import { NextResponse } from 'next/server'
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server'

interface BookingRow {
  id: string
  created_at: string
  scheduled_at: string | null
  status: string
  pack_index: number | null
  student_id: string | null
  formations: unknown
}
interface NoteRow { id: string; booking_id: string; notes: string | null; tags: string[] | null; progress_score: number | null }

// GET /api/coach/students
// Returns all purchases + coaching session history with notes for the coach's students
export async function GET() {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 })

  const admin = createAdminSupabaseClient()

  // Coach's formation IDs
  const { data: formations } = await admin
    .from('formations')
    .select('id')
    .eq('coach_id', user.id)

  const formationIds = (formations ?? []).map((f: { id: string }) => f.id)

  // Achats non remboursés. Avant sql/purchase-refunds.sql, repli sans refunded_at (comme hasActivePurchase).
  const readPurchases = async () => {
    const base = () => admin
      .from('formation_purchases')
      .select('id, created_at, formation_id, user_id, amount_paid, formations(id, title, content_type, price), profiles!user_id(id, username, avatar_url)')
      .in('formation_id', formationIds)
      .order('created_at', { ascending: false })
    const res = await base().is('refunded_at', null)
    if (!res.error || !['42703', 'PGRST204'].includes(res.error.code ?? '') || !(res.error.message ?? '').includes('refunded_at')) return res
    console.error('[coach/students] refunded_at absente (sql/purchase-refunds.sql à exécuter) : achats remboursés non exclus')
    return base()
  }

  // Purchases + bookings in parallel
  const [purchasesRes, bookingsRes] = await Promise.all([
    formationIds.length ? readPurchases() : { data: [], error: null },
    admin
      .from('bookings')
      .select('id, created_at, scheduled_at, status, pack_index, student_id, formation_id, formations(id, title)')
      .eq('coach_id', user.id)
      .in('status', ['paid_pending_schedule', 'pending_coach_approval', 'scheduled', 'completed', 'cancelled_late'])
      .order('scheduled_at', { ascending: false }),
  ])

  const bookings = bookingsRes.data ?? []

  // bookings n'a pas de clé étrangère vers profiles : jointure impossible côté
  // PostgREST (PGRST200, la requête entière échouait). Profils lus à part.
  const studentIds = [...new Set(bookings.map((b: BookingRow) => b.student_id).filter(Boolean))]
  const { data: studentProfiles } = studentIds.length
    ? await admin.from('profiles').select('id, username, avatar_url').in('id', studentIds)
    : { data: [] }
  const profileMap = new Map((studentProfiles ?? []).map((p: { id: string }) => [p.id, p] as const))

  // Fetch coaching_sessions notes for all bookings
  const bookingIds = bookings.map((b: BookingRow) => b.id)
  const { data: sessionNotes } = bookingIds.length
    ? await admin
        .from('coaching_sessions')
        .select('id, booking_id, notes, tags, progress_score')
        .in('booking_id', bookingIds)
    : { data: [] }

  const notesMap = new Map((sessionNotes ?? []).map((n: NoteRow) => [n.booking_id, n] as const))

  const enrichedBookings = bookings.map((b: BookingRow) => ({
    id: b.id,
    created_at: b.created_at,
    scheduled_at: b.scheduled_at,
    status: b.status,
    pack_index: b.pack_index,
    student_id: b.student_id,
    formation: Array.isArray(b.formations) ? b.formations[0] ?? null : b.formations ?? null,
    student: profileMap.get(b.student_id ?? '') ?? null,
    notes: notesMap.get(b.id)?.notes ?? '',
    tags: notesMap.get(b.id)?.tags ?? [],
    progress_score: notesMap.get(b.id)?.progress_score ?? null,
  }))

  return NextResponse.json({
    purchases: purchasesRes.data ?? [],
    bookings:  enrichedBookings,
  })
}

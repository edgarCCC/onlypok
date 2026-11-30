import { NextResponse } from 'next/server'
import { createAdminSupabaseClient, createServerSupabaseClient } from '@/lib/supabase/server'
import { REVIEW_REPLY_MAX_LENGTH } from '@/lib/constants'
import { object, readJsonBody, string, uuid } from '@/lib/validate'

/* Réponse publique du coach à un avis. Les colonnes reviews.coach_reply* ne s'écrivent
   qu'ici, en service role (garde SQL : sql/review-replies.sql), après avoir vérifié
   que l'avis vise bien le coach connecté. Une réponse vide retire la réponse. */
const ReplyBody = object({ review_id: uuid(), reply: string({ max: REVIEW_REPLY_MAX_LENGTH }) })

// POST /api/coach/reviews/reply — { review_id, reply }
export async function POST(req: Request) {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthenticated' }, { status: 401 })

  const body = await readJsonBody(req, ReplyBody, { tag: 'coach/reviews/reply' })
  if (!body.ok) return body.response
  const reply = body.data.reply.trim()

  const admin = createAdminSupabaseClient()
  const { data: review, error: readError } = await admin.from('reviews').select('id, coach_id').eq('id', body.data.review_id).maybeSingle()
  if (readError) {
    console.error('[coach/reviews/reply] read failed:', readError.message)
    return NextResponse.json({ error: 'Réponse impossible pour le moment.' }, { status: 500 })
  }
  // Même réponse pour « inconnu » et « pas à toi » : on ne révèle pas l'existence d'un avis
  if (!review || review.coach_id !== user.id) return NextResponse.json({ error: 'Avis introuvable.' }, { status: 404 })

  const coach_reply = reply || null
  const coach_reply_at = reply ? new Date().toISOString() : null
  const { error } = await admin.from('reviews').update({ coach_reply, coach_reply_at }).eq('id', review.id).eq('coach_id', user.id)
  if (error) {
    console.error('[coach/reviews/reply] update failed:', error.message)
    return NextResponse.json({ error: 'Réponse impossible pour le moment.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true, coach_reply, coach_reply_at })
}

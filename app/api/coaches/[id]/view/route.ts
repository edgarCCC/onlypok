import { NextResponse } from 'next/server'
import { rateLimit, tooManyRequests } from '@/lib/rate-limit'
import { createAdminSupabaseClient, createServerSupabaseClient } from '@/lib/supabase/server'
import { isUuid } from '@/lib/validate'

/* Compte une vue du profil public d'un coach. Rien n'est gardé sur le visiteur : seul un compteur par jour augmente
   (sql/profile-views.sql). Le coach qui regarde sa propre page ne compte pas. */
const HOUR = 60 * 60 * 1000
/* Borne d'abus si l'adresse change à chaque requête : au-delà, les vues ne sont plus comptées pendant l'heure. */
const PER_COACH_PER_HOUR = 600

// POST /api/coaches/[id]/view
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isUuid(id)) return NextResponse.json({ error: 'Profil introuvable.' }, { status: 404 })

  // x-real-ip est posé par Vercel, le client ne peut pas le falsifier
  const ip = req.headers.get('x-real-ip') ?? 'unknown'
  // Un même visiteur compte une fois par heure et par coach : recharger la page ne gonfle pas le compteur
  if (!rateLimit(`profile-view:${id}:${ip}`, 1, HOUR).ok) return NextResponse.json({ ok: true, counted: false })
  const perCoach = rateLimit(`profile-view:${id}`, PER_COACH_PER_HOUR, HOUR)
  if (!perCoach.ok) return tooManyRequests(perCoach.retryAfter)

  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (user?.id === id) return NextResponse.json({ ok: true, counted: false })

  const admin = createAdminSupabaseClient()
  const { data: coach } = await admin.from('profiles').select('id').eq('id', id).eq('role', 'coach').maybeSingle()
  if (!coach) return NextResponse.json({ error: 'Profil introuvable.' }, { status: 404 })

  const { error } = await admin.rpc('increment_profile_view', { p_coach: id })
  if (error) {
    // Table absente ou autre panne : la page du coach ne doit pas en souffrir
    console.error('[coaches/view]', error.message)
    return NextResponse.json({ ok: true, counted: false })
  }
  return NextResponse.json({ ok: true, counted: true })
}

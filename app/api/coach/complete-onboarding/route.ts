import { NextResponse } from 'next/server'
import { createAdminSupabaseClient, createServerSupabaseClient } from '@/lib/supabase/server'
import { rateLimit, tooManyRequests } from '@/lib/rate-limit'
import { formFromProfile, onboardingComplete } from '@/app/(coach)/coach/profile/coach-profile'

/**
 * POST /api/coach/complete-onboarding — dernière étape de l'inscription coach (N3b).
 *
 * Seule voie pour passer `onboarding_completed` à true (sql/coach-suspension.sql
 * l'interdit au client) : sans elle, n'importe qui pourrait s'afficher dans
 * l'annuaire sans avoir fini son profil. Le serveur relit le profil enregistré
 * et applique les règles de l'inscription (stepIssues, coach-profile.ts).
 *
 * Pas de corps. Réponses :
 *   200 { ok: true } · 401 non connecté · 403 pas coach ou suspendu
 *   422 { error, issues } profil incomplet · 429 trop de tentatives · 500 lecture ou écriture impossible
 */

const SUSPENDED_COLUMN = 'coach_suspended_at'
const RATE_LIMIT = 10
const RATE_WINDOW_MS = 60_000

export async function POST() {
  const userClient = await createServerSupabaseClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Connecte-toi pour continuer' }, { status: 401 })

  const limit = rateLimit(`coach-complete-onboarding:${user.id}`, RATE_LIMIT, RATE_WINDOW_MS)
  if (!limit.ok) return tooManyRequests(limit.retryAfter)

  const admin = createAdminSupabaseClient()
  // select('*') : marche avec ou sans la colonne de suspension (repli plus bas)
  const read = await admin.from('profiles').select('*').eq('id', user.id).maybeSingle()
  if (read.error) {
    console.error('[coach/complete-onboarding] lecture du profil impossible:', read.error.code, read.error.message)
    return NextResponse.json({ error: 'Lecture du profil impossible, réessaie' }, { status: 500 })
  }

  const profile = read.data as Record<string, unknown> | null
  if (!profile || profile.role !== 'coach') {
    return NextResponse.json({ error: 'Réservé aux comptes coach' }, { status: 403 })
  }
  if (!(SUSPENDED_COLUMN in profile)) {
    console.warn(`[coach/complete-onboarding] colonne ${SUSPENDED_COLUMN} absente (lance sql/coach-suspension.sql) : suspension non vérifiée pour ${user.id}`)
  } else if (profile[SUSPENDED_COLUMN]) {
    return NextResponse.json({ error: 'Action impossible pour ce compte, contacte le support' }, { status: 403 })
  }

  const check = onboardingComplete(formFromProfile(profile))
  if (!check.ok) {
    return NextResponse.json({ error: 'Ton profil est incomplet', issues: check.issues }, { status: 422 })
  }
  if (profile.onboarding_completed === true) return NextResponse.json({ ok: true })

  const { error } = await admin.from('profiles').update({ onboarding_completed: true }).eq('id', user.id).eq('role', 'coach')
  if (error) {
    console.error('[coach/complete-onboarding] écriture impossible:', error.code, error.message)
    return NextResponse.json({ error: 'Publication du profil impossible, réessaie' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}

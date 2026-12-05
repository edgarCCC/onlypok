import { after, NextResponse } from 'next/server'
import { createAdminSupabaseClient, createServerSupabaseClient } from '@/lib/supabase/server'
import { RATE_LIMITS, rateLimitShared, tooManyRequests } from '@/lib/rate-limit'
import { formFromProfile, onboardingComplete } from '@/app/(coach)/coach/profile/coach-profile'
import { sendCoachProfileLiveEmail } from '@/lib/email'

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

export async function POST() {
  const userClient = await createServerSupabaseClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Connecte-toi pour continuer' }, { status: 401 })

  const limit = await rateLimitShared(`coach-complete-onboarding:${user.id}`, RATE_LIMITS.coachOnboarding.limit, RATE_LIMITS.coachOnboarding.windowMs)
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

  // not is true : seul l'appel qui fait passer le drapeau à true reçoit une ligne (pas de doublon d'email si deux appels se croisent)
  const { data: updated, error } = await admin.from('profiles').update({ onboarding_completed: true })
    .eq('id', user.id).eq('role', 'coach').not('onboarding_completed', 'is', true).select('id')
  if (error) {
    console.error('[coach/complete-onboarding] écriture impossible:', error.code, error.message)
    return NextResponse.json({ error: 'Publication du profil impossible, réessaie' }, { status: 500 })
  }
  if ((updated?.length ?? 0) > 0) {
    after(() => sendCoachProfileLiveEmail({ coachId: user.id })
      .catch((err: unknown) => console.error('[coach/complete-onboarding] email error:', err instanceof Error ? err.message : err)))
  }
  return NextResponse.json({ ok: true })
}

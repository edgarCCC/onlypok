import { Suspense } from 'react'
import { createServerSupabaseClient } from '@/lib/supabase/server'
import FormationsPageClient from './FormationsPageClient'

export const metadata = {
  title: 'Formations poker — cours vidéo par des coachs certifiés',
  description:
    'Explore le catalogue de formations poker : MTT, cash game, spin & go. Cours vidéo créés par des coachs aux résultats vérifiés.',
  alternates: { canonical: '/formations' },
}

export default async function FormationsPage() {
  const supabase = await createServerSupabaseClient()

  const [{ data: formations }, { data: reviews }, { data: qualifiedProofs }, { data: coachesRaw }, { data: coachReviews }] = await Promise.all([
    supabase
      .from('formations')
      /* Colonnes explicites : seules celles lues par FormationsPageClient,
         NetflixRow et FormationCard partent vers le navigateur. */
      .select('id, coach_id, title, short_desc, price, level, variant, content_type, video_url, thumbnail_url, thumbnail_crop, duration_minutes, modules_count, created_at, coach:profiles(id, username, avatar_url, is_pro, years_experience, variants)')
      .eq('published', true)
      .order('created_at', { ascending: false }),
    supabase
      .from('reviews')
      .select('rating, category_ratings, coach_id, content_type')
      .limit(500),
    supabase
      .from('coach_proofs')
      .select('coach_id, category')
      .in('category', ['stats', 'longterme'])
      // Badge « vérifié » = preuves RÉELLEMENT validées par un admin, pas juste
      // uploadées. Sans ce filtre, tout coach devenait vérifié dès l'onboarding.
      .eq('validation_status', 'approved'),
    supabase
      .from('profiles')
      .select('id, username, avatar_url, bio, variants, is_pro, years_experience, hourly_rate, coaching_mode, coaching_packages, formations(count)')
      .eq('role', 'coach')
      // Annuaire public : seuls les coachs dont l'onboarding est terminé (N3).
      // Un élève passé coach reste invisible tant qu'il n'a pas finalisé son profil.
      .eq('onboarding_completed', true)
      .order('created_at', { ascending: false }),
    supabase.from('reviews').select('coach_id, rating').limit(2000),
  ])

  // Build set of coach_ids that have BOTH required proof categories
  const proofsByCoach = new Map<string, Set<string>>()
  for (const p of qualifiedProofs ?? []) {
    if (!proofsByCoach.has(p.coach_id)) proofsByCoach.set(p.coach_id, new Set())
    proofsByCoach.get(p.coach_id)!.add(p.category)
  }
  const eligibleCoachIds = new Set(
    [...proofsByCoach.entries()]
      .filter(([, cats]) => cats.has('stats') && cats.has('longterme'))
      .map(([id]) => id)
  )
  // Lien en clair seulement pour le gratuit (bouton « lecture » des cartes) :
  // jamais celui d'une vidéo payante dans le payload (V2).
  const visibleFormations = (formations ?? []).map(f => (f.price === 0 ? f : { ...f, video_url: null }))

  // Annuaire coachs (onglet Coachs) — notes moyennes + flag "Non vérifié"
  const ratingMap: Record<string, { sum: number; count: number }> = {}
  for (const r of coachReviews ?? []) {
    if (!ratingMap[r.coach_id]) ratingMap[r.coach_id] = { sum: 0, count: 0 }
    ratingMap[r.coach_id].sum += r.rating
    ratingMap[r.coach_id].count++
  }
  // Réservation express : première offre coaching publiée de chaque coach
  // (les formations sont triées de la plus récente à la plus ancienne)
  const coachingByCoach = new Map<string, string>()
  for (const f of visibleFormations) {
    // coach_id = coach.id (clé de la jointure), typé sans le tableau de PostgREST
    if ((f.content_type ?? 'formation') === 'coaching' && f.coach && f.coach_id && !coachingByCoach.has(f.coach_id)) {
      coachingByCoach.set(f.coach_id, f.id)
    }
  }

  const coaches = (coachesRaw ?? []).map((c: any) => ({
    ...c,
    unverified: !eligibleCoachIds.has(c.id),
    avgRating: ratingMap[c.id] ? ratingMap[c.id].sum / ratingMap[c.id].count : null,
    reviewCount: ratingMap[c.id]?.count ?? 0,
    coachingFormationId: coachingByCoach.get(c.id) ?? null,
  }))

  const { data: { user } } = await supabase.auth.getUser()
  let userRole: 'coach' | 'student' | null = null
  if (user) {
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single()
    userRole = (profile?.role as 'coach' | 'student') ?? null
  }

  return (
    <Suspense>
      <FormationsPageClient
        initialFormations={visibleFormations}
        initialReviews={reviews ?? []}
        initialUserRole={userRole}
        initialEligibleCoachIds={[...eligibleCoachIds]}
        initialCoaches={coaches}
      />
    </Suspense>
  )
}

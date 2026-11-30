import { cache } from 'react'
import type { Metadata } from 'next'
import Stripe from 'stripe'
import { clip, TITLE_MAX, DESCRIPTION_MAX } from '@/lib/seo'
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server'
import { hasActivePurchase, recordPurchaseFromSession } from '@/lib/purchases'
import { readFormationVideoUrl } from '@/lib/video-columns'
import FormationDetailClient from './FormationDetailClient'
import { notFound } from 'next/navigation'

type ServerSupabase = Awaited<ReturnType<typeof createServerSupabaseClient>>
type LessonRow = { id: string; video_url?: string | null; pdf_url?: string | null } & Record<string, unknown>
type ChapterRow = { formation_lessons?: LessonRow[] } & Record<string, unknown>

/* Programme complet (titres, durées, gratuit/payant) visible par tous, mais
   video_url/pdf_url fournis uniquement pour les leçons que la RLS laisse voir
   à l'utilisateur (gratuites, achetées, coach propriétaire). La formation
   elle-même a déjà été lue via le client user-scoped (publiée ou à soi). */
async function loadProgram(supabase: ServerSupabase, formationId: string): Promise<ChapterRow[]> {
  const admin = createAdminSupabaseClient()
  const [{ data: structure }, { data: unlocked }] = await Promise.all([
    admin
      .from('formation_chapters')
      .select('*, formation_lessons(id, chapter_id, formation_id, title, video_type, duration, is_free, order_index, created_at)')
      .eq('formation_id', formationId)
      .order('order_index'),
    supabase
      .from('formation_lessons')
      .select('id, video_url, pdf_url')
      .eq('formation_id', formationId),
  ])
  const media = new Map((unlocked ?? []).map((l: LessonRow) => [l.id, l]))
  return ((structure ?? []) as ChapterRow[]).map(ch => ({
    ...ch,
    formation_lessons: (ch.formation_lessons ?? []).map(l => ({
      ...l,
      video_url: media.get(l.id)?.video_url ?? null,
      pdf_url:   media.get(l.id)?.pdf_url ?? null,
    })),
  }))
}

async function isAdmin(supabase: ServerSupabase, userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('profiles').select('role').eq('id', userId).maybeSingle()
  if (error) console.error('[formations/:id] lecture du rôle :', error.message)
  return data?.role === 'admin'
}

/* Une seule lecture par requête, partagée par generateMetadata et la page. */
const getFormation = cache(async (id: string) => {
  const supabase = await createServerSupabaseClient()
  return supabase
    .from('formations')
    .select('*, coach:profiles(id, username, bio, avatar_url, created_at, variants, years_experience, rooms, advantages, target_players, is_pro)')
    .eq('id', id)
    .single()
})

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params
  const { data: f } = await getFormation(id)
  if (!f) return { robots: { index: false, follow: false } }

  const coachName: string | null = f.coach?.username ?? null
  const title = clip(f.title ?? 'Formation poker', TITLE_MAX)
  const base = typeof f.description === 'string' && f.description.trim()
    ? f.description
    : `${f.title}${coachName ? ` par ${coachName}` : ''} sur OnlyPok. Apprends des meilleurs, progresse vite.`
  const description = clip(base, DESCRIPTION_MAX)
  const thumbnail: string | null = f.thumbnail_url ?? null

  return {
    title,
    description,
    alternates: { canonical: `/formations/${id}` },
    robots: f.published ? undefined : { index: false, follow: false },
    openGraph: {
      title,
      description,
      url: `/formations/${id}`,
      type: 'website',
      ...(thumbnail ? { images: [{ url: thumbnail }] } : {}),
    },
  }
}

export default async function FormationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ payment?: string; session_id?: string }>
}) {
  const { id } = await params
  const { payment, session_id } = await searchParams
  const supabase = await createServerSupabaseClient()

  const { data: formation, error } = await getFormation(id)

  if (error || !formation) notFound()

  const isFormationType = !formation.content_type || formation.content_type === 'formation'

  const { data: { user } } = await supabase.auth.getUser()

  /* ── Verify Stripe session and record purchase immediately after redirect ─── */
  if (payment === 'success' && session_id && user) {
    try {
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, { apiVersion: '2026-04-22.dahlia' })
      const stripeSession = await stripe.checkout.sessions.retrieve(session_id)

      if (
        stripeSession.payment_status === 'paid' &&
        stripeSession.metadata?.user_id === user.id &&
        stripeSession.metadata?.formation_id === id
      ) {
        // Admin client bypasses RLS — upsert server-verified via session Stripe
        const admin = createAdminSupabaseClient()
        const { error: purchaseError } = await recordPurchaseFromSession(admin, stripeSession)
        if (purchaseError) console.error('[formations/:id] purchase upsert failed:', purchaseError.message)
      }
    } catch (e) {
      // Non-blocking — le webhook couvre ce cas en prod
      console.error('[formations/:id] verify redirect failed:', e instanceof Error ? e.message : e)
    }
  }

  const results = await Promise.allSettled([
    /* 0 — chapters (formation type only) */
    isFormationType ? loadProgram(supabase, id) : Promise.resolve([]),

    /* 1 — coach proofs */
    formation.coach?.id
      ? supabase.from('coach_proofs').select('*').eq('coach_id', formation.coach.id).eq('validation_status', 'approved').order('order_index').then(r => r.data ?? [])
      : Promise.resolve([]),

    /* 2 — reviews */
    formation.coach?.id
      ? supabase
          .from('reviews')
          .select('*, student:profiles!student_id(username, avatar_url, created_at)')
          .eq('coach_id', formation.coach.id)
          .order('created_at', { ascending: false })
          .limit(20)
          .then(r => r.data ?? [])
      : Promise.resolve([]),

    /* 3 — co-coaches */
    (formation.co_coach_ids as string[] | undefined)?.length
      ? supabase.from('profiles').select('id, username').in('id', formation.co_coach_ids).then(r => r.data ?? [])
      : Promise.resolve([]),

    /* 4 — purchase status */
    user
      ? hasActivePurchase(supabase, id, user.id).then(bought => bought || formation.price === 0)
      : Promise.resolve(formation.price === 0),
  ])

  const val = (i: number, fallback: unknown) =>
    results[i].status === 'fulfilled' ? (results[i] as PromiseFulfilledResult<unknown>).value : fallback

  const chapters      = val(0, []) as any[]
  const proofs        = val(1, []) as any[]
  const reviews       = val(2, []) as any[]
  const coCoaches     = val(3, []) as any[]
  const hasPurchased  = val(4, formation.price === 0) as boolean
  const userHasReview = user ? reviews.some((rv: any) => rv.student_id === user.id) : false

  /* Vidéo d'une formation « video » : le lien ne part vers le navigateur que
     pour qui a le droit (gratuite ou achetée, coach propriétaire, admin) ;
     formations.video_url est retiré de l'objet sérialisé dans tous les cas. */
  const { video_url: legacyVideoUrl, ...publicFormation } = formation
  const canWatchVideo = formation.content_type === 'video'
    && (hasPurchased || (!!user && (formation.coach_id === user.id || await isAdmin(supabase, user.id))))
  const videoUrl = canWatchVideo
    ? await readFormationVideoUrl(supabase, id, legacyVideoUrl).catch((e: unknown) => {
        console.error('[formations/:id]', e instanceof Error ? e.message : e)
        return null // lecture ratée : encart verrouillé plutôt qu'une page en erreur
      })
    : null

  return (
    <FormationDetailClient
      formationId={id}
      initialFormation={publicFormation}
      videoUrl={videoUrl}
      initialChapters={chapters}
      initialReviews={reviews}
      initialProofs={proofs}
      initialCoCoaches={coCoaches}
      initialHasPurchased={hasPurchased}
      initialUserHasReview={userHasReview}
    />
  )
}

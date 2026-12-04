import { NextResponse } from 'next/server'
import { RATE_LIMITS, rateLimitShared, tooManyRequests } from '@/lib/rate-limit'
import { createServerSupabaseClient } from '@/lib/supabase/server'
import { boolean, object, optional, readJsonBody, uuid, type Validator } from '@/lib/validate'
import { hasActivePurchase } from '@/lib/purchase-access'
import { MAX_DURATION_SECONDS, capRanges, isWatched, sameVideoDuration, sanitizeRanges, watchedRatio, watchedSeconds } from '@/lib/video-progress'

/* Progression d'une vidéo par l'élève connecté (sql/video-progress.sql).
   - Envoi automatique pendant la lecture : { formationId, lessonId|null, position, duration, ranges }.
     Les plages reçues s'ajoutent à celles déjà enregistrées ; la vidéo est validée à 90 % regardés
     (lib/video-progress.ts) et ne se dévalide jamais toute seule.
   - Bascule manuelle « vue / pas vue » : { formationId, lessonId|null, completed }. Décocher remet le
     visionnage à zéro, sinon la vidéo se revaliderait au prochain envoi.
   lessonId null = formation de type « vidéo » (une seule vidéo, pas de leçon).
   L'accès est vérifié avec le client de l'élève : une leçon invisible pour lui (RLS lessons_select :
   gratuite, achetée et non remboursée, coach, admin) n'accepte aucune progression.
   Appelée aussi en fetch keepalive à la fermeture de la page (même JSON). */

const finite = (min: number, max: number): Validator<number> => (value, field = 'valeur') =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? { ok: true, data: value }
    : { ok: false, errors: [{ field, message: `nombre entre ${min} et ${max} attendu` }] }
const raw: Validator<unknown> = (value) => ({ ok: true, data: value })

const BODY = object({
  formationId: uuid(),
  lessonId: optional(uuid()),
  position: optional(finite(0, MAX_DURATION_SECONDS)),
  duration: optional(finite(1, MAX_DURATION_SECONDS)),
  ranges: optional(raw),
  completed: optional(boolean()),
})

type Supabase = Awaited<ReturnType<typeof createServerSupabaseClient>>

/** La leçon (ou la vidéo de la formation) est-elle accessible à cet élève ? */
async function canTrack(supabase: Supabase, userId: string, formationId: string, lessonId: string | null): Promise<boolean> {
  if (lessonId) {
    const { data: lesson } = await supabase
      .from('formation_lessons').select('id, chapter:formation_chapters(formation_id)')
      .eq('id', lessonId).maybeSingle()
    const chapter = Array.isArray(lesson?.chapter) ? lesson.chapter[0] : lesson?.chapter
    return Boolean(lesson) && chapter?.formation_id === formationId
  }
  const { data: formation } = await supabase
    .from('formations').select('id, price, coach_id, content_type').eq('id', formationId).maybeSingle()
  if (!formation || formation.content_type !== 'video') return false
  if (Number(formation.price ?? 0) === 0 || formation.coach_id === userId) return true
  return hasActivePurchase(supabase, formationId, userId).catch(() => false)
}

// POST /api/progress
export async function POST(req: Request) {
  const supabase = await createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401 })

  const limit = await rateLimitShared(`progress:${user.id}`, RATE_LIMITS.progress.limit, RATE_LIMITS.progress.windowMs)
  if (!limit.ok) return tooManyRequests(limit.retryAfter)

  const body = await readJsonBody(req, BODY, { tag: 'progress', maxBytes: 16_384 })
  if (!body.ok) return body.response
  const { formationId, lessonId: lesson, position, duration, ranges, completed } = body.data
  const lessonId = lesson ?? null
  const manual = typeof completed === 'boolean'
  if (!manual && (typeof position !== 'number' || typeof duration !== 'number')) {
    return NextResponse.json({ error: 'Position et durée requises.' }, { status: 400 })
  }

  if (!(await canTrack(supabase, user.id, formationId, lessonId))) {
    return NextResponse.json({ error: 'Contenu inaccessible.' }, { status: 403 })
  }

  const existingQuery = supabase.from('formation_progress')
    .select('completed, completed_at, duration_seconds, watched_ranges')
    .eq('user_id', user.id).eq('formation_id', formationId)
  const { data: existing, error: readError } = await (lessonId ? existingQuery.eq('lesson_id', lessonId) : existingQuery.is('lesson_id', null)).maybeSingle()
  if (readError) {
    console.error('[progress] lecture', readError.code)
    return NextResponse.json({ error: 'Progression indisponible.' }, { status: 503 })
  }

  const now = new Date().toISOString()
  let row: Record<string, unknown>
  let done: boolean
  let ratio = 0

  if (manual) {
    done = completed
    row = done
      ? { completed: true, completed_at: existing?.completed_at ?? now }
      : { completed: false, completed_at: null, watched_ranges: [], watched_seconds: 0 }
  } else {
    const total = duration as number
    const incoming = sanitizeRanges(ranges ?? [], total)
    if (!incoming) return NextResponse.json({ error: 'Plages de visionnage invalides.' }, { status: 400 })
    // Durée très différente : la vidéo a été remplacée par le coach, l'ancien visionnage ne vaut plus
    const previous = sameVideoDuration(Number(existing?.duration_seconds ?? 0), total)
      ? sanitizeRanges(existing?.watched_ranges ?? [], total) ?? []
      : []
    const merged = capRanges([...previous, ...incoming])
    done = Boolean(existing?.completed) || isWatched(merged, total)
    ratio = watchedRatio(merged, total)
    row = {
      position_seconds: Math.min(position as number, total),
      duration_seconds: total,
      watched_ranges: merged,
      watched_seconds: watchedSeconds(merged, total),
      // Un envoi automatique ne repasse jamais une vidéo à « non vue » : sans validation, les colonnes ne sont pas
      // écrites, si bien qu'un envoi concurrent lu avant une validation ne l'efface pas
      ...(done ? { completed: true, completed_at: existing?.completed_at ?? now } : {}),
    }
  }

  const { error: writeError } = await supabase.from('formation_progress').upsert(
    { user_id: user.id, formation_id: formationId, lesson_id: lessonId, ...row, updated_at: now },
    { onConflict: 'user_id,formation_id,lesson_id' },
  )
  if (writeError) {
    console.error('[progress] écriture', writeError.code)
    return NextResponse.json({ error: 'Progression non enregistrée.' }, { status: 503 })
  }
  return NextResponse.json({ ok: true, completed: done, watchedRatio: Math.round(ratio * 1000) / 1000 })
}

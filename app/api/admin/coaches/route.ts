import { after, NextResponse } from 'next/server'
import { createAdminSupabaseClient } from '@/lib/supabase/server'
import { assertAdmin } from '@/lib/assert-admin'
import { decryptPaymentField } from '@/lib/crypto'
import { object, readJsonBody, uuid } from '@/lib/validate'
import { sendCoachSuspendedEmail } from '@/lib/email'

/* Vue admin des profils coachs.
   GET /api/admin/coaches            → liste + compteurs (formations, preuves)
   GET /api/admin/coaches?id=<uuid>  → détail complet, coordonnées de paiement déchiffrées
   POST /api/admin/coaches { id }    → rétrograde le coach en élève, le suspend et dépublie ses contenus (N3b) */

const LIST_FIELDS =
  'id, username, email, avatar_url, created_at, is_pro, years_experience, phone, ' +
  'city, country, is_company, company_name, siret, vat_number, preferred_payment'

export async function GET(req: Request) {
  const user = await assertAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminSupabaseClient()
  const { searchParams } = new URL(req.url)
  const coachId = searchParams.get('id')

  /* ── Détail d'un coach (avec paiement déchiffré) ── */
  if (coachId) {
    const { data: profile, error } = await admin
      .from('profiles')
      .select('*')
      .eq('id', coachId)
      .single()

    if (error || !profile) {
      return NextResponse.json({ error: 'Coach introuvable' }, { status: 404 })
    }

    return NextResponse.json({
      coach: {
        ...profile,
        iban:           decryptPaymentField(profile.iban),
        paypal_email:   decryptPaymentField(profile.paypal_email),
        stripe_account: decryptPaymentField(profile.stripe_account),
        revolut_tag:    decryptPaymentField(profile.revolut_tag),
        payment_notes:  decryptPaymentField(profile.payment_notes),
      },
    })
  }

  /* ── Liste des coachs + compteurs ── */
  const [coachesRes, formationsRes, proofsRes] = await Promise.all([
    admin.from('profiles').select(LIST_FIELDS).eq('role', 'coach').order('created_at', { ascending: false })
      .returns<Record<string, unknown>[]>(),
    admin.from('formations').select('coach_id'),
    admin.from('coach_proofs').select('coach_id, validation_status'),
  ])

  if (coachesRes.error) {
    console.error('[admin/coaches]', coachesRes.error.message)
    return NextResponse.json({ error: 'Lecture des coachs impossible.' }, { status: 500 })
  }

  const formationCounts: Record<string, number> = {}
  for (const f of formationsRes.data ?? []) {
    if (f.coach_id) formationCounts[f.coach_id] = (formationCounts[f.coach_id] ?? 0) + 1
  }

  const proofCounts: Record<string, { pending: number; approved: number; rejected: number }> = {}
  for (const p of proofsRes.data ?? []) {
    if (!p.coach_id) continue
    const c = (proofCounts[p.coach_id] ??= { pending: 0, approved: 0, rejected: 0 })
    if (p.validation_status === 'pending')  c.pending++
    if (p.validation_status === 'approved') c.approved++
    if (p.validation_status === 'rejected') c.rejected++
  }

  const coaches = (coachesRes.data ?? []).map((c: Record<string, unknown>) => ({
    ...c,
    formations_count: formationCounts[c.id as string] ?? 0,
    proofs: proofCounts[c.id as string] ?? { pending: 0, approved: 0, rejected: 0 },
  }))

  return NextResponse.json({ coaches })
}

const SUSPENDED_COLUMN = 'coach_suspended_at'
const MISSING_COLUMN_CODES = new Set(['PGRST204', '42703'])
const SuspendBody = object({ id: uuid() })

/* Rétrogradation : role élève, retiré de l'annuaire, et suspendu pour que
   POST /api/coach/apply refuse un retour. Repli tant que sql/coach-suspension.sql
   n'est pas lancé : rétrogradation sans le drapeau, journalisée. */
export async function POST(req: Request) {
  const user = await assertAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await readJsonBody(req, SuspendBody, { tag: 'admin/coaches' })
  if (!body.ok) return body.response

  const admin = createAdminSupabaseClient()
  const demote = (extra: Record<string, unknown>) => admin
    .from('profiles')
    .update({ role: 'student', onboarding_completed: false, ...extra })
    .eq('id', body.data.id)
    .eq('role', 'coach')
    .select('id')

  let suspended = true
  let result = await demote({ [SUSPENDED_COLUMN]: new Date().toISOString() })
  if (result.error && MISSING_COLUMN_CODES.has(result.error.code) && result.error.message.includes(SUSPENDED_COLUMN)) {
    console.warn(`[admin/coaches] colonne ${SUSPENDED_COLUMN} absente (lance sql/coach-suspension.sql) : ${body.data.id} rétrogradé SANS suspension, il peut redevenir coach`)
    suspended = false
    result = await demote({})
  }
  if (result.error) {
    console.error('[admin/coaches] rétrogradation impossible:', result.error.code, result.error.message)
    return NextResponse.json({ error: 'Rétrogradation impossible' }, { status: 500 })
  }
  const demotedNow = (result.data?.length ?? 0) > 0
  if (demotedNow) {
    // Une seule fois : un nouvel essai (déjà élève) ne change aucune ligne et ne renvoie rien.
    after(() => sendCoachSuspendedEmail({ coachId: body.data.id })
      .catch((err: unknown) => console.error('[admin/coaches] email error:', err instanceof Error ? err.message : err)))
  } else {
    // Déjà rétrogradé (nouvel essai après un échec de dépublication) : on continue, sinon 404.
    const { data: current } = await admin.from('profiles').select('role').eq('id', body.data.id).maybeSingle()
    if (current?.role !== 'student') return NextResponse.json({ error: 'Coach introuvable' }, { status: 404 })
  }

  // Ses contenus sortent du catalogue ; la policy formations_update_own l'empêche de les republier.
  const unpublish = await admin
    .from('formations')
    .update({ published: false })
    .eq('coach_id', body.data.id)
    .eq('published', true)
    .select('id')
  if (unpublish.error) {
    console.error('[admin/coaches] dépublication impossible pour', body.data.id, unpublish.error.code, unpublish.error.message)
    return NextResponse.json({ ok: true, suspended, unpublished: null, error: 'Rétrogradé, mais contenus encore en ligne : réessaie' }, { status: 500 })
  }
  return NextResponse.json({ ok: true, suspended, unpublished: unpublish.data?.length ?? 0 })
}

import { NextResponse } from 'next/server'
import { createAdminSupabaseClient } from '@/lib/supabase/server'
import { assertAdmin } from '@/lib/assert-admin'
import { coachBalance, isDuplicatePayout, PAYOUT_MAX_ABS_CENTS, payoutTargetCheck } from '@/lib/payouts'
import { isPayoutsTableMissing, loadLedgers, PayoutsLoadError } from '@/lib/payouts-load'
import { int, isPlainObject, object, oneOf, readJsonBody, string, uuid, type Infer, type Validator } from '@/lib/validate'

/* Reversements aux coachs (F3), virements manuels.
   GET  /api/admin/payouts                → { coaches: [{ id, username, preferred_payment, ...Balance }] }, reste décroissant
   GET  /api/admin/payouts?coach_id=<id>  → idem pour ce coach + payouts (annulés compris) + sales (détail)
   POST /api/admin/payouts { action: 'record', coach_id, amount_cents, paid_on, reference } → 201 { payout }
        amount_cents signé, ≠ 0 : négatif = « virement négatif » (argent rendu, correction), voir lib/payouts.ts.
        409 si la même référence est déjà active pour ce coach ; 404 profil absent ; 422 ni ventes ni virements.
   POST /api/admin/payouts { action: 'void', id, reason }                                    → 200 { payout }
   Jamais d'IBAN ici (déchiffré seulement par GET /api/admin/coaches?id=). Journaux : id du coach et code d'erreur. */

const TAG = 'admin/payouts'
const MISSING_TABLE = 'Migration sql/payouts.sql à lancer'

const missingTable = () => NextResponse.json({ error: MISSING_TABLE, code: 'payouts_table_missing' }, { status: 503 })

function loadFailed(err: unknown, coachId?: string) {
  if (err instanceof PayoutsLoadError && err.code !== 'read_failed') {
    return NextResponse.json({ error: err.message, code: err.code }, { status: 503 })
  }
  console.error(`[${TAG}] lecture impossible`, { coachId, code: err instanceof PayoutsLoadError ? err.message : 'unknown' })
  return NextResponse.json({ error: 'Lecture des reversements impossible' }, { status: 500 })
}

type CoachProfile = { id: string; username: string | null; preferred_payment: string | null }

export async function GET(req: Request) {
  const user = await assertAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminSupabaseClient()
  const rawId = new URL(req.url).searchParams.get('coach_id')
  const parsedId = rawId === null ? null : uuid()(rawId, 'coach_id')
  if (parsedId && !parsedId.ok) return NextResponse.json({ error: 'coach_id invalide' }, { status: 400 })
  const coachId = parsedId?.ok ? parsedId.data : null

  let ledgers
  try {
    ledgers = await loadLedgers(admin, coachId ? [coachId] : undefined)
  } catch (err) {
    return loadFailed(err, coachId ?? undefined)
  }

  /* Coachs actuels, plus ceux qui ne le sont plus mais ont des ventes ou des virements (argent encore dû). */
  const profilesQuery = admin.from('profiles').select('id, username, preferred_payment')
  const { data: coaches, error } = coachId
    ? await profilesQuery.eq('id', coachId).returns<CoachProfile[]>()
    : await profilesQuery.eq('role', 'coach').returns<CoachProfile[]>()
  if (error) {
    console.error(`[${TAG}] profils illisibles`, { code: error.code })
    return NextResponse.json({ error: 'Lecture des coachs impossible' }, { status: 500 })
  }
  const profiles = [...(coaches ?? [])]
  const missing = [...ledgers.keys()].filter(id => !profiles.some(p => p.id === id))
  if (missing.length > 0) {
    const extra = await admin.from('profiles').select('id, username, preferred_payment').in('id', missing).returns<CoachProfile[]>()
    if (extra.error) console.error(`[${TAG}] profils hors rôle coach illisibles`, { code: extra.error.code })
    profiles.push(...(extra.data ?? []))
  }
  if (coachId && profiles.length === 0) return NextResponse.json({ error: 'Coach introuvable' }, { status: 404 })

  const now = new Date()
  const rows = profiles.map(p => {
    const ledger = ledgers.get(p.id) ?? { sales: [], payouts: [] }
    return { id: p.id, username: p.username, preferred_payment: p.preferred_payment, ...coachBalance(ledger.sales, ledger.payouts, now) }
  }).sort((a, b) => b.remainingCents - a.remainingCents)

  if (!coachId) return NextResponse.json({ coaches: rows })
  const ledger = ledgers.get(coachId) ?? { sales: [], payouts: [] }
  return NextResponse.json({ coach: rows[0], payouts: ledger.payouts, sales: ledger.sales })
}

/* ── POST : enregistrer ou annuler un virement ─────────────────────────────── */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

const boundedCents = int({ min: -PAYOUT_MAX_ABS_CENTS, max: PAYOUT_MAX_ABS_CENTS })
const nonZeroCents: Validator<number> = (value, field = 'amount_cents') =>
  value === 0 ? { ok: false, errors: [{ field, message: 'montant non nul attendu' }] } : boundedCents(value, field)

const recordSchema = object({
  action: oneOf(['record'] as const),
  coach_id: uuid(),
  amount_cents: nonZeroCents,
  paid_on: string({ min: 10, max: 10, pattern: DATE_RE }),
  reference: string({ min: 1, max: 140 }),
})
const voidSchema = object({
  action: oneOf(['void'] as const),
  id: uuid(),
  reason: string({ min: 1, max: 300 }),
})
const bodySchema: Validator<Infer<typeof recordSchema> | Infer<typeof voidSchema>> = (value, field) =>
  isPlainObject(value) && value.action === 'void' ? voidSchema(value, field) : recordSchema(value, field)

/** Date du jour à Paris, YYYY-MM-DD (en-CA formate ainsi). */
const todayInParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
const isRealDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso
}

const PAYOUT_FIELDS = 'id, coach_id, amount_cents, paid_on, reference, created_at, voided_at, voided_by, void_reason'

export async function POST(req: Request) {
  const user = await assertAdmin()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await readJsonBody(req, bodySchema, { tag: TAG })
  if (!body.ok) return body.response
  const admin = createAdminSupabaseClient()
  const input = body.data

  if (input.action === 'void') {
    const { data, error } = await admin.from('coach_payouts')
      .update({ voided_at: new Date().toISOString(), voided_by: user.id, void_reason: input.reason })
      .eq('id', input.id).is('voided_at', null)
      .select(PAYOUT_FIELDS)
    if (isPayoutsTableMissing(error)) return missingTable()
    if (error) {
      console.error(`[${TAG}] annulation impossible`, { code: error.code })
      return NextResponse.json({ error: 'Annulation impossible' }, { status: 500 })
    }
    if (!data?.length) return NextResponse.json({ error: 'Virement introuvable ou déjà annulé' }, { status: 409 })
    return NextResponse.json({ payout: data[0] })
  }

  if (!isRealDate(input.paid_on)) return NextResponse.json({ error: 'Date de virement invalide' }, { status: 400 })
  if (input.paid_on > todayInParis()) return NextResponse.json({ error: 'Date de virement dans le futur' }, { status: 400 })

  const [profileRes, formationsRes, payoutsRes] = await Promise.all([
    admin.from('profiles').select('role').eq('id', input.coach_id).maybeSingle(),
    admin.from('formations').select('id', { count: 'exact', head: true }).eq('coach_id', input.coach_id),
    admin.from('coach_payouts').select('id', { count: 'exact', head: true }).eq('coach_id', input.coach_id),
  ])
  if (isPayoutsTableMissing(payoutsRes.error)) return missingTable()
  const readError = profileRes.error ?? formationsRes.error ?? payoutsRes.error
  if (readError) {
    console.error(`[${TAG}] profil illisible`, { coachId: input.coach_id, code: readError.code })
    return NextResponse.json({ error: 'Lecture du coach impossible' }, { status: 500 })
  }
  const target = payoutTargetCheck({
    exists: !!profileRes.data, role: profileRes.data?.role ?? null,
    formationsCount: formationsRes.count ?? 0, payoutsCount: payoutsRes.count ?? 0,
  })
  if (target === 'not_found') return NextResponse.json({ error: 'Coach introuvable' }, { status: 404 })
  if (target === 'no_activity') return NextResponse.json({ error: 'Ce profil n’a ni ventes ni virements' }, { status: 422 })

  const { data, error } = await admin.from('coach_payouts').insert({
    coach_id: input.coach_id, amount_cents: input.amount_cents, paid_on: input.paid_on,
    reference: input.reference, created_by: user.id,
  }).select(PAYOUT_FIELDS).single()
  if (isPayoutsTableMissing(error)) return missingTable()
  if (isDuplicatePayout(error)) return NextResponse.json({ error: 'Virement déjà enregistré', code: 'duplicate_reference' }, { status: 409 })
  if (error) {
    console.error(`[${TAG}] enregistrement impossible`, { coachId: input.coach_id, code: error.code })
    return NextResponse.json({ error: 'Enregistrement impossible' }, { status: 500 })
  }
  return NextResponse.json({ payout: data }, { status: 201 })
}

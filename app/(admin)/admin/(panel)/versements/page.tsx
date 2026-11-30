'use client'
import { useCallback, useEffect, useId, useState } from 'react'
import { Banknote, ChevronDown, ChevronUp, Eye, Loader2, AlertTriangle, RotateCcw } from 'lucide-react'
import type { Balance } from '@/lib/payouts'

/* Versements (F3) : virements manuels aux coachs. Les routes font foi : /api/admin/payouts (montants en centimes).
   Un montant négatif est un « virement négatif » qui augmente le reste ; un trop-versé se retient avec un virement positif. */

const CREAM  = 'var(--text)'
const SILVER = 'var(--text-2)'
const VIOLET = 'var(--brand)'
const CARD   = 'color-mix(in srgb, var(--brand) 3%, transparent)'
const BORDER = 'color-mix(in srgb, var(--brand) 8%, transparent)'

type CoachBalance = Balance & { id: string; username: string | null; preferred_payment: string | null }
type Payout = { id: string; amountCents: number; paidOn: string; reference: string; createdAt: string; voidedAt: string | null; voidReason: string | null }
type Draft = { paidOn: string; amount: string; reference: string }
type ApiError = { status: number; error?: string; code?: string }

const MIGRATION_FILE: Record<string, string> = {
  payouts_table_missing: 'sql/payouts.sql',
  refunds_migration_missing: 'sql/purchase-refunds.sql',
}

const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
/** Montant signé : le « − » typographique, jamais le tiret court. */
const eur = (cents: number) => (cents < 0 ? `− ${money.format(-cents / 100)}` : money.format(cents / 100))
const todayInParis = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date())
const dayText = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })

/** « 1 234,56 » ou « -50 » → centimes entiers ; null si illisible ou nul. */
function eurosToCents(input: string): number | null {
  const clean = input.replace(/[\s  €]/g, '').replace(',', '.').replace('−', '-')
  if (!/^-?\d+(\.\d{1,2})?$/.test(clean)) return null
  const cents = Math.round(Number(clean) * 100)
  return cents === 0 ? null : cents
}
const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',')

async function call<T>(url: string, body?: unknown): Promise<{ ok: true; data: T } | { ok: false; err: ApiError }> {
  try {
    const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const json = await res.json().catch(() => ({}))
    return res.ok ? { ok: true, data: json as T } : { ok: false, err: { status: res.status, error: json.error, code: json.code } }
  } catch {
    return { ok: false, err: { status: 0, error: 'Erreur réseau' } }
  }
}

/** Message affiché ; null quand c'est une migration manquante, signalée par le bandeau de la page. */
function messageOf(err: ApiError, onMigration: (code: string) => void, action: 'record' | 'void' | 'read'): string | null {
  if (err.status === 503 && err.code && MIGRATION_FILE[err.code]) { onMigration(err.code); return null }
  if (err.status === 409 && action === 'record') return 'Virement déjà enregistré'
  return err.error ?? `Erreur ${err.status}`
}

const btn = (tone: 'brand' | 'quiet'): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 34, padding: '7px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer',
  ...(tone === 'brand'
    ? { background: 'color-mix(in srgb, var(--brand) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 32%, transparent)', color: VIOLET }
    : { background: 'none', border: `1px solid ${BORDER}`, color: SILVER }),
})
const field: React.CSSProperties = { width: '100%', minHeight: 38, padding: '8px 10px', background: 'var(--bg)', border: `1px solid ${BORDER}`, borderRadius: 8, color: CREAM, fontSize: 13 }
const label: React.CSSProperties = { display: 'grid', gap: 4, fontSize: 11, fontWeight: 600, color: SILVER }
const caps: React.CSSProperties = { fontSize: 11, fontWeight: 700, color: SILVER, letterSpacing: '0.06em', textTransform: 'uppercase', margin: '0 0 8px' }

function Figure({ name, cents, tone }: { name: string; cents: number; tone?: 'wrong' }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'var(--text-3)' }}>{name}</div>
      <div style={{ fontSize: 14, fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: tone ? 'var(--wrong)' : CREAM, whiteSpace: 'nowrap' }}>{eur(cents)}</div>
    </div>
  )
}

function PayoutHistory({ payouts, busy, onCorrect }: { payouts: Payout[]; busy: boolean; onCorrect: (p: Payout, reason: string) => void }) {
  const [voiding, setVoiding] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  if (payouts.length === 0) return <p style={{ fontSize: 12, color: SILVER, margin: 0 }}>Aucun virement enregistré.</p>
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0, borderTop: `1px solid ${BORDER}` }}>
      {payouts.map(p => (
        <li key={p.id} style={{ padding: '10px 0', borderBottom: `1px solid ${BORDER}`, fontSize: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 12px' }}>
            <span style={{ color: SILVER, minWidth: 92 }}>{dayText(p.paidOn)}</span>
            <span style={{ flex: 1, minWidth: 120, color: CREAM, overflowWrap: 'anywhere', textDecoration: p.voidedAt ? 'line-through' : undefined, opacity: p.voidedAt ? 0.6 : 1 }}>{p.reference}</span>
            <span style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: CREAM, textDecoration: p.voidedAt ? 'line-through' : undefined, opacity: p.voidedAt ? 0.6 : 1 }}>{eur(p.amountCents)}</span>
            {!p.voidedAt && voiding !== p.id && (
              <button type="button" style={btn('quiet')} disabled={busy} onClick={() => { setVoiding(p.id); setReason('') }}>
                <RotateCcw size={12} aria-hidden="true" /> Corriger
              </button>
            )}
          </div>
          {p.voidedAt && <div style={{ marginTop: 4, color: 'var(--text-3)' }}>Annulé le {new Date(p.voidedAt).toLocaleDateString('fr-FR')} : {p.voidReason ?? 'sans motif'}</div>}
          {voiding === p.id && (
            <form style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 8, marginTop: 8 }}
              onSubmit={e => { e.preventDefault(); if (reason.trim()) { onCorrect(p, reason.trim()); setVoiding(null) } }}>
              <label style={{ ...label, flex: 1, minWidth: 200 }}>
                Motif de l’annulation
                <input autoFocus required maxLength={300} value={reason} onChange={e => setReason(e.target.value)} placeholder="Montant erroné, mauvaise date…" style={field} />
              </label>
              <button type="submit" style={btn('brand')} disabled={busy || !reason.trim()}>Annuler et corriger</button>
              <button type="button" style={btn('quiet')} onClick={() => setVoiding(null)}>Garder</button>
            </form>
          )}
        </li>
      ))}
    </ul>
  )
}

function CoachPayouts({ coach, onChanged, onMigration }: { coach: CoachBalance; onChanged: () => void; onMigration: (code: string) => void }) {
  const ids = useId()
  const [open, setOpen] = useState(false)
  const [payouts, setPayouts] = useState<Payout[] | null>(null)
  const [readErr, setReadErr] = useState('')
  const [draft, setDraft] = useState<Draft>({ paidOn: todayInParis(), amount: '', reference: '' })
  const [busy, setBusy] = useState(false)
  const [formErr, setFormErr] = useState('')
  const [notice, setNotice] = useState('')
  const [iban, setIban] = useState<string | null | undefined>(undefined)
  const [ibanErr, setIbanErr] = useState('')

  const load = useCallback(async () => {
    setReadErr('')
    const res = await call<{ payouts: Payout[] }>(`/api/admin/payouts?coach_id=${coach.id}`)
    if (res.ok) setPayouts([...res.data.payouts].sort((a, b) => b.paidOn.localeCompare(a.paidOn) || b.createdAt.localeCompare(a.createdAt)))
    else setReadErr(messageOf(res.err, onMigration, 'read') ?? 'Migration SQL manquante')
  }, [coach.id, onMigration])

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next && payouts === null) void load()
  }

  const record = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormErr(''); setNotice('')
    const amountCents = eurosToCents(draft.amount)
    if (amountCents === null) { setFormErr('Montant invalide : un nombre non nul, deux décimales au plus (ex. 120,50).'); return }
    setBusy(true)
    const res = await call('/api/admin/payouts', { action: 'record', coach_id: coach.id, amount_cents: amountCents, paid_on: draft.paidOn, reference: draft.reference.trim() })
    setBusy(false)
    if (!res.ok) { setFormErr(messageOf(res.err, onMigration, 'record') ?? ''); return }
    setDraft({ paidOn: todayInParis(), amount: '', reference: '' })
    setNotice(`Virement de ${eur(amountCents)} enregistré.`)
    await load(); onChanged()
  }

  const correct = async (p: Payout, reason: string) => {
    setFormErr(''); setNotice('')
    setBusy(true)
    const res = await call('/api/admin/payouts', { action: 'void', id: p.id, reason })
    setBusy(false)
    if (!res.ok) { setFormErr(messageOf(res.err, onMigration, 'void') ?? ''); return }
    setDraft({ paidOn: p.paidOn, amount: centsToInput(p.amountCents), reference: p.reference })
    setNotice('Virement annulé. Corrige le formulaire puis enregistre.')
    document.getElementById(`${ids}-amount`)?.focus()
    await load(); onChanged()
  }

  const showIban = async () => {
    setIbanErr('')
    const res = await call<{ coach: { iban: string | null } }>(`/api/admin/coaches?id=${coach.id}`)
    if (res.ok) setIban(res.data.coach?.iban ?? null)
    else setIbanErr(res.err.error ?? `Erreur ${res.err.status}`)
  }

  const overpaid = coach.remainingCents < 0
  const panelId = `${ids}-panel`

  return (
    <div style={{ background: CARD, border: `1px solid ${BORDER}`, borderRadius: 14, overflow: 'hidden' }}>
      <button type="button" className="pv-row" onClick={toggle} aria-expanded={open} aria-controls={panelId}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: CREAM, overflowWrap: 'anywhere' }}>{coach.username ?? 'Sans pseudo'}</div>
          <div style={{ fontSize: 11, color: SILVER }}>{coach.preferred_payment ?? 'Moyen de paiement non renseigné'}</div>
        </div>
        <div className="pv-figures">
          <Figure name="Dû" cents={coach.dueCents} />
          <Figure name="Versé" cents={coach.paidCents} />
          <Figure name="Reste" cents={coach.remainingCents} tone={overpaid ? 'wrong' : undefined} />
          <Figure name="À venir" cents={coach.pendingCents} />
        </div>
        {open ? <ChevronUp size={16} color={SILVER} aria-hidden="true" /> : <ChevronDown size={16} color={SILVER} aria-hidden="true" />}
      </button>
      {overpaid && <p style={{ margin: 0, padding: '0 18px 12px', fontSize: 12, color: 'var(--wrong)' }}>Trop-versé, à retenir sur le prochain virement.</p>}

      {open && (
        <div id={panelId} style={{ borderTop: `1px solid ${BORDER}`, padding: '16px 18px', display: 'grid', gap: 20 }}>
          <form onSubmit={record} aria-labelledby={`${ids}-form`}>
            <h3 id={`${ids}-form`} style={caps}>Enregistrer un virement</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              <label style={label}>
                Date
                <input type="date" required max={todayInParis()} value={draft.paidOn} onChange={e => setDraft({ ...draft, paidOn: e.target.value })} style={field} />
              </label>
              <label style={label}>
                Montant (€)
                <input id={`${ids}-amount`} required inputMode="decimal" placeholder="120,50" value={draft.amount} onChange={e => setDraft({ ...draft, amount: e.target.value })} aria-describedby={`${ids}-hint`} style={{ ...field, fontVariantNumeric: 'tabular-nums' }} />
              </label>
              <label style={label}>
                Référence
                <input required maxLength={140} placeholder="Libellé du virement" value={draft.reference} onChange={e => setDraft({ ...draft, reference: e.target.value })} style={field} />
              </label>
            </div>
            <p id={`${ids}-hint`} style={{ margin: '6px 0 0', fontSize: 11, color: 'var(--text-3)' }}>
              Un montant négatif augmente le reste. Pour retenir un trop-versé, saisis un virement positif avec la référence « ajustement ».
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginTop: 12 }}>
              <button type="submit" style={btn('brand')} disabled={busy}>
                {busy && <Loader2 size={12} className="pv-spin" aria-hidden="true" />} Enregistrer
              </button>
              <span role="status" style={{ fontSize: 12, color: 'var(--right)' }}>{notice}</span>
            </div>
            {formErr && <p role="alert" style={{ margin: '8px 0 0', fontSize: 12, color: 'var(--wrong)' }}>{formErr}</p>}
          </form>

          <div>
            <h3 style={caps}>Coordonnées bancaires</h3>
            {iban === undefined ? (
              <button type="button" style={btn('quiet')} onClick={showIban}><Eye size={12} aria-hidden="true" /> Afficher l’IBAN</button>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
                <code style={{ fontSize: 13, color: iban ? CREAM : 'var(--text-3)', wordBreak: 'break-all' }}>{iban ?? 'Aucun IBAN renseigné'}</code>
                <button type="button" style={btn('quiet')} onClick={() => setIban(undefined)}>Masquer</button>
              </div>
            )}
            {ibanErr && <p role="alert" style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--wrong)' }}>{ibanErr}</p>}
          </div>

          <div>
            <h3 style={caps}>Historique</h3>
            {readErr && <p role="alert" style={{ margin: 0, fontSize: 12, color: 'var(--wrong)' }}>{readErr}</p>}
            {payouts === null && !readErr && <p style={{ display: 'flex', alignItems: 'center', gap: 8, margin: 0, fontSize: 12, color: SILVER }}><Loader2 size={13} className="pv-spin" aria-hidden="true" /> Chargement…</p>}
            {payouts && <PayoutHistory payouts={payouts} busy={busy} onCorrect={correct} />}
          </div>
        </div>
      )}
    </div>
  )
}

export default function AdminVersementsPage() {
  const [coaches, setCoaches] = useState<CoachBalance[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [migration, setMigration] = useState<string | null>(null)

  const onMigration = useCallback((code: string) => setMigration(MIGRATION_FILE[code] ?? null), [])
  const apply = useCallback((res: Awaited<ReturnType<typeof call<{ coaches: CoachBalance[] }>>>) => {
    if (res.ok) { setCoaches(res.data.coaches ?? []); setErr('') }
    else setErr(messageOf(res.err, onMigration, 'read') ?? '')
    setLoading(false)
  }, [onMigration])
  const load = useCallback(() => call<{ coaches: CoachBalance[] }>('/api/admin/payouts').then(apply), [apply])

  useEffect(() => {
    let alive = true
    call<{ coaches: CoachBalance[] }>('/api/admin/payouts').then(res => { if (alive) apply(res) })
    return () => { alive = false }
  }, [apply])

  return (
    <div className="pv" style={{ minHeight: '100vh', background: 'var(--bg)', color: CREAM, padding: 'clamp(32px,5vw,64px) clamp(16px,5vw,64px)' }}>
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        <div style={{ marginBottom: 28 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <Banknote size={20} color={VIOLET} aria-hidden="true" />
            <h1 style={{ fontSize: 24, fontWeight: 600, letterSpacing: '-0.5px', margin: 0 }}>Versements</h1>
            {!loading && !err && <span style={{ fontSize: 13, color: SILVER }}>({coaches.length})</span>}
          </div>
          <p style={{ fontSize: 14, color: SILVER, margin: 0 }}>
            Virements manuels aux coachs : ce qui leur est dû, ce qui est versé, ce qui reste. Triés par reste décroissant.
          </p>
        </div>

        {migration && (
          <div role="alert" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginBottom: 20, padding: '14px 16px', borderRadius: 12, border: '1px solid color-mix(in srgb, var(--wrong) 40%, transparent)', background: 'color-mix(in srgb, var(--wrong) 8%, transparent)', fontSize: 13, color: CREAM }}>
            <AlertTriangle size={16} color="var(--wrong)" aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
            <span>Migration SQL à lancer : <code>{migration}</code>. Les versements restent indisponibles jusque-là.</span>
          </div>
        )}

        {loading && <p style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 8, color: SILVER, fontSize: 13, padding: '40px 0', margin: 0 }}><Loader2 size={14} className="pv-spin" aria-hidden="true" /> Chargement…</p>}
        {err && <p role="alert" style={{ color: 'var(--wrong)', fontSize: 13, margin: 0 }}>{err}</p>}
        {!loading && !err && !migration && coaches.length === 0 && (
          <p style={{ color: SILVER, fontSize: 13, padding: '40px 0', textAlign: 'center', margin: 0 }}>Aucun coach à payer pour l’instant.</p>
        )}

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {coaches.map(c => <CoachPayouts key={c.id} coach={c} onChanged={load} onMigration={onMigration} />)}
        </div>
      </div>

      <style>{`
        .pv-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 12px 16px; width: 100%; padding: 14px 18px; background: none; border: none; cursor: pointer; text-align: left; color: inherit; }
        .pv-figures { grid-column: 1 / -1; grid-row: 2; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
        @media (min-width: 720px) {
          .pv-row { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto; }
          .pv-figures { grid-column: auto; grid-row: auto; grid-template-columns: repeat(4, minmax(0, 1fr)); }
        }
        .pv-row:hover { background: color-mix(in srgb, var(--brand) 4%, transparent); }
        .pv :focus-visible { outline: 2px solid var(--focus, var(--brand)); outline-offset: 2px; }
        .pv button:disabled { opacity: .55; cursor: default; }
        .pv-spin { animation: pv-spin 1s linear infinite; }
        @keyframes pv-spin { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce) { .pv-spin { animation: none; } }
      `}</style>
    </div>
  )
}

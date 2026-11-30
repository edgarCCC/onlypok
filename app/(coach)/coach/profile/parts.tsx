'use client'
// Les blocs de formulaire que partagent l'inscription du coach et sa page Profil.
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Plus, Trash2, Upload } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { COACHING_FEE_PCT, CONTENT_FEE_PCT } from '@/lib/constants'
import NumberStepper from '@/components/ui/NumberStepper'
import SelectInput from '@/components/ui/SelectInput'
import AvatarCropModal from './AvatarCropModal'
import {
  ADVANTAGES, BIO_MAX, CALLING_CODES, COUNTRIES, MAX_HOURLY_RATE, MAX_VARIANTS, PROOF_CATEGORIES, PROOF_STATUS, ROOMS, TARGET_PLAYERS, VARIANTS, VISION_MAX,
  canAddProof, groupProofs, hourlyRateOf, newPackage, packageSaving, proofStoragePath, studentPrice, toggleIn,
  type CoachForm, type CoachingMode, type ProofRow,
} from './coach-profile'

export type SetField = <K extends keyof CoachForm>(key: K, value: CoachForm[K]) => void
interface FormProps { form: CoachForm; set: SetField }

const euro = (value: number): string => value.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: Number.isInteger(value) ? 0 : 2 })

/* ─── Briques ─── */
interface ChipOption { id: string; label: string; desc?: string }

export function Chips({ legend, hint, options, values, onChange, max }: { legend: string; hint?: string; options: readonly ChipOption[]; values: readonly string[]; onChange: (next: string[]) => void; max?: number }) {
  /* Une valeur déjà enregistrée mais sortie de la liste reste visible, pour pouvoir la retirer. */
  const known = new Set(options.map((option) => option.id))
  const all: ChipOption[] = [...options, ...values.filter((value) => !known.has(value)).map((value) => ({ id: value, label: value }))]
  const full = max != null && values.length >= max
  return (
    <fieldset className="cp-group">
      <legend>{legend}{hint ? <span> · {hint}</span> : null}</legend>
      <div className="cp-chips">
        {all.map((option) => {
          const on = values.includes(option.id)
          return (
            <button key={option.id} type="button" className="cp-chip" aria-pressed={on} disabled={!on && full} onClick={() => onChange(toggleIn(values, option.id, max))}>
              {option.label}
              {option.desc ? <small>{option.desc}</small> : null}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}

export function Choice<T extends string | boolean>({ legend, options, value, onChange, cols }: { legend: string; options: readonly { value: T; label: string; desc?: string }[]; value: T | null; onChange: (next: T) => void; cols?: 2 }) {
  return (
    <fieldset className="cp-group">
      <legend>{legend}</legend>
      <div className="cp-options" role="radiogroup" aria-label={legend} data-cols={cols}>
        {options.map((option) => (
          <button key={String(option.value)} type="button" role="radio" aria-checked={value === option.value} className="cp-option" onClick={() => onChange(option.value)}>
            <b>{option.label}</b>
            {option.desc ? <span>{option.desc}</span> : null}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function Input({ label, value, onChange, wide, ...rest }: { label: string; value: string; onChange: (value: string) => void; wide?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const id = useId()
  return (
    <div className={wide ? 'ui-field is-wide' : 'ui-field'}>
      <label className="ui-field-label" htmlFor={id}>{label}</label>
      <input id={id} className="ui-input" value={value} onChange={(event) => onChange(event.target.value)} {...rest} />
    </div>
  )
}

function TextArea({ label, value, onChange, max, rows, placeholder }: { label: string; value: string; onChange: (value: string) => void; max: number; rows: number; placeholder: string }) {
  const id = useId()
  return (
    <div className="ui-field">
      <div className="cp-field-top">
        <label className="ui-field-label" htmlFor={id}>{label}</label>
        <span className="cp-count num">{value.length} / {max}</span>
      </div>
      <textarea id={id} className="ui-input" rows={rows} maxLength={max} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} />
    </div>
  )
}

/* ─── Ton jeu ─── */
export function GameFields({ form, set }: FormProps) {
  return (
    <>
      <Chips legend="Tes spécialités" hint={`${form.variants.length} sur ${MAX_VARIANTS}`} options={VARIANTS} values={form.variants} max={MAX_VARIANTS} onChange={(next) => set('variants', next)} />
      <Chips legend="Les salles où tu joues" options={ROOMS.map((room) => ({ id: room, label: room }))} values={form.rooms} onChange={(next) => set('rooms', next)} />
      <div className="cp-grid">
        <div className="cp-group">
          <span className="cp-label">Tu joues depuis</span>
          <div className="cp-years">
            <NumberStepper value={form.yearsExp} min={0} max={60} onChange={(value) => set('yearsExp', Math.round(value))} />
            <span className="t-2">{form.yearsExp > 1 ? 'ans' : 'an'}</span>
          </div>
        </div>
        <Choice legend="Ton statut" value={form.isPro} onChange={(value) => set('isPro', value)} options={[{ value: true, label: 'Je vis du poker' }, { value: false, label: 'Je joue à côté d’une autre activité' }]} />
      </div>
    </>
  )
}

export function AudienceFields({ form, set }: FormProps) {
  return (
    <>
      <Chips legend="Les joueurs que tu accompagnes" options={TARGET_PLAYERS} values={form.targetPlayers} onChange={(next) => set('targetPlayers', next)} />
      <Chips legend="Ce que comprend ton coaching" options={ADVANTAGES} values={form.advantages} onChange={(next) => set('advantages', next)} />
    </>
  )
}

/* ─── Ton offre ─── */
const MODES: readonly { value: CoachingMode; label: string; desc: string }[] = [
  { value: 'manual', label: 'Je valide chaque demande', desc: 'L’élève propose un créneau, tu acceptes ou tu refuses. Le plus sûr pour commencer.' },
  { value: 'auto', label: 'Réservation immédiate', desc: 'L’élève réserve un créneau libre de ton agenda, sans attendre ta réponse.' },
]

export function ModeField({ form, set }: FormProps) {
  return <Choice legend="Comment tu acceptes les réservations" cols={2} value={form.coachingMode} onChange={(value) => set('coachingMode', value)} options={MODES} />
}

export function RateField({ form, set }: FormProps) {
  const id = useId()
  const rate = hourlyRateOf(form)
  return (
    <div className="cp-group">
      <label className="cp-label" htmlFor={id}>Ton tarif pour une heure</label>
      <div className="cp-rate">
        <div className="cp-rate-input">
          <input id={id} type="number" inputMode="numeric" min={1} max={MAX_HOURLY_RATE} value={form.hourlyRate} onChange={(event) => set('hourlyRate', event.target.value)} />
          <span>€ / h</span>
        </div>
        <p className="cp-rate-note">
          {rate > 0 ? <span>Tu touches <b>{euro(rate)}</b> par séance. L’élève paie {euro(studentPrice(rate))}, frais de {COACHING_FEE_PCT} % compris.</span> : <span>Indique un montant.</span>}
          <span>Beaucoup de coachs démarrent autour de 80 € de l’heure. Tu pourras le changer quand tu veux.</span>
        </p>
      </div>
    </div>
  )
}

export function PackagesField({ form, set }: FormProps) {
  const rate = hourlyRateOf(form)
  const update = (index: number, change: Partial<CoachForm['packages'][number]>) => set('packages', form.packages.map((pack, i) => (i === index ? { ...pack, ...change } : pack)))
  return (
    <div className="cp-group">
      <span className="cp-label">Forfaits <span>· facultatif</span></span>
      {form.packages.length > 0 && (
        <div className="cp-packs">
          {form.packages.map((pack, index) => {
            const saving = packageSaving(pack, rate)
            return (
              <div key={pack.id} className="cp-pack">
                <div className="cp-pack-row">
                  <Input label="Nom du forfait" value={pack.name} placeholder="Pack 5 séances" onChange={(name) => update(index, { name })} />
                  <div className="ui-field">
                    <span className="ui-field-label">Séances</span>
                    <NumberStepper value={pack.sessions} min={2} max={50} onChange={(sessions) => update(index, { sessions: Math.round(sessions) })} />
                  </div>
                  <Input label="Prix total, en euros" value={pack.price} inputMode="numeric" placeholder="360" onChange={(price) => update(index, { price: price.replace(/[^\d.,]/g, '') })} />
                  <button type="button" className="ui-btn ui-btn-secondary" aria-label={`Supprimer le forfait ${pack.name || index + 1}`} onClick={() => set('packages', form.packages.filter((_, i) => i !== index))}><Trash2 size={15} aria-hidden="true" /></button>
                </div>
                {saving ? <p className="cp-pack-saving">L’élève économise {euro(saving.saved)}, soit {saving.pct} % de moins que {pack.sessions} séances à l’unité.</p> : null}
              </div>
            )
          })}
        </div>
      )}
      <div><button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => set('packages', [...form.packages, newPackage(rate, `forfait-${Date.now()}`)])}><Plus size={14} aria-hidden="true" /> Ajouter un forfait</button></div>
    </div>
  )
}

/* ─── Ta présentation ─── */
export function PitchFields({ form, set }: FormProps) {
  return (
    <>
      <TextArea label="Ta phrase d’accroche" value={form.vision} max={VISION_MAX} rows={2} placeholder="Je t’aide à passer de joueur régulier à gagnant en MTT." onChange={(value) => set('vision', value)} />
      <TextArea label="Ta présentation" value={form.bio} max={BIO_MAX} rows={6} placeholder="Ton parcours, tes résultats, ta façon de travailler avec un élève." onChange={(value) => set('bio', value)} />
    </>
  )
}

export function AvatarField({ url, name, onUploaded }: { url: string | null; name: string; onUploaded: (url: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const upload = async (blob: Blob) => {
    setFile(null)
    setBusy(true)
    setError('')
    try {
      const body = new FormData()
      body.append('file', new File([blob], 'avatar.jpg', { type: 'image/jpeg' }))
      const response = await fetch('/api/upload-avatar', { method: 'POST', body })
      const json = (await response.json().catch(() => ({}))) as { url?: string; error?: string }
      if (!response.ok || !json.url) throw new Error(json.error ?? 'Envoi refusé')
      onUploaded(json.url)
    } catch {
      setError('La photo n’a pas pu être envoyée. Réessaie avec une image plus légère.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="cp-photo">
      <input ref={input} type="file" accept="image/*" hidden onChange={(event) => { const picked = event.target.files?.[0]; if (picked) setFile(picked); event.target.value = '' }} />
      <button type="button" className="cp-avatar" aria-busy={busy} aria-label="Changer la photo de profil" onClick={() => input.current?.click()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={url} alt="" /> : (name || 'C').slice(0, 2).toUpperCase()}
      </button>
      <div>
        <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Envoi…' : url ? 'Changer la photo' : 'Ajouter une photo'}</button>
        {error ? <p className="cp-error" role="alert">{error}</p> : <p className="t-3" style={{ fontSize: 'var(--text-label)' }}>Un visage net. Les profils avec photo sont plus réservés.</p>}
      </div>
      {file ? <AvatarCropModal file={file} onConfirm={upload} onClose={() => setFile(null)} /> : null}
    </div>
  )
}

/* ─── Preuves ─── */
interface ProofsFieldProps { supabase: SupabaseClient; userId: string; proofs: ProofRow[]; onChange: (next: ProofRow[]) => void; detailed?: boolean }

export function ProofsField({ supabase, userId, proofs, onChange, detailed = false }: ProofsFieldProps) {
  const input = useRef<HTMLInputElement>(null)
  const target = useRef('stats')
  const latest = useRef(proofs)
  useLayoutEffect(() => { latest.current = proofs })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const groups = groupProofs(proofs)

  const upload = async (files: File[]) => {
    const category = target.current
    setBusy(category)
    setError('')
    let failed = 0
    for (const file of files) {
      if (!canAddProof(category, latest.current.filter((proof) => proof.category === category).length)) { setError('Cette catégorie est pleine. Supprime une image pour en ajouter une autre.'); break }
      const path = `${userId}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`
      const sent = await supabase.storage.from('coach-proofs').upload(path, file, { contentType: file.type })
      if (sent.error) { failed += 1; continue }
      const { data: publicUrl } = supabase.storage.from('coach-proofs').getPublicUrl(path)
      const { data: row, error: insertError } = await supabase.from('coach_proofs')
        .insert({ coach_id: userId, url: publicUrl.publicUrl, caption: '', category, order_index: latest.current.length, validation_status: 'pending' })
        .select().single()
      if (insertError || !row) { failed += 1; continue }
      latest.current = [...latest.current, row as ProofRow]
      onChange(latest.current)
    }
    if (failed > 0) setError(failed > 1 ? `${failed} images n’ont pas pu être envoyées. Réessaie.` : 'Une image n’a pas pu être envoyée. Réessaie.')
    setBusy(null)
  }

  const remove = async (proof: ProofRow) => {
    const { error: deleteError } = await supabase.from('coach_proofs').delete().eq('id', proof.id)
    if (deleteError) { setError('La suppression n’a pas abouti. Réessaie.'); return }
    const path = proofStoragePath(proof.url)
    if (path) await supabase.storage.from('coach-proofs').remove([path])
    onChange(latest.current.filter((item) => item.id !== proof.id))
  }

  const patch = async (proof: ProofRow, change: Partial<Pick<ProofRow, 'category' | 'caption'>>) => {
    /* La base repasse une preuve validée « en attente » dès qu'on la modifie (sql/security-hardening-2026-11.sql). */
    const requeued = proof.validation_status === 'approved' ? { validation_status: 'pending' } : {}
    onChange(latest.current.map((item) => (item.id === proof.id ? { ...item, ...change, ...requeued } : item)))
    const { error: updateError } = await supabase.from('coach_proofs').update(change).eq('id', proof.id)
    if (updateError) setError(updateError.message.includes('proof_locked') ? 'Cette preuve est validée : son image ne peut plus changer. Ajoute-en une nouvelle.' : 'La modification n’a pas été enregistrée. Réessaie.')
  }

  return (
    <div className="cp-group">
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; if (files.length > 0) void upload(files) }} />
      {error ? <p className="cp-error" role="alert">{error}</p> : null}
      <div className="cp-proofs">
        {PROOF_CATEGORIES.map((category) => {
          const items = groups[category.value] ?? []
          const open = canAddProof(category.value, items.length)
          return (
            <div key={category.value} className="cp-proof-cat">
              <div className="cp-proof-head">
                <div>
                  <b>{category.label}{category.expected ? <span className="ui-badge">Attendu</span> : null}</b>
                  <span>{category.desc}</span>
                </div>
                <span className="cp-proof-count">{category.max == null ? `${items.length}` : `${items.length} sur ${category.max}`}</span>
                <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" disabled={!open || busy !== null} aria-busy={busy === category.value} onClick={() => { target.current = category.value; input.current?.click() }}>
                  {busy === category.value ? <span className="ui-spinner" aria-hidden="true" /> : <Upload size={14} aria-hidden="true" />} Ajouter
                </button>
              </div>
              {items.length > 0 && (
                <div className="cp-proof-grid">
                  {items.map((proof) => {
                    const status = proof.validation_status ?? 'pending'
                    return (
                      <div key={proof.id} className="cp-proof" data-status={status}>
                        <div className="cp-proof-img">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={proof.url} alt={proof.caption || category.label} loading="lazy" />
                          <button type="button" className="cp-proof-del" aria-label="Supprimer cette image" onClick={() => void remove(proof)}><Trash2 size={13} aria-hidden="true" /></button>
                        </div>
                        {detailed && (
                          <>
                            <span className="cp-proof-status">{PROOF_STATUS[status] ?? PROOF_STATUS.pending}{status === 'rejected' && proof.rejection_reason ? ` : ${proof.rejection_reason}` : ''}</span>
                            {status === 'approved' ? <span className="cp-proof-status">Modifier une preuve validée la renvoie en validation.</span> : null}
                            <SelectInput value={category.value} onChange={(value) => void patch(proof, { category: value })} options={PROOF_CATEGORIES.map((item) => ({ value: item.value, label: item.label }))} selectStyle={{ padding: '6px 32px 6px 10px', fontSize: 13 }} />
                            <input className="ui-input" aria-label="Légende" placeholder="Légende, facultatif" defaultValue={proof.caption ?? ''} onBlur={(event) => { if (event.target.value !== (proof.caption ?? '')) void patch(proof, { caption: event.target.value }) }} />
                          </>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* ─── Facturation ─── */
/** Comment le coach est payé (virement manuel, X5). Les taux viennent de lib/constants. */
export function PayoutNote({ ibanLater = false }: { ibanLater?: boolean }) {
  return (
    <p className="cp-lead">
      Tu es payé par virement sur ton IBAN. Sur un coaching, l’élève paie {COACHING_FEE_PCT} % de frais en plus et tu touches ton tarif en entier.
      Sur une formation ou une vidéo, OnlyPok retient {CONTENT_FEE_PCT} %. Tes versements apparaissent dans Revenus.
      {ibanLater ? ' Tu ajouteras ton IBAN dans ton profil, rubrique Facturation.' : null}
    </p>
  )
}

export function BillingFields({ form, set }: FormProps) {
  const phoneId = useId()
  const countryId = useId()
  return (
    <>
      <div className="cp-grid">
        <div className="ui-field">
          <label className="ui-field-label" htmlFor={phoneId}>Téléphone</label>
          <div className="cp-inline">
            <SelectInput value={form.phoneCode} onChange={(value) => set('phoneCode', value)} options={CALLING_CODES.map(({ code, label }) => ({ value: code, label: `${code} ${label}` }))} style={{ width: 132 }} selectStyle={{ padding: '8px 32px 8px 12px' }} />
            <input id={phoneId} className="ui-input" type="tel" autoComplete="tel-national" placeholder="6 12 34 56 78" value={form.phone} onChange={(event) => set('phone', event.target.value)} />
          </div>
        </div>
        <div className="ui-field">
          <label className="ui-field-label" htmlFor={countryId}>Pays</label>
          <SelectInput id={countryId} value={form.country} onChange={(value) => set('country', value)} options={COUNTRIES.map((country) => ({ value: country, label: country }))} selectStyle={{ padding: '8px 40px 8px 12px' }} />
        </div>
        <Input wide label="Adresse" value={form.addressLine} autoComplete="street-address" placeholder="12 rue de la Paix" onChange={(value) => set('addressLine', value)} />
        <Input label="Code postal" value={form.zipCode} autoComplete="postal-code" placeholder="75002" onChange={(value) => set('zipCode', value)} />
        <Input label="Ville" value={form.city} autoComplete="address-level2" placeholder="Paris" onChange={(value) => set('city', value)} />
      </div>
      <Choice legend="Ton statut" cols={2} value={form.isCompany} onChange={(value) => set('isCompany', value)} options={[
        { value: false, label: 'Particulier ou micro-entrepreneur', desc: 'Tu factures en ton nom.' },
        { value: true, label: 'Société', desc: 'SARL, SAS, EURL et autres.' },
      ]} />
      {form.isCompany && (
        <div className="cp-grid">
          <Input label="Raison sociale" value={form.companyName} autoComplete="organization" placeholder="Ma Société SAS" onChange={(value) => set('companyName', value)} />
          <Input label="SIRET" value={form.siret} inputMode="numeric" placeholder="123 456 789 00012" onChange={(value) => set('siret', value)} />
          <Input wide label="Numéro de TVA, si tu en as un" value={form.vatNumber} placeholder="FR12345678901" onChange={(value) => set('vatNumber', value)} />
        </div>
      )}
    </>
  )
}

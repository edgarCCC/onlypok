'use client'
// Inscription du coach : quatre étapes, enregistrées une à une, puis le profil passe au catalogue.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { fetchOwnProfile } from '@/lib/own-profile'
import { useUser } from '@/hooks/useUser'
import Logo from '@/components/ui/Logo'
import {
  ONBOARDING_STEPS, coachingListing, firstOpenStep, formFromProfile, onboardingPayload, stepIssues,
  type CoachForm, type ProofRow,
} from '../profile/coach-profile'
import { AudienceFields, AvatarField, BillingFields, PayoutNote, GameFields, ModeField, PackagesField, PitchFields, ProofsField, RateField, type SetField } from '../profile/parts'
import '../profile/profile.css'

const LAST = ONBOARDING_STEPS.length - 1
const stepKey = (userId: string) => `pokme_onboarding_step_${userId}`

export default function OnboardingPage() {
  const supabase = useMemo(() => createClient(), [])
  const { user, profile } = useUser()
  const started = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)

  const [form, setForm] = useState<CoachForm>(() => formFromProfile(null))
  const [proofs, setProofs] = useState<ProofRow[]>([])
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [step, setStep] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [showIssues, setShowIssues] = useState(false)

  useEffect(() => {
    if (!user || started.current) return
    started.current = true
    void (async () => {
      const [{ data: own }, { data: ownProofs }] = await Promise.all([
        fetchOwnProfile(supabase, user.id),
        supabase.from('coach_proofs').select('*').eq('coach_id', user.id).order('order_index'),
      ])
      /* Un élève n'a rien à faire ici ; un coach déjà publié modifie son profil ailleurs. */
      if (own?.role && own.role !== 'coach') { window.location.href = '/formations'; return }
      if (own?.onboarding_completed) { window.location.href = '/coach/profile'; return }
      const loaded = formFromProfile(own)
      const open = firstOpenStep(loaded)
      const stored = localStorage.getItem(stepKey(user.id))
      const saved = stored === null ? NaN : Number(stored)
      setForm(loaded)
      setAvatarUrl(typeof own?.avatar_url === 'string' ? own.avatar_url : null)
      setProofs((ownProofs ?? []) as ProofRow[])
      /* On reprend où l'on s'était arrêté, sans jamais sauter une étape incomplète. */
      setStep(Number.isInteger(saved) && saved >= 0 ? Math.min(saved, open) : open)
      setLoading(false)
    })()
  }, [user, supabase])

  const set: SetField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }))
  const current = ONBOARDING_STEPS[step]
  const issues = stepIssues(current.key, form)

  const save = async (extra: Record<string, unknown> = {}): Promise<boolean> => {
    if (!user) return false
    const { error: saveError } = await supabase.from('profiles').update({ ...onboardingPayload(form), ...extra }).eq('id', user.id)
    if (saveError) { setError('L’enregistrement n’a pas abouti. Vérifie ta connexion et réessaie.'); return false }
    return true
  }

  const goTo = (next: number) => {
    setStep(next)
    setShowIssues(false)
    setError('')
    if (user) localStorage.setItem(stepKey(user.id), String(next))
    window.scrollTo({ top: 0 })
    requestAnimationFrame(() => heading.current?.focus())
  }

  const next = async () => {
    if (issues.length > 0) { setShowIssues(true); return }
    setSaving(true)
    setError('')
    if (step < LAST) {
      if (await save()) goTo(step + 1)
      setSaving(false)
      return
    }
    /* Dernière étape : le profil passe au catalogue, avec son offre de coaching. */
    if (!user || !(await save())) { setSaving(false); return }
    /* onboarding_completed ne s'écrit plus depuis le navigateur : le serveur revérifie le profil et le publie. */
    const published = await fetch('/api/coach/complete-onboarding', { method: 'POST' }).catch(() => null)
    if (!published?.ok) {
      console.error('[coach/onboarding] publication refusée :', published?.status ?? 'réseau')
      setError('La publication de ton profil n’a pas abouti. Vérifie ta connexion et réessaie.')
      setSaving(false)
      return
    }
    const listing = coachingListing(form, user.id, profile?.username ?? '')
    const { data: existing } = await supabase.from('formations').select('id').eq('coach_id', user.id).eq('content_type', 'coaching').maybeSingle()
    const written = existing?.id
      ? await supabase.from('formations').update(listing).eq('id', existing.id)
      : await supabase.from('formations').insert(listing)
    if (written.error) {
      /* Le profil est publié ; seule l'offre manque. On le dit plutôt que de bloquer : elle se crée depuis Contenus. */
      console.error('[coach/onboarding] offre de coaching non créée :', written.error.message)
    }
    localStorage.removeItem(stepKey(user.id))
    window.location.assign(written.error ? '/coach/formations/new?type=coaching' : '/coach/dashboard')
  }

  const saveAndQuit = async () => {
    setSaving(true)
    if (await save()) window.location.href = '/coach/dashboard'
    else setSaving(false)
  }

  if (loading || !user) {
    return <div className="ui-wait ui-wait-page" role="status" aria-label="Chargement de ton profil"><span className="ui-spinner" aria-hidden="true" /></div>
  }

  return (
    <div className="co">
      <header className="co-top">
        <Logo href="/coach/dashboard" size="sm" label="OnlyPok, espace coach" />
        <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" disabled={saving} onClick={saveAndQuit}>Enregistrer et quitter</button>
      </header>

      <main className="co-main">
        <nav aria-label="Étapes de l’inscription">
          <ol className="co-steps">
            {ONBOARDING_STEPS.map((item, index) => (
              <li key={item.key} data-state={index < step ? 'done' : index === step ? 'current' : 'todo'}>
                <button type="button" disabled={index >= step} aria-current={index === step ? 'step' : undefined} onClick={() => goTo(index)}>
                  <span>{index + 1}. {item.title}</span>
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <div className="co-title">
          <p className="t-caps">Étape {step + 1} sur {ONBOARDING_STEPS.length}</p>
          <h1 ref={heading} tabIndex={-1} className="t-title" style={{ outline: 'none' }}>{current.title}</h1>
          <p>{current.lead}</p>
        </div>

        <div className="co-body">
          {current.key === 'game' && <GameFields form={form} set={set} />}
          {current.key === 'offer' && (
            <>
              <RateField form={form} set={set} />
              <ModeField form={form} set={set} />
              <AudienceFields form={form} set={set} />
              <PackagesField form={form} set={set} />
            </>
          )}
          {current.key === 'pitch' && (
            <>
              <AvatarField url={avatarUrl} name={profile?.username ?? ''} onUploaded={setAvatarUrl} />
              <PitchFields form={form} set={set} />
              <div className="cp-group">
                <span className="cp-label">Tes preuves <span>· facultatif pour l’instant</span></span>
                <p className="cp-lead">Des captures de tes résultats. L’équipe les vérifie avant de les afficher sur ton profil.</p>
                <ProofsField supabase={supabase} userId={user.id} proofs={proofs} onChange={setProofs} />
              </div>
            </>
          )}
          {current.key === 'billing' && (
            <>
              <PayoutNote ibanLater />
              <BillingFields form={form} set={set} />
            </>
          )}
        </div>
      </main>

      <footer className="co-foot">
        <div>
          <button type="button" className="ui-btn ui-btn-secondary" disabled={step === 0 || saving} onClick={() => goTo(step - 1)}>Retour</button>
          {error ? <p className="co-foot-msg" data-error role="alert">{error}</p>
            : showIssues && issues.length > 0 ? <p className="co-foot-msg" data-error role="alert">{issues.join(' ')}</p>
            : <p className="co-foot-msg">{step === LAST ? 'Ton profil apparaît au catalogue dès que tu publies.' : 'Chaque étape est enregistrée.'}</p>}
          <button type="button" className="ui-btn ui-btn-primary" disabled={saving} aria-busy={saving} onClick={() => void next()}>
            {saving ? <span className="ui-spinner" aria-hidden="true" /> : null}
            {step === LAST ? 'Publier mon profil' : 'Continuer'}
          </button>
        </div>
      </footer>
    </div>
  )
}

'use client'
// Profil du coach : ce que voit l'élève, ce qui manque, puis chaque partie du profil dans sa section. Tout s'enregistre tout seul.
import Link from 'next/link'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, Circle, ExternalLink, Lock } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { fetchOwnProfile } from '@/lib/own-profile'
import { useUser } from '@/hooks/useUser'
import FourAcesLoader from '@/components/FourAcesLoader'
import {
  VARIANTS, completion, formFromProfile, hourlyRateOf, profileChecks, profilePayload, reviewSummary, studentPrice,
  type CoachForm, type ProofRow,
} from './coach-profile'
import { AudienceFields, AvatarField, BillingFields, GameFields, ModeField, PitchFields, ProofsField, type SetField } from './parts'
import './profile.css'

const SAVE_DELAY = 1200
const SAVED_FLASH = 2500
const REVIEWS_SHOWN = 3
const USERNAME_MAX = 24

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'
const SAVE_LABEL: Record<SaveState, string> = { idle: '', dirty: 'Modifications en attente…', saving: 'Enregistrement…', saved: 'Enregistré', error: 'Non enregistré. Vérifie ta connexion.' }

const SECTIONS = [
  { id: 'presentation', label: 'Présentation' },
  { id: 'specialites', label: 'Spécialités' },
  { id: 'reservation', label: 'Tarif et réservation' },
  { id: 'preuves', label: 'Preuves' },
  { id: 'avis', label: 'Avis' },
  { id: 'facturation', label: 'Facturation' },
] as const

interface PaymentInfo { iban: string; paypal_email: string; stripe_account: string; revolut_tag: string; payment_notes: string; preferred_payment: string | null }
const EMPTY_PAYMENT: PaymentInfo = { iban: '', paypal_email: '', stripe_account: '', revolut_tag: '', payment_notes: '', preferred_payment: null }
const PAYMENT_METHODS: readonly { id: string; field: keyof Omit<PaymentInfo, 'preferred_payment' | 'payment_notes'>; label: string; placeholder: string }[] = [
  { id: 'iban', field: 'iban', label: 'IBAN, pour un virement', placeholder: 'FR76 0000 0000 0000 0000 0000 000' },
  { id: 'paypal', field: 'paypal_email', label: 'PayPal', placeholder: 'toi@exemple.com' },
  { id: 'stripe', field: 'stripe_account', label: 'Stripe', placeholder: 'Email de ton compte Stripe' },
  { id: 'revolut', field: 'revolut_tag', label: 'Revolut', placeholder: '@tonpseudo' },
]

interface ReviewRow { id: string; rating: number; comment?: string | null; created_at: string; coach_reply?: string | null; student?: { username?: string | null } | null }

const dayText = (iso: string): string => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
const euro = (value: number): string => value.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: Number.isInteger(value) ? 0 : 2 })

export default function CoachProfilePage() {
  const supabase = useMemo(() => createClient(), [])
  const { user, refreshProfile } = useUser()
  const usernameId = useId()

  const [form, setForm] = useState<CoachForm>(() => formFromProfile(null))
  const [payment, setPayment] = useState<PaymentInfo>(EMPTY_PAYMENT)
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null)
  const [proofs, setProofs] = useState<ProofRow[]>([])
  const [reviews, setReviews] = useState<ReviewRow[]>([])
  const [offerId, setOfferId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [usernameError, setUsernameError] = useState('')

  /* L'enregistrement lit toujours les dernières valeurs, et jamais deux écritures à la fois. */
  const latest = useRef({ form, payment })
  latest.current = { form, payment }
  const loaded = useRef(false)
  const skipNext = useRef(true)
  const writing = useRef(false)
  const queued = useRef(false)

  useEffect(() => {
    if (!user) return
    let alive = true
    void (async () => {
      const [{ data: own }, { data: ownProofs }, { data: ownReviews }, { data: offer }, pay] = await Promise.all([
        fetchOwnProfile(supabase, user.id),
        supabase.from('coach_proofs').select('*').eq('coach_id', user.id).order('order_index'),
        supabase.from('reviews').select('*, student:profiles!student_id(username)').eq('coach_id', user.id).order('created_at', { ascending: false }),
        supabase.from('formations').select('id').eq('coach_id', user.id).eq('content_type', 'coaching').limit(1),
        /* Coordonnées de versement : chiffrées en base, lues et écrites par le serveur. */
        fetch('/api/coach/payment-info').then((response) => (response.ok ? (response.json() as Promise<Partial<Record<keyof PaymentInfo, string | null>>>) : null)).catch(() => null),
      ])
      if (!alive) return
      setForm(formFromProfile(own))
      setAvatarUrl(typeof own?.avatar_url === 'string' ? own.avatar_url : null)
      setProofs((ownProofs ?? []) as ProofRow[])
      setReviews((ownReviews ?? []) as ReviewRow[])
      setOfferId(Array.isArray(offer) && offer[0]?.id ? String(offer[0].id) : null)
      if (pay) setPayment({ iban: pay.iban ?? '', paypal_email: pay.paypal_email ?? '', stripe_account: pay.stripe_account ?? '', revolut_tag: pay.revolut_tag ?? '', payment_notes: pay.payment_notes ?? '', preferred_payment: pay.preferred_payment ?? null })
      loaded.current = true
      setLoading(false)
    })()
    return () => { alive = false }
  }, [user, supabase])

  const save = async (): Promise<void> => {
    if (!user) return
    if (writing.current) { queued.current = true; return }
    writing.current = true
    setSaveState('saving')
    const snapshot = latest.current
    const blank = (value: string) => value.trim() || null
    const [{ error }, paymentFailed] = await Promise.all([
      supabase.from('profiles').update(profilePayload(snapshot.form)).eq('id', user.id),
      fetch('/api/coach/payment-info', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          iban: blank(snapshot.payment.iban), paypal_email: blank(snapshot.payment.paypal_email), stripe_account: blank(snapshot.payment.stripe_account),
          revolut_tag: blank(snapshot.payment.revolut_tag), payment_notes: blank(snapshot.payment.payment_notes), preferred_payment: snapshot.payment.preferred_payment,
        }),
      }).then((response) => !response.ok).catch(() => true),
    ])
    writing.current = false
    const duplicate = error?.code === '23505' || /unique|duplicate/i.test(error?.message ?? '')
    setUsernameError(duplicate ? 'Ce pseudo est déjà pris. Choisis-en un autre.' : '')
    if (queued.current) { queued.current = false; return save() }
    if (error || paymentFailed) {
      if (!duplicate) console.error('[coach/profile] enregistrement refusé :', error?.message ?? 'coordonnées de versement')
      setSaveState('error')
      return
    }
    await refreshProfile()
    setSaveState('saved')
  }
  const saveRef = useRef(save)
  saveRef.current = save

  /* Chaque modification repousse l'enregistrement d'un instant. Le chargement initial ne compte pas. */
  useEffect(() => {
    if (!loaded.current) return
    if (skipNext.current) { skipNext.current = false; return }
    setSaveState('dirty')
    const timer = window.setTimeout(() => { void saveRef.current() }, SAVE_DELAY)
    return () => window.clearTimeout(timer)
  }, [form, payment])

  useEffect(() => {
    if (saveState !== 'saved') return
    const timer = window.setTimeout(() => setSaveState('idle'), SAVED_FLASH)
    return () => window.clearTimeout(timer)
  }, [saveState])

  /* Fermer l'onglet avec des modifications en attente : le navigateur demande confirmation. */
  useEffect(() => {
    if (saveState !== 'dirty' && saveState !== 'saving') return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveState])

  const set: SetField = (key, value) => setForm((prev) => ({ ...prev, [key]: value }))
  const setPay = <K extends keyof PaymentInfo>(key: K, value: PaymentInfo[K]) => setPayment((prev) => ({ ...prev, [key]: value }))

  if (loading || !user) return <div style={{ minHeight: '70vh', display: 'grid', placeItems: 'center' }}><FourAcesLoader fullPage={false} /></div>

  const rate = hourlyRateOf(form)
  const checks = profileChecks(form, { hasAvatar: Boolean(avatarUrl), proofs: proofs.length, statsProofs: proofs.filter((proof) => proof.category === 'stats').length })
  const percent = completion(checks)
  const summary = reviewSummary(reviews)
  const variantLabel = (id: string) => VARIANTS.find((variant) => variant.id === id)?.label ?? id
  const meta = [form.isPro ? 'Joueur pro' : null, form.yearsExp > 0 ? `${form.yearsExp} ${form.yearsExp > 1 ? 'ans' : 'an'} de jeu` : null, rate > 0 ? `${rate} € de l’heure` : null].filter(Boolean).join(' · ')
  const offerHref = offerId ? `/coach/formations/${offerId}` : '/coach/formations/new?type=coaching'

  return (
    <div className="cp">
      <header className="cp-head">
        <div>
          <h1 className="t-title">Mon profil</h1>
          <p className="t-2">Ce que lit un élève avant de te réserver.</p>
        </div>
        <div className="cp-head-side">
          <span className="cp-save" data-state={saveState} role="status">{SAVE_LABEL[saveState]}</span>
          <Link href={`/coaches/${user.id}`} target="_blank" className="ui-btn ui-btn-secondary"><ExternalLink size={14} aria-hidden="true" /> Voir ma page</Link>
        </div>
      </header>

      <div className="cp-overview">
        <div className="cp-card">
          <p className="t-caps">Ta carte au catalogue</p>
          <div className="cp-card-top">
            <span className="ui-avatar" style={{ width: 56, height: 56 }} aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {avatarUrl ? <img src={avatarUrl} alt="" /> : (form.username || 'C').slice(0, 2).toUpperCase()}
            </span>
            <div>
              <span className="cp-card-name">{form.username || 'Ton pseudo'}</span>
              <span className="cp-card-meta">{meta || 'Expérience et tarif à compléter'}</span>
              <span className="cp-card-meta">{summary.average === null ? 'Pas encore d’avis' : `${summary.average.toLocaleString('fr-FR')} sur 5 · ${summary.count} avis`}</span>
            </div>
          </div>
          <p className={form.vision.trim() || form.bio.trim() ? 'cp-card-pitch clamp2' : 'cp-card-pitch is-empty'}>{form.vision.trim() || form.bio.trim() || 'Ta phrase d’accroche s’affichera ici.'}</p>
          {form.variants.length > 0 && <div className="cp-tags">{form.variants.map((id) => <span key={id} className="ui-badge">{variantLabel(id)}</span>)}</div>}
        </div>
        <div className="cp-check">
          <div className="cp-check-top">
            <p className="t-caps">Profil complété</p>
            <span className="cp-check-num">{percent} %</span>
          </div>
          <div className="cp-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label="Profil complété"><i style={{ transform: `scaleX(${percent / 100})` }} /></div>
          {percent === 100 ? <p className="t-2">Ton profil est complet. Garde tes preuves à jour.</p> : (
            <ul>
              {checks.map((check) => (
                <li key={check.key} data-done={check.done || undefined}>
                  <a href={`#${check.anchor}`}>{check.done ? <Check size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}{check.label}{check.done ? <span className="t-3"> · fait</span> : null}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <nav className="cp-jump" aria-label="Sections de la page">
        {SECTIONS.map((section) => <a key={section.id} href={`#${section.id}`}>{section.label}</a>)}
      </nav>

      <section id="presentation" className="cp-section" aria-labelledby="cp-h-presentation">
        <div className="cp-section-head"><div><h2 id="cp-h-presentation" className="t-heading">Présentation</h2><p>Ta photo, ton pseudo et tes mots.</p></div></div>
        <AvatarField url={avatarUrl} name={form.username} onUploaded={(url) => { setAvatarUrl(url); void refreshProfile() }} />
        <div className="cp-grid">
          <div className="ui-field">
            <label className="ui-field-label" htmlFor={usernameId}>Pseudo</label>
            <input id={usernameId} className="ui-input" maxLength={USERNAME_MAX} autoComplete="username" value={form.username} aria-invalid={usernameError ? true : undefined} onChange={(event) => { set('username', event.target.value); setUsernameError('') }} />
            {usernameError ? <p className="ui-field-error" role="alert">{usernameError}</p> : <p className="ui-field-help">Le nom affiché au catalogue et dans tes messages.</p>}
          </div>
        </div>
        <PitchFields form={form} set={set} />
      </section>

      <section id="specialites" className="cp-section" aria-labelledby="cp-h-specialites">
        <div className="cp-section-head"><div><h2 id="cp-h-specialites" className="t-heading">Spécialités</h2><p>Ce que tu joues, pour qui tu coaches et ce que comprend une séance. Le catalogue s’en sert pour filtrer.</p></div></div>
        <GameFields form={form} set={set} />
        <AudienceFields form={form} set={set} />
      </section>

      <section id="reservation" className="cp-section" aria-labelledby="cp-h-reservation">
        <div className="cp-section-head"><div><h2 id="cp-h-reservation" className="t-heading">Tarif et réservation</h2><p>Ton tarif et tes forfaits se règlent dans ton offre de coaching.</p></div></div>
        <div className="cp-readonly">
          <div>
            <b className="num">{rate > 0 ? `${rate} € / h` : 'Pas de tarif'}</b>
            <span>{rate > 0 ? `Tu touches ton tarif en entier. L’élève paie ${euro(studentPrice(rate))}, frais compris.` : 'Sans tarif, un élève ne peut pas te réserver.'}{form.packages.length > 0 ? ` ${form.packages.length} ${form.packages.length > 1 ? 'forfaits' : 'forfait'}.` : ''}</span>
          </div>
          <Link href={offerHref} className="ui-btn ui-btn-secondary">{offerId ? 'Modifier mon offre' : 'Créer mon offre'}</Link>
        </div>
        <ModeField form={form} set={set} />
        <p className="t-3" style={{ fontSize: 'var(--text-label)' }}>Tes créneaux se règlent dans <Link href="/coach/agenda?tab=availability" style={{ color: 'var(--text)' }}>l’agenda</Link>.</p>
      </section>

      <section id="preuves" className="cp-section" aria-labelledby="cp-h-preuves">
        <div className="cp-section-head"><div><h2 id="cp-h-preuves" className="t-heading">Preuves</h2><p>Des captures de tes résultats. L’équipe vérifie chaque image avant de l’afficher sur ta page.</p></div></div>
        <ProofsField supabase={supabase} userId={user.id} proofs={proofs} onChange={setProofs} detailed />
      </section>

      <section id="avis" className="cp-section" aria-labelledby="cp-h-avis">
        <div className="cp-section-head">
          <div>
            <h2 id="cp-h-avis" className="t-heading">Avis</h2>
            <p>{summary.count === 0 ? 'Les avis de tes élèves s’affichent sur ta page publique.' : `${summary.average?.toLocaleString('fr-FR')} sur 5, sur ${summary.count} avis.${summary.unanswered > 0 ? ` ${summary.unanswered} sans réponse.` : ''}`}</p>
          </div>
          {summary.count > 0 && <Link href="/coach/reviews" className="ui-btn ui-btn-secondary ui-btn-sm">{summary.unanswered > 0 ? 'Répondre aux avis' : 'Tous les avis'}</Link>}
        </div>
        {summary.count === 0 ? <p className="cp-none">Aucun avis pour l’instant. Un élève peut en laisser un après sa première séance.</p> : (
          <ul className="cp-reviews">
            {reviews.slice(0, REVIEWS_SHOWN).map((review) => (
              <li key={review.id}>
                <div className="cp-review-top">
                  <b>{review.student?.username || 'Un élève'} · <span className="num">{review.rating} sur 5</span></b>
                  <span>{dayText(review.created_at)}</span>
                </div>
                {review.comment ? <p className="clamp2">{review.comment}</p> : null}
                <span className="cp-review-state">{review.coach_reply?.trim() ? 'Tu as répondu.' : 'Sans réponse de ta part.'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section id="facturation" className="cp-section" aria-labelledby="cp-h-facturation">
        <div className="cp-section-head">
          <div><h2 id="cp-h-facturation" className="t-heading">Facturation et versements</h2><p>Tes coordonnées, ton statut et la façon dont tu veux être payé.</p></div>
          <span className="cp-private"><Lock size={13} aria-hidden="true" /> Jamais visible des élèves</span>
        </div>
        <BillingFields form={form} set={set} />
        <div className="cp-group">
          <span className="cp-label">Moyens de versement <span>· un seul suffit</span></span>
          <div className="cp-pay">
            {PAYMENT_METHODS.map((method) => {
              const filled = payment[method.field].trim().length > 0
              const preferred = payment.preferred_payment === method.id
              return (
                <div key={method.id}>
                  <label className="ui-field">
                    <span className="ui-field-label">{method.label}</span>
                    <input className="ui-input" placeholder={method.placeholder} autoComplete="off" value={payment[method.field]} onChange={(event) => setPay(method.field, event.target.value)} />
                  </label>
                  <button type="button" className="cp-chip" aria-pressed={preferred} disabled={!filled && !preferred} onClick={() => setPay('preferred_payment', preferred ? null : method.id)}>{preferred ? 'Moyen préféré' : 'Préférer'}</button>
                </div>
              )
            })}
          </div>
          <label className="ui-field">
            <span className="ui-field-label">Précisions pour le versement</span>
            <input className="ui-input" placeholder="Virement de préférence, Wise accepté" value={payment.payment_notes} onChange={(event) => setPay('payment_notes', event.target.value)} />
          </label>
        </div>
      </section>
    </div>
  )
}

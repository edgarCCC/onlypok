// Profil du coach : les listes, le formulaire et ses règles, partagés par l'inscription et la page Profil.
import { coachingPrice } from '@/lib/fees'

/* Les identifiants sont ceux stockés dans profiles.variants / rooms / advantages / target_players,
   et ceux que filtre la marketplace : ne pas les renommer. */
export const VARIANTS = [
  { id: 'MTT', label: 'MTT', desc: 'Tournois multi-tables' },
  { id: 'Cash', label: 'Cash game', desc: '6-max et heads-up' },
  { id: 'Expresso', label: 'Expresso', desc: 'Spins et Sit & Go rapides' },
  { id: 'Live', label: 'Live', desc: 'Casino et cercle' },
  { id: 'PLO', label: 'PLO', desc: 'Pot-Limit Omaha' },
  { id: 'Mental', label: 'Mental', desc: 'Mental et bankroll' },
] as const
export const MAX_VARIANTS = 3

export const ROOMS = ['Winamax', 'PokerStars', 'GGPoker', 'PMU Poker', 'Betclic', 'Unibet', '888poker', 'PartyPoker', 'iPoker', 'bwin', 'Autre'] as const

export const ADVANTAGES = [
  { id: 'video', label: 'Analyse vidéo de tes sessions' },
  { id: 'suivi', label: 'Suivi entre les séances' },
  { id: 'replay', label: 'Replay des séances' },
  { id: 'hbh', label: 'Retour main par main' },
  { id: 'hh', label: 'Revue d’historiques après la séance' },
  { id: 'live', label: 'Séances en direct' },
  { id: 'exercices', label: 'Exercices entre les séances' },
  { id: 'ressources', label: 'Ressources réservées aux élèves' },
  { id: 'solver', label: 'Travail au solver' },
  { id: 'mental', label: 'Mental et gestion de bankroll' },
] as const

export const TARGET_PLAYERS = [
  { id: 'fish', label: 'Débutants', desc: 'Joueurs récréatifs' },
  { id: 'regular', label: 'Réguliers', desc: 'Joueurs déjà gagnants' },
  { id: 'semipro', label: 'Semi-pros', desc: 'Un revenu durable en vue' },
  { id: 'shark', label: 'Pros', desc: 'Hautes limites' },
] as const

export interface ProofCategory { value: string; label: string; desc: string; max: number | null; expected: boolean }
export const PROOF_CATEGORIES: readonly ProofCategory[] = [
  { value: 'stats', label: 'Stats officielles', desc: 'SharkScope, HM3, PT4 ou Hendon Mob, selon ton format.', max: 5, expected: true },
  { value: 'longterme', label: 'Long terme', desc: 'Ta courbe de gains sur six mois au moins.', max: 3, expected: false },
  { value: 'perf', label: 'Meilleures perfs', desc: 'Tes plus gros gains et tes meilleurs classements.', max: 4, expected: false },
  { value: 'eleves', label: 'Résultats d’élèves', desc: 'Avant et après, avec l’accord de l’élève.', max: null, expected: false },
]

export const COUNTRIES = ['France', 'Belgique', 'Suisse', 'Luxembourg', 'Canada', 'Autre'] as const
export const CALLING_CODES = [
  { code: '+33', label: 'France' }, { code: '+32', label: 'Belgique' }, { code: '+41', label: 'Suisse' },
  { code: '+352', label: 'Luxembourg' }, { code: '+44', label: 'Royaume-Uni' }, { code: '+1', label: 'États-Unis, Canada' },
  { code: '+49', label: 'Allemagne' }, { code: '+34', label: 'Espagne' }, { code: '+39', label: 'Italie' },
] as const
const DEFAULT_CALLING_CODE = '+33'

export const BIO_MAX = 500
export const VISION_MAX = 300
export const DEFAULT_HOURLY_RATE = 80
export const MAX_HOURLY_RATE = 9999

export type CoachingMode = 'auto' | 'manual'
export interface CoachPackage { id: string; name: string; sessions: number; price: string; desc: string }

export interface CoachForm {
  username: string
  bio: string
  vision: string
  yearsExp: number
  isPro: boolean | null
  rooms: string[]
  variants: string[]
  advantages: string[]
  targetPlayers: string[]
  coachingMode: CoachingMode | null
  hourlyRate: string
  packages: CoachPackage[]
  phoneCode: string
  phone: string
  addressLine: string
  city: string
  zipCode: string
  country: string
  isCompany: boolean | null
  companyName: string
  siret: string
  vatNumber: string
}

/** Ce qu'on lit d'une ligne de profiles. Tout peut manquer. */
export type ProfileRow = Partial<Record<string, unknown>> | null | undefined

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [])
const flag = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null)

/** « +33612345678 » devient l'indicatif et le numéro. Sans indicatif reconnu, le numéro reste entier. */
export function splitPhone(stored: string | null | undefined): { code: string; number: string } {
  const raw = (stored ?? '').trim()
  if (!raw) return { code: DEFAULT_CALLING_CODE, number: '' }
  const compact = raw.replace(/[\s.-]/g, '')
  const match = [...CALLING_CODES].sort((a, b) => b.code.length - a.code.length).find(({ code }) => compact.startsWith(code))
  if (!match) return { code: DEFAULT_CALLING_CODE, number: raw }
  return { code: match.code, number: compact.slice(match.code.length) }
}

/** L'indicatif et le numéro redeviennent une seule valeur. Le zéro de tête tombe, un indicatif déjà tapé n'est pas doublé. */
export function joinPhone(code: string, number: string): string | null {
  const compact = number.replace(/[\s.-]/g, '')
  if (!compact) return null
  if (compact.startsWith('+')) return compact
  return `${code}${compact.replace(/^0/, '')}`
}

function readPackages(value: unknown): CoachPackage[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null).map((item, index) => ({
    id: text(item.id) || `forfait-${index}`,
    name: text(item.name),
    sessions: Math.max(1, Math.round(Number(item.sessions) || 1)),
    price: item.price == null ? '' : String(item.price),
    desc: text(item.desc),
  }))
}

export function formFromProfile(profile: ProfileRow): CoachForm {
  const phone = splitPhone(text(profile?.phone))
  const mode = profile?.coaching_mode
  const years = Number(profile?.years_experience)
  return {
    username: text(profile?.username),
    bio: text(profile?.bio),
    vision: text(profile?.vision),
    yearsExp: Number.isFinite(years) && profile?.years_experience != null ? Math.max(0, Math.round(years)) : 3,
    isPro: flag(profile?.is_pro),
    rooms: list(profile?.rooms),
    variants: list(profile?.variants),
    advantages: list(profile?.advantages),
    targetPlayers: list(profile?.target_players),
    coachingMode: mode === 'auto' || mode === 'manual' ? mode : null,
    hourlyRate: profile?.hourly_rate == null ? String(DEFAULT_HOURLY_RATE) : String(profile.hourly_rate),
    packages: readPackages(profile?.coaching_packages),
    phoneCode: phone.code,
    phone: phone.number,
    addressLine: text(profile?.address_line),
    city: text(profile?.city),
    zipCode: text(profile?.zip_code),
    country: text(profile?.country) || 'France',
    isCompany: flag(profile?.is_company),
    companyName: text(profile?.company_name),
    siret: text(profile?.siret),
    vatNumber: text(profile?.vat_number),
  }
}

export const hourlyRateOf = (form: Pick<CoachForm, 'hourlyRate'>): number => {
  const rate = Number(form.hourlyRate.replace(',', '.'))
  return Number.isFinite(rate) && rate > 0 ? Math.min(MAX_HOURLY_RATE, Math.round(rate)) : 0
}

/** Ce que paie l'élève pour une séance : le tarif du coach, plus les frais d'OnlyPok. Le coach touche son tarif en entier. */
export const studentPrice = coachingPrice

const trimmed = (value: string): string | null => value.trim() || null

/** Les champs que la page Profil enregistre : tout sauf le tarif et les forfaits, qui vivent avec l'offre de coaching. */
export function profilePayload(form: CoachForm) {
  return {
    username: trimmed(form.username),
    bio: trimmed(form.bio),
    vision: trimmed(form.vision),
    years_experience: form.yearsExp,
    is_pro: form.isPro,
    rooms: form.rooms,
    variants: form.variants,
    advantages: form.advantages,
    target_players: form.targetPlayers,
    coaching_mode: form.coachingMode,
    phone: joinPhone(form.phoneCode, form.phone),
    address_line: trimmed(form.addressLine),
    city: trimmed(form.city),
    zip_code: trimmed(form.zipCode),
    country: form.country,
    is_company: form.isCompany,
    company_name: form.isCompany ? trimmed(form.companyName) : null,
    siret: form.isCompany ? trimmed(form.siret) : null,
    vat_number: form.isCompany ? trimmed(form.vatNumber) : null,
  }
}

/** L'inscription enregistre en plus le tarif et les forfaits. Les forfaits sans nom ni prix ne partent pas. */
export function onboardingPayload(form: CoachForm) {
  const { username: _username, ...rest } = profilePayload(form)
  return {
    ...rest,
    hourly_rate: hourlyRateOf(form) || null,
    coaching_packages: form.packages
      .filter((pack) => pack.name.trim() && Number(pack.price) > 0)
      .map((pack) => ({ ...pack, name: pack.name.trim(), desc: pack.desc.trim() })),
  }
}

/** L'offre de coaching publiée au catalogue à la fin de l'inscription. */
export function coachingListing(form: CoachForm, coachId: string, username: string) {
  return {
    coach_id: coachId,
    content_type: 'coaching',
    title: `Coaching avec ${username.trim() || 'ton coach'}`,
    published: true,
    price: hourlyRateOf(form),
    short_desc: (form.vision.trim() || form.bio.trim()).slice(0, 200) || null,
    variant: form.variants[0] ?? null,
    duration_minutes: 60,
    modules_count: 0,
  }
}

export function toggleIn(values: readonly string[], id: string, max = Infinity): string[] {
  if (values.includes(id)) return values.filter((value) => value !== id)
  return values.length >= max ? [...values] : [...values, id]
}

/** L'économie d'un forfait par rapport au même nombre de séances à l'unité. Rien si le forfait n'est pas moins cher. */
export function packageSaving(pack: Pick<CoachPackage, 'sessions' | 'price'>, rate: number): { full: number; saved: number; pct: number } | null {
  const price = Number(pack.price)
  const full = pack.sessions * rate
  if (!(price > 0) || !(full > price)) return null
  return { full, saved: Math.round((full - price) * 100) / 100, pct: Math.round(((full - price) / full) * 100) }
}

export const newPackage = (rate: number, id: string): CoachPackage => ({ id, name: '', sessions: 5, price: String(Math.round((rate || DEFAULT_HOURLY_RATE) * 4.5)), desc: '' })

/* ─── Inscription : quatre étapes ─── */
export const ONBOARDING_STEPS = [
  { key: 'game', title: 'Ton jeu', lead: 'Ce que tu joues et depuis quand. C’est ce que cherche un élève en premier.' },
  { key: 'offer', title: 'Ton offre', lead: 'Ton tarif et la façon dont tu acceptes les réservations.' },
  { key: 'pitch', title: 'Ta présentation', lead: 'Quelques lignes et tes résultats. Tu pourras tout compléter plus tard.' },
  { key: 'billing', title: 'Facturation', lead: 'Ces informations restent privées. Elles servent à te payer.' },
] as const
export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]['key']

/** Ce qui manque pour quitter une étape, en phrases. Vide : on peut continuer. */
export function stepIssues(step: OnboardingStepKey, form: CoachForm): string[] {
  const issues: string[] = []
  if (step === 'game') {
    if (form.variants.length === 0) issues.push('Choisis au moins une spécialité.')
    if (form.rooms.length === 0) issues.push('Choisis au moins une salle.')
    if (form.isPro === null) issues.push('Dis si tu vis du poker.')
  }
  if (step === 'offer') {
    if (hourlyRateOf(form) === 0) issues.push('Indique ton tarif pour une heure.')
    if (form.coachingMode === null) issues.push('Choisis comment tu acceptes les réservations.')
  }
  if (step === 'billing') {
    if (!form.phone.trim()) issues.push('Indique ton téléphone.')
    if (!form.addressLine.trim() || !form.zipCode.trim() || !form.city.trim()) issues.push('Complète ton adresse.')
    if (form.isCompany === null) issues.push('Choisis ton statut.')
    if (form.isCompany && (!form.companyName.trim() || !form.siret.trim())) issues.push('Indique la raison sociale et le SIRET.')
  }
  return issues
}

/** Toutes les étapes remplies ? Rejoué côté serveur avant de publier le profil (POST /api/coach/complete-onboarding). */
export function onboardingComplete(form: CoachForm): { ok: boolean; issues: string[] } {
  const issues = ONBOARDING_STEPS.flatMap(({ key }) => stepIssues(key, form))
  return { ok: issues.length === 0, issues }
}

/** La première étape incomplète : là où reprendre une inscription interrompue. */
export function firstOpenStep(form: CoachForm): number {
  const index = ONBOARDING_STEPS.findIndex(({ key }) => stepIssues(key, form).length > 0)
  return index === -1 ? ONBOARDING_STEPS.length - 1 : index
}

/* ─── Profil : ce qu'un élève voit, et ce qui manque ─── */
export interface ProfileCheck { key: string; label: string; done: boolean; anchor: string }

export function profileChecks(form: CoachForm, extra: { hasAvatar: boolean; proofs: number; statsProofs: number }): ProfileCheck[] {
  return [
    { key: 'avatar', label: 'Une photo', done: extra.hasAvatar, anchor: 'presentation' },
    { key: 'vision', label: 'Une phrase d’accroche', done: form.vision.trim().length > 0, anchor: 'presentation' },
    { key: 'bio', label: 'Une présentation', done: form.bio.trim().length >= 80, anchor: 'presentation' },
    { key: 'variants', label: 'Tes spécialités', done: form.variants.length > 0, anchor: 'specialites' },
    { key: 'advantages', label: 'Ce que comprend ton coaching', done: form.advantages.length > 0, anchor: 'specialites' },
    { key: 'stats', label: 'Une preuve de tes stats', done: extra.statsProofs > 0, anchor: 'preuves' },
    { key: 'proofs', label: 'Trois preuves ou plus', done: extra.proofs >= 3, anchor: 'preuves' },
  ]
}

export const completion = (checks: readonly ProfileCheck[]): number => (checks.length === 0 ? 0 : Math.round((checks.filter((check) => check.done).length / checks.length) * 100))

export interface ProofRow { id: string; url: string; category: string | null; caption?: string | null; validation_status?: string | null; rejection_reason?: string | null }

/** Les preuves rangées par catégorie. Une catégorie inconnue retombe dans « Long terme », comme sur la page publique. */
export function groupProofs<T extends { category: string | null }>(proofs: readonly T[]): Record<string, T[]> {
  const groups: Record<string, T[]> = Object.fromEntries(PROOF_CATEGORIES.map(({ value }) => [value, [] as T[]]))
  for (const proof of proofs) {
    const key = proof.category && groups[proof.category] ? proof.category : 'longterme'
    groups[key].push(proof)
  }
  return groups
}

/** Peut-on encore ajouter une preuve dans cette catégorie ? */
export function canAddProof(category: string, count: number): boolean {
  const max = PROOF_CATEGORIES.find(({ value }) => value === category)?.max
  return max == null || count < max
}

export const PROOF_STATUS: Record<string, string> = { approved: 'Validée', rejected: 'Refusée', pending: 'En vérification' }

/** Le chemin dans le stockage, tiré de l'adresse publique d'une preuve. */
export function proofStoragePath(url: string): string | null {
  const tail = url.split('/coach-proofs/')[1]
  if (!tail) return null
  try { return decodeURIComponent(tail.split('?')[0]) } catch { return tail.split('?')[0] }
}

export interface ReviewLite { rating: number; coach_reply?: string | null }
export function reviewSummary(reviews: readonly ReviewLite[]): { count: number; average: number | null; unanswered: number } {
  if (reviews.length === 0) return { count: 0, average: null, unanswered: 0 }
  const total = reviews.reduce((sum, review) => sum + (Number(review.rating) || 0), 0)
  return { count: reviews.length, average: Math.round((total / reviews.length) * 10) / 10, unanswered: reviews.filter((review) => !review.coach_reply?.trim()).length }
}

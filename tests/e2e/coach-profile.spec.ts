import { test, expect } from '@playwright/test'
import {
  canAddProof, coachingListing, completion, firstOpenStep, formFromProfile, groupProofs, joinPhone, onboardingPayload,
  packageSaving, profileChecks, profilePayload, proofStoragePath, reviewSummary, splitPhone, stepIssues, studentPrice, toggleIn, type CoachForm,
} from '../../app/(coach)/coach/profile/coach-profile'

/* Profil et inscription du coach. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test coach-profile --reporter=list */

const form = (over: Partial<CoachForm> = {}): CoachForm => ({ ...formFromProfile(null), ...over })
const complete = form({
  variants: ['MTT'], rooms: ['Winamax'], isPro: true, hourlyRate: '90', coachingMode: 'manual',
  phone: '612345678', addressLine: '12 rue de la Paix', zipCode: '75002', city: 'Paris', isCompany: false,
})

test.describe('Téléphone', () => {
  test('un numéro enregistré se redécoupe en indicatif et numéro', () => {
    expect(splitPhone('+33612345678')).toEqual({ code: '+33', number: '612345678' })
    expect(splitPhone('+352 621 123 456')).toEqual({ code: '+352', number: '621123456' })
  })
  test('sans indicatif reconnu, le numéro reste entier', () => {
    expect(splitPhone('06 12 34 56 78')).toEqual({ code: '+33', number: '06 12 34 56 78' })
    expect(splitPhone(null)).toEqual({ code: '+33', number: '' })
  })
  test('recharger puis enregistrer ne double pas l’indicatif', () => {
    const { code, number } = splitPhone('+33612345678')
    expect(joinPhone(code, number)).toBe('+33612345678')
  })
  test('le zéro de tête tombe, un indicatif tapé à la main est gardé', () => {
    expect(joinPhone('+33', '06 12 34 56 78')).toBe('+33612345678')
    expect(joinPhone('+33', '+41 79 123 45 67')).toBe('+41791234567')
    expect(joinPhone('+33', '  ')).toBeNull()
  })
})

test.describe('Formulaire', () => {
  test('un profil vide donne des valeurs par défaut', () => {
    expect(formFromProfile(null)).toMatchObject({ yearsExp: 3, isPro: null, hourlyRate: '80', country: 'France', coachingMode: null, packages: [] })
  })
  test('un profil existant est repris tel quel', () => {
    const loaded = formFromProfile({ username: 'Mia', years_experience: 0, is_pro: false, variants: ['MTT', 7], coaching_mode: 'auto', hourly_rate: 120, coaching_packages: [{ name: 'Pack', sessions: 5, price: 500 }], phone: '+41791234567' })
    expect(loaded).toMatchObject({ username: 'Mia', yearsExp: 0, isPro: false, variants: ['MTT'], coachingMode: 'auto', hourlyRate: '120', phoneCode: '+41', phone: '791234567' })
    expect(loaded.packages[0]).toMatchObject({ name: 'Pack', sessions: 5, price: '500' })
  })
  test('la page Profil n’écrit ni le tarif ni les forfaits', () => {
    const payload = profilePayload(complete)
    expect(payload).not.toHaveProperty('hourly_rate')
    expect(payload).not.toHaveProperty('coaching_packages')
    expect(payload).toMatchObject({ phone: '+33612345678', is_company: false, company_name: null, coaching_mode: 'manual' })
  })
  test('un particulier n’enregistre pas de SIRET resté dans le formulaire', () => {
    expect(profilePayload(form({ isCompany: false, siret: '123', companyName: 'X' }))).toMatchObject({ siret: null, company_name: null })
    expect(profilePayload(form({ isCompany: true, siret: ' 123 ', companyName: 'X SAS' }))).toMatchObject({ siret: '123', company_name: 'X SAS' })
  })
  test('l’inscription enregistre le tarif et écarte les forfaits vides', () => {
    const payload = onboardingPayload({ ...complete, packages: [{ id: 'a', name: ' Pack 5 ', sessions: 5, price: '400', desc: '' }, { id: 'b', name: '', sessions: 5, price: '400', desc: '' }] })
    expect(payload.hourly_rate).toBe(90)
    expect(payload.coaching_packages).toEqual([{ id: 'a', name: 'Pack 5', sessions: 5, price: '400', desc: '' }])
    expect(payload).not.toHaveProperty('username')
  })
  test('l’offre publiée reprend le tarif, la spécialité et l’accroche', () => {
    expect(coachingListing({ ...complete, vision: 'Du reg au requin.' }, 'c1', 'Mia')).toMatchObject({ coach_id: 'c1', content_type: 'coaching', title: 'Coaching avec Mia', price: 90, variant: 'MTT', short_desc: 'Du reg au requin.', published: true })
  })
})

test.describe('Choix et tarifs', () => {
  test('cocher, décocher, et pas plus que le maximum', () => {
    expect(toggleIn(['MTT'], 'Cash')).toEqual(['MTT', 'Cash'])
    expect(toggleIn(['MTT', 'Cash'], 'MTT')).toEqual(['Cash'])
    expect(toggleIn(['MTT', 'Cash', 'PLO'], 'Live', 3)).toEqual(['MTT', 'Cash', 'PLO'])
  })
  test('l’élève paie le tarif plus les frais, le coach garde son tarif', () => {
    expect(studentPrice(100)).toBe(108)
    expect(studentPrice(85)).toBe(91.8)
  })
  test('l’économie d’un forfait se compare au tarif à l’unité', () => {
    expect(packageSaving({ sessions: 5, price: '360' }, 80)).toEqual({ full: 400, saved: 40, pct: 10 })
    expect(packageSaving({ sessions: 5, price: '400' }, 80)).toBeNull()
    expect(packageSaving({ sessions: 5, price: '' }, 80)).toBeNull()
  })
})

test.describe('Étapes de l’inscription', () => {
  test('chaque étape dit ce qui manque', () => {
    expect(stepIssues('game', form())).toHaveLength(3)
    expect(stepIssues('offer', form({ hourlyRate: '0' }))).toEqual(['Indique ton tarif pour une heure.', 'Choisis comment tu acceptes les réservations.'])
    expect(stepIssues('pitch', form())).toEqual([])
    expect(stepIssues('billing', form({ isCompany: true, phone: '6', addressLine: 'a', zipCode: '1', city: 'b' }))).toEqual(['Indique la raison sociale et le SIRET.'])
  })
  test('un formulaire complet passe partout', () => {
    for (const key of ['game', 'offer', 'pitch', 'billing'] as const) expect(stepIssues(key, complete)).toEqual([])
  })
  test('on reprend à la première étape incomplète', () => {
    expect(firstOpenStep(form())).toBe(0)
    expect(firstOpenStep(form({ variants: ['MTT'], rooms: ['Winamax'], isPro: false }))).toBe(1)
    expect(firstOpenStep(complete)).toBe(3)
  })
})

test.describe('Profil', () => {
  test('la complétion compte ce qui est fait', () => {
    const checks = profileChecks(form({ vision: 'Accroche', variants: ['MTT'] }), { hasAvatar: true, proofs: 1, statsProofs: 1 })
    expect(checks.filter((check) => check.done).map((check) => check.key)).toEqual(['avatar', 'vision', 'variants', 'stats'])
    expect(completion(checks)).toBe(57)
    expect(completion([])).toBe(0)
  })
  test('les preuves se rangent par catégorie, l’inconnu en long terme', () => {
    const groups = groupProofs([{ category: 'stats' }, { category: 'palmares' }, { category: null }])
    expect(groups.stats).toHaveLength(1)
    expect(groups.longterme).toHaveLength(2)
    expect(groups.eleves).toEqual([])
  })
  test('une catégorie pleine refuse une preuve de plus', () => {
    expect(canAddProof('stats', 4)).toBe(true)
    expect(canAddProof('stats', 5)).toBe(false)
    expect(canAddProof('eleves', 40)).toBe(true)
  })
  test('le chemin de stockage se tire de l’adresse publique', () => {
    expect(proofStoragePath('https://x.supabase.co/storage/v1/object/public/coach-proofs/u1/17_a%20b.png?t=1')).toBe('u1/17_a b.png')
    expect(proofStoragePath('https://x/autre.png')).toBeNull()
  })
  test('le résumé des avis donne la moyenne et les avis sans réponse', () => {
    expect(reviewSummary([{ rating: 5, coach_reply: 'Merci' }, { rating: 4 }, { rating: 4, coach_reply: ' ' }])).toEqual({ count: 3, average: 4.3, unanswered: 2 })
    expect(reviewSummary([])).toEqual({ count: 0, average: null, unanswered: 0 })
  })
})

import { test, expect } from '@playwright/test'
import { formFromProfile, onboardingComplete, onboardingPayload, type CoachForm } from '../../app/(coach)/coach/profile/coach-profile'

/* N3b : règle rejouée par POST /api/coach/complete-onboarding avant de passer
   onboarding_completed à true. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test coach-suspension --workers=1 */

const complete: CoachForm = {
  ...formFromProfile(null),
  variants: ['MTT'], rooms: ['Winamax'], isPro: true, hourlyRate: '90', coachingMode: 'manual',
  phone: '612345678', addressLine: '12 rue de la Paix', zipCode: '75002', city: 'Paris', isCompany: false,
}

test.describe('Fin d’inscription vérifiée par le serveur', () => {
  test('un profil vide ne peut pas être publié', () => {
    const check = onboardingComplete(formFromProfile({ role: 'coach' }))
    expect(check.ok).toBe(false)
    expect(check.issues.length).toBeGreaterThan(0)
  })

  test('le profil enregistré par l’inscription, relu depuis la base, est publiable', () => {
    // Le serveur ne voit que la ligne profiles : on fait l'aller-retour formulaire → colonnes → formulaire.
    const row = { role: 'coach', ...onboardingPayload(complete) }
    expect(onboardingComplete(formFromProfile(row))).toEqual({ ok: true, issues: [] })
  })

  test('il suffit d’un champ manquant pour refuser', () => {
    const row = { role: 'coach', ...onboardingPayload(complete), city: null }
    const check = onboardingComplete(formFromProfile(row))
    expect(check.ok).toBe(false)
    expect(check.issues).toContain('Complète ton adresse.')
  })

  test('société sans SIRET : refusé', () => {
    const row = { role: 'coach', ...onboardingPayload({ ...complete, isCompany: true, companyName: 'Poker SAS', siret: '' }) }
    expect(onboardingComplete(formFromProfile(row)).issues).toContain('Indique la raison sociale et le SIRET.')
  })
})

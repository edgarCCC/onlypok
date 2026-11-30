import { test, expect } from '@playwright/test'
import { checkoutConsentParams } from '../../app/api/stripe/checkout/consent'

/* L3 — accord aux CGV demandé par Stripe Checkout. Sans serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test checkout-consent --workers=1 --reporter=list */

const ORIGIN = 'https://onlypok.test'

test.describe('Accord aux CGV au paiement', () => {
  test('toujours requis, quel que soit le produit', () => {
    for (const type of ['coaching', 'formation', 'video', null]) {
      expect(checkoutConsentParams(type, ORIGIN).consent_collection).toEqual({ terms_of_service: 'required' })
    }
  })

  test('formation et vidéo : accès immédiat et renonciation à la rétractation', () => {
    for (const type of ['formation', 'video']) {
      expect(checkoutConsentParams(type, ORIGIN).custom_text.terms_of_service_acceptance.message).toBe(
        'J’accepte les [CGV](https://onlypok.test/legal/cgv) et je demande l’accès immédiat au contenu ; je reconnais perdre mon droit de rétractation dès l’accès.',
      )
    }
  })

  test('coaching : règles d’annulation et de remboursement, sans renonciation', () => {
    const message = checkoutConsentParams('coaching', ORIGIN).custom_text.terms_of_service_acceptance.message
    expect(message).toBe('J’accepte les [CGV](https://onlypok.test/legal/cgv), y compris les règles d’annulation et de remboursement.')
    expect(message).not.toContain('rétractation')
  })
})

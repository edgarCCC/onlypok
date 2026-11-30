/* L3 — accord aux CGV recueilli par Stripe Checkout (case obligatoire).
   Contenu numérique (formation, vidéo) : accord exprès pour l'accès immédiat et
   renonciation au droit de rétractation (C. consom. art. L221-28 13°).
   Le message personnalisé suffit à Stripe, même sans URL de CGV dans le dashboard
   (vérifié en mode test le 30/11/2026 ; sans custom_text, Stripe refuse la session). */
export function checkoutConsentParams(
  contentType: string | null | undefined,
  origin: string,
) {
  const cgv = `[CGV](${origin}/legal/cgv)`
  const message = contentType === 'coaching'
    ? `J’accepte les ${cgv}, y compris les règles d’annulation et de remboursement.`
    : `J’accepte les ${cgv} et je demande l’accès immédiat au contenu ; je reconnais perdre mon droit de rétractation dès l’accès.`
  return {
    consent_collection: { terms_of_service: 'required' as const },
    custom_text: { terms_of_service_acceptance: { message } },
  }
}

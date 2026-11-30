/* Frais OnlyPok, calculs dans lib/fees.ts. Coaching : ajoutés au tarif, payés par l'élève.
   Formations et vidéos : déduits du prix public. */
export const COACHING_FEE_PCT = 8
export const CONTENT_FEE_PCT = 15
/* Note privée du coach sur un élève : même plafond côté API (schéma de
   /api/coach/student-notes) et côté textarea (maxLength) de la page messages coach. */
export const NOTE_MAX_LENGTH = 100_000

/* Réponse du coach à un avis : même plafond que la contrainte SQL (sql/review-replies.sql). */
export const REVIEW_REPLY_MAX_LENGTH = 1000

/* Contact légal : à remplacer par l'adresse réelle une fois le domaine acheté (mentions légales). */
export const CONTACT_EMAIL = '[À COMPLÉTER]'

/* Reversements aux coachs (F3), règles « dû » à valider par Edgar (lib/payouts.ts).
   Coaching : une séance jouée devient due 48 h après son heure. Formation ou vidéo : 14 jours après l'achat. */
export const PAYOUT_COACHING_HOLD_HOURS = 48
export const PAYOUT_CONTENT_HOLD_DAYS = 14

/* Version des conditions coach (/legal/conditions-coach). À incrémenter à chaque modification du texte. */
export const COACH_TERMS_VERSION = '0.1-brouillon'

/* Version des CGV (/legal/cgv), acceptée au paiement Stripe et conservée avec l'achat
   (formation_purchases.terms_version). À incrémenter à chaque modification du texte. */
export const CGV_VERSION = '0.1-brouillon'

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

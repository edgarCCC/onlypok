import { COACHING_FEE_PCT, CONTENT_FEE_PCT } from '@/lib/constants'

/* Frais OnlyPok, source unique. Sans réseau ni React : testable seul.
   - Coaching : les frais s'AJOUTENT au tarif du coach. L'élève paie tarif + 8 %, le coach touche son tarif en entier.
   - Formation et vidéo : les frais se DÉDUISENT du prix public. L'élève paie le prix affiché, le coach touche 85 %. */

export type FeeKind = 'coaching' | 'content'
export interface PaymentSplit { amount_paid: number; net_amount: number; platform_fee_pct: number }

const cents = (value: number): number => Math.round(value * 100) / 100

export const feeKindOf = (contentType: string | null | undefined): FeeKind => (contentType === 'coaching' ? 'coaching' : 'content')
export const feePctOf = (kind: FeeKind): number => (kind === 'coaching' ? COACHING_FEE_PCT : CONTENT_FEE_PCT)

/** Ce que l'élève paie pour un coaching dont le coach a fixé le tarif `rate`, frais compris. */
export const coachingPrice = (rate: number): number => cents(rate * (1 + COACHING_FEE_PCT / 100))

/** Ce que le coach touche sur une formation ou une vidéo vendue `price`. */
export const contentNet = (price: number): number => cents(price * (1 - CONTENT_FEE_PCT / 100))

/** Ce que l'élève paie, en euros, pour un contenu dont le coach a fixé le prix `price`. */
export const publicPrice = (contentType: string | null | undefined, price: number): number =>
  feeKindOf(contentType) === 'coaching' ? coachingPrice(price) : cents(price)

/** Montant à facturer, en centimes. */
export const chargeCents = (contentType: string | null | undefined, price: number): number =>
  Math.round(publicPrice(contentType, price) * 100)

/** Part du coach sur un montant payé. `pct` permet de rejouer le taux enregistré à l'époque de la vente. */
export function netOf(kind: FeeKind, paid: number, pct: number = feePctOf(kind)): number {
  if (!(pct > 0)) return cents(paid)
  return cents(kind === 'coaching' ? paid / (1 + pct / 100) : paid * (1 - pct / 100))
}

/** Répartition enregistrée au paiement. */
export function splitPayment(contentType: string | null | undefined, paid: number): PaymentSplit {
  const kind = feeKindOf(contentType)
  return { amount_paid: cents(paid), net_amount: netOf(kind, paid), platform_fee_pct: feePctOf(kind) }
}

/** Montant à l'affichage, sans devise : « 60 », « 64,80 », « 1 080 ». */
export const priceText = (value: number): string =>
  new Intl.NumberFormat('fr-FR', Number.isInteger(value) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)

/** Prix d'un coaching tel que l'élève le voit, frais compris, sans devise. « — » sans tarif. */
export const coachingPriceText = (rate: number | string | null | undefined): string => {
  const value = Number(rate)
  return rate == null || rate === '' || !Number.isFinite(value) ? '—' : priceText(coachingPrice(value))
}

export const formatPrice = (value: number): string => `${priceText(value)} €`

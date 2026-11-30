import { test, expect } from '@playwright/test'
import {
  formatEuros, formatShortSession, renderPurchaseConfirmation, renderRefundIssued, renderRequestExpiredCoach, renderRequestExpiredStudent,
  renderSessionCancelledByCoach, renderSessionCancelledByStudent,
} from '../../lib/email'

/* Gabarits des emails d'argent et d'annulation (E7). Rendus purs, sans serveur ni Resend :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test emails --workers=1 */

const SESSION = '2026-12-05T13:30:00Z' // 14h30 à Paris (UTC+1 en décembre)
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

const all = [
  renderRequestExpiredStudent({ formationTitle: 'Push/fold', refundedCents: 4500, reason: 'no_answer' }),
  renderRequestExpiredStudent({ formationTitle: 'Push/fold', reason: 'pack_expired' }),
  renderRequestExpiredCoach({ formationTitle: 'Push/fold' }),
  renderSessionCancelledByCoach({ formationTitle: 'Push/fold', scheduledAt: SESSION, refunded: true, refundedCents: 4500 }),
  renderSessionCancelledByCoach({ formationTitle: 'Push/fold', scheduledAt: null, refunded: false }),
  renderSessionCancelledByStudent({ studentUsername: 'Viktor', formationTitle: 'Push/fold', scheduledAt: SESSION, late: true }),
  renderSessionCancelledByStudent({ studentUsername: 'Viktor', formationTitle: 'Push/fold', scheduledAt: null, late: false }),
  renderRefundIssued({ amountCents: 12990, itemTitle: 'Formation MTT' }),
]

test.describe('Emails : argent et annulations', () => {
  test('montants en euros, dates en heure de Paris', () => {
    expect(formatEuros(4500).replace(/\s/g, ' ')).toBe('45,00 €')
    expect(formatShortSession(SESSION)).toBe('05/12 à 14h30')
  })

  test('aucun gabarit ne contient undefined, null ou NaN', () => {
    for (const { subject, html } of all) {
      for (const text of [subject, plain(html)]) expect(text).not.toMatch(/undefined|null|NaN/)
    }
  })

  test('expiration : sujet, montant remboursé et délai bancaire', () => {
    const [student, packExpired, coach] = all
    expect(student.subject).toBe('Ta demande a expiré')
    expect(plain(student.html).replace(/\s/g, ' ')).toContain('45,00 €')
    expect(plain(student.html)).toContain('5 à 10 jours ouvrés')
    expect(plain(packExpired.html)).toContain('Ton pack a expiré')
    expect(plain(packExpired.html)).not.toContain('Montant remboursé')
    expect(coach.subject).toBe('Une demande a expiré sans réponse')
  })

  test('annulation par le coach : date dans le sujet, remboursement seulement si encaissé', () => {
    const [, , , refunded, unpaid] = all
    expect(refunded.subject).toBe('Ta séance du 05/12 à 14h30 est annulée par le coach')
    expect(plain(refunded.html)).toContain('Montant remboursé')
    expect(unpaid.subject).toBe('Ta séance est annulée par le coach')
    expect(plain(unpaid.html)).not.toContain('rembours')
  })

  test('annulation par l’élève : « la séance reste due » seulement à moins de 24 h', () => {
    const [late, early] = all.slice(5)
    expect(late.subject).toBe('Viktor a annulé sa séance du 05/12 à 14h30, la séance reste due')
    expect(plain(late.html)).toContain('la séance reste due')
    expect(early.subject).toBe('Viktor a annulé sa séance')
    expect(plain(early.html)).not.toContain('reste due')
  })

  test('remboursement Stripe : montant dans le sujet', () => {
    expect(all[7].subject.replace(/\s/g, ' ')).toBe('Tu as été remboursé de 129,90 €')
  })

  test('valeurs utilisateur échappées', () => {
    const { html } = renderSessionCancelledByStudent({ studentUsername: '<b>x</b>', formationTitle: 'a', scheduledAt: null, late: false })
    expect(html).not.toContain('<b>x</b>')
  })

  test('achat : sujet, montant, lien vers le contenu, CGV', () => {
    const formation = renderPurchaseConfirmation({ formationId: 'f1', title: 'Formation MTT', coachName: 'ViktorMTT', contentType: 'formation', amountCents: 12990 })
    const video = renderPurchaseConfirmation({ formationId: 'v1', title: 'Push/fold', coachName: 'ViktorMTT', contentType: 'video', amountCents: 1500 })
    expect(formation.subject).toBe('Ton achat : Formation MTT')
    expect(plain(formation.html).replace(/\s/g, ' ')).toContain('129,90 €')
    expect(formation.html).toContain('/formations/f1/learn"')
    expect(video.html).toContain('/formations/v1"')
    for (const { subject, html } of [formation, video]) {
      expect(html).toContain('/legal/cgv')
      expect(plain(html)).toContain('ViktorMTT')
      for (const text of [subject, plain(html)]) expect(text).not.toMatch(/undefined|null|NaN/)
    }
  })
})

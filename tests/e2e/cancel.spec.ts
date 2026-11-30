import { test, expect } from '@playwright/test'
import { CANCEL_FREE_HOURS, cancellationOutcome, coachCancelRollback, outcomeChangedMessage } from '../../lib/requests/cancel'
import { coachBalance, type LedgerSale } from '../../lib/payouts'
import { planBookingRefunds } from '../../app/api/stripe/webhook/refund-plan'

/* Annulation d'une séance par l'élève ou le coach (F1, décision X6). Tests unitaires, sans serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test cancel --workers=1 */

const NOW = new Date('2026-11-30T12:00:00Z')
const inHours = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString()

test.describe('Annulation : issue selon le délai', () => {
  test('le délai gratuit est de 24 heures', () => {
    expect(CANCEL_FREE_HOURS).toBe(24)
  })

  test('élève à 24 h 01 du début : séance recréditée', () => {
    expect(cancellationOutcome({ actor: 'student', status: 'scheduled', scheduledAt: inHours(24 + 1 / 60) }, NOW)).toBe('recredit')
  })

  test('élève à exactement 24 h : encore recréditée', () => {
    expect(cancellationOutcome({ actor: 'student', status: 'scheduled', scheduledAt: inHours(24) }, NOW)).toBe('recredit')
  })

  test('élève à 23 h 59 du début : séance due', () => {
    expect(cancellationOutcome({ actor: 'student', status: 'scheduled', scheduledAt: inHours(23 + 59 / 60) }, NOW)).toBe('late')
  })

  test('demande en attente : toujours recréditée, même à moins de 24 h', () => {
    expect(cancellationOutcome({ actor: 'student', status: 'pending_coach_approval', scheduledAt: inHours(1) }, NOW)).toBe('recredit')
    expect(cancellationOutcome({ actor: 'student', status: 'pending_coach_approval', scheduledAt: inHours(72) }, NOW)).toBe('recredit')
    expect(cancellationOutcome({ actor: 'student', status: 'pending_coach_approval', scheduledAt: null }, NOW)).toBe('recredit')
  })

  test('séance passée ou en cours : refusée, pour l’élève comme pour le coach', () => {
    expect(cancellationOutcome({ actor: 'student', status: 'scheduled', scheduledAt: inHours(-1 / 60) }, NOW)).toBe('past')
    expect(cancellationOutcome({ actor: 'student', status: 'scheduled', scheduledAt: inHours(0) }, NOW)).toBe('past')
    expect(cancellationOutcome({ actor: 'coach', status: 'scheduled', scheduledAt: inHours(-2) }, NOW)).toBe('past')
  })

  test('coach sur une séance confirmée à venir : remboursement, quel que soit le délai', () => {
    expect(cancellationOutcome({ actor: 'coach', status: 'scheduled', scheduledAt: inHours(1) }, NOW)).toBe('refund')
    expect(cancellationOutcome({ actor: 'coach', status: 'scheduled', scheduledAt: inHours(200) }, NOW)).toBe('refund')
  })

  test('coach sur une demande en attente : il refuse, il n’annule pas', () => {
    expect(cancellationOutcome({ actor: 'coach', status: 'pending_coach_approval', scheduledAt: inHours(48) }, NOW)).toBe('not_cancellable')
  })

  test('statuts non annulables et dates illisibles', () => {
    for (const status of ['paid_pending_schedule', 'completed', 'declined_by_coach', 'expired', 'refunded', 'cancelled_by_coach', 'cancelled_late']) {
      expect(cancellationOutcome({ actor: 'student', status, scheduledAt: inHours(48) }, NOW)).toBe('not_cancellable')
      expect(cancellationOutcome({ actor: 'coach', status, scheduledAt: inHours(48) }, NOW)).toBe('not_cancellable')
    }
    // Séance confirmée sans heure lisible : on ne devine pas le délai.
    expect(cancellationOutcome({ actor: 'student', status: 'scheduled', scheduledAt: null }, NOW)).toBe('not_cancellable')
    expect(cancellationOutcome({ actor: 'coach', status: 'scheduled', scheduledAt: 'pas une date' }, NOW)).toBe('not_cancellable')
  })
})

test.describe('Annulation : effet sur l’argent', () => {
  const RULES = { coachingHoldHours: 48, contentHoldDays: 14 }
  const sale = (sessions: LedgerSale['sessions']): LedgerSale =>
    ({ id: 's1', kind: 'coaching', netCents: 10_000, paidAt: inHours(-24 * 30), refundedAt: null, sessions })

  test('séance due (annulée à moins de 24 h) : comptée comme jouée pour le coach', () => {
    const late = sale([{ status: 'cancelled_late', scheduledAt: inHours(-72) }, { status: 'cancelled_late', scheduledAt: inHours(10) }])
    expect(coachBalance([late], [], NOW, RULES)).toMatchObject({ dueCents: 5_000, pendingCents: 5_000, refundedCents: 0 })
  })

  test('séance annulée par le coach : part remboursée, jamais due', () => {
    const cancelled = sale([{ status: 'cancelled_by_coach', scheduledAt: inHours(-72) }, { status: 'completed', scheduledAt: inHours(-72) }])
    expect(coachBalance([cancelled], [], NOW, RULES)).toMatchObject({ dueCents: 5_000, refundedCents: 5_000 })
  })

  test('webhook : une séance annulée par le coach n’est plus touchée', () => {
    const bookings = [{ id: 'a', status: 'cancelled_by_coach' }, { id: 'b', status: 'cancelled_late' }]
    expect(planBookingRefunds(bookings, [], true).toRefund).toEqual(['b'])
  })
})

test.describe('Annulation : pack expiré', () => {
  test('demande en attente sur un pack expiré : remboursée comme une expiration', () => {
    expect(cancellationOutcome({ actor: 'student', status: 'pending_coach_approval', scheduledAt: inHours(48), packExpired: true }, NOW)).toBe('expired_refund')
  })

  test('séance planifiée à plus de 24 h sur un pack expiré : ne peut plus être recréditée', () => {
    expect(cancellationOutcome({ actor: 'student', status: 'scheduled', scheduledAt: inHours(48), packExpired: true }, NOW)).toBe('pack_expired')
  })

  test('pack expiré sans effet sur une séance due ni sur l’annulation du coach', () => {
    expect(cancellationOutcome({ actor: 'student', status: 'scheduled', scheduledAt: inHours(2), packExpired: true }, NOW)).toBe('late')
    expect(cancellationOutcome({ actor: 'coach', status: 'scheduled', scheduledAt: inHours(48), packExpired: true }, NOW)).toBe('refund')
  })

  test('pack valable : rien ne change', () => {
    expect(cancellationOutcome({ actor: 'student', status: 'scheduled', scheduledAt: inHours(48), packExpired: false }, NOW)).toBe('recredit')
  })
})

test.describe('Annulation coach : retour arrière après un remboursement échoué', () => {
  test('remboursement déjà présent chez Stripe : la séance reste annulée', () => {
    expect(coachCancelRollback(true)).toBe('keep')
  })
  test('état Stripe illisible : on garde l’annulation (jamais « planifiée » avec l’argent rendu)', () => {
    expect(coachCancelRollback(null)).toBe('keep')
  })
  test('aucun remboursement : la séance redevient planifiée pour un nouvel essai', () => {
    expect(coachCancelRollback(false)).toBe('revert')
  })
})

test.describe('Annulation : message quand l’issue a changé', () => {
  test('le message décrit l’issue réelle', () => {
    expect(outcomeChangedMessage('late')).toContain('due')
    expect(outcomeChangedMessage('recredit')).toContain('recréditée')
    expect(outcomeChangedMessage('expired_refund')).toContain('remboursée')
    expect(outcomeChangedMessage('late')).not.toBe(outcomeChangedMessage('recredit'))
  })
})

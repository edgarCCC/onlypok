import { test, expect } from '@playwright/test'
import { planBookingRefunds } from '../../app/api/stripe/webhook/refund-plan'

/* Webhook charge.refunded : quelles séances passent en 'refunded'. Sans serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test refund-plan --workers=1 --reporter=list */

const pack = [
  { id: 'b1', status: 'scheduled' },
  { id: 'b2', status: 'declined_by_coach' },
  { id: 'b3', status: 'paid_pending_schedule' },
]

test.describe('Plan de remboursement des séances', () => {
  test('remboursement total : toutes les séances encore ouvertes', () => {
    expect(planBookingRefunds(pack, [], true)).toEqual({ toRefund: ['b1', 'b3'], unattributed: [] })
  })

  test('refus du coach (R1) : séance déjà refusée, rien à faire ni à signaler', () => {
    const refunds = [{ id: 're_1', status: 'succeeded', metadata: { booking_id: 'b2', reason: 'declined_by_coach' } }]
    expect(planBookingRefunds(pack, refunds, false)).toEqual({ toRefund: [], unattributed: [] })
  })

  test('partiel avec booking_id : seule cette séance', () => {
    const refunds = [{ id: 're_2', status: 'pending', metadata: { booking_id: 'b3' } }]
    expect(planBookingRefunds(pack, refunds, false).toRefund).toEqual(['b3'])
  })

  test('partiel manuel sans booking_id : alerte, aucune séance touchée', () => {
    const refunds = [{ id: 're_3', status: 'succeeded', metadata: {} }, { id: 're_4', status: 'failed', metadata: {} }]
    const plan = planBookingRefunds(pack, refunds, false)
    expect(plan.toRefund).toEqual([])
    expect(plan.unattributed.map(r => r.id)).toEqual(['re_3'])
  })

  test('rejeu : un refund déjà signalé ne réalerte pas', () => {
    const refunds = [{ id: 're_3', status: 'succeeded', metadata: { onlypok_alerted: '1' } }]
    expect(planBookingRefunds(pack, refunds, false).unattributed).toEqual([])
  })

  test('booking_id étranger à ce paiement : non attribuable', () => {
    const refunds = [{ id: 're_5', status: 'succeeded', metadata: { booking_id: 'autre' } }]
    expect(planBookingRefunds(pack, refunds, false)).toEqual({ toRefund: [], unattributed: [refunds[0]] })
  })
})

import { test, expect } from '@playwright/test'
import { isReminderDue, reminderWindow, type ReminderBooking } from '../../lib/reminders/due'

/* Rappels de séance. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test reminders --reporter=list */

const NOW = new Date('2026-11-12T07:00:00Z')
const inHours = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString()
const booking = (over: Partial<ReminderBooking>): ReminderBooking => ({ id: 'b1', scheduled_at: inHours(12), status: 'scheduled', reminder_sent_at: null, ...over })

test.describe('Rappels de séance', () => {
  test('une séance planifiée dans les prochaines 24 heures est rappelée', () => {
    expect(isReminderDue(booking({}), NOW)).toBe(true)
    expect(isReminderDue(booking({ scheduled_at: inHours(25.5) }), NOW)).toBe(true)
  })

  test('trop loin, trop proche ou déjà passée : pas de rappel', () => {
    expect(isReminderDue(booking({ scheduled_at: inHours(27) }), NOW)).toBe(false)
    expect(isReminderDue(booking({ scheduled_at: inHours(0.5) }), NOW)).toBe(false)
    expect(isReminderDue(booking({ scheduled_at: inHours(-3) }), NOW)).toBe(false)
  })

  test('jamais deux fois, et seulement pour une séance planifiée avec un horaire', () => {
    expect(isReminderDue(booking({ reminder_sent_at: inHours(-1) }), NOW)).toBe(false)
    expect(isReminderDue(booking({ status: 'pending_coach_approval' }), NOW)).toBe(false)
    expect(isReminderDue(booking({ status: 'completed' }), NOW)).toBe(false)
    expect(isReminderDue(booking({ scheduled_at: null }), NOW)).toBe(false)
  })

  test('la fenêtre lue en base couvre une journée, avec deux heures de marge', () => {
    expect(reminderWindow(NOW)).toEqual({ from: '2026-11-12T08:00:00.000Z', to: '2026-11-13T09:00:00.000Z' })
  })

  test('deux passages à un jour d’écart ne rappellent pas la même séance s’il n’y a pas de trou', () => {
    const tomorrow = new Date(NOW.getTime() + 24 * 3_600_000)
    const session = booking({ scheduled_at: inHours(25.5) })
    expect(isReminderDue(session, NOW)).toBe(true)
    // Une fois marquée, elle ne revient pas le lendemain
    expect(isReminderDue({ ...session, reminder_sent_at: NOW.toISOString() }, tomorrow)).toBe(false)
  })
})

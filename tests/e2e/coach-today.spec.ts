import { test, expect } from '@playwright/test'
import { averageRating, buildActivity, buildSetupSteps, buildTodos, countStudents, monthlyRevenue, nextSession, upcomingSessions, weekNumbers, type TodayBooking, type TodayPurchase } from '../../app/(coach)/coach/dashboard/today'

/* Calculs de la page Aujourd'hui. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test coach-today --reporter=list */

const NOW = new Date('2026-11-11T12:00:00Z')
const at = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000).toISOString()
const booking = (id: string, hours: number | null, status = 'scheduled'): TodayBooking => ({ id, scheduled_at: hours === null ? null : at(hours), status, student_id: 's1', meeting_url: null })
const purchase = (hours: number, amount: number | null, type: string, price = 0): TodayPurchase => ({ created_at: at(hours), amount_paid: amount, formations: { price, content_type: type } })

test.describe('Aujourd’hui, côté coach', () => {
  test('la prochaine séance est la plus proche à venir', () => {
    expect(nextSession([booking('tard', 48), booking('proche', 3), booking('passée', -30)], NOW)?.id).toBe('proche')
  })

  test('une séance commencée depuis moins d’une heure reste la prochaine', () => {
    expect(nextSession([booking('en-cours', -0.5), booking('après', 5)], NOW)?.id).toBe('en-cours')
    expect(nextSession([booking('finie', -1.5)], NOW)).toBeNull()
  })

  test('une séance sans horaire ou non planifiée n’est jamais la prochaine', () => {
    expect(nextSession([booking('sans-heure', null), booking('en-attente', 2, 'paid_pending_schedule')], NOW)).toBeNull()
  })

  test('la semaine compte 7 jours devant pour les séances, 7 jours derrière pour les ventes', () => {
    const week = weekNumbers(
      [booking('a', 24), booking('b', 24 * 6), booking('trop-loin', 24 * 8), booking('non-planifiée', 24, 'paid_pending_schedule')],
      [purchase(-24, 50, 'formation'), purchase(-48, 80, 'coaching'), purchase(-72, null, 'video', 20), purchase(-24 * 9, 500, 'formation')],
      NOW,
    )
    expect(week).toEqual({ sessions: 2, revenue: 150, contentSales: 2 })
  })

  test('rien à faire donne une liste vide', () => {
    expect(buildTodos({ requests: 0, unscheduled: 0, messages: 0, reviews: 0, drafts: 0 })).toEqual([])
  })

  test('les tâches sortent dans l’ordre d’urgence, accordées en nombre', () => {
    const todos = buildTodos({ requests: 2, unscheduled: 1, messages: 1, reviews: 2, drafts: 3 })
    expect(todos.map((todo) => todo.key)).toEqual(['requests', 'unscheduled', 'messages', 'reviews', 'drafts'])
    expect(todos[0].title).toBe('Demandes de créneau à valider')
    expect(todos[2].title).toBe('Message non lu')
    expect(todos[3].href).toBe('/coach/reviews')
    expect(todos[4].href).toBe('/coach/formations?status=draft')
  })

  test('les étapes d’un nouveau coach se cochent une à une', () => {
    expect(buildSetupSteps({ profileDone: false, slots: 0, published: 0 }).map((step) => step.done)).toEqual([false, false, false])
    expect(buildSetupSteps({ profileDone: false, slots: 4, published: 1 }).map((step) => step.done)).toEqual([false, true, true])
  })

  test('le planning liste les séances à venir dans l’ordre, sans dépasser la limite', () => {
    const list = upcomingSessions([booking('c', 72), booking('a', 2), booking('b', 26), booking('passée', -5)], NOW, 2)
    expect(list.map((item) => item.id)).toEqual(['a', 'b'])
  })

  test('les revenus du mois s’additionnent par mois, le mois en cours en dernier', () => {
    const month = monthlyRevenue([purchase(-24, 50, 'formation'), purchase(-48, 30, 'coaching'), purchase(-24 * 40, 200, 'formation')], NOW)
    expect(month.series).toHaveLength(6)
    expect(month.current).toBe(80)
    expect(month.series[4].revenue).toBe(200)
  })

  test('un élève qui réserve et achète ne compte qu’une fois', () => {
    const bought: TodayPurchase = { ...purchase(-1, 10, 'formation'), profiles: { id: 's1', username: 'Nina' } }
    const other: TodayPurchase = { ...purchase(-2, 10, 'formation'), profiles: { id: 's2', username: 'Tom' } }
    expect(countStudents([booking('a', 5)], [bought, other])).toBe(2)
  })

  test('la note moyenne ignore les avis sans note', () => {
    expect(averageRating([])).toBeNull()
    expect(averageRating([{ id: 'r1', rating: 5, created_at: at(-1), student_id: 's1' }, { id: 'r2', rating: null, created_at: at(-2), student_id: 's1' }, { id: 'r3', rating: 4, created_at: at(-3), student_id: 's1' }])).toBe(4.5)
  })

  test('l’activité mêle achats, réservations et avis, du plus récent au plus ancien', () => {
    const activity = buildActivity({
      purchases: [{ ...purchase(-30, 49, 'formation'), id: 'p1', formations: { title: 'Cash 6-max', price: 49, content_type: 'formation' }, profiles: { id: 's2', username: 'Tom' } }],
      bookings: [{ ...booking('b1', 24), created_at: at(-2) }],
      reviews: [{ id: 'r1', rating: 5, created_at: at(-10), student_id: 's1' }],
      names: new Map([['s1', 'Nina']]),
    })
    expect(activity.map((item) => item.key)).toEqual(['booking-b1', 'review-r1', 'purchase-p1'])
    expect(activity[0].title).toBe('Nina a une séance planifiée')
    expect(activity[2].title).toBe('Tom a acheté « Cash 6-max »')
    expect(activity[2].detail).toBe('49 €')
  })
})

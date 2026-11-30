import { test, expect } from '@playwright/test'
import { groupStudents, purchaseAmount, searchStudents, type StudentBooking, type StudentPurchase } from '../../app/(coach)/coach/students/students'

/* Élèves du coach. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test coach-students --reporter=list */

const NOW = new Date('2026-11-12T12:00:00Z')
const purchase = (over: Partial<StudentPurchase> & { who?: string }): StudentPurchase => ({
  id: 'p1', created_at: '2026-10-01T10:00:00Z', amount_paid: 49, formations: { title: 'Cash 6-max', content_type: 'formation', price: 49 },
  profiles: { id: over.who ?? 's1', username: over.who === 's2' ? 'Tom' : 'Nina', avatar_url: null }, ...over,
})
const booking = (over: Partial<StudentBooking>): StudentBooking => ({ id: 'b1', created_at: '2026-11-01T10:00:00Z', scheduled_at: '2026-11-14T18:00:00Z', status: 'scheduled', student_id: 's1', student: { username: 'Nina' }, ...over })

test.describe('Élèves du coach', () => {
  test('un élève qui achète et réserve n’apparaît qu’une fois, avec ses totaux', () => {
    const [nina] = groupStudents([purchase({}), purchase({ id: 'p2', amount_paid: 19 })], [booking({}), booking({ id: 'b2', status: 'completed', scheduled_at: '2026-11-03T18:00:00Z' })], NOW)
    expect(nina).toMatchObject({ id: 's1', username: 'Nina', spent: 68, completed: 1, nextSessionAt: '2026-11-14T18:00:00Z', firstSeenAt: '2026-10-01T10:00:00Z', lastActivityAt: '2026-11-01T10:00:00Z' })
    expect(nina.purchases).toHaveLength(2)
    expect(nina.sessions.map((session) => session.id)).toEqual(['b1', 'b2'])
  })

  test('un achat ancien sans montant prend le prix du contenu', () => {
    expect(purchaseAmount(purchase({ amount_paid: null }))).toBe(49)
    expect(purchaseAmount(purchase({ amount_paid: null, formations: null }))).toBe(0)
  })

  test('une séance passée ou non planifiée n’est pas la prochaine', () => {
    const [nina] = groupStudents([], [booking({ scheduled_at: '2026-11-10T18:00:00Z' }), booking({ id: 'b2', status: 'paid_pending_schedule', scheduled_at: null })], NOW)
    expect(nina.nextSessionAt).toBeNull()
  })

  test('les élèves avec une séance à venir passent devant, puis les plus récents', () => {
    const students = groupStudents(
      [purchase({ who: 's2', created_at: '2026-11-11T10:00:00Z' }), purchase({ id: 'p3', who: 's3', created_at: '2026-09-01T10:00:00Z', profiles: { id: 's3', username: 'Marius' } })],
      [booking({ created_at: '2026-08-01T10:00:00Z' })], NOW,
    )
    expect(students.map((student) => student.username)).toEqual(['Nina', 'Tom', 'Marius'])
  })

  test('un élève connu seulement par une réservation sans profil garde un nom par défaut', () => {
    expect(groupStudents([], [booking({ student: null })], NOW)[0].username).toBe('Élève')
  })

  test('la recherche ignore la casse et les espaces autour', () => {
    const students = groupStudents([purchase({}), purchase({ id: 'p2', who: 's2' })], [], NOW)
    expect(searchStudents(students, '  nIn ').map((student) => student.username)).toEqual(['Nina'])
    expect(searchStudents(students, '')).toHaveLength(2)
  })
})

// Les élèves du coach, reconstitués à partir de leurs achats et de leurs séances. Sans React ni réseau : testable seul.

type Named = { id?: string; username?: string | null; avatar_url?: string | null }
type FormationLite = { id?: string; title?: string | null; content_type?: string | null; price?: number | null }
export interface StudentPurchase { id: string; created_at: string; user_id?: string; amount_paid?: number | null; formations?: FormationLite | FormationLite[] | null; profiles?: Named | Named[] | null }
export interface StudentBooking {
  id: string; created_at: string; scheduled_at: string | null; status: string; student_id: string
  formation?: { id?: string; title?: string | null } | null; student?: Named | null
  notes?: string; tags?: string[]; progress_score?: number | null
}
export interface Student {
  id: string
  username: string
  avatarUrl: string | null
  purchases: StudentPurchase[]
  sessions: StudentBooking[]
  /** Total payé, tous achats confondus. */
  spent: number
  completed: number
  /** Prochaine séance planifiée, ou `null`. */
  nextSessionAt: string | null
  firstSeenAt: string
  lastActivityAt: string
}

const one = <T,>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? value[0] ?? null : value ?? null)
export const formationOf = (purchase: StudentPurchase): FormationLite | null => one(purchase.formations)
export const purchaseAmount = (purchase: StudentPurchase): number => Number(purchase.amount_paid ?? formationOf(purchase)?.price ?? 0) || 0
const time = (iso: string | null | undefined): number => (iso ? new Date(iso).getTime() : 0)

export function groupStudents(purchases: readonly StudentPurchase[], bookings: readonly StudentBooking[], now: Date): Student[] {
  const map = new Map<string, Student>()
  const get = (id: string, who: Named | null): Student => {
    let student = map.get(id)
    if (!student) {
      student = { id, username: who?.username || 'Élève', avatarUrl: who?.avatar_url ?? null, purchases: [], sessions: [], spent: 0, completed: 0, nextSessionAt: null, firstSeenAt: '', lastActivityAt: '' }
      map.set(id, student)
    } else if (student.username === 'Élève' && who?.username) {
      student.username = who.username
      student.avatarUrl = who.avatar_url ?? student.avatarUrl
    }
    return student
  }
  for (const purchase of purchases) {
    const who = one(purchase.profiles)
    const id = who?.id ?? purchase.user_id
    if (!id) continue
    get(id, who).purchases.push(purchase)
  }
  for (const booking of bookings) {
    if (!booking.student_id) continue
    get(booking.student_id, booking.student ?? null).sessions.push(booking)
  }

  const nowTime = now.getTime()
  for (const student of map.values()) {
    student.spent = student.purchases.reduce((sum, purchase) => sum + purchaseAmount(purchase), 0)
    student.completed = student.sessions.filter((session) => session.status === 'completed').length
    const upcoming = student.sessions
      .filter((session) => session.status === 'scheduled' && time(session.scheduled_at) >= nowTime)
      .sort((a, b) => time(a.scheduled_at) - time(b.scheduled_at))
    student.nextSessionAt = upcoming[0]?.scheduled_at ?? null
    const dates = [...student.purchases.map((purchase) => purchase.created_at), ...student.sessions.map((session) => session.created_at)].filter(Boolean).sort()
    student.firstSeenAt = dates[0] ?? ''
    student.lastActivityAt = dates[dates.length - 1] ?? ''
    student.sessions.sort((a, b) => time(b.scheduled_at ?? b.created_at) - time(a.scheduled_at ?? a.created_at))
    student.purchases.sort((a, b) => time(b.created_at) - time(a.created_at))
  }
  // Ceux qui ont une séance à venir d'abord, puis les plus récemment actifs
  return [...map.values()].sort((a, b) => {
    if (!!a.nextSessionAt !== !!b.nextSessionAt) return a.nextSessionAt ? -1 : 1
    if (a.nextSessionAt && b.nextSessionAt) return time(a.nextSessionAt) - time(b.nextSessionAt)
    return time(b.lastActivityAt) - time(a.lastActivityAt)
  })
}

export function searchStudents(students: readonly Student[], query: string): Student[] {
  const needle = query.trim().toLowerCase()
  return needle ? students.filter((student) => student.username.toLowerCase().includes(needle)) : [...students]
}

export const SESSION_STATUS: Record<string, string> = {
  scheduled: 'Planifiée', completed: 'Terminée', pending_coach_approval: 'À valider', paid_pending_schedule: 'Créneau à choisir',
  refunded: 'Remboursée', expired: 'Expirée', cancelled_late: 'Annulée tard (due)', cancelled_by_coach: 'Annulée par toi',
}

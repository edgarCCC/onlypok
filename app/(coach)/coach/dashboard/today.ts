// Calculs de la page Aujourd'hui, sans React ni réseau : testables seuls.

export interface TodayBooking { id: string; created_at?: string; scheduled_at: string | null; status: string; student_id: string; meeting_url: string | null }
export interface TodayFormation { id: string; published: boolean; content_type: string | null }
type PurchaseFormation = { title?: string | null; price?: number | null; content_type?: string | null }
type PurchaseBuyer = { id?: string; username?: string | null }
export interface TodayPurchase { id?: string; created_at: string; amount_paid: number | null; formations: PurchaseFormation | PurchaseFormation[] | null; profiles?: PurchaseBuyer | PurchaseBuyer[] | null }
export interface TodayReview { id: string; rating: number | null; created_at: string; student_id: string | null; coach_reply?: string | null }
export interface Activity { key: string; at: string; title: string; detail: string; href: string }
export interface Todo { key: string; count: number; title: string; detail: string; cta: string; href: string }
export interface SetupStep { key: string; title: string; detail: string; cta: string; href: string; done: boolean }

const HOUR = 60 * 60 * 1000
const WEEK = 7 * 24 * HOUR
/* Une séance commencée depuis moins d'une heure reste « la prochaine » : le coach peut encore la rejoindre. */
const STARTED_GRACE = HOUR

const plural = (count: number, one: string, many: string) => (count > 1 ? many : one)
const formationOf = (purchase: TodayPurchase) => (Array.isArray(purchase.formations) ? purchase.formations[0] : purchase.formations)
const buyerOf = (purchase: TodayPurchase) => (Array.isArray(purchase.profiles) ? purchase.profiles[0] : purchase.profiles)
const amountOf = (purchase: TodayPurchase) => purchase.amount_paid ?? formationOf(purchase)?.price ?? 0
const monthKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

/** Les séances planifiées à venir, la plus proche d'abord. */
export function upcomingSessions(bookings: readonly TodayBooking[], now: Date, limit = 5): TodayBooking[] {
  const from = now.getTime() - STARTED_GRACE
  return bookings
    .filter((booking) => booking.status === 'scheduled' && booking.scheduled_at && new Date(booking.scheduled_at).getTime() >= from)
    .sort((a, b) => new Date(a.scheduled_at as string).getTime() - new Date(b.scheduled_at as string).getTime())
    .slice(0, limit)
}

export function nextSession(bookings: readonly TodayBooking[], now: Date): TodayBooking | null {
  return upcomingSessions(bookings, now, 1)[0] ?? null
}

export function weekNumbers(bookings: readonly TodayBooking[], purchases: readonly TodayPurchase[], now: Date) {
  const time = now.getTime()
  const sessions = bookings.filter((booking) => {
    if (booking.status !== 'scheduled' || !booking.scheduled_at) return false
    const at = new Date(booking.scheduled_at).getTime()
    return at >= time - STARTED_GRACE && at <= time + WEEK
  }).length
  const recent = purchases.filter((purchase) => {
    const at = new Date(purchase.created_at).getTime()
    return at >= time - WEEK && at <= time
  })
  const revenue = recent.reduce((sum, purchase) => sum + amountOf(purchase), 0)
  const contentSales = recent.filter((purchase) => formationOf(purchase)?.content_type !== 'coaching').length
  return { sessions, revenue, contentSales }
}

export function buildTodos({ requests, unscheduled, messages, reviews, drafts }: { requests: number; unscheduled: number; messages: number; reviews: number; drafts: number }): Todo[] {
  const todos: Todo[] = []
  if (requests > 0) todos.push({ key: 'requests', count: requests, title: `${plural(requests, 'Demande de créneau', 'Demandes de créneau')} à valider`, detail: plural(requests, 'Un élève attend ta réponse.', 'Des élèves attendent ta réponse.'), cta: 'Répondre', href: '/coach/agenda?tab=validate' })
  if (unscheduled > 0) todos.push({ key: 'unscheduled', count: unscheduled, title: `${plural(unscheduled, 'Séance payée', 'Séances payées')} sans créneau`, detail: 'L’élève a payé mais n’a pas encore choisi son horaire.', cta: 'Voir', href: '/coach/agenda?tab=upcoming' })
  if (messages > 0) todos.push({ key: 'messages', count: messages, title: plural(messages, 'Message non lu', 'Messages non lus'), detail: plural(messages, 'Un élève t’a écrit.', 'Tes élèves t’ont écrit.'), cta: 'Lire', href: '/coach/messages' })
  if (reviews > 0) todos.push({ key: 'reviews', count: reviews, title: `${plural(reviews, 'Avis', 'Avis')} sans réponse`, detail: 'Une réponse se lit sur ton profil, sous l’avis.', cta: 'Répondre', href: '/coach/reviews' })
  if (drafts > 0) todos.push({ key: 'drafts', count: drafts, title: `${plural(drafts, 'Contenu', 'Contenus')} en brouillon`, detail: 'Invisible au catalogue tant qu’il n’est pas publié.', cta: 'Ouvrir', href: '/coach/formations?status=draft' })
  return todos
}

export function buildSetupSteps({ profileDone, slots, published }: { profileDone: boolean; slots: number; published: number }): SetupStep[] {
  return [
    { key: 'profile', title: 'Compléter ton profil', detail: 'Photo, présentation et tarif : ce que voit un élève avant de réserver.', cta: 'Compléter', href: '/coach/onboarding', done: profileDone },
    { key: 'slots', title: 'Ouvrir des créneaux', detail: 'Sans disponibilité, personne ne peut réserver de séance.', cta: 'Ouvrir', href: '/coach/agenda?tab=availability', done: slots > 0 },
    { key: 'content', title: 'Publier un premier contenu', detail: 'Une formation, une vidéo ou une offre de coaching.', cta: 'Créer', href: '/coach/formations/new?type=formation', done: published > 0 },
  ]
}

/** Les revenus mois par mois, du plus ancien au mois en cours, et le total du mois en cours. */
export function monthlyRevenue(purchases: readonly TodayPurchase[], now: Date, months = 6): { series: { key: string; label: string; revenue: number }[]; current: number } {
  const series = Array.from({ length: months }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - (months - 1 - index), 1)
    const key = monthKey(date)
    const revenue = purchases.filter((purchase) => monthKey(new Date(purchase.created_at)) === key).reduce((sum, purchase) => sum + amountOf(purchase), 0)
    return { key, label: date.toLocaleDateString('fr-FR', { month: 'short' }), revenue }
  })
  return { series, current: series[series.length - 1]?.revenue ?? 0 }
}

/** Nombre d'élèves distincts : ceux qui ont réservé et ceux qui ont acheté. */
export function countStudents(bookings: readonly TodayBooking[], purchases: readonly TodayPurchase[]): number {
  const ids = new Set<string>()
  bookings.forEach((booking) => { if (booking.student_id) ids.add(booking.student_id) })
  purchases.forEach((purchase) => { const id = buyerOf(purchase)?.id; if (id) ids.add(id) })
  return ids.size
}

export function averageRating(reviews: readonly TodayReview[]): number | null {
  const ratings = reviews.map((review) => review.rating).filter((rating): rating is number => typeof rating === 'number')
  return ratings.length ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : null
}

const BOOKING_ACTIVITY: Record<string, string> = {
  pending_coach_approval: 'demande un créneau',
  scheduled: 'a une séance planifiée',
  paid_pending_schedule: 'a payé une séance',
  completed: 'a terminé une séance',
  refunded: 'a une séance remboursée',
  expired: 'a une séance expirée',
}

/** Ce qui s'est passé récemment : achats, réservations et avis, du plus récent au plus ancien. */
export function buildActivity({ purchases, bookings, reviews, names, limit = 6 }: {
  purchases: readonly TodayPurchase[]; bookings: readonly TodayBooking[]; reviews: readonly TodayReview[]
  names: ReadonlyMap<string, string>; limit?: number
}): Activity[] {
  const nameOf = (id: string | null | undefined) => (id && names.get(id)) || 'Un élève'
  const items: Activity[] = []
  purchases.forEach((purchase, index) => {
    const formation = formationOf(purchase)
    const coaching = formation?.content_type === 'coaching'
    items.push({
      key: `purchase-${purchase.id ?? index}`, at: purchase.created_at,
      title: `${buyerOf(purchase)?.username ?? 'Un élève'} a acheté ${coaching ? 'une séance' : `« ${formation?.title ?? 'un contenu'} »`}`,
      detail: `${amountOf(purchase).toLocaleString('fr-FR', { maximumFractionDigits: 0 })} €`, href: '/coach/revenue',
    })
  })
  bookings.forEach((booking) => {
    const label = BOOKING_ACTIVITY[booking.status]
    if (!label || !booking.created_at) return
    items.push({ key: `booking-${booking.id}`, at: booking.created_at, title: `${nameOf(booking.student_id)} ${label}`, detail: 'Coaching', href: booking.status === 'pending_coach_approval' ? '/coach/agenda?tab=validate' : '/coach/agenda' })
  })
  reviews.forEach((review) => {
    items.push({ key: `review-${review.id}`, at: review.created_at, title: `${nameOf(review.student_id)} a laissé un avis`, detail: review.rating != null ? `${review.rating} sur 5` : 'Avis', href: '/coach/reviews' })
  })
  return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime()).slice(0, limit)
}

/* Rappels de séance : quelles séances rappeler maintenant. Sans réseau : testable seul. */

export interface ReminderBooking { id: string; scheduled_at: string | null; status: string; reminder_sent_at: string | null }

/** La tâche tourne une fois par jour : elle rappelle les séances des prochaines 26 heures. Deux heures de marge couvrent un déclenchement en retard. */
export const REMINDER_WINDOW_HOURS = 26
/** Une séance qui commence dans moins d'une heure n'est plus rappelée : l'email arriverait trop tard pour servir. */
export const REMINDER_MIN_LEAD_HOURS = 1

const HOUR = 60 * 60 * 1000

export function reminderWindow(now: Date): { from: string; to: string } {
  return { from: new Date(now.getTime() + REMINDER_MIN_LEAD_HOURS * HOUR).toISOString(), to: new Date(now.getTime() + REMINDER_WINDOW_HOURS * HOUR).toISOString() }
}

export function isReminderDue(booking: ReminderBooking, now: Date): boolean {
  if (booking.status !== 'scheduled' || !booking.scheduled_at || booking.reminder_sent_at) return false
  const at = new Date(booking.scheduled_at).getTime()
  return at >= now.getTime() + REMINDER_MIN_LEAD_HOURS * HOUR && at <= now.getTime() + REMINDER_WINDOW_HOURS * HOUR
}

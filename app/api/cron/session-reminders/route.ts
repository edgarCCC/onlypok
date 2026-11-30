import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { sendSessionReminderEmail } from '@/lib/email'
import { isReminderDue, reminderWindow, type ReminderBooking } from '@/lib/reminders/due'
import { createAdminSupabaseClient } from '@/lib/supabase/server'

/* Tâche quotidienne (vercel.json) : rappelle par email les séances des prochaines 24 heures, à l'élève et au coach.
   - Réservée à Vercel Cron : il envoie « Authorization: Bearer $CRON_SECRET ». Sans CRON_SECRET configuré, la route refuse tout.
   - Chaque séance est marquée AVANT l'envoi (reminder_sent_at) : deux exécutions en parallèle n'envoient pas deux fois.
   - Sans la colonne reminder_sent_at (sql/session-reminders.sql), la lecture échoue et rien n'est envoyé. */
export const dynamic = 'force-dynamic'
const MAX_PER_RUN = 200

type Row = ReminderBooking & { coach_id: string; student_id: string; formation_id: string | null; meeting_url: string | null }

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  const given = Buffer.from(req.headers.get('authorization') ?? '')
  const expected = Buffer.from(`Bearer ${secret}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const admin = createAdminSupabaseClient()
  const now = new Date()
  const { from, to } = reminderWindow(now)
  const { data, error } = await admin.from('bookings')
    .select('id, scheduled_at, status, reminder_sent_at, coach_id, student_id, formation_id, meeting_url')
    .eq('status', 'scheduled').is('reminder_sent_at', null).gte('scheduled_at', from).lte('scheduled_at', to)
    .order('scheduled_at', { ascending: true }).limit(MAX_PER_RUN)
  if (error) {
    console.error('[cron/session-reminders] lecture', error.message)
    return NextResponse.json({ error: 'Lecture impossible' }, { status: 500 })
  }

  const due = ((data ?? []) as Row[]).filter((booking) => isReminderDue(booking, now))
  if (due.length === 0) return NextResponse.json({ ok: true, reminded: 0 })

  // bookings n'a pas de clé étrangère vers profiles : noms et titres se lisent à part
  const userIds = [...new Set(due.flatMap((booking) => [booking.coach_id, booking.student_id]))]
  const formationIds = [...new Set(due.map((booking) => booking.formation_id).filter((id): id is string => !!id))]
  const [profilesRes, formationsRes] = await Promise.all([
    admin.from('profiles').select('id, username').in('id', userIds),
    formationIds.length ? admin.from('formations').select('id, title').in('id', formationIds) : Promise.resolve({ data: [] as { id: string; title: string | null }[] }),
  ])
  const nameOf = new Map(((profilesRes.data ?? []) as { id: string; username: string | null }[]).map((profile) => [profile.id, profile.username]))
  const titleOf = new Map(((formationsRes.data ?? []) as { id: string; title: string | null }[]).map((formation) => [formation.id, formation.title]))

  let reminded = 0
  let emails = 0
  for (const booking of due) {
    // On marque d'abord, en exigeant que personne ne l'ait fait entre-temps : une seule exécution gagne
    const { data: claimed, error: claimError } = await admin.from('bookings')
      .update({ reminder_sent_at: new Date().toISOString() }).eq('id', booking.id).is('reminder_sent_at', null).select('id')
    if (claimError || !claimed || claimed.length === 0) continue
    reminded++
    const title = (booking.formation_id && titleOf.get(booking.formation_id)) || 'Coaching'
    const scheduledAt = booking.scheduled_at as string
    const [toStudent, toCoach] = await Promise.all([
      sendSessionReminderEmail({ recipientId: booking.student_id, role: 'student', otherUsername: nameOf.get(booking.coach_id) ?? 'ton coach', formationTitle: title, scheduledAt, meetingUrl: booking.meeting_url }),
      sendSessionReminderEmail({ recipientId: booking.coach_id, role: 'coach', otherUsername: nameOf.get(booking.student_id) ?? 'ton élève', formationTitle: title, scheduledAt, meetingUrl: booking.meeting_url }),
    ])
    emails += Number(toStudent) + Number(toCoach)
  }
  return NextResponse.json({ ok: true, reminded, emails })
}

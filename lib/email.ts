import { Resend } from 'resend'
import { createAdminSupabaseClient } from '@/lib/supabase/server'
import { COACH_APPROVAL_HOURS, DEFAULT_COACH_TIMEZONE } from '@/lib/timezone'
import { getAppUrl } from '@/lib/app-origin'
import { CONTACT_EMAIL } from '@/lib/constants'
import { ONBOARDING_STEPS } from '@/app/(coach)/coach/profile/coach-profile'

/* Expéditeur de test Resend (fonctionne sans domaine vérifié, vers le compte
   propriétaire uniquement). Définir EMAIL_FROM une fois le domaine vérifié. */
const FALLBACK_FROM = 'OnlyPok <onboarding@resend.dev>'

/* Les heures des emails sont rendues côté serveur (UTC sur Vercel) :
   on force le fuseau du coach et on l'indique dans le texte. */
const EMAIL_TIMEZONE = DEFAULT_COACH_TIMEZONE
const EMAIL_TZ_LABEL = 'heure de Paris'

function getFrom(): string {
  return process.env.EMAIL_FROM?.trim() || FALLBACK_FROM
}

type EmailType =
  | 'coach_new_booking' | 'student_booking_accepted' | 'student_booking_declined'
  | 'coach_slot_proposed' | 'student_slot_proposed' | 'coach_proof_reviewed' | 'admin_alert' | 'session_reminder'
  | 'coach_welcome' | 'coach_profile_live' | 'coach_suspended'
  | 'student_request_expired' | 'coach_request_expired' | 'student_session_cancelled' | 'coach_session_cancelled'
  | 'student_refunded' | 'student_purchase_confirmed'

let resendClient: Resend | null = null
function getResend(type: EmailType): Resend | null {
  const key = process.env.RESEND_API_KEY
  if (!key) {
    console.warn(`[email] RESEND_API_KEY absente : email "${type}" non envoyé.`)
    return null
  }
  if (!process.env.EMAIL_FROM) {
    console.warn(`[email] EMAIL_FROM absente : expéditeur de repli ${FALLBACK_FROM} utilisé pour "${type}".`)
  }
  resendClient ??= new Resend(key)
  return resendClient
}

/* Envoi centralisé : n'interrompt jamais l'appelant (envois « fire and forget »),
   mais journalise toute erreur Resend avec le type d'email. */
async function sendEmail(type: EmailType, payload: { to: string; subject: string; html: string }): Promise<boolean> {
  const resend = getResend(type)
  if (!resend) return false
  try {
    const { error } = await resend.emails.send({ from: getFrom(), ...payload, text: toPlainText(payload.html) })
    if (error) {
      console.error(`[email] échec Resend pour "${type}" :`, error.name, error.message)
      return false
    }
    return true
  } catch (err: unknown) {
    console.error(`[email] exception Resend pour "${type}" :`, err instanceof Error ? err.message : err)
    return false
  }
}

/* Version texte (clients sans HTML, filtres anti-spam), déduite du HTML : liens écrits en clair. */
export function toPlainText(html: string): string {
  return html
    .replace(/<head[\s\S]*?<\/head>/i, '')
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
      const text = label.replace(/<[^>]+>/g, '').replace(/\s*→\s*$/, '').trim()
      return href.includes(text) ? href : `${text} : ${href}`
    })
    .replace(/<br\s*\/?>|<\/(p|h1|tr|div|table)>/gi, '\n')
    .replace(/<\/td>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/* ── Get email from Supabase Auth ─────────────────────────── */
async function getUserEmail(userId: string, type: EmailType): Promise<string | null> {
  const admin = createAdminSupabaseClient()
  const { data, error } = await admin.auth.admin.getUserById(userId)
  if (error || !data.user?.email) {
    console.warn(`[email] destinataire introuvable pour "${type}" (user ${userId}) :`, error?.message ?? 'email absent')
    return null
  }
  return data.user.email
}

/* ── Date et heure d'une séance, dans le fuseau du coach ─────── */
function formatSession(iso: string): { dateStr: string; timeStr: string } {
  const date = new Date(iso)
  return {
    dateStr: date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: EMAIL_TIMEZONE }),
    timeStr: date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: EMAIL_TIMEZONE }).replace(':', 'h'),
  }
}

/* ── Échappe les valeurs utilisateur avant interpolation HTML (anti-injection) ── */
function esc(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/* ── Shared HTML shell ────────────────────────────────────── */
/* Palette Citron, version claire pour la lecture dans une boîte mail : fond #F4F6EE, carte blanche, texte #11140A,
   texte secondaire #2B2F26 et #5F6357, citron #C8F031 pour le bouton et le point du logo, mousse #58691B pour les montants. */
function shell(body: string) {
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { background: #F4F6EE; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #11140A; }
    a { color: #2B2F26; }
  </style>
</head>
<body style="background:#F4F6EE; padding: 0;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6EE; padding: 40px 16px;">
    <tr><td align="center">
      <table width="100%" style="max-width:560px;">

        <!-- Header -->
        <tr><td style="padding-bottom:28px;">
          <table cellpadding="0" cellspacing="0">
            <tr>
              <td style="vertical-align:middle;"><div style="width:8px;height:8px;border-radius:2px;background:#C8F031;border:1px solid #11140A;font-size:0;line-height:0;"></div></td>
              <td style="padding-left:10px;font-size:14px;font-weight:700;letter-spacing:0.18em;color:#11140A;">ONLYPOK</td>
            </tr>
          </table>
        </td></tr>

        <!-- Card -->
        <tr><td style="background:#FFFFFF;border:1px solid rgba(17,20,10,0.09);border-radius:16px;padding:32px 32px 28px;">
          ${body}
        </td></tr>

        <!-- Footer -->
        <tr><td style="padding-top:24px;text-align:center;font-size:11px;color:#5F6357;line-height:1.6;">
          OnlyPok — la plateforme des coachs poker<br/>
          <a href="${getAppUrl()}" style="color:#5F6357;text-decoration:none;">${esc(getAppUrl().replace(/^https?:\/\//, ''))}</a>
        </td></tr>

      </table>
    </td></tr>
  </table>
</body>
</html>`
}

/* ── Pill badge helper ─────────────────────────────────────── */
function pill(text: string, color: string, bg: string) {
  return `<span style="display:inline-block;padding:3px 10px;border-radius:99px;background:${bg};border:1px solid ${color}40;font-size:11px;font-weight:700;color:${color};letter-spacing:0.05em;text-transform:uppercase;">${text}</span>`
}

/* ── CTA button ───────────────────────────────────────────── */
function cta(text: string, href: string) {
  return `<a href="${href}" style="display:inline-block;margin-top:22px;padding:12px 24px;border-radius:10px;background:#C8F031;color:#11140A;font-size:13px;font-weight:700;text-decoration:none;letter-spacing:0.02em;">${text}</a>`
}

/* ─────────────────────────────────────────────────────────── */
/* 1. Coach — nouvelle réservation reçue                       */
/*    Le texte suit le statut de la 1re séance : scheduled     */
/*    (résa instantanée, rien à faire), pending_coach_approval */
/*    (créneau à valider), paid_pending_schedule (l'élève      */
/*    choisira ses créneaux plus tard).                        */
/* ─────────────────────────────────────────────────────────── */
export type NewBookingStatus = 'scheduled' | 'pending_coach_approval' | 'paid_pending_schedule'

export function renderCoachNewBooking({ studentUsername, formationTitle, status, scheduledAt, packLabel, price }: {
  studentUsername: string
  formationTitle: string
  status: NewBookingStatus
  scheduledAt?: string | null
  packLabel?: string | null
  /** Prix du pack en euros, hors frais payés par l'élève. */
  price?: number | null
}): RenderedEmail {
  const appUrl = getAppUrl()
  const session = scheduledAt ? formatSession(scheduledAt) : null
  const when = session ? ` le <strong style="color:#11140A;">${session.dateStr} à ${session.timeStr}</strong> (${EMAIL_TZ_LABEL})` : ''
  const intro = status === 'scheduled'
    ? `Un élève vient de réserver ton coaching${when}. La séance est confirmée automatiquement : le lien de visio est dans ton agenda.`
    : status === 'pending_coach_approval'
      ? `Un élève vient de réserver ton coaching et propose un créneau${when}. Tu as <strong style="color:#8A2E1C;">${COACH_APPROVAL_HOURS} heures</strong> pour accepter ou refuser la demande.`
      : 'Un élève vient de réserver ton coaching. Il choisira ses créneaux dans son planning : tu recevras alors chaque demande à valider.'
  const note = status === 'pending_coach_approval'
    ? 'Le paiement de l\'élève est encaissé. Si tu refuses ou ne réponds pas à temps, il lui est remboursé.'
    : 'Le paiement de l\'élève est encaissé.'
  const link = status === 'pending_coach_approval'
    ? cta('Voir la demande →', `${appUrl}/coach/agenda?tab=validate`)
    : cta('Mon agenda →', `${appUrl}/coach/agenda?tab=upcoming`)

  return {
    subject: status === 'pending_coach_approval'
      ? `${studentUsername} a réservé ton coaching « ${formationTitle} » : à valider sous ${COACH_APPROVAL_HOURS} h`
      : `${studentUsername} a réservé ton coaching « ${formationTitle} »`,
    html: shell(`
    <p style="font-size:12px;color:#5F6357;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:14px;">Nouvelle réservation</p>

    <h1 style="font-size:22px;font-weight:800;color:#11140A;letter-spacing:-0.4px;margin-bottom:8px;line-height:1.2;">
      ${esc(studentUsername)} ${status === 'scheduled' ? 'a réservé une séance' : 'veut un coaching'}
    </h1>

    <p style="font-size:14px;color:#2B2F26;margin-bottom:24px;line-height:1.55;">${intro}</p>

    <table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(17,20,10,0.03);border:1px solid rgba(17,20,10,0.07);border-radius:12px;padding:16px 18px;margin-bottom:8px;">
      <tr>
        <td style="font-size:12px;color:#5F6357;padding-bottom:6px;">Formation</td>
        <td align="right">${pill('Coaching', '#2B2F26', 'rgba(17,20,10,0.12)')}</td>
      </tr>
      <tr>
        <td colspan="2" style="font-size:15px;font-weight:700;color:#11140A;padding-bottom:12px;">${esc(formationTitle)}</td>
      </tr>
      ${packLabel ? `<tr>
        <td style="font-size:12px;color:#5F6357;">Pack</td>
        <td align="right" style="font-size:13px;color:#2B2F26;font-weight:600;">${esc(packLabel)}</td>
      </tr>` : ''}
      ${price != null ? `<tr>
        <td style="font-size:12px;color:#5F6357;padding-top:6px;">Prix du pack</td>
        <td align="right" style="font-size:16px;font-weight:800;color:#58691B;">${formatEuros(Math.round(price * 100))}</td>
      </tr>` : ''}
    </table>

    <p style="font-size:12px;color:#5F6357;margin-bottom:0;margin-top:8px;">${note}</p>

    ${link}
  `),
  }
}

export function sendCoachNewBookingEmail({ coachId, ...args }: { coachId: string } & Parameters<typeof renderCoachNewBooking>[0]) {
  return sendRendered('coach_new_booking', coachId, renderCoachNewBooking(args))
}

/* ─────────────────────────────────────────────────────────── */
/* 2. Élève — coaching accepté                                 */
/* ─────────────────────────────────────────────────────────── */
export function renderStudentBookingAccepted({ coachUsername, formationTitle, bookingId, scheduledAt }: {
  coachUsername: string
  formationTitle: string
  bookingId: string
  /* Créneau déjà choisi (cas accept après confirm-slot) : l'email l'affiche
     au lieu d'inviter à choisir un créneau. */
  scheduledAt?: string | null
}): RenderedEmail {
  const appUrl = getAppUrl()
  const session = scheduledAt ? formatSession(scheduledAt) : null

  return {
    subject: `${coachUsername} a accepté ton coaching « ${formationTitle} »`,
    html: shell(`
    <div style="text-align:center;margin-bottom:24px;">
      <span style="display:inline-block;width:56px;height:56px;line-height:56px;border-radius:50%;background:rgba(88,105,27,0.12);border:1px solid rgba(88,105,27,0.3);font-size:24px;color:#58691B;text-align:center;">✓</span>
    </div>

    <p style="font-size:12px;color:#5F6357;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:10px;text-align:center;">Coaching confirmé</p>

    <h1 style="font-size:22px;font-weight:800;color:#11140A;letter-spacing:-0.4px;margin-bottom:10px;text-align:center;line-height:1.2;">
      Ton coaching a été accepté&nbsp;!
    </h1>

    <p style="font-size:14px;color:#2B2F26;margin-bottom:24px;line-height:1.55;text-align:center;">
      <strong style="color:#11140A;">${esc(coachUsername)}</strong> a accepté ta demande pour<br/>
      <em style="color:#2B2F26;">${esc(formationTitle)}</em>.<br/>
      ${session
        ? `Séance confirmée le <strong style="color:#11140A;">${session.dateStr} à ${session.timeStr}</strong> (${EMAIL_TZ_LABEL}). Le lien de visio est dans ton planning.`
        : 'Retrouve ta séance dans ton planning : lien de visio, ou choix du créneau s’il reste à planifier.'}
    </p>

    <div style="text-align:center;">
      ${cta(session ? 'Voir mon planning →' : 'Ouvrir mon planning →', `${appUrl}/schedule`)}
    </div>

    <p style="font-size:11px;color:#5F6357;margin-top:20px;text-align:center;">
      Référence réservation : ${esc(bookingId.slice(0, 8).toUpperCase())}
    </p>
  `),
  }
}

export function sendStudentBookingAcceptedEmail({ studentId, ...args }: { studentId: string } & Parameters<typeof renderStudentBookingAccepted>[0]) {
  return sendRendered('student_booking_accepted', studentId, renderStudentBookingAccepted(args))
}

/* ─────────────────────────────────────────────────────────── */
/* 3. Élève — coaching refusé (+ remboursement s'il y a eu     */
/*    encaissement)                                            */
/* ─────────────────────────────────────────────────────────── */
export function renderStudentBookingDeclined({ coachUsername, formationTitle, refunded, refundedCents }: {
  coachUsername: string
  formationTitle: string
  /* false : rien n'avait été encaissé (releaseDeclinedBookingPayment mode 'none'), pas de remboursement à annoncer */
  refunded: boolean
  refundedCents?: number | null
}): RenderedEmail {
  const appUrl = getAppUrl()

  return {
    subject: refunded
      ? `Ta demande de coaching « ${formationTitle} » : remboursement en cours`
      : `Ta demande de coaching « ${formationTitle} » n'a pas été acceptée`,
    html: shell(`
    <p style="font-size:12px;color:#5F6357;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:14px;">Coaching refusé</p>

    <h1 style="font-size:22px;font-weight:800;color:#11140A;letter-spacing:-0.4px;margin-bottom:10px;line-height:1.2;">
      Ta demande n'a pas été acceptée
    </h1>

    <p style="font-size:14px;color:#2B2F26;margin-bottom:20px;line-height:1.55;">
      <strong style="color:#11140A;">${esc(coachUsername)}</strong> n'a pas pu accepter ta demande de coaching pour
      <em style="color:#2B2F26;">${esc(formationTitle)}</em>.
    </p>

    ${!refunded ? '' : refundedCents ? refundBlock(refundedCents) : `
    <table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(88,105,27,0.04);border:1px solid rgba(88,105,27,0.15);border-radius:12px;padding:14px 18px;margin-bottom:8px;">
      <tr>
        <td style="font-size:13px;color:#2B2F26;">Ton remboursement</td>
        <td align="right" style="font-size:13px;color:#58691B;font-weight:700;">Automatique</td>
      </tr>
      <tr>
        <td colspan="2" style="font-size:12px;color:#5F6357;padding-top:4px;">${REFUND_DELAY}</td>
      </tr>
    </table>`}

    ${cta('Explorer d\'autres coachs →', `${appUrl}/coaches`)}
  `),
  }
}

export function sendStudentBookingDeclinedEmail({ studentId, ...args }: { studentId: string } & Parameters<typeof renderStudentBookingDeclined>[0]) {
  return sendRendered('student_booking_declined', studentId, renderStudentBookingDeclined(args))
}

/* ─────────────────────────────────────────────────────────── */
/* Bloc « lien de la session », affiché seulement s'il existe  */
/* ─────────────────────────────────────────────────────────── */
function meetingBlock(meetingUrl: string) {
  const href = esc(meetingUrl)
  return `
    <table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(17,20,10,0.06);border:1px solid rgba(17,20,10,0.25);border-radius:12px;padding:14px 18px;margin-bottom:22px;">
      <tr>
        <td style="font-size:12px;color:#5F6357;padding-bottom:6px;">Lien de la session</td>
      </tr>
      <tr>
        <td>
          <a href="${href}" style="font-size:14px;font-weight:700;color:#2B2F26;text-decoration:none;word-break:break-all;">${href}</a>
        </td>
      </tr>
    </table>`
}

/* ─────────────────────────────────────────────────────────── */
/* 4. Coach — créneau proposé par l'élève (à accepter)         */
/*    Appelé par confirm-slot : la réservation est alors en    */
/*    pending_coach_approval, sans lien de visio (meetingUrl   */
/*    null). Avec un lien, l'email annonce une séance planifiée.*/
/* ─────────────────────────────────────────────────────────── */
export function renderCoachSlotProposed({ studentUsername, formationTitle, scheduledAt, meetingUrl }: {
  studentUsername: string
  formationTitle: string
  scheduledAt: string
  meetingUrl?: string | null
}): RenderedEmail {
  const appUrl = getAppUrl()
  const { dateStr, timeStr } = formatSession(scheduledAt)
  const isPending = !meetingUrl

  return {
    subject: isPending
      ? `⏳ ${studentUsername} propose le ${dateStr} à ${timeStr} : à valider sous ${COACH_APPROVAL_HOURS} h`
      : `📅 ${studentUsername} a réservé le ${dateStr} à ${timeStr}`,
    html: shell(`
    <p style="font-size:12px;color:#5F6357;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:14px;">${isPending ? 'Créneau à valider' : 'Session planifiée'}</p>

    <h1 style="font-size:22px;font-weight:800;color:#11140A;letter-spacing:-0.4px;margin-bottom:8px;line-height:1.2;">
      ${isPending ? 'Nouveau créneau proposé' : 'Nouveau créneau réservé'}
    </h1>

    <p style="font-size:14px;color:#2B2F26;margin-bottom:22px;line-height:1.55;">
      <strong style="color:#11140A;">${esc(studentUsername)}</strong> ${isPending ? 'propose un créneau' : 'a sélectionné un créneau'} pour ton coaching <em style="color:#2B2F26;">${esc(formationTitle)}</em>.
      ${isPending ? `Tu as <strong style="color:#8A2E1C;">${COACH_APPROVAL_HOURS} heures</strong> pour accepter ou refuser la demande.` : ''}
    </p>

    <table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(17,20,10,0.06);border:1px solid rgba(17,20,10,0.2);border-radius:12px;padding:16px 18px;margin-bottom:22px;">
      <tr>
        <td style="font-size:12px;color:#5F6357;padding-bottom:4px;">Date</td>
        <td align="right" style="font-size:14px;font-weight:700;color:#11140A;">${dateStr}</td>
      </tr>
      <tr>
        <td style="font-size:12px;color:#5F6357;">Heure (${EMAIL_TZ_LABEL})</td>
        <td align="right" style="font-size:20px;font-weight:800;color:#2B2F26;">${timeStr}</td>
      </tr>
    </table>

    ${isPending
      ? `<p style="font-size:12px;color:#5F6357;margin-bottom:0;">
           Le paiement de l'élève est encaissé. Le lien de visio est créé quand tu acceptes ; en cas de refus, l'élève est remboursé.
         </p>
         ${cta('Accepter ou refuser →', `${appUrl}/coach/agenda?tab=validate`)}`
      : `${meetingBlock(meetingUrl)}
         ${cta('Rejoindre la session →', esc(meetingUrl))}
         &nbsp;&nbsp;
         ${cta('Voir mes sessions →', `${appUrl}/coach/agenda?tab=upcoming`)}`}
  `),
  }
}

export function sendCoachSlotConfirmedEmail({ coachId, ...args }: { coachId: string } & Parameters<typeof renderCoachSlotProposed>[0]) {
  return sendRendered('coach_slot_proposed', coachId, renderCoachSlotProposed(args))
}

/* ─────────────────────────────────────────────────────────── */
/* 5. Élève — demande de créneau envoyée (ou séance confirmée  */
/*    si un lien de visio est fourni)                          */
/* ─────────────────────────────────────────────────────────── */
export function renderStudentSlotProposed({ coachUsername, formationTitle, scheduledAt, meetingUrl }: {
  coachUsername: string
  formationTitle: string
  scheduledAt: string
  meetingUrl?: string | null
}): RenderedEmail {
  const appUrl = getAppUrl()
  const { dateStr, timeStr } = formatSession(scheduledAt)
  const isPending = !meetingUrl

  return {
    subject: isPending
      ? `⏳ Demande envoyée pour le ${dateStr} à ${timeStr} (${EMAIL_TZ_LABEL}), en attente du coach`
      : `Ton coaching est confirmé : ${dateStr} à ${timeStr}`,
    html: shell(`
    <div style="text-align:center;margin-bottom:22px;">
      <div style="display:inline-block;padding:10px 20px;border-radius:99px;background:${isPending ? 'rgba(138,46,28,0.12)' : 'rgba(17,20,10,0.12)'};border:1px solid ${isPending ? 'rgba(138,46,28,0.3)' : 'rgba(17,20,10,0.3)'};">
        <span style="font-size:13px;font-weight:700;color:${isPending ? '#8A2E1C' : '#2B2F26'};letter-spacing:0.04em;">${isPending ? 'DEMANDE ENVOYÉE' : 'SESSION CONFIRMÉE'}</span>
      </div>
    </div>

    <h1 style="font-size:22px;font-weight:800;color:#11140A;letter-spacing:-0.4px;margin-bottom:8px;line-height:1.2;text-align:center;">
      ${isPending ? 'Ta demande de créneau est envoyée' : 'Ton créneau est réservé&nbsp;!'}
    </h1>

    <p style="font-size:14px;color:#2B2F26;margin-bottom:22px;line-height:1.55;text-align:center;">
      Séance <em style="color:#2B2F26;">${esc(formationTitle)}</em> · coach : <strong style="color:#11140A;">${esc(coachUsername)}</strong>
      ${isPending ? `<br/>Le coach a <strong style="color:#8A2E1C;">${COACH_APPROVAL_HOURS} heures</strong> pour confirmer. Tu seras prévenu dès sa réponse ; en cas de refus, tu es remboursé.` : ''}
    </p>

    <table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(17,20,10,0.06);border:1px solid rgba(17,20,10,0.2);border-radius:12px;padding:18px 20px;margin-bottom:22px;">
      <tr>
        <td colspan="2" style="font-size:24px;font-weight:800;color:#11140A;text-align:center;padding-bottom:6px;">${timeStr}</td>
      </tr>
      <tr>
        <td colspan="2" style="font-size:13px;color:#2B2F26;text-align:center;">${dateStr} · ${EMAIL_TZ_LABEL}</td>
      </tr>
    </table>

    ${isPending ? '' : meetingBlock(meetingUrl)}

    <div style="text-align:center;">
      ${isPending ? '' : `${cta('Rejoindre la session →', esc(meetingUrl))}\n      &nbsp;&nbsp;`}
      ${cta('Mon planning →', `${appUrl}/schedule`)}
    </div>
  `),
  }
}

export function sendStudentSlotConfirmedEmail({ studentId, ...args }: { studentId: string } & Parameters<typeof renderStudentSlotProposed>[0]) {
  return sendRendered('student_slot_proposed', studentId, renderStudentSlotProposed(args))
}

/* ─────────────────────────────────────────────────────────── */
/* 5 bis. Rappel de séance, la veille, à l'élève et au coach    */
/* ─────────────────────────────────────────────────────────── */
export function renderSessionReminder({ role, otherUsername, formationTitle, scheduledAt, meetingUrl }: {
  /** Qui reçoit le rappel : le texte et le lien d'arrivée en dépendent. */
  role: 'student' | 'coach'
  otherUsername: string
  formationTitle: string
  scheduledAt: string
  meetingUrl?: string | null
}): RenderedEmail {
  const appUrl = getAppUrl()
  const { dateStr, timeStr } = formatSession(scheduledAt)
  const planning = role === 'coach' ? `${appUrl}/coach/agenda?tab=upcoming` : `${appUrl}/schedule`

  return {
    subject: `Rappel : coaching ${dateStr} à ${timeStr} (${EMAIL_TZ_LABEL})`,
    html: shell(`
    <p style="font-size:12px;color:#5F6357;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:14px;">Rappel de séance</p>

    <h1 style="font-size:22px;font-weight:800;color:#11140A;letter-spacing:-0.4px;margin-bottom:8px;line-height:1.2;">
      ${role === 'coach' ? 'Tu coaches' : 'Ta séance est'} ${dateStr} à ${timeStr}
    </h1>

    <p style="font-size:14px;color:#2B2F26;margin-bottom:22px;line-height:1.55;">
      Séance <em style="color:#2B2F26;">${esc(formationTitle)}</em> · ${role === 'coach' ? 'élève' : 'coach'} : <strong style="color:#11140A;">${esc(otherUsername)}</strong>.
      L'horaire est donné à l'${EMAIL_TZ_LABEL}.
    </p>

    ${meetingUrl ? meetingBlock(meetingUrl) : ''}

    <div>
      ${meetingUrl ? `${cta('Rejoindre la session →', esc(meetingUrl))}\n      &nbsp;&nbsp;` : ''}
      ${cta(role === 'coach' ? 'Mon agenda →' : 'Mon planning →', planning)}
    </div>
  `),
  }
}

export function sendSessionReminderEmail({ recipientId, ...args }: { recipientId: string } & Parameters<typeof renderSessionReminder>[0]): Promise<boolean> {
  return sendRendered('session_reminder', recipientId, renderSessionReminder(args))
}

/* ─────────────────────────────────────────────────────────── */
/* 6. Coach — preuve validée ou refusée par l'admin            */
/* ─────────────────────────────────────────────────────────── */
export function renderCoachProofReviewed({ status, categoryLabel, reason }: {
  status: 'approved' | 'rejected'
  categoryLabel: string
  reason?: string | null
}): RenderedEmail {
  const appUrl = getAppUrl()
  const isApproved = status === 'approved'

  return {
    subject: isApproved
      ? `Ta preuve « ${categoryLabel} » est validée`
      : `Ta preuve « ${categoryLabel} » a été refusée`,
    html: shell(`
    <p style="font-size:12px;color:#5F6357;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:14px;">Vérification de preuve</p>

    <h1 style="font-size:22px;font-weight:800;color:#11140A;letter-spacing:-0.4px;margin-bottom:8px;line-height:1.2;">
      ${isApproved ? 'Ta preuve est validée' : 'Ta preuve a été refusée'}
    </h1>

    <p style="font-size:14px;color:#2B2F26;margin-bottom:24px;line-height:1.55;">
      ${isApproved
        ? 'Notre équipe a vérifié ta preuve : elle est maintenant visible sur ton profil public et renforce ta crédibilité auprès des élèves.'
        : 'Notre équipe a examiné ta preuve mais n\'a pas pu la valider. Tu peux en soumettre une nouvelle depuis ton profil.'}
    </p>

    <table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(17,20,10,0.03);border:1px solid rgba(17,20,10,0.07);border-radius:12px;padding:16px 18px;margin-bottom:8px;">
      <tr>
        <td style="font-size:12px;color:#5F6357;padding-bottom:6px;">Catégorie</td>
        <td align="right">${isApproved
          ? pill('Validée', '#58691B', 'rgba(88,105,27,0.12)')
          : pill('Refusée', '#8A2E1C', 'rgba(138,46,28,0.12)')}</td>
      </tr>
      <tr>
        <td colspan="2" style="font-size:15px;font-weight:700;color:#11140A;">${esc(categoryLabel)}</td>
      </tr>
      ${!isApproved && reason ? `<tr>
        <td colspan="2" style="font-size:13px;color:#8A2E1C;padding-top:12px;line-height:1.5;">Motif : ${esc(reason)}</td>
      </tr>` : ''}
    </table>

    ${cta(isApproved ? 'Voir mon profil →' : 'Soumettre une nouvelle preuve →', `${appUrl}/coach/profile`)}
  `),
  }
}

export function sendCoachProofReviewedEmail({ coachId, ...args }: { coachId: string } & Parameters<typeof renderCoachProofReviewed>[0]) {
  return sendRendered('coach_proof_reviewed', coachId, renderCoachProofReviewed(args))
}

/* ─────────────────────────────────────────────────────────── */
/* 6 bis. Coach — parcours : bienvenue, profil en ligne, suspension */
/* ─────────────────────────────────────────────────────────── */
function eyebrow(text: string) {
  return `<p style="font-size:12px;color:#5F6357;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:14px;">${text}</p>`
}
function title(text: string) {
  return `<h1 style="font-size:22px;font-weight:800;color:#11140A;letter-spacing:-0.4px;margin-bottom:8px;line-height:1.2;">${text}</h1>`
}
function paragraph(text: string) {
  return `<p style="font-size:14px;color:#2B2F26;margin-bottom:16px;line-height:1.55;">${text}</p>`
}

/* Envoyé par POST /api/coach/apply quand le rôle coach vient d'être accordé. */
export function renderCoachWelcome(): RenderedEmail {
  const steps = ONBOARDING_STEPS
    .map(({ title: step, lead }, i) => `<tr><td style="font-size:13px;color:#5F6357;padding:4px 12px 4px 0;vertical-align:top;">${i + 1}</td><td style="font-size:14px;color:#11140A;padding:4px 0;"><strong>${step}</strong><br/><span style="font-size:12px;color:#5F6357;">${lead}</span></td></tr>`)
    .join('')

  return {
    subject: 'Bienvenue sur OnlyPok : termine ton inscription coach',
    html: shell(`
    ${eyebrow('Espace coach')}
    ${title('Bienvenue parmi les coachs OnlyPok')}
    ${paragraph(`Ton espace coach est activé. Il te reste ${ONBOARDING_STEPS.length} étapes avant que ton profil apparaisse dans l'annuaire :`)}
    <table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(17,20,10,0.03);border:1px solid rgba(17,20,10,0.07);border-radius:12px;padding:14px 18px;margin-bottom:8px;">
      ${steps}
    </table>
    ${cta('Terminer mon inscription →', `${getAppUrl()}/coach/onboarding`)}
  `),
  }
}

export function sendCoachWelcomeEmail({ coachId }: { coachId: string }) {
  return sendRendered('coach_welcome', coachId, renderCoachWelcome())
}

/* Envoyé par POST /api/coach/complete-onboarding quand onboarding_completed passe à true. */
export function renderCoachProfileLive({ coachId }: { coachId: string }): RenderedEmail {
  const appUrl = getAppUrl()
  return {
    subject: 'Ton profil coach est en ligne',
    html: shell(`
    ${eyebrow('Profil publié')}
    ${title('Ton profil est en ligne')}
    ${paragraph('Ton inscription est terminée : ton profil est maintenant visible dans l\'annuaire des coachs. Les élèves peuvent te découvrir et réserver tes contenus.')}
    ${cta('Voir ma page publique →', `${appUrl}/coaches/${encodeURIComponent(coachId)}`)}
    &nbsp;&nbsp;
    ${cta('Mon tableau de bord →', `${appUrl}/coach/dashboard`)}
  `),
  }
}

export function sendCoachProfileLiveEmail({ coachId }: { coachId: string }) {
  return sendRendered('coach_profile_live', coachId, renderCoachProfileLive({ coachId }))
}

/* Envoyé par POST /api/admin/coaches après la rétrogradation. Pas de mailto tant que
   CONTACT_EMAIL est un gabarit ([À COMPLÉTER]). */
export function renderCoachSuspended(): RenderedEmail {
  const contact = CONTACT_EMAIL.startsWith('[')
    ? 'contacte le support d\'OnlyPok'
    : `contacte le support à <a href="mailto:${esc(CONTACT_EMAIL)}">${esc(CONTACT_EMAIL)}</a>`

  return {
    subject: 'Ton espace coach OnlyPok est désactivé',
    html: shell(`
    ${eyebrow('Espace coach')}
    ${title('Ton espace coach est désactivé')}
    ${paragraph('Ton espace coach a été désactivé par l\'équipe OnlyPok. Ton profil n\'apparaît plus dans l\'annuaire et tes contenus ne sont plus en vente.')}
    ${paragraph(`Ton compte élève reste actif. Pour toute question, ${contact}.`)}
  `),
  }
}

export function sendCoachSuspendedEmail({ coachId }: { coachId: string }) {
  return sendRendered('coach_suspended', coachId, renderCoachSuspended())
}

/* ─────────────────────────────────────────────────────────── */
/* 6 ter. Argent et annulations (E7) : rendus purs, testés      */
/*        dans tests/e2e/emails.spec.ts, puis envois            */
/* ─────────────────────────────────────────────────────────── */
export type RenderedEmail = { subject: string; html: string }

export function formatEuros(cents: number): string {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(cents / 100)
}

/* « 05/12 à 14h30 », heure de Paris */
export function formatShortSession(iso: string): string {
  const date = new Date(iso)
  const day  = date.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', timeZone: EMAIL_TIMEZONE })
  const time = date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: EMAIL_TIMEZONE }).replace(':', 'h')
  return `${day} à ${time}`
}

const REFUND_DELAY = 'Le montant sera crédité sur ton moyen de paiement sous 5 à 10 jours ouvrés.'

function refundBlock(cents: number | null | undefined): string {
  if (!cents || cents <= 0) return ''
  return `
    <table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(88,105,27,0.04);border:1px solid rgba(88,105,27,0.15);border-radius:12px;padding:14px 18px;margin-bottom:8px;">
      <tr>
        <td style="font-size:13px;color:#2B2F26;">Montant remboursé</td>
        <td align="right" style="font-size:16px;color:#58691B;font-weight:800;">${formatEuros(cents)}</td>
      </tr>
      <tr><td colspan="2" style="font-size:12px;color:#5F6357;padding-top:4px;">${REFUND_DELAY}</td></tr>
    </table>`
}

export function renderRequestExpiredStudent({ formationTitle, refundedCents, reason }: {
  formationTitle: string
  refundedCents?: number | null
  /* no_answer : le coach n'a pas répondu à temps ; pack_expired : annulation sur un pack échu */
  reason: 'no_answer' | 'pack_expired'
}): RenderedEmail {
  const why = reason === 'pack_expired'
    ? `Ton pack a expiré : ta demande de coaching pour <em>${esc(formationTitle)}</em> ne peut plus être planifiée.`
    : `Le coach n'a pas répondu à temps à ta demande de coaching pour <em>${esc(formationTitle)}</em>.`
  return {
    subject: 'Ta demande a expiré',
    html: shell(`
      ${eyebrow('Demande expirée')}
      ${title('Ta demande a expiré')}
      ${paragraph(why)}
      ${refundBlock(refundedCents)}
      ${cta('Explorer les coachs →', `${getAppUrl()}/coaches`)}
    `),
  }
}

export function renderRequestExpiredCoach({ formationTitle }: { formationTitle: string }): RenderedEmail {
  return {
    subject: 'Une demande a expiré sans réponse',
    html: shell(`
      ${eyebrow('Demande expirée')}
      ${title('Une demande a expiré sans réponse')}
      ${paragraph(`Tu n'as pas répondu à temps (${COACH_APPROVAL_HOURS} h au plus, avant l'heure du créneau) à une demande de coaching pour <em>${esc(formationTitle)}</em>. Elle a expiré et l'élève a été remboursé.`)}
      ${cta('Mon agenda →', `${getAppUrl()}/coach/agenda?tab=validate`)}
    `),
  }
}

export function renderSessionCancelledByCoach({ formationTitle, scheduledAt, refunded, refundedCents }: {
  formationTitle: string
  scheduledAt: string | null
  /* false : rien n'avait été encaissé, pas de remboursement à annoncer */
  refunded: boolean
  refundedCents?: number | null
}): RenderedEmail {
  const heading = scheduledAt ? `Ta séance du ${formatShortSession(scheduledAt)} est annulée par le coach` : 'Ta séance est annulée par le coach'
  return {
    subject: heading,
    html: shell(`
      ${eyebrow('Séance annulée')}
      ${title(heading)}
      ${paragraph(`Ton coach a annulé la séance <em>${esc(formationTitle)}</em>${refunded ? ` : elle t'est remboursée.${refundedCents ? '' : ` ${REFUND_DELAY}`}` : '.'}${scheduledAt ? ` L'horaire est donné à l'${EMAIL_TZ_LABEL}.` : ''}`)}
      ${refunded ? refundBlock(refundedCents) : ''}
      ${cta('Mon planning →', `${getAppUrl()}/schedule`)}
    `),
  }
}

export function renderSessionCancelledByStudent({ studentUsername, formationTitle, scheduledAt, late }: {
  studentUsername: string
  formationTitle: string
  scheduledAt: string | null
  /* annulée à moins de 24 h : la séance reste due au coach */
  late: boolean
}): RenderedEmail {
  const when = scheduledAt ? ` du ${formatShortSession(scheduledAt)}` : ''
  return {
    subject: `${studentUsername} a annulé sa séance${when}${late ? ', la séance reste due' : ''}`,
    html: shell(`
      ${eyebrow('Séance annulée')}
      ${title(`${esc(studentUsername)} a annulé sa séance${when}`)}
      ${paragraph(late
        ? `L'annulation de la séance <em>${esc(formationTitle)}</em> arrive à moins de 24 h : la séance reste due et te sera reversée.`
        : `La séance <em>${esc(formationTitle)}</em> est annulée. Le créneau est libéré, l'élève en choisira un autre.`)}
      ${cta('Mon agenda →', `${getAppUrl()}/coach/agenda?tab=upcoming`)}
    `),
  }
}

export function renderRefundIssued({ amountCents, itemTitle }: { amountCents: number; itemTitle: string }): RenderedEmail {
  const heading = `Tu as été remboursé de ${formatEuros(amountCents)}`
  return {
    subject: heading,
    html: shell(`
      ${eyebrow('Remboursement')}
      ${title(heading)}
      ${paragraph(`Ton achat <em>${esc(itemTitle)}</em> t'a été remboursé. ${REFUND_DELAY}`)}
    `),
  }
}

/* Achat d'une formation ou d'une vidéo (E5). Le prix affiché d'un contenu est le prix payé : pas de détail des frais. */
export function renderPurchaseConfirmation({ formationId, title: itemTitle, coachName, contentType, amountCents }: {
  formationId: string
  title: string
  coachName: string
  contentType: 'formation' | 'video'
  amountCents: number | null
}): RenderedEmail {
  const appUrl = getAppUrl()
  const isVideo = contentType === 'video'
  const href = `${appUrl}/formations/${encodeURIComponent(formationId)}${isVideo ? '' : '/learn'}`
  return {
    subject: `Ton achat : ${itemTitle}`,
    html: shell(`
      ${eyebrow('Achat confirmé')}
      ${title(esc(itemTitle))}
      ${paragraph(`${isVideo ? 'Vidéo' : 'Formation'} de <strong>${esc(coachName)}</strong>. Ton accès est immédiat.`)}
      ${amountCents != null ? `<table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(17,20,10,0.03);border:1px solid rgba(17,20,10,0.07);border-radius:12px;padding:14px 18px;margin-bottom:8px;">
        <tr>
          <td style="font-size:13px;color:#2B2F26;">Montant payé</td>
          <td align="right" style="font-size:16px;color:#58691B;font-weight:800;">${formatEuros(amountCents)}</td>
        </tr>
      </table>` : ''}
      ${cta(isVideo ? 'Regarder la vidéo →' : 'Commencer la formation →', href)}
      <p style="font-size:11px;color:#5F6357;margin-top:20px;">Conditions de vente : <a href="${appUrl}/legal/cgv">${esc(appUrl.replace(/^https?:\/\//, ''))}/legal/cgv</a></p>
    `),
  }
}

async function sendRendered(type: EmailType, userId: string, rendered: RenderedEmail): Promise<boolean> {
  const email = await getUserEmail(userId, type)
  return email ? sendEmail(type, { to: email, ...rendered }) : false
}

export const sendStudentRequestExpiredEmail = (studentId: string, args: Parameters<typeof renderRequestExpiredStudent>[0]) =>
  sendRendered('student_request_expired', studentId, renderRequestExpiredStudent(args))
export const sendCoachRequestExpiredEmail = (coachId: string, args: Parameters<typeof renderRequestExpiredCoach>[0]) =>
  sendRendered('coach_request_expired', coachId, renderRequestExpiredCoach(args))
export const sendStudentSessionCancelledEmail = (studentId: string, args: Parameters<typeof renderSessionCancelledByCoach>[0]) =>
  sendRendered('student_session_cancelled', studentId, renderSessionCancelledByCoach(args))
export const sendCoachSessionCancelledEmail = (coachId: string, args: Parameters<typeof renderSessionCancelledByStudent>[0]) =>
  sendRendered('coach_session_cancelled', coachId, renderSessionCancelledByStudent(args))
export const sendStudentRefundedEmail = (studentId: string, args: Parameters<typeof renderRefundIssued>[0]) =>
  sendRendered('student_refunded', studentId, renderRefundIssued(args))

/* Lit le contenu et le coach, puis envoie. Appelé une seule fois par paiement (lib/purchases.ts). */
export async function sendPurchaseConfirmationEmail({ userId, formationId, amountCents }: {
  userId: string
  formationId: string
  amountCents: number | null
}): Promise<void> {
  const admin = createAdminSupabaseClient()
  const { data: formation, error } = await admin.from('formations')
    .select('title, content_type, coach_id').eq('id', formationId).single()
  if (error || !formation) {
    console.error('[email] achat : contenu introuvable', { formationId, erreur: error?.message })
    return
  }
  const { data: coach } = formation.coach_id
    ? await admin.from('profiles').select('username').eq('id', formation.coach_id).single()
    : { data: null }
  await sendRendered('student_purchase_confirmed', userId, renderPurchaseConfirmation({
    formationId,
    title: formation.title ?? 'Ton contenu',
    coachName: coach?.username ?? 'ton coach',
    contentType: formation.content_type === 'video' ? 'video' : 'formation',
    amountCents,
  }))
}

/* ─────────────────────────────────────────────────────────── */
/* 7. Admin — alerte technique (échec webhook, booking perdu)  */
/* ─────────────────────────────────────────────────────────── */
/* true si l'alerte est partie ; false (journalisé) si ADMIN_ALERT_EMAIL manque ou si Resend échoue. */
export async function sendAdminAlertEmail({ subject, details }: { subject: string; details: Record<string, unknown> }): Promise<boolean> {
  const to = process.env.ADMIN_ALERT_EMAIL
  if (!to) {
    console.error('[email] ADMIN_ALERT_EMAIL absente : alerte non envoyée :', subject)
    return false
  }

  const sent = await sendEmail('admin_alert', { to, ...renderAdminAlert({ subject, details }) })
  if (!sent) console.error('[email] alerte admin non envoyée :', subject)
  return sent
}

export function renderAdminAlert({ subject, details }: { subject: string; details: Record<string, unknown> }): RenderedEmail {
  const rows = Object.entries(details)
    .map(([k, v]) => `<tr>
      <td style="font-size:12px;color:#5F6357;padding:4px 12px 4px 0;vertical-align:top;">${esc(k)}</td>
      <td style="font-size:13px;color:#11140A;font-family:monospace;word-break:break-all;">${esc(String(v ?? '—'))}</td>
    </tr>`)
    .join('')

  const html = shell(`
    <p style="font-size:12px;color:#8A2E1C;letter-spacing:0.12em;text-transform:uppercase;margin-bottom:14px;">Alerte technique</p>
    <h1 style="font-size:20px;font-weight:800;color:#11140A;letter-spacing:-0.4px;margin-bottom:16px;line-height:1.3;">${esc(subject)}</h1>
    <table cellpadding="0" cellspacing="0" width="100%" style="background:rgba(17,20,10,0.03);border:1px solid rgba(17,20,10,0.07);border-radius:12px;padding:16px 18px;">
      ${rows}
    </table>
  `)

  return { subject: `🚨 [OnlyPok] ${subject}`, html }
}

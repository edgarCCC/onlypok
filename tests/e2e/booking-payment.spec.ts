import { test, expect, type Browser, type Frame, type Page } from '@playwright/test'
import Stripe from 'stripe'

/* R14 — circuit réservation et paiement, joué de bout en bout contre un serveur en marche
   (Stripe en mode test, carte 4242). Rien n'est simulé : achat Checkout, choix du créneau,
   refus du coach (remboursement), acceptation (lien visio), annulation de l'élève à plus de
   24 h (recrédit), puis nettoyage (les séances restantes sont refusées, donc remboursées).

   Fait de vrais paiements Stripe (mode test), envoie les emails de l'application aux comptes de
   test et agit sur la base : ne tourne que si E2E_REAL_PAYMENTS=1, en plus des identifiants.

   Variables :
     E2E_REAL_PAYMENTS=1                        accord explicite (sinon le test est sauté)
     E2E_STUDENT_EMAIL / E2E_STUDENT_PASSWORD   élève de test
     E2E_COACH_EMAIL   / E2E_COACH_PASSWORD     coach de démo propriétaire de la formation
     E2E_COACHING_FORMATION_ID                  coaching du coach (défaut : ViktorMTT, données de démo)
     STRIPE_SECRET_KEY (sk_test_ seulement)     vérifie les remboursements chez Stripe ; sinon
                                                on s'en tient aux réponses de l'API et à l'interface
   E2E_REAL_PAYMENTS=1 E2E_BASE_URL=https://onlypok.vercel.app npx playwright test booking-payment --workers=1 --reporter=list */

const STUDENT = { email: process.env.E2E_STUDENT_EMAIL, password: process.env.E2E_STUDENT_PASSWORD }
const COACH   = { email: process.env.E2E_COACH_EMAIL,   password: process.env.E2E_COACH_PASSWORD }
const FORMATION_ID = process.env.E2E_COACHING_FORMATION_ID ?? 'eddcc4bf-d414-4508-8b96-90040abd7a44'
const STRIPE_KEY = process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_') ? process.env.STRIPE_SECRET_KEY : null
const stripe = STRIPE_KEY ? new Stripe(STRIPE_KEY, { apiVersion: '2026-04-22.dahlia' }) : null

const HOUR = 3_600_000
const TZ = 'Europe/Paris'
const MONTHS = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre']

type Slot = { bookingId: string; iso: string; dayLabel: string; coachDate: string; hour: string }
type Tracked = Slot & { sessionId: string }

async function login(page: Page, email: string, password: string, home: RegExp) {
  await page.goto('/login')
  await page.getByPlaceholder('toi@exemple.com').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.waitForURL(home, { timeout: 30_000 })
}

async function newPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ timezoneId: TZ, locale: 'fr-FR' })
  return context.newPage()
}

/* Le formulaire de Stripe Checkout vit dans une iframe Stripe : on cherche le cadre qui le porte. */
async function stripeFormFrame(page: Page): Promise<Frame> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      if (await frame.locator('#payment-numberInput').count().catch(() => 0)) return frame
    }
    await page.waitForTimeout(500)
  }
  throw new Error('Formulaire de carte Stripe introuvable')
}

/* Achat d'une séance seule (pack 0) sans créneau, payée par carte de test, retour sur /schedule. */
async function buySession(page: Page): Promise<string> {
  await page.goto(`/formations/${FORMATION_ID}`)
  await page.getByRole('button', { name: /Racheter|planifier plus tard/ }).filter({ visible: true }).first().click()
  // Séances déjà à planifier chez ce coach : la fiche demande confirmation.
  const confirmPack = page.getByRole('button', { name: 'Acheter ce pack' })
  await Promise.race([
    page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000 }),
    confirmPack.waitFor({ timeout: 30_000 }).then(() => confirmPack.click()),
  ])
  await page.waitForURL(/checkout\.stripe\.com/, { timeout: 30_000 })

  const form = await stripeFormFrame(page)
  const email = form.locator('#linkAuthentication-emailInput, #email').first()
  if (await email.count()) await email.fill('e2e-onlypok@example.com')
  await form.locator('#payment-numberInput').fill('4242424242424242')
  await form.locator('#payment-expiryInput').fill('12 / 34')
  await form.locator('#payment-cvcInput').fill('123')
  const name = form.locator('#payment-nameInput')
  if (await name.count()) await name.fill('E2E Test')
  await form.locator('[name="termsOfServiceConsent"]').check({ force: true })
  await form.locator('button[type="submit"]').click()

  await page.waitForURL(/\/schedule\?payment=success/, { timeout: 90_000 })
  const sessionId = new URL(page.url()).searchParams.get('session_id')
  expect(sessionId, 'session_id dans l’URL de retour').toMatch(/^cs_test_/)
  await expect(page.getByText('Paiement reçu')).toBeVisible({ timeout: 30_000 })
  return sessionId!
}

/* Depuis /schedule : « Choisir un créneau » sur la séance payée, premier créneau libre à 3 jours ou plus. */
async function proposeSlot(page: Page, formationTitle: string): Promise<Slot> {
  const toPlan = page.getByRole('region', { name: /À planifier/ }).getByRole('listitem').filter({ hasText: formationTitle })
  const picker = page.getByRole('heading', { name: 'Planifie ta session' })
  await toPlan.first().getByRole('button', { name: /Choisir un créneau/ }).click()
  const opened = await picker.waitFor({ timeout: 15_000 }).then(() => true, () => false)
  // Bug vu en production (5/12) : depuis /schedule?payment=success&session_id=…, le bouton ne fait rien.
  // Échec signalé, puis on repart de /schedule nu pour vérifier la suite du circuit.
  expect.soft(opened, '« Choisir un créneau » ouvre le sélecteur au retour du paiement').toBe(true)
  if (!opened) {
    await page.goto('/schedule')
    await toPlan.first().getByRole('button', { name: /Choisir un créneau/ }).click()
    await expect(picker).toBeVisible({ timeout: 30_000 })
  }
  // Les jours ne deviennent cliquables qu'une fois les disponibilités du coach chargées.
  await expect(page.getByRole('button', { name: /^\d{1,2}$/, disabled: false }).first()).toBeVisible({ timeout: 30_000 })

  const monthHeader = (d: Date) => {
    const [month, year] = new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'numeric', year: 'numeric' }).format(d).split('/')
    return `${MONTHS[Number(month) - 1]} ${year}`
  }
  let picked = false
  for (let days = 3; days <= 21 && !picked; days++) {
    const date = new Date(Date.now() + days * 24 * HOUR)
    const header = monthHeader(date)
    if (!(await page.getByText(header, { exact: true }).isVisible())) {
      await page.locator('button:has(svg.lucide-chevron-right)').click()
      await expect(page.getByText(header, { exact: true })).toBeVisible()
    }
    const day = new Intl.DateTimeFormat('en-US', { timeZone: TZ, day: 'numeric' }).format(date)
    const dayButton = page.getByRole('button', { name: day, exact: true })
    if (await dayButton.isDisabled()) continue
    await dayButton.click()
    const slot = page.getByRole('button', { name: /^\d{2}:\d{2}$/ }).first()
    if (!(await slot.waitFor({ timeout: 5_000 }).then(() => true, () => false))) continue
    await slot.click()
    picked = true
  }
  expect(picked, 'un créneau libre dans les 3 semaines').toBe(true)

  const [request, response] = await Promise.all([
    page.waitForRequest(r => r.url().includes('/api/bookings/confirm-slot')),
    page.waitForResponse(r => r.url().includes('/api/bookings/confirm-slot')),
    page.getByRole('button', { name: 'Confirmer ce créneau' }).click(),
  ])
  expect(response.status(), await response.text()).toBe(200)
  const { booking_id: bookingId, scheduled_at: iso } = request.postDataJSON() as { booking_id: string; scheduled_at: string }
  expect(new Date(iso).getTime() - Date.now(), 'créneau à plus de 48 h').toBeGreaterThan(48 * HOUR)
  await expect(page.getByRole('heading', { name: 'Demande envoyée !' })).toBeVisible()

  return {
    bookingId, iso,
    dayLabel: new Date(iso).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }),
    // Même format que fmtDate de l'agenda coach (request-ui.tsx).
    coachDate: new Date(iso).toLocaleDateString('fr-FR', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }),
    hour: new Date(iso).toLocaleTimeString('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }),
  }
}

/* Carte de la demande dans l'agenda du coach (onglet « À valider ») : formation, élève, date et heure.
   ViktorMTT est un coach public : sans tout ça, on pourrait agir sur la demande d'un vrai élève. */
function requestCard(coach: Page, formationTitle: string, studentName: string, slot: Slot) {
  const when = coach.getByText(`${slot.coachDate} · ${slot.hour}`, { exact: true })
  const accept = coach.getByRole('button', { name: 'Accepter' })
  return coach.locator('div')
    .filter({ hasText: formationTitle })
    .filter({ hasText: studentName })
    .filter({ has: when })
    .filter({ has: accept })
    // La carte elle-même, pas ses ancêtres : aucun de ses div enfants ne porte à la fois l'horaire et « Accepter ».
    .filter({ hasNot: coach.locator('div').filter({ has: when }).filter({ has: accept }) })
}

async function stripeRefunds(sessionId: string, bookingId?: string) {
  const session = await stripe!.checkout.sessions.retrieve(sessionId)
  const pi = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id
  expect(pi, 'PaymentIntent de la session').toBeTruthy()
  const refunds = (await stripe!.refunds.list({ payment_intent: pi!, limit: 100 })).data
    .filter(r => r.status !== 'failed' && r.status !== 'canceled')
    .filter(r => !bookingId || r.metadata?.booking_id === bookingId)
  return { total: session.amount_total ?? 0, refunded: refunds.reduce((sum, r) => sum + r.amount, 0), refunds }
}

test.describe('Circuit réservation et paiement (R14)', () => {
  test.skip(process.env.E2E_REAL_PAYMENTS !== '1' || !STUDENT.email || !STUDENT.password || !COACH.email || !COACH.password,
    'E2E_REAL_PAYMENTS=1 et E2E_STUDENT_EMAIL / E2E_STUDENT_PASSWORD / E2E_COACH_EMAIL / E2E_COACH_PASSWORD requis')

  test('achat → refus remboursé → achat → acceptation → annulation recréditée → nettoyage', async ({ browser }) => {
    test.setTimeout(10 * 60_000)
    const student = await newPage(browser)
    const coach   = await newPage(browser)
    const tracked: Tracked[] = []
    let formationTitle = ''
    let studentName = ''

    try {
      await test.step('connexions élève et coach', async () => {
        await login(student, STUDENT.email!, STUDENT.password!, /\/formations/)
        await login(coach, COACH.email!, COACH.password!, /\/coach\/dashboard/)
        // Pseudo de l'élève, affiché sur la carte de demande côté coach.
        await student.goto('/dashboard')
        studentName = (await student.locator('h1 .sd-accent').innerText({ timeout: 30_000 })).trim()
        expect(studentName).not.toBe('')
        await student.goto(`/formations/${FORMATION_ID}`)
        formationTitle = (await student.getByRole('heading', { level: 1 }).first().innerText()).trim()
        expect(formationTitle).not.toBe('')
      })

      await test.step('a) achat Stripe, créneau à plus de 48 h, demande « En attente du coach »', async () => {
        const sessionId = await buySession(student)
        const slot = await proposeSlot(student, formationTitle)
        tracked.push({ ...slot, sessionId })
        await student.getByRole('button', { name: 'Voir mon planning' }).click()
        const awaiting = student.getByRole('region', { name: /En attente du coach/ })
        await expect(awaiting.getByRole('listitem').filter({ hasText: slot.dayLabel }).filter({ hasText: slot.hour })).toBeVisible({ timeout: 30_000 })
      })

      await test.step('b) le coach refuse → l’élève est remboursé', async () => {
        const slot = tracked[0]
        await coach.goto('/coach/agenda?tab=validate')
        const card = requestCard(coach, formationTitle, studentName, slot)
        await expect(card).toHaveCount(1, { timeout: 30_000 })
        await card.getByRole('button', { name: 'Refuser' }).click()
        const [response] = await Promise.all([
          coach.waitForResponse(r => r.url().includes('/api/bookings/decline')),
          coach.getByRole('button', { name: 'Oui, refuser et rembourser' }).click(),
        ])
        expect(response.status(), await response.text()).toBe(200)
        await expect(coach.getByText('Demande refusée. L’élève est remboursé.')).toBeVisible()

        if (stripe) {
          const { total, refunded, refunds } = await stripeRefunds(slot.sessionId, slot.bookingId)
          expect(refunds.map(r => r.metadata?.reason)).toEqual(['declined_by_coach'])
          expect(refunded, 'séance seule remboursée en entier').toBe(total)
        }
        await student.goto('/schedule')
        await expect(student.getByRole('heading', { name: 'Tes séances' })).toBeVisible({ timeout: 30_000 })
        await expect(student.getByRole('listitem').filter({ hasText: slot.dayLabel }).filter({ hasText: slot.hour })).toHaveCount(0)
      })

      await test.step('c) nouvel achat, le coach accepte → « Prochaine séance » avec le lien visio', async () => {
        const sessionId = await buySession(student)
        const slot = await proposeSlot(student, formationTitle)
        tracked.push({ ...slot, sessionId })

        await coach.goto('/coach/agenda?tab=validate')
        const card = requestCard(coach, formationTitle, studentName, slot)
        await expect(card).toHaveCount(1, { timeout: 30_000 })
        const [response] = await Promise.all([
          coach.waitForResponse(r => r.url().includes('/api/bookings/accept')),
          card.getByRole('button', { name: 'Accepter' }).click(),
        ])
        expect(response.status(), await response.text()).toBe(200)
        const { meeting_url: meetingUrl } = await response.json() as { meeting_url?: string }
        expect(meetingUrl, 'lien visio créé à l’acceptation').toMatch(/^https:\/\/(onlypok\.daily\.co|meet\.jit\.si)\//)
        await expect(coach.getByText('Séance confirmée, elle est dans « À venir ».')).toBeVisible()
        await coach.goto('/coach/agenda?tab=upcoming')
        await expect(coach.locator(`a[href="${meetingUrl}"]`)).toBeVisible({ timeout: 30_000 })

        await student.goto('/schedule')
        const next = student.getByRole('region', { name: 'Prochaine séance', exact: true })
        const item = next.locator('article, li').filter({ hasText: slot.dayLabel }).filter({ hasText: slot.hour }).first()
        await expect(item).toBeVisible({ timeout: 30_000 })
        const join = item.getByRole('link', { name: 'Rejoindre la visio' })
        if (await join.count()) await expect(join).toHaveAttribute('href', meetingUrl!)
        else {
          // Version en production au 5/12 : « Rejoindre la visio » n'apparaît que sur la toute prochaine séance.
          expect(await item.evaluate(el => el.tagName), 'lien visio absent de la prochaine séance').toBe('LI')
          test.info().annotations.push({ type: 'note', description: 'Séance plus proche existante : lien visio non affiché à l’élève pour celle-ci.' })
        }
      })

      await test.step('d) l’élève annule à plus de 24 h → séance recréditée, pas de remboursement', async () => {
        const slot = tracked[1]
        const item = student.getByRole('region', { name: 'Prochaine séance', exact: true })
          .locator('article, li').filter({ hasText: slot.dayLabel }).filter({ hasText: slot.hour }).first()
        await item.getByRole('button', { name: 'Annuler', exact: true }).click()
        await expect(item.getByText('Tu pourras rechoisir un créneau.')).toBeVisible()
        const [response] = await Promise.all([
          student.waitForResponse(r => r.url().includes('/api/bookings/cancel')),
          item.getByRole('button', { name: 'Confirmer l\'annulation' }).click(),
        ])
        expect(response.status(), await response.text()).toBe(200)
        expect((await response.json()).outcome).toBe('recredit')
        await expect(student.getByRole('region', { name: /À planifier/ }).getByRole('listitem').filter({ hasText: formationTitle })).toBeVisible()
        if (stripe) expect((await stripeRefunds(slot.sessionId, slot.bookingId)).refunds, 'aucun remboursement sur un recrédit').toHaveLength(0)
      })
    } finally {
      await test.step('e) nettoyage : chaque séance restante est reproposée puis refusée (remboursée)', async () => {
        for (const t of tracked) {
          // Chaque appel est sans effet si la séance n'est pas dans l'état visé.
          await student.request.post('/api/bookings/confirm-slot', { data: { booking_id: t.bookingId, scheduled_at: t.iso } })
          await coach.request.post('/api/bookings/decline', { data: { booking_id: t.bookingId } })
          await coach.request.post('/api/bookings/cancel', { data: { booking_id: t.bookingId } })
        }
      })
    }

    await test.step('e) vérification : rien en attente ni programmé, tout remboursé', async () => {
      await student.goto('/schedule')
      await expect(student.getByRole('heading', { name: 'Tes séances' })).toBeVisible({ timeout: 30_000 })
      for (const t of tracked) {
        await expect(student.getByRole('listitem').filter({ hasText: t.dayLabel }).filter({ hasText: t.hour })).toHaveCount(0)
        await expect(student.locator('article').filter({ hasText: t.dayLabel }).filter({ hasText: t.hour })).toHaveCount(0)
      }
      await expect(student.getByRole('region', { name: /À planifier/ }).getByRole('listitem').filter({ hasText: formationTitle })).toHaveCount(0)
      await coach.goto('/coach/agenda?tab=validate')
      for (const t of tracked) await expect(requestCard(coach, formationTitle, studentName, t)).toHaveCount(0)
      if (stripe) {
        for (const t of tracked) {
          const { total, refunded } = await stripeRefunds(t.sessionId)
          expect(refunded, `paiement ${t.sessionId} remboursé en entier`).toBe(total)
        }
      }
    })
  })
})

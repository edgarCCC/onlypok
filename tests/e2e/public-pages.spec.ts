import { test, expect } from '@playwright/test'

test.describe('Pages publiques', () => {
  test('landing affiche le hero et la navbar', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveTitle(/OnlyPok/i)
    await expect(page.locator('h1').first()).toBeVisible()
    await expect(page.getByRole('link', { name: /OnlyPok, accueil/ })).toBeVisible()
  })

  test('landing mobile — pas de scroll horizontal', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto('/')
    const { vw, sw } = await page.evaluate(() => ({
      vw: document.documentElement.clientWidth,
      sw: document.documentElement.scrollWidth,
    }))
    expect(sw).toBeLessThanOrEqual(vw + 2)
  })

  test('landing : deviner une équité sans compte, puis passer à la main suivante', async ({ page }) => {
    await page.goto('/')
    const guess = page.getByRole('group', { name: 'Devine l’équité' })
    const value = guess.locator('output')
    await expect(value).toHaveText('50 %')
    await guess.getByRole('button', { name: 'Moins 5 points' }).click()
    await expect(value).toHaveText('45 %')
    await guess.getByRole('button', { name: 'Vérifier' }).click()
    await expect(value).toHaveText('46,2 %')
    await expect(guess).toContainText('Parfait.')
    await expect(guess).toContainText('Tu avais dit 45 %.')
    await guess.getByRole('button', { name: 'Main suivante' }).click()
    await expect(value).toHaveText('50 %')
    await expect(guess.getByRole('button', { name: 'Vérifier' })).toBeVisible()
  })

  test('landing : le hero est le vrai trainer, déjà rendu par le serveur', async ({ request }) => {
    const html = await (await request.get('/')).text()
    expect(html).toContain('tr-table')
    expect(html).toContain('tr-spot-title')
  })

  test('landing : jouer une main du trainer sans compte, sans la range', async ({ page }) => {
    await page.clock.install()
    await page.goto('/')
    const outil = page.locator('#exercice')
    await expect(outil.locator('.tr-table')).toBeVisible()
    await expect(outil.locator('.tr-mx')).toHaveCount(0)
    await outil.getByRole('button', { name: /^Fold/ }).click()
    await expect(outil.locator('.tr-verdict')).toContainText(/Juste|Faux/)
    await expect(outil.locator('.tr-key.is-correct')).toHaveCount(1)
  })

  test('landing : Espace fait toujours défiler la page après une réponse', async ({ page }) => {
    await page.clock.install()
    await page.goto('/')
    const outil = page.locator('#exercice')
    await outil.getByRole('button', { name: /^Fold/ }).click()
    await expect(outil.locator('.tr-verdict')).toContainText(/Juste|Faux/)
    await page.locator('h1').click()
    const avant = await page.evaluate(() => window.scrollY)
    await page.keyboard.press('Space')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(avant)
    await expect(outil.locator('.tr-score dd').first()).toHaveText('1/5')
  })

  test('landing : cinq mains, puis la suite demande un compte', async ({ page }) => {
    await page.clock.install()
    await page.goto('/')
    const outil = page.locator('#exercice')
    for (let main = 1; main <= 5; main++) {
      await outil.getByRole('button', { name: /^Fold/ }).click()
      await outil.getByRole('button', { name: main < 5 ? 'Main suivante' : 'Voir le résultat' }).click()
    }
    await expect(outil.getByRole('link', { name: /Créer mon compte pour continuer/ })).toHaveAttribute('href', '/trainer/ranges')
    await expect(outil.getByRole('button', { name: 'Réglages' })).toHaveCount(0)
  })

  test('landing : les outils du trainer ne répètent pas la grille de l’exercice', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('#entrainer .lp-rg')).toHaveCount(0)
  })

  test('marketplace formations liste les cartes', async ({ page }) => {
    await page.goto('/formations')
    await expect(page).toHaveTitle(/Formations poker/i)
  })

  test('marketplace : les onglets sont centrés sur la page, alignés sur la recherche', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 800 })
    await page.goto('/formations')
    // La largeur des actions n'est définitive qu'une fois la session lue
    await expect(page.getByRole('link', { name: 'Se connecter' }).first()).toBeVisible()
    const tabs = page.locator('header').getByRole('button', { name: 'Coachs', exact: true }).locator('..')
    await expect(async () => {
      const box = await tabs.boundingBox()
      expect(box).not.toBeNull()
      expect(Math.abs(box!.x + box!.width / 2 - 720)).toBeLessThanOrEqual(2)
    }).toPass()
  })

  test('listing coachs se charge', async ({ page }) => {
    await page.goto('/coaches')
    // L'annuaire vit dans la marketplace : /coaches renvoie vers son onglet
    await expect(page).toHaveURL(/\/formations\?tab=coaching/)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  })

  test('pages légales accessibles depuis le footer', async ({ page }) => {
    await page.goto('/legal/cgu')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Conditions générales/i)
    await page.goto('/legal/mentions-legales')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Mentions légales/i)
    await page.goto('/legal/confidentialite')
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/confidentialité/i)
  })

  test('page 404 personnalisée', async ({ page }) => {
    await page.goto('/cette-page-nexiste-pas')
    await expect(page.getByText('Erreur 404')).toBeVisible()
    await expect(page.getByRole('link', { name: /Retour à l'accueil/i })).toBeVisible()
  })

  test('robots.txt et sitemap.xml servis', async ({ request }) => {
    const robots = await request.get('/robots.txt')
    expect(robots.ok()).toBeTruthy()
    expect(await robots.text()).toContain('sitemap')
    const sitemap = await request.get('/sitemap.xml')
    expect(sitemap.ok()).toBeTruthy()
  })
})

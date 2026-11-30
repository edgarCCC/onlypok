import { test, expect, type Page } from '@playwright/test'

/** Ouvre la landing et fige l'horloge une fois le trainer du hero prêt et ses spots chargés.
    Sans cela, une réponse exacte enchaîne seule sur la main suivante au bout de 1,4 s et le test perd sa main (install() seul laisse le temps couler). */
async function ouvrirHero(page: Page) {
  await page.clock.install()
  await page.goto('/', { waitUntil: 'networkidle' })
  const outil = page.locator('#exercice')
  await expect(outil.locator('.tr-main:not(.is-pending) .tr-table')).toBeVisible()
  await page.clock.pauseAt(new Date(Date.now() + 60_000))
  return outil
}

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
    // La donne est tirée à chaque visite : l'équité affichée change, sa forme et la note restent.
    await expect(value).toHaveText(/^\d{1,2},\d\s%$/)
    await expect(guess.locator('.lp-eg-verdict b')).toHaveText(/^(Parfait|Bon|Proche|Raté)$/)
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
    const outil = await ouvrirHero(page)
    await expect(outil.locator('.tr-table')).toBeVisible()
    await expect(outil.locator('.tr-mx')).toHaveCount(0)
    await outil.getByRole('button', { name: /^Fold/ }).click()
    await expect(outil.locator('.tr-verdict')).toContainText(/Juste|Faux/)
    // Vert sur ce qu'il fallait jouer ; rouge sur la touche choisie seulement si elle est fausse.
    await expect(outil.locator('.tr-key.is-right').first()).toBeVisible()
    const faux = await outil.locator('.tr-verdict.is-wrong').count()
    await expect(outil.locator('.tr-key.is-wrong')).toHaveCount(faux)
  })

  test('landing : d’une visite à l’autre, la première main du trainer change', async ({ page }) => {
    const mains = new Set<string>()
    for (let visite = 0; visite < 4; visite++) {
      await page.goto('/')
      const outil = page.locator('#exercice .tr-main:not(.is-pending)')
      await expect(outil.locator('.tr-table')).toBeVisible()
      mains.add(`${await outil.locator('.tr-spot-title').textContent()} ${(await outil.locator('.tr-card').allTextContents()).join(' ')}`)
    }
    expect(mains.size).toBeGreaterThan(1)
  })

  test('landing : Espace fait toujours défiler la page après une réponse', async ({ page }) => {
    const outil = await ouvrirHero(page)
    await outil.getByRole('button', { name: /^Fold/ }).click()
    await expect(outil.locator('.tr-verdict')).toContainText(/Juste|Faux/)
    await page.locator('h1').click()
    const avant = await page.evaluate(() => window.scrollY)
    await page.keyboard.press('Space')
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(avant)
    await expect(outil.locator('.tr-score dd').first()).toHaveText('1/5')
  })

  test('landing : cinq mains, puis la suite demande un compte', async ({ page }) => {
    const outil = await ouvrirHero(page)
    for (let main = 1; main <= 5; main++) {
      await outil.getByRole('button', { name: /^Fold/ }).click()
      await outil.getByRole('button', { name: main < 5 ? 'Main suivante' : 'Voir le résultat' }).click()
    }
    await expect(outil.getByRole('link', { name: /Créer mon compte pour continuer/ })).toHaveAttribute('href', '/trainer/ranges')
    await expect(outil.getByRole('button', { name: 'Réglages' })).toHaveCount(0)
    // Le bilan dit quoi faire de son score : sans-faute salué, sinon OnlyPok est là pour ça.
    await expect(outil.locator('.tr-pitch-title')).toHaveText(/^(Sans faute\.|Il te reste des choses à apprendre\.)$/)
  })

  test('landing : chaque série joue une ouverture, puis au moins un 3-bet et une réponse à une ouverture', async ({ page }) => {
    const outil = await ouvrirHero(page)
    const situations: string[] = []
    for (let main = 1; main <= 5; main++) {
      await expect(outil.locator('.tr-score dd').first()).toHaveText(`${main}/5`)
      situations.push((await outil.locator('.tr-spot').getAttribute('data-kind')) ?? '')
      await outil.getByRole('button', { name: /^Fold/ }).click()
      await outil.getByRole('button', { name: main < 5 ? 'Main suivante' : 'Voir le résultat' }).click()
    }
    expect(situations[0]).toBe('open')
    expect(situations).toContain('vs3bet')
    expect(situations).toContain('vsOpen')
  })

  test('landing : au clavier, le focus suit les mains jusqu’au bilan, puis « Rejouer » relance une série', async ({ page }) => {
    const outil = await ouvrirHero(page)
    for (let main = 1; main <= 5; main++) {
      await outil.getByRole('button', { name: /^Fold/ }).press('Enter')
      await outil.getByRole('button', { name: main < 5 ? 'Main suivante' : 'Voir le résultat' }).press('Enter')
      if (main < 5) await expect(outil.locator('.tr-keys button').first()).toBeFocused()
    }
    // Le bilan reprend le focus : la touche Tab mène droit à la suite.
    await expect(outil.locator('.tr-summary')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(outil.getByRole('link', { name: /Créer mon compte pour continuer/ })).toBeFocused()
    await outil.getByRole('button', { name: 'Rejouer' }).press('Enter')
    await expect(outil.locator('.tr-score dd').first()).toHaveText('1/5')
    await expect(outil.locator('.tr-keys button').first()).toBeFocused()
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

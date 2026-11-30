import { test, expect } from '@playwright/test'
import { COACH_TABS, COACH_TOOLS, MESSAGES_HREF, isTabActive } from '../../app/(coach)/coach-nav'
import { accountLinks } from '../../app/(coach)/CoachAccountMenu'

/* Onglets de l'espace coach. Tests unitaires, sans navigateur ni serveur :
   E2E_BASE_URL=http://127.0.0.1:9 npx playwright test coach-nav --reporter=list */

function named(list: typeof COACH_TABS, label: string) {
  const tab = list.find((candidate) => candidate.label === label)
  if (!tab) throw new Error(`Entrée absente : ${label}`)
  return tab
}

test.describe('Navigation coach', () => {
  test('cinq onglets métier, dans l’ordre', () => {
    expect(COACH_TABS.map((tab) => tab.label)).toEqual(['Aujourd’hui', 'Élèves', 'Agenda', 'Contenus', 'Revenus'])
  })

  test('Contenus a sa page et reste actif dans l’éditeur', () => {
    const contents = named(COACH_TABS, 'Contenus')
    expect(contents.href).toBe('/coach/formations')
    for (const pathname of ['/coach/formations', '/coach/formations/new', '/coach/formations/abc']) {
      expect(isTabActive(contents, pathname), pathname).toBe(true)
    }
    expect(isTabActive(contents, '/coach/dashboard')).toBe(false)
  })

  test('Agenda reste actif sur les anciennes adresses', () => {
    for (const pathname of ['/coach/agenda', '/coach/requests', '/coach/sessions', '/coach/calendar']) {
      expect(isTabActive(named(COACH_TABS, 'Agenda'), pathname), pathname).toBe(true)
    }
  })

  test('Outils réunit Trainer et Tracker', () => {
    expect(COACH_TOOLS.map((tool) => tool.href)).toEqual(['/coach/trainer', '/tracker'])
  })

  test('Trainer reste actif sur les pages du trainer, côté coach ou non', () => {
    for (const pathname of ['/coach/trainer', '/coach/trainer/ranges', '/trainer', '/trainer/equity']) {
      expect(isTabActive(named(COACH_TOOLS, 'Trainer'), pathname), pathname).toBe(true)
    }
    expect(isTabActive(named(COACH_TOOLS, 'Trainer'), '/coach/dashboard')).toBe(false)
  })

  test('Tracker reste actif sur les pages du tracker', () => {
    for (const pathname of ['/tracker', '/tracker/stats']) {
      expect(isTabActive(named(COACH_TOOLS, 'Tracker'), pathname), pathname).toBe(true)
    }
    expect(isTabActive(named(COACH_TOOLS, 'Tracker'), '/trainer')).toBe(false)
  })

  test('un lien du menu compte ne double ni un onglet, ni un outil, ni les messages', () => {
    const taken = new Set([...COACH_TABS, ...COACH_TOOLS].map((tab) => tab.href).concat(MESSAGES_HREF))
    const doubles = accountLinks('coach-1').flatMap((section) => section.links).filter((link) => taken.has(link.href))
    expect(doubles).toEqual([])
  })
})

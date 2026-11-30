import {
  Home, CalendarDays, Layers, Users, TrendingUp, Target, BarChart2,
  type LucideIcon,
} from 'lucide-react'

/* ── Design tokens partagés par la navigation coach ──────────────────────── */
export const NAV = {
  bg:      'var(--bg)',
  panel:   'var(--bg)',
  border:  'color-mix(in srgb, var(--overlay) 7%, transparent)',
  cream:   'var(--text)',
  dim:     'var(--text-2)',
  faint:   'var(--text-3)',
  violet:  'var(--brand)',
  amber:   'var(--brand)',
  red:     'var(--error)',
} as const

export type BadgeKey = 'agenda'

export interface CoachTab {
  href: string
  label: string
  icon: LucideIcon
  /* préfixes d'URL qui rendent l'onglet actif (pages fusionnées dans l'onglet) */
  match: string[]
  badge?: BadgeKey
}

/* 5 onglets métier, tous dans la barre du bas sur téléphone.
   Aujourd'hui garde l'adresse /coach/dashboard (liens et emails existants).
   Messages n'est plus un onglet : l'enveloppe du header y mène depuis partout. */
export const COACH_TABS: CoachTab[] = [
  { href: '/coach/dashboard',  label: 'Aujourd’hui', icon: Home,         match: ['/coach/dashboard'] },
  { href: '/coach/students',   label: 'Élèves',      icon: Users,        match: ['/coach/students'] },
  { href: '/coach/agenda',     label: 'Agenda',      icon: CalendarDays, match: ['/coach/agenda', '/coach/requests', '/coach/sessions', '/coach/calendar'], badge: 'agenda' },
  { href: '/coach/formations', label: 'Contenus',    icon: Layers,       match: ['/coach/formations'] },
  { href: '/coach/revenue',    label: 'Revenus',     icon: TrendingUp,   match: ['/coach/revenue'] },
]

/* Sixième entrée « Outils » : un menu de deux liens sur ordinateur, une section du menu compte sur téléphone. */
export const COACH_TOOLS: CoachTab[] = [
  { href: '/coach/trainer', label: 'Trainer', icon: Target,    match: ['/coach/trainer', '/trainer'] },
  { href: '/tracker',       label: 'Tracker', icon: BarChart2, match: ['/tracker'] },
]

export const MESSAGES_HREF = '/coach/messages'
/* La landing vue par un compte connecté : sans ?preview=1, proxy.ts le renvoie vers son espace. */
export const LANDING_HREF = '/?preview=1'
/* La marketplace des élèves : formations, vidéos et coachs. */
export const MARKETPLACE_HREF = '/formations'

export function isTabActive(tab: CoachTab, pathname: string): boolean {
  return tab.match.some(p => pathname === p || pathname.startsWith(p + '/'))
}

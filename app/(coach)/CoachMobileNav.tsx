'use client'
import Link from 'next/link'
import { COACH_TABS, isTabActive } from './coach-nav'
import type { CoachBadges } from './useCoachBadges'

/* Barre fixe en bas d'écran (téléphone) : les cinq onglets métier.
   Outils, profil et paramètres sont dans le menu du compte, en haut à droite. */
export default function CoachMobileNav({ pathname, badges }: { pathname: string; badges: CoachBadges }) {
  return (
    <nav className="coach-bottom-bar" aria-label="Navigation coach">
      {COACH_TABS.map(tab => {
        const active = isTabActive(tab, pathname)
        const count  = tab.badge ? badges[tab.badge] : 0
        const Icon   = tab.icon
        return (
          <Link key={tab.href} href={tab.href} className="coach-bottom-item" data-active={active || undefined}
            aria-current={active ? 'page' : undefined}>
            <span style={{ position: 'relative', display: 'inline-flex' }}>
              <Icon size={20} strokeWidth={active ? 2.2 : 1.8} />
              {count > 0 && <span className="coach-dot-badge">{count > 9 ? '9+' : count}</span>}
            </span>
            <span>{tab.label}</span>
          </Link>
        )
      })}
    </nav>
  )
}

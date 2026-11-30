'use client'

import Link from 'next/link'

const LINKS = [
  { label: 'Mentions légales', href: '/legal/mentions-legales' },
  { label: 'CGU', href: '/legal/cgu' },
  { label: 'CGV', href: '/legal/cgv' },
  { label: 'Confidentialité', href: '/legal/confidentialite' },
  { label: 'Cookies', href: '/legal/cookies' },
  { label: 'Conditions coach', href: '/legal/conditions-coach' },
]

/** Mini-footer légal pour l'app authentifiée (RGPD/LCEN). */
export default function LegalFooter() {
  return (
    <footer style={{
      borderTop: '1px solid color-mix(in srgb, var(--overlay) 5%, transparent)',
      padding: '20px 24px',
      display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center',
      gap: '0 22px',
    }}>
      <span style={{ fontSize: 11.5, color: 'var(--text-3)' }}>© 2026 OnlyPok</span>
      {LINKS.map(({ label, href }) => (
        <Link key={href} href={href}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, minWidth: 44, fontSize: 11.5, color: 'var(--text-3)', textDecoration: 'none', transition: 'color 0.15s' }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--text-2)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-3)')}>
          {label}
        </Link>
      ))}
      {/* Mention officielle (ANJ) : « Jouer comporte des risques… appelez le 09 74 75 13 13 (appel non surtaxé) », adaptée au tutoiement. */}
      <p style={{ flexBasis: '100%', margin: 0, textAlign: 'center', fontSize: 11.5, lineHeight: 1.5, color: 'var(--text-3)' }}>
        Le poker comporte des risques&nbsp;: endettement, isolement, dépendance. Pour être aidé, appelle le{' '}
        <a href="tel:+33974751313" style={{ color: 'inherit', whiteSpace: 'nowrap' }}>09 74 75 13 13</a>{' '}
        (Joueurs Info Service, appel non surtaxé). Interdit aux mineurs.
      </p>
    </footer>
  )
}

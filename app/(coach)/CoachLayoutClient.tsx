'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useUser } from '@/hooks/useUser'
import LegalFooter from '@/components/layout/LegalFooter'
import { Mail } from 'lucide-react'
import { COACH_TABS, LANDING_HREF, MESSAGES_HREF, isTabActive, NAV } from './coach-nav'
import { useCoachBadges } from './useCoachBadges'
import CoachNotificationsBell from './CoachNotificationsBell'
import CoachAccountMenu from './CoachAccountMenu'
import CoachMobileNav from './CoachMobileNav'
import CoachToolsMenu from './CoachToolsMenu'
import './coach-nav.css'

type HeaderProfile = { id?: string; username?: string | null; avatar_url?: string | null } | null

/* ── CoachHeader ─────────────────────────────────────────────────────────────
   5 onglets métier et le menu Outils ; à droite, l'enveloppe des messages, la cloche
   et le menu du compte. Sous 960 px : barre d'onglets fixe en bas d'écran.
   Aussi utilisé par /tracker et /trainer quand l'utilisateur est coach. */
export function CoachHeader({ profile }: { profile: HeaderProfile }) {
  const pathname = usePathname()
  const { user, signOut } = useUser()
  const { badges, setNotificationCount } = useCoachBadges(user?.id, pathname)

  const name    = profile?.username ?? 'Coach'
  const coachId = profile?.id ?? user?.id

  return (
    <>
      <header className="coach-header">
        {/* ?preview=1 : sans lui, proxy.ts renvoie un coach connecté vers son espace au lieu d'afficher la landing. */}
        <Link href={LANDING_HREF} aria-label="OnlyPok, page d’accueil" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 9, flexShrink: 0 }}>
          <span style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--violet)' }} />
          <span style={{ fontFamily: 'var(--font-logo)', fontWeight: 700, fontSize: 13, letterSpacing: '0.18em', color: NAV.cream }}>
            ONLYPOK
          </span>
          <span style={{ fontSize: 8, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-2)', padding: '2px 6px', border: '1px solid color-mix(in srgb, var(--brand) 35%, transparent)', borderRadius: 4 }}>
            Coach
          </span>
        </Link>

        <nav className="coach-tabs" aria-label="Navigation coach">
          {COACH_TABS.map(tab => {
            const active = isTabActive(tab, pathname)
            const count  = tab.badge ? badges[tab.badge] : 0
            const Icon   = tab.icon
            return (
              <Link key={tab.href} href={tab.href} className="coach-tab" data-active={active || undefined}
                aria-current={active ? 'page' : undefined}>
                <Icon size={14} strokeWidth={active ? 2.2 : 1.8} />
                {tab.label}
                {count > 0 && <span className="coach-tab-count" aria-label={`${count} en attente`}>{count > 99 ? '99+' : count}</span>}
              </Link>
            )
          })}
          <CoachToolsMenu pathname={pathname} />
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <Link href={MESSAGES_HREF} className="coach-icon-btn" data-open={pathname.startsWith(MESSAGES_HREF) || undefined}
            aria-label={badges.messages > 0 ? `Messages (${badges.messages} non lus)` : 'Messages'}
            aria-current={pathname.startsWith(MESSAGES_HREF) ? 'page' : undefined}>
            <Mail size={16} strokeWidth={1.8} />
            {badges.messages > 0 && <span className="coach-dot-badge">{badges.messages > 9 ? '9+' : badges.messages}</span>}
          </Link>
          <CoachNotificationsBell userId={user?.id} unread={badges.notifications} onChange={setNotificationCount} />
          <CoachAccountMenu coachId={coachId} name={name} avatarUrl={profile?.avatar_url} onSignOut={signOut} />
        </div>
      </header>

      <CoachMobileNav pathname={pathname} badges={badges} />
    </>
  )
}

/* ── Layout ──────────────────────────────────────────────────────────────── */
export default function CoachLayoutClient({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { profile, loading } = useUser()
  const isOnboarding = pathname === '/coach/onboarding'

  if (isOnboarding) return <>{children}</>

  const incomplete = !loading && profile && profile.onboarding_completed === false

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', background: 'var(--bg)', position: 'relative' }}>
      <CoachHeader profile={profile as HeaderProfile} />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative', zIndex: 1 }}>
        {incomplete && (
          <div style={{ background: 'color-mix(in srgb, var(--brand) 12%, transparent)', borderBottom: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)', padding: '10px clamp(16px,3vw,40px)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, flexShrink: 0 }}>
            <span style={{ fontSize: 13, color: 'var(--text)' }}>
              Ton profil coach n&apos;est pas encore finalisé : complète-le pour apparaître dans la marketplace.
            </span>
            <Link href="/coach/onboarding" style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand)', textDecoration: 'none', whiteSpace: 'nowrap', padding: '6px 14px', border: '1px solid color-mix(in srgb, var(--brand) 40%, transparent)', borderRadius: 8 }}>
              Finaliser →
            </Link>
          </div>
        )}
        <main style={{ flex: 1 }}>{children}</main>
        <LegalFooter />
      </div>
    </div>
  )
}

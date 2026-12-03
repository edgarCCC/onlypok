'use client'
// Barre publique : aucun appel à Supabase. Matériau translucide dès qu'on défile, le contenu passe dessous (apple-design §12).
// promoteCta (landing) : « Créer mon compte » reste en contour tant que le bouton du hero ou celui du dernier bloc est visible, jamais deux boutons pleins à l'écran.
// Menu mobile : Échap rend le focus au bouton.
import Link from 'next/link'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import Button from '@/components/ui/Button'
import Logo from '@/components/ui/Logo'
import { cx } from '@/lib/cx'
import { LANDING_ROUTES } from '@/lib/routes'

const NAV_LINKS = [
  { label: 'Formations', href: LANDING_ROUTES.formations },
  { label: 'Vidéos', href: LANDING_ROUTES.videos },
  { label: 'Coachs', href: LANDING_ROUTES.coaches },
  { label: 'Trainer', href: LANDING_ROUTES.trainer },
  { label: 'Tracker', href: LANDING_ROUTES.tracker },
]
const SCROLL_MATERIAL = 8
const SCROLL_PAST_HERO = 520

function subscribeScroll(onChange: () => void) {
  window.addEventListener('scroll', onChange, { passive: true })
  return () => window.removeEventListener('scroll', onChange)
}
const scrollStage = () => (window.scrollY > SCROLL_PAST_HERO ? 2 : window.scrollY > SCROLL_MATERIAL ? 1 : 0)
const scrollStageOnServer = () => 0

// Session Supabase présente (cookie sb-…-auth-token, lisible côté client) : sans charger Supabase.
// /login renvoie un compte connecté vers son espace selon son rôle (proxy.ts).
const noopSubscribe = () => () => {}
const hasSession = () => /(?:^|; )sb-[^=]+-auth-token(?:\.0)?=/.test(document.cookie)
const hasSessionOnServer = () => false

function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      {open ? <path d="M5 5l10 10M15 5L5 15" /> : <path d="M3 6h14M3 10h14M3 14h14" />}
    </svg>
  )
}

export default function SiteNav({ promoteCta = false, wide = false }: { promoteCta?: boolean; wide?: boolean }) {
  const stage = useSyncExternalStore(subscribeScroll, scrollStage, scrollStageOnServer)
  const signedIn = useSyncExternalStore(noopSubscribe, hasSession, hasSessionOnServer)
  const [open, setOpen] = useState(false)
  const [finalCtaVisible, setFinalCtaVisible] = useState(false)
  const panelId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!promoteCta) return
    const finalCta = document.querySelector('[data-final-cta]')
    if (!finalCta) return
    const observer = new IntersectionObserver(([entry]) => setFinalCtaVisible(entry.isIntersecting))
    observer.observe(finalCta)
    return () => observer.disconnect()
  }, [promoteCta])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [open])

  const close = () => setOpen(false)

  return (
    <header className={cx('ui-nav is-float', stage > 0 && 'is-scrolled')}>
      <div className={cx('ui-wrap ui-nav-bar', wide && 'is-wide')}>
        <Logo />
        <nav className="ui-nav-links" aria-label="Navigation principale">
          {NAV_LINKS.map(({ label, href }) => <Link key={href} href={href}>{label}</Link>)}
        </nav>
        <div className="ui-nav-right">
          {signedIn ? (
            <Button href={LANDING_ROUTES.login} size="sm" variant="primary" className="ui-nav-cta">Mon espace</Button>
          ) : (
            <>
              <Link href={LANDING_ROUTES.becomeCoach} className="ui-nav-login ui-nav-coach">Devenir coach</Link>
              <Link href={LANDING_ROUTES.login} className="ui-nav-login">Se connecter</Link>
              <Button href={LANDING_ROUTES.register} size="sm" variant={promoteCta && stage === 2 && !finalCtaVisible ? 'primary' : 'secondary'} className="ui-nav-cta">Créer mon compte</Button>
            </>
          )}
          <button
            ref={buttonRef}
            type="button"
            className="ui-nav-menu"
            aria-expanded={open}
            aria-controls={panelId}
            aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'}
            onClick={() => setOpen((value) => !value)}
          >
            <MenuIcon open={open} />
          </button>
        </div>
        <nav ref={panelRef} id={panelId} className={cx('ui-nav-panel', open && 'is-open')} aria-label="Menu">
          {NAV_LINKS.map(({ label, href }) => <Link key={href} href={href} onClick={close}>{label}</Link>)}
          {signedIn ? (
            <Link href={LANDING_ROUTES.login} onClick={close}>Mon espace</Link>
          ) : (
            <>
              <Link href={LANDING_ROUTES.login} onClick={close}>Se connecter</Link>
              <Link href={LANDING_ROUTES.register} onClick={close}>Créer mon compte</Link>
              <Link href={LANDING_ROUTES.becomeCoach} onClick={close}>Devenir coach</Link>
            </>
          )}
        </nav>
      </div>
    </header>
  )
}

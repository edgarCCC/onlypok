'use client'
import { useEffect, useState, useMemo, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { useUser } from '@/hooks/useUser'
import { Search, HelpCircle, Menu, X, Check } from 'lucide-react'
import Link from 'next/link'
import Image from 'next/image'
import NetflixRow from '@/components/marketplace/NetflixRow'
import VideoStudio from '@/components/marketplace/VideoStudio'
import CoachDirectory from '@/components/marketplace/CoachDirectory'
import MarketplaceEmpty, { FEW_ITEMS } from '@/components/marketplace/MarketplaceEmpty'

const CREAM  = 'var(--text)'
const SILVER = 'var(--text-2)'

const VARIANT_OPTIONS = [
  { id: 'MTT',      label: 'MTT',        desc: 'Tournois multi-tables' },
  { id: 'Cash',     label: 'Cash Game',  desc: 'Tables cash 6-max / HU' },
  { id: 'Expresso', label: 'Expresso',   desc: 'Sit & Go hyper-turbo' },
  { id: 'Live',     label: 'Live',       desc: 'Poker en casino / cercle' },
  { id: 'PLO',      label: 'PLO',        desc: 'Pot-Limit Omaha' },
]

const FIELDS: Record<string, { key: string, label: string, placeholder: string, options: string[] }[]> = {
  formations: [
    { key: 'variant',  label: 'Variante', placeholder: 'Toutes', options: VARIANT_OPTIONS.map(v => v.id) },
    { key: 'price',    label: 'Prix',     placeholder: 'Tous',   options: ['Gratuit', '< 30€', '30–60€', '> 60€'] },
    { key: 'duration', label: 'Durée',    placeholder: 'Toutes', options: ['< 2h', '2h – 5h', '> 5h'] },
  ],
  videos: [
    { key: 'variant',  label: 'Variante', placeholder: 'Toutes', options: VARIANT_OPTIONS.map(v => v.id) },
    { key: 'level',    label: 'Niveau',   placeholder: 'Tous',   options: ['Débutant', 'Intermédiaire', 'Avancé'] },
    { key: 'duration', label: 'Durée',    placeholder: 'Toutes', options: ['< 15min', '15–45min', '> 45min'] },
  ],
  coaching: [
    { key: 'q',        label: 'Coach',    placeholder: 'Pseudo ou bio…', options: [] },
    { key: 'variant',  label: 'Variante', placeholder: 'Toutes', options: VARIANT_OPTIONS.map(v => v.id) },
    { key: 'budget',   label: 'Budget',   placeholder: 'Tous',   options: ['< 50€/h', '50–100€/h', '> 100€/h'] },
  ],
}

const TAB_COLORS: Record<string, string> = {
  formations: 'var(--accent)',
  videos:     'var(--accent)',
  coaching:   'var(--accent)',
}

/* ─── Hero contextuel par onglet — hiérarchie de page ───────────────────────── */
function TabHero({ tab, accentColor, count }: {
  tab: 'formations' | 'videos' | 'coaching'
  accentColor: string
  count: number
}) {
  const copy = {
    formations: {
      eyebrow: 'Catalogue',
      title: <>Deviens le joueur que personne ne veut <span style={{ color: accentColor }}>affronter</span></>,
      sub: count ? `${count} formation${count > 1 ? 's' : ''} structurée${count > 1 ? 's' : ''} par des pros aux résultats vérifiés` : 'Des formations structurées par des pros aux résultats vérifiés',
    },
    videos: {
      eyebrow: 'Vidéothèque',
      title: <>Entre dans la tête <span style={{ color: accentColor }}>des pros</span></>,
      sub: count ? `${count} vidéo${count > 1 ? 's' : ''} — replays, analyses de mains et concepts clés en format court` : 'Replays, analyses de mains et concepts clés en format court',
    },
    coaching: {
      eyebrow: 'Coaching privé',
      title: <>Rentre dans le cercle des <span style={{ color: accentColor }}>joueurs gagnants</span></>,
      sub: count ? `${count} coach${count > 1 ? 's' : ''} disponible${count > 1 ? 's' : ''} — réserve ta session en trois clics` : 'Réserve ta session en trois clics avec un coach aux résultats vérifiés',
    },
  }[tab]

  return (
    <div style={{ marginBottom: 44 }}>
      <div style={{
        display: 'inline-flex', alignItems: 'center', gap: 8, marginBottom: 14,
        padding: '5px 14px', borderRadius: 99,
        background: `color-mix(in srgb, ${accentColor} 7%, transparent)`, border: `1px solid color-mix(in srgb, ${accentColor} 19%, transparent)`,
        transition: 'all 0.4s ease',
      }}>
        <div style={{ width: 6, height: 6, borderRadius: '50%', background: accentColor, boxShadow: 'none' }} />
        <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--accent-text)', letterSpacing: '0.1em', textTransform: 'uppercase' }}>
          {copy.eyebrow}
        </span>
      </div>
      <h1 style={{
        fontFamily: 'var(--font-syne, sans-serif)',
        fontSize: 'clamp(26px, 4vw, 42px)', fontWeight: 800, color: CREAM,
        letterSpacing: '-1px', margin: '0 0 8px', lineHeight: 1.05,
      }}>
        {copy.title}
      </h1>
      <p style={{ fontSize: 13, color: 'var(--text-2)', margin: 0 }}>{copy.sub}</p>
    </div>
  )
}

export default function FormationsPageClient({
  initialFormations,
  initialReviews,
  initialUserRole,
  initialEligibleCoachIds = [],
  initialCoaches = [],
}: {
  initialFormations: any[]
  initialReviews: any[]
  initialUserRole: 'coach' | 'student' | null
  initialEligibleCoachIds?: string[]
  initialCoaches?: any[]
}) {
  const formations = initialFormations
  const allReviews = initialReviews
  const eligibleCoachIds = useMemo(() => new Set(initialEligibleCoachIds), [initialEligibleCoachIds])
  const { signOut } = useUser()
  const supabase = useMemo(() => createClient(), [])
  const searchParams = useSearchParams()
  const initialTab = (['formations','videos','coaching'] as const).find(t => t === searchParams.get('tab')) ?? 'formations'
  const [tab, setTab]               = useState<'formations'|'videos'|'coaching'>(initialTab)
  const [showMenu, setShowMenu]     = useState(false)
  const [activeField, setActiveField] = useState<string|null>(null)
  const [filters, setFilters]       = useState<Record<string,string>>({})
  const [isScrolled, setIsScrolled] = useState(false)
  const [isSearchOverlayOpen, setIsSearchOverlayOpen] = useState(false)
  const [playingVideo, setPlayingVideo] = useState<{ url: string; title: string } | null>(null)
  const [authRole, setAuthRole]     = useState<'coach' | 'student' | null>(initialUserRole)
  const [authAvatar, setAuthAvatar] = useState<string | null>(null)
  const [authUsername, setAuthUsername] = useState<string | null>(null)
  const [isLoggedIn, setIsLoggedIn] = useState(!!initialUserRole)
  const [authLoading, setAuthLoading] = useState(!initialUserRole)

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user } }: { data: { user: import('@supabase/supabase-js').User | null } }) => {
      if (!user) { setIsLoggedIn(false); setAuthLoading(false); return }
      setIsLoggedIn(true)
      const { data } = await supabase.from('profiles').select('role, avatar_url, username').eq('id', user.id).single()
      if (data) {
        setAuthRole(data.role ?? null)
        setAuthAvatar(data.avatar_url ?? null)
        setAuthUsername(data.username ?? null)
      }
      setAuthLoading(false)
    })
  }, [supabase])

  const userRole = authRole
  const searchRef  = useRef<HTMLDivElement>(null)
  const centerRef  = useRef<HTMLDivElement>(null)
  const resultsRef = useRef<HTMLDivElement>(null)

  /* Loupe = valider la recherche : referme les panneaux et amène aux résultats
     (la barre se replie en pilule avec le résumé des filtres). */
  const runSearch = () => {
    setActiveField(null)
    setIsSearchOverlayOpen(false)
    const top = resultsRef.current
      ? resultsRef.current.getBoundingClientRect().top + window.scrollY - 110
      : 0
    window.scrollTo({ top: Math.max(top, 60), behavior: 'smooth' })
  }

  const accentColor = TAB_COLORS[tab]
  const fields = FIELDS[tab]

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10)
      if (window.scrollY <= 10) setIsSearchOverlayOpen(false)
    }
    window.addEventListener('scroll', handleScroll)
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPlayingVideo(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    /* Fermeture au 'click' (pas au 'mousedown') : refermer l'overlay pendant
       le mousedown fait disparaître les onglets avant la fin du clic, et le
       changement d'onglet n'aboutit jamais. La zone centrale du header
       (onglets + pilule) est exclue : React attache ses événements sur
       document dans l'App Router, un stopPropagation ne suffirait pas. */
    const handler = (e: MouseEvent) => {
      if (centerRef.current?.contains(e.target as Node)) return
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setActiveField(null)
        setIsSearchOverlayOpen(false)
      }
    }
    document.addEventListener('click', handler)
    return () => document.removeEventListener('click', handler)
  }, [])

  /* Échap ferme le menu, la liste de choix ouverte et le fond de la recherche */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setShowMenu(false)
      setActiveField(null)
      setIsSearchOverlayOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const filtered = formations.filter(f => {
    const v = filters.variant, p = filters.price, d = filters.duration, l = filters.level
    const matchV = !v || f.variant === v
    const matchP = !p || (p === 'Gratuit' && f.price === 0) || (p === '< 30€' && f.price > 0 && f.price < 30) || (p === '30–60€' && f.price >= 30 && f.price <= 60) || (p === '> 60€' && f.price > 60)
    const matchD = !d || (tab === 'videos'
      ? (d === '< 15min' && f.duration_minutes < 15) || (d === '15–45min' && f.duration_minutes >= 15 && f.duration_minutes <= 45) || (d === '> 45min' && f.duration_minutes > 45)
      : (d === '< 2h' && f.duration_minutes < 120) || (d === '2h – 5h' && f.duration_minutes >= 120 && f.duration_minutes <= 300) || (d === '> 5h' && f.duration_minutes > 300))
    const matchL = !l || f.level === l
    const contentType = f.content_type ?? 'formation'
    const matchTab = tab === 'formations' ? contentType === 'formation' : tab === 'videos' ? contentType === 'video' : tab === 'coaching' ? contentType === 'coaching' : true
    return matchTab && matchV && matchP && matchD && matchL
  })

  const tabReviews = useMemo(() => {
    const coachIds = new Set(filtered.map((f: any) => f.coach?.id).filter(Boolean))
    const expectedType = tab === 'videos' ? 'video' : tab === 'coaching' ? 'coaching' : 'formation'
    return allReviews.filter(r =>
      coachIds.has(r.coach_id) &&
      (r.content_type ?? 'formation') === expectedType
    )
  }, [filtered, allReviews, tab])

  const setFilter = (key: string, val: string) => {
    setFilters(prev => ({ ...prev, [key]: prev[key] === val ? '' : val }))
    setActiveField(null)
  }

  const showBigSearch = !isScrolled || isSearchOverlayOpen
  const hasContentFilters = Boolean(filters.variant || filters.price || filters.duration || filters.level)

  /* Libellé de la pilule compacte : résumé des filtres actifs, sinon l'onglet */
  const filterSummary = (tab === 'coaching'
    ? [filters.q?.trim(), filters.variant, filters.budget]
    : [filters.variant, filters.price, filters.level, filters.duration]
  ).filter(Boolean).join(' · ')
  const pillLabel = filterSummary || (tab === 'coaching' ? 'Coachs' : tab === 'videos' ? 'Vidéos' : 'Formations')

  return (
    <div className="sform-root" style={{ minHeight: '100vh', background: 'var(--bg)', color: 'var(--text)', overflowX: 'hidden' }}>
      <style>{`
        @media (max-width: 700px) {
          .sform-header-row { flex-wrap: wrap !important; height: auto !important; padding: 10px 16px !important; row-gap: 10px !important; }
          .sform-header-center { min-width: 100% !important; order: 3; }
          .sform-search-inner { padding: 0 16px !important; }
          .sform-main { padding-left: 16px !important; padding-right: 16px !important; padding-top: 290px !important; }
          .sform-row-head { flex-wrap: wrap !important; gap: 10px !important; }
          .sform-q-cell { padding: 12px 14px !important; }
          .sform-help { display: none !important; }
        }
        /* Cibles tactiles de 44 px (apple-design, mobile-native) */
        @media (pointer: coarse) {
          .sform-header-row :is(a, button) { min-height: 44px; min-width: 44px; }
          .sform-tabs button { min-height: 44px; }
        }
        .sform-root :is(button, a, input):focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 2px;
          border-radius: 8px;
        }
        /* « Se connecter » visiteur : dans la rangée à partir de 960px, dans le menu en dessous (N1 / P1) */
        .sform-login-row { color: ${SILVER}; transition: color 0.15s ease, background-color 0.15s ease, transform 0.1s cubic-bezier(0.23,1,0.32,1); }
        .sform-login-menu { color: ${SILVER}; transition: color 0.15s ease, background-color 0.15s ease; }
        @media (hover: hover) and (pointer: fine) {
          .sform-login-row:hover, .sform-login-menu:hover { color: ${CREAM}; background-color: color-mix(in srgb, var(--brand) 5%, transparent); }
        }
        .sform-login-row:active { transform: scale(0.97); }
        @media (prefers-reduced-motion: reduce) { .sform-login-row:active { transform: none; } }
        @media (max-width: 959px) { .sform-login-row { display: none !important; } }
        @media (min-width: 960px) { .sform-login-menu { display: none !important; } }
        .sform-q-input::placeholder { color: var(--text-3); }
        /* À partir de 960px, les onglets se centrent sur la page, alignés sur la recherche, et non entre le logo et les actions, de largeurs différentes.
           Ils gardent une vraie place dans la grille : si la largeur manque, ils glissent sans rien chevaucher. */
        @media (min-width: 960px) {
          .sform-header-row { display: grid !important; grid-template-columns: minmax(max-content, 1fr) auto minmax(max-content, 1fr); }
          .sform-header-row > :first-child { justify-self: start; }
          .sform-header-row > :last-child { justify-self: end; }
          .sform-header-center { display: grid !important; justify-items: center; }
          .sform-header-center > * { position: static !important; grid-area: 1 / 1; }
        }
        @media (min-width: 960px) and (max-width: 1099px) { .sform-pill-label { max-width: 120px !important; } }
        @media (max-width: 959px) { .sform-tabs button { padding: 8px 12px !important; } }
      `}</style>

      {/* Lumière centrale forte */}

      {/* Overlay sombre quand overlay ouvert */}
      {isScrolled && isSearchOverlayOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(4px)', animation: 'fadeIn 0.3s ease' }} />
      )}

      {/* ══════════════════════
          HEADER
      ══════════════════════ */}
      <header style={{
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100,
        background: isScrolled ? 'var(--bg)' : 'transparent',
        backdropFilter: isScrolled ? 'blur(20px)' : 'none',
        borderBottom: isScrolled ? `1px solid color-mix(in srgb, var(--brand) 7%, transparent)` : 'none',
        transition: 'all 0.3s cubic-bezier(0.4,0,0.2,1)',
      }}>
        <div className="sform-header-row" style={{ display: 'flex', alignItems: 'center', height: 80, padding: '0 40px', gap: 24 }}>

          {/* Logo */}
          <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
            <div style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--violet)', flexShrink: 0 }} />
            <span style={{ fontFamily: 'var(--font-logo)', fontWeight: 700, fontSize: 15, letterSpacing: '0.18em', color: CREAM }}>ONLYPOK</span>
          </Link>

          {/* Centre */}
          <div ref={centerRef} className="sform-header-center" style={{ flex: 1, display: 'flex', justifyContent: 'center', position: 'relative', height: 48, alignItems: 'center' }}>
            {/* Tabs */}
            <div className="sform-tabs" style={{ position: 'absolute', display: 'inline-flex', background: 'var(--surface)', border: '1px solid var(--forest)', borderRadius: 14, padding: 4, gap: 4, transition: 'all 0.4s cubic-bezier(0.4,0,0.2,1)', opacity: showBigSearch ? 1 : 0, pointerEvents: showBigSearch ? 'auto' : 'none', transform: showBigSearch ? 'translateY(0) scale(1)' : 'translateY(16px) scale(0.92)', zIndex: 10 }}>
              {(['formations','videos','coaching'] as const).map(t => {
                const active = tab === t
                const labels: Record<string,string> = { formations: 'Formations', videos: 'Vidéos', coaching: 'Coachs' }
                return (
                  <button key={t} onClick={() => { setTab(t); setFilters({}); setIsSearchOverlayOpen(false); window.history.replaceState(null, '', t === 'formations' ? '/formations' : `/formations?tab=${t}`) }} style={{ padding: '8px 24px', borderRadius: 10, border: 'none', background: active ? `color-mix(in srgb, ${TAB_COLORS[t]} 16%, transparent)` : 'transparent', color: active ? CREAM : SILVER, fontSize: 13, fontWeight: active ? 700 : 400, cursor: 'pointer', transition: 'all 0.25s' }}
                    onMouseEnter={e => { if (!active) (e.currentTarget as HTMLButtonElement).style.color = CREAM }}
                    onMouseLeave={e => { if (!active) (e.currentTarget as HTMLButtonElement).style.color = SILVER }}>
                    {labels[t]}
                  </button>
                )
              })}
            </div>

            {/* Pilule compacte */}
            <div style={{ position: 'absolute', transition: 'all 0.4s cubic-bezier(0.4,0,0.2,1)', opacity: !showBigSearch ? 1 : 0, pointerEvents: !showBigSearch ? 'auto' : 'none', transform: !showBigSearch ? 'translateY(0) scale(1)' : 'translateY(-16px) scale(0.92)' }}>
              <button onClick={e => { e.stopPropagation(); setIsSearchOverlayOpen(true) }} style={{ display: 'flex', alignItems: 'center', gap: 14, background: 'var(--surface)', border: '1.5px solid var(--forest)', borderRadius: 40, padding: '6px 8px 6px 20px', cursor: 'pointer', boxShadow: 'var(--shadow-float)' }}>
                <span className="sform-pill-label" style={{ fontSize: 13, fontWeight: 700, color: CREAM, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pillLabel}</span>
                <div style={{ width: 1, height: 16, background: `color-mix(in srgb, var(--brand) 12%, transparent)` }} />
                <span style={{ fontSize: 13, color: SILVER }}>Rechercher…</span>
                <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'var(--violet)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: 'none' }}>
                  <Search size={15} color="var(--on-violet)" />
                </div>
              </button>
            </div>
          </div>

          {/* Actions droite */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {isLoggedIn ? (
              <Link
                href={userRole === 'coach' ? '/coach/dashboard' : '/dashboard'}
                style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none', padding: '6px 12px 6px 6px', border: '1px solid var(--forest)', borderRadius: 40, transition: 'all 0.2s' }}
                onMouseEnter={e => { (e.currentTarget as HTMLAnchorElement).style.borderColor = 'var(--line-strong)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLAnchorElement).style.borderColor = 'var(--line)' }}>
                <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--brand)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', flexShrink: 0, position: 'relative' }}>
                  {authAvatar
                    ? <Image src={authAvatar} alt="" fill sizes="28px" style={{ objectFit: 'cover' }} />
                    : <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--on-brand)' }}>{(authUsername ?? 'U')[0].toUpperCase()}</span>
                  }
                </div>
                <span style={{ fontSize: 13, fontWeight: 600, color: CREAM, whiteSpace: 'nowrap' }}>
                  {userRole === 'coach' ? 'Dashboard' : 'Mon espace'}
                </span>
              </Link>
            ) : !authLoading ? (
              <>
                <Link href="/login" className="sform-login-row"
                  style={{ fontSize: 13, fontWeight: 600, textDecoration: 'none', padding: '8px 12px', borderRadius: 10, whiteSpace: 'nowrap' }}>
                  Se connecter
                </Link>
                <Link
                  href="/become-coach"
                  style={{ fontSize: 13, fontWeight: 600, color: SILVER, textDecoration: 'none', padding: '8px 16px', border: '1px solid var(--forest)', borderRadius: 10, transition: 'all 0.2s', whiteSpace: 'nowrap' }}
                  onMouseEnter={e => { (e.currentTarget as HTMLAnchorElement).style.color = CREAM; (e.currentTarget as HTMLAnchorElement).style.borderColor = 'var(--line-strong)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLAnchorElement).style.color = SILVER; (e.currentTarget as HTMLAnchorElement).style.borderColor = 'var(--line)' }}>
                  Devenir coach
                </Link>
              </>
            ) : null}
            <button type="button" aria-label="Aide" className="sform-help" style={{ width: 38, height: 38, borderRadius: 10, background: 'color-mix(in srgb, var(--brand) 3%, transparent)', border: '1px solid var(--forest)', color: SILVER, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'all 0.15s' }}
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.color = CREAM }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.color = SILVER }}>
              <HelpCircle size={16} />
            </button>
            <div style={{ position: 'relative' }}>
              <button onClick={() => setShowMenu(!showMenu)} aria-label="Menu" aria-expanded={showMenu} style={{ width: 38, height: 38, borderRadius: 10, background: showMenu ? 'color-mix(in srgb, var(--brand) 8%, transparent)' : 'color-mix(in srgb, var(--brand) 3%, transparent)', border: '1px solid var(--forest)', color: CREAM, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'all 0.15s' }}>
                <Menu size={16} />
              </button>
              {showMenu && (
                <div style={{ position: 'absolute', top: 46, right: 0, background: 'var(--surface)', border: `1px solid color-mix(in srgb, var(--brand) 8%, transparent)`, borderRadius: 14, padding: 6, minWidth: 200, zIndex: 200, boxShadow: 'var(--shadow-float)' }}>
                  <div style={{ padding: '8px 14px 12px', borderBottom: `1px solid color-mix(in srgb, var(--brand) 5%, transparent)`, marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: CREAM, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Menu</span>
                  </div>
                  {[['Mes formations', '/formations'], ['Coaches', '/formations?tab=coaching'], ['Tracker', '/tracker']].map(([label, href]) => (
                    <Link key={label} href={href} style={{ display: 'block', padding: '9px 14px', fontSize: 13, color: SILVER, textDecoration: 'none', borderRadius: 8, transition: 'all 0.15s' }}
                      onMouseEnter={e => { (e.currentTarget as HTMLAnchorElement).style.background = 'color-mix(in srgb, var(--brand) 5%, transparent)'; (e.currentTarget as HTMLAnchorElement).style.color = CREAM }}
                      onMouseLeave={e => { (e.currentTarget as HTMLAnchorElement).style.background = 'transparent'; (e.currentTarget as HTMLAnchorElement).style.color = SILVER }}>
                      {label}
                    </Link>
                  ))}
                  {isLoggedIn ? (
                    <button onClick={() => signOut()} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '9px 14px', fontSize: 13, color: SILVER, background: 'transparent', border: 'none', borderRadius: 8, cursor: 'pointer', transition: 'all 0.15s' }}
                      onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 5%, transparent)'; (e.currentTarget as HTMLButtonElement).style.color = CREAM }}
                      onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; (e.currentTarget as HTMLButtonElement).style.color = SILVER }}>
                      Déconnexion
                    </button>
                  ) : (
                    <Link href="/login" className="sform-login-menu"
                      style={{ display: 'block', padding: '9px 14px', fontSize: 13, textDecoration: 'none', borderRadius: 8 }}>
                      Se connecter
                    </Link>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Barre de recherche */}
        <div ref={searchRef} style={{ height: showBigSearch ? 110 : 0, opacity: showBigSearch ? 1 : 0, pointerEvents: showBigSearch ? 'auto' : 'none', transition: 'all 0.4s cubic-bezier(0.2,0.8,0.2,1)', display: 'flex', justifyContent: 'center', paddingBottom: 20, transform: showBigSearch ? 'translateY(0) scale(1)' : 'translateY(-24px) scale(0.97)' }}>
          <div className="sform-search-inner" style={{ width: '100%', maxWidth: 860, position: 'relative', padding: '0 40px' }}>
            <div style={{ display: 'flex', alignItems: 'center', background: 'var(--surface)', backdropFilter: 'blur(25px)', border: '1.5px solid var(--forest)', borderRadius: 50, padding: 8, boxShadow: 'var(--shadow-float)' }}>
              {fields.map((field, idx) => {
                const isActive = activeField === field.key
                const isLast   = idx === fields.length - 1

                /* Champ texte libre — recherche coach (pseudo / bio) */
                if (field.key === 'q') {
                  return (
                    <div key="q" style={{ flex: 1, minWidth: 0, position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <div className="sform-q-cell" style={{ flex: 1, minWidth: 0, padding: '12px 26px' }}>
                        <div style={{ fontSize: 10, fontWeight: 800, color: filters.q ? CREAM : SILVER, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 3 }}>{field.label}</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            className="sform-q-input"
                            aria-label={field.label}
                            size={1}
                            value={filters.q ?? ''}
                            onChange={e => { const v = e.target.value; setFilters(prev => ({ ...prev, q: v })) }}
                            placeholder={field.placeholder}
                            style={{ flex: 1, minWidth: 0, width: '100%', background: 'transparent', border: 'none', outline: 'none', color: CREAM, fontSize: 13, fontFamily: 'inherit', padding: 0 }}
                          />
                          {filters.q && (
                            <span onClick={() => setFilters(prev => ({ ...prev, q: '' }))} style={{ color: SILVER, cursor: 'pointer', display: 'flex' }}><X size={12} /></span>
                          )}
                        </div>
                      </div>
                      {!isLast && activeField !== fields[idx+1]?.key && (
                        <div style={{ width: 1, height: 22, background: `color-mix(in srgb, var(--brand) 10%, transparent)`, position: 'absolute', right: 0 }} />
                      )}
                    </div>
                  )
                }

                return (
                  <div key={field.key} style={{ flex: 1, minWidth: 0, position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <button onClick={() => setActiveField(isActive ? null : field.key)} style={{ flex: 1, textAlign: 'left', border: 'none', padding: '12px 26px', cursor: 'pointer', background: isActive ? 'color-mix(in srgb, var(--brand) 8%, transparent)' : 'transparent', borderRadius: 40, transition: 'all 0.2s', width: '100%' }}>
                      <div style={{ fontSize: 10, fontWeight: 800, color: isActive ? CREAM : SILVER, textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 3 }}>{field.label}</div>
                      <div style={{ fontSize: 13, color: filters[field.key] ? CREAM : 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        {filters[field.key] || field.placeholder}
                        {filters[field.key] && (
                          <span onClick={e => { e.stopPropagation(); setFilter(field.key, filters[field.key]) }} style={{ color: SILVER, cursor: 'pointer' }}><X size={12} /></span>
                        )}
                      </div>
                    </button>

                    {!isLast && !isActive && activeField !== fields[idx+1]?.key && (
                      <div style={{ width: 1, height: 22, background: `color-mix(in srgb, var(--brand) 10%, transparent)`, position: 'absolute', right: 0 }} />
                    )}

                    {/* Dropdown — prend exactement la largeur du champ parent */}
                    {isActive && (
                      <div style={{
                        position: 'absolute',
                        top: 'calc(100% + 14px)',
                        left: 0,
                        right: 0,
                        background: 'var(--surface)',
                        border: `1px solid color-mix(in srgb, var(--brand) 8%, transparent)`,
                        borderRadius: 20,
                        padding: 14,
                        zIndex: 110,
                        boxShadow: 'var(--shadow-float)',
                        animation: 'airbnbPop 0.25s ease',
                      }}>
                        <div style={{ padding: '4px 8px 12px', borderBottom: `1px solid color-mix(in srgb, var(--brand) 5%, transparent)`, marginBottom: 10 }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: CREAM, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{field.label}</span>
                        </div>

                        {activeField === 'variant' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {VARIANT_OPTIONS.map(v => {
                              const selected = filters.variant === v.id
                              return (
                                <button key={v.id} onClick={() => setFilter('variant', v.id)} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 12, border: `1px solid ${selected ? `color-mix(in srgb, ${accentColor} 31%, transparent)` : 'color-mix(in srgb, var(--brand) 5%, transparent)'}`, background: selected ? `color-mix(in srgb, ${accentColor} 8%, transparent)` : 'color-mix(in srgb, var(--brand) 2%, transparent)', cursor: 'pointer', textAlign: 'left', transition: 'all 0.2s', width: '100%' }}
                                  onMouseEnter={e => { if(!selected) (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 5%, transparent)' }}
                                  onMouseLeave={e => { if(!selected) (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 2%, transparent)' }}>
                                  <div style={{ width: 36, height: 36, borderRadius: 9, background: 'color-mix(in srgb, var(--brand) 5%, transparent)', border: `1px solid ${selected ? `color-mix(in srgb, ${accentColor} 31%, transparent)` : 'color-mix(in srgb, var(--brand) 10%, transparent)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flexShrink: 0, color: selected ? accentColor : SILVER, transition: 'all 0.2s' }}>
                                    {v.id === 'MTT' ? '♠' : v.id === 'Cash' ? '♣' : v.id === 'Expresso' ? '♥' : v.id === 'Live' ? '♦' : v.id === 'PLO' ? '♠' : '♣'}
                                  </div>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: 13, fontWeight: 700, color: CREAM }}>{v.label}</div>
                                    <div style={{ fontSize: 11, color: SILVER, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.desc}</div>
                                  </div>
                                  {selected && <Check size={15} color={accentColor} style={{ flexShrink: 0 }} />}
                                </button>
                              )
                            })}
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {fields.find(f => f.key === activeField)?.options.map(o => {
                              const selected = filters[activeField] === o
                              return (
                                <button key={o} onClick={() => setFilter(activeField, o)} style={{ padding: '10px 14px', borderRadius: 10, fontSize: 13, fontWeight: selected ? 600 : 400, border: 'none', background: selected ? `color-mix(in srgb, ${accentColor} 13%, transparent)` : 'transparent', color: selected ? CREAM : SILVER, cursor: 'pointer', textAlign: 'left', display: 'flex', alignItems: 'center', justifyContent: 'space-between', transition: 'all 0.2s', width: '100%' }}
                                  onMouseEnter={e => { if(!selected) (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 5%, transparent)' }}
                                  onMouseLeave={e => { if(!selected) (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}>
                                  {o}
                                  {selected && <Check size={14} color={accentColor} />}
                                </button>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
              <div style={{ paddingLeft: 8 }}>
                <button aria-label="Lancer la recherche" className="op-cta op-cta-violet" onClick={runSearch} style={{ width: 52, height: 52, borderRadius: '50%', background: 'var(--violet)', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', boxShadow: 'none', flexShrink: 0 }}>
                  <Search size={20} color="var(--on-violet)" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* ══════════════════════
          CONTENU
      ══════════════════════ */}
      <main className="sform-main" style={{ paddingTop: 220, paddingLeft: 40, paddingRight: 40, paddingBottom: 100, position: 'relative', zIndex: 1 }}>
        <div ref={resultsRef}>
          <TabHero
            tab={tab}
            accentColor={accentColor}
            count={tab === 'coaching' ? initialCoaches.length : filtered.length}
          />
        </div>

        {tab === 'coaching' ? (
          /* ── Annuaire coachs — DA portée de l'ancienne page /coaches ── */
          <CoachDirectory
            coaches={initialCoaches}
            searchQuery={filters.q ?? ''}
            headerVariant={filters.variant ?? ''}
            headerBudget={filters.budget ?? ''}
            role={userRole}
            filterSummary={filterSummary}
            onClearFilters={() => setFilters({})}
          />
        ) : filtered.length === 0 ? (
          <MarketplaceEmpty
            kind={tab}
            role={userRole}
            filterLabel={hasContentFilters ? filterSummary : undefined}
            onClearFilters={() => setFilters({})}
          />
        ) : filtered.length < FEW_ITEMS ? (
          /* Peu de contenus : une seule rangée, sans rangées thématiques qui répéteraient les mêmes cartes */
          <NetflixRow
            title={hasContentFilters ? 'Résultats' : 'Au catalogue'}
            subtitle={hasContentFilters ? filterSummary : 'Tout ce qui est publié pour l’instant'}
            formations={filtered}
            accentColor={accentColor}
            onPlayVideo={setPlayingVideo}
            eligibleCoachIds={eligibleCoachIds}
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 52 }}>
            {filtered.slice(0, 10).length > 0 && (
              <NetflixRow
                title="Nouveautés"
                subtitle={tab === 'videos' ? 'Les dernières vidéos publiées' : 'Les dernières formations publiées'}
                formations={filtered.slice(0, 10)}
                accentColor={accentColor}
                onPlayVideo={setPlayingVideo}
                eligibleCoachIds={eligibleCoachIds}
              />
            )}
            {filtered.filter(f => f.price === 0).length > 0 && (
              <NetflixRow
                title="Accès gratuit"
                subtitle="Commence sans rien débourser"
                formations={filtered.filter(f => f.price === 0)}
                accentColor={accentColor}
                onPlayVideo={setPlayingVideo}
                eligibleCoachIds={eligibleCoachIds}
              />
            )}
            {filtered.filter(f => f.price > 0).length > 0 && (
              <NetflixRow
                title="Premium"
                subtitle="Le meilleur du contenu pro"
                formations={filtered.filter(f => f.price > 0)}
                accentColor={accentColor}
                onPlayVideo={setPlayingVideo}
                eligibleCoachIds={eligibleCoachIds}
              />
            )}
            {filtered.length > 0 && (
              <NetflixRow
                title="Nouveautés"
                subtitle="Ajoutés récemment"
                formations={[...filtered].sort((a,b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())}
                accentColor={accentColor}
                onPlayVideo={setPlayingVideo}
                eligibleCoachIds={eligibleCoachIds}
              />
            )}
          </div>
        )}
      </main>

      {/* ══════════════════════
          VIDEO MODAL
      ══════════════════════ */}
      {playingVideo && (
        <VideoStudio video={playingVideo} onClose={() => setPlayingVideo(null)} />
      )}

      <style>{`
        @keyframes airbnbPop { from { opacity:0; transform:translateY(-8px) scale(0.98); } to { opacity:1; transform:translateY(0) scale(1); } }
        @keyframes fadeIn { from { opacity:0; } to { opacity:1; } }
        @keyframes modalIn { from { opacity:0; transform:scale(0.96); } to { opacity:1; transform:scale(1); } }
        @keyframes mindmapIn { from { opacity:0; transform:scale(0.98); } to { opacity:1; transform:scale(1); } }
      `}</style>
    </div>
  )
}

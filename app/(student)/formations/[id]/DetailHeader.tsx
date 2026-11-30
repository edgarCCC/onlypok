'use client'
import { useEffect, useState, useRef } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { ArrowLeft, Search, Menu, HelpCircle, Check, X } from 'lucide-react'
import Link from 'next/link'
import { useUser } from '@/hooks/useUser'
import { CREAM, SILVER, VARIANT_OPTIONS, HEADER_FIELDS, HEADER_TAB_COLORS } from './shared'

/* ─── Fixed page header : back + logo + tabs / compact pill + search bar ────── */
export default function DetailHeader({ initialContentType, isScrolled, isSearchOverlayOpen, setIsSearchOverlayOpen }: {
  initialContentType: string | undefined
  isScrolled: boolean
  isSearchOverlayOpen: boolean
  setIsSearchOverlayOpen: (v: boolean) => void
}) {
  const router = useRouter()
  const pathname = usePathname()
  const { user, profile, signOut, loading } = useUser()
  /* `next` est ignoré par /login aujourd'hui ; il servira au retour après connexion (N2 / P2). */
  const loginHref = `/login?next=${encodeURIComponent(pathname)}`

  const [showMenu, setShowMenu]           = useState(false)
  const ct0 = initialContentType
  const [headerTab, setHeaderTab]         = useState<'formations'|'videos'|'coaching'>(
    ct0 === 'video' ? 'videos' : ct0 === 'coaching' ? 'coaching' : 'formations'
  )
  const [activeField, setActiveField]     = useState<string|null>(null)
  const [headerFilters, setHeaderFilters] = useState<Record<string,string>>({})
  const searchRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setActiveField(null)
        setIsSearchOverlayOpen(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [setIsSearchOverlayOpen])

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
  }, [setIsSearchOverlayOpen])

  const headerAccentColor = HEADER_TAB_COLORS[headerTab]
  const headerFields      = HEADER_FIELDS[headerTab]
  const showBigSearch     = !isScrolled || isSearchOverlayOpen
  const setHeaderFilter   = (key: string, val: string) => {
    setHeaderFilters(prev => ({ ...prev, [key]: prev[key] === val ? '' : val }))
    setActiveField(null)
  }
  const handleHeaderTab = (t: 'formations'|'videos'|'coaching') => {
    setHeaderTab(t)
    setHeaderFilters({})
    setIsSearchOverlayOpen(false)
    router.push(t === 'formations' ? '/formations' : `/formations?tab=${t}`)
  }

  return (
    <>
      {isScrolled && isSearchOverlayOpen && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 90, background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(4px)', animation: 'fadeIn 0.3s ease' }} />
      )}

      <style>{`
        .fdet-header :is(a, button):focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
        /* À partir de 960px, les onglets se centrent sur la page, comme sur la marketplace (FormationsPageClient). */
        @media (min-width: 960px) {
          .fdet-header-row { display: grid !important; grid-template-columns: minmax(max-content, 1fr) auto minmax(max-content, 1fr); }
          .fdet-header-left { display: flex !important; align-items: center; gap: 24px; justify-self: start; }
          .fdet-header-row > :last-child { justify-self: end; }
          .fdet-header-center { display: grid !important; justify-items: center; }
          .fdet-header-center > * { position: static !important; grid-area: 1 / 1; }
        }
        @media (max-width: 959px) { .fdet-tabs button { padding: 8px 12px !important; } }
        /* Téléphone : le header passe sur deux rangées (logo + actions, puis onglets), comme sur la marketplace. */
        @media (max-width: 700px) {
          .fdet-header-row { flex-wrap: wrap !important; height: auto !important; padding: 10px 16px !important; row-gap: 10px !important; }
          .fdet-header-center { min-width: 100% !important; order: 3; }
          .fdet-search-inner { padding: 0 16px !important; }
          .fdet-help { display: none !important; }
          .fdet-page[data-big="true"] { padding-top: 290px !important; }
          .fdet-page[data-big="false"] { padding-top: 130px !important; }
        }
        /* Cibles tactiles de 44 px (apple-design, mobile-native) */
        @media (pointer: coarse) {
          .fdet-header-row :is(a, button) { min-height: 44px; min-width: 44px; }
          .fdet-tabs button { min-height: 44px; }
        }
        /* « Se connecter » visiteur : dans la rangée à partir de 960px, dans le menu en dessous (N1 / P1) */
        .fdet-login-row { color: ${SILVER}; transition: color 0.15s ease, background-color 0.15s ease, transform 0.1s cubic-bezier(0.23,1,0.32,1); }
        .fdet-login-menu { color: ${SILVER}; transition: color 0.15s ease, background-color 0.15s ease; }
        @media (hover: hover) and (pointer: fine) {
          .fdet-login-row:hover, .fdet-login-menu:hover { color: ${CREAM}; background-color: color-mix(in srgb, var(--brand) 5%, transparent); }
        }
        .fdet-login-row:active { transform: scale(0.97); }
        @media (prefers-reduced-motion: reduce) { .fdet-login-row:active { transform: none; } }
        @media (max-width: 959px) { .fdet-login-row { display: none !important; } }
        @media (min-width: 960px) { .fdet-login-menu { display: none !important; } }
      `}</style>

      <header className="fdet-header" style={{
        position: 'fixed', top: 0, left: 0, right: 0, zIndex: 100,
        background: isScrolled ? 'var(--bg)' : 'transparent',
        backdropFilter: isScrolled ? 'blur(20px)' : 'none',
        borderBottom: isScrolled ? '1px solid color-mix(in srgb, var(--brand) 7%, transparent)' : 'none',
        transition: 'all 0.3s cubic-bezier(0.4,0,0.2,1)',
      }}>

        <div className="fdet-header-row" style={{ display: 'flex', alignItems: 'center', height: 80, padding: '0 40px', gap: 24 }}>

          {/* Back + Logo + badge Élève */}
          <div className="fdet-header-left" style={{ display: 'contents' }}>
          <button type="button" aria-label="Retour" onClick={() => router.back()} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '6px 8px', borderRadius: 8, display: 'flex', alignItems: 'center', gap: 6, color: SILVER, flexShrink: 0, transition: 'color 0.15s, background 0.15s' }}
            onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.color = CREAM; (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 5%, transparent)' }}
            onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.color = SILVER; (e.currentTarget as HTMLButtonElement).style.background = 'none' }}>
            <ArrowLeft size={15} />
          </button>
          <Link href="/formations" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <div style={{ width: 7, height: 7, borderRadius: 2, background: 'var(--violet)', flexShrink: 0 }} />
            <span style={{ fontFamily: 'var(--font-logo)', fontWeight: 700, fontSize: 14, letterSpacing: '0.18em', color: CREAM }}>ONLYPOK</span>
          </Link>
          {user && (
            <span style={{ fontSize: 9, fontWeight: 700, color: profile?.role === 'coach' ? 'var(--brand)' : 'var(--brand)', padding: '2px 7px',
              border: `1px solid ${profile?.role === 'coach' ? 'color-mix(in srgb, var(--brand) 35%, transparent)' : 'color-mix(in srgb, var(--brand) 35%, transparent)'}`, borderRadius: 4, letterSpacing: '0.05em', flexShrink: 0 }}>
              {profile?.role === 'coach' ? 'Coach' : 'Élève'}
            </span>
          )}
          </div>

          {/* Centre : tabs ↔ pilule compacte */}
          <div className="fdet-header-center" style={{ flex: 1, display: 'flex', justifyContent: 'center', position: 'relative', height: 48, alignItems: 'center' }}>

            {/* Tabs (visibles quand non scrollé) */}
            <div className="fdet-tabs" style={{
              position: 'absolute',
              display: 'inline-flex', background: 'var(--surface)', border: '1px solid var(--forest)',
              borderRadius: 14, padding: 4, gap: 4,
              transition: 'all 0.4s cubic-bezier(0.4,0,0.2,1)',
              opacity: showBigSearch ? 1 : 0, pointerEvents: showBigSearch ? 'auto' : 'none',
              transform: showBigSearch ? 'translateY(0) scale(1)' : 'translateY(16px) scale(0.92)', zIndex: 10,
            }}>
              {(['formations', 'videos', 'coaching'] as const).map(t => {
                const active = headerTab === t
                const labels: Record<string,string> = { formations: 'Formations', videos: 'Vidéos', coaching: 'Coachs' }
                return (
                  <button key={t} onClick={() => handleHeaderTab(t)}
                    style={{ padding: '8px 24px', borderRadius: 10, border: 'none',
                      background: active ? `color-mix(in srgb, ${HEADER_TAB_COLORS[t]} 16%, transparent)` : 'transparent',
                      color: active ? CREAM : SILVER,
                      fontSize: 13, fontWeight: active ? 700 : 400, cursor: 'pointer', transition: 'all 0.25s' }}>
                    {labels[t]}
                  </button>
                )
              })}
            </div>

            {/* Pilule compacte (visible quand scrollé) */}
            <div style={{
              position: 'absolute',
              transition: 'all 0.4s cubic-bezier(0.4,0,0.2,1)',
              opacity: !showBigSearch ? 1 : 0, pointerEvents: !showBigSearch ? 'auto' : 'none',
              transform: !showBigSearch ? 'translateY(0) scale(1)' : 'translateY(-16px) scale(0.92)',
            }}>
              <button onClick={() => setIsSearchOverlayOpen(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 14,
                  background: 'var(--surface)', border: '1.5px solid var(--forest)',
                  borderRadius: 40, padding: '6px 8px 6px 20px', cursor: 'pointer', boxShadow: 'var(--shadow-float)' }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: CREAM }}>
                  {headerFilters.variant || 'Variante'}
                </span>
                <div style={{ width: 1, height: 16, background: 'color-mix(in srgb, var(--brand) 15%, transparent)' }} />
                <span style={{ fontSize: 13, color: SILVER }}>Rechercher…</span>
                <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'var(--violet)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  boxShadow: 'none' }}>
                  <Search size={15} color="var(--on-violet)" />
                </div>
              </button>
            </div>
          </div>

          {/* Actions droite */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>

            {user ? (
              <Link href="/dashboard"
                style={{ fontSize: 13, fontWeight: 600, color: SILVER, textDecoration: 'none',
                  padding: '8px 16px', border: '1px solid var(--forest)',
                  borderRadius: 10, transition: 'all 0.2s', whiteSpace: 'nowrap' }}
                onMouseEnter={e => { (e.currentTarget as HTMLAnchorElement).style.color = CREAM; (e.currentTarget as HTMLAnchorElement).style.borderColor = 'var(--line-strong)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLAnchorElement).style.color = SILVER; (e.currentTarget as HTMLAnchorElement).style.borderColor = 'var(--line)' }}>
                Mon espace
              </Link>
            ) : !loading ? (
              <>
                <Link href={loginHref} className="fdet-login-row"
                  style={{ fontSize: 13, fontWeight: 600, textDecoration: 'none', padding: '8px 12px', borderRadius: 10, whiteSpace: 'nowrap' }}>
                  Se connecter
                </Link>
                <Link href="/become-coach"
                  style={{ fontSize: 13, fontWeight: 600, color: SILVER, textDecoration: 'none',
                    padding: '8px 16px', border: '1px solid var(--forest)',
                    borderRadius: 10, transition: 'all 0.2s', whiteSpace: 'nowrap' }}
                  onMouseEnter={e => { (e.currentTarget as HTMLAnchorElement).style.color = CREAM; (e.currentTarget as HTMLAnchorElement).style.borderColor = 'var(--line-strong)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLAnchorElement).style.color = SILVER; (e.currentTarget as HTMLAnchorElement).style.borderColor = 'var(--line)' }}>
                  Devenir coach
                </Link>
              </>
            ) : null}
            <button type="button" aria-label="Aide" className="fdet-help"
              style={{ width: 38, height: 38, borderRadius: 10, background: 'color-mix(in srgb, var(--brand) 3%, transparent)', border: '1px solid var(--forest)', color: SILVER, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}
              onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.color = CREAM }}
              onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.color = SILVER }}>
              <HelpCircle size={16} />
            </button>
            <div style={{ position: 'relative' }}>
              <button onClick={() => setShowMenu(v => !v)} aria-label="Menu" aria-expanded={showMenu}
                style={{ width: 38, height: 38, borderRadius: 10,
                  background: showMenu ? 'color-mix(in srgb, var(--brand) 8%, transparent)' : 'color-mix(in srgb, var(--brand) 3%, transparent)',
                  border: '1px solid var(--forest)', color: CREAM,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                <Menu size={16} />
              </button>
              {showMenu && (
                <div style={{ position: 'absolute', top: 46, right: 0, background: 'var(--surface)', border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', borderRadius: 14, padding: 6, minWidth: 200, zIndex: 200, boxShadow: 'var(--shadow-float)' }}>
                  <div style={{ padding: '8px 14px 12px', borderBottom: '1px solid color-mix(in srgb, var(--brand) 6%, transparent)', marginBottom: 6 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: CREAM, letterSpacing: '0.06em', textTransform: 'uppercase' }}>Menu</span>
                  </div>
                  {[['Mes formations', '/formations'], ['Coaches', '/formations?tab=coaching'], ['Tracker', '/tracker']].map(([label, href]) => (
                    <Link key={label} href={href}
                      style={{ display: 'block', padding: '9px 14px', fontSize: 13, color: SILVER, textDecoration: 'none', borderRadius: 8, transition: 'all 0.15s' }}
                      onMouseEnter={e => { (e.currentTarget as HTMLAnchorElement).style.background = 'color-mix(in srgb, var(--brand) 5%, transparent)'; (e.currentTarget as HTMLAnchorElement).style.color = CREAM }}
                      onMouseLeave={e => { (e.currentTarget as HTMLAnchorElement).style.background = 'transparent'; (e.currentTarget as HTMLAnchorElement).style.color = SILVER }}>
                      {label}
                    </Link>
                  ))}
                  {user ? (
                    <button onClick={() => signOut()}
                      style={{ display: 'block', width: '100%', textAlign: 'left', padding: '9px 14px', fontSize: 13, color: SILVER, background: 'transparent', border: 'none', borderRadius: 8, cursor: 'pointer', transition: 'all 0.15s' }}
                      onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 5%, transparent)'; (e.currentTarget as HTMLButtonElement).style.color = CREAM }}
                      onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.background = 'transparent'; (e.currentTarget as HTMLButtonElement).style.color = SILVER }}>
                      Déconnexion
                    </button>
                  ) : !loading ? (
                    <Link href={loginHref} className="fdet-login-menu"
                      style={{ display: 'block', padding: '9px 14px', fontSize: 13, textDecoration: 'none', borderRadius: 8 }}>
                      Se connecter
                    </Link>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Barre de recherche */}
        <div ref={searchRef}
          style={{ height: showBigSearch ? 110 : 0, opacity: showBigSearch ? 1 : 0,
            pointerEvents: showBigSearch ? 'auto' : 'none',
            transition: 'all 0.4s cubic-bezier(0.2,0.8,0.2,1)',
            display: 'flex', justifyContent: 'center', paddingBottom: 20,
            transform: showBigSearch ? 'translateY(0) scale(1)' : 'translateY(-24px) scale(0.97)' }}>
          <div className="fdet-search-inner" style={{ width: '100%', maxWidth: 860, position: 'relative', padding: '0 40px' }}>
            <div style={{ display: 'flex', alignItems: 'center',
              background: 'var(--surface)', backdropFilter: 'blur(25px)',
              border: '1.5px solid var(--forest)', borderRadius: 50,
              padding: 8, boxShadow: 'var(--shadow-float)' }}>

              {headerFields.map((field, idx) => {
                const isActive = activeField === field.key
                const isLast   = idx === headerFields.length - 1
                return (
                  <div key={field.key} style={{ flex: 1, minWidth: 0, position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <button onClick={() => setActiveField(isActive ? null : field.key)}
                      style={{ flex: 1, textAlign: 'left', border: 'none', padding: '12px 26px', cursor: 'pointer',
                        background: isActive ? 'color-mix(in srgb, var(--brand) 8%, transparent)' : 'transparent',
                        borderRadius: 40, transition: 'all 0.2s', width: '100%' }}>
                      <div style={{ fontSize: 10, fontWeight: 800, color: isActive ? CREAM : SILVER,
                        textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 3 }}>{field.label}</div>
                      <div style={{ fontSize: 13, color: headerFilters[field.key] ? CREAM : 'var(--text-3)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        {headerFilters[field.key] || field.placeholder}
                        {headerFilters[field.key] && (
                          <span onClick={e => { e.stopPropagation(); setHeaderFilter(field.key, headerFilters[field.key]) }} style={{ color: SILVER, cursor: 'pointer' }}>
                            <X size={12} />
                          </span>
                        )}
                      </div>
                    </button>
                    {!isLast && !isActive && activeField !== headerFields[idx+1]?.key && (
                      <div style={{ width: 1, height: 22, background: 'color-mix(in srgb, var(--brand) 8%, transparent)', position: 'absolute', right: 0 }} />
                    )}
                    {isActive && (
                      <div style={{ position: 'absolute', top: 'calc(100% + 14px)', left: 0, right: 0,
                        background: 'var(--surface)', border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)',
                        borderRadius: 20, padding: 14, zIndex: 110, boxShadow: 'var(--shadow-float)',
                        animation: 'airbnbPop 0.25s ease' }}>
                        <div style={{ padding: '4px 8px 12px', borderBottom: '1px solid color-mix(in srgb, var(--brand) 6%, transparent)', marginBottom: 10 }}>
                          <span style={{ fontSize: 11, fontWeight: 700, color: CREAM, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{field.label}</span>
                        </div>
                        {activeField === 'variant' ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {VARIANT_OPTIONS.map(v => {
                              const selected = headerFilters.variant === v.id
                              return (
                                <button key={v.id} onClick={() => setHeaderFilter('variant', v.id)}
                                  style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px',
                                    borderRadius: 12, border: `1px solid ${selected ? `color-mix(in srgb, ${v.color} 31%, transparent)` : 'color-mix(in srgb, var(--brand) 5%, transparent)'}`,
                                    background: selected ? `color-mix(in srgb, ${v.color} 9%, transparent)` : 'color-mix(in srgb, var(--brand) 2%, transparent)',
                                    cursor: 'pointer', textAlign: 'left', transition: 'all 0.2s', width: '100%' }}
                                  onMouseEnter={e => { if(!selected) (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 5%, transparent)' }}
                                  onMouseLeave={e => { if(!selected) (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 2%, transparent)' }}>
                                  <div style={{ width: 36, height: 36, borderRadius: 9, background: `color-mix(in srgb, ${v.color} 19%, transparent)`,
                                    border: `1px solid color-mix(in srgb, ${v.color} 31%, transparent)`, display: 'flex', alignItems: 'center',
                                    justifyContent: 'center', fontSize: 20, flexShrink: 0, color: v.color }}>
                                    {v.id === 'MTT' ? '♠' : v.id === 'Cash' ? '♣' : v.id === 'Expresso' ? '♥' : v.id === 'Live' ? '♦' : '♣'}
                                  </div>
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: 13, fontWeight: 700, color: CREAM }}>{v.label}</div>
                                    <div style={{ fontSize: 11, color: SILVER, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.desc}</div>
                                  </div>
                                  {selected && <Check size={15} color={v.color} style={{ flexShrink: 0 }} />}
                                </button>
                              )
                            })}
                          </div>
                        ) : (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {headerFields.find(f => f.key === activeField)?.options.map(o => {
                              const selected = headerFilters[activeField] === o
                              return (
                                <button key={o} onClick={() => setHeaderFilter(activeField, o)}
                                  style={{ padding: '10px 14px', borderRadius: 10, fontSize: 13, fontWeight: selected ? 600 : 400,
                                    border: 'none', background: selected ? `color-mix(in srgb, ${headerAccentColor} 13%, transparent)` : 'transparent',
                                    color: selected ? CREAM : SILVER, cursor: 'pointer', textAlign: 'left',
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                    transition: 'all 0.2s', width: '100%' }}
                                  onMouseEnter={e => { if(!selected) (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 5%, transparent)' }}
                                  onMouseLeave={e => { if(!selected) (e.currentTarget as HTMLButtonElement).style.background = 'transparent' }}>
                                  {o}
                                  {selected && <Check size={14} color={headerAccentColor} />}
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
                <button type="button" aria-label="Lancer la recherche" onClick={() => router.push('/formations')}
                  style={{ width: 52, height: 52, borderRadius: '50%', background: 'var(--violet)',
                    border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    cursor: 'pointer', boxShadow: 'none', flexShrink: 0, transition: 'box-shadow 0.3s' }}>
                  <Search size={20} color="var(--on-violet)" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>
    </>
  )
}

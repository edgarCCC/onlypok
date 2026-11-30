'use client'
import { useState, useRef } from 'react'
import FormationCard from '@/components/formations/FormationCard'
import EdgeScrollZones from './EdgeScrollZones'

const CREAM = 'var(--text)', SILVER = 'var(--text-2)'

/* ─── Rangée scrollable façon Netflix (formations / vidéos) ─────────────────── */
export default function NetflixRow({ title, subtitle, formations, accentColor, isTop10, onPlayVideo, eligibleCoachIds }: {
  title: string, subtitle: string, formations: any[], accentColor: string, isTop10?: boolean
  onPlayVideo?: (v: { url: string; title: string }) => void
  eligibleCoachIds?: Set<string>
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const [showAll, setShowAll] = useState(false)

  return (
    <div>
      <div className="sform-row-head" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 22 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          {/* Tick accent — relie la rangée à la couleur de l'onglet */}
          <div style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, background: accentColor, flexShrink: 0, marginTop: 4 }} />
          <div>
            <h2 style={{ fontFamily: 'var(--font-syne, sans-serif)', fontSize: 22, fontWeight: 800, color: CREAM, letterSpacing: '-0.5px', marginBottom: 4 }}>
              {title}
            </h2>
            <p style={{ fontSize: 13, color: SILVER }}>{subtitle}</p>
          </div>
        </div>
        {/* Une ou deux cartes tiennent sans défiler : pas de « Voir tout » qui ne montrerait rien de plus */}
        {formations.length > 2 && <span
          onClick={() => setShowAll(v => !v)}
          style={{ fontSize: 13, fontWeight: 600, color: SILVER, cursor: 'pointer', transition: 'color 0.15s', whiteSpace: 'nowrap' }}
          onMouseEnter={e => { (e.currentTarget as HTMLSpanElement).style.color = CREAM }}
          onMouseLeave={e => { (e.currentTarget as HTMLSpanElement).style.color = SILVER }}>
          {showAll ? '← Réduire' : 'Voir tout →'}
        </span>}
      </div>
      {showAll ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gridAutoRows: '346px', gap: 28, paddingTop: 12 }}>
          {formations.map((f, i) => (
            /* overflow hidden seulement pour contenir le numéro géant du Top 10 — sinon il clippe le lift hover */
            <div key={f.id} style={{ position: 'relative', overflow: isTop10 ? 'hidden' : 'visible', height: '100%' }}>
              {isTop10 && (
                <div style={{ position: 'absolute', left: -10, bottom: 10, fontSize: 110, fontWeight: 700, color: 'var(--text-3)', zIndex: 0, pointerEvents: 'none', lineHeight: 1, userSelect: 'none' }}>{i + 1}</div>
              )}
              <div
                style={{ position: 'relative', zIndex: 1, transition: 'transform 0.22s cubic-bezier(0.16,1,0.3,1)', height: '100%' }}
                onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-4px) scale(1.02)' }}
                onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.transform = '' }}>
                <FormationCard
                  f={f}
                  accentColor={accentColor}
                  unverified={eligibleCoachIds ? !eligibleCoachIds.has(f.coach?.id ?? f.coach_id) : false}
                  onPlay={f.price === 0 && f.content_type === 'video' && f.video_url
                    ? () => onPlayVideo?.({ url: f.video_url, title: f.title })
                    : undefined}
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ position: 'relative', margin: '0 -24px' }}>
          <EdgeScrollZones scrollRef={scrollRef} />
          {/* paddingTop : laisse la place au lift hover (translateY -4px + scale) sans clipping */}
          <div ref={scrollRef} style={{ display: 'flex', gap: 20, overflowX: 'auto', scrollbarWidth: 'none', padding: '12px 24px 40px', marginBottom: -32 }}>
            {formations.map((f, i) => (
              <div key={f.id} style={{ width: isTop10 && i === 0 ? 340 : 290, height: 346, flexShrink: 0, position: 'relative' }}>
                  <div
                  style={{ position: 'relative', zIndex: 1, transition: 'transform 0.22s cubic-bezier(0.16,1,0.3,1)', height: '100%' }}
                  onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.transform = 'translateY(-4px) scale(1.02)' }}
                  onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.transform = '' }}>
                  <FormationCard
                    f={f}
                    accentColor={accentColor}
                    unverified={eligibleCoachIds ? !eligibleCoachIds.has(f.coach?.id ?? f.coach_id) : false}
                    onPlay={f.price === 0 && f.content_type === 'video' && f.video_url
                      ? () => onPlayVideo?.({ url: f.video_url, title: f.title })
                      : undefined}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

'use client'
// Entraîneur de ranges : trois modes dans une seule barre. L'état de la range peinte vit ici pour survivre à un changement de mode.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { DEPTHS, SEATS, SPOT_KINDS, loadSpots, type Seat, type Spot, type SpotKind } from '@/lib/ranges/spots'
import CustomRange, { decodeShare, sanitizeRange, type RangeMap } from './CustomRange'
import Explorer from './Explorer'
import SpotDrill from './SpotDrill'
import { matchingSpots } from './spot-drill'
import ToolBar from './ToolBar'
import './trainer.css'

type Tab = 'drill' | 'explore' | 'custom'
const TABS: { id: Tab; label: string }[] = [
  { id: 'drill', label: 'Drill' },
  { id: 'explore', label: 'Explorer' },
  { id: 'custom', label: 'Ma range' },
]
const COUNTS = [10, 20, 50, 100]

interface SettingsValue { kinds: SpotKind[]; positions: Seat[]; stacks: number[]; count: number }
const toggleIn = <T,>(list: T[], item: T): T[] => (list.includes(item) ? list.filter((value) => value !== item) : [...list, item])

function Settings({ value, spots, onApply, onClose }: { value: SettingsValue; spots: Spot[]; onApply: (next: SettingsValue) => void; onClose: () => void }) {
  const [draft, setDraft] = useState(value)
  const matching = matchingSpots(spots, { kinds: draft.kinds, heroes: draft.positions, depths: draft.stacks }).length
  // Une place qui n'a aucun spot dans les situations choisies est signalée : la big blind n'ouvre jamais, le lojack ne fait jamais face à une ouverture.
  const playable = new Set(spots.filter((spot) => draft.kinds.includes(spot.kind)).map((spot) => spot.hero))
  return (
    <section className="tr-settings" aria-label="Réglages de la série">
      <div className="tr-settings-row">
        <p className="t-caps">Situations</p>
        <div className="tr-chips">
          {SPOT_KINDS.map((kind) => <button key={kind.id} type="button" className="tr-chip" aria-pressed={draft.kinds.includes(kind.id)} onClick={() => setDraft((d) => ({ ...d, kinds: toggleIn(d.kinds, kind.id) }))}>{kind.label}</button>)}
          <button type="button" className="tr-chip tr-chip-all" onClick={() => setDraft((d) => ({ ...d, kinds: SPOT_KINDS.map((kind) => kind.id) }))}>Toutes</button>
        </div>
      </div>
      <div className="tr-settings-row">
        <p className="t-caps">Ta position</p>
        <div className="tr-chips">
          {SEATS.map((seat) => <button key={seat} type="button" className="tr-chip" aria-pressed={draft.positions.includes(seat)} disabled={!playable.has(seat)} onClick={() => setDraft((d) => ({ ...d, positions: toggleIn(d.positions, seat) }))}>{seat}</button>)}
          <button type="button" className="tr-chip tr-chip-all" onClick={() => setDraft((d) => ({ ...d, positions: [...SEATS] }))}>Toutes</button>
        </div>
      </div>
      <div className="tr-settings-row">
        <p className="t-caps">Profondeurs</p>
        <div className="tr-chips">
          {DEPTHS.map((depth) => <button key={depth} type="button" className="tr-chip" aria-pressed={draft.stacks.includes(depth)} onClick={() => setDraft((d) => ({ ...d, stacks: toggleIn(d.stacks, depth) }))}>{depth}</button>)}
          <button type="button" className="tr-chip tr-chip-all" onClick={() => setDraft((d) => ({ ...d, stacks: [...DEPTHS] }))}>Toutes</button>
        </div>
      </div>
      <div className="tr-settings-row">
        <p className="t-caps">Mains</p>
        <div className="tr-chips">{COUNTS.map((n) => <button key={n} type="button" className="tr-chip" aria-pressed={draft.count === n} onClick={() => setDraft((d) => ({ ...d, count: n }))}>{n}</button>)}</div>
      </div>
      <div className="tr-settings-foot">
        {matching === 0
          ? <p className="ui-field-error" role="alert">Aucun spot pour ce choix : il faut au moins une situation, une position qui la joue et une profondeur.</p>
          : <p className="t-3" style={{ marginRight: 'auto' }}>{matching} spot{matching > 1 ? 's' : ''} dans la série</p>}
        <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={onClose}>Annuler</button>
        <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" disabled={matching === 0} onClick={() => onApply(draft)}>Lancer la série</button>
      </div>
    </section>
  )
}

export default function RangesTool({ backHref = '/trainer' }: { backHref?: string }) {
  const [tab, setTab] = useState<Tab>('drill')
  const [settings, setSettings] = useState<SettingsValue>({ kinds: ['open'], positions: [...SEATS], stacks: [...DEPTHS], count: 20 })
  const [spots, setSpots] = useState<Spot[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [series, setSeries] = useState(0)
  const [customMap, setCustomMap] = useState<RangeMap>({})
  const [banner, setBanner] = useState<{ name: string; map: RangeMap } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const errorTimer = useRef<number | null>(null)

  const onError = useCallback((message: string) => {
    setError(message)
    if (errorTimer.current !== null) window.clearTimeout(errorTimer.current)
    errorTimer.current = window.setTimeout(() => setError(null), 4000)
  }, [])
  const onOpenSettings = useCallback(() => setShowSettings(true), [])
  const updateMap = useCallback((update: (previous: RangeMap) => RangeMap) => setCustomMap(update), [])
  const filter = useMemo(() => ({ kinds: settings.kinds, heroes: settings.positions, depths: settings.stacks }), [settings])

  // Les spots arrivent dans un fichier à part, chargé une fois : le drill et l'explorateur le partagent.
  useEffect(() => {
    let alive = true
    loadSpots().then((list) => { if (alive) setSpots(list) }).catch(() => { if (alive) setLoadFailed(true) })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    const encoded = new URLSearchParams(window.location.search).get('share')
    if (!encoded) return
    try {
      const data = decodeShare(encoded) as { name?: unknown; comboMap?: unknown }
      // eslint-disable-next-line react-hooks/set-state-in-effect -- l'adresse n'est lisible que dans le navigateur
      setBanner({ name: typeof data.name === 'string' ? data.name.slice(0, 60) : 'Range partagée', map: sanitizeRange(data.comboMap) })
      window.history.replaceState({}, '', window.location.pathname)
    } catch {
      onError('Ce lien de range est illisible.')
    }
  }, [onError])

  const playing = tab === 'drill'

  return (
    <div className="tr">
      <ToolBar
        backHref={backHref}
        title="Ranges"
        actions={playing ? (
          <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" aria-expanded={showSettings} onClick={() => setShowSettings((value) => !value)}>
            <SlidersHorizontal size={14} aria-hidden="true" /> Réglages
          </button>
        ) : undefined}
      >
        <div className="ui-seg" role="group" aria-label="Mode">
          {TABS.map(({ id, label }) => <button key={id} type="button" className="ui-seg-item" aria-pressed={tab === id} onClick={() => { setTab(id); setShowSettings(false) }}>{label}</button>)}
        </div>
      </ToolBar>

      {banner && (
        <div className="tr-banner">
          <p><span className="t-3">Range partagée</span> <b>{banner.name}</b></p>
          <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={() => { setCustomMap(banner.map); setTab('custom'); setBanner(null) }}>Importer</button>
          <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setBanner(null)}>Ignorer</button>
        </div>
      )}

      {showSettings && playing && spots && (
        <Settings value={settings} spots={spots} onClose={() => setShowSettings(false)} onApply={(next) => { setSettings(next); setSeries((value) => value + 1); setShowSettings(false) }} />
      )}

      {tab !== 'custom' && !spots && (
        <div className="tr-main">
          {loadFailed
            ? <p className="ui-field-error" role="alert">Les ranges n’ont pas pu être chargées. Recharge la page.</p>
            : <p className="t-2" aria-live="polite">Chargement des ranges…</p>}
        </div>
      )}
      {playing && spots && <SpotDrill key={`${tab}-${series}`} spots={spots} filter={filter} count={settings.count} onOpenSettings={onOpenSettings} onError={onError} />}
      {tab === 'explore' && spots && <Explorer spots={spots} />}
      {tab === 'custom' && <CustomRange map={customMap} setMap={updateMap} onError={onError} />}

      {error && <div className="tr-toast" role="alert">{error}</div>}
    </div>
  )
}

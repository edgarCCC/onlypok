'use client'
import { useState, useMemo, useEffect, useCallback, useRef, Suspense } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useUser } from '@/hooks/useUser'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Upload, Plus, Trash2, ZoomIn, ZoomOut, Video, Check, CalendarCheck, Zap, Minus, Loader2 } from 'lucide-react'
import PublishOverlay from '@/components/PublishOverlay'
import { HIGHLIGHTS_COACHING, HIGHLIGHTS_FORMATION, HIGHLIGHTS_VIDEO } from '@/lib/highlights'
import SelectInput from '@/components/ui/SelectInput'
import NumberStepper from '@/components/ui/NumberStepper'
import VideoUrlCheck from '@/components/formations/VideoUrlCheck'
import { videoLinkColumns, writeLessonVideo, syncFormationVideo, isVideoLinkRefused, VIDEO_LINK_REQUIRED } from '@/lib/video-columns'
import { COACHING_FEE_PCT, CONTENT_FEE_PCT } from '@/lib/constants'
import { coachingPrice, contentNet, formatPrice } from '@/lib/fees'
import { PACK_MAX_HOURS } from '@/lib/coaching-packs'

const CREAM  = 'var(--text)'
const SILVER = 'var(--text-2)'

const TABS = [
  { id: 'formation', label: 'Formation', color: 'var(--brand)', desc: 'Chapitres & leçons structurés' },
  { id: 'video',     label: 'Vidéo',     color: 'var(--brand)', desc: 'Vidéo standalone accessible' },
  { id: 'coaching',  label: 'Coaching',  color: 'var(--brand)', desc: 'Session coaching avec packs' },
]

const VARIANTS = ['MTT', 'NLH', 'Cash', 'Expresso', 'PLO', 'SNG', 'Heads-Up', 'PKO', 'Autre']
const LEVELS_BASE = [{ value:'Débutant', label:'Débutant' }, { value:'Intermédiaire', label:'Intermédiaire' }, { value:'Avancé', label:'Avancé' }]
const LEVELS_BY_VARIANT: Record<string, { value: string; label: string }[]> = {
  MTT:      [{ value:'Débutant', label:'Débutant — ABI ≤ 5€' }, { value:'Intermédiaire', label:'Intermédiaire — ABI 5–20€' }, { value:'Avancé', label:'Avancé — ABI > 20€' }],
  NLH:      [{ value:'Débutant', label:'Débutant — NL2–NL10' }, { value:'Intermédiaire', label:'Intermédiaire — NL25–NL100' }, { value:'Avancé', label:'Avancé — NL200+' }],
  Cash:     [{ value:'Débutant', label:'Débutant — NL2 à NL10' }, { value:'Intermédiaire', label:'Intermédiaire — NL25–NL100' }, { value:'Avancé', label:'Avancé — NL200+' }],
  Expresso: [{ value:'Débutant', label:'Débutant — ABI ≤ 5€' }, { value:'Intermédiaire', label:'Intermédiaire — ABI 5–20€' }, { value:'Avancé', label:'Avancé — ABI > 20€' }],
  PLO:      [{ value:'Débutant', label:'Débutant — PLO25–PLO50' }, { value:'Intermédiaire', label:'Intermédiaire — PLO100–PLO200' }, { value:'Avancé', label:'Avancé — PLO500+' }],
  SNG:      LEVELS_BASE,
  'Heads-Up': LEVELS_BASE,
  PKO:      [{ value:'Débutant', label:'Débutant — ABI ≤ 5€' }, { value:'Intermédiaire', label:'Intermédiaire — ABI 5–20€' }, { value:'Avancé', label:'Avancé — ABI > 20€' }],
  Autre:    LEVELS_BASE,
}

/* Ce que le coach touche sur une formation ou une vidéo : les frais sont déduits du prix public. */
function ContentNetNote({ price }: { price: number }) {
  if (!(price > 0)) return null
  return <p style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 6, lineHeight: 1.5 }}>Tu touches <strong style={{ color: 'var(--text-1)' }}>{formatPrice(contentNet(price))}</strong> par vente, {CONTENT_FEE_PCT} % de frais déduits.</p>
}

const inputStyle = { width: '100%', background: 'color-mix(in srgb, var(--overlay) 4%, transparent)', border: '1px solid color-mix(in srgb, var(--overlay) 8%, transparent)', borderRadius: 10, padding: '11px 16px', color: CREAM, fontSize: 14, outline: 'none', fontFamily: 'inherit' }

type Pkg     = { id: string; name: string; sessions: number; price: string; desc: string }
type Lesson  = { title: string, video_url: string, is_free: boolean }
type Chapter = { title: string; lessons: Lesson[] }

const CARD_BG  = 'color-mix(in srgb, var(--brand) 3%, transparent)'
const CARD_BD  = 'color-mix(in srgb, var(--brand) 8%, transparent)'
const VIOLET   = 'var(--brand)'

export default function NewFormationPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: 'var(--bg)' }} />}>
      <NewFormationInner />
    </Suspense>
  )
}

function NewFormationInner() {
  const supabase     = useMemo(() => createClient(), [])
  const { user }     = useUser()
  const router       = useRouter()
  const searchParams = useSearchParams()
  const initTab      = (searchParams.get('type') as 'formation'|'video'|'coaching') ?? 'formation'

  const [tab, setTab]             = useState<'formation'|'video'|'coaching'>(initTab)
  const [title, setTitle]         = useState('')
  const [desc, setDesc]           = useState('')
  const [shortDesc, setShortDesc] = useState('')
  const [price, setPrice]         = useState(0)
  const [level, setLevel]         = useState('Débutant')
  const [variant, setVariant]     = useState('MTT')
  const [videoUrl, setVideoUrl]   = useState('')
  const [calUrl, setCalUrl]       = useState('')
  const [miniature, setMiniature] = useState<File|null>(null)
  const [thumbPreview, setThumbPreview] = useState('')
  const [loading, setLoading]     = useState(false)
  const [error, setError]         = useState('')
  const [publishOnCreate, setPublishOnCreate] = useState(false)
  const [showCalTuto, setShowCalTuto]         = useState(false)
  const [showOverlay, setShowOverlay]         = useState(false)
  const [createdTitle, setCreatedTitle]       = useState('')
  const [isDirty, setIsDirty]                 = useState(false)
  const [showLeaveModal, setShowLeaveModal]   = useState(false)
  const [pendingHref, setPendingHref]         = useState('')

  // Chapitres — Chapitre 1 déjà créé et débloqué
  const [chapters, setChapters] = useState<Chapter[]>([{ title: 'Chapitre 1', lessons: [{ title: '', video_url: '', is_free: true }] }])

  // Crop miniature
  const [cropMode, setCropMode]   = useState(false)
  const [zoom, setZoom]           = useState(1)
  const [position, setPosition]   = useState({ x: 50, y: 50 })
  const [dragging, setDragging]   = useState(false)
  const dragStart                 = useRef({ x: 0, y: 0, px: 50, py: 50 })

  const markDirty = useCallback(() => setIsDirty(true), [])

  // Coaching offer
  const [coachingMode, setCoachingMode] = useState<'auto' | 'manual' | null>('manual')
  const [hourlyRate,   setHourlyRate]   = useState('80')
  const [packages,     setPackages]     = useState<Pkg[]>([
    { id: '1', name: 'Starter',     sessions: 1,  price: '80',  desc: "1 session d'1h pour démarrer" },
    { id: '2', name: 'Progression', sessions: 5,  price: '350', desc: '5 sessions pour progresser vite' },
    { id: '3', name: 'Elite',       sessions: 10, price: '600', desc: '10 sessions — engagement total' },
  ])

  // Pre-fill coaching offer from profile
  useEffect(() => {
    if (!user) return
    supabase.from('profiles').select('coaching_mode, hourly_rate, coaching_packages, cal_url').eq('id', user.id).single()
      .then(({ data: p }: { data: any }) => {
        if (!p) return
        if (p.coaching_mode)      setCoachingMode(p.coaching_mode)
        if (p.hourly_rate)        setHourlyRate(String(p.hourly_rate))
        if (p.coaching_packages?.length) setPackages(p.coaching_packages)
        if (p.cal_url)            setCalUrl(p.cal_url)
      })
  }, [user, supabase])

  const [highlights, setHighlights] = useState<string[]>([])

  // Photos complémentaires (coaching only)
  const [galleryFiles,    setGalleryFiles]    = useState<{ file: File; preview: string }[]>([])
  const [galleryUploading, setGalleryUploading] = useState(false)
  const galleryInputRef = useRef<HTMLInputElement>(null)

  const activeTab = TABS.find(t => t.id === tab)!

  const canSubmit = useMemo(() => {
    if (!title.trim() || !desc.trim()) return false
    if (tab === 'video' && !videoUrl.trim()) return false
    if (tab === 'formation' && !chapters.some(ch => ch.lessons.some(l => l.title.trim()))) return false
    return true
  }, [title, desc, videoUrl, tab, chapters])

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirty) { e.preventDefault(); e.returnValue = '' }
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [isDirty])

  const handleThumb = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setMiniature(file)
    setThumbPreview(URL.createObjectURL(file))
    setCropMode(true)
    setZoom(1)
    setPosition({ x: 50, y: 50 })
    markDirty()
  }

  const uploadMiniature = async (): Promise<string|null> => {
    if (!miniature || !user) return null
    const ext  = miniature.name.split('.').pop()
    const path = `${user.id}/${Date.now()}.${ext}`
    const { error: upErr } = await supabase.storage.from('formations-thumbnails').upload(path, miniature, { upsert: true })
    if (upErr) { setError('Erreur upload : ' + upErr.message); return null }
    const { data } = supabase.storage.from('formations-thumbnails').getPublicUrl(path)
    return data.publicUrl
  }

  const uploadGallery = async (formationId: string): Promise<string[]> => {
    if (!user || galleryFiles.length === 0) return []
    setGalleryUploading(true)
    const urls: string[] = []
    for (const { file } of galleryFiles) {
      const ext  = file.name.split('.').pop()
      const path = `${user.id}/gallery/${formationId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`
      const { error: upErr } = await supabase.storage.from('formations-thumbnails').upload(path, file, { upsert: true })
      if (!upErr) {
        const { data } = supabase.storage.from('formations-thumbnails').getPublicUrl(path)
        urls.push(data.publicUrl)
      }
    }
    setGalleryUploading(false)
    return urls
  }

  const doInsert = async (published: boolean) => {
    if (!user || !title.trim()) return null
    if (!desc.trim()) { setError('La description est requise'); return null }
    if (tab === 'video' && !videoUrl.trim()) { setError("L'URL de la vidéo est requise"); return null }
    /* Contenu payant : lien YouTube ou Vimeo obligatoire (fichier direct ou lien
       non reconnu tolérés seulement pour du gratuit). Vérifié avant toute écriture. */
    if (tab === 'video' && isVideoLinkRefused(videoUrl, price > 0)) { setError(VIDEO_LINK_REQUIRED); return null }
    if (tab === 'formation' && price > 0) {
      const refused = chapters
        .flatMap((c, ci) => c.lessons.map((l, li) => ({ l, ci, li })))
        .find(({ l }) => l.title.trim() && !l.is_free && isVideoLinkRefused(l.video_url, true))
      if (refused) { setError(`Leçon ${refused.li + 1} (ch.${refused.ci + 1}) : ${VIDEO_LINK_REQUIRED}`); return null }
    }
    const thumbnail_url = miniature ? await uploadMiniature() : null
    if (miniature && !thumbnail_url) return null

    const payload: any = {
      coach_id: user.id, title, description: desc, short_desc: shortDesc,
      price: Number(price), level, variant, thumbnail_url,
      published, content_type: tab, duration_minutes: 0,
      modules_count: tab === 'formation' ? chapters.length : 0,
      thumbnail_crop: { zoom, x: position.x, y: position.y },
    }
    if (tab === 'video')    payload.video_url = videoUrl || null
    if (tab === 'coaching') {
      payload.coaching_packs = packages.map(pkg => ({
        label: pkg.name,
        hours: pkg.sessions,
        price: Number(pkg.price),
        desc:  pkg.desc,
      }))
      payload.cal_url = calUrl || null
    }
    if (highlights.length > 0) payload.highlights = highlights

    const { data, error: err } = await supabase.from('formations').insert(payload).select().single()
    if (err) {
      if (err.message.includes('formations_variant_check') || err.code === '23514') {
        setError("Variant non supporté par la base de données. Un admin doit exécuter la migration /api/migrate/fix-variant-constraint.")
      } else {
        setError('Erreur formation : ' + err.message)
      }
      return null
    }

    /* Miroir protégé du lien vidéo (formation_videos, V1) : non bloquant tant
       que V2 n'a pas basculé les lectures élève dessus. */
    if (tab === 'video' && data) await syncFormationVideo(supabase, data.id, videoUrl)

    // Upload gallery photos for coaching
    if (tab === 'coaching' && data && galleryFiles.length > 0) {
      const gallery_urls = await uploadGallery(data.id)
      if (gallery_urls.length > 0) {
        await supabase.from('formations').update({ gallery_urls }).eq('id', data.id)
      }
    }

    // Persist coaching offer settings to profile
    if (tab === 'coaching' && data) {
      await supabase.from('profiles').update({
        coaching_mode:     coachingMode,
        hourly_rate:       Number(hourlyRate) || null,
        coaching_packages: packages,
      }).eq('id', user.id)
    }

    /* Insérer chapitres + leçons en attendant chaque réponse */
    if (tab === 'formation' && data) {
      for (let ci = 0; ci < chapters.length; ci++) {
        const ch = chapters[ci]
        const { data: chData, error: chErr } = await supabase.from('formation_chapters').insert({
          formation_id: data.id,
          title: ch.title.trim() || `Chapitre ${ci + 1}`,
          order_index: ci,
        }).select().single()
        if (chErr) { setError(`Chapitre ${ci + 1} : ${chErr.message}`); return null }
        if (!chData) { setError(`Chapitre ${ci + 1} : données manquantes`); return null }

        for (let li = 0; li < ch.lessons.length; li++) {
          const l = ch.lessons[li]
          if (!l.title.trim()) continue
          const { error: lErr } = await writeLessonVideo({
            chapter_id: chData.id,
            formation_id: data.id,
            title: l.title,
            video_url: l.video_url || null,
            ...videoLinkColumns(l.video_url),
            is_free: l.is_free,
            order_index: li,
          }, row => supabase.from('formation_lessons').insert(row))
          if (lErr) { setError(`Leçon ${li + 1} (ch.${ci + 1}) : ${lErr.message}`); return null }
        }
      }
    }
    return data
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    const data = await doInsert(false)
    setLoading(false)
    if (!data) return
    router.push(`/coach/formations/${data.id}`)
  }

  const handlePublish = async () => {
    if (!canSubmit || loading) return
    setLoading(true)
    setError('')
    setIsDirty(false)
    /* Tout insérer D'ABORD, overlay seulement après succès */
    const data = await doInsert(true)
    setLoading(false)
    if (!data) return
    setCreatedTitle(title)
    setShowOverlay(true)
  }

  // Chapters helpers
  const addChapter = () => setChapters(p => [...p, { title: `Chapitre ${p.length + 1}`, lessons: [{ title: '', video_url: '', is_free: false }] }])
  const updateChapterTitle = (ci: number, val: string) => setChapters(p => p.map((c, i) => i === ci ? { ...c, title: val } : c))
  const addLesson  = (ci: number) => setChapters(p => p.map((c, i) => i === ci ? { ...c, lessons: [...c.lessons, { title: '', video_url: '', is_free: false }] } : c))
  const removeLesson = (ci: number, li: number) => setChapters(p => p.map((c, i) => i === ci ? { ...c, lessons: c.lessons.filter((_, j) => j !== li) } : c))
  const updateLesson = (ci: number, li: number, key: keyof Lesson, val: any) =>
    setChapters(p => p.map((c, i) => i === ci ? { ...c, lessons: c.lessons.map((l, j) => j === li ? { ...l, [key]: val } : l) } : c))
  const removeChapter = (ci: number) => { if (chapters.length > 1) setChapters(p => p.filter((_, i) => i !== ci)) }

  // Drag crop
  const handleMouseDown = (e: React.MouseEvent) => { setDragging(true); dragStart.current = { x: e.clientX, y: e.clientY, px: position.x, py: position.y } }
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return
    const dx = (e.clientX - dragStart.current.x) / 4
    const dy = (e.clientY - dragStart.current.y) / 4
    setPosition({ x: Math.min(100, Math.max(0, dragStart.current.px - dx)), y: Math.min(100, Math.max(0, dragStart.current.py - dy)) })
  }

  const goBack = () => { if (isDirty) { setPendingHref('/coach/formations'); setShowLeaveModal(true) } else router.push('/coach/formations') }

  return (
    <>
      {showLeaveModal && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 999, background: 'var(--bg)', backdropFilter: 'blur(12px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'var(--bg)', border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', borderRadius: 20, padding: '36px 40px', maxWidth: 420, width: '90%', textAlign: 'center' }}>
            <div style={{ width: 48, height: 48, borderRadius: '50%', background: 'color-mix(in srgb, var(--brand) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px' }}>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M10 6v5M10 14h.01" stroke={CREAM} strokeWidth="1.5" strokeLinecap="round"/><circle cx="10" cy="10" r="8.5" stroke={CREAM} strokeWidth="1.5"/></svg>
            </div>
            <h3 style={{ fontSize: 17, fontWeight: 800, color: CREAM, marginBottom: 10 }}>Quitter sans sauvegarder ?</h3>
            <p style={{ fontSize: 14, color: SILVER, lineHeight: 1.6, marginBottom: 28 }}>Tu as des modifications non sauvegardées.</p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button onClick={async () => { setShowLeaveModal(false); setPublishOnCreate(false); const d = await doInsert(false); if (d) router.push('/coach/formations') }} style={{ padding: '12px', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--brand) 15%, transparent)', background: 'color-mix(in srgb, var(--brand) 6%, transparent)', color: CREAM, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Sauvegarder en brouillon</button>
              <button onClick={() => { setShowLeaveModal(false); setIsDirty(false); router.push(pendingHref) }} style={{ padding: '12px', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--error) 20%, transparent)', background: 'transparent', color: 'color-mix(in srgb, var(--error) 70%, transparent)', fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>Ne pas enregistrer</button>
              <button onClick={() => setShowLeaveModal(false)} style={{ padding: '10px', borderRadius: 10, border: 'none', background: 'transparent', color: SILVER, fontSize: 13, cursor: 'pointer' }}>Continuer l'édition</button>
            </div>
          </div>
        </div>
      )}
      {showOverlay && <PublishOverlay type={tab} title={createdTitle} onDone={() => router.push('/coach/formations')} />}

      <div style={{ minHeight: '100vh', background: 'var(--bg)', color: CREAM, position: 'relative', overflow: 'hidden' }}>

        <style>{`
          @media (max-width: 700px) {
            .cnew-container { padding: 24px 16px !important; }
            .cnew-3col { grid-template-columns: 1fr !important; }
            .cnew-lesson-row { flex-wrap: wrap !important; }
            .cnew-highlights { grid-template-columns: 1fr !important; }
          }
          @media (max-width: 560px) {
            .cnew-2col { grid-template-columns: 1fr !important; }
            .cnew-gallery { grid-template-columns: 1fr 1fr !important; }
            .cnew-mode-row { flex-direction: column !important; }
          }
        `}</style>
        <div className="cnew-container" style={{ position: 'relative', zIndex: 1, maxWidth: 900, margin: '0 auto', padding: '40px' }}>
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 36 }}>
            <button type="button" onClick={goBack} style={{ width: 36, height: 36, borderRadius: 9, border: '1px solid color-mix(in srgb, var(--brand) 10%, transparent)', background: 'transparent', color: SILVER, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
              <ArrowLeft size={16} />
            </button>
            <div>
              <h1 style={{ fontSize: 32, fontWeight: 600, color: CREAM, letterSpacing: '-0.5px', fontFamily: 'var(--font-syne,sans-serif)' }}>Nouveau contenu</h1>
              <p style={{ fontSize: 13, color: SILVER, marginTop: 2 }}>{activeTab.desc}</p>
            </div>
          </div>

          {/* Tabs */}
          <div style={{ display: 'inline-flex', background: 'color-mix(in srgb, var(--brand) 4%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', borderRadius: 16, padding: 4, gap: 2, marginBottom: 36 }}>
            {TABS.map(t => {
              const active = tab === t.id
              return (
                <button key={t.id} onClick={() => { setTab(t.id as any); setHighlights([]) }} style={{ padding: '8px 28px', borderRadius: 12, border: 'none', background: active ? 'var(--brand)' : 'transparent', color: active ? 'var(--on-brand)' : SILVER, fontSize: 13, fontWeight: active ? 700 : 400, cursor: 'pointer', transition: 'all 0.2s', boxShadow: active ? 'none' : 'none' }}>
                  {t.label}
                </button>
              )
            })}
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

            {/* ══ FORMATION ══ */}
            {tab === 'formation' && (
              <>
                {/* Miniature avec recadrage */}
                <Section title="Miniature">
                  <MiniatureEditor
                  preview={thumbPreview}
                  zoom={zoom}
                  position={position}
                  dragging={dragging}
                  onThumb={handleThumb}
                  onZoom={setZoom}
                  onMouseDown={handleMouseDown}
                  onMouseMove={handleMouseMove}
                  onMouseUp={() => setDragging(false)}
                />
                </Section>

                <Section title="Informations">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <Field label="Titre *"><input value={title} onChange={e => { setTitle(e.target.value); markDirty() }} required placeholder="Ex : Maîtriser le MTT en 8 semaines" style={inputStyle} /></Field>
                    <Field label="Accroche"><input value={shortDesc} onChange={e => { setShortDesc(e.target.value); markDirty() }} placeholder="Visible sur la card — 1 ligne max" style={inputStyle} /></Field>
                    <Field label="Description complète"><textarea value={desc} onChange={e => { setDesc(e.target.value); markDirty() }} placeholder="Objectifs, programme, prérequis…" rows={4} style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.6 }} /></Field>
                  </div>
                </Section>

                <Section title="Tarification & options">
                  <div className="cnew-3col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
                    <Field label="Prix (€)"><NumberStepper value={price} onChange={setPrice} min={0} max={9999} step={5} suffix="€" /><ContentNetNote price={price} /></Field>
                    <Field label="Variante">
                      <SelectInput value={variant} onChange={v => { setVariant(v); setLevel('Débutant') }}
                        options={VARIANTS.map(v => ({ value: v, label: v }))} />
                    </Field>
                    <Field label="Niveau">
                      <SelectInput value={level} onChange={setLevel}
                        options={(LEVELS_BY_VARIANT[variant] ?? LEVELS_BY_VARIANT.Autre).map(l => ({ value: l.value, label: l.label }))} />
                    </Field>
                  </div>
                </Section>

                {/* Chapitres & leçons */}
                <Section title="Chapitres & leçons">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {chapters.map((chapter, ci) => (
                      <div key={ci} style={{ background: 'color-mix(in srgb, var(--brand) 2%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', borderRadius: 12, overflow: 'hidden' }}>
                        {/* Header chapitre */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', borderBottom: '1px solid color-mix(in srgb, var(--brand) 6%, transparent)', background: 'color-mix(in srgb, var(--brand) 3%, transparent)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div style={{ width: 26, height: 26, borderRadius: 7, background: `color-mix(in srgb, ${activeTab.color} 13%, transparent)`, border: `1px solid color-mix(in srgb, ${activeTab.color} 25%, transparent)`, color: activeTab.color, fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{ci + 1}</div>
                            <input
                              value={chapter.title}
                              onChange={e => updateChapterTitle(ci, e.target.value)}
                              placeholder={`Chapitre ${ci + 1}`}
                              style={{ background: 'transparent', border: 'none', outline: 'none', color: CREAM, fontSize: 14, fontWeight: 700, fontFamily: 'inherit', width: 180, padding: 0 }}
                            />
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            {ci === 0 && <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 99, background: 'color-mix(in srgb, var(--brand) 15%, transparent)', color: 'var(--brand)', fontWeight: 700 }}>Accès gratuit</span>}
                            {chapters.length > 1 && (
                              <button type="button" onClick={() => removeChapter(ci)} style={{ width: 26, height: 26, borderRadius: 6, border: '1px solid color-mix(in srgb, var(--error) 20%, transparent)', background: 'transparent', color: 'color-mix(in srgb, var(--error) 50%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                                <Trash2 size={11} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Leçons */}
                        <div style={{ padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                          {chapter.lessons.map((lesson, li) => (
                            <div key={li}>
                            <div className="cnew-lesson-row" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <Video size={13} color={SILVER} style={{ flexShrink: 0, opacity: 0.5 }} />
                              <input
                                value={lesson.title}
                                onChange={e => { updateLesson(ci, li, 'title', e.target.value); markDirty() }}
                                placeholder={`Titre de la leçon ${li + 1}`}
                                style={{ ...inputStyle, flex: 1, padding: '8px 12px', fontSize: 13 }}
                              />
                              <input
                                value={lesson.video_url}
                                onChange={e => updateLesson(ci, li, 'video_url', e.target.value)}
                                placeholder="URL YouTube / Vimeo"
                                style={{ ...inputStyle, flex: 1, padding: '8px 12px', fontSize: 13 }}
                              />
                              <button type="button" onClick={() => updateLesson(ci, li, 'is_free', !lesson.is_free)} style={{ fontSize: 10, fontWeight: 700, padding: '4px 10px', borderRadius: 99, border: `1px solid ${lesson.is_free ? 'color-mix(in srgb, var(--brand) 40%, transparent)' : 'color-mix(in srgb, var(--brand) 10%, transparent)'}`, background: lesson.is_free ? 'color-mix(in srgb, var(--brand) 10%, transparent)' : 'transparent', color: lesson.is_free ? 'var(--brand)' : SILVER, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
                                {lesson.is_free ? 'Gratuit' : 'Premium'}
                              </button>
                              {chapter.lessons.length > 1 && (
                                <button type="button" onClick={() => removeLesson(ci, li)} style={{ width: 26, height: 26, borderRadius: 6, border: 'none', background: 'transparent', color: 'color-mix(in srgb, var(--error) 40%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}>
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>
                            {lesson.video_url.trim() && <div style={{ paddingLeft: 23 }}><VideoUrlCheck url={lesson.video_url} isPaid={!lesson.is_free && price > 0} /></div>}
                            </div>
                          ))}
                          <button type="button" onClick={() => addLesson(ci)} style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: SILVER, background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', transition: 'color 0.15s' }}
                            onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.color = CREAM}
                            onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.color = SILVER}>
                            <Plus size={12} /> Ajouter une leçon
                          </button>
                        </div>
                      </div>
                    ))}

                    <button type="button" onClick={addChapter} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '11px 16px', borderRadius: 10, border: '1px dashed color-mix(in srgb, var(--brand) 8%, transparent)', background: 'transparent', color: SILVER, fontSize: 13, cursor: 'pointer', transition: 'color 0.15s' }}
                      onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.color = CREAM}
                      onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.color = SILVER}>
                      <Plus size={14} /> Ajouter un chapitre
                    </button>
                  </div>
                </Section>
              </>
            )}

            {/* ══ VIDEO ══ */}
            {tab === 'video' && (
              <>
                <Section title="Miniature">
                <MiniatureEditor preview={thumbPreview} zoom={zoom} position={position} dragging={dragging} onThumb={handleThumb} onZoom={setZoom} onMouseDown={handleMouseDown} onMouseMove={handleMouseMove} onMouseUp={() => setDragging(false)} />
                </Section>
                <Section title="Informations">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <Field label="Titre *"><input value={title} onChange={e => { setTitle(e.target.value); markDirty() }} required placeholder="Ex : Analyse session MTT — Final Table" style={inputStyle} /></Field>
                    <Field label="Description"><textarea value={desc} onChange={e => { setDesc(e.target.value); markDirty() }} placeholder="De quoi parle cette vidéo ?" rows={4} style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.6 }} /></Field>
                    <Field label="URL de la vidéo"><input value={videoUrl} onChange={e => setVideoUrl(e.target.value)} placeholder="https://youtube.com/watch?v=..." style={inputStyle} /><VideoUrlCheck url={videoUrl} isPaid={price > 0} /></Field>
                  </div>
                </Section>
                <Section title="Options">
                  <div className="cnew-3col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
                    <Field label="Prix (€)"><NumberStepper value={price} onChange={setPrice} min={0} max={9999} step={5} suffix="€" /><ContentNetNote price={price} /></Field>
                    <Field label="Variante">
                      <SelectInput value={variant} onChange={v => { setVariant(v); setLevel('Débutant') }}
                        options={VARIANTS.map(v => ({ value: v, label: v }))} />
                    </Field>
                    <Field label="Niveau">
                      <SelectInput value={level} onChange={setLevel}
                        options={(LEVELS_BY_VARIANT[variant] ?? LEVELS_BY_VARIANT.Autre).map(l => ({ value: l.value, label: l.label }))} />
                    </Field>
                  </div>
                </Section>
              </>
            )}

            {/* ══ COACHING ══ */}
            {tab === 'coaching' && (
              <>
                <Section title="Présentation">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <Field label="Titre de l'offre *"><input value={title} onChange={e => { setTitle(e.target.value); markDirty() }} required placeholder="Ex : Coaching MTT — Du fish au final table" style={inputStyle} /></Field>
                    <Field label="Description"><textarea value={desc} onChange={e => { setDesc(e.target.value); markDirty() }} placeholder="Méthode, approche, ce que l'élève va apprendre…" rows={5} style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.6 }} /></Field>
                    <div className="cnew-2col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                      <Field label="Variante principale">
                        <SelectInput value={variant} onChange={v => { setVariant(v); setLevel('Débutant') }}
                          options={VARIANTS.map(v => ({ value: v, label: v }))} />
                      </Field>
                      <Field label="Niveau ciblé">
                        <SelectInput value={level} onChange={setLevel}
                          options={(LEVELS_BY_VARIANT[variant] ?? LEVELS_BY_VARIANT.Autre).map(l => ({ value: l.value, label: l.label }))} />
                      </Field>
                    </div>
                  </div>
                </Section>

                <Section title="Photos complémentaires" subtitle="Jusqu'à 4 photos visibles sur ta page de vente (sessions, résultats, méthode…)">
                  <input ref={galleryInputRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
                    onChange={e => {
                      const files = Array.from(e.target.files ?? []).slice(0, 4 - galleryFiles.length)
                      const items = files.map(f => ({ file: f, preview: URL.createObjectURL(f) }))
                      setGalleryFiles(prev => [...prev, ...items].slice(0, 4))
                      e.target.value = ''
                    }} />
                  <div className="cnew-gallery" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
                    {galleryFiles.map((g, i) => (
                      <div key={i} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', aspectRatio: '1', background: 'var(--bg)' }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={g.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        <button type="button" onClick={() => setGalleryFiles(prev => prev.filter((_, j) => j !== i))}
                          style={{ position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: '50%', background: 'rgba(0,0,0,0.7)', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--on-scrim)', fontSize: 14 }}>
                          ×
                        </button>
                      </div>
                    ))}
                    {galleryFiles.length < 4 && (
                      <button type="button" onClick={() => galleryInputRef.current?.click()}
                        style={{ aspectRatio: '1', borderRadius: 10, border: '2px dashed color-mix(in srgb, var(--brand) 10%, transparent)', background: 'color-mix(in srgb, var(--brand) 2%, transparent)', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, color: SILVER, transition: 'border-color 0.2s' }}
                        onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.borderColor = 'color-mix(in srgb, var(--brand) 30%, transparent)'}
                        onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.borderColor = 'color-mix(in srgb, var(--brand) 10%, transparent)'}>
                        <Upload size={18} />
                        <span style={{ fontSize: 11 }}>Ajouter</span>
                      </button>
                    )}
                  </div>
                </Section>

                <Section title="Offre coaching" subtitle="Tarif, mode de réservation, forfaits multi-sessions">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

                    {/* Mode de réservation */}
                    <Field label="Mode de réservation">
                      <div className="cnew-mode-row" style={{ display: 'flex', gap: 10 }}>
                        {([
                          { v: 'manual' as const, Icon: CalendarCheck, label: 'Validation manuelle', badge: 'Recommandé' as string | undefined },
                          { v: 'auto'   as const, Icon: Zap,           label: 'Acceptation directe', badge: undefined },
                        ]).map(({ v, Icon, label, badge }) => (
                          <button key={v} type="button" onClick={() => setCoachingMode(v)}
                            style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderRadius: 12, border: `1.5px solid ${coachingMode === v ? VIOLET : CARD_BD}`, background: coachingMode === v ? 'color-mix(in srgb, var(--brand) 12%, transparent)' : CARD_BG, cursor: 'pointer', transition: 'all 0.2s', textAlign: 'left' }}>
                            <Icon size={18} color={coachingMode === v ? 'var(--brand)' : SILVER} />
                            <div>
                              <div style={{ fontSize: 13, fontWeight: 700, color: coachingMode === v ? CREAM : SILVER }}>{label}</div>
                              {badge && <span style={{ fontSize: 9, fontWeight: 700, color: 'var(--gain)', letterSpacing: '0.05em' }}>{badge}</span>}
                            </div>
                          </button>
                        ))}
                      </div>
                    </Field>

                    {/* Tarif horaire */}
                    <Field label="Tarif horaire (€/h)">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 20, color: SILVER, fontWeight: 300 }}>€</span>
                        <input type="number" min="0" max="9999" value={hourlyRate} onChange={e => setHourlyRate(e.target.value)}
                          style={{ ...inputStyle, fontSize: 24, fontWeight: 600, textAlign: 'center', padding: '10px', width: '100%' }} />
                        <span style={{ fontSize: 13, color: SILVER }}>/h</span>
                      </div>
                      {Number(hourlyRate) > 0 && (
                        <p style={{ fontSize: 11, color: SILVER, marginTop: 6 }}>
                          Tu touches ton tarif en entier. L’élève paie <strong style={{ color: CREAM }}>{formatPrice(coachingPrice(Number(hourlyRate)))}</strong>, frais de {COACHING_FEE_PCT} % compris.
                        </p>
                      )}
                    </Field>

                    {/* Forfaits multi-sessions */}
                    <Field label="Forfaits multi-sessions">
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {packages.map((pkg, i) => (
                          <div key={pkg.id} style={{ background: CARD_BG, border: `1px solid ${CARD_BD}`, borderRadius: 12, padding: '16px' }}>
                            <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
                              <input value={pkg.name}
                                onChange={e => setPackages(ps => ps.map((p, j) => j === i ? { ...p, name: e.target.value } : p))}
                                placeholder="Nom du forfait (ex : Pack Starter)"
                                style={inputStyle} />
                              <button type="button" onClick={() => setPackages(ps => ps.filter((_, j) => j !== i))}
                                style={{ padding: '0 12px', borderRadius: 8, border: 'none', background: 'color-mix(in srgb, var(--error) 8%, transparent)', color: 'var(--error)', cursor: 'pointer', flexShrink: 0 }}>
                                <Trash2 size={13} />
                              </button>
                            </div>
                            <div className="cnew-2col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                              <div>
                                <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-3)', letterSpacing: '0.08em', textTransform: 'uppercase' as const, display: 'block', marginBottom: 8 }}>Sessions</label>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 4 }}>
                                  <OfferStepper onClick={() => setPackages(ps => ps.map((p, j) => j === i ? { ...p, sessions: Math.max(1, p.sessions - 1) } : p))}><Minus size={12} /></OfferStepper>
                                  <span style={{ fontSize: 20, fontWeight: 800, color: CREAM, minWidth: 28, textAlign: 'center' }}>{pkg.sessions}</span>
                                  <OfferStepper onClick={() => setPackages(ps => ps.map((p, j) => j === i ? { ...p, sessions: Math.min(PACK_MAX_HOURS, p.sessions + 1) } : p))}><Plus size={12} /></OfferStepper>
                                </div>
                              </div>
                              <div>
                                <label style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-3)', letterSpacing: '0.08em', textTransform: 'uppercase' as const, display: 'block', marginBottom: 8 }}>Prix total (€)</label>
                                <input value={pkg.price} placeholder="ex : 320"
                                  onChange={e => setPackages(ps => ps.map((p, j) => j === i ? { ...p, price: e.target.value } : p))}
                                  style={{ ...inputStyle, marginTop: 4 }} />
                              </div>
                            </div>
                            {Number(hourlyRate) > 0 && Number(pkg.price) > 0 && (() => {
                              const full = pkg.sessions * Number(hourlyRate)
                              const saved = full - Number(pkg.price)
                              const pct  = Math.round((saved / full) * 100)
                              if (saved <= 0) return null
                              return <div style={{ fontSize: 11, color: 'var(--gain)', marginTop: 8 }}>Économie de {saved} € (−{pct} %)</div>
                            })()}
                          </div>
                        ))}
                        <button type="button"
                          onClick={() => setPackages(ps => [...ps, { id: Date.now().toString(), name: '', sessions: 5, price: String(Math.round(Number(hourlyRate || 80) * 4.5)), desc: '' }])}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '12px', borderRadius: 10, border: `1.5px dashed ${CARD_BD}`, background: 'transparent', color: SILVER, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                          <Plus size={15} /> Ajouter un forfait
                        </button>
                      </div>
                    </Field>
                  </div>
                </Section>

                {/* Cal.com */}
                <div style={{ background: 'color-mix(in srgb, var(--brand) 4%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 20%, transparent)', borderRadius: 16, padding: '20px 24px' }}>
                  <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand)', marginBottom: 6 }}>Calendrier intégré OnlyPok</p>
                  <p style={{ fontSize: 12, color: SILVER, lineHeight: 1.65, margin: 0 }}>
                    Les élèves choisissent leur créneau directement sur ta page coaching — aucun compte externe requis.
                    Configure tes disponibilités dans ton{' '}
                    <a href="/coach/agenda?tab=availability" style={{ color: 'var(--brand)', textDecoration: 'underline' }}>calendrier coach</a>.
                  </p>
                </div>
              </>
            )}

            {/* ── Atouts — filtrés par type ── */}
            <Section title="Atouts mis en avant">
              <HighlightsPicker
                selected={highlights}
                onChange={setHighlights}
                color={activeTab.color}
                options={tab === 'coaching' ? HIGHLIGHTS_COACHING : tab === 'video' ? HIGHLIGHTS_VIDEO : HIGHLIGHTS_FORMATION}
              />
            </Section>

            {error && <p style={{ color: 'var(--error)', fontSize: 13 }}>{error}</p>}

            <div style={{ height: 1, background: 'color-mix(in srgb, var(--brand) 8%, transparent)' }} />
            <div style={{ display: 'flex', gap: 12 }}>
              <button type="button" onClick={goBack} style={{ flex: 1, padding: '13px', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--brand) 10%, transparent)', background: 'transparent', color: SILVER, cursor: 'pointer', fontSize: 14, fontWeight: 500 }}>Annuler</button>
              <button type="submit" disabled={loading || !canSubmit} style={{ flex: 1, padding: '13px', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--brand) 15%, transparent)', background: 'transparent', color: CREAM, fontSize: 14, fontWeight: 600, cursor: (loading || !canSubmit) ? 'not-allowed' : 'pointer', opacity: (loading || !canSubmit) ? 0.4 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                {loading ? <><Loader2 size={14} style={{ animation: 'spin 0.7s linear infinite' }} /> Création…</> : 'Brouillon'}
              </button>
              <button type="button" disabled={!canSubmit || loading} onClick={handlePublish}
                style={{ flex: 2, padding: '13px', borderRadius: 10, border: 'none', background: activeTab.color, color: 'var(--on-brand)', fontSize: 14, fontWeight: 800, cursor: (!canSubmit || loading) ? 'not-allowed' : 'pointer', opacity: (!canSubmit || loading) ? 0.4 : 1, boxShadow: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                {loading ? <><Loader2 size={14} style={{ animation: 'spin 0.7s linear infinite' }} /> Publication…</> : `Publier ${activeTab.id === 'coaching' ? 'le' : 'la'} ${activeTab.label.toLowerCase()} →`}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  )
}


function OfferStepper({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick}
      style={{ width: 36, height: 36, borderRadius: '50%', border: '1px solid color-mix(in srgb, var(--brand) 10%, transparent)', background: 'color-mix(in srgb, var(--brand) 3%, transparent)', color: CREAM, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
      onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = VIOLET; (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 15%, transparent)' }}
      onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = 'color-mix(in srgb, var(--brand) 10%, transparent)'; (e.currentTarget as HTMLButtonElement).style.background = 'color-mix(in srgb, var(--brand) 3%, transparent)' }}>
      {children}
    </button>
  )
}

function MiniatureEditor({ preview, zoom, position, dragging, onThumb, onZoom, onMouseDown, onMouseMove, onMouseUp, height = 220 }: {
  preview: string, zoom: number, position: { x: number, y: number }, dragging: boolean,
  onThumb: (e: React.ChangeEvent<HTMLInputElement>) => void,
  onZoom: (z: number) => void,
  onMouseDown: (e: React.MouseEvent) => void,
  onMouseMove: (e: React.MouseEvent) => void,
  onMouseUp: () => void,
  height?: number
}) {
  const SILVER = 'var(--text-2)', CREAM = 'var(--brand)'
  if (!preview) {
    return (
      <label style={{ display: 'block', cursor: 'pointer' }}>
        <div style={{ width: '100%', height, borderRadius: 14, border: '2px dashed color-mix(in srgb, var(--brand) 10%, transparent)', backgroundColor: 'color-mix(in srgb, var(--brand) 2%, transparent)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, transition: 'border-color 0.2s' }}
          onMouseEnter={e => (e.currentTarget as HTMLDivElement).style.borderColor = 'color-mix(in srgb, var(--brand) 30%, transparent)'}
          onMouseLeave={e => (e.currentTarget as HTMLDivElement).style.borderColor = 'color-mix(in srgb, var(--brand) 10%, transparent)'}>
          <Upload size={22} color={SILVER} />
          <span style={{ fontSize: 13, color: SILVER }}>Cliquer pour uploader</span>
          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>PNG, JPG, WEBP</span>
        </div>
        <input type="file" accept="image/*" onChange={onThumb} style={{ display: 'none' }} />
      </label>
    )
  }
  return (
    <div>
      {/* Zone crop */}
      <div
        style={{ position: 'relative', width: '100%', maxWidth: 480, height, borderRadius: 12, overflow: 'hidden', cursor: 'grab', userSelect: 'none', backgroundColor: 'var(--bg)', margin: '0 auto' }}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      >
        <div style={{ position: 'absolute', inset: 0, backgroundImage: `url(${preview})`, backgroundSize: `${zoom * 100}%`, backgroundPosition: `${position.x}% ${position.y}%`, backgroundRepeat: 'no-repeat' }} />
        {/* Masque + zone visible en pointillés */}
        <div style={{ position: 'absolute', inset: 0, boxShadow: 'inset 0 0 0 9999px rgba(0,0,0,0.3)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: '75%', aspectRatio: '16/9', border: '1.5px dashed color-mix(in srgb, var(--brand) 50%, transparent)', borderRadius: 4, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontSize: 10, color: 'var(--text-2)', letterSpacing: '0.1em', textTransform: 'uppercase', background: 'rgba(0,0,0,0.4)', padding: '3px 10px', borderRadius: 99 }}>Zone visible</span>
        </div>
      </div>
      {/* Contrôles */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 10, padding: '9px 14px', background: 'color-mix(in srgb, var(--brand) 4%, transparent)', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)' }}>
        <ZoomOut size={13} color={SILVER} style={{ flexShrink: 0 }} />
        <input type="range" min={0.3} max={2} step={0.02} value={zoom} onChange={e => onZoom(Number(e.target.value))} style={{ flex: 1, accentColor: CREAM, height: 3 }} />
        <ZoomIn size={13} color={SILVER} style={{ flexShrink: 0 }} />
        <span style={{ fontSize: 11, color: SILVER, minWidth: 34, textAlign: 'right' }}>{Math.round(zoom * 100)}%</span>
        <div style={{ width: 1, height: 14, background: 'color-mix(in srgb, var(--brand) 10%, transparent)', flexShrink: 0 }} />
        <label style={{ fontSize: 11, color: SILVER, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          <Upload size={11} /> Changer
          <input type="file" accept="image/*" onChange={onThumb} style={{ display: 'none' }} />
        </label>
      </div>
      <p style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 5 }}>Glissez pour repositionner · zoom avec le slider</p>
    </div>
  )
}

function Thumb({ preview, onChange, height = 180, label = 'Cliquer pour uploader' }: { preview: string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void, height?: number, label?: string }) {
  return (
    <label style={{ display: 'block', cursor: 'pointer' }}>
      <div style={{ width: '100%', height, borderRadius: 14, border: '2px dashed color-mix(in srgb, var(--brand) 10%, transparent)', backgroundImage: preview ? `url(${preview})` : undefined, backgroundColor: preview ? undefined : 'color-mix(in srgb, var(--brand) 2%, transparent)', backgroundSize: 'cover', backgroundPosition: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, transition: 'border-color 0.2s' }}
        onMouseEnter={e => (e.currentTarget as HTMLDivElement).style.borderColor = 'color-mix(in srgb, var(--brand) 30%, transparent)'}
        onMouseLeave={e => (e.currentTarget as HTMLDivElement).style.borderColor = 'color-mix(in srgb, var(--brand) 10%, transparent)'}>
        {!preview && <><Upload size={22} color="var(--text-2)" /><span style={{ fontSize: 13, color: 'var(--text-2)' }}>{label}</span></>}
      </div>
      <input type="file" accept="image/*" onChange={onChange} style={{ display: 'none' }} />
    </label>
  )
}

function HighlightsPicker({
  selected, onChange, color, options,
}: { selected: string[]; onChange: (ids: string[]) => void; color: string; options: typeof HIGHLIGHTS_COACHING }) {
  const toggle = (id: string) => {
    if (selected.includes(id)) onChange(selected.filter(s => s !== id))
    else if (selected.length < 5) onChange([...selected, id])
  }
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <p style={{ fontSize: 13, color: SILVER, margin: 0 }}>
          Choisis 1 à 5 atouts affichés sur la page de vente.
        </p>
        <span style={{
          fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 99,
          background: selected.length > 0 ? `color-mix(in srgb, ${color} 9%, transparent)` : 'color-mix(in srgb, var(--brand) 5%, transparent)',
          color: selected.length > 0 ? color : SILVER,
          border: `1px solid ${selected.length > 0 ? `color-mix(in srgb, ${color} 25%, transparent)` : 'color-mix(in srgb, var(--brand) 10%, transparent)'}`,
        }}>
          {selected.length}/5
        </span>
      </div>
      <div className="cnew-highlights" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {options.map(h => {
          const active   = selected.includes(h.id)
          const disabled = !active && selected.length >= 5
          return (
            <button key={h.id} type="button" onClick={() => toggle(h.id)}
              style={{
                display: 'flex', alignItems: 'center', gap: 10,
                padding: '10px 14px', borderRadius: 10, textAlign: 'left',
                border: `1px solid ${active ? `color-mix(in srgb, ${color} 33%, transparent)` : 'color-mix(in srgb, var(--brand) 8%, transparent)'}`,
                background: active ? `color-mix(in srgb, ${color} 7%, transparent)` : 'color-mix(in srgb, var(--brand) 2%, transparent)',
                color: active ? CREAM : disabled ? 'var(--text-3)' : SILVER,
                cursor: disabled ? 'not-allowed' : 'pointer',
                opacity: disabled ? 0.45 : 1,
                transition: 'all 0.15s',
              }}>
              <h.Icon size={14} style={{ flexShrink: 0 }} />
              <span style={{ fontSize: 12, fontWeight: active ? 600 : 400, lineHeight: 1.3, flex: 1 }}>
                {h.label}
              </span>
              {active && <Check size={12} color={color} style={{ flexShrink: 0 }} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div style={{ background: 'color-mix(in srgb, var(--brand) 3%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', borderRadius: 16, padding: '22px 24px' }}>
      <h3 style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-2)', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: subtitle ? 4 : 18 }}>{title}</h3>
      {subtitle && <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 18 }}>{subtitle}</p>}
      {children}
    </div>
  )
}

function Field({ label, children }: { label: string, children: React.ReactNode }) {
  return (
    <div>
      <label style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-2)', textTransform: 'uppercase' as const, letterSpacing: '0.08em', display: 'block', marginBottom: 7 }}>{label}</label>
      {children}
    </div>
  )
}

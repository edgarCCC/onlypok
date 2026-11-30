'use client'
import { useEffect, useState, useMemo, useRef, useCallback } from 'react'
import Image from 'next/image'
import { createClient } from '@/lib/supabase/client'
import { useUser } from '@/hooks/useUser'
import { useParams } from 'next/navigation'
import {
  ArrowLeft, Plus, Trash2, GripVertical, Upload,
  Eye, EyeOff, Video, ZoomIn, ZoomOut, Save, Users, DollarSign, Check, Pencil,
} from 'lucide-react'
import Link from 'next/link'
import FourAcesLoader from '@/components/FourAcesLoader'
import { HIGHLIGHTS_COACHING, HIGHLIGHTS_FORMATION, HIGHLIGHTS_VIDEO } from '@/lib/highlights'
import SelectInput from '@/components/ui/SelectInput'
import NumberStepper from '@/components/ui/NumberStepper'
import VideoUrlCheck from '@/components/formations/VideoUrlCheck'
import { videoLinkColumns, writeLessonVideo, syncFormationVideo, isVideoLinkRefused, readFormationVideoUrl } from '@/lib/video-columns'
import { COACHING_FEE_PCT, CONTENT_FEE_PCT } from '@/lib/constants'
import { coachingPrice, contentNet, formatPrice } from '@/lib/fees'
import { PACK_MAX_HOURS } from '@/lib/coaching-packs'

type Pack = { label: string; hours: number; price: number; desc: string }

const CREAM  = 'var(--text)'
const SILVER = 'var(--text-2)'
const DIM    = 'color-mix(in srgb, var(--brand) 12%, transparent)'

const VARIANTS = ['MTT', 'Cash', 'Expresso', 'Autre']
const LEVELS_BY_VARIANT: Record<string, { value: string; label: string }[]> = {
  MTT:      [{ value:'Débutant', label:'Débutant — ABI ≤ 5€' }, { value:'Intermédiaire', label:'Intermédiaire — ABI 5–20€' }, { value:'Avancé', label:'Avancé — ABI > 20€' }],
  Cash:     [{ value:'Débutant', label:'Débutant — NL2 à NL10' }, { value:'Intermédiaire', label:'Intermédiaire — NL25–NL100' }, { value:'Avancé', label:'Avancé — NL200+' }],
  Expresso: [{ value:'Débutant', label:'Débutant — ABI ≤ 5€' }, { value:'Intermédiaire', label:'Intermédiaire — ABI 5–20€' }, { value:'Avancé', label:'Avancé — ABI > 20€' }],
  Autre:    [{ value:'Débutant', label:'Débutant' }, { value:'Intermédiaire', label:'Intermédiaire' }, { value:'Avancé', label:'Avancé' }],
}

const CONTENT_TYPES = [
  { id: 'formation', label: 'Formation', color: 'var(--brand)', desc: 'Chapitres & leçons structurés' },
  { id: 'video',     label: 'Vidéo',     color: 'var(--brand)', desc: 'Vidéo standalone' },
  { id: 'coaching',  label: 'Coaching',  color: 'var(--brand)', desc: 'Session coaching live' },
] as const

type ContentType = 'formation' | 'video' | 'coaching'

const field  = (extra?: React.CSSProperties): React.CSSProperties => ({ width: '100%', background: 'color-mix(in srgb, var(--overlay) 4%, transparent)', border: '1px solid color-mix(in srgb, var(--overlay) 8%, transparent)', borderRadius: 10, padding: '10px 14px', color: CREAM, fontSize: 13, outline: 'none', fontFamily: 'inherit', ...extra })
const label  = (): React.CSSProperties => ({ fontSize: 9, fontWeight: 700, color: SILVER, textTransform: 'uppercase', letterSpacing: '0.1em', display: 'block', marginBottom: 6 })
const card   = (extra?: React.CSSProperties): React.CSSProperties => ({ background: 'color-mix(in srgb, var(--brand) 3%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 7%, transparent)', borderRadius: 16, padding: 24, ...extra })

export default function EditFormationPage() {
  const { id }   = useParams()
  const supabase = useMemo(() => createClient(), [])
  const { user } = useUser()

  const [formation, setFormation]   = useState<any>(null)
  const [chapters, setChapters]     = useState<any[]>([])
  const [loading, setLoading]       = useState(true)
  const [saving, setSaving]         = useState(false)
  const [saved, setSaved]           = useState(false)
  const [contentType, setContentType] = useState<ContentType>('formation')

  const [highlights, setHighlights] = useState<string[]>([])
  const [packs, setPacks]           = useState<Pack[]>([])

  const [galleryUrls,     setGalleryUrls]     = useState<string[]>([])
  const [galleryNew,      setGalleryNew]      = useState<{ file: File; preview: string }[]>([])
  const [galleryUploading, setGalleryUploading] = useState(false)
  const galleryInputRef = useRef<HTMLInputElement>(null)

  const [newChapterTitle, setNewChapterTitle]         = useState('')
  const [editingChapterId, setEditingChapterId]       = useState<string | null>(null)
  const [editingChapterTitle, setEditingChapterTitle] = useState('')
  const [addingLesson, setAddingLesson]               = useState<string | null>(null)
  const [newLesson, setNewLesson] = useState({ title: '', video_url: '', is_free: false })
  const [editingLessonId, setEditingLessonId]         = useState<string | null>(null)
  const [editingLesson, setEditingLesson]             = useState({ title: '', video_url: '', is_free: false })

  const [publishError, setPublishError]   = useState<string | null>(null)
  const [uploadError, setUploadError]     = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const [zoom, setZoom]           = useState(1)
  const [position, setPosition]   = useState({ x: 50, y: 50 })
  const [dragging, setDragging]   = useState(false)
  const dragStart                 = useRef({ x: 0, y: 0, px: 50, py: 50 })
  const [enhancing, setEnhancing] = useState(false)
  const cropSaveTimer             = useRef<any>(null)

  /* students + revenue stats */
  const students = formation?.formation_purchases?.[0]?.count ?? 0
  const revenue  = (formation?.price ?? 0) * students

  /* Lien vidéo non chargé (lecture formation_videos ratée) : on n'écrit pas le
     lien tant que le coach ne l'a pas ressaisi, pour ne pas effacer le vrai. */
  const videoLinkUnloaded = useRef(false)
  useEffect(() => {
    if (!id) return
    const load = async () => {
      const q = () => supabase.from('formations').select('*, formation_purchases(count)').eq('id', id)
      let { data: f, error: fErr } = await q().is('formation_purchases.refunded_at', null).single() // ventes remboursées exclues
      if (fErr?.message?.includes('refunded_at')) ({ data: f, error: fErr } = await q().single()) // avant sql/purchase-refunds.sql
      /* Le lien d'une vidéo payante vit dans formation_videos (sql/video-url-hide.sql
         vide formations.video_url) : sans cette lecture, l'autosave effacerait le miroir. */
      let videoUrl = f?.video_url ?? null
      if (f?.content_type === 'video') {
        try { videoUrl = await readFormationVideoUrl(supabase, String(id), f.video_url) }
        catch (e) { videoLinkUnloaded.current = true; console.error(e) }
      }
      setFormation(f ? { ...f, video_url: videoUrl } : f)
      if (f?.content_type) setContentType(f.content_type as ContentType)
      if (f?.thumbnail_crop) { setZoom(f.thumbnail_crop.zoom ?? 1); setPosition({ x: f.thumbnail_crop.x ?? 50, y: f.thumbnail_crop.y ?? 50 }) }
      if (Array.isArray(f?.highlights)) setHighlights(f.highlights)
      if (Array.isArray(f?.gallery_urls)) setGalleryUrls(f.gallery_urls)
      if (Array.isArray(f?.coaching_packs) && f.coaching_packs.length > 0) setPacks(f.coaching_packs)
      else if (f?.content_type === 'coaching') setPacks([
        { label: 'Starter',     hours: 1,  price: 80,  desc: "1 session d'1h pour démarrer" },
        { label: 'Progression', hours: 5,  price: 350, desc: '5 sessions pour progresser vite' },
        { label: 'Elite',       hours: 10, price: 600, desc: '10 sessions — engagement total' },
      ])
      const { data: ch } = await supabase
        .from('formation_chapters')
        .select('*, formation_lessons(*)')
        .eq('formation_id', id)
        .order('order_index')
      setChapters(ch ?? [])
      setLoading(false)
    }
    load()
  }, [id, supabase])

  /* Autosave debounced */
  const saveTimer = useRef<any>(null)
  const autoSave = useCallback((updated: any, updatedPacks?: Pack[], updatedHighlights?: string[]) => {
    if (saveTimer.current) clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(async () => {
      setSaving(true)
      /* Contenu payant : un lien qui n'est ni YouTube ni Vimeo n'est pas enregistré
         (VideoUrlCheck l'affiche en rouge) ; les autres champs le sont. */
      const isVideo     = updated.content_type === 'video'
      const refusedLink = isVideo && (videoLinkUnloaded.current || isVideoLinkRefused(updated.video_url, (updated.price ?? 0) > 0))
      await supabase.from('formations').update({
        title:          updated.title,
        description:    updated.description,
        short_desc:     updated.short_desc,
        price:          updated.price,
        level:          updated.level,
        variant:        updated.variant,
        video_url:      refusedLink ? undefined : (updated.video_url ?? null),
        cal_url:        updated.cal_url ?? null,
        coaching_packs: updatedPacks ?? null,
        highlights:     updatedHighlights ?? null,
      }).eq('id', id)
      /* Miroir protégé du lien vidéo (formation_videos, V1) : non bloquant tant
         que V2 n'a pas basculé les lectures élève dessus. */
      /* Jamais de suppression ici : un lien vide ne retire la ligne que via changeType. */
      const synced = isVideo && !refusedLink && updated.video_url?.trim()
        ? await syncFormationVideo(supabase, String(id), updated.video_url)
        : true
      setSaving(false)
      if (!synced) return // échec du miroir (console.error) : pas de « Sauvegardé »
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    }, 800)
  }, [id, supabase])

  const savePacks = useCallback((updated: Pack[]) => {
    setPacks(updated)
    if (formation) autoSave(formation, updated, highlights)
  }, [formation, highlights, autoSave])

  const saveHighlights = useCallback((updated: string[]) => {
    setHighlights(updated)
    if (formation) autoSave(formation, packs, updated)
  }, [formation, packs, autoSave])

  const updateField = (key: string, value: any) => {
    if (key === 'video_url') videoLinkUnloaded.current = false
    const updated = { ...formation, [key]: value }
    setFormation(updated)
    autoSave(updated, packs, highlights)
  }

  const changeType = async (t: ContentType) => {
    setContentType(t)
    if (formation) setFormation({ ...formation, content_type: t })
    await supabase.from('formations').update({ content_type: t }).eq('id', id)
    /* Miroir formation_videos : ligne supprimée quand le type quitte « video »
       (V4 : supprimer aussi l'asset chez l'hébergeur), recréée depuis l'ancien
       lien quand il y revient, sauf lien refusé (payant sans YouTube/Vimeo). */
    const link = t === 'video' && !videoLinkUnloaded.current && !isVideoLinkRefused(formation?.video_url, (formation?.price ?? 0) > 0) ? formation?.video_url?.trim() : null
    if (t !== 'video') await syncFormationVideo(supabase, String(id), null)
    else if (link) await syncFormationVideo(supabase, String(id), link)
  }

  const togglePublish = async () => {
    const next = !formation.published
    if (next) {
      const { data: proofs } = await supabase
        .from('coach_proofs')
        .select('category')
        .eq('coach_id', user?.id ?? '')
        .in('category', ['stats', 'longterme'])
      const cats = new Set((proofs ?? []).map((p: any) => p.category))
      const missing: string[] = []
      if (!cats.has('stats'))     missing.push('stats officielles (SharkScope / PokerStats)')
      if (!cats.has('longterme')) missing.push('résultats long terme (6 mois minimum)')
      if (missing.length > 0) {
        setPublishError(`Preuves manquantes dans ton profil : ${missing.join(' · ')}`)
        return
      }
      setPublishError(null)
    }
    await supabase.from('formations').update({ published: next }).eq('id', id)
    setFormation((p: any) => ({ ...p, published: next }))
  }

  /* Thumbnail */
  const uploadMiniature = async (file: File) => {
    if (!user) return
    const ext  = file.name.split('.').pop()
    const path = `${user.id}/${Date.now()}.${ext}`
    const { error } = await supabase.storage.from('formations-thumbnails').upload(path, file, { upsert: true })
    if (error) { setUploadError('Erreur upload : ' + error.message); return }
    const { data: urlData } = supabase.storage.from('formations-thumbnails').getPublicUrl(path)
    const url = urlData.publicUrl
    await supabase.from('formations').update({ thumbnail_url: url }).eq('id', id)
    setFormation((p: any) => ({ ...p, thumbnail_url: url }))
    setZoom(1); setPosition({ x: 50, y: 50 })
    setEnhancing(true)
    fetch('/api/enhance-thumbnail', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image_url: url, formation_id: id, user_id: user.id }) })
      .then(r => r.json()).then(d => { if (d.enhanced_url) setFormation((p: any) => ({ ...p, thumbnail_url: d.enhanced_url })) })
      .catch(console.error).finally(() => setEnhancing(false))
  }
  const saveCrop = useCallback((z: number, pos: { x: number; y: number }) => {
    if (cropSaveTimer.current) clearTimeout(cropSaveTimer.current)
    cropSaveTimer.current = setTimeout(() => {
      supabase.from('formations').update({ thumbnail_crop: { zoom: z, x: pos.x, y: pos.y } }).eq('id', id)
    }, 600)
  }, [id, supabase])

  const handleMouseDown = (e: React.MouseEvent) => { setDragging(true); dragStart.current = { x: e.clientX, y: e.clientY, px: position.x, py: position.y } }
  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragging) return
    const next = { x: Math.min(100, Math.max(0, dragStart.current.px - (e.clientX - dragStart.current.x) / 4)), y: Math.min(100, Math.max(0, dragStart.current.py - (e.clientY - dragStart.current.y) / 4)) }
    setPosition(next)
  }
  const handleMouseUp = () => { setDragging(false); saveCrop(zoom, position) }
  const handleZoomChange = (z: number) => { setZoom(z); saveCrop(z, position) }

  /* Gallery photos (coaching) */
  const uploadAndSaveGallery = async (newFiles: { file: File; preview: string }[]) => {
    if (!user || newFiles.length === 0) return
    setGalleryUploading(true)
    const uploaded: string[] = []
    for (const { file } of newFiles) {
      const ext  = file.name.split('.').pop()
      const path = `${user.id}/gallery/${id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`
      const { error } = await supabase.storage.from('formations-thumbnails').upload(path, file, { upsert: true })
      if (!error) {
        const { data } = supabase.storage.from('formations-thumbnails').getPublicUrl(path)
        uploaded.push(data.publicUrl)
      }
    }
    const next = [...galleryUrls, ...uploaded].slice(0, 4)
    await supabase.from('formations').update({ gallery_urls: next }).eq('id', id)
    setGalleryUrls(next)
    setGalleryNew([])
    setGalleryUploading(false)
  }

  const removeGalleryUrl = async (url: string) => {
    const next = galleryUrls.filter(u => u !== url)
    await supabase.from('formations').update({ gallery_urls: next }).eq('id', id)
    setGalleryUrls(next)
  }

  /* Chapters */
  const addChapter = async () => {
    if (!newChapterTitle.trim()) return
    const { data } = await supabase.from('formation_chapters').insert({ formation_id: id, title: newChapterTitle, order_index: chapters.length }).select().single()
    setChapters(p => [...p, { ...data, formation_lessons: [] }])
    setNewChapterTitle('')
  }
  const deleteChapter = async (chId: string) => {
    if (confirmDeleteId !== chId) { setConfirmDeleteId(chId); return }
    setConfirmDeleteId(null)
    await supabase.from('formation_chapters').delete().eq('id', chId)
    setChapters(p => p.filter(c => c.id !== chId))
  }
  const renameChapter = async (chId: string) => {
    const title = editingChapterTitle.trim()
    if (!title) return
    await supabase.from('formation_chapters').update({ title }).eq('id', chId)
    setChapters(p => p.map(c => c.id === chId ? { ...c, title } : c))
    setEditingChapterId(null)
  }
  /* Leçon payante (formation payante, leçon non gratuite) : lien YouTube ou
     Vimeo obligatoire ; VideoUrlCheck affiche le refus sous le champ. */
  const lessonLinkRefused = (lesson: { video_url: string; is_free: boolean }) =>
    isVideoLinkRefused(lesson.video_url, !lesson.is_free && (formation?.price ?? 0) > 0)
  const addLesson = async (chId: string) => {
    if (!newLesson.title.trim() || lessonLinkRefused(newLesson)) return
    const order = chapters.find(c => c.id === chId)?.formation_lessons?.length ?? 0
    const { data } = await writeLessonVideo(
      { chapter_id: chId, formation_id: id, title: newLesson.title, video_url: newLesson.video_url || null, ...videoLinkColumns(newLesson.video_url), is_free: newLesson.is_free, order_index: order },
      row => supabase.from('formation_lessons').insert(row).select().single(),
    )
    setChapters(p => p.map(c => c.id === chId ? { ...c, formation_lessons: [...(c.formation_lessons ?? []), data] } : c))
    setNewLesson({ title: '', video_url: '', is_free: false })
    setAddingLesson(null)
    const total = chapters.reduce((a, c) => a + (c.formation_lessons?.length ?? 0), 0) + 1
    await supabase.from('formations').update({ modules_count: total }).eq('id', id)
  }
  const deleteLesson = async (chId: string, lId: string) => {
    await supabase.from('formation_lessons').delete().eq('id', lId)
    setChapters(p => p.map(c => c.id === chId ? { ...c, formation_lessons: c.formation_lessons.filter((l: any) => l.id !== lId) } : c))
  }
  const updateLesson = async (chId: string, lId: string) => {
    const title = editingLesson.title.trim()
    if (!title || lessonLinkRefused(editingLesson)) return
    const videoColumns = videoLinkColumns(editingLesson.video_url)
    await writeLessonVideo(
      { title, video_url: editingLesson.video_url || null, ...videoColumns, is_free: editingLesson.is_free },
      row => supabase.from('formation_lessons').update(row).eq('id', lId),
    )
    setChapters(p => p.map(c => c.id === chId
      ? { ...c, formation_lessons: c.formation_lessons.map((l: any) => l.id === lId
          ? { ...l, title, video_url: editingLesson.video_url || null, ...videoColumns, is_free: editingLesson.is_free }
          : l) }
      : c))
    setEditingLessonId(null)
  }
  const startEditLesson = (lesson: any) => {
    setEditingLessonId(lesson.id)
    setEditingLesson({ title: lesson.title, video_url: lesson.video_url ?? '', is_free: lesson.is_free ?? false })
  }
  const toggleLessonFree = async (chId: string, lesson: any) => {
    await supabase.from('formation_lessons').update({ is_free: !lesson.is_free }).eq('id', lesson.id)
    setChapters(p => p.map(c => c.id === chId ? { ...c, formation_lessons: c.formation_lessons.map((l: any) => l.id === lesson.id ? { ...l, is_free: !l.is_free } : l) } : c))
  }

  if (loading || !formation) return <FourAcesLoader />

  const activeType = CONTENT_TYPES.find(t => t.id === contentType)!

  return (
    <div style={{ minHeight: '100vh', background: 'var(--bg)', color: CREAM }}>
      {/* Ambient glow */}
      {/* Top accent line */}
      <div style={{ position: 'fixed', top: 0, left: 0, right: 0, zIndex: 50, height: 2, background: `linear-gradient(90deg, transparent 0%, color-mix(in srgb, ${activeType.color} 50%, transparent) 40%, color-mix(in srgb, ${activeType.color} 50%, transparent) 60%, transparent 100%)`, transition: 'background 0.4s' }} />

      <style>{`
        @media (max-width: 900px) {
          .cedit-container { padding: 24px 16px 60px !important; }
          .cedit-layout { grid-template-columns: 1fr !important; }
          .cedit-sidebar { position: static !important; }
        }
        @media (max-width: 700px) {
          .cedit-3col { grid-template-columns: 1fr !important; }
          .cedit-highlights { grid-template-columns: 1fr !important; }
        }
        @media (max-width: 560px) {
          .cedit-gallery { grid-template-columns: 1fr 1fr !important; }
        }
      `}</style>
      <div className="cedit-container" style={{ position: 'relative', zIndex: 1, maxWidth: 1140, margin: '0 auto', padding: '36px 40px 80px' }}>

        {/* ── Topbar ── */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 36 }}>
          <Link href="/coach/formations"
            style={{ width: 38, height: 38, borderRadius: 10, border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', color: SILVER, transition: 'all 0.15s', flexShrink: 0 }}
            onMouseEnter={e => { (e.currentTarget as HTMLElement).style.borderColor = 'color-mix(in srgb, var(--brand) 22%, transparent)'; (e.currentTarget as HTMLElement).style.color = CREAM }}
            onMouseLeave={e => { (e.currentTarget as HTMLElement).style.borderColor = 'color-mix(in srgb, var(--brand) 8%, transparent)'; (e.currentTarget as HTMLElement).style.color = SILVER }}>
            <ArrowLeft size={16} />
          </Link>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h1 style={{ fontSize: 19, fontWeight: 800, color: CREAM, letterSpacing: '-0.35px', margin: '0 0 6px', fontFamily: 'var(--font-syne,sans-serif)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {formation.title || 'Sans titre'}
            </h1>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11, padding: '2px 9px', borderRadius: 99, background: `color-mix(in srgb, ${activeType.color} 9%, transparent)`, color: activeType.color, fontWeight: 700 }}>{activeType.label}</span>
              <span style={{ fontSize: 11, padding: '2px 9px', borderRadius: 99, background: formation.published ? 'color-mix(in srgb, var(--gain) 10%, transparent)' : 'color-mix(in srgb, var(--brand) 5%, transparent)', color: formation.published ? 'var(--gain)' : SILVER, border: `1px solid ${formation.published ? 'color-mix(in srgb, var(--gain) 22%, transparent)' : 'color-mix(in srgb, var(--brand) 8%, transparent)'}` }}>
                {formation.published ? '● En ligne' : '○ Brouillon'}
              </span>
              {saving && <span style={{ fontSize: 11, color: SILVER, opacity: 0.6 }}>Sauvegarde…</span>}
              {saved && !saving && <span style={{ fontSize: 11, color: 'var(--gain)' }}>✓ Sauvegardé</span>}
            </div>
          </div>
        </div>

        {/* ── 2-column layout ── */}
        <div className="cedit-layout" style={{ display: 'grid', gridTemplateColumns: '1fr 288px', gap: 22, alignItems: 'start' }}>

          {/* ── LEFT — main form ── */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>

            {/* Type selector — pill tabs */}
            <div style={card()}>
              <p style={label()}>Type de contenu</p>
              <div style={{ display: 'flex', gap: 3, marginTop: 10, background: 'color-mix(in srgb, var(--overlay) 2%, transparent)', borderRadius: 12, padding: 4 }}>
                {CONTENT_TYPES.map(t => {
                  const active = contentType === t.id
                  return (
                    <button key={t.id} onClick={() => changeType(t.id)}
                      style={{ flex: 1, padding: '10px 12px', borderRadius: 9, border: `1px solid ${active ? `color-mix(in srgb, ${t.color} 21%, transparent)` : 'transparent'}`, background: active ? `color-mix(in srgb, ${t.color} 8%, transparent)` : 'transparent', cursor: 'pointer', transition: 'all 0.2s', textAlign: 'center' }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: active ? t.color : SILVER, transition: 'color 0.2s', marginBottom: 2 }}>{t.label}</div>
                      <div style={{ fontSize: 10, color: active ? SILVER : 'var(--text-3)', transition: 'color 0.2s', lineHeight: 1.3 }}>{t.desc}</div>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Informations générales */}
            <div style={card()}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 22, paddingBottom: 16, borderBottom: '1px solid color-mix(in srgb, var(--brand) 6%, transparent)' }}>
                <div style={{ width: 3, height: 18, borderRadius: 2, background: activeType.color, flexShrink: 0 }} />
                <h2 style={{ fontSize: 13, fontWeight: 700, color: CREAM, margin: 0 }}>Informations</h2>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>

                {contentType === 'coaching' ? (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, padding: '13px 15px', borderRadius: 11, background: 'color-mix(in srgb, var(--brand) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 18%, transparent)' }}>
                    <span style={{ fontSize: 18, flexShrink: 0 }}>📸</span>
                    <div>
                      <p style={{ fontSize: 12, fontWeight: 700, color: 'var(--brand)', margin: '0 0 4px' }}>Photo de profil utilisée</p>
                      <p style={{ fontSize: 11, color: SILVER, margin: 0, lineHeight: 1.6 }}>
                        Sur la marketplace, la carte coaching affiche ta photo de profil, pas une miniature. Pour la changer, va dans{' '}
                        <a href="/coach/profile" style={{ color: 'var(--brand)', textDecoration: 'underline' }}>ton profil</a>.
                      </p>
                    </div>
                  </div>
                ) : (
                  <div>
                    <p style={label()}>Miniature</p>
                    {uploadError && (
                      <div style={{ marginBottom: 10, padding: '9px 12px', borderRadius: 9, background: 'color-mix(in srgb, var(--error) 7%, transparent)', border: '1px solid color-mix(in srgb, var(--error) 20%, transparent)', fontSize: 11, color: 'var(--error)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        {uploadError}
                        <button onClick={() => setUploadError(null)} style={{ background: 'none', border: 'none', color: 'var(--error)', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: '0 4px' }}>×</button>
                      </div>
                    )}
                    <MiniatureEditor
                      preview={formation.thumbnail_url ?? ''}
                      zoom={zoom}
                      position={position}
                      dragging={dragging}
                      enhancing={enhancing}
                      onFile={f => uploadMiniature(f)}
                      onZoom={handleZoomChange}
                      onMouseDown={handleMouseDown}
                      onMouseMove={handleMouseMove}
                      onMouseUp={handleMouseUp}
                    />
                  </div>
                )}

                <div>
                  <p style={label()}>Titre</p>
                  <input value={formation.title ?? ''} onChange={e => updateField('title', e.target.value)} style={field()} />
                </div>
                <div>
                  <p style={label()}>Description courte</p>
                  <input value={formation.short_desc ?? ''} onChange={e => updateField('short_desc', e.target.value)} style={field()} placeholder="Résumé affiché sur la carte marketplace…" />
                </div>
                <div>
                  <p style={label()}>Description complète</p>
                  <textarea value={formation.description ?? ''} onChange={e => updateField('description', e.target.value)} rows={5} style={field({ resize: 'vertical' })} />
                </div>

                {contentType === 'video' && (
                  <div>
                    <p style={label()}>URL vidéo (YouTube / Vimeo)</p>
                    <input value={formation.video_url ?? ''} onChange={e => updateField('video_url', e.target.value)} placeholder="https://youtube.com/watch?v=…" style={field()} />
                    <VideoUrlCheck url={formation.video_url ?? ''} isPaid={(formation.price ?? 0) > 0} />
                  </div>
                )}

                <div className="cedit-3col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
                  <div>
                    <p style={label()}>Prix (€)</p>
                    <NumberStepper value={formation.price ?? 0} onChange={v => updateField('price', v)} min={0} max={9999} step={5} suffix="€" />
                    {(formation.price ?? 0) > 0 && (
                      <p style={{ fontSize: 11, color: 'var(--text-3)', margin: '6px 0 0', lineHeight: 1.5 }}>
                        {formation.content_type === 'coaching'
                          ? `Tu touches ce tarif en entier. L’élève paie ${formatPrice(coachingPrice(formation.price ?? 0))}, frais de ${COACHING_FEE_PCT} % compris.`
                          : `Tu touches ${formatPrice(contentNet(formation.price ?? 0))} par vente, ${CONTENT_FEE_PCT} % de frais déduits.`}
                      </p>
                    )}
                  </div>
                  <div>
                    <p style={label()}>Variante</p>
                    <SelectInput value={formation.variant ?? 'MTT'} onChange={v => {
                      const next = { ...formation, variant: v, level: 'Débutant' }
                      setFormation(next)
                      autoSave(next, packs, highlights)
                    }} options={VARIANTS.map(v => ({ value: v, label: v }))} />
                  </div>
                  <div>
                    <p style={label()}>Niveau</p>
                    <SelectInput value={formation.level ?? 'Débutant'} onChange={v => updateField('level', v)}
                      options={(LEVELS_BY_VARIANT[formation.variant ?? 'MTT'] ?? LEVELS_BY_VARIANT.Autre).map(l => ({ value: l.value, label: l.label }))} />
                  </div>
                </div>
              </div>
            </div>

            {/* ── Chapitres (formation uniquement) ── */}
            {contentType === 'formation' && (
              <div style={card()}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, paddingBottom: 16, borderBottom: '1px solid color-mix(in srgb, var(--brand) 6%, transparent)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 3, height: 18, borderRadius: 2, background: activeType.color, flexShrink: 0 }} />
                    <h2 style={{ fontSize: 13, fontWeight: 700, color: CREAM, margin: 0 }}>Chapitres & leçons</h2>
                  </div>
                  <span style={{ fontSize: 11, color: SILVER, opacity: 0.7 }}>{chapters.length} chapitre{chapters.length !== 1 ? 's' : ''}</span>
                </div>

                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 14px', marginBottom: 14, background: 'color-mix(in srgb, var(--brand) 6%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 22%, transparent)', borderRadius: 10 }}>
                  <span style={{ fontSize: 13, lineHeight: '18px' }} aria-hidden>⚠️</span>
                  <p style={{ fontSize: 12, color: 'var(--text-2)', margin: 0, lineHeight: 1.6 }}>
                    Tes vidéos sont hébergées sur YouTube/Vimeo : utilise impérativement le mode{' '}
                    <strong style={{ color: 'var(--brand)' }}>« Non répertoriée »</strong> (YouTube) ou{' '}
                    <strong style={{ color: 'var(--brand)' }}>« Privée avec lien »</strong> (Vimeo), sinon
                    n&apos;importe qui possédant le lien peut voir ton contenu payant gratuitement.
                  </p>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {chapters.map((ch, ci) => (
                    <div key={ch.id} style={{ border: '1px solid color-mix(in srgb, var(--brand) 7%, transparent)', borderRadius: 12, overflow: 'hidden' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', background: 'color-mix(in srgb, var(--brand) 2%, transparent)' }}>
                        <GripVertical size={13} color={SILVER} style={{ opacity: 0.3, flexShrink: 0 }} />
                        {editingChapterId === ch.id ? (
                          <input
                            autoFocus
                            value={editingChapterTitle}
                            onChange={e => setEditingChapterTitle(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') renameChapter(ch.id); if (e.key === 'Escape') setEditingChapterId(null) }}
                            onBlur={() => renameChapter(ch.id)}
                            style={{ flex: 1, background: 'color-mix(in srgb, var(--brand) 8%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 40%, transparent)', borderRadius: 6, padding: '4px 10px', color: CREAM, fontSize: 13, fontWeight: 700, outline: 'none' }}
                          />
                        ) : (
                          <span
                            style={{ flex: 1, fontSize: 13, fontWeight: 700, color: CREAM, cursor: 'pointer' }}
                            title="Double-cliquer pour renommer"
                            onDoubleClick={() => { setEditingChapterId(ch.id); setEditingChapterTitle(ch.title) }}>
                            <span style={{ color: SILVER, marginRight: 6, fontWeight: 400 }}>{ci + 1}.</span>{ch.title}
                          </span>
                        )}
                        <button
                          onClick={() => { setEditingChapterId(ch.id); setEditingChapterTitle(ch.title) }}
                          style={{ width: 26, height: 26, borderRadius: 6, border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)', background: 'transparent', color: SILVER, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'color 0.15s' }}
                          onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.color = CREAM}
                          onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.color = SILVER}>
                          <Pencil size={11} />
                        </button>
                        <span style={{ fontSize: 11, color: SILVER, opacity: 0.55 }}>{ch.formation_lessons?.length ?? 0} leçon{(ch.formation_lessons?.length ?? 0) !== 1 ? 's' : ''}</span>
                        {confirmDeleteId === ch.id ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <button onClick={() => deleteChapter(ch.id)}
                              style={{ fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 6, border: 'none', background: 'var(--error)', color: 'var(--on-brand)', cursor: 'pointer' }}>
                              Supprimer
                            </button>
                            <button onClick={() => setConfirmDeleteId(null)}
                              style={{ fontSize: 10, padding: '3px 8px', borderRadius: 6, border: '1px solid color-mix(in srgb, var(--brand) 10%, transparent)', background: 'transparent', color: SILVER, cursor: 'pointer' }}>
                              Annuler
                            </button>
                          </div>
                        ) : (
                          <button onClick={() => deleteChapter(ch.id)}
                            style={{ width: 26, height: 26, borderRadius: 6, border: '1px solid color-mix(in srgb, var(--error) 15%, transparent)', background: 'transparent', color: 'color-mix(in srgb, var(--error) 40%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'color 0.15s' }}
                            onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.color = 'var(--error)'}
                            onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.color = 'color-mix(in srgb, var(--error) 40%, transparent)'}>
                            <Trash2 size={11} />
                          </button>
                        )}
                      </div>

                      <div>
                        {(ch.formation_lessons ?? []).map((lesson: any) => (
                          <div key={lesson.id} style={{ borderTop: '1px solid color-mix(in srgb, var(--brand) 4%, transparent)' }}>
                            {editingLessonId === lesson.id ? (
                              <div style={{ padding: '13px 16px', display: 'flex', flexDirection: 'column', gap: 9 }}>
                                <input
                                  autoFocus
                                  value={editingLesson.title}
                                  onChange={e => setEditingLesson(p => ({ ...p, title: e.target.value }))}
                                  onKeyDown={e => { if (e.key === 'Enter') updateLesson(ch.id, lesson.id); if (e.key === 'Escape') setEditingLessonId(null) }}
                                  placeholder="Titre de la leçon"
                                  style={field({ fontSize: 12 })} />
                                <div style={{ display: 'flex', gap: 8 }}>
                                  <input
                                    value={editingLesson.video_url}
                                    onChange={e => setEditingLesson(p => ({ ...p, video_url: e.target.value }))}
                                    placeholder="URL YouTube ou Vimeo"
                                    style={field({ flex: 1, fontSize: 12 })} />
                                </div>
                                {editingLesson.video_url.trim() && <VideoUrlCheck url={editingLesson.video_url} isPaid={!editingLesson.is_free && (formation?.price ?? 0) > 0} />}
                                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12, color: SILVER }}>
                                    <input type="checkbox" checked={editingLesson.is_free} onChange={e => setEditingLesson(p => ({ ...p, is_free: e.target.checked }))} />
                                    Leçon gratuite
                                  </label>
                                  <div style={{ flex: 1 }} />
                                  <button onClick={() => setEditingLessonId(null)} style={{ padding: '6px 13px', borderRadius: 7, border: '1px solid color-mix(in srgb, var(--brand) 10%, transparent)', background: 'transparent', color: SILVER, fontSize: 11, cursor: 'pointer' }}>Annuler</button>
                                  <button onClick={() => updateLesson(ch.id, lesson.id)} style={{ padding: '6px 15px', borderRadius: 7, border: 'none', background: CREAM, color: 'var(--bg)', fontSize: 11, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5 }}>
                                    <Check size={11} /> Sauvegarder
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div
                                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px' }}
                                onMouseEnter={e => { const b = e.currentTarget.querySelector('.lesson-edit-btn') as HTMLElement | null; if (b) b.style.opacity = '1' }}
                                onMouseLeave={e => { const b = e.currentTarget.querySelector('.lesson-edit-btn') as HTMLElement | null; if (b) b.style.opacity = '0' }}>
                                <Video size={12} color={SILVER} style={{ opacity: 0.35, flexShrink: 0 }} />
                                <span style={{ flex: 1, fontSize: 12, color: CREAM }}>{lesson.title}</span>
                                {lesson.video_url && <span style={{ fontSize: 10, color: SILVER, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', opacity: 0.55 }}>{lesson.video_url}</span>}
                                <button className="lesson-edit-btn" onClick={() => startEditLesson(lesson)}
                                  style={{ width: 24, height: 24, borderRadius: 5, border: '1px solid color-mix(in srgb, var(--brand) 10%, transparent)', background: 'transparent', color: SILVER, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', opacity: 0, transition: 'opacity 0.15s' }}>
                                  <Pencil size={10} />
                                </button>
                                <button onClick={() => toggleLessonFree(ch.id, lesson)}
                                  style={{ fontSize: 9, fontWeight: 700, padding: '2px 8px', borderRadius: 99, border: `1px solid ${lesson.is_free ? 'color-mix(in srgb, var(--brand) 40%, transparent)' : 'color-mix(in srgb, var(--brand) 10%, transparent)'}`, background: lesson.is_free ? 'color-mix(in srgb, var(--brand) 10%, transparent)' : 'transparent', color: lesson.is_free ? 'var(--brand)' : SILVER, cursor: 'pointer', transition: 'all 0.15s', letterSpacing: '0.06em' }}>
                                  {lesson.is_free ? 'GRATUIT' : 'PREMIUM'}
                                </button>
                                <button onClick={() => deleteLesson(ch.id, lesson.id)}
                                  style={{ width: 24, height: 24, borderRadius: 5, border: 'none', background: 'transparent', color: 'color-mix(in srgb, var(--error) 30%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', transition: 'color 0.15s' }}
                                  onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.color = 'var(--error)'}
                                  onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.color = 'color-mix(in srgb, var(--error) 30%, transparent)'}>
                                  <Trash2 size={10} />
                                </button>
                              </div>
                            )}
                          </div>
                        ))}

                        {addingLesson === ch.id ? (
                          <div style={{ padding: '13px 16px', display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid color-mix(in srgb, var(--brand) 5%, transparent)' }}>
                            <input value={newLesson.title} onChange={e => setNewLesson(p => ({ ...p, title: e.target.value }))} placeholder="Titre de la leçon" style={field()} autoFocus />
                            <div style={{ display: 'flex', gap: 8 }}>
                              <input value={newLesson.video_url} onChange={e => setNewLesson(p => ({ ...p, video_url: e.target.value }))} placeholder="URL YouTube ou Vimeo" style={field({ flex: 1 })} />
                            </div>
                            {newLesson.video_url.trim() && <VideoUrlCheck url={newLesson.video_url} isPaid={!newLesson.is_free && (formation?.price ?? 0) > 0} />}
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12, color: SILVER }}>
                                <input type="checkbox" checked={newLesson.is_free} onChange={e => setNewLesson(p => ({ ...p, is_free: e.target.checked }))} />
                                Leçon gratuite
                              </label>
                              <div style={{ flex: 1 }} />
                              <button onClick={() => setAddingLesson(null)} style={{ padding: '7px 13px', borderRadius: 8, border: '1px solid color-mix(in srgb, var(--brand) 10%, transparent)', background: 'transparent', color: SILVER, fontSize: 12, cursor: 'pointer' }}>Annuler</button>
                              <button onClick={() => addLesson(ch.id)} style={{ padding: '7px 18px', borderRadius: 8, border: 'none', background: CREAM, color: 'var(--bg)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>Ajouter</button>
                            </div>
                          </div>
                        ) : (
                          <button onClick={() => { setAddingLesson(ch.id); setNewLesson({ title: '', video_url: '', is_free: false }) }}
                            style={{ width: '100%', padding: '10px 16px', border: 'none', borderTop: '1px solid color-mix(in srgb, var(--brand) 4%, transparent)', background: 'transparent', color: SILVER, fontSize: 12, cursor: 'pointer', textAlign: 'left', display: 'flex', alignItems: 'center', gap: 8, transition: 'color 0.15s' }}
                            onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.color = CREAM}
                            onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.color = SILVER}>
                            <Plus size={13} /> Ajouter une leçon
                          </button>
                        )}
                      </div>
                    </div>
                  ))}

                  <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                    <input value={newChapterTitle} onChange={e => setNewChapterTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && addChapter()} placeholder="Nom du nouveau chapitre…" style={field({ flex: 1 })} />
                    <button onClick={addChapter} disabled={!newChapterTitle.trim()}
                      style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: newChapterTitle.trim() ? CREAM : 'color-mix(in srgb, var(--brand) 7%, transparent)', color: newChapterTitle.trim() ? 'var(--bg)' : SILVER, fontSize: 13, fontWeight: 800, cursor: newChapterTitle.trim() ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', gap: 7, whiteSpace: 'nowrap', transition: 'all 0.2s' }}>
                      <Plus size={14} /> Chapitre
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ── Coaching sections ── */}
            {contentType === 'coaching' && (
              <>
                {/* Photos */}
                <div style={card()}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, paddingBottom: 16, borderBottom: '1px solid color-mix(in srgb, var(--brand) 6%, transparent)' }}>
                    <div style={{ width: 3, height: 18, borderRadius: 2, background: activeType.color, flexShrink: 0 }} />
                    <h2 style={{ fontSize: 13, fontWeight: 700, color: CREAM, margin: 0 }}>Photos complémentaires</h2>
                  </div>
                  <p style={{ fontSize: 12, color: SILVER, marginBottom: 14 }}>Jusqu'à 4 photos visibles sur ta page de vente</p>
                  <input ref={galleryInputRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
                    onChange={e => {
                      const files = Array.from(e.target.files ?? []).slice(0, 4 - galleryUrls.length - galleryNew.length)
                      const items = files.map(f => ({ file: f, preview: URL.createObjectURL(f) }))
                      const next = [...galleryNew, ...items].slice(0, 4 - galleryUrls.length)
                      setGalleryNew(next)
                      e.target.value = ''
                    }} />
                  <div className="cedit-gallery" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: galleryNew.length > 0 ? 14 : 0 }}>
                    {galleryUrls.map(url => (
                      <div key={url} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', aspectRatio: '1', background: 'var(--bg)' }}>
                        <Image src={url} alt="" fill sizes="150px" style={{ objectFit: 'cover' }} />
                        <button type="button" onClick={() => removeGalleryUrl(url)}
                          style={{ position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: '50%', background: 'rgba(0,0,0,0.7)', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--on-scrim)', fontSize: 14, lineHeight: 1 }}>
                          ×
                        </button>
                      </div>
                    ))}
                    {galleryNew.map((g, i) => (
                      <div key={i} style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', aspectRatio: '1', background: 'var(--bg)', opacity: 0.7 }}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={g.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        <button type="button" onClick={() => setGalleryNew(prev => prev.filter((_, j) => j !== i))}
                          style={{ position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: '50%', background: 'rgba(0,0,0,0.7)', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--on-scrim)', fontSize: 14, lineHeight: 1 }}>
                          ×
                        </button>
                      </div>
                    ))}
                    {(galleryUrls.length + galleryNew.length) < 4 && (
                      <button type="button" onClick={() => galleryInputRef.current?.click()}
                        style={{ aspectRatio: '1', borderRadius: 10, border: '2px dashed color-mix(in srgb, var(--brand) 8%, transparent)', background: 'color-mix(in srgb, var(--brand) 2%, transparent)', cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6, color: SILVER, transition: 'border-color 0.2s, color 0.2s' }}
                        onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = 'color-mix(in srgb, var(--brand) 25%, transparent)'; (e.currentTarget as HTMLButtonElement).style.color = CREAM }}
                        onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.borderColor = 'color-mix(in srgb, var(--brand) 8%, transparent)'; (e.currentTarget as HTMLButtonElement).style.color = SILVER }}>
                        <Upload size={18} />
                        <span style={{ fontSize: 11 }}>Ajouter</span>
                      </button>
                    )}
                  </div>
                  {galleryNew.length > 0 && (
                    <button type="button" onClick={() => uploadAndSaveGallery(galleryNew)} disabled={galleryUploading}
                      style={{ padding: '10px 20px', borderRadius: 10, border: 'none', background: 'var(--brand)', color: 'var(--on-brand)', fontSize: 13, fontWeight: 700, cursor: galleryUploading ? 'wait' : 'pointer', opacity: galleryUploading ? 0.6 : 1, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Save size={14} /> {galleryUploading ? 'Upload…' : `Sauvegarder (${galleryNew.length} photo${galleryNew.length > 1 ? 's' : ''})`}
                    </button>
                  )}
                </div>

                {/* Packs & tarifs */}
                <div style={card()}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20, paddingBottom: 16, borderBottom: '1px solid color-mix(in srgb, var(--brand) 6%, transparent)' }}>
                    <div style={{ width: 3, height: 18, borderRadius: 2, background: activeType.color, flexShrink: 0 }} />
                    <h2 style={{ fontSize: 13, fontWeight: 700, color: CREAM, margin: 0 }}>Packs & tarifs</h2>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {packs.map((pack, i) => (
                      <div key={i} style={{ background: 'color-mix(in srgb, var(--brand) 4%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 12%, transparent)', borderRadius: 14, padding: '18px 20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <div style={{ width: 28, height: 28, borderRadius: 8, background: 'color-mix(in srgb, var(--brand) 14%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 28%, transparent)', color: 'var(--brand)', fontSize: 12, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</div>
                            <input value={pack.label} onChange={e => savePacks(packs.map((p, idx) => idx === i ? { ...p, label: e.target.value } : p))} style={field({ width: 200, padding: '6px 12px', fontSize: 13, fontWeight: 700 })} />
                          </div>
                          {packs.length > 1 && (
                            <button onClick={() => savePacks(packs.filter((_, idx) => idx !== i))} style={{ width: 28, height: 28, borderRadius: 6, border: '1px solid color-mix(in srgb, var(--error) 20%, transparent)', background: 'transparent', color: 'color-mix(in srgb, var(--error) 45%, transparent)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                        <div className="cedit-3col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 12 }}>
                          <div><p style={label()}>Heures</p><NumberStepper value={pack.hours} onChange={v => savePacks(packs.map((p, idx) => idx === i ? { ...p, hours: v } : p))} min={1} max={PACK_MAX_HOURS} step={1} suffix="h" /></div>
                          <div><p style={label()}>Prix (€)</p><NumberStepper value={pack.price} onChange={v => savePacks(packs.map((p, idx) => idx === i ? { ...p, price: v } : p))} min={0} max={9999} step={5} suffix="€" /></div>
                          <div><p style={label()}>Description</p><input value={pack.desc} onChange={e => savePacks(packs.map((p, idx) => idx === i ? { ...p, desc: e.target.value } : p))} placeholder="Ce que comprend ce pack" style={field()} /></div>
                        </div>
                        {pack.hours > 0 && pack.price > 0 && <p style={{ fontSize: 11, color: 'var(--brand)', opacity: 0.65, marginTop: 10, marginBottom: 0 }}>{Math.round(pack.price / pack.hours)}€/h</p>}
                      </div>
                    ))}
                    <button onClick={() => savePacks([...packs, { label: 'Nouveau pack', hours: 1, price: 0, desc: '' }])}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderRadius: 10, border: '1px dashed color-mix(in srgb, var(--brand) 7%, transparent)', background: 'transparent', color: SILVER, fontSize: 13, cursor: 'pointer', transition: 'color 0.15s' }}
                      onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.color = CREAM}
                      onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.color = SILVER}>
                      <Plus size={14} /> Ajouter un pack
                    </button>
                  </div>
                </div>

                {/* Calendrier */}
                <div style={{ ...card(), background: 'color-mix(in srgb, var(--brand) 4%, transparent)', borderColor: 'color-mix(in srgb, var(--brand) 18%, transparent)' }}>
                  <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--brand)', marginBottom: 6 }}>Calendrier intégré OnlyPok</p>
                  <p style={{ fontSize: 12, color: SILVER, lineHeight: 1.65, margin: 0 }}>
                    Les élèves choisissent leur créneau directement sur ta page coaching.
                    Configure tes disponibilités dans ton{' '}
                    <a href="/coach/agenda?tab=availability" style={{ color: 'var(--brand)', textDecoration: 'underline' }}>calendrier coach</a>.
                  </p>
                </div>
              </>
            )}

            {/* Atouts */}
            <div style={card()}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, paddingBottom: 16, borderBottom: '1px solid color-mix(in srgb, var(--brand) 6%, transparent)' }}>
                <div style={{ width: 3, height: 18, borderRadius: 2, background: activeType.color, flexShrink: 0 }} />
                <h2 style={{ fontSize: 13, fontWeight: 700, color: CREAM, margin: 0 }}>Atouts mis en avant</h2>
              </div>
              <p style={{ fontSize: 12, color: SILVER, marginBottom: 20 }}>Choisis 1 à 5 atouts affichés sur la page de vente.</p>
              <HighlightsPicker
                selected={highlights}
                onChange={saveHighlights}
                color={contentType === 'coaching' ? 'var(--brand)' : contentType === 'video' ? 'var(--brand)' : 'var(--brand)'}
                options={contentType === 'coaching' ? HIGHLIGHTS_COACHING : contentType === 'video' ? HIGHLIGHTS_VIDEO : HIGHLIGHTS_FORMATION}
              />
            </div>
          </div>

          {/* ── RIGHT — Sidebar ── */}
          <div className="cedit-sidebar" style={{ display: 'flex', flexDirection: 'column', gap: 14, position: 'sticky', top: 24 }}>

            {/* Publish CTA */}
            <div style={card({ padding: 20 })}>
              <p style={label()}>Publication</p>
              <button onClick={togglePublish}
                style={{ width: '100%', marginTop: 12, padding: '13px', borderRadius: 11, border: formation.published ? '1px solid color-mix(in srgb, var(--error) 30%, transparent)' : 'none', background: formation.published ? 'color-mix(in srgb, var(--error) 10%, transparent)' : 'var(--brand)', color: formation.published ? 'var(--error)' : 'var(--on-brand)', fontSize: 13, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, transition: 'opacity 0.15s', boxShadow: formation.published ? 'none' : 'none' }}
                onMouseEnter={e => (e.currentTarget as HTMLButtonElement).style.opacity = '0.82'}
                onMouseLeave={e => (e.currentTarget as HTMLButtonElement).style.opacity = '1'}>
                {formation.published ? <><EyeOff size={14} /> Dépublier</> : <><Eye size={14} /> Publier</>}
              </button>
              <p style={{ fontSize: 11, color: SILVER, marginTop: 10, textAlign: 'center', opacity: 0.65 }}>
                {formation.published ? 'Visible sur la marketplace' : 'Non visible — brouillon'}
              </p>
              {publishError && (
                <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 9, background: 'color-mix(in srgb, var(--error) 7%, transparent)', border: '1px solid color-mix(in srgb, var(--error) 18%, transparent)' }}>
                  <p style={{ fontSize: 11, color: 'var(--error)', lineHeight: 1.55, margin: '0 0 7px' }}>⚠ {publishError}</p>
                  <Link href="/coach/profile" style={{ fontSize: 11, color: 'var(--error)', fontWeight: 700, textDecoration: 'none' }}>→ Compléter mon profil</Link>
                </div>
              )}
            </div>

            {/* Stats */}
            <div style={card({ padding: 20 })}>
              <p style={label()}>Statistiques</p>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
                <div style={{ padding: '14px 12px', borderRadius: 10, background: 'color-mix(in srgb, var(--overlay) 2%, transparent)', border: '1px solid color-mix(in srgb, var(--overlay) 6%, transparent)', textAlign: 'center' }}>
                  <Users size={14} color={SILVER} style={{ margin: '0 auto 7px', display: 'block' }} />
                  <div style={{ fontSize: 22, fontWeight: 800, color: CREAM, lineHeight: 1 }}>{students}</div>
                  <div style={{ fontSize: 10, color: SILVER, marginTop: 4, opacity: 0.65 }}>Élèves</div>
                </div>
                <div style={{ padding: '14px 12px', borderRadius: 10, background: 'color-mix(in srgb, var(--overlay) 2%, transparent)', border: '1px solid color-mix(in srgb, var(--overlay) 6%, transparent)', textAlign: 'center' }}>
                  <DollarSign size={14} color={SILVER} style={{ margin: '0 auto 7px', display: 'block' }} />
                  <div style={{ fontSize: 22, fontWeight: 800, color: CREAM, lineHeight: 1 }}>{revenue}€</div>
                  <div style={{ fontSize: 10, color: SILVER, marginTop: 4, opacity: 0.65 }}>Revenus</div>
                </div>
              </div>
            </div>

            {/* Card preview */}
            {formation.thumbnail_url && (
              <div style={card({ padding: 16 })}>
                <p style={label()}>Aperçu carte</p>
                <div style={{ marginTop: 12, borderRadius: 11, overflow: 'hidden', border: '1px solid color-mix(in srgb, var(--brand) 7%, transparent)' }}>
                  <div style={{ height: 130, backgroundImage: `url(${formation.thumbnail_url})`, backgroundSize: `${zoom * 100}%`, backgroundPosition: `${position.x}% ${position.y}%`, backgroundRepeat: 'no-repeat', position: 'relative' }}>
                    <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 44, background: 'linear-gradient(to top, color-mix(in srgb, var(--bg) 82%, transparent), transparent)' }} />
                    <div style={{ position: 'absolute', top: 10, right: 10, fontSize: 10, fontWeight: 800, background: 'color-mix(in srgb, var(--bg) 72%, transparent)', backdropFilter: 'blur(8px)', border: '1px solid color-mix(in srgb, var(--overlay) 15%, transparent)', padding: '2px 8px', borderRadius: 99, color: 'var(--on-brand)' }}>
                      {formation.price === 0 ? 'Gratuit' : `${formation.price}€`}
                    </div>
                  </div>
                  <div style={{ padding: '10px 12px', background: 'color-mix(in srgb, var(--brand) 2%, transparent)' }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: CREAM, marginBottom: 3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{formation.title || 'Sans titre'}</div>
                    <div style={{ fontSize: 10, color: SILVER, opacity: 0.65 }}>{formation.level ?? 'Tous niveaux'} · {formation.variant ?? ''}</div>
                  </div>
                </div>
              </div>
            )}

            {/* Autosave dot */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '11px 14px', borderRadius: 10, background: 'color-mix(in srgb, var(--brand) 2%, transparent)', border: '1px solid color-mix(in srgb, var(--brand) 6%, transparent)' }}>
              <div style={{ width: 7, height: 7, borderRadius: '50%', background: saving ? 'var(--brand)' : saved ? 'var(--gain)' : 'color-mix(in srgb, var(--brand) 18%, transparent)', transition: 'background 0.3s', flexShrink: 0, animation: saving ? 'pulse 1s ease-in-out infinite' : 'none' }} />
              <span style={{ fontSize: 11, color: saving ? 'var(--brand)' : saved ? 'var(--gain)' : SILVER, transition: 'color 0.3s' }}>
                {saving ? 'Sauvegarde en cours…' : saved ? 'Sauvegardé' : 'Sauvegarde automatique'}
              </span>
            </div>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50%       { opacity: 0.45; transform: scale(0.65); }
        }
      `}</style>
    </div>
  )
}

/* ── MiniatureEditor — même composant que la page création ── */
function MiniatureEditor({ preview, zoom, position, dragging, enhancing, onFile, onZoom, onMouseDown, onMouseMove, onMouseUp }: {
  preview: string
  zoom: number
  position: { x: number; y: number }
  dragging: boolean
  enhancing: boolean
  onFile: (f: File) => void
  onZoom: (z: number) => void
  onMouseDown: (e: React.MouseEvent) => void
  onMouseMove: (e: React.MouseEvent) => void
  onMouseUp: () => void
}) {
  if (!preview) {
    return (
      <label style={{ display: 'block', cursor: 'pointer' }}>
        <div style={{ width: '100%', height: 200, borderRadius: 14, border: '2px dashed color-mix(in srgb, var(--brand) 10%, transparent)', background: 'color-mix(in srgb, var(--brand) 2%, transparent)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, transition: 'border-color 0.2s' }}
          onMouseEnter={e => (e.currentTarget as HTMLDivElement).style.borderColor = 'color-mix(in srgb, var(--brand) 30%, transparent)'}
          onMouseLeave={e => (e.currentTarget as HTMLDivElement).style.borderColor = 'color-mix(in srgb, var(--brand) 10%, transparent)'}>
          <Upload size={22} color="var(--text-2)" />
          <span style={{ fontSize: 13, color: 'var(--text-2)' }}>Cliquer pour uploader</span>
          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>PNG, JPG, WEBP</span>
        </div>
        <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f) }} />
      </label>
    )
  }
  return (
    <div>
      {/* Zone drag-to-crop */}
      <div
        style={{ position: 'relative', width: '100%', height: 200, borderRadius: 12, overflow: 'hidden', cursor: 'grab', userSelect: 'none', background: 'var(--bg)' }}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      >
        <div style={{ position: 'absolute', inset: 0, backgroundImage: `url(${preview})`, backgroundSize: `${zoom * 100}%`, backgroundPosition: `${position.x}% ${position.y}%`, backgroundRepeat: 'no-repeat' }} />
        {/* Masque assombri + cadre zone visible */}
        <div style={{ position: 'absolute', inset: 0, boxShadow: 'inset 0 0 0 9999px rgba(0,0,0,0.3)', pointerEvents: 'none' }} />
        <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', width: '75%', aspectRatio: '16/9', border: '1.5px dashed color-mix(in srgb, var(--brand) 50%, transparent)', borderRadius: 4, pointerEvents: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span style={{ fontSize: 10, color: 'var(--text-2)', letterSpacing: '0.1em', textTransform: 'uppercase', background: 'rgba(0,0,0,0.4)', padding: '3px 10px', borderRadius: 99 }}>Zone visible</span>
        </div>
        {/* Badge IA */}
        {enhancing && (
          <div style={{ position: 'absolute', top: 10, left: 10, background: 'var(--bg)', backdropFilter: 'blur(8px)', border: '1px solid color-mix(in srgb, var(--brand) 50%, transparent)', borderRadius: 8, padding: '5px 10px', display: 'flex', alignItems: 'center', gap: 7 }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--brand)', animation: 'pulse 1s ease-in-out infinite', display: 'inline-block' }} />
            <span style={{ fontSize: 11, color: 'var(--brand)', fontWeight: 600 }}>Amélioration IA…</span>
          </div>
        )}
      </div>
      {/* Contrôles */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8, padding: '9px 14px', background: 'color-mix(in srgb, var(--brand) 4%, transparent)', borderRadius: 10, border: '1px solid color-mix(in srgb, var(--brand) 8%, transparent)' }}>
        <ZoomOut size={13} color="var(--text-2)" style={{ flexShrink: 0 }} />
        <input type="range" min={0.3} max={2} step={0.02} value={zoom} onChange={e => onZoom(Number(e.target.value))} style={{ flex: 1, accentColor: 'var(--brand)', height: 3 }} />
        <ZoomIn size={13} color="var(--text-2)" style={{ flexShrink: 0 }} />
        <span style={{ fontSize: 11, color: 'var(--text-2)', minWidth: 36, textAlign: 'right' }}>{Math.round(zoom * 100)}%</span>
        <div style={{ width: 1, height: 14, background: 'color-mix(in srgb, var(--brand) 10%, transparent)', flexShrink: 0 }} />
        <label style={{ fontSize: 11, color: 'var(--text-2)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
          <Upload size={11} /> Changer
          <input type="file" accept="image/*" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f) }} />
        </label>
      </div>
      <p style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 5 }}>Glissez pour repositionner · zoom avec le slider</p>
    </div>
  )
}

function HighlightsPicker({
  selected, onChange, color, options,
}: { selected: string[]; onChange: (ids: string[]) => void; color: string; options: { id: string; label: string; Icon: React.ElementType }[] }) {
  const toggle = (id: string) => {
    if (selected.includes(id)) onChange(selected.filter(s => s !== id))
    else if (selected.length < 5) onChange([...selected, id])
  }
  const SILVER = 'var(--text-2)'
  const CREAM  = 'var(--text)'
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
        <span style={{ fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: selected.length > 0 ? `color-mix(in srgb, ${color} 9%, transparent)` : 'color-mix(in srgb, var(--brand) 5%, transparent)', color: selected.length > 0 ? color : SILVER, border: `1px solid ${selected.length > 0 ? `color-mix(in srgb, ${color} 25%, transparent)` : 'color-mix(in srgb, var(--brand) 10%, transparent)'}` }}>
          {selected.length}/5
        </span>
      </div>
      <div className="cedit-highlights" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {options.map(h => {
          const active   = selected.includes(h.id)
          const disabled = !active && selected.length >= 5
          return (
            <button key={h.id} type="button" onClick={() => toggle(h.id)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 10, textAlign: 'left', border: `1px solid ${active ? `color-mix(in srgb, ${color} 33%, transparent)` : 'color-mix(in srgb, var(--brand) 8%, transparent)'}`, background: active ? `color-mix(in srgb, ${color} 7%, transparent)` : 'color-mix(in srgb, var(--brand) 2%, transparent)', color: active ? CREAM : disabled ? 'var(--text-3)' : SILVER, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.45 : 1, transition: 'all 0.15s' }}>
              <h.Icon size={14} style={{ flexShrink: 0 }} />
              <span style={{ fontSize: 12, fontWeight: active ? 600 : 400, lineHeight: 1.3, flex: 1 }}>{h.label}</span>
              {active && <Check size={12} color={color} style={{ flexShrink: 0 }} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

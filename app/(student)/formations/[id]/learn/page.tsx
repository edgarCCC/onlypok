'use client'
import { useEffect, useState, useMemo, useRef, useCallback, Suspense } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import Image from 'next/image'
import { createClient } from '@/lib/supabase/client'
import { useUser } from '@/hooks/useUser'
import {
  ArrowLeft, Lock, CheckCircle, PlayCircle, Download,
  ChevronRight, BookOpen, FileText, Clock, StickyNote, ChevronDown,
  Maximize2,
} from 'lucide-react'
import Link from 'next/link'
import FourAcesLoader from '@/components/FourAcesLoader'
import VideoStudio from '@/components/VideoStudio'
import { readFormationVideoUrl } from '@/lib/video-columns'
import { hasActivePurchase } from '@/lib/purchase-access'
import TrackedVideo, { type TrackedVideoHandle, type TrackedVideoProps } from '@/components/video/TrackedVideo'
import type { WatchSnapshot } from '@/components/video/useWatchProgress'
import { formatTimecode, resumeAt, watchedRatio, type Range } from '@/lib/video-progress'

const BG     = 'var(--bg)'
const SURF   = 'color-mix(in srgb, var(--overlay) 3%, transparent)'
const BORDER = 'color-mix(in srgb, var(--overlay) 7%, transparent)'
const CREAM  = 'var(--text)'
const SILVER = 'var(--text-2)'
const EMER   = 'var(--gain)'

/* Une ligne de formation_progress (sql/video-progress.sql). lesson_id NULL : la vidéo d'une formation de type « vidéo ». */
type ProgressRow = {
  lesson_id: string | null
  completed: boolean
  completed_at: string | null
  position_seconds: number | null
  duration_seconds: number | null
  watched_ranges: Range[] | null
  updated_at: string | null
}
const PROGRESS_COLUMNS = 'lesson_id, completed, completed_at, position_seconds, duration_seconds, watched_ranges, updated_at'
/** Clé d'une ligne : l'id de la leçon, ou l'id de la formation pour une formation de type « vidéo ». */
const progressKey = (row: Pick<ProgressRow, 'lesson_id'>, formationId: string) => row.lesson_id ?? formationId

/* ── Inline video player ─────────────────────────────────────────────────── */
function VideoPlayer({ url, title, thumbnailUrl, onFullscreen, tracking, playerRef }: {
  url: string | null
  title: string
  thumbnailUrl?: string | null
  typeColor: string
  onFullscreen: () => void
  tracking: Pick<TrackedVideoProps, 'target' | 'initial' | 'startAt' | 'onCompleted' | 'onProgress'>
  playerRef: React.Ref<TrackedVideoHandle>
}) {
  if (!url) return (
    <div style={{ position: 'relative', aspectRatio: '16/9', borderRadius: 12, overflow: 'hidden',
      background: 'var(--bg)', marginBottom: 20, border: `1px solid ${BORDER}` }}>
      {thumbnailUrl && (
        <Image src={thumbnailUrl} alt="" fill sizes="100vw" style={{ objectFit: 'cover', opacity: 0.35 }} />
      )}
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center', gap: 10,
        background: thumbnailUrl ? 'color-mix(in srgb, var(--bg) 55%, transparent)' : 'transparent' }}>
        <div style={{ width: 52, height: 52, borderRadius: '50%', border: '2px solid color-mix(in srgb, var(--overlay) 20%, transparent)',
          background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <PlayCircle size={22} color="var(--text-3)" />
        </div>
        <p style={{ fontSize: 12, color: SILVER }}>Vidéo en cours de configuration</p>
      </div>
    </div>
  )

  return (
    <div style={{ position: 'relative', marginBottom: 20 }}>
      <div style={{ position: 'relative', aspectRatio: '16/9', borderRadius: 12, overflow: 'hidden', background: '#000' }}>
        <TrackedVideo ref={playerRef} url={url} title={title} poster={thumbnailUrl} {...tracking} />
      </div>
      <button onClick={onFullscreen} title="Ouvrir VideoStudio"
        style={{ position: 'absolute', bottom: 10, right: 10,
          display: 'flex', alignItems: 'center', gap: 5,
          padding: '5px 10px', borderRadius: 7,
          background: 'color-mix(in srgb, var(--bg) 80%, transparent)', backdropFilter: 'blur(8px)',
          border: `1px solid ${BORDER}`, color: SILVER,
          fontSize: 11, fontWeight: 600, cursor: 'pointer', transition: 'color 0.15s' }}
        onMouseEnter={e => (e.currentTarget.style.color = CREAM)}
        onMouseLeave={e => (e.currentTarget.style.color = SILVER)}>
        <Maximize2 size={11} /> VideoStudio
      </button>
    </div>
  )
}

/* ── Panneau notes droit (vidéo type) ────────────────────────────────────── */
function VideoNotes({ formationId, currentLesson, typeColor, collapsed, setCollapsed }: {
  formationId: string
  currentLesson: any
  typeColor: string
  collapsed: boolean
  setCollapsed: (v: boolean) => void
}) {
  const [notes, setNotes] = useState('')
  const [saved, setSaved] = useState(true)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const key = `onlypok_notes_${formationId}_${currentLesson?.id ?? 'general'}`
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage n'est lisible qu'après l'hydratation, et la clé suit la leçon
    setNotes(localStorage.getItem(key) ?? '')
    setSaved(true)
  }, [formationId, currentLesson?.id])

  const handleChange = (val: string) => {
    setNotes(val)
    setSaved(false)
    const lessonId = currentLesson?.id
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      localStorage.setItem(`onlypok_notes_${formationId}_${lessonId ?? 'general'}`, val)
      setSaved(true)
    }, 800)
  }

  if (collapsed) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', borderLeft: `1px solid ${BORDER}`,
        alignItems: 'center', paddingTop: 14, gap: 6, overflow: 'hidden' }}>
        <button onClick={() => setCollapsed(false)} title="Afficher les notes"
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5,
            padding: '10px 6px', borderRadius: 8, background: SURF, border: `1px solid ${BORDER}`,
            cursor: 'pointer', color: 'var(--text-3)', transition: 'color 0.15s, border-color 0.15s' }}
          onMouseEnter={e => { e.currentTarget.style.color = CREAM; e.currentTarget.style.borderColor = `color-mix(in srgb, ${typeColor} 25%, transparent)` }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-3)'; e.currentTarget.style.borderColor = BORDER }}>
          <StickyNote size={13} color={typeColor} />
          <ChevronDown size={11} style={{ transform: 'rotate(90deg)' }} />
        </button>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', borderLeft: `1px solid ${BORDER}`, overflow: 'hidden' }}>
      <div style={{ padding: '14px 18px 12px', borderBottom: `1px solid ${BORDER}`, background: BG, flexShrink: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <StickyNote size={13} color={typeColor} />
            <span style={{ fontSize: 12, fontWeight: 700, color: CREAM }}>Mes notes</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 10, color: saved ? EMER : 'var(--text-3)', transition: 'color 0.3s' }}>
              {saved ? '✓' : '…'}
            </span>
            <button onClick={() => setCollapsed(true)} title="Masquer"
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)',
                padding: '3px 5px', display: 'flex', borderRadius: 5,
                transition: 'color 0.15s, background 0.15s' }}
              onMouseEnter={e => { e.currentTarget.style.color = CREAM; e.currentTarget.style.background = SURF }}
              onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-3)'; e.currentTarget.style.background = 'none' }}>
              <ChevronDown size={13} style={{ transform: 'rotate(-90deg)' }} />
            </button>
          </div>
        </div>
      </div>

      <div style={{ flex: 1, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10, overflowY: 'auto' }}>
        <p style={{ fontSize: 11, color: 'var(--text-3)', lineHeight: 1.5 }}>
          {currentLesson
            ? <>Notes · <span style={{ color: SILVER, fontWeight: 600 }}>&quot;{currentLesson.title}&quot;</span></>
            : 'Notes générales'}
        </p>
        <textarea
          value={notes}
          onChange={e => handleChange(e.target.value)}
          placeholder="Points clés, timestamps, questions…"
          style={{
            flex: 1, minHeight: 200, background: SURF, border: `1px solid ${BORDER}`,
            borderRadius: 10, padding: '12px 14px', color: CREAM, fontSize: 12,
            lineHeight: 1.75, resize: 'none', outline: 'none', fontFamily: 'inherit',
            boxSizing: 'border-box', transition: 'border-color 0.2s',
          }}
          onFocus={e => (e.currentTarget.style.borderColor = `color-mix(in srgb, ${typeColor} 27%, transparent)`)}
          onBlur={e => (e.currentTarget.style.borderColor = BORDER)}
        />
        <p style={{ fontSize: 10, color: 'var(--text-3)' }}>Sauvegardées localement dans ton navigateur.</p>
      </div>
    </div>
  )
}

/* ── Find next unwatched lesson ──────────────────────────────────────────── */
function nextUnwatched(allLessons: any[], completedIds: string[], currentId?: string): any | null {
  if (!allLessons.length) return null
  const startIdx = currentId ? allLessons.findIndex(l => l.id === currentId) + 1 : 0
  return (
    allLessons.slice(startIdx).find(l => !completedIds.includes(l.id)) ??
    allLessons.find(l => !completedIds.includes(l.id)) ??
    null
  )
}

export default function LearnPage() {
  return (
    <Suspense fallback={<FourAcesLoader />}>
      <LearnInner />
    </Suspense>
  )
}

function LearnInner() {
  const { id } = useParams<{ id: string }>()
  const supabase = useMemo(() => createClient(), [])
  const { user, loading: authLoading } = useUser()
  const router = useRouter()
  const searchParams = useSearchParams()

  const [formation, setFormation]           = useState<any>(null)
  const [chapters, setChapters]             = useState<any[]>([])
  const [hasPurchased, setHasPurchased]     = useState(false)
  const [progress, setProgress]             = useState<ProgressRow[]>([])
  const [currentLesson, setCurrentLesson]   = useState<any>(null)
  const [studioOpen, setStudioOpen]         = useState(false)
  const [openChapters, setOpenChapters]     = useState<string[]>([])
  const [loading, setLoading]               = useState(true)
  const [marking, setMarking]               = useState(false)
  const [tab, setTab]                       = useState<'resume' | 'notes'>('resume')
  const [notes, setNotes]                   = useState('')
  const [notesSaved, setNotesSaved]         = useState(true)
  const [descExpanded, setDescExpanded]     = useState(false)
  const [notesCollapsed, setNotesCollapsed] = useState(false)
  const notesTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inlinePlayer = useRef<TrackedVideoHandle>(null)
  const showBanner = searchParams.get('payment') === 'success'
  /* Lien profond (?lesson=, ?play=1, depuis « Reprendre » sur l'accueil), appliqué une seule fois : un
     rafraîchissement de session relance le chargement et ne doit pas ramener l'élève à cette leçon. */
  const deepLink = useRef({ lesson: searchParams.get('lesson'), play: searchParams.get('play') === '1' })
  const userId = user?.id ?? null

  /* ── Load ─────────────────────────────────────────────────────────────── */
  useEffect(() => {
    if (!id || authLoading) return
    const load = async () => {
      const [{ data: f }, { data: ch }] = await Promise.all([
        supabase.from('formations').select('*, coach:profiles(username, avatar_url)').eq('id', id).single(),
        supabase.from('formation_chapters')
          .select('*, formation_lessons(id, title, video_url, pdf_url, is_free, order_index)')
          .eq('formation_id', id).order('order_index'),
      ])
      setFormation(f)

      const sorted = (ch ?? []).map((c: any) => ({
        ...c,
        formation_lessons: [...(c.formation_lessons ?? [])].sort((a: any, b: any) => (a.order_index ?? 0) - (b.order_index ?? 0)),
      }))
      setChapters(sorted)
      if (sorted[0]) setOpenChapters([sorted[0].id])

      const free = f?.price === 0

      if (userId) {
        const [bought, { data: prog }] = await Promise.all([
          hasActivePurchase(supabase, id, userId).catch((e: unknown) => {
            console.error('[learn] vérification de l’achat :', e instanceof Error ? e.message : e)
            return false
          }),
          supabase.from('formation_progress')
            .select(PROGRESS_COLUMNS)
            .eq('formation_id', id).eq('user_id', userId),
        ])
        const purchased = bought || free
        setHasPurchased(purchased)
        if (!purchased) { router.replace(`/formations/${id}`); return }

        if (f?.content_type === 'video') {
          setCurrentLesson({
            id: f.id,
            title: f.title,
            /* formation_videos (protégée), repli sur l'ancien formations.video_url */
            video_url: await readFormationVideoUrl(supabase, f.id, f.video_url).catch((e: unknown) => {
              console.error('[learn]', e instanceof Error ? e.message : e)
              return null
            }),
            thumbnail_url: f.thumbnail_url ?? null,
            is_free: free,
          })
          setProgress((prog ?? []) as ProgressRow[])
          setLoading(false)
          return
        }

        const progRows = (prog ?? []) as ProgressRow[]
        setProgress(progRows)

        const all = sorted.flatMap((c: any) => c.formation_lessons ?? [])
        const completedIds = progRows.filter(p => p.completed).map(p => progressKey(p, id))
        /* Leçon d'ouverture : celle demandée (?lesson=, lien « Reprendre » de l'accueil), sinon la dernière
           commencée et pas finie, sinon la première pas encore vue. */
        const asked = all.find((l: any) => l.id === deepLink.current.lesson)
        const started = [...progRows]
          .filter(p => p.lesson_id && !p.completed && resumeAt(p.position_seconds, p.duration_seconds) > 0)
          .sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))
          .map(p => all.find((l: any) => l.id === p.lesson_id))
          .find(Boolean)
        const next = asked ?? started ?? nextUnwatched(all, completedIds)
        if (asked?.video_url && deepLink.current.play) setStudioOpen(true)
        deepLink.current = { lesson: null, play: false }
        if (next) {
          setCurrentLesson(next)
          const parentChapter = sorted.find((c: any) => c.formation_lessons?.some((l: any) => l.id === next.id))
          if (parentChapter) setOpenChapters([parentChapter.id])
        }
      } else {
        if (!free) { router.replace(`/formations/${id}`); return }
      }
      setLoading(false)
    }
    load()
  }, [id, userId, authLoading, supabase, router])

  /* ── Notes localStorage ───────────────────────────────────────────────── */
  useEffect(() => {
    if (!id) return
    const key = `onlypok_notes_${id}_${currentLesson?.id ?? 'general'}`
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage n'est lisible qu'après l'hydratation, et la clé suit la leçon
    setNotes(localStorage.getItem(key) ?? '')
    setNotesSaved(true)
  }, [id, currentLesson?.id])

  const handleNotesChange = (val: string) => {
    setNotes(val)
    setNotesSaved(false)
    if (notesTimer.current) clearTimeout(notesTimer.current)
    notesTimer.current = setTimeout(() => {
      localStorage.setItem(`onlypok_notes_${id}_${currentLesson?.id ?? 'general'}`, val)
      setNotesSaved(true)
    }, 800)
  }

  /* ── Derived ──────────────────────────────────────────────────────────── */
  const completedIds = useMemo(() => progress.filter(p => p.completed).map(p => progressKey(p, id)), [progress, id])
  const progressOf = useMemo(() => {
    const byKey = new Map<string, ProgressRow>()
    progress.forEach(p => byKey.set(progressKey(p, id), p))
    return (key: string | undefined) => (key ? byKey.get(key) ?? null : null)
  }, [progress, id])
  const allLessons   = useMemo(() => chapters.flatMap(c => c.formation_lessons ?? []), [chapters])
  const totalLessons = allLessons.length
  const doneLessons  = completedIds.length
  const progressPct  = totalLessons > 0 ? Math.round((doneLessons / totalLessons) * 100) : 0

  const lessonMap = useMemo(() => {
    const m = new Map<string, { title: string; chapterTitle: string }>()
    chapters.forEach(ch => (ch.formation_lessons ?? []).forEach((l: any) =>
      m.set(l.id, { title: l.title, chapterTitle: ch.title })
    ))
    return m
  }, [chapters])

  const recentlyDone = useMemo(() =>
    [...progress].filter(p => p.completed && p.lesson_id)
      .sort((a, b) => (b.completed_at ?? b.updated_at ?? '').localeCompare(a.completed_at ?? a.updated_at ?? ''))
      .slice(0, 4).map(p => ({ ...p, lesson_id: p.lesson_id as string, ...lessonMap.get(p.lesson_id as string) })).filter(r => r.title),
  [progress, lessonMap])

  /* ── Actions ──────────────────────────────────────────────────────────── */
  const toggleChapter = (cid: string) =>
    setOpenChapters(prev => prev.includes(cid) ? prev.filter(x => x !== cid) : [...prev, cid])

  /** Met à jour (ou crée) la ligne locale d'une vidéo. key = id de la leçon, ou de la formation (type « vidéo »). */
  const patchProgress = useCallback((key: string, patch: Partial<ProgressRow>) => {
    const lessonId = key === id ? null : key
    setProgress(prev => {
      const found = prev.some(p => progressKey(p, id) === key)
      if (found) return prev.map(p => progressKey(p, id) === key ? { ...p, ...patch } : p)
      return [...prev, { lesson_id: lessonId, completed: false, completed_at: null, position_seconds: null, duration_seconds: null, watched_ranges: null, updated_at: null, ...patch }]
    })
  }, [id])

  const [completeError, setCompleteError] = useState(false)
  /* Bascule manuelle « vue / pas vue » (la validation est aussi automatique à 90 % regardés). */
  const handleComplete = useCallback(async (key: string) => {
    if (!user || marking) return
    setMarking(true)
    setCompleteError(false)
    const done = completedIds.includes(key)
    const before = progressOf(key)
    // Décocher : le lecteur oublie tout de suite son visionnage, avant tout envoi qui le revaliderait
    if (done) patchProgress(key, { completed: false, completed_at: null, watched_ranges: [] })
    try {
      const res = await fetch('/api/progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ formationId: id, lessonId: key === id ? null : key, completed: !done }),
      })
      if (!res.ok) throw new Error(String(res.status))
      const now = new Date().toISOString()
      patchProgress(key, done
        ? { completed: false, completed_at: null, watched_ranges: [], updated_at: now }
        : { completed: true, completed_at: now, updated_at: now })
      if (!done && key !== id) {
        const next = nextUnwatched(allLessons, [...completedIds, key], key)
        if (next) {
          setCurrentLesson(next)
          const parentChapter = chapters.find(c => c.formation_lessons?.some((l: any) => l.id === next.id))
          if (parentChapter) setOpenChapters(prev => prev.includes(parentChapter.id) ? prev : [...prev, parentChapter.id])
        }
      }
    } catch {
      if (done && before) patchProgress(key, { completed: before.completed, completed_at: before.completed_at, watched_ranges: before.watched_ranges })
      setCompleteError(true)
    } finally {
      setMarking(false)
    }
  }, [user, marking, completedIds, allLessons, chapters, id, patchProgress, progressOf])

  /** Suivi du visionnage d'une vidéo, pour TrackedVideo / VideoStudio. */
  const trackingFor = useCallback((key: string) => {
    const row = progressOf(key)
    return {
      target: user ? { formationId: id, lessonId: key === id ? null : key } : null,
      initial: { ranges: row?.watched_ranges ?? [], completed: row?.completed ?? false, duration: row?.duration_seconds ?? null },
      // « Revoir » une vidéo validée repart du début
      startAt: row?.completed ? 0 : resumeAt(row?.position_seconds, row?.duration_seconds),
      onCompleted: () => {
        const now = new Date().toISOString()
        patchProgress(key, { completed: true, completed_at: row?.completed_at ?? now, updated_at: now })
      },
      onProgress: (snap: WatchSnapshot) => patchProgress(key, {
        position_seconds: snap.position, duration_seconds: snap.duration, watched_ranges: snap.ranges, updated_at: new Date().toISOString(),
        ...(snap.completed ? { completed: true } : {}),
      }),
    }
  }, [user, id, progressOf, patchProgress])

  const selectLesson = useCallback((lesson: any) => {
    if (!lesson.is_free && !hasPurchased) return
    setCurrentLesson(lesson)
    if (lesson.video_url) setStudioOpen(true)
  }, [hasPurchased])

  /* ── Render ───────────────────────────────────────────────────────────── */
  if (loading || !formation) return <FourAcesLoader />

  const isVideoType = formation.content_type === 'video'
  const typeColor   = isVideoType ? 'var(--brand)' : 'var(--brand)'
  const lessonDone  = currentLesson ? completedIds.includes(currentLesson.id) : false

  const rightColWidth = notesCollapsed ? '52px' : '300px'

  return (
    <>
      {studioOpen && currentLesson?.video_url && (() => {
        const nextLesson = isVideoType ? null : allLessons[allLessons.findIndex(l => l.id === currentLesson.id) + 1] ?? null
        const playable = nextLesson && (nextLesson.is_free || hasPurchased) && nextLesson.video_url ? nextLesson : null
        return (
          <VideoStudio
            key={currentLesson.id}
            video={{ url: currentLesson.video_url, title: currentLesson.title }}
            onClose={() => setStudioOpen(false)}
            tracking={trackingFor(currentLesson.id)}
            next={playable ? { title: playable.title, onPlay: () => {
              setCurrentLesson(playable)
              const parentChapter = chapters.find(c => c.formation_lessons?.some((l: any) => l.id === playable.id))
              if (parentChapter) setOpenChapters(prev => prev.includes(parentChapter.id) ? prev : [...prev, parentChapter.id])
            } } : null}
          />
        )
      })()}

      <div style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: BG, color: CREAM, overflow: 'hidden' }}>

        {/* ── Top bar ── */}
        <div style={{ position: 'sticky', top: 0, zIndex: 50, height: 52,
          borderBottom: `1px solid ${BORDER}`, background: 'var(--bg)',
          backdropFilter: 'blur(20px)', display: 'flex', alignItems: 'center', gap: 14, padding: '0 24px' }}>
          <div style={{ position: 'absolute', bottom: 0, left: 0, height: 2,
            width: !isVideoType && progressPct > 0 ? `${progressPct}%` : '0%',
            background: 'var(--brand)',
            transition: 'width 0.6s cubic-bezier(0.4,0,0.2,1)',
            boxShadow: 'none', borderRadius: '0 2px 2px 0' }} />
          <Link href={`/formations/${id}`}
            style={{ display: 'flex', alignItems: 'center', gap: 5, color: SILVER,
              textDecoration: 'none', fontSize: 12, fontWeight: 500, flexShrink: 0 }}
            onMouseEnter={e => (e.currentTarget.style.color = CREAM)}
            onMouseLeave={e => (e.currentTarget.style.color = SILVER)}>
            <ArrowLeft size={13} /> Retour
          </Link>
          <div style={{ width: 1, height: 16, background: BORDER, flexShrink: 0 }} />
          <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: CREAM,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {formation.title}
          </span>
          {!isVideoType && totalLessons > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{doneLessons}/{totalLessons}</span>
              <div style={{ width: 72, height: 3, background: 'color-mix(in srgb, var(--overlay) 6%, transparent)', borderRadius: 99, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${progressPct}%`, borderRadius: 99,
                  background: progressPct === 100 ? EMER : typeColor,
                  transition: 'width 0.5s cubic-bezier(0.4,0,0.2,1)',
                  boxShadow: progressPct > 0 ? 'none' : 'none' }} />
              </div>
              <span style={{ fontSize: 11, fontWeight: 700, minWidth: 28,
                color: progressPct === 100 ? EMER : typeColor }}>{progressPct}%</span>
            </div>
          )}
        </div>

        {/* ── Body grid ── */}
        <style>{`
          .lv-status { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; margin: -8px 0 20px; }
          .lv-status-text { display: inline-flex; align-items: center; gap: 6px; color: var(--text-2); font-size: 13px; }
          .lv-status-text.is-done { color: var(--accent-text); font-weight: 700; }
          .lv-status-btn { margin-left: auto; padding: 6px 12px; border-radius: 99px; border: 1px solid var(--border-strong); background: transparent; color: var(--text-2); font-size: 12px; font-weight: 600; cursor: pointer; }
          .lv-status-btn:disabled { opacity: .5; cursor: default; }
          .lv-status-error { color: var(--error); font-size: 12px; }
          .lv-lesson-progress { display: flex; align-items: center; gap: 6px; margin-top: 4px; }
          .lv-bar { flex: 1; height: 3px; border-radius: 2px; overflow: hidden; background: var(--surface-3); }
          .lv-bar i { display: block; height: 100%; background: var(--accent); transform-origin: left; }
          .lv-at { color: var(--text-3); font-size: 10px; font-variant-numeric: tabular-nums; }
          @media (max-width: 800px) {
            .learn-body {
              grid-template-columns: 1fr !important;
              grid-template-rows: minmax(0, 55%) minmax(0, 45%);
            }
          }
        `}</style>
        <div className="learn-body" style={{
          position: 'relative', zIndex: 1, display: 'grid',
          gridTemplateColumns: isVideoType ? `1fr ${rightColWidth}` : '1fr 320px',
          flex: 1, overflow: 'hidden',
          transition: 'grid-template-columns 0.25s cubic-bezier(0.16,1,0.3,1)',
        }}>

          {/* ════ LEFT — scrollable ════ */}
          <div style={{ overflowY: 'auto', padding: '24px 28px 80px', borderRight: `1px solid ${BORDER}` }}>

            {showBanner && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20,
                background: 'color-mix(in srgb, var(--gain) 7%, transparent)', border: '1px solid color-mix(in srgb, var(--gain) 20%, transparent)',
                borderRadius: 10, padding: '10px 14px' }}>
                <CheckCircle size={14} color={EMER} style={{ flexShrink: 0 }} />
                <span style={{ fontSize: 12, color: SILVER }}>
                  <span style={{ color: EMER, fontWeight: 700 }}>Paiement confirmé — </span>
                  bienvenue dans la formation !
                </span>
              </div>
            )}

            {/* ── Inline video player (video type only) ── */}
            {isVideoType && (
              <>
                {!studioOpen && (
                  <VideoPlayer
                    key={`inline-${id}`}
                    url={currentLesson?.video_url ?? null}
                    title={formation.title}
                    thumbnailUrl={currentLesson?.thumbnail_url ?? formation.thumbnail_url ?? null}
                    typeColor={typeColor}
                    // La position de l'aperçu part avant l'ouverture : le studio reprend exactement là
                    onFullscreen={() => { inlinePlayer.current?.flush(); setStudioOpen(true) }}
                    playerRef={inlinePlayer}
                    tracking={trackingFor(id)}
                  />
                )}
                {currentLesson?.video_url && (() => {
                  const row = progressOf(id)
                  const done = completedIds.includes(id)
                  const ratio = row ? watchedRatio(row.watched_ranges ?? [], row.duration_seconds) : 0
                  return (
                    <div className="lv-status">
                      <span className={done ? 'lv-status-text is-done' : 'lv-status-text'}>
                        {done ? <><CheckCircle size={14} aria-hidden="true" /> Vidéo vue</>
                          : ratio > 0 ? `Regardée à ${Math.round(ratio * 100)} %${row?.position_seconds ? ` · reprise à ${formatTimecode(resumeAt(row.position_seconds, row.duration_seconds))}` : ''}`
                          : 'Validée automatiquement quand tu l’as regardée en entier'}
                      </span>
                      <button type="button" className="lv-status-btn" onClick={() => handleComplete(id)} disabled={marking}>
                        {done ? 'Marquer comme non vue' : 'Marquer comme vue'}
                      </button>
                      {completeError && <span className="lv-status-error" role="alert">Enregistrement impossible, réessaie.</span>}
                    </div>
                  )
                })()}
              </>
            )}

            {/* ── Lesson card (formation type only) ── */}
            {!isVideoType && currentLesson && (
              <div style={{ marginBottom: 20, background: SURF, borderRadius: 14,
                border: `1px solid color-mix(in srgb, ${typeColor} 13%, transparent)`, overflow: 'hidden' }}>
                {(currentLesson.thumbnail_url || formation.thumbnail_url) && (
                  <div style={{ position: 'relative', height: 160, overflow: 'hidden', background: 'var(--bg)' }}>
                    <Image src={currentLesson.thumbnail_url ?? formation.thumbnail_url} alt="" fill sizes="100vw"
                      style={{ objectFit: 'cover', opacity: 0.5 }} />
                    <div style={{ position: 'absolute', inset: 0,
                      background: `linear-gradient(to right, color-mix(in srgb, ${typeColor} 13%, transparent) 0%, transparent 40%, color-mix(in srgb, var(--bg) 70%, transparent) 100%)` }} />
                    {currentLesson.video_url && (
                      <button onClick={() => setStudioOpen(true)}
                        style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center',
                          justifyContent: 'center', background: 'none', border: 'none', cursor: 'pointer' }}>
                        <div style={{ width: 52, height: 52, borderRadius: '50%', border: '2px solid color-mix(in srgb, var(--overlay) 80%, transparent)',
                          background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(8px)',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          transition: 'transform 0.2s, background 0.2s' }}
                          onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.transform = 'scale(1.1)'; (e.currentTarget as HTMLDivElement).style.background = `color-mix(in srgb, ${typeColor} 56%, transparent)` }}
                          onMouseLeave={e => { (e.currentTarget as HTMLDivElement).style.transform = ''; (e.currentTarget as HTMLDivElement).style.background = 'rgba(0,0,0,0.5)' }}>
                          <PlayCircle size={22} color="#fff" fill="var(--ink)" />
                        </div>
                      </button>
                    )}
                  </div>
                )}
                <div style={{ padding: '14px 18px' }}>
                  <p style={{ fontSize: 10, letterSpacing: '0.16em', textTransform: 'uppercase',
                    color: typeColor, fontWeight: 700, marginBottom: 3 }}>En cours</p>
                  <h2 style={{ fontSize: 16, fontWeight: 700, color: CREAM, letterSpacing: '-0.3px',
                    lineHeight: 1.3, marginBottom: 12 }}>{currentLesson.title}</h2>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    {currentLesson.video_url && (
                      <button onClick={() => setStudioOpen(true)}
                        style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px',
                          borderRadius: 8, border: 'none', background: typeColor, color: 'var(--on-brand)',
                          fontSize: 12, fontWeight: 700, cursor: 'pointer',
                          boxShadow: 'none', transition: 'transform 0.15s' }}
                        onMouseEnter={e => (e.currentTarget.style.transform = 'translateY(-1px)')}
                        onMouseLeave={e => (e.currentTarget.style.transform = '')}>
                        <PlayCircle size={13} /> {(() => {
                          const row = progressOf(currentLesson.id)
                          const at = completedIds.includes(currentLesson.id) ? 0 : resumeAt(row?.position_seconds, row?.duration_seconds)
                          return at > 0 ? `Reprendre à ${formatTimecode(at)}` : completedIds.includes(currentLesson.id) ? 'Revoir' : 'Regarder'
                        })()}
                      </button>
                    )}
                    {currentLesson.pdf_url && (
                      <a href={currentLesson.pdf_url} download
                        style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 14px',
                          borderRadius: 8, border: `1px solid ${BORDER}`, color: SILVER,
                          fontSize: 12, textDecoration: 'none' }}>
                        <Download size={12} /> PDF
                      </a>
                    )}
                    <button onClick={() => handleComplete(currentLesson.id)} disabled={marking}
                      style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '8px 14px',
                        borderRadius: 8, cursor: 'pointer', fontSize: 12, fontWeight: 600, marginLeft: 'auto',
                        border: `1px solid ${lessonDone ? 'color-mix(in srgb, var(--gain) 30%, transparent)' : BORDER}`,
                        background: lessonDone ? 'color-mix(in srgb, var(--gain) 8%, transparent)' : 'transparent',
                        color: lessonDone ? EMER : SILVER, transition: 'all 0.2s', opacity: marking ? 0.5 : 1 }}>
                      <CheckCircle size={12} />
                      {lessonDone ? 'Vue ✓' : 'Marquer comme vue'}
                    </button>
                    {completeError && <span className="lv-status-error" role="alert">Enregistrement impossible, réessaie.</span>}
                  </div>
                </div>
              </div>
            )}

            {/* ── Placeholder (formation type, no lesson selected) ── */}
            {!isVideoType && !currentLesson && (
              <div style={{ aspectRatio: '16/9', borderRadius: 14, overflow: 'hidden',
                position: 'relative', marginBottom: 20, background: 'var(--bg)' }}>
                {formation.thumbnail_url && (
                  <Image src={formation.thumbnail_url} alt="" fill sizes="100vw"
                    style={{ objectFit: 'cover', opacity: 0.3 }} />
                )}
                <div style={{ position: 'absolute', inset: 0,
                  background: `linear-gradient(135deg, color-mix(in srgb, ${typeColor} 8%, transparent) 0%, transparent 55%, color-mix(in srgb, var(--bg) 50%, transparent) 100%)` }} />
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
                  alignItems: 'center', justifyContent: 'center', gap: 10 }}>
                  <div style={{ width: 56, height: 56, borderRadius: 16, border: `1px solid color-mix(in srgb, ${typeColor} 27%, transparent)`,
                    background: `color-mix(in srgb, ${typeColor} 7%, transparent)`, backdropFilter: 'blur(12px)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    boxShadow: 'none' }}>
                    <PlayCircle size={24} color={typeColor} />
                  </div>
                  <p style={{ fontSize: 13, fontWeight: 600, color: SILVER }}>
                    {totalLessons === 0 ? 'Contenu en cours de préparation' : 'Sélectionne une leçon'}
                  </p>
                  {totalLessons === 0 && (
                    <p style={{ fontSize: 11, color: 'var(--text-3)', textAlign: 'center', maxWidth: 220 }}>
                      Les leçons seront disponibles prochainement.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* ── Formation meta ── */}
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
              {formation.variant && (
                <span style={{ fontSize: 9, fontWeight: 800, letterSpacing: '0.16em', textTransform: 'uppercase',
                  padding: '3px 8px', borderRadius: 5, background: `color-mix(in srgb, ${typeColor} 8%, transparent)`, color: typeColor,
                  border: `1px solid color-mix(in srgb, ${typeColor} 16%, transparent)`, flexShrink: 0, marginTop: 4 }}>
                  {formation.variant}
                </span>
              )}
              <h1 style={{ fontSize: 'clamp(18px, 2vw, 24px)', fontWeight: 800, color: CREAM,
                letterSpacing: '-0.03em', lineHeight: 1.25 }}>
                {formation.title}
              </h1>
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-3)', marginBottom: 20 }}>
              {formation.coach?.username && <>Par <span style={{ color: SILVER }}>{formation.coach.username}</span></>}
              {!isVideoType && <> · {totalLessons} leçons · {chapters.length} chapitres</>}
            </p>

            {/* ── Tabs — "Mes notes" uniquement pour formation type ── */}
            <div style={{ display: 'flex', borderBottom: `1px solid ${BORDER}`, marginBottom: 20 }}>
              {(isVideoType ? (['resume'] as const) : (['resume', 'notes'] as const)).map(t => {
                const active = tab === t
                const label  = t === 'resume' ? 'Résumé' : 'Mes notes'
                const Icon   = t === 'resume' ? FileText : StickyNote
                return (
                  <button key={t} onClick={() => setTab(t)}
                    style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px',
                      background: 'none', border: 'none',
                      borderBottom: `2px solid ${active ? typeColor : 'transparent'}`,
                      color: active ? typeColor : 'var(--text-3)', fontSize: 13,
                      fontWeight: active ? 700 : 500, cursor: 'pointer',
                      marginBottom: -1, transition: 'color 0.15s',
                      boxShadow: active ? 'none' : 'none' }}>
                    <Icon size={13} /> {label}
                  </button>
                )
              })}
            </div>

            {/* ── Tab: Résumé ── */}
            {tab === 'resume' && (
              <div>
                {!isVideoType && (
                  <div style={{ background: SURF, border: `1px solid ${BORDER}`, borderRadius: 12,
                    padding: '16px 20px', marginBottom: 16,
                    display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: '0 20px', alignItems: 'center' }}>
                    <div style={{ textAlign: 'center' }}>
                      <p style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-1px', lineHeight: 1,
                        color: progressPct === 100 ? EMER : typeColor }}>{progressPct}%</p>
                      <p style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 2 }}>complété</p>
                    </div>
                    <div>
                      <div style={{ height: 5, background: 'color-mix(in srgb, var(--overlay) 5%, transparent)', borderRadius: 99, overflow: 'hidden', marginBottom: 6 }}>
                        <div style={{ height: '100%', width: `${progressPct}%`, borderRadius: 99,
                          background: progressPct === 100 ? EMER : 'var(--brand)',
                          transition: 'width 0.6s cubic-bezier(0.4,0,0.2,1)',
                          boxShadow: progressPct > 0 ? 'none' : 'none' }} />
                      </div>
                      <p style={{ fontSize: 11, color: 'var(--text-3)' }}>
                        {doneLessons} / {totalLessons} leçons
                        {doneLessons === totalLessons && totalLessons > 0 ? ' — Formation terminée !' : ''}
                      </p>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <p style={{ fontSize: 18, fontWeight: 800, color: SILVER, lineHeight: 1 }}>
                        {totalLessons - doneLessons}
                      </p>
                      <p style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 2 }}>restantes</p>
                    </div>
                  </div>
                )}

                {!isVideoType && recentlyDone.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <p style={{ fontSize: 10, letterSpacing: '0.14em', textTransform: 'uppercase',
                      color: 'var(--text-3)', fontWeight: 700, marginBottom: 10,
                      display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Clock size={11} /> Dernières leçons vues
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {recentlyDone.map(r => (
                        <button key={r.lesson_id}
                          onClick={() => { const l = allLessons.find((x: any) => x.id === r.lesson_id); if (l) selectLesson(l) }}
                          style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px',
                            borderRadius: 9, background: SURF, border: `1px solid ${BORDER}`,
                            cursor: 'pointer', textAlign: 'left', transition: 'border-color 0.15s, transform 0.15s cubic-bezier(0.16,1,0.3,1)' }}
                          onMouseEnter={e => { e.currentTarget.style.borderColor = `color-mix(in srgb, ${typeColor} 19%, transparent)`; e.currentTarget.style.transform = 'translateX(4px)' }}
                          onMouseLeave={e => { e.currentTarget.style.borderColor = BORDER; e.currentTarget.style.transform = '' }}>
                          <div style={{ width: 22, height: 22, borderRadius: 6,
                            background: 'color-mix(in srgb, var(--gain) 10%, transparent)', border: '1px solid color-mix(in srgb, var(--gain) 22%, transparent)',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            <CheckCircle size={11} color={EMER} />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ fontSize: 12, color: CREAM, fontWeight: 500,
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {r.title}
                            </p>
                            <p style={{ fontSize: 10, color: 'var(--text-3)' }}>{r.chapterTitle}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {formation.description && (
                  <div style={{ padding: '14px 16px', borderRadius: 10,
                    background: SURF, border: `1px solid ${BORDER}` }}>
                    <p style={{ fontSize: 10, letterSpacing: '0.14em', textTransform: 'uppercase',
                      color: 'var(--text-3)', fontWeight: 700, marginBottom: 8 }}>À propos</p>
                    <p style={{ fontSize: 13, color: SILVER, lineHeight: 1.75,
                      ...(descExpanded ? {} : {
                        display: '-webkit-box', WebkitLineClamp: 3,
                        WebkitBoxOrient: 'vertical', overflow: 'hidden',
                      }) }}>
                      {formation.description}
                    </p>
                    {formation.description.length > 200 && (
                      <button onClick={() => setDescExpanded(v => !v)}
                        style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 8,
                          background: 'none', border: 'none', cursor: 'pointer',
                          fontSize: 12, fontWeight: 600, color: typeColor, padding: 0 }}>
                        <ChevronDown size={13} style={{ transform: descExpanded ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
                        {descExpanded ? 'Réduire' : 'Voir plus'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* ── Tab: Notes (formation type seulement) ── */}
            {!isVideoType && tab === 'notes' && (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <p style={{ fontSize: 12, color: 'var(--text-3)' }}>
                    {currentLesson
                      ? <>Notes · <span style={{ color: SILVER, fontWeight: 600 }}>{currentLesson.title}</span></>
                      : 'Notes générales'}
                  </p>
                  <span style={{ fontSize: 10, color: notesSaved ? EMER : 'var(--text-3)', transition: 'color 0.3s' }}>
                    {notesSaved ? '✓ Sauvegardé' : 'Sauvegarde…'}
                  </span>
                </div>
                <textarea
                  value={notes}
                  onChange={e => handleNotesChange(e.target.value)}
                  placeholder={`Tes notes${currentLesson ? ` sur "${currentLesson.title}"` : ''}…\n\nPoints clés, concepts importants, questions…`}
                  style={{ width: '100%', minHeight: 240, background: SURF, border: `1px solid ${BORDER}`,
                    borderRadius: 12, padding: '14px 16px', color: CREAM, fontSize: 13, lineHeight: 1.7,
                    resize: 'vertical', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box',
                    transition: 'border-color 0.2s' }}
                  onFocus={e => (e.currentTarget.style.borderColor = `color-mix(in srgb, ${typeColor} 27%, transparent)`)}
                  onBlur={e => (e.currentTarget.style.borderColor = BORDER)}
                />
                <p style={{ fontSize: 11, color: 'var(--text-3)', marginTop: 8 }}>
                  Sauvegardées localement. Change de leçon pour des notes séparées par leçon.
                </p>
              </div>
            )}
          </div>

          {/* ════ RIGHT — notes panel (vidéo) ou sommaire (formation) ════ */}
          {isVideoType
            ? <VideoNotes
                formationId={id}
                currentLesson={currentLesson}
                typeColor={typeColor}
                collapsed={notesCollapsed}
                setCollapsed={setNotesCollapsed}
              />
            : totalLessons === 0
              ? <div style={{ display: 'flex', flexDirection: 'column', borderLeft: `1px solid ${BORDER}`,
                  alignItems: 'center', justifyContent: 'center', gap: 8, padding: 20 }}>
                  <BookOpen size={18} color="var(--text-3)" />
                  <p style={{ fontSize: 11, color: 'var(--text-3)', textAlign: 'center' }}>Aucun contenu<br/>disponible</p>
                </div>
            : <div style={{ display: 'flex', flexDirection: 'column' }}>

                <div style={{ padding: '16px 18px 12px', borderBottom: `1px solid ${BORDER}`,
                  background: BG, flexShrink: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <BookOpen size={13} color={typeColor} />
                      <span style={{ fontSize: 12, fontWeight: 700, color: CREAM }}>Sommaire</span>
                    </div>
                    <span style={{ fontSize: 10, color: 'var(--text-3)' }}>{chapters.length} ch. · {totalLessons} leçons</span>
                  </div>
                </div>

                <div style={{ flex: 1, overflowY: 'auto' }}>
                  {chapters.map((chapter, ci) => {
                    const isOpen  = openChapters.includes(chapter.id)
                    const lessons = chapter.formation_lessons ?? []
                    const done    = lessons.filter((l: any) => completedIds.includes(l.id)).length
                    const allDone = done === lessons.length && lessons.length > 0

                    return (
                      <div key={chapter.id} style={{ borderBottom: `1px solid ${BORDER}` }}>
                        <button onClick={() => toggleChapter(chapter.id)}
                          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10,
                            padding: '12px 18px', background: 'transparent', border: 'none',
                            cursor: 'pointer', textAlign: 'left', transition: 'background 0.15s' }}
                          onMouseEnter={e => (e.currentTarget.style.background = SURF)}
                          onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                          <div style={{ width: 22, height: 22, borderRadius: 6, flexShrink: 0,
                            background: allDone ? 'color-mix(in srgb, var(--gain) 10%, transparent)' : `color-mix(in srgb, ${typeColor} 6%, transparent)`,
                            border: `1px solid ${allDone ? 'color-mix(in srgb, var(--gain) 25%, transparent)' : `color-mix(in srgb, ${typeColor} 13%, transparent)`}`,
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: 9, fontWeight: 800, color: allDone ? EMER : typeColor }}>
                            {allDone ? <CheckCircle size={11} /> : ci + 1}
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{ fontSize: 11, fontWeight: 600, color: CREAM,
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {chapter.title}
                            </p>
                            <p style={{ fontSize: 10, marginTop: 1,
                              color: allDone ? EMER : done > 0 ? typeColor : 'var(--text-3)' }}>
                              {done}/{lessons.length} vues
                            </p>
                          </div>
                          <ChevronRight size={12} color="var(--text-3)" style={{
                            transform: isOpen ? 'rotate(90deg)' : 'none',
                            transition: 'transform 0.2s', flexShrink: 0 }} />
                        </button>

                        {isOpen && lessons.map((lesson: any) => {
                          const locked = !lesson.is_free && !hasPurchased
                          const done   = completedIds.includes(lesson.id)
                          const active = currentLesson?.id === lesson.id
                          const thumb  = lesson.thumbnail_url ?? formation.thumbnail_url

                          return (
                            <button key={lesson.id} onClick={() => selectLesson(lesson)} disabled={locked}
                              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10,
                                padding: '8px 18px 8px 14px',
                                background: active ? `color-mix(in srgb, ${typeColor} 5%, transparent)` : 'transparent',
                                border: 'none', borderLeft: `2px solid ${active ? typeColor : 'transparent'}`,
                                cursor: locked ? 'not-allowed' : 'pointer', textAlign: 'left',
                                opacity: locked ? 0.35 : 1, transition: 'background 0.15s' }}
                              onMouseEnter={e => { if (!locked && !active) e.currentTarget.style.background = SURF }}
                              onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}>

                              <div style={{ width: 52, height: 30, borderRadius: 5, flexShrink: 0, overflow: 'hidden',
                                background: 'var(--bg)', border: `1px solid ${active ? `color-mix(in srgb, ${typeColor} 25%, transparent)` : BORDER}`,
                                position: 'relative', transition: 'border-color 0.15s' }}>
                                {thumb && (
                                  <Image src={thumb} alt="" fill sizes="52px"
                                    style={{ objectFit: 'cover',
                                      opacity: done ? 0.4 : active ? 0.7 : 0.55 }} />
                                )}
                                <div style={{ position: 'absolute', inset: 0, display: 'flex',
                                  alignItems: 'center', justifyContent: 'center' }}>
                                  {done ? (
                                    <div style={{ width: 16, height: 16, borderRadius: '50%',
                                      background: 'color-mix(in srgb, var(--gain) 90%, transparent)', display: 'flex',
                                      alignItems: 'center', justifyContent: 'center' }}>
                                      <CheckCircle size={9} color="var(--on-brand)" />
                                    </div>
                                  ) : locked ? (
                                    <Lock size={10} color={SILVER} />
                                  ) : active ? (
                                    <div style={{ width: 16, height: 16, borderRadius: '50%',
                                      background: `color-mix(in srgb, ${typeColor} 80%, transparent)`, display: 'flex',
                                      alignItems: 'center', justifyContent: 'center' }}>
                                      <PlayCircle size={9} color="var(--on-brand)" fill="var(--on-brand)" />
                                    </div>
                                  ) : (
                                    <PlayCircle size={12} color="var(--text-3)" />
                                  )}
                                </div>
                              </div>

                              <div style={{ flex: 1, minWidth: 0 }}>
                                <p style={{ fontSize: 11, lineHeight: 1.35,
                                  color: active ? typeColor : done ? 'var(--text-3)' : CREAM,
                                  fontWeight: active ? 600 : 400,
                                  overflow: 'hidden', textOverflow: 'ellipsis',
                                  display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
                                  {lesson.title}
                                </p>
                                {(() => {
                                  const row = progressOf(lesson.id)
                                  if (done || !row?.duration_seconds) return null
                                  const ratio = watchedRatio(row.watched_ranges ?? [], row.duration_seconds)
                                  const at = resumeAt(row.position_seconds, row.duration_seconds)
                                  if (ratio <= 0 && at <= 0) return null
                                  return (
                                    <span className="lv-lesson-progress">
                                      <span className="lv-bar" aria-hidden="true"><i style={{ transform: `scaleX(${Math.max(ratio, 0.03)})` }} /></span>
                                      {at > 0 && <span className="lv-at">{formatTimecode(at)}</span>}
                                    </span>
                                  )
                                })()}
                                {lesson.is_free && !hasPurchased && (
                                  <span style={{ fontSize: 8, fontWeight: 800, letterSpacing: '0.1em',
                                    color: 'var(--brand)', border: '1px solid color-mix(in srgb, var(--brand) 28%, transparent)',
                                    padding: '1px 5px', borderRadius: 3, marginTop: 3, display: 'inline-block' }}>
                                    FREE
                                  </span>
                                )}
                              </div>
                            </button>
                          )
                        })}
                      </div>
                    )
                  })}
                </div>

                {formation.coach?.username && (
                  <div style={{ padding: '12px 18px', borderTop: `1px solid ${BORDER}`, flexShrink: 0,
                    display: 'flex', alignItems: 'center', gap: 9 }}>
                    {formation.coach.avatar_url ? (
                      <Image src={formation.coach.avatar_url} alt="" width={28} height={28}
                        style={{ borderRadius: '50%', objectFit: 'cover',
                          border: `1px solid color-mix(in srgb, ${typeColor} 21%, transparent)` }} />
                    ) : (
                      <div style={{ width: 28, height: 28, borderRadius: '50%',
                        background: `color-mix(in srgb, ${typeColor} 8%, transparent)`, border: `1px solid color-mix(in srgb, ${typeColor} 16%, transparent)`,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 11, fontWeight: 700, color: typeColor, flexShrink: 0 }}>
                        {formation.coach.username[0].toUpperCase()}
                      </div>
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <p style={{ fontSize: 9, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '0.1em' }}>Formateur</p>
                      <p style={{ fontSize: 11, fontWeight: 600, color: CREAM,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {formation.coach.username}
                      </p>
                    </div>
                  </div>
                )}
              </div>
          }
        </div>
      </div>
    </>
  )
}

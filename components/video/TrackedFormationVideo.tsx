'use client'
/* La vidéo d'une formation de type « vidéo », suivie pour l'élève connecté (fiche de vente, achat ou gratuite) :
   charge sa progression (formation_progress, lesson_id NULL), reprend où il s'était arrêté, valide à 90 %. */
import { useEffect, useMemo, useState } from 'react'
import { CheckCircle } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { formatTimecode, resumeAt, watchedRatio, type Range } from '@/lib/video-progress'
import TrackedVideo from './TrackedVideo'

interface Row { completed: boolean; position_seconds: number | null; duration_seconds: number | null; watched_ranges: Range[] | null }

export default function TrackedFormationVideo({ formationId, userId, url, title, poster }: {
  formationId: string
  userId: string
  url: string
  title: string
  poster?: string | null
}) {
  const supabase = useMemo(() => createClient(), [])
  const [row, setRow] = useState<Row | null | undefined>(undefined) // undefined : en chargement
  const [done, setDone] = useState(false)

  useEffect(() => {
    let cancelled = false
    supabase.from('formation_progress')
      .select('completed, position_seconds, duration_seconds, watched_ranges')
      .eq('user_id', userId).eq('formation_id', formationId).is('lesson_id', null)
      .maybeSingle()
      .then(({ data }: { data: Row | null }) => {
        if (cancelled) return
        setRow(data ?? null)
        setDone(Boolean(data?.completed))
      }, () => { if (!cancelled) setRow(null) })
    return () => { cancelled = true }
  }, [supabase, formationId, userId])

  const startAt = row && !row.completed ? resumeAt(row.position_seconds, row.duration_seconds) : 0
  const ratio = row ? watchedRatio(row.watched_ranges ?? [], row.duration_seconds) : 0

  return (
    <div>
      <div style={{ position: 'relative', aspectRatio: '16/9', borderRadius: 12, overflow: 'hidden', background: '#000' }}>
        {row !== undefined && (
          <TrackedVideo
            url={url}
            title={title}
            poster={poster}
            startAt={startAt}
            target={{ formationId, lessonId: null }}
            initial={{ ranges: row?.watched_ranges ?? [], completed: row?.completed ?? false, duration: row?.duration_seconds ?? null }}
            onCompleted={() => setDone(true)}
          />
        )}
      </div>
      <p style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '10px 0 0', fontSize: 13, color: done ? 'var(--accent-text)' : 'var(--text-3)', fontWeight: done ? 700 : 400 }}>
        {done ? <><CheckCircle size={14} aria-hidden="true" /> Vidéo vue</>
          : startAt > 0 ? `Reprise à ${formatTimecode(startAt)} · regardée à ${Math.round(ratio * 100)} %`
          : 'Validée automatiquement quand tu l’as regardée en entier'}
      </p>
    </div>
  )
}

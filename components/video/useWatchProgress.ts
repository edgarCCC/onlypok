'use client'
/* Suivi du visionnage d'une vidéo, quel que soit le lecteur (YouTube, Vimeo, fichier) : le lecteur appelle
   onTime à chaque relevé de temps, onPause, onEnded, onSeeked. Le hook accumule les plages réellement
   regardées (lib/video-progress.ts), valide la vidéo à 90 % et envoie la progression à POST /api/progress :
   toutes les 15 s de lecture, à la pause, à la fin, à la validation, et à la fermeture de la page (fetch keepalive). */
import { useCallback, useEffect, useRef } from 'react'
import { addPlayback, capRanges, isWatched, maxPlaybackJump, sameVideoDuration, watchedRatio, type Range } from '@/lib/video-progress'

export interface WatchTarget { formationId: string; lessonId: string | null }
export interface WatchSnapshot { position: number; duration: number; ratio: number; completed: boolean; ranges: Range[] }
export interface WatchInitial {
  ranges?: readonly Range[] | null
  completed?: boolean
  /** Durée enregistrée avec ces plages : si la vidéo a changé de durée, elles ne valent plus. */
  duration?: number | null
}

const FLUSH_EVERY_PLAYED_SECONDS = 15
const ENDPOINT = '/api/progress'

export interface WatchProgressOptions {
  /** Sans cible (aperçu, élève non connecté), rien n'est suivi ni envoyé. */
  target: WatchTarget | null
  initial?: WatchInitial
  /** Appelé une fois, quand la vidéo passe le seuil de validation (ici ou d'après le serveur). */
  onCompleted?: () => void
  /** Appelé à chaque envoi : position, plages et part regardée, pour l'affichage et le prochain montage. */
  onProgress?: (snapshot: WatchSnapshot) => void
}

export interface WatchProgressHandlers {
  onTime: (seconds: number, duration: number, playing: boolean) => void
  onPause: () => void
  onEnded: () => void
  onSeeked: () => void
  /** Envoie tout de suite ce qui n'est pas encore enregistré (avant de passer à un autre lecteur). */
  flush: () => void
}

export function useWatchProgress({ target, initial, onCompleted, onProgress }: WatchProgressOptions): WatchProgressHandlers {
  const ranges = useRef<Range[]>([...(initial?.ranges ?? [])])
  const completed = useRef(Boolean(initial?.completed))
  const initialDuration = useRef(initial?.duration ?? null)
  const last = useRef<number | null>(null)
  const lastWall = useRef(0)
  const position = useRef(0)
  const flushedPosition = useRef(0)
  const duration = useRef(0)
  const playedSinceFlush = useRef(0)
  const dirty = useRef(false)
  const targetRef = useRef(target)
  const callbacks = useRef({ onCompleted, onProgress })
  useEffect(() => { targetRef.current = target; callbacks.current = { onCompleted, onProgress } })

  /* « Marquer comme non vue » : le serveur a remis le visionnage à zéro ; on oublie ce que le lecteur tenait,
     sans rien renvoyer, sinon les anciennes plages revalideraient la vidéo au prochain envoi. */
  const wasCompleted = useRef(Boolean(initial?.completed))
  const isCompleted = Boolean(initial?.completed)
  useEffect(() => {
    if (wasCompleted.current && !isCompleted) {
      ranges.current = []
      completed.current = false
      dirty.current = false
      playedSinceFlush.current = 0
      last.current = null
    }
    wasCompleted.current = isCompleted
  }, [isCompleted])

  const markCompleted = useCallback(() => {
    if (completed.current) return
    completed.current = true
    callbacks.current.onCompleted?.()
  }, [])

  const flush = useCallback(() => {
    const current = targetRef.current
    if (!dirty.current || !current || duration.current <= 0) return
    const sent = capRanges(ranges.current)
    ranges.current = sent
    dirty.current = false
    playedSinceFlush.current = 0
    flushedPosition.current = position.current
    callbacks.current.onProgress?.({
      position: position.current, duration: duration.current, ranges: sent,
      ratio: watchedRatio(sent, duration.current), completed: completed.current,
    })
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        formationId: current.formationId, lessonId: current.lessonId,
        position: Math.min(position.current, duration.current), duration: duration.current, ranges: sent,
      }),
    })
      .then(async (res) => {
        // Seuls une panne serveur ou un trop-plein de requêtes valent un nouvel essai ; une requête refusée ne réussira pas mieux
        if (!res.ok) { if (res.status >= 500 || res.status === 429) dirty.current = true; return }
        const body = await res.json().catch(() => null) as { completed?: boolean } | null
        // Le serveur additionne les plages de toutes les séances : il peut valider avant le navigateur
        if (body?.completed) markCompleted()
      })
      .catch(() => { dirty.current = true }) // réseau coupé : renvoyé au prochain envoi
  }, [markCompleted])

  const onTime = useCallback((seconds: number, total: number, playing: boolean) => {
    if (!Number.isFinite(seconds) || seconds < 0) return
    if (Number.isFinite(total) && total > 0) {
      // Première durée connue : la vidéo a-t-elle été remplacée depuis le dernier visionnage ?
      if (duration.current <= 0 && !sameVideoDuration(initialDuration.current, total)) ranges.current = []
      duration.current = total
    }
    const wall = performance.now()
    if (playing && last.current !== null) {
      const delta = seconds - last.current
      // L'écart toléré suit le temps réel écoulé (onglet en arrière-plan) ; au-delà, c'est un déplacement : rien n'est compté
      const maxJump = maxPlaybackJump((wall - lastWall.current) / 1000)
      if (delta > 0 && delta <= maxJump) {
        ranges.current = addPlayback(ranges.current, last.current, seconds, maxJump)
        playedSinceFlush.current += delta
        dirty.current = true
      }
    }
    last.current = playing ? seconds : null
    lastWall.current = wall
    // Comparé à la dernière position envoyée (pas au relevé précédent, qui n'avance que d'une demi-seconde)
    if (Math.abs(seconds - flushedPosition.current) >= 1) dirty.current = true
    position.current = seconds
    if (!completed.current && isWatched(ranges.current, duration.current)) {
      markCompleted()
      dirty.current = true
      flush()
      return
    }
    if (playedSinceFlush.current >= FLUSH_EVERY_PLAYED_SECONDS) flush()
  }, [flush, markCompleted])

  const onPause = useCallback(() => { last.current = null; flush() }, [flush])
  const onSeeked = useCallback(() => { last.current = null }, [])
  const onEnded = useCallback(() => {
    // Le dernier relevé tombe souvent une fraction de seconde avant la fin : on la complète
    if (last.current !== null && duration.current > 0) {
      ranges.current = addPlayback(ranges.current, last.current, duration.current, maxPlaybackJump((performance.now() - lastWall.current) / 1000))
      position.current = duration.current
      dirty.current = true
    }
    last.current = null
    if (!completed.current && isWatched(ranges.current, duration.current)) { markCompleted(); dirty.current = true }
    flush()
  }, [flush, markCompleted])

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', flush)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', flush)
      flush() // fermeture du lecteur ou changement de leçon
    }
  }, [flush])

  return { onTime, onPause, onEnded, onSeeked, flush }
}
